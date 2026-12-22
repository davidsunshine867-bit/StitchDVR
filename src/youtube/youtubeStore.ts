import { safeLocalStorage } from "../utils";
import type {
  VideoFile,
  YouTubeAlbum,
  YouTubeVideoItem,
  YouTubeWatchFilter,
} from "../types";
import type { YouTubeSettings, YouTubeWatchProgress } from "./types";

export const YOUTUBE_SETTINGS_KEY = "stitch_dvr_youtube_settings_v1";
export const YOUTUBE_SETTINGS_EVENT = "stitch-youtube-settings-changed";
export const YOUTUBE_PROGRESS_KEY = "stitch_dvr_youtube_progress_v1";
export const YOUTUBE_PROGRESS_EVENT = "stitch-youtube-progress-changed";

export const DEFAULT_YOUTUBE_SETTINGS: YouTubeSettings = {
  defaultMaxResolution: 1080,
  defaultCacheResolution: 1080,
  clipboardWatcherEnabled: true,
  sponsorBlockEnabled: true,
  sponsorBlockAutoSkip: true,
  sponsorBlockCategories: ["sponsor", "intro", "outro", "selfpromo", "interaction"],
  autoPrefetchNext: true,
  preferCachedLocal: true,
};

const VALID_RESOLUTIONS = new Set([720, 1080, 1440, 2160]);

export function getYouTubeSettings(): YouTubeSettings {
  try {
    const raw = safeLocalStorage.getItem(YOUTUBE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_YOUTUBE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<YouTubeSettings>;
    const maxRes = VALID_RESOLUTIONS.has(Number(parsed.defaultMaxResolution))
      ? (Number(parsed.defaultMaxResolution) as YouTubeSettings["defaultMaxResolution"])
      : DEFAULT_YOUTUBE_SETTINGS.defaultMaxResolution;
    const cacheRes = VALID_RESOLUTIONS.has(Number(parsed.defaultCacheResolution))
      ? (Number(parsed.defaultCacheResolution) as YouTubeSettings["defaultCacheResolution"])
      : maxRes;

    return {
      defaultMaxResolution: maxRes,
      defaultCacheResolution: cacheRes,
      clipboardWatcherEnabled:
        parsed.clipboardWatcherEnabled !== undefined
          ? Boolean(parsed.clipboardWatcherEnabled)
          : DEFAULT_YOUTUBE_SETTINGS.clipboardWatcherEnabled,
      sponsorBlockEnabled:
        parsed.sponsorBlockEnabled !== undefined
          ? Boolean(parsed.sponsorBlockEnabled)
          : DEFAULT_YOUTUBE_SETTINGS.sponsorBlockEnabled,
      sponsorBlockAutoSkip:
        parsed.sponsorBlockAutoSkip !== undefined
          ? Boolean(parsed.sponsorBlockAutoSkip)
          : DEFAULT_YOUTUBE_SETTINGS.sponsorBlockAutoSkip,
      sponsorBlockCategories:
        Array.isArray(parsed.sponsorBlockCategories) && parsed.sponsorBlockCategories.length > 0
          ? parsed.sponsorBlockCategories
          : [...DEFAULT_YOUTUBE_SETTINGS.sponsorBlockCategories],
      autoPrefetchNext:
        parsed.autoPrefetchNext !== undefined
          ? Boolean(parsed.autoPrefetchNext)
          : DEFAULT_YOUTUBE_SETTINGS.autoPrefetchNext,
      preferCachedLocal:
        parsed.preferCachedLocal !== undefined
          ? Boolean(parsed.preferCachedLocal)
          : DEFAULT_YOUTUBE_SETTINGS.preferCachedLocal,
    };
  } catch {
    return { ...DEFAULT_YOUTUBE_SETTINGS };
  }
}

export function saveYouTubeSettings(partial: Partial<YouTubeSettings>): YouTubeSettings {
  const next: YouTubeSettings = {
    ...getYouTubeSettings(),
    ...partial,
  };
  safeLocalStorage.setItem(YOUTUBE_SETTINGS_KEY, JSON.stringify(next));
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<YouTubeSettings>(YOUTUBE_SETTINGS_EVENT, { detail: next }),
    );
  }
  return next;
}

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

export function isValidYouTubeId(id: string | null | undefined): id is string {
  return Boolean(id && /^[A-Za-z0-9_-]{11}$/.test(id));
}

