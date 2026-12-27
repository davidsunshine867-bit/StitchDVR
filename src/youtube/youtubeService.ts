import { trackLongJob } from "../services/longJobTracker";
import { isTauriDesktop } from "../platformFs";
import type { SubtitleTrack } from "../subtitles/types";
import { parseVtt } from "../subtitles/parsers";
import type { YouTubeChapter, YouTubeVideoItem } from "../types";
import {
  registerYouTubeDiagnosticsProvider,
  reportAdvancedDiagnostic,
  reportDiagnostic,
} from "../diagnostics";
import {
  canonicalYouTubeThumbnailUrl,
  canonicalYouTubeVideoUrl,
  getYouTubeSettings,
  isValidYouTubeId,
  validateYouTubeUrl,
} from "./youtubeStore";
import type {
  YouTubeBinaryStatus,
  YouTubeCacheProgressEvent,
  YouTubeCacheStatusResult,
  YouTubeDiagnosticsSnapshot,
  YouTubeFetchedSubtitleTrack,
  YouTubeMaxResolution,
  YouTubeResolvedStream,
  YouTubeSearchResult,
} from "./types";

const getTauriInvoke = async () => {
  const core = await import("@tauri-apps/api/core");
  return core.invoke;
};

let latestBackendDiagSnapshot: YouTubeDiagnosticsSnapshot | null = null;

registerYouTubeDiagnosticsProvider(() => ({
  backendSnapshot: latestBackendDiagSnapshot,
  settings: getYouTubeSettings(),
}));

export function getCachedYouTubeBackendDiagnosticsSnapshot(): YouTubeDiagnosticsSnapshot | null {
  return latestBackendDiagSnapshot;
}

export async function refreshYouTubeBackendDiagnosticsSnapshot(): Promise<YouTubeDiagnosticsSnapshot | null> {
  if (!isTauriDesktop()) return latestBackendDiagSnapshot;
  try {
    const invoke = await getTauriInvoke();
    const snap = await invoke<YouTubeDiagnosticsSnapshot>("yt_get_diagnostics_snapshot");
    if (snap && snap.status) {
      latestBackendDiagSnapshot = snap;
    }
    return latestBackendDiagSnapshot;
  } catch {
    return latestBackendDiagSnapshot;
  }
}

const STREAM_CACHE_TTL_MS = 25 * 60 * 1000; // 25 minutes
const resolvedStreamCache = new Map<string, YouTubeResolvedStream>();
const inFlightStreamResolves = new Map<string, Promise<YouTubeResolvedStream | null>>();
const subtitleCache = new Map<string, SubtitleTrack[]>();

export const clearYouTubeSessionCaches = (videoId?: string): void => {
  if (videoId) {
    for (const key of resolvedStreamCache.keys()) {
      if (key.startsWith(`${videoId}:`)) resolvedStreamCache.delete(key);
    }
    subtitleCache.delete(videoId);
  } else {
    resolvedStreamCache.clear();
    subtitleCache.clear();
  }
};

export const getCachedResolvedStream = (
  videoId: string,
  maxResolution?: YouTubeMaxResolution,
): YouTubeResolvedStream | null => {
  const res = maxResolution || getYouTubeSettings().defaultMaxResolution;
  const key = `${videoId}:${res}`;
  const cached = resolvedStreamCache.get(key);
  if (!cached) return null;
  if (Date.now() - cached.resolvedAt > STREAM_CACHE_TTL_MS) {
    resolvedStreamCache.delete(key);
    return null;
  }
  return cached;
};

export async function checkYouTubeBinaryStatus(): Promise<YouTubeBinaryStatus> {
  if (!isTauriDesktop()) {
    return {
      available: false,
      connecting: false,
      binaryPath: null,
      version: null,
      proxyPort: null,
      cacheDir: null,
      error: "YouTube integration runs inside the StitchDVR desktop app.",
    };
  }
  try {
    const invoke = await getTauriInvoke();
    return await invoke<YouTubeBinaryStatus>("yt_check_status");
  } catch (err: any) {
    return {
      available: false,
      connecting: false,
      binaryPath: null,
      version: null,
      proxyPort: null,
      cacheDir: null,
      error: String(err?.message || err || "Unable to reach YouTube integration status."),
    };
  }
}

export async function ensureYouTubeReady(): Promise<YouTubeBinaryStatus> {
  if (!isTauriDesktop()) {
    return {
      available: false,
      connecting: false,
      binaryPath: null,
      version: null,
      proxyPort: null,
      cacheDir: null,
      error: "YouTube integration runs inside the StitchDVR desktop app.",
    };
  }
  try {
    const invoke = await getTauriInvoke();
    return await invoke<YouTubeBinaryStatus>("yt_ensure_ready");
  } catch {
    return checkYouTubeBinaryStatus();
  }
}

