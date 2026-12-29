import { VideoFile } from "../types";
import {
  applyMediaCorsForUrl,
  createPlayableMediaUrl,
  filmstripCache,
  isBackgroundProcessingPaused,
  isPhoto,
  isPreviewPlaybackActive,
  isQueuesPausedForUiOrPlayback,
  revokePlayableMediaUrl,
  setThumbnailCacheEntry,
  thumbnailCache,
} from "../utils";

import {
  getMediaQualitySettings,
  MEDIA_QUALITY_SETTINGS_EVENT,
} from "./mediaQualitySettings";

const MAX_NORMAL_QUEUE = 28;
const MAX_HIGH_QUEUE = 96;

function getThumbQualityConfig() {
  const s = getMediaQualitySettings();
  const w = Math.max(96, Math.round(s.thumbMapWidth || 224));
  const h = Math.max(54, Math.round((w * 9) / 16));
  return {
    thumbW: w,
    thumbH: h,
    jpegQuality: Math.max(0.45, Math.min(0.98, s.thumbJpegQuality || 0.78)),
    maxConcurrentNormal: Math.max(1, s.mapConcurrentNormal || 2),
    maxConcurrentHigh: Math.max(1, s.mapConcurrentHigh || 4),
    maxConcurrentVideos: Math.max(1, s.mapConcurrentVideos || 2),
    maxLoadedImages: Math.max(80, s.mapMaxLoadedImages || 220),
  };
}

function getPreviewQualityConfig() {
  const s = getMediaQualitySettings();
  return {
    maxDim: Math.max(480, Math.round(s.previewMaxDim || 1280)),
    jpegQuality: Math.max(0.5, Math.min(0.98, s.previewJpegQuality || 0.88)),
    nativePhotos: Boolean(s.previewNativePhotos),
    maxCache: Math.max(6, Math.round(s.previewCacheCount || 24)),
  };
}

export type MapThumbPriority = "normal" | "high";

interface QueuedThumbJob {
  id: string;
  isPhotoJob: boolean;
  priority: MapThumbPriority;
  batchTag?: string;
  run: () => void;
  cancel: () => void;
}

let activeCount = 0;
let activeVideoCount = 0;
const pendingPromises = new Map<string, Promise<string | null>>();
const queuedJobsById = new Map<string, QueuedThumbJob>();
const failedIds = new Set<string>();
const highQueue: QueuedThumbJob[] = [];
const normalQueue: QueuedThumbJob[] = [];

// Bounded LRU cache of decoded HTMLImageElement instances for canvas 2D & 3D drawing
const imageCache = new Map<string, HTMLImageElement>();

function pickNextRunnableJob(list: QueuedThumbJob[], maxVideos: number): QueuedThumbJob | null {
  if (list.length === 0) return null;
  // Prefer the first runnable job (photos can always run up to max total; videos capped at maxVideos)
  for (let i = 0; i < list.length; i++) {
    const job = list[i];
    if (job.isPhotoJob || activeVideoCount < maxVideos) {
      list.splice(i, 1);
      queuedJobsById.delete(job.id);
      return job;
    }
  }
  return null;
}

/** Starts the thumbnails that waited for a map preview to finish playing. */
export function resumeMapThumbnails(): void {
  drainQueue();
}

function drainQueue(): void {
  if (isPreviewPlaybackActive()) return;
  const caps = getThumbQualityConfig();
  // Always drain high-priority (expanded view / hover preload) jobs first, with higher concurrency
  while (activeCount < caps.maxConcurrentHigh && highQueue.length > 0) {
    const job = pickNextRunnableJob(highQueue, caps.maxConcurrentVideos);
    if (!job) break;
    job.run();
  }
  // Then drain normal background map-pin jobs up to maxConcurrentNormal
  while (activeCount < caps.maxConcurrentNormal && normalQueue.length > 0) {
    const job = pickNextRunnableJob(normalQueue, caps.maxConcurrentVideos);
    if (!job) break;
    job.run();
  }
}

