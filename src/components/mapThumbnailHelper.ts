import { VideoFile } from "../types";
import {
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

async function generateThumbFromPhoto(video: VideoFile): Promise<string | null> {
  if (!video.file) return null;
  const url = createPlayableMediaUrl(video.file);
  if (!url) return null;
  const isBlob = url.startsWith("blob:");
  try {
    const img = new Image();
    img.decoding = "async";
    const ok = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), 6000);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve(true);
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      img.src = url;
    });
    if (!ok) return null;
    const dataUrl = drawImageToThumbDataUrl(img, img.naturalWidth, img.naturalHeight);
    if (dataUrl) {
      setThumbnailCacheEntry(video.id, dataUrl);
      return dataUrl;
    }
    return null;
  } finally {
    if (isBlob) revokePlayableMediaUrl(url);
  }
}

async function generateThumbFromVideo(video: VideoFile): Promise<string | null> {
  if (!video.file) return null;
  const url = createPlayableMediaUrl(video.file);
  if (!url) return null;
  const isBlob = url.startsWith("blob:");
  const vid = document.createElement("video");
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = "metadata";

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
  if (!video.file || failedIds.has(video.id)) return Promise.resolve(null);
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
      if (queue.length >= 24) {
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
  img.onload = () => {
    onReady?.();
  };
  img.onerror = () => {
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