export async function updateYouTubeBinary(): Promise<{ ok: boolean; message: string; version?: string }> {
  if (!isTauriDesktop()) {
    return { ok: false, message: "Available in StitchDVR Desktop app." };
  }
  try {
    const invoke = await getTauriInvoke();
    const res = await invoke<{ ok: boolean; message: string; version?: string }>("yt_update_binary");
    void refreshYouTubeBackendDiagnosticsSnapshot();
    return res;
  } catch (err: any) {
    return { ok: false, message: String(err?.message || err || "Update failed") };
  }
}

export async function installYouTubeBinary(): Promise<{ ok: boolean; message: string; binaryPath?: string; version?: string }> {
  if (!isTauriDesktop()) {
    return { ok: false, message: "Available in StitchDVR Desktop app." };
  }
  try {
    const invoke = await getTauriInvoke();
    const res = await invoke<{ ok: boolean; message: string; binaryPath?: string; version?: string }>(
      "yt_install_binary",
    );
    void refreshYouTubeBackendDiagnosticsSnapshot();
    return res;
  } catch (err: any) {
    return { ok: false, message: String(err?.message || err || "Install failed") };
  }
}

export async function searchYouTubeVideos(
  query: string,
  limit: number = 15,
): Promise<YouTubeSearchResult[]> {
  const clean = String(query || "").trim();
  if (!clean) return [];
  if (!isTauriDesktop()) {
    throw new Error("YouTube search requires the StitchDVR desktop app.");
  }
  const invoke = await getTauriInvoke();
  const clampedLimit = Math.max(1, Math.min(30, Math.round(limit)));
  const raw = await invoke<YouTubeSearchResult[]>("yt_search", {
    query: clean,
    limit: clampedLimit,
  });
  return Array.isArray(raw) ? raw : [];
}

export async function fetchYouTubePlaylistOrChannel(
  sourceUrl: string,
): Promise<{
  title: string;
  items: YouTubeVideoItem[];
}> {
  const validUrl = validateYouTubeUrl(sourceUrl);
  if (!validUrl) {
    throw new Error("Please enter a valid youtube.com or youtu.be playlist, channel, or video URL.");
  }
  if (!isTauriDesktop()) {
    throw new Error("Playlist & channel sync requires the StitchDVR desktop app.");
  }
  const invoke = await getTauriInvoke();
  const res = await invoke<{
    title: string;
    items: Array<{
      videoId: string;
      url?: string;
      title: string;
      channelName: string;
      durationSec: number;
      thumbnailUrl?: string;
      publishedAt?: string;
    }>;
  }>("yt_fetch_playlist_or_channel", { url: validUrl });

  const now = Date.now();
  const items: YouTubeVideoItem[] = [];
  for (const r of res?.items || []) {
    if (!isValidYouTubeId(r.videoId)) continue;
    items.push({
      videoId: r.videoId,
      url: r.url || canonicalYouTubeVideoUrl(r.videoId),
      title: r.title || r.videoId,
      channelName: r.channelName || "YouTube",
      durationSec: Number.isFinite(r.durationSec) && r.durationSec > 0 ? r.durationSec : 0,
      thumbnailUrl: r.thumbnailUrl || canonicalYouTubeThumbnailUrl(r.videoId),
      addedAt: now,
      publishedAt: r.publishedAt,
      sourceIds: [],
    });
  }
  return {
    title: res?.title || "YouTube Playlist",
    items,
  };
}