export function clearMapThumbFailedIds(): void {
  failedIds.clear();
}

export function cancelHighPriorityBatch(batchTag: string): void {
  if (!batchTag) return;
  for (let i = highQueue.length - 1; i >= 0; i--) {
    const job = highQueue[i];
    if (job.batchTag === batchTag) {
      highQueue.splice(i, 1);
      queuedJobsById.delete(job.id);
      job.cancel();
    }
  }
}

function promoteQueuedJob(
  id: string,
  priority: MapThumbPriority,
  batchTag?: string,
  front?: boolean,
): void {
  const job = queuedJobsById.get(id);
  if (!job) return;
  if (batchTag && priority === "high") {
    job.batchTag = batchTag;
  }
  if (priority === "high") {
    if (job.priority !== "high") {
      const nIdx = normalQueue.indexOf(job);
      if (nIdx >= 0) normalQueue.splice(nIdx, 1);
      job.priority = "high";
      if (front) highQueue.unshift(job);
      else highQueue.push(job);
    } else if (front) {
      const hIdx = highQueue.indexOf(job);
      if (hIdx > 0) {
        highQueue.splice(hIdx, 1);
        highQueue.unshift(job);
      }
    }
  }
}

export function getCachedMapThumbUrl(video: VideoFile | null | undefined): string | null {
  if (!video) return null;
  const cached = thumbnailCache.get(video.id);
  if (cached) return cached;
  if (isPhoto(video)) return null;
  const strip = filmstripCache.get(video.id);
  if (strip) return strip;
  return null;
}

function drawImageToThumbDataUrl(
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
): string | null {
  if (srcW <= 0 || srcH <= 0) return null;
  const { thumbW, thumbH, jpegQuality } = getThumbQualityConfig();
  const canvas = document.createElement("canvas");
  canvas.width = thumbW;
  canvas.height = thumbH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = thumbW >= 280 ? "high" : "medium";

  // Center-crop cover fit
  const srcRatio = srcW / srcH;
  const dstRatio = thumbW / thumbH;
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcRatio > dstRatio) {
    sw = srcH * dstRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / dstRatio;
    sy = (srcH - sh) / 2;
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, thumbW, thumbH);
  try {
    return canvas.toDataURL("image/jpeg", jpegQuality);
  } catch {
    return null;
  }
}

function loadPhotoElement(url: string, withCors: boolean, timeoutMs: number): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    if (withCors) {
      applyMediaCorsForUrl(img, url);
    }
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

async function generateThumbFromPhoto(video: VideoFile): Promise<string | null> {
  if (!video.file) return null;
  const url = createPlayableMediaUrl(video.file);
  if (!url) return null;
  const isBlob = url.startsWith("blob:") || url.startsWith("data:");
  let keepUrl = false;
  try {
    // First attempt with proper CORS so canvas.toDataURL() can export without tainting
    let img = await loadPhotoElement(url, true, 6000);
    // Some desktop asset protocols reject CORS headers — retry without crossOrigin if needed
    if (!img && !isBlob) {
      img = await loadPhotoElement(url, false, 6000);
    }
    if (!img) return null;
    const dataUrl = drawImageToThumbDataUrl(img, img.naturalWidth, img.naturalHeight);
    if (dataUrl) {
      setThumbnailCacheEntry(video.id, dataUrl);
      return dataUrl;
    }
    // If canvas export is blocked by tainting, return the stable playable URL for non-blob sources
    if (!isBlob) {
      keepUrl = true;
      setThumbnailCacheEntry(video.id, url);
      return url;
    }
    return null;
  } finally {
    if (isBlob && !keepUrl) revokePlayableMediaUrl(url);
  }
}

