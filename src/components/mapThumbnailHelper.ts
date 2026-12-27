import { VideoFile } from "../types";
import {
  applyMediaCorsForUrl,
  createPlayableMediaUrl,
  filmstripCache,
  isBackgroundProcessingPaused,
  isPhoto,
  isQueuesPausedForUiOrPlayback,
  revokePlayableMediaUrl,
  setThumbnailCacheEntry,
  thumbnailCache,
} from "../utils";

const MAX_CONCURRENT_GENERATIONS = 2;
const MAX_LOADED_IMAGES = 180;
const THUMB_W = 224;
const THUMB_H = 126;

let activeCount = 0;
const pendingPromises = new Map<string, Promise<string | null>>();
const failedIds = new Set<string>();
const queue: Array<() => void> = [];

// Bounded LRU cache of decoded HTMLImageElement instances for canvas 2D & 3D drawing
const imageCache = new Map<string, HTMLImageElement>();

function drainQueue(): void {
  while (activeCount < MAX_CONCURRENT_GENERATIONS && queue.length > 0) {
    const job = queue.shift();
    if (job) job();
  }
}

export function clearMapThumbFailedIds(): void {
  failedIds.clear();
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
  const canvas = document.createElement("canvas");
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Center-crop cover fit
  const srcRatio = srcW / srcH;
  const dstRatio = THUMB_W / THUMB_H;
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
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, THUMB_W, THUMB_H);
  try {
    return canvas.toDataURL("image/jpeg", 0.78);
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
  options?: { allowWhileBackgroundPaused?: boolean },
): Promise<string | null> {
  if (!video) return Promise.resolve(null);
  const existing = getCachedMapThumbUrl(video);
  if (existing) return Promise.resolve(existing);
  if (!video.file) return Promise.resolve(null);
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
  if (inflight) return inflight;

  const p = new Promise<string | null>((resolve) => {
    const run = () => {
      activeCount++;
      const task = isPhoto(video) ? generateThumbFromPhoto(video) : generateThumbFromVideo(video);
      task
        .then((res) => {
          if (!res) failedIds.add(video.id);
          else failedIds.delete(video.id);
          resolve(res);
        })
        .catch(() => {
          failedIds.add(video.id);
          resolve(null);
        })
        .finally(() => {
          pendingPromises.delete(video.id);
          activeCount = Math.max(0, activeCount - 1);
          drainQueue();
        });
    };

    if (activeCount < MAX_CONCURRENT_GENERATIONS) {
      run();
    } else {
      // Cap queue length so fast panning never builds an unbounded backlog
      if (queue.length >= 28) {
        queue.shift();
      }
      queue.push(run);
    }
  });

  pendingPromises.set(video.id, p);
  return p;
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

  if (imageCache.size > MAX_LOADED_IMAGES) {
    const oldestKey = imageCache.keys().next().value;
    if (oldestKey !== undefined) {
      imageCache.delete(oldestKey);
    }
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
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