export async function resolveYouTubeStream(
  videoId: string,
  options?: {
    maxResolution?: YouTubeMaxResolution;
    forceRefresh?: boolean;
    excludeStrategies?: string[];
  },
): Promise<YouTubeResolvedStream | null> {
  if (!isValidYouTubeId(videoId)) {
    throw new Error("Invalid 11-character YouTube video ID.");
  }
  if (!isTauriDesktop()) {
    throw new Error("YouTube playback requires the StitchDVR Windows desktop app.");
  }

  const maxRes = options?.maxResolution || getYouTubeSettings().defaultMaxResolution;
  const cacheKey = `${videoId}:${maxRes}`;

  if (!options?.forceRefresh) {
    const existing = getCachedResolvedStream(videoId, maxRes);
    if (existing) return existing;
  } else {
    resolvedStreamCache.delete(cacheKey);
  }

  const pending = inFlightStreamResolves.get(cacheKey);
  if (pending) return pending;

  const work = (async () => {
    const startedAt = performance.now();
    reportAdvancedDiagnostic(
      "INFO",
      "STREAM",
      `[YT-RESOLVE-START] videoId=${videoId} maxRes=${maxRes}p forceRefresh=${Boolean(options?.forceRefresh)}`,
    );
    try {
      const invoke = await getTauriInvoke();
      const res = await invoke<{
        videoId: string;
        proxyUrl: string;
        audioProxyUrl?: string | null;
        title: string;
        channelName: string;
        durationSec: number;
        thumbnailUrl: string;
        width?: number | null;
        height?: number | null;
        fps?: number | null;
        mimeType?: string | null;
        audioMimeType?: string | null;
        chapters?: Array<{ title: string; startSec: number; endSec: number }>;
      }>("yt_resolve_stream", {
        videoId,
        maxResolution: maxRes,
        excludeStrategies: options?.excludeStrategies?.length
          ? options.excludeStrategies
          : undefined,
      });

      if (!res?.proxyUrl) {
        throw new Error("YouTube did not return a playable stream URL.");
      }
      const chapters: YouTubeChapter[] = Array.isArray(res.chapters)
        ? res.chapters
            .filter(
              (c) =>
                c &&
                typeof c.startSec === "number" &&
                typeof c.endSec === "number" &&
                c.endSec > c.startSec,
            )
            .map((c) => ({
              title: String(c.title || "Chapter"),
              startSec: c.startSec,
              endSec: c.endSec,
            }))
        : [];

      const resolved: YouTubeResolvedStream = {
        videoId,
        proxyUrl: res.proxyUrl,
        audioProxyUrl: res.audioProxyUrl ?? undefined,
        title: res.title || videoId,
        channelName: res.channelName || "YouTube",
        durationSec: Number(res.durationSec || 0),
        thumbnailUrl: res.thumbnailUrl || canonicalYouTubeThumbnailUrl(videoId),
        width: res.width ?? undefined,
        height: res.height ?? undefined,
        fps: res.fps ?? undefined,
        mimeType: res.mimeType ?? "video/mp4",
        audioMimeType: res.audioMimeType ?? undefined,
        chapters,
        resolvedAt: Date.now(),
      };
      resolvedStreamCache.set(cacheKey, resolved);
      const elapsedMs = Math.round(performance.now() - startedAt);
      const okMsg = `[YT-RESOLVE-OK] videoId=${videoId} (${elapsedMs}ms) ${resolved.width || "?"}x${resolved.height || "?"}@${resolved.fps || "?"} mode=${resolved.audioProxyUrl ? "adaptive-dual" : "progressive"} mime=${resolved.mimeType || "?"}${resolved.audioMimeType ? ` audioMime=${resolved.audioMimeType}` : ""} proxy=${resolved.proxyUrl}${resolved.audioProxyUrl ? ` audioProxy=${resolved.audioProxyUrl}` : ""}`;
      reportDiagnostic("SUCCESS", "STREAM", okMsg);
      reportAdvancedDiagnostic("SUCCESS", "STREAM", okMsg);
      void refreshYouTubeBackendDiagnosticsSnapshot();
      return resolved;
    } catch (err: any) {
      const elapsedMs = Math.round(performance.now() - startedAt);
      const msg =
        typeof err === "string"
          ? err
          : String(err?.message || err || "Failed to resolve YouTube stream.");
      const failMsg = `[YT-RESOLVE-FAIL] videoId=${videoId} (${elapsedMs}ms): ${msg}`;
      console.warn("[YouTube] Failed to resolve stream for", videoId, msg);
      reportDiagnostic("ERROR", "STREAM", failMsg);
      reportAdvancedDiagnostic("ERROR", "STREAM", failMsg);
      void refreshYouTubeBackendDiagnosticsSnapshot();
      throw new Error(msg);
    } finally {
      inFlightStreamResolves.delete(cacheKey);
    }
  })();

  inFlightStreamResolves.set(cacheKey, work);
  return work;
}

export async function prefetchYouTubeStream(videoId: string): Promise<void> {
  if (!isValidYouTubeId(videoId)) return;
  if (!getYouTubeSettings().autoPrefetchNext) return;
  await resolveYouTubeStream(videoId).catch(() => {});
}