async function generateThumbFromVideo(video: VideoFile): Promise<string | null> {
  if (!video.file) return null;
  const url = createPlayableMediaUrl(video.file);
  if (!url) return null;
  const isBlob = url.startsWith("blob:") || url.startsWith("data:");
  const vid = document.createElement("video");
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = "metadata";
  applyMediaCorsForUrl(vid, url);

  try {
    const loadedMeta = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), 7000);
      vid.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve(true);
      };
      vid.onerror = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      vid.src = url;
    });
    if (!loadedMeta || vid.videoWidth <= 0 || vid.videoHeight <= 0) return null;

    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    const seekSec = dur > 4 ? Math.min(dur * 0.2, 6) : dur > 0.6 ? 0.3 : 0;

    if (seekSec > 0.05) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 3500);
        vid.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        vid.onerror = () => {
          window.clearTimeout(timer);
          resolve();
        };
        try {
          vid.currentTime = seekSec;
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });
    } else if (vid.readyState < 2) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 2500);
        vid.onloadeddata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        vid.onerror = () => {
          window.clearTimeout(timer);
          resolve();
        };
      });
    }

    const dataUrl = drawImageToThumbDataUrl(vid, vid.videoWidth, vid.videoHeight);
    if (dataUrl) {
      setThumbnailCacheEntry(video.id, dataUrl);
      return dataUrl;
    }
    return null;
  } finally {
    try {
      vid.pause();
      vid.removeAttribute("src");
      vid.load();
    } catch {
      // ignore cleanup error
    }
    if (isBlob) revokePlayableMediaUrl(url);
  }
}

export function requestMapThumbUrl(
  video: VideoFile | null | undefined,
  options?: {
    allowWhileBackgroundPaused?: boolean;
    priority?: MapThumbPriority;
    batchTag?: string;
    front?: boolean;
  },
): Promise<string | null> {
  if (!video) return Promise.resolve(null);
  const existing = getCachedMapThumbUrl(video);
  if (existing) return Promise.resolve(existing);
  if (!video.file) return Promise.resolve(null);

  const priority: MapThumbPriority = options?.priority ?? "normal";
  if (failedIds.has(video.id) && !options?.allowWhileBackgroundPaused) {
    return Promise.resolve(null);
  }
  if (
    !options?.allowWhileBackgroundPaused &&
    (isBackgroundProcessingPaused() || isQueuesPausedForUiOrPlayback())
  ) {
    return Promise.resolve(null);
  }

  const inflight = pendingPromises.get(video.id);
  if (inflight) {
    if (priority === "high") {
      promoteQueuedJob(video.id, "high", options?.batchTag, options?.front);
      drainQueue();
    }
    return inflight;
  }

  const isPhotoJob = isPhoto(video);

  const p = new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (res: string | null) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const run = () => {
      if (settled) return;
      activeCount++;
      if (!isPhotoJob) activeVideoCount++;
      const task = isPhotoJob ? generateThumbFromPhoto(video) : generateThumbFromVideo(video);
      task
        .then((res) => {
          if (!res) failedIds.add(video.id);
          else failedIds.delete(video.id);
          finish(res);
        })
        .catch(() => {
          failedIds.add(video.id);
          finish(null);
        })
        .finally(() => {
          pendingPromises.delete(video.id);
          activeCount = Math.max(0, activeCount - 1);
          if (!isPhotoJob) activeVideoCount = Math.max(0, activeVideoCount - 1);
          drainQueue();
        });
    };

    const cancel = () => {
      pendingPromises.delete(video.id);
      finish(null);
    };

    const caps = getThumbQualityConfig();
    const canRunImmediately =
      !isPreviewPlaybackActive() &&
      (priority === "high" ? activeCount < caps.maxConcurrentHigh : activeCount < caps.maxConcurrentNormal) &&
      (isPhotoJob || activeVideoCount < caps.maxConcurrentVideos);

    if (canRunImmediately) {
      run();
    } else {
      const job: QueuedThumbJob = {
        id: video.id,
        isPhotoJob,
        priority,
        batchTag: options?.batchTag,
        run,
        cancel,
      };
      if (priority === "high") {
        // Evict oldest high-priority job cleanly if cap exceeded (never leave promises hanging!)
        while (highQueue.length >= MAX_HIGH_QUEUE) {
          const evicted = highQueue.shift();
          if (evicted) {
            queuedJobsById.delete(evicted.id);
            evicted.cancel();
          }
        }
        if (options?.front) highQueue.unshift(job);
        else highQueue.push(job);
      } else {
        // Evict oldest normal job cleanly if cap exceeded (never touch highQueue!)
        while (normalQueue.length >= MAX_NORMAL_QUEUE) {
          const evicted = normalQueue.shift();
          if (evicted) {
            queuedJobsById.delete(evicted.id);
            evicted.cancel();
          }
        }
        normalQueue.push(job);
      }
      queuedJobsById.set(video.id, job);
      drainQueue();
    }
  });

  pendingPromises.set(video.id, p);
  return p;
}

