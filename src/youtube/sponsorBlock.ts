import type { SponsorBlockCategory, SponsorBlockSegment } from "../types";

const SPONSORBLOCK_API_BASE = "https://sponsor.ajay.app/api/skipSegments";

const VALID_CATEGORIES = new Set<SponsorBlockCategory>([
  "sponsor",
  "intro",
  "outro",
  "selfpromo",
  "interaction",
  "music_offtopic",
  "preview",
]);

export const SPONSORBLOCK_CATEGORY_META: Record<
  SponsorBlockCategory,
  { label: string; color: string; badgeClass: string }
> = {
  sponsor: {
    label: "Sponsor",
    color: "#22c55e",
    badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  },
  selfpromo: {
    label: "Self-Promo",
    color: "#eab308",
    badgeClass: "bg-yellow-500/20 text-yellow-300 border-yellow-500/40",
  },
  interaction: {
    label: "Subscribe / Interaction",
    color: "#ec4899",
    badgeClass: "bg-pink-500/20 text-pink-300 border-pink-500/40",
  },
  intro: {
    label: "Intro / Intermission",
    color: "#06b6d4",
    badgeClass: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
  },
  outro: {
    label: "Endcards / Credits",
    color: "#3b82f6",
    badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/40",
  },
  preview: {
    label: "Preview / Recap",
    color: "#a855f7",
    badgeClass: "bg-purple-500/20 text-purple-300 border-purple-500/40",
  },
  music_offtopic: {
    label: "Non-Music",
    color: "#f97316",
    badgeClass: "bg-orange-500/20 text-orange-300 border-orange-500/40",
  },
};

const segmentCache = new Map<string, SponsorBlockSegment[]>();

export const clearSponsorBlockCache = (videoId?: string): void => {
  if (videoId) {
    segmentCache.delete(videoId);
  } else {
    segmentCache.clear();
  }
};

export async function fetchSponsorBlockSegments(
  videoId: string,
  categories: SponsorBlockCategory[] = [
    "sponsor",
    "intro",
    "outro",
    "selfpromo",
    "interaction",
  ],
): Promise<SponsorBlockSegment[]> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return [];
  const cleanCats = categories.filter((c) => VALID_CATEGORIES.has(c));
  if (cleanCats.length === 0) return [];

  const cacheKey = `${videoId}:${cleanCats.join(",")}`;
  const cached = segmentCache.get(cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams();
  params.set("videoID", videoId);
  params.set("categories", JSON.stringify(cleanCats));

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${SPONSORBLOCK_API_BASE}?${params.toString()}`, {
      method: "GET",
      signal: controller.signal,
    });
    if (res.status === 404) {
      segmentCache.set(cacheKey, []);
      return [];
    }
    if (!res.ok) return [];
    const json = (await res.json()) as Array<{
      UUID?: string;
      category?: string;
      segment?: [number, number];
      actionType?: string;
    }>;
    if (!Array.isArray(json)) return [];

    const segments: SponsorBlockSegment[] = [];
    for (const item of json) {
      const cat = String(item?.category || "") as SponsorBlockCategory;
      if (!VALID_CATEGORIES.has(cat)) continue;
      if (!Array.isArray(item?.segment) || item.segment.length < 2) continue;
      const startSec = Number(item.segment[0]);
      const endSec = Number(item.segment[1]);
      if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
        continue;
      }
      segments.push({
        uuid: String(item.UUID || `${videoId}_${startSec}_${endSec}`),
        category: cat,
        startSec,
        endSec,
        actionType: item.actionType ? String(item.actionType) : "skip",
      });
    }
    segments.sort((a, b) => a.startSec - b.startSec);
    segmentCache.set(cacheKey, segments);
    return segments;
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}