export async function fetchYouTubeSubtitlesAsTracks(
  videoId: string,
): Promise<SubtitleTrack[]> {
  if (!isValidYouTubeId(videoId)) return [];
  if (!isTauriDesktop()) return [];

  const cached = subtitleCache.get(videoId);
  if (cached) return cached;

  try {
    const invoke = await getTauriInvoke();
    const rawTracks = await invoke<YouTubeFetchedSubtitleTrack[]>("yt_fetch_subtitles_vtt", {
      videoId,
    });
    if (!Array.isArray(rawTracks) || rawTracks.length === 0) {
      subtitleCache.set(videoId, []);
      return [];
    }

    const parsedTracks: SubtitleTrack[] = [];
    for (const raw of rawTracks) {
      if (!raw?.vttContent) continue;
      const cues = parseVtt(raw.vttContent);
      if (cues.length === 0) continue;
      parsedTracks.push({
        id: `yt_sub_${videoId}_${raw.id}`,
        label: raw.isAutoGenerated
          ? `${raw.label || raw.language} (YouTube Auto)`
          : `${raw.label || raw.language} (YouTube)`,
        language: raw.language || "en",
        format: "vtt",
        source: "sidecar",
        mediaStem: videoId,
        cues,
        isDefault: /^en/i.test(raw.language) && !raw.isAutoGenerated,
      });
    }

    subtitleCache.set(videoId, parsedTracks);
    return parsedTracks;
  } catch (err) {
    console.warn("[YouTube] Failed to fetch .vtt captions for", videoId, err);
    return [];
  }
}

export function formatYouTubeResolutionLabel(
  res?: number | string | null,
): string {
  if (typeof res === "string") {
    const trimmed = res.trim();
    if (!trimmed) return "";
    if (/^4k$/i.test(trimmed)) return "4K";
    const num = Number(trimmed.replace(/p$/i, ""));
    if (Number.isFinite(num) && num > 0) {
      return num >= 2000 ? "4K" : `${Math.round(num)}p`;
    }
    return trimmed;
  }
  if (typeof res === "number" && Number.isFinite(res) && res > 0) {
    return res >= 2000 ? "4K" : `${Math.round(res)}p`;
  }
  return "";
}

export async function subscribeYouTubeCacheProgress(
  onProgress: (event: YouTubeCacheProgressEvent) => void,
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import("@tauri-apps/api/event");
    const unlisten = await listen<YouTubeCacheProgressEvent>("yt-cache-progress", (evt) => {
      if (evt?.payload?.videoId) {
        onProgress(evt.payload);
      }
    });
    return unlisten;
  } catch {
    return () => {};
  }
}

export async function cacheYouTubeVideoLocally(
  videoId: string,
  maxResolution?: YouTubeMaxResolution,
  forceRedownload?: boolean,
): Promise<YouTubeCacheStatusResult> {
  if (!isValidYouTubeId(videoId)) {
    throw new Error("Invalid YouTube video ID.");
  }
  if (!isTauriDesktop()) {
    throw new Error("Caching YouTube videos locally requires the StitchDVR desktop app.");
  }
  const invoke = await getTauriInvoke();
  const targetRes = maxResolution || getYouTubeSettings().defaultCacheResolution;
  const res = await trackLongJob(invoke<YouTubeCacheStatusResult>("yt_cache_video_locally", {
    videoId,
    maxResolution: targetRes,
    forceRedownload: Boolean(forceRedownload),
  }));
  void refreshYouTubeBackendDiagnosticsSnapshot();
  return res;
}

export async function deleteCachedYouTubeVideo(videoId: string): Promise<boolean> {
  if (!isValidYouTubeId(videoId) || !isTauriDesktop()) return false;
  const invoke = await getTauriInvoke();
  const deleted = await invoke<boolean>("yt_delete_cached_video", { videoId });
  void refreshYouTubeBackendDiagnosticsSnapshot();
  return Boolean(deleted);
}

export async function deleteCachedYouTubeVideos(videoIds: string[]): Promise<string[]> {
  const cleanIds = videoIds.filter((id) => isValidYouTubeId(id));
  if (!isTauriDesktop() || cleanIds.length === 0) return [];
  const invoke = await getTauriInvoke();
  const deleted = await invoke<string[]>("yt_delete_cached_videos", { videoIds: cleanIds });
  void refreshYouTubeBackendDiagnosticsSnapshot();
  return Array.isArray(deleted) ? deleted : [];
}

export async function checkCachedYouTubeVideos(
  videoIds: string[],
): Promise<Record<string, YouTubeCacheStatusResult>> {
  const cleanIds = videoIds.filter((id) => isValidYouTubeId(id));
  if (!isTauriDesktop() || cleanIds.length === 0) return {};
  try {
    const invoke = await getTauriInvoke();
    const list = await invoke<YouTubeCacheStatusResult[]>("yt_check_cached_videos", {
      videoIds: cleanIds,
    });
    const map: Record<string, YouTubeCacheStatusResult> = {};
    for (const item of list || []) {
      if (item?.videoId) map[item.videoId] = item;
    }
    return map;
  } catch {
    return {};
  }
}