export function validateYouTubeUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const normalizedInput = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(normalizedInput);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (!YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    parsed.protocol = "https:";
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = String(input || "").trim();
  if (!trimmed) return null;
  if (isValidYouTubeId(trimmed)) return trimmed;

  const validUrl = validateYouTubeUrl(trimmed);
  if (!validUrl) return null;

  try {
    const parsed = new URL(validUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === "youtu.be" || host === "www.youtu.be") {
      const seg = parsed.pathname.split("/").filter(Boolean)[0];
      return isValidYouTubeId(seg) ? seg : null;
    }
    const vParam = parsed.searchParams.get("v");
    if (isValidYouTubeId(vParam)) return vParam;

    const parts = parsed.pathname.split("/").filter(Boolean);
    if (
      parts.length >= 2 &&
      ["shorts", "live", "embed", "v"].includes(parts[0].toLowerCase()) &&
      isValidYouTubeId(parts[1])
    ) {
      return parts[1];
    }
    return null;
  } catch {
    return null;
  }
}

export function canonicalYouTubeVideoUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function canonicalYouTubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

export function classifyYouTubeSourceUrl(
  rawUrl: string,
): { url: string; type: "playlist" | "channel" | "video"; videoId?: string } | null {
  const validUrl = validateYouTubeUrl(rawUrl);
  if (!validUrl) return null;
  try {
    const u = new URL(validUrl);
    const listParam = u.searchParams.get("list");
    const vid = extractYouTubeVideoId(validUrl);
    if (listParam && !vid) {
      return { url: validUrl, type: "playlist" };
    }
    if (listParam && vid && /\/playlist/i.test(u.pathname)) {
      return { url: validUrl, type: "playlist" };
    }
    if (
      /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)/i.test(u.pathname)
    ) {
      const normalized = u.pathname.endsWith("/videos")
        ? validUrl
        : `${u.origin}${u.pathname.replace(/\/$/, "")}/videos`;
      return { url: normalized, type: "channel" };
    }
    if (listParam) {
      return {
        url: `https://www.youtube.com/playlist?list=${encodeURIComponent(listParam)}`,
        type: "playlist",
      };
    }
    if (vid) {
      return { url: canonicalYouTubeVideoUrl(vid), type: "video", videoId: vid };
    }
    return null;
  } catch {
    return null;
  }
}

let cachedProgressMap: Record<string, YouTubeWatchProgress> | null = null;

export function getAllYouTubeWatchProgress(): Record<string, YouTubeWatchProgress> {
  if (cachedProgressMap) return cachedProgressMap;
  try {
    const raw = safeLocalStorage.getItem(YOUTUBE_PROGRESS_KEY);
    if (!raw) {
      cachedProgressMap = {};
      return cachedProgressMap;
    }
    const parsed = JSON.parse(raw) as Record<string, YouTubeWatchProgress>;
    cachedProgressMap = parsed && typeof parsed === "object" ? parsed : {};
    return cachedProgressMap;
  } catch {
    cachedProgressMap = {};
    return cachedProgressMap;
  }
}

export function getYouTubeVideoProgress(videoId: string): YouTubeWatchProgress | null {
  if (!isValidYouTubeId(videoId)) return null;
  const map = getAllYouTubeWatchProgress();
  return map[videoId] || null;
}

export function updateYouTubeVideoProgress(
  videoId: string,
  positionSec: number,
  durationSec: number,
  explicitWatched?: boolean,
): YouTubeWatchProgress | null {
  if (!isValidYouTubeId(videoId)) return null;
  const map = { ...getAllYouTubeWatchProgress() };
  const prev = map[videoId];
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : prev?.durationSec || 0;
  const safePos = Math.max(0, Number.isFinite(positionSec) ? positionSec : 0);

  let watched = prev?.watched ?? false;
  if (explicitWatched !== undefined) {
    watched = explicitWatched;
  } else if (safeDur > 0 && safePos >= Math.max(safeDur - 15, safeDur * 0.92)) {
    watched = true;
  }

  const nextEntry: YouTubeWatchProgress = {
    videoId,
    positionSec: explicitWatched === false ? 0 : safePos,
    durationSec: safeDur,
    watched,
    updatedAt: Date.now(),
  };
  map[videoId] = nextEntry;
  cachedProgressMap = map;
  safeLocalStorage.setItem(YOUTUBE_PROGRESS_KEY, JSON.stringify(map));

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(YOUTUBE_PROGRESS_EVENT, { detail: nextEntry }),
    );
  }
  return nextEntry;
}