/**
 * Prioritize and warm thumbnails for an expanded thumbnail group (or hover preload).
 * Promotes already-queued jobs to the front of the high-priority queue and decodes cached URLs immediately.
 */
export function prioritizeMapThumbnails(
  videos: VideoFile[],
  batchTag: string,
  maxCount: number = 48,
): void {
  if (!videos || videos.length === 0 || maxCount <= 0) return;
  const limit = Math.min(maxCount, videos.length);
  for (let i = 0; i < limit; i++) {
    const v = videos[i];
    if (!v) continue;
    const cached = getCachedMapThumbUrl(v);
    if (cached) {
      getDecodedMapImage(cached);
      continue;
    }
    if (!v.file) continue;
    void requestMapThumbUrl(v, {
      allowWhileBackgroundPaused: true,
      priority: "high",
      batchTag,
    });
  }
  drainQueue();
}

export function getDecodedMapImage(
  url: string | null | undefined,
  onReady?: () => void,
): HTMLImageElement | null {
  if (!url) return null;
  const cached = imageCache.get(url);
  if (cached) {
    // Touch LRU order
    imageCache.delete(url);
    imageCache.set(url, cached);
    if (cached.complete && cached.naturalWidth > 0) return cached;
    return null;
  }

  const img = new Image();
  img.decoding = "async";
  applyMediaCorsForUrl(img, url);
  let retriedPlain = false;
  img.onload = () => {
    onReady?.();
  };
  img.onerror = () => {
    // If CORS load fails on a custom desktop asset protocol, retry once without crossorigin
    if (!retriedPlain && !/^(blob|data):/i.test(url)) {
      retriedPlain = true;
      try {
        img.removeAttribute("crossorigin");
      } catch {
        // ignore
      }
      img.src = url;
      return;
    }
    imageCache.delete(url);
  };
  img.src = url;
  imageCache.set(url, img);

  const maxLoaded = getThumbQualityConfig().maxLoadedImages;
  while (imageCache.size > maxLoaded) {
    const oldestKey = imageCache.keys().next().value;
    if (oldestKey !== undefined) {
      imageCache.delete(oldestKey);
    } else {
      break;
    }
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function clearMapImageElementCache(): void {
  imageCache.clear();
}

/**
 * Gently pre-warm a bounded set of map cluster thumbnails (default 25 max)
 * for instant World View rendering. Never throws; respects deadline & cancel signal.
 */
export async function prewarmMapClusterThumbnails(
  videos: VideoFile[],
  maxCount: number = 25,
  deadlineMs?: number,
  shouldCancel?: () => boolean,
): Promise<number> {
  if (!videos || videos.length === 0 || maxCount <= 0) return 0;
  const limit = Math.min(maxCount, 25, videos.length);
  let readyCount = 0;

  for (let i = 0; i < limit; i++) {
    if (shouldCancel?.()) break;
    if (deadlineMs && Date.now() >= deadlineMs) break;
    const v = videos[i];
    if (!v) continue;

    // Fast path: already cached in memory / hydrated from persisted album records
    const cached = getCachedMapThumbUrl(v);
    if (cached) {
      getDecodedMapImage(cached);
      readyCount++;
      continue;
    }

    // Only attempt direct generation when a File object is available
    if (!v.file) continue;
    try {
      const remaining = deadlineMs ? deadlineMs - Date.now() : 4000;
      if (remaining < 180) break;
      const url = await Promise.race<string | null>([
        requestMapThumbUrl(v, { allowWhileBackgroundPaused: true }),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), Math.min(remaining, 2200))),
      ]);
      if (url) {
        getDecodedMapImage(url);
        readyCount++;
      }
    } catch {
      // ignore individual thumb failure
    }

    // Tiny cooperative yield so startup / video playback stays smooth
    await new Promise<void>((resolve) => window.setTimeout(resolve, 18));
  }

  return readyCount;
}

export function pickRandomIndex(length: number, excludeIndex: number = -1): number {
  if (length <= 1) return 0;
  if (excludeIndex < 0 || excludeIndex >= length) {
    return Math.floor(Math.random() * length);
  }
  const offset = 1 + Math.floor(Math.random() * (length - 1));
  return (excludeIndex + offset) % length;
}

export function hashStringDeterministic(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ============================================================================
// High-Resolution Big Preview Cache (native photos + up to 1280px video frames)
// ============================================================================

export interface HighResMapPreviewEntry {
  url: string;
  width: number;
  height: number;
  isNativePhoto: boolean;
  isBlob: boolean;
}

const highResCache = new Map<string, HighResMapPreviewEntry>();
const highResPending = new Map<string, Promise<HighResMapPreviewEntry | null>>();

export function clearHighResMapPreviewCache(): void {
  for (const entry of highResCache.values()) {
    if (entry.isBlob) {
      try {
        revokePlayableMediaUrl(entry.url);
      } catch {
        // ignore
      }
    }
  }
  highResCache.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener(MEDIA_QUALITY_SETTINGS_EVENT, () => {
    clearHighResMapPreviewCache();
    drainQueue();
  });
}

function setHighResCacheEntry(videoId: string, entry: HighResMapPreviewEntry): void {
  const existing = highResCache.get(videoId);
  if (existing && existing.url !== entry.url && existing.isBlob) {
    try {
      revokePlayableMediaUrl(existing.url);
    } catch {
      // ignore
    }
  }
  highResCache.delete(videoId);
  highResCache.set(videoId, entry);
  const maxCache = getPreviewQualityConfig().maxCache;
  while (highResCache.size > maxCache) {
    const oldestKey = highResCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = highResCache.get(oldestKey);
    highResCache.delete(oldestKey);
    if (evicted?.isBlob) {
      try {
        revokePlayableMediaUrl(evicted.url);
      } catch {
        // ignore
      }
    }
  }
}

export function getCachedHighResMapPreview(
  video: VideoFile | null | undefined,
): HighResMapPreviewEntry | null {
  if (!video) return null;
  const hit = highResCache.get(video.id);
  if (!hit) return null;
  // Touch LRU order
  highResCache.delete(video.id);
  highResCache.set(video.id, hit);
  return hit;
}

async function captureHighResPhotoPreview(video: VideoFile): Promise<HighResMapPreviewEntry | null> {
  if (!video.file) return null;
  const url = createPlayableMediaUrl(video.file);
  if (!url) return null;
  const isBlob = url.startsWith("blob:");
  const pCfg = getPreviewQualityConfig();
  // Pre-decode so the big preview renders instantaneously with zero flash
  let img = await loadPhotoElement(url, true, 5000);
  if (!img && !isBlob) {
    img = await loadPhotoElement(url, false, 5000);
  }
  if (!img) {
    if (isBlob) revokePlayableMediaUrl(url);
    return null;
  }

  const natW = img.naturalWidth || 0;
  const natH = img.naturalHeight || 0;
  if (!pCfg.nativePhotos && natW > 0 && natH > 0 && Math.max(natW, natH) > pCfg.maxDim) {
    try {
      const scale = pCfg.maxDim / Math.max(natW, natH);
      const dstW = Math.max(1, Math.round(natW * scale));
      const dstH = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement("canvas");
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = pCfg.maxDim >= 1024 ? "high" : "medium";
        ctx.drawImage(img, 0, 0, dstW, dstH);
        const dataUrl = canvas.toDataURL("image/jpeg", pCfg.jpegQuality);
        if (isBlob) revokePlayableMediaUrl(url);
        return {
          url: dataUrl,
          width: dstW,
          height: dstH,
          isNativePhoto: false,
          isBlob: false,
        };
      }
    } catch {
      // fall through to native URL if canvas scaling blocked by CORS
    }
  }

  return {
    url,
    width: natW,
    height: natH,
    isNativePhoto: true,
    isBlob,
  };
}