export function isYouTubeItemShort(item: YouTubeVideoItem): boolean {
  return (
    (item.durationSec > 0 && item.durationSec <= 60) ||
    /youtube\.com\/shorts\//i.test(item.url || "")
  );
}

export function getYouTubeItemWatchStatus(
  item: YouTubeVideoItem,
  progressMap: Record<string, YouTubeWatchProgress>,
): "unwatched" | "in_progress" | "watched" {
  const prog = progressMap[item.videoId];
  if (!prog) return "unwatched";
  if (prog.watched) return "watched";
  if (prog.positionSec >= 5) return "in_progress";
  return "unwatched";
}

export function filterYouTubeVideos(
  videos: YouTubeVideoItem[],
  hideShorts: boolean,
  watchFilter: YouTubeWatchFilter,
  progressMap: Record<string, YouTubeWatchProgress> = getAllYouTubeWatchProgress(),
): YouTubeVideoItem[] {
  return videos.filter((item) => {
    if (hideShorts && isYouTubeItemShort(item)) return false;
    if (watchFilter !== "all") {
      const status = getYouTubeItemWatchStatus(item, progressMap);
      if (status !== watchFilter) return false;
    }
    return true;
  });
}

function sanitizeFilename(title: string, videoId: string): string {
  const clean = String(title || videoId)
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${clean || videoId}.mp4`;
}

export function convertYouTubeItemToVideoFile(
  item: YouTubeVideoItem,
  startTimeMs: number,
  cachedLocalPath?: string | null,
  cachedResolutionLabel?: string | null,
): VideoFile {
  const displayName = item.title || item.videoId;
  const virtualFile = new File([], sanitizeFilename(displayName, item.videoId), {
    type: "video/mp4",
    lastModified: item.addedAt || Date.now(),
  });
  const anyFile = virtualFile as any;
  anyFile.__isYouTube = true;
  anyFile.__youtubeVideoId = item.videoId;
  if (cachedLocalPath) {
    anyFile.__tauriPath = cachedLocalPath;
    anyFile.absolutePath = cachedLocalPath;
  }

  return {
    id: `yt_${item.videoId}`,
    file: virtualFile,
    name: displayName,
    originalName: item.videoId,
    size: 0,
    lastModified: item.addedAt || Date.now(),
    startTime: startTimeMs,
    duration: Math.max(1, item.durationSec || 60),
    refined: item.durationSec > 0,
    absolutePath: cachedLocalPath || undefined,
    relativePath: item.channelName ? `YouTube/${item.channelName}/${displayName}` : `YouTube/${displayName}`,
    cameraModel: item.channelName ? `YouTube · ${item.channelName}` : "YouTube",
    isYouTube: true,
    youtubeVideoId: item.videoId,
    youtubeUrl: item.url || canonicalYouTubeVideoUrl(item.videoId),
    youtubeChannel: item.channelName,
    youtubeThumbnailUrl: item.thumbnailUrl || canonicalYouTubeThumbnailUrl(item.videoId),
    youtubeCachedPath: cachedLocalPath || undefined,
    youtubeCachedResolution: cachedResolutionLabel || undefined,
    youtubePublishedAt: item.publishedAt,
  };
}

export function buildVideoFilesForYouTubeAlbum(
  album: YouTubeAlbum,
  cachedPathsByVideoId?: Record<string, string>,
): VideoFile[] {
  const progressMap = getAllYouTubeWatchProgress();
  const visibleItems = filterYouTubeVideos(
    album.videos || [],
    Boolean(album.hideShorts),
    album.watchFilter || "all",
    progressMap,
  );
  const baseTime = album.createdAt || Date.now() - Math.max(visibleItems.length, 1) * 3600_000;
  let cursorMs = baseTime;

  return visibleItems.map((item) => {
    const durSec = Math.max(1, item.durationSec || 60);
    const vf = convertYouTubeItemToVideoFile(
      item,
      cursorMs,
      cachedPathsByVideoId?.[item.videoId] || null,
    );
    cursorMs += durSec * 1000 + 2000;
    return vf;
  });
}