async function captureHighResVideoPreview(video: VideoFile): Promise<HighResMapPreviewEntry | null> {
  if (!video.file) return null;
  const url = createPlayableMediaUrl(video.file);
  if (!url) return null;
  const isBlob = url.startsWith("blob:") || url.startsWith("data:");
  const vid = document.createElement("video");
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = "metadata";
  applyMediaCorsForUrl(vid, url);

  try {
    const loadedMeta = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), 6500);
      vid.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve(true);
      };
      vid.onerror = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      vid.src = url;
    });
    if (!loadedMeta || vid.videoWidth <= 0 || vid.videoHeight <= 0) return null;

    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    const seekSec = dur > 4 ? Math.min(dur * 0.2, 6) : dur > 0.6 ? 0.3 : 0;

    if (seekSec > 0.05) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 3500);
        vid.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        vid.onerror = () => {
          window.clearTimeout(timer);
          resolve();
        };
        try {
          vid.currentTime = seekSec;
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });
    } else if (vid.readyState < 2) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 2500);
        vid.onloadeddata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        vid.onerror = () => {
          window.clearTimeout(timer);
          resolve();
        };
      });
    }

    const pCfg = getPreviewQualityConfig();
    const srcW = vid.videoWidth;
    const srcH = vid.videoHeight;
    const scale = Math.min(1, pCfg.maxDim / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = pCfg.maxDim >= 1024 ? "high" : "medium";
    ctx.drawImage(vid, 0, 0, srcW, srcH, 0, 0, dstW, dstH);
    const dataUrl = canvas.toDataURL("image/jpeg", pCfg.jpegQuality);
    return {
      url: dataUrl,
      width: dstW,
      height: dstH,
      isNativePhoto: false,
      isBlob: false,
    };
  } catch {
    return null;
  } finally {
    try {
      vid.pause();
      vid.removeAttribute("src");
      vid.load();
    } catch {
      // ignore cleanup error
    }
    if (isBlob) revokePlayableMediaUrl(url);
  }
}

export function requestHighResMapPreview(
  video: VideoFile | null | undefined,
): Promise<HighResMapPreviewEntry | null> {
  if (!video) return Promise.resolve(null);
  const cached = getCachedHighResMapPreview(video);
  if (cached) return Promise.resolve(cached);
  if (!video.file) return Promise.resolve(null);

  const existing = highResPending.get(video.id);
  if (existing) return existing;

  const task = (isPhoto(video) ? captureHighResPhotoPreview(video) : captureHighResVideoPreview(video))
    .then((entry) => {
      if (entry) setHighResCacheEntry(video.id, entry);
      return entry;
    })
    .catch(() => null)
    .finally(() => {
      highResPending.delete(video.id);
    });

  highResPending.set(video.id, task);
  return task;
}

