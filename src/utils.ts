import { getRepairedUrl } from './repairedCopies';
import { VideoFile, ScanProgress, AlbumScanStats } from './types';
import { formatDisplayVersion, getCurrentDisplayVersion } from './config/version';
import {
  convertNativeFileSrc,
  readNativeFileSlice,
  extractSteamDashThumbnail,
  isTauriDesktop,
  probeFilmstripDuration,
  readFilmstripFrame,
} from './platformFs';
import {
  FILMSTRIP_SETTINGS_EVENT,
  getEffectiveFilmstripPriority,
  getFilmstripSettings,
} from './filmstripSettings';
import { getMediaQualitySettings } from './components/mediaQualitySettings';
import { getFileStoreKey, readPicture, storePicture } from './thumbDiskStore';

export const safeSessionStorage = {
  getItem: (key: string): string | null => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string): void => {
    try {
      sessionStorage.setItem(key, value);
    } catch {}
  },
  removeItem: (key: string): void => {
    try {
      sessionStorage.removeItem(key);
    } catch {}
  },
  clear: (): void => {
    try {
      sessionStorage.clear();
    } catch {}
  }
};

export const safePrompt = (message?: string, _default?: string): string | null => {
  try {
    return window.prompt(message, _default);
  } catch {
    console.warn("window.prompt was blocked.");
    return _default || null;
  }
};

export const safeConfirm = (message?: string): boolean => {
  try {
    return window.confirm(message);
  } catch {
    console.warn("window.confirm was blocked.");
    return true;
  }
};

export const safeAlert = (message?: string): void => {
  try {
    window.alert(message);
  } catch {
    console.warn("window.alert was blocked:", message);
  }
};

export const safeCopyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand when clipboard API is blocked in restricted iframes
  }
  try {
    if (typeof document !== "undefined" && document.body) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.className = "fixed -top-[9999px] -left-[9999px] opacity-0 pointer-events-none";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return Boolean(ok);
    }
  } catch {
    // Ignore fallback copy failure
  }
  return false;
};

export const safeLocalStorage = {
  getItem: (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
  removeItem: (key: string): void => {
    try {
      localStorage.removeItem(key);
    } catch {}
  },
  clear: (): void => {
    try {
      localStorage.clear();
    } catch {}
  },
  getKeys: (): string[] => {
    try {
      return Object.keys(localStorage);
    } catch {
      return [];
    }
  }
};

export let globalDirHandle: any = null;
export const setGlobalDirHandle = (handle: any) => globalDirHandle = handle;
export let globalFocusTime = Date.now();
export const setGlobalFocusTime = (t: number) => {
  if (globalFocusTime === t) return;
  globalFocusTime = t;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('timeline-focus-time-change', { detail: { timestamp: t } }));
  }
};
export const getGlobalFocusTime = () => globalFocusTime;

// --- Metadata Caching for Instant Startup ---
import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';

const METADATA_CACHE_LEGACY_KEY = 'stitch_dvr_metadata_cache';
const METADATA_CACHE_MANIFEST_KEY = 'stitch_dvr_metadata_cache_manifest_v2';
const METADATA_CACHE_CHUNK_PREFIX = 'stitch_dvr_metadata_cache_chunk_v2:';
const METADATA_CACHE_CHUNK_SIZE = 1500;

interface MetadataCacheManifest {
  chunkCount: number;
  totalEntries: number;
  updatedAt: number;
}

export interface PersistedMetadata {
  id?: string;
  duration?: number;
  startTime?: number;
  fps?: number;
  name?: string;
  size?: number;
  lastModified?: number;
  refined?: boolean;
  gpsRefined?: boolean;
  gps?: { lat: number; lng: number } | null;
  locationName?: string | null;
  gpsExtractionVersion?: number;
  cameraModel?: string;
  exposureTime?: string;
  rotation?: number;
  userCalibrated?: boolean;
  timeOffsetHours?: number;
  excluded?: boolean;
}

export const getMediaRotations = (): Record<string, number> => {
  try {
    const saved = safeLocalStorage.getItem('stitch_dvr_media_rotations');
    return saved ? JSON.parse(saved) : {};
  } catch {
    return {};
  }
};

export const setMediaRotation = (fileKey: string, rotation: number) => {
  try {
    const rotations = getMediaRotations();
    rotations[fileKey] = rotation;
    safeLocalStorage.setItem('stitch_dvr_media_rotations', JSON.stringify(rotations));
  } catch {}
};

let memoryMetadataCache = new Map<string, PersistedMetadata>();
let checksumMetadataCache = new Map<string, PersistedMetadata>();
let metadataCacheLoaded = false;

const buildChecksumKey = (name?: string, size?: number): string => {
  if (!name || typeof size !== 'number') return '';
  return `${name.toLowerCase()}-${size}`;
};

const yieldMetadataFlushToUi = (delayMs: number = 8): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, delayMs));
  });

export const loadMetadataCache = async () => {
  if (metadataCacheLoaded) return;
  try {
    let loadedMapSource: Record<string, PersistedMetadata> | null = null;
    const manifest = await idbGet<MetadataCacheManifest>(METADATA_CACHE_MANIFEST_KEY);

    if (manifest && typeof manifest.chunkCount === 'number' && manifest.chunkCount > 0) {
      const merged: Record<string, PersistedMetadata> = {};
      for (let i = 0; i < manifest.chunkCount; i++) {
        const chunk = await idbGet<Record<string, PersistedMetadata>>(`${METADATA_CACHE_CHUNK_PREFIX}${i}`);
        if (chunk && typeof chunk === 'object') {
          Object.assign(merged, chunk);
        }
        if (i + 1 < manifest.chunkCount) {
          await yieldMetadataFlushToUi(0);
        }
      }
      loadedMapSource = merged;
    } else {
      const legacy = await idbGet<Record<string, PersistedMetadata>>(METADATA_CACHE_LEGACY_KEY);
      if (legacy && typeof legacy === 'object') {
        loadedMapSource = legacy;
      }
    }

    if (loadedMapSource) {
      let didPurgeLegacyGps = false;
      const sanitizedEntries: [string, PersistedMetadata][] = Object.entries(loadedMapSource).map(([id, meta]) => {
        if (!meta) return [id, meta];
        const hasValidVersion = meta.gpsExtractionVersion === 2;
        const rawGps: any = meta.gps;
        const hasValidGpsObj =
          rawGps &&
          typeof rawGps === 'object' &&
          typeof rawGps.lat === 'number' &&
          typeof rawGps.lng === 'number' &&
          isFinite(rawGps.lat) &&
          isFinite(rawGps.lng) &&
          rawGps.lat >= -90 &&
          rawGps.lat <= 90 &&
          rawGps.lng >= -180 &&
          rawGps.lng <= 180 &&
          !(Math.abs(rawGps.lat) < 0.00001 && Math.abs(rawGps.lng) < 0.00001);

        if (!hasValidVersion || (rawGps !== undefined && rawGps !== null && !hasValidGpsObj)) {
          if (meta.gpsRefined || meta.gps !== undefined || meta.locationName !== undefined) {
            didPurgeLegacyGps = true;
          }
          const cleaned: PersistedMetadata = {
            ...meta,
            gpsRefined: false,
            gps: undefined,
            locationName: undefined,
            gpsExtractionVersion: undefined,
          };
          if (cleaned.cameraModel === 'Stitch DVR Pro' || cleaned.cameraModel === 'Mobile Camera') {
            delete cleaned.cameraModel;
          }
          if (cleaned.exposureTime === '1/120s') {
            delete cleaned.exposureTime;
          }
          return [id, cleaned];
        }
        return [id, meta];
      });

      memoryMetadataCache = new Map(sanitizedEntries);
      checksumMetadataCache.clear();
      for (const [id, meta] of memoryMetadataCache.entries()) {
        const name = meta.name || id.split('-')[0];
        const size = meta.size;
        if (name && typeof size === 'number') {
          checksumMetadataCache.set(buildChecksumKey(name, size), meta);
        }
      }
      if (didPurgeLegacyGps) {
        cacheSaveDirty = true;
        saveMetadataCache(false);
      }
    }
    metadataCacheLoaded = true;
  } catch (e) {
    console.warn("Failed to load metadata cache", e);
    metadataCacheLoaded = true;
  }
};

type PerfSpanObserver = (subsystem: string, detail: string, durationMs?: number) => void;
let perfSpanObserver: PerfSpanObserver | null = null;
export const registerPerfSpanObserver = (fn: PerfSpanObserver | null) => {
  perfSpanObserver = fn;
};
export const emitPerfSpan = (subsystem: string, detail: string, durationMs?: number) => {
  try {
    perfSpanObserver?.(subsystem, detail, durationMs);
  } catch {
    // Ignore observer errors
  }
};

let cacheSaveTimeout: any = null;
let cacheSaveDirty = false;
let isMetadataFlushActive = false;
let pendingFlushAfterActive: { needed: boolean; force: boolean } = { needed: false, force: false };

export const flushMetadataCache = async (force: boolean = false) => {
  if (cacheSaveTimeout) {
    clearTimeout(cacheSaveTimeout);
    cacheSaveTimeout = null;
  }
  if (!cacheSaveDirty) return;

  if (isMetadataFlushActive) {
    pendingFlushAfterActive.needed = true;
    if (force) pendingFlushAfterActive.force = true;
    return;
  }

  if (!force && (ThumbnailPrioritization.isPlaying || ThumbnailPrioritization.isFullscreenPriorityActive || isUiBusy() || isMouseMoving())) {
    const waitMs = (ThumbnailPrioritization.isPlaying || ThumbnailPrioritization.isFullscreenPriorityActive)
      ? 3500
      : Math.max(800, getMouseIdleRemainingMs() + 250);
    cacheSaveTimeout = setTimeout(() => {
      cacheSaveTimeout = null;
      void flushMetadataCache(false);
    }, waitMs);
    return;
  }

  isMetadataFlushActive = true;
  cacheSaveDirty = false;
  const t0 = performance.now();
  let maxSliceMs = 0;

  try {
    const MAX_PERSISTED_CACHE = 35000;
    const chunks: Record<string, PersistedMetadata>[] = [];
    let currentChunk: Record<string, PersistedMetadata> = {};
    let currentChunkCount = 0;
    let totalCollected = 0;
    let sliceStart = performance.now();

    const pushToChunk = async (k: string, v: PersistedMetadata) => {
      currentChunk[k] = v;
      currentChunkCount++;
      totalCollected++;
      if (currentChunkCount >= METADATA_CACHE_CHUNK_SIZE) {
        chunks.push(currentChunk);
        currentChunk = {};
        currentChunkCount = 0;
        const sliceElapsed = Math.round(performance.now() - sliceStart);
        if (sliceElapsed > maxSliceMs) maxSliceMs = sliceElapsed;
        await yieldMetadataFlushToUi(force ? 0 : 4);
        sliceStart = performance.now();
      }
    };

    if (memoryMetadataCache.size <= MAX_PERSISTED_CACHE) {
      for (const [k, v] of memoryMetadataCache.entries()) {
        if (!v) continue;
        await pushToChunk(k, v);
      }
    } else {
      // For very large 100k+ libraries, persist high-value user/GPS entries first to avoid multi-second IDB stalls
      const seenKeys = new Set<string>();
      for (const [k, v] of memoryMetadataCache.entries()) {
        if (!v) continue;
        if (v.userCalibrated || v.excluded || v.gps || v.timeOffsetHours) {
          seenKeys.add(k);
          await pushToChunk(k, v);
          if (totalCollected >= MAX_PERSISTED_CACHE) break;
        }
      }
      if (totalCollected < MAX_PERSISTED_CACHE) {
        for (const [k, v] of memoryMetadataCache.entries()) {
          if (!v || seenKeys.has(k)) continue;
          if (v.refined && v.duration && v.duration > 0) {
            await pushToChunk(k, v);
            if (totalCollected >= MAX_PERSISTED_CACHE) break;
          }
        }
      }
    }

    if (currentChunkCount > 0) {
      chunks.push(currentChunk);
    }

    const prevManifest = await idbGet<MetadataCacheManifest>(METADATA_CACHE_MANIFEST_KEY);
    const prevChunkCount = prevManifest?.chunkCount ?? 0;

    for (let i = 0; i < chunks.length; i++) {
      const writeStart = performance.now();
      await idbSet(`${METADATA_CACHE_CHUNK_PREFIX}${i}`, chunks[i]);
      const sliceElapsed = Math.round(performance.now() - writeStart);
      if (sliceElapsed > maxSliceMs) maxSliceMs = sliceElapsed;

      if (i + 1 < chunks.length) {
        const busyNow = !force && (ThumbnailPrioritization.isPlaying || ThumbnailPrioritization.isFullscreenPriorityActive || isUiBusy() || isMouseMoving());
        await yieldMetadataFlushToUi(force ? 2 : busyNow ? 45 : 10);
      }
    }

    await idbSet(METADATA_CACHE_MANIFEST_KEY, {
      chunkCount: chunks.length,
      totalEntries: totalCollected,
      updatedAt: Date.now(),
    } satisfies MetadataCacheManifest);

    if (prevChunkCount > chunks.length) {
      for (let i = chunks.length; i < prevChunkCount; i++) {
        await idbDel(`${METADATA_CACHE_CHUNK_PREFIX}${i}`).catch(() => {});
      }
    }
    // Remove legacy monolith key after sharded write succeeds so IndexedDB doesn't hold duplicate 35k copies
    await idbDel(METADATA_CACHE_LEGACY_KEY).catch(() => {});

    const dt = Math.round(performance.now() - t0);
    if (dt >= 8) {
      emitPerfSpan(
        "CACHE",
        `flushMetadataCache (${totalCollected}/${memoryMetadataCache.size} items in ${chunks.length} chunks, max slice ${maxSliceMs}ms)`,
        dt,
      );
    }
  } catch (e) {
  } finally {
    isMetadataFlushActive = false;
    if (pendingFlushAfterActive.needed || cacheSaveDirty) {
      const shouldForce = pendingFlushAfterActive.force;
      pendingFlushAfterActive = { needed: false, force: false };
      cacheSaveDirty = true;
      if (shouldForce) {
        void flushMetadataCache(true);
      } else {
        saveMetadataCache(false);
      }
    }
  }
};

export const saveMetadataCache = (immediate: boolean = false) => {
  cacheSaveDirty = true;
  if (immediate) {
    void flushMetadataCache(true);
    return;
  }
  if (cacheSaveTimeout) return;
  cacheSaveTimeout = setTimeout(() => {
    cacheSaveTimeout = null;
    void flushMetadataCache(false);
  }, 4000);
};

// Lightweight coordinator to keep UI clicks, scrubbing, and active video playback Priority 1
export const THUMB_IDLE_CONFIG_KEY = "stitch_dvr_thumb_idle_config";
export const THUMB_IDLE_CONFIG_EVENT = "stitch-thumb-idle-config-changed";
export const MOUSE_IDLE_EVENT = "stitch-mouse-idle";
export const MOUSE_IDLE_HALT_MS = 500;

export interface ThumbIdleConfig {
  mouseIdleHaltEnabled: boolean;
  mouseIdleDelayMs: number;
  prioritizeVisibleOnIdle: boolean;
  pauseVisibleDuringMouseMove: boolean;
  visibleThumbConcurrency: number;
  thumbnailTimeoutMs: number;
  showThumbnailTimeoutPrompts: boolean;
}

export const DEFAULT_THUMB_IDLE_CONFIG: ThumbIdleConfig = {
  mouseIdleHaltEnabled: true,
  mouseIdleDelayMs: 500,
  prioritizeVisibleOnIdle: true,
  pauseVisibleDuringMouseMove: true,
  visibleThumbConcurrency: 2,
  thumbnailTimeoutMs: 20000,
  showThumbnailTimeoutPrompts: true,
};

let cachedThumbIdleConfig: ThumbIdleConfig | null = null;

const normalizeThumbIdleConfig = (raw?: Partial<ThumbIdleConfig> | null): ThumbIdleConfig => {
  const delay = Number(raw?.mouseIdleDelayMs);
  const conc = Number(raw?.visibleThumbConcurrency);
  const timeout = Number(raw?.thumbnailTimeoutMs);
  return {
    mouseIdleHaltEnabled: raw?.mouseIdleHaltEnabled !== undefined ? Boolean(raw.mouseIdleHaltEnabled) : DEFAULT_THUMB_IDLE_CONFIG.mouseIdleHaltEnabled,
    mouseIdleDelayMs: Number.isFinite(delay) ? Math.min(5000, Math.max(50, Math.round(delay))) : DEFAULT_THUMB_IDLE_CONFIG.mouseIdleDelayMs,
    prioritizeVisibleOnIdle: raw?.prioritizeVisibleOnIdle !== undefined ? Boolean(raw.prioritizeVisibleOnIdle) : DEFAULT_THUMB_IDLE_CONFIG.prioritizeVisibleOnIdle,
    pauseVisibleDuringMouseMove: raw?.pauseVisibleDuringMouseMove !== undefined ? Boolean(raw.pauseVisibleDuringMouseMove) : DEFAULT_THUMB_IDLE_CONFIG.pauseVisibleDuringMouseMove,
    visibleThumbConcurrency: Number.isFinite(conc) ? Math.min(4, Math.max(1, Math.round(conc))) : DEFAULT_THUMB_IDLE_CONFIG.visibleThumbConcurrency,
    thumbnailTimeoutMs: Number.isFinite(timeout) ? Math.min(180000, Math.max(5000, Math.round(timeout))) : DEFAULT_THUMB_IDLE_CONFIG.thumbnailTimeoutMs,
    showThumbnailTimeoutPrompts: raw?.showThumbnailTimeoutPrompts !== undefined ? Boolean(raw.showThumbnailTimeoutPrompts) : DEFAULT_THUMB_IDLE_CONFIG.showThumbnailTimeoutPrompts,
  };
};

export const getThumbIdleConfig = (): ThumbIdleConfig => {
  if (cachedThumbIdleConfig) return cachedThumbIdleConfig;
  try {
    const raw = safeLocalStorage.getItem(THUMB_IDLE_CONFIG_KEY);
    if (raw) {
      cachedThumbIdleConfig = normalizeThumbIdleConfig(JSON.parse(raw));
      return cachedThumbIdleConfig;
    }
  } catch {
    // Fallback to defaults
  }
  cachedThumbIdleConfig = { ...DEFAULT_THUMB_IDLE_CONFIG };
  return cachedThumbIdleConfig;
};

export const saveThumbIdleConfig = (partial: Partial<ThumbIdleConfig>): ThumbIdleConfig => {
  const next = normalizeThumbIdleConfig({ ...getThumbIdleConfig(), ...partial });
  cachedThumbIdleConfig = next;
  safeLocalStorage.setItem(THUMB_IDLE_CONFIG_KEY, JSON.stringify(next));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(THUMB_IDLE_CONFIG_EVENT, { detail: next }));
    // Immediately re-evaluate queues with updated settings
    pumpVideoThumbQueue();
    pumpPhotoThumbQueue();
    void processFilmstripQueue();
  }
  return next;
};

export const resetThumbIdleConfig = (): ThumbIdleConfig => {
  return saveThumbIdleConfig({ ...DEFAULT_THUMB_IDLE_CONFIG });
};

export const getMouseIdleHaltMs = (): number => {
  return getThumbIdleConfig().mouseIdleDelayMs;
};

let uiBusyUntil = 0;
let viewTransitionBusyUntil = 0;
let mapWorkBusyCount = 0;
let mapWorkBusyUntil = 0;
let playbackBufferingUntil = 0;
let playbackSettlingUntil = 0;
let playbackUnderPressureUntil = 0;
let footageScrubCancelledUntilPause = false;
let lastMouseMoveAt = 0;
let lastMouseClientX = -1;
let lastMouseClientY = -1;
let activeVideoFilmstripHoldUntil = 0;
let activeVideoDwellId: string | null = null;
let activeVideoShownAt = 0;
let mouseIdleDispatchTimer: ReturnType<typeof setTimeout> | null = null;
let uiListenersInstalled = false;

export const installUiActivityListeners = () => {
  if (uiListenersInstalled || typeof window === "undefined") return;
  uiListenersInstalled = true;
  const markBrief = () => {
    const target = performance.now() + 350;
    if (target > uiBusyUntil) uiBusyUntil = target;
  };
  const markWheel = () => {
    const target = performance.now() + 450;
    if (target > uiBusyUntil) uiBusyUntil = target;
  };
  const scheduleIdleWake = () => {
    if (mouseIdleDispatchTimer !== null) {
      clearTimeout(mouseIdleDispatchTimer);
      mouseIdleDispatchTimer = null;
    }
    const cfg = getThumbIdleConfig();
    if (!cfg.mouseIdleHaltEnabled) return;
    mouseIdleDispatchTimer = setTimeout(() => {
      mouseIdleDispatchTimer = null;
      const latestCfg = getThumbIdleConfig();
      if (latestCfg.mouseIdleHaltEnabled && performance.now() - lastMouseMoveAt < latestCfg.mouseIdleDelayMs - 10) {
        scheduleIdleWake();
        return;
      }
      window.dispatchEvent(new CustomEvent(MOUSE_IDLE_EVENT));
      if (!(ThumbnailPrioritization.isPlaying && ThumbnailPrioritization.isFullscreenPriorityActive)) {
        pumpVideoThumbQueue();
        pumpPhotoThumbQueue();
        void processFilmstripQueue();
      }
    }, cfg.mouseIdleDelayMs + 15);
  };
  const markPointerMotion = (e: PointerEvent | MouseEvent) => {
    if (typeof e.clientX === "number" && typeof e.clientY === "number") {
      if (e.clientX === lastMouseClientX && e.clientY === lastMouseClientY) {
        return;
      }
      lastMouseClientX = e.clientX;
      lastMouseClientY = e.clientY;
    }
    lastMouseMoveAt = performance.now();
    scheduleIdleWake();
  };
  window.addEventListener("pointerdown", markBrief, { passive: true, capture: true });
  window.addEventListener("keydown", markBrief, { passive: true, capture: true });
  window.addEventListener("wheel", markWheel, { passive: true, capture: true });
  window.addEventListener("scroll", markWheel, { passive: true, capture: true });
  window.addEventListener("pointermove", markPointerMotion as EventListener, { passive: true, capture: true });
  window.addEventListener("mousemove", markPointerMotion as EventListener, { passive: true, capture: true });
};

if (typeof window !== "undefined") {
  installUiActivityListeners();
}

export const markUiActivity = (durationMs: number = 400) => {
  const target = performance.now() + durationMs;
  if (target > uiBusyUntil) uiBusyUntil = target;
};

export const isUiBusy = (): boolean => {
  return ThumbnailPrioritization.isScrubbing || performance.now() < uiBusyUntil;
};

export const isMouseMoving = (withinMs?: number): boolean => {
  const cfg = getThumbIdleConfig();
  if (!cfg.mouseIdleHaltEnabled) return false;
  if (lastMouseMoveAt === 0) return false;
  const threshold = withinMs !== undefined ? withinMs : cfg.mouseIdleDelayMs;
  return performance.now() - lastMouseMoveAt < threshold;
};

export const getMouseIdleRemainingMs = (requiredIdleMs?: number): number => {
  const cfg = getThumbIdleConfig();
  if (!cfg.mouseIdleHaltEnabled) return 0;
  if (lastMouseMoveAt === 0) return 0;
  const threshold = requiredIdleMs !== undefined ? requiredIdleMs : cfg.mouseIdleDelayMs;
  return Math.max(0, threshold - (performance.now() - lastMouseMoveAt));
};

export const isMouseIdle = (requiredIdleMs?: number): boolean => {
  return !isMouseMoving(requiredIdleMs);
};

export const notifyActiveVideoInteraction = (holdMs: number = 500) => {
  const target = performance.now() + holdMs;
  if (target > activeVideoFilmstripHoldUntil) {
    activeVideoFilmstripHoldUntil = target;
  }
};

export const getActiveVideoFilmstripHoldRemainingMs = (): number => {
  return Math.max(0, activeVideoFilmstripHoldUntil - performance.now());
};

export const isActiveVideoFilmstripHeldOff = (): boolean => {
  return performance.now() < activeVideoFilmstripHoldUntil;
};

export const syncActiveVideoDwell = (videoId?: string | null) => {
  const nextId = videoId || null;
  if (nextId !== activeVideoDwellId) {
    activeVideoDwellId = nextId;
    activeVideoShownAt = nextId ? performance.now() : 0;
  }
};

export const resetActiveVideoDwell = () => {
  if (activeVideoDwellId) {
    activeVideoShownAt = performance.now();
  }
};

export const getActiveVideoUpDurationMs = (): number => {
  if (!activeVideoDwellId || activeVideoShownAt <= 0) return 0;
  return Math.max(0, performance.now() - activeVideoShownAt);
};

export const getActiveVideoFilmstripDwellRemainingMs = (): number => {
  return Math.max(0, getFilmstripSettings().startDelaySec * 1000 - getActiveVideoUpDurationMs());
};

export const beginViewTransitionBusy = (durationMs: number = 550) => {
  const now = performance.now();
  const target = now + Math.max(150, durationMs);
  if (target > viewTransitionBusyUntil) viewTransitionBusyUntil = target;
  if (target > uiBusyUntil) uiBusyUntil = target;
  setTimeout(() => {
    if (!isQueuesPausedForUiOrPlayback()) {
      pumpVideoThumbQueue();
      pumpPhotoThumbQueue();
      void processFilmstripQueue();
    }
  }, Math.max(160, durationMs + 25));
};

export const isViewTransitionBusy = (): boolean => {
  return performance.now() < viewTransitionBusyUntil;
};

export const setMapWorkBusy = (busy: boolean, fallbackMs: number = 1200) => {
  if (busy) {
    mapWorkBusyCount += 1;
    const target = performance.now() + Math.max(200, fallbackMs);
    if (target > mapWorkBusyUntil) mapWorkBusyUntil = target;
  } else {
    mapWorkBusyCount = Math.max(0, mapWorkBusyCount - 1);
    if (mapWorkBusyCount === 0) {
      mapWorkBusyUntil = 0;
      if (!isQueuesPausedForUiOrPlayback()) {
        pumpVideoThumbQueue();
        pumpPhotoThumbQueue();
        void processFilmstripQueue();
      }
    }
  }
};

let mapThumbWorkUntil = 0;
/** Said again and again while the map is on screen and still has thumbnails to make. */
export const noteMapThumbWork = (isLeft: boolean): void => {
  mapThumbWorkUntil = isLeft ? performance.now() + 2500 : 0;
};
/** True while thumbnails for the map on screen go before those of the player, Cinema and Albums. */
export const hasMapThumbWork = (): boolean =>
  performance.now() < mapThumbWorkUntil && !ThumbnailPrioritization.isPlaying;

export const isMapWorkBusy = (): boolean => {
  if (mapWorkBusyCount <= 0) return false;
  if (performance.now() >= mapWorkBusyUntil) {
    mapWorkBusyCount = 0;
    mapWorkBusyUntil = 0;
    return false;
  }
  return true;
};

export const setPlaybackBuffering = (active: boolean, holdMs: number = 3500) => {
  if (active) {
    const target = performance.now() + Math.max(400, holdMs);
    if (target > playbackBufferingUntil) playbackBufferingUntil = target;
    ThumbnailPrioritization.isPlaybackBuffering = true;
    reportPlaybackDecodePressure(Math.max(holdMs, 4500));
  } else {
    playbackBufferingUntil = 0;
    ThumbnailPrioritization.isPlaybackBuffering = false;
    clearPlaybackDecodePressure();
    if (!isQueuesPausedForUiOrPlayback()) {
      pumpVideoThumbQueue();
      pumpPhotoThumbQueue();
      void processFilmstripQueue();
    }
  }
};

export const isPlaybackBufferingActive = (): boolean => {
  if (playbackBufferingUntil <= 0) return false;
  if (performance.now() >= playbackBufferingUntil) {
    playbackBufferingUntil = 0;
    ThumbnailPrioritization.isPlaybackBuffering = false;
    return false;
  }
  return true;
};

let gpsBatchYieldCount = 0;
let diagHighPriorityActive = false;
let diagHighPriorityYieldCount = 0;

export const beginBackgroundQueueYield = (): void => {
  gpsBatchYieldCount += 1;
};

export const endBackgroundQueueYield = (): void => {
  gpsBatchYieldCount = Math.max(0, gpsBatchYieldCount - 1);
  if (gpsBatchYieldCount === 0 && !isQueuesPausedForUiOrPlayback()) {
    pumpVideoThumbQueue();
    pumpPhotoThumbQueue();
    void processFilmstripQueue();
  }
};

export const setDiagHighPriorityActive = (active: boolean): void => {
  diagHighPriorityActive = Boolean(active);
};

export const isDiagHighPriorityActive = (): boolean => diagHighPriorityActive;

export const beginDiagPriorityYield = (): void => {
  diagHighPriorityYieldCount += 1;
};

export const endDiagPriorityYield = (): void => {
  diagHighPriorityYieldCount = Math.max(0, diagHighPriorityYieldCount - 1);
  if (diagHighPriorityYieldCount === 0 && !isQueuesPausedForUiOrPlayback()) {
    pumpVideoThumbQueue();
    pumpPhotoThumbQueue();
    void processFilmstripQueue();
  }
};

export const isGpsBatchYieldActive = (): boolean => gpsBatchYieldCount > 0;

const isUiPausingQueues = (): boolean =>
  isBackgroundProcessingPaused() ||
  gpsBatchYieldCount > 0 ||
  diagHighPriorityYieldCount > 0 ||
  isViewTransitionBusy() ||
  isMapWorkBusy() ||
  isPlaybackBufferingActive() ||
  ThumbnailPrioritization.isScrubbing;

export const isQueuesPausedForUiOrPlayback = (): boolean => {
  if (isUiPausingQueues()) return true;
  if (ThumbnailPrioritization.isPlaying && shouldSuppressSecondaryDecodersDuringPlayback()) {
    return true;
  }
  return false;
};

export const cancelFootageScrubUntilPause = () => {
  footageScrubCancelledUntilPause = true;
};

export const resetFootageScrubCancelOnPause = () => {
  footageScrubCancelledUntilPause = false;
};

export const isFootageScrubCancelledUntilPause = (): boolean => {
  return footageScrubCancelledUntilPause;
};

let playbackChoppyUntil = 0;

/**
 * Playback has trouble. `isChoppy` is false for early signs nobody can see, such as one dropped frame:
 * they stop work on the graphics card, but not the thumbnails the processor makes.
 */
export const reportPlaybackDecodePressure = (holdMs: number = 5500, isChoppy: boolean = true) => {
  const target = performance.now() + holdMs;
  if (target > playbackUnderPressureUntil) playbackUnderPressureUntil = target;
  if (ThumbnailPrioritization.isPlaying) {
    if (isChoppy) {
      playbackChoppyUntil = Math.max(playbackChoppyUntil, target);
      backOffPlaybackThumbs();
    }
    footageScrubCancelledUntilPause = true;
  }
};

export const clearPlaybackDecodePressure = () => {
  playbackUnderPressureUntil = 0;
  playbackChoppyUntil = 0;
};

export const isPlaybackPressureActive = (): boolean => {
  return performance.now() < playbackUnderPressureUntil;
};

export const shouldSuppressSecondaryDecodersDuringPlayback = (): boolean => {
  if (!ThumbnailPrioritization.isPlaying) return false;
  if (isPlaybackBufferingActive()) return true;
  if (isPlaybackPressureActive()) return true;
  if (ThumbnailPrioritization.prebufferInFlight) return true;
  const rawPlaybackPrio = safeLocalStorage.getItem("stitch_dvr_playback_priority");
  const isExclusive =
    rawPlaybackPrio === "ultra" || ThumbnailPrioritization.isFullscreenPriorityActive;
  if (isExclusive && ThumbnailPrioritization.isActiveVideoHevcOr4k) {
    return true;
  }
  return false;
};

/** Like the check above, but for filmstrips, which follow the user's Filmstrip Creation Priority. */
export const shouldHoldFilmstripDuringPlayback = (): boolean => {
  if (!ThumbnailPrioritization.isPlaying) return false;
  const level = getEffectiveFilmstripPriority();
  if (level === "off" || isPlaybackBufferingActive()) return true;
  if (level === "aggressive") return false;
  if (level === "passive") return shouldSuppressSecondaryDecodersDuringPlayback();
  if (isPlaybackPressureActive()) return true;
  // Balanced: a second 4K/HEVC decode on the graphics card is only a problem when filmstrips use it too
  return (
    !isFilmstripCpuEngineSelected() &&
    ThumbnailPrioritization.isActiveVideoHevcOr4k &&
    (ThumbnailPrioritization.isFullscreenPriorityActive ||
      safeLocalStorage.getItem("stitch_dvr_playback_priority") === "ultra")
  );
};

/** Thumbnails that follow the filmstrips' rules, because FFmpeg makes them on the processor. */
const isThumbCpuEngineSelected = (): boolean =>
  isTauriDesktop() && getFilmstripSettings().engine !== "gpu";

const THUMB_BACKOFF_MIN_MS = 15000;
const THUMB_BACKOFF_MAX_MS = 120000;
let lastPlaybackThumbAt = -Infinity;
let thumbBackoffMs = 0;
let thumbBackoffUntil = -Infinity;

/**
 * Playback got choppy. When a thumbnail was being read shortly before, thumbnails are the likely
 * cause (often they share a drive with the playing video), so they stay away longer each time.
 */
const backOffPlaybackThumbs = (): void => {
  const now = performance.now();
  if (now < thumbBackoffUntil || now - lastPlaybackThumbAt > 4000) return;
  const isRepeat = now - thumbBackoffUntil < THUMB_BACKOFF_MAX_MS;
  thumbBackoffMs = isRepeat ? Math.min(THUMB_BACKOFF_MAX_MS, thumbBackoffMs * 2) : THUMB_BACKOFF_MIN_MS;
  thumbBackoffUntil = now + thumbBackoffMs;
  emitPerfSpan("ENGINE", `Playback got choppy, thumbnails wait ${Math.round(thumbBackoffMs / 1000)} s`);
};

/** Playing: the settings or full screen rule thumbnails out, so the remaining filmstrips need not wait for them. */
export const areThumbsRuledOutWhilePlaying = (): boolean =>
  ThumbnailPrioritization.isPlaying &&
  (!isThumbCpuEngineSelected() ||
    getEffectiveFilmstripPriority() === "off" ||
    ThumbnailPrioritization.isFullscreenPriorityActive);

/**
 * While a video plays, thumbnails on screen are made only on the processor, one at a time, and only
 * as long as playback stays smooth. Unlike filmstrips, no priority setting overrides that; only the
 * mouse on the Gapless bar does, see pumpForcedThumbQueue.
 */
export const shouldHoldVisibleThumbsDuringPlayback = (): boolean =>
  ThumbnailPrioritization.isPlaying &&
  (areThumbsRuledOutWhilePlaying() ||
    isPlaybackBufferingActive() ||
    performance.now() < playbackChoppyUntil ||
    performance.now() < thumbBackoffUntil ||
    ThumbnailPrioritization.prebufferInFlight ||
    isPlaybackSettling() ||
    getActiveVideoFilmstripDwellRemainingMs() > 0);

/** Playing: the visible thumbnails may be made now, because the filmstrips due before them are done. */
const canMakeVisibleThumbsWhilePlaying = (): boolean =>
  ThumbnailPrioritization.isPlaying &&
  !shouldHoldVisibleThumbsDuringPlayback() &&
  !isUiPausingQueues() &&
  !isActiveVideoFilmstripHeldOff() &&
  activeFilmstripWorkers === 0 &&
  !hasForcedThumbWork() &&
  !isFilmstripAheadOfThumbs();

/** Rest after a thumbnail while playing: short on a fast drive, longer when reading was slow. */
const getPlaybackThumbRestMs = (tookMs: number): number => {
  const level = getEffectiveFilmstripPriority();
  const base = level === "aggressive" ? 40 : level === "balanced" ? 200 : 600;
  return Math.min(4000, Math.max(base, tookMs > 700 ? tookMs * 2 : 0));
};

/** Whether even the preview under the mouse has to wait while a video plays. */
const shouldHoldHoverThumbDuringPlayback = (): boolean => {
  if (!ThumbnailPrioritization.isPlaying) return false;
  if (isThumbCpuEngineSelected() && ["aggressive", "balanced"].includes(getEffectiveFilmstripPriority())) {
    return shouldHoldFilmstripDuringPlayback();
  }
  return footageScrubCancelledUntilPause || shouldSuppressSecondaryDecodersDuringPlayback();
};

export const isCurrentVideoFilmstripPlayingPriorityReady = (): boolean => {
  if (isBackgroundProcessingPaused()) return false;
  if (shouldSuppressSecondaryDecodersDuringPlayback()) return false;
  if (ThumbnailPrioritization.activeFilmstripVisible === false) return false;
  if (!ThumbnailPrioritization.activeVideo?.file) return false;
  if (ThumbnailPrioritization.isScrubbing || isActiveVideoFilmstripHeldOff()) return false;
  return getActiveVideoFilmstripDwellRemainingMs() <= 0;
};

/**
 * How many upcoming filmstrips go before the visible thumbnails: the next one while playing. While
 * paused only the filmstrip on screen does.
 */
export const getFilmstripsBeforeThumbs = (): number => (ThumbnailPrioritization.isPlaying ? 1 : 0);
let nearFilmstripsMissing = false;

/** The player reports whether one of the nearest upcoming filmstrips still has to be made. */
export const setNearFilmstripsMissing = (missing: boolean): void => {
  if (nearFilmstripsMissing === missing) return;
  nearFilmstripsMissing = missing;
  if (!missing && videoThumbQueue.length > 0) scheduleVideoThumbPump(20);
};

const isFilmstripAheadOfThumbs = (): boolean => {
  if (!isThumbCpuEngineSelected()) return activeFilmstripWorkers > 0;
  // Paused: the graphics card makes the filmstrip on screen while the processor makes thumbnails
  if (areBothEnginesFree()) return false;
  if ([...runningFilmstrips].some((r) => getFilmstripKind(r.item) === "active")) return true;
  return nearFilmstripsMissing && !getFilmstripWait("ahead");
};

/** Visible thumbnails are queued or being made. */
export const hasVisibleThumbWork = (): boolean =>
  visibleThumbsRunning > 0 ||
  videoThumbQueue.some((q) => q.priorityTier !== 'background') ||
  photoThumbQueue.some((q) => q.priorityTier !== 'background');

export const notifyPlaybackTransition = (settleMs: number = 650) => {
  const target = performance.now() + settleMs;
  if (target > playbackSettlingUntil) playbackSettlingUntil = target;
};

export const isPlaybackSettling = (): boolean => {
  return performance.now() < playbackSettlingUntil;
};

export const BACKGROUND_PROCESSING_PAUSE_KEY = "stitch_dvr_background_processing_paused";
export const BACKGROUND_PROCESSING_PAUSE_EVENT = "stitch-background-processing-pause-changed";

// Background processing pause is strictly session-only (never persisted across app restarts or album loads)
let backgroundProcessingPausedState = false;
let previewPlaybackActive = false;
if (typeof window !== "undefined") {
  safeLocalStorage.removeItem(BACKGROUND_PROCESSING_PAUSE_KEY);
}

export const isBackgroundProcessingPaused = (): boolean => {
  return backgroundProcessingPausedState || previewPlaybackActive;
};

/** Only the user's own pause button, without the pause that a playing map preview asks for. */
export const isBackgroundProcessingPausedByUser = (): boolean => backgroundProcessingPausedState;

/** While a map preview plays, thumbnails, filmstrips and scans wait so that it plays smoothly. */
export const setPreviewPlaybackActive = (active: boolean): void => {
  if (previewPlaybackActive === active) return;
  previewPlaybackActive = active;
  if (!active && !isQueuesPausedForUiOrPlayback()) {
    pumpVideoThumbQueue();
    pumpPhotoThumbQueue();
    void processFilmstripQueue();
  }
};
export const isPreviewPlaybackActive = (): boolean => previewPlaybackActive;

export const waitForUiIdle = async (maxWaitMs: number = 1200): Promise<void> => {
  const deadline = performance.now() + maxWaitMs;
  while (isUiBusy() && performance.now() < deadline) {
    await new Promise((r) => setTimeout(r, 120));
  }
};

export const ThumbnailPrioritization = {
  visibleVideos: [] as any[],
  activeVideo: null as any | null,
  activeFilmstripVisible: true,
  hoveredVideo: null as any | null,
  hoveredTime: 0,
  isScrubbing: false,
  isPlaying: false,
  /** What decodes the playing video. */
  videoDecoder: "gpu" as "gpu" | "cpu",
  isFullscreenPriorityActive: false,
  isPlaybackBuffering: false,
  controlsHiddenDuringPlayback: false,
  isActiveVideoHevcOr4k: false,
  prebufferInFlight: false,
  albumViewThumbPriorityActive: false,
  activeLoadedAlbumId: null as string | null,
  userPriorityIds: new Set<string>(),
  forceRenderAllActive: false,
  lastInteractedId: null as string | null,
  lastInteractedTime: 0,
  syncVisiblePriorityIds(ids: Iterable<string>) {
    if (this.forceRenderAllActive) {
      for (const id of ids) {
        if (id) this.userPriorityIds.add(id);
      }
      return;
    }
    const nextSet = new Set<string>();
    for (const id of ids) {
      if (id) nextSet.add(id);
    }
    this.userPriorityIds = nextSet;
  },
  tagPriorityId(id: string) {
    if (id) {
      this.userPriorityIds.add(id);
      this.lastInteractedId = id;
      this.lastInteractedTime = Date.now();
    }
  },
  tagPriorityRange(videos: any[], targetVideoOrId: any, neighborCount: number = 3) {
    if (!targetVideoOrId) return;
    const targetId = typeof targetVideoOrId === "string" ? targetVideoOrId : targetVideoOrId.id;
    if (!targetId) return;
    this.userPriorityIds.add(targetId);
    this.lastInteractedId = targetId;
    this.lastInteractedTime = Date.now();

    if (Array.isArray(videos) && videos.length > 0) {
      const idx = videos.findIndex((v: any) => v && v.id === targetId);
      if (idx !== -1) {
        const start = Math.max(0, idx - neighborCount);
        const end = Math.min(videos.length - 1, idx + neighborCount);
        for (let i = start; i <= end; i++) {
          if (videos[i]?.id) {
            this.userPriorityIds.add(videos[i].id);
          }
        }
      }
    }
  },
  forceRenderAllVisible(allVideos?: any[]) {
    this.forceRenderAllActive = true;
    thumbnailFailCountMap.clear();
    filmstripFailCountMap.clear();
    const listToTag = (allVideos && allVideos.length > 0) ? allVideos : this.visibleVideos;
    if (Array.isArray(listToTag)) {
      for (const v of listToTag) {
        if (v?.id) {
          this.userPriorityIds.add(v.id);
          const cached = thumbnailCache.get(v.id);
          if (!cached || cached === "error") {
            thumbnailCache.delete(v.id);
            thumbnailStageMap.delete(v.id);
          }
          const fsCached = filmstripCache.get(v.id);
          if (!fsCached || fsCached === "error") {
            filmstripCache.delete(v.id);
          }
        }
      }
    }
    if (Array.isArray(this.visibleVideos)) {
      for (const v of this.visibleVideos) {
        if (v?.id) {
          this.userPriorityIds.add(v.id);
          const cached = thumbnailCache.get(v.id);
          if (!cached || cached === "error") {
            thumbnailCache.delete(v.id);
            thumbnailStageMap.delete(v.id);
          }
          const fsCached = filmstripCache.get(v.id);
          if (!fsCached || fsCached === "error") {
            filmstripCache.delete(v.id);
          }
        }
      }
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("force-render-start"));
    }
  }
};

export const getCachedMetadata = (
  id: string,
  hint?: { name?: string; size?: number; lastModified?: number }
): PersistedMetadata | undefined => {
  const direct = memoryMetadataCache.get(id);
  if (direct && direct.refined && direct.duration !== undefined && direct.duration > 0) {
    return direct;
  }

  // Fallback to name-and-size checksum lookup (hyper fast across modified date shifts / file copies)
  const name = hint?.name || id.split('-')[0];
  const size = hint?.size !== undefined ? hint.size : (function() {
    const parts = id.split('-');
    const s = parseInt(parts[1], 10);
    return isNaN(s) ? undefined : s;
  })();

  if (name && typeof size === 'number') {
    const byChecksum = checksumMetadataCache.get(buildChecksumKey(name, size));
    if (byChecksum && byChecksum.refined && byChecksum.duration !== undefined && byChecksum.duration > 0) {
      return byChecksum;
    }
  }

  return direct;
};

export const updateCachedMetadata = (
  id: string,
  data: Partial<PersistedMetadata>,
  deferSave: boolean = false
) => {
  const existing = memoryMetadataCache.get(id) || {};
  const merged: PersistedMetadata = { ...existing, ...data, id };
  memoryMetadataCache.set(id, merged);
  const name = merged.name || id.split('-')[0];
  const size = merged.size;
  if (name && typeof size === 'number') {
    checksumMetadataCache.set(buildChecksumKey(name, size), merged);
  }
  if (!deferSave) {
    saveMetadataCache();
  } else {
    cacheSaveDirty = true;
  }
};

export const exportMediaDatabaseLines = (): string[] => {
  const lines: string[] = [];
  for (const [id, meta] of memoryMetadataCache.entries()) {
    if (meta && meta.refined && meta.duration !== undefined && meta.duration > 0) {
      const entryObj = {
        id,
        name: meta.name || id.split('-')[0],
        size: meta.size,
        lastModified: meta.lastModified,
        duration: Math.round(meta.duration * 1000) / 1000,
        startTime: meta.startTime,
        fps: meta.fps,
        refined: true,
        rotation: meta.rotation,
        cameraModel: meta.cameraModel,
        timeOffsetHours: meta.timeOffsetHours,
      };
      lines.push(`MediaEntry=${JSON.stringify(entryObj)}`);
    }
  }
  return lines;
};

export const importMediaDatabaseEntry = (entryJson: string): boolean => {
  try {
    const parsed = JSON.parse(entryJson);
    if (!parsed || (!parsed.id && (!parsed.name || parsed.size === undefined))) return false;
    const id = parsed.id || `${parsed.name}-${parsed.size}-${parsed.lastModified || 0}`;
    updateCachedMetadata(id, parsed);
    return true;
  } catch (e) {
    return false;
  }
};
// ------------------------------------------

export interface ScanningProgressResult {
  percent: number;
  completionText: string;
}

export const computeScanProgress = (
  scannedFiles: number,
  scannedFolders: number,
  totalFolders: number,
  startTime: number,
  scanStats?: AlbumScanStats
): ScanningProgressResult => {
  const elapsedMs = Math.max(1, Date.now() - startTime);
  const elapsedSec = elapsedMs / 1000;

  if (scanStats && scanStats.totalFiles && scanStats.totalFiles > 0) {
    // PREDICTIVE MODE: Using historical album scan statistics to forecast % and completion time
    const expectedFiles = Math.max(1, scanStats.totalFiles);
    const expectedDurationMs = scanStats.scanDurationMs && scanStats.scanDurationMs > 100
      ? scanStats.scanDurationMs
      : Math.max(1000, expectedFiles * 12);

    const fileRatio = Math.min(1, scannedFiles / expectedFiles);
    const folderRatio = totalFolders > 0 ? Math.min(1, scannedFolders / totalFolders) : fileRatio;
    const timeRatio = Math.min(1, elapsedMs / expectedDurationMs);

    // Blended progress prediction (70% file count, 20% folder progress, 10% time elapsed)
    const blendedPercent = Math.min(99, Math.max(1, Math.round((fileRatio * 0.7 + folderRatio * 0.2 + timeRatio * 0.1) * 100)));

    // Estimate completion time remaining
    let remainingMs = 0;
    if (scannedFiles > 0) {
      const rate = scannedFiles / elapsedMs; // files/ms
      const remainingFiles = Math.max(0, expectedFiles - scannedFiles);
      const estTimeFromRate = rate > 0 ? remainingFiles / rate : 0;
      const estTimeFromHistorical = Math.max(0, expectedDurationMs - elapsedMs);
      remainingMs = Math.max(0, Math.round(estTimeFromRate * 0.7 + estTimeFromHistorical * 0.3));
    } else {
      remainingMs = Math.max(0, expectedDurationMs - elapsedMs);
    }

    const remSecs = Math.max(1, Math.round(remainingMs / 1000));
    let completionText = "";
    if (remSecs >= 60) {
      const m = Math.floor(remSecs / 60);
      const s = remSecs % 60;
      completionText = `Completion: ${m}m${s > 0 ? `${s}s` : ""}`;
    } else {
      completionText = `Completion: ${remSecs}s`;
    }

    return {
      percent: blendedPercent,
      completionText,
    };
  } else {
    // FIRST SCAN MODE: Smooth asymptotic progress curve that decelerates towards 95% until complete
    const fileFactor = 1 - Math.exp(-scannedFiles / 160);
    const timeFactor = 1 - Math.exp(-elapsedSec / 35);
    const folderFactor = totalFolders > 0 ? (scannedFolders / totalFolders) : 0;

    const rawPct = (fileFactor * 0.6 + timeFactor * 0.25 + folderFactor * 0.15) * 95;
    const clampedPct = Math.min(95, Math.max(1, Math.round(rawPct)));

    let completionText = "Completion: Estimating...";
    if (scannedFiles >= 15 && elapsedSec >= 1.0) {
      const rate = scannedFiles / elapsedSec; // files/sec
      if (totalFolders > 0 && scannedFolders > 0) {
        const estTotalFiles = (scannedFiles / scannedFolders) * totalFolders;
        const remainingFiles = Math.max(0, estTotalFiles - scannedFiles);
        const remSecs = Math.max(1, Math.round(remainingFiles / rate));
        if (remSecs >= 60) {
          const m = Math.floor(remSecs / 60);
          const s = remSecs % 60;
          completionText = `Completion: ~${m}m${s > 0 ? `${s}s` : ""}`;
        } else {
          completionText = `Completion: ~${remSecs}s`;
        }
      } else {
        completionText = `Completion: Estimating (${Math.round(rate)} files/s)...`;
      }
    }

    return {
      percent: clampedPct,
      completionText,
    };
  }
};

export const scanDirHandle = async (
  handle: any, 
  onProgress?: (stats: { count: number, photos: number, videos: number, currentFileName: string, bytes?: number }) => void, 
  includePhotos: boolean = false, 
  includeVideos: boolean = true,
  onDirectoryVisited?: (name: string) => void,
  basePath?: string,
  isCancelled?: () => boolean,
  onBatchFound?: (batchFiles: File[]) => Promise<void> | void,
  maxFilesPerDir?: number,
  onScanError?: (err: any) => void
): Promise<File[]> => {
  if (safeLocalStorage.getItem('stitch_dvr_core_indexing') === 'false') {
    window.dispatchEvent(new CustomEvent('terminal-log', {
      detail: `[WARNING] Folder scan requested but "Core Recursive Indexing" is disabled in settings!`
    }));
    return [];
  }
  const files: File[] = [];
  const filesCountPerDir = new Map<string, number>();
  let pendingBatch: File[] = [];
  let addedSinceLastProgress = 0;
  let photosSinceLastProgress = 0;
  let videosSinceLastProgress = 0;
  let bytesSinceLastProgress = 0;
  let lastProgressFlushTime = 0;
  let lastDirNotifyTime = 0;

  // Pipeline batches cleanly so directory walking NEVER stalls waiting for metadata parsing
  const BATCH_DISPATCH_SIZE = 250;
  let batchChain: Promise<void> = Promise.resolve();
  const MAX_QUEUED_BATCHES = 3;
  let queuedBatchCount = 0;

  const flushProgress = (fileName: string, force: boolean = false) => {
    if (!onProgress || addedSinceLastProgress <= 0) return;
    const now = performance.now();
    if (!force && lastProgressFlushTime > 0 && now - lastProgressFlushTime < 90) {
      return;
    }
    lastProgressFlushTime = now;
    onProgress({
      count: addedSinceLastProgress,
      photos: photosSinceLastProgress,
      videos: videosSinceLastProgress,
      bytes: bytesSinceLastProgress,
      currentFileName: fileName
    });
    addedSinceLastProgress = 0;
    photosSinceLastProgress = 0;
    videosSinceLastProgress = 0;
    bytesSinceLastProgress = 0;
  };

  const enqueueBatch = async (forceWait: boolean = false) => {
    if (pendingBatch.length > 0 && onBatchFound) {
      const batchToSend = pendingBatch;
      pendingBatch = [];
      queuedBatchCount++;
      batchChain = batchChain
        .then(async () => {
          if (isCancelled && isCancelled()) return;
          await onBatchFound(batchToSend);
        })
        .catch(() => {})
        .finally(() => {
          queuedBatchCount = Math.max(0, queuedBatchCount - 1);
        });
      // Apply gentle backpressure only if 3+ batches are already queued
      if (forceWait || queuedBatchCount >= MAX_QUEUED_BATCHES) {
        await batchChain;
      }
    } else if (forceWait) {
      await batchChain;
    }
  };

  const extMatch = (includePhotos && includeVideos)
    ? /\.(mp4|webm|mov|avi|mkv|m4s|jpg|jpeg|png|heic|gif)$/i
    : includePhotos
      ? /\.(jpg|jpeg|png|heic|gif)$/i
      : includeVideos
        ? /\.(mp4|webm|mov|avi|mkv|m4s)$/i
        : /$^/;

  const normalizedBase = basePath ? basePath.replace(/\\/g, '/').replace(/\/$/, '') : '';
  const handleNameLower = handle?.name ? handle.name.toLowerCase() : '';

  const buildAbsPath = (currentPath: string, suffixName: string): string => {
    if (!normalizedBase) return '';
    const currentPathLower = currentPath.toLowerCase();
    if (handleNameLower && currentPathLower.startsWith(handleNameLower)) {
      const remainder = currentPath.substring(handle.name.length);
      return `${normalizedBase}${remainder}/${suffixName}`.replace(/\\/g, '\\');
    }
    return `${normalizedBase}/${currentPath}/${suffixName}`.replace(/\\/g, '\\');
  };

  const scan = async (dirHandle: any, currentPath: string) => {
    if (isCancelled && isCancelled()) return;
    try {
      let countInThisDir = filesCountPerDir.get(currentPath) || 0;
      const fileEntries: any[] = [];
      const subDirEntries: any[] = [];
      let entryYieldTimer = performance.now();

      for await (const entry of dirHandle.values()) {
        if (isCancelled && isCancelled()) return;
        if (entry.kind === 'file') {
          if (maxFilesPerDir && countInThisDir + fileEntries.length >= maxFilesPerDir) {
            continue;
          }
          if (isSteamDashFragmentName(entry.name)) {
            continue;
          }
          if (extMatch.test(entry.name) || (!entry.name.includes('.') && entry.name !== '.DS_Store')) {
            fileEntries.push(entry);
          }
        } else if (entry.kind === 'directory') {
          subDirEntries.push(entry);
        }
        if (performance.now() - entryYieldTimer > 12) {
          entryYieldTimer = performance.now();
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      // Resolve entry.getFile() concurrently in chunks of 16 for responsive scanning
      const GET_FILE_CONCURRENCY = 16;
      for (let i = 0; i < fileEntries.length; i += GET_FILE_CONCURRENCY) {
        if (isCancelled && isCancelled()) return;
        // Back off briefly if user is actively interacting or scrubbing
        if (isUiBusy() || ThumbnailPrioritization.isPlaying) {
          await new Promise((r) => setTimeout(r, ThumbnailPrioritization.isScrubbing ? 40 : 12));
        }
        const slice = fileEntries.slice(i, i + GET_FILE_CONCURRENCY);
        const resolvedFiles = await Promise.all(
          slice.map(async (entry) => {
            try {
              return await entry.getFile();
            } catch {
              return null;
            }
          })
        );

        let lastFileName = '';
        for (let k = 0; k < resolvedFiles.length; k++) {
          const file = resolvedFiles[k];
          if (!file) continue;

          if (isSteamDashFragmentName(file.name)) continue;
          const isPic = /\.(jpg|jpeg|png|heic|gif)$/i.test(file.name) || (file.type ? file.type.startsWith('image/') : false);
          const isVid = /\.(mp4|webm|mov|avi|mkv|m4s)$/i.test(file.name) || (file.type ? file.type.startsWith('video/') : false);

          if (isPic && !includePhotos) continue;
          if (isVid && !includeVideos) continue;
          if (!isPic && !isVid) continue;

          const relPath = currentPath + '/' + file.name;
          try {
            Object.defineProperty(file, 'relativePath', { value: relPath, writable: true, configurable: true, enumerable: true });
          } catch {
            try { (file as any).relativePath = relPath; } catch {}
          }
          try {
            Object.defineProperty(file, 'webkitRelativePath', { value: relPath, writable: true, configurable: true, enumerable: true });
          } catch {
            try { (file as any).webkitRelativePath = relPath; } catch {}
          }

          if (normalizedBase) {
            const absPath = buildAbsPath(currentPath, file.name);
            try { (file as any).absolutePath = absPath; } catch {}
          }

          files.push(file);
          pendingBatch.push(file);
          countInThisDir++;
          addedSinceLastProgress++;
          bytesSinceLastProgress += file.size || 0;
          lastFileName = file.name;

          if (isPic) {
            photosSinceLastProgress++;
          } else if (isVid) {
            videosSinceLastProgress++;
          }
        }

        filesCountPerDir.set(currentPath, countInThisDir);
        if (lastFileName) {
          flushProgress(lastFileName, files.length <= GET_FILE_CONCURRENCY);
        }

        if (pendingBatch.length >= BATCH_DISPATCH_SIZE) {
          await enqueueBatch(false);
        }
      }

      for (const subEntry of subDirEntries) {
        if (isCancelled && isCancelled()) return;
        const newPath = currentPath + '/' + subEntry.name;
        if (onDirectoryVisited) {
          const now = performance.now();
          if (lastDirNotifyTime === 0 || now - lastDirNotifyTime >= 60) {
            lastDirNotifyTime = now;
            let displayPath = newPath;
            if (normalizedBase) {
              const newPathLower = newPath.toLowerCase();
              if (handleNameLower && newPathLower.startsWith(handleNameLower)) {
                const remainder = newPath.substring(handle.name.length);
                displayPath = `${normalizedBase}${remainder}`.replace(/\\/g, '/').replace(/\//g, '\\');
              } else {
                displayPath = `${normalizedBase}/${newPath}`.replace(/\\/g, '/').replace(/\//g, '\\');
              }
            }
            onDirectoryVisited(displayPath);
          }
        }
        await scan(subEntry, newPath);
      }
    } catch (e) {
      if (currentPath === handle.name && onScanError) {
        onScanError(e);
      }
    }
  };

  await scan(handle, handle.name);
  flushProgress(handle.name, true);
  await enqueueBatch(true);
  return files;
};

export interface FilmstripMeta {
  frames: number;
  frameWidth: number;
  frameHeight: number;
  frameAspect: number;
  /** Length of the whole file the pictures are spread over. */
  durationSec?: number;
}

export const SCRUB_THUMB_WIDTH_EVENT = "stitch-dvr-scrub-thumb-width";
export const thumbnailCache = new Map<string, string>();
export const thumbnailStageMap = new Map<string, number>();
export const thumbnailFailCountMap = new Map<string, number>();
export const filmstripCache = new Map<string, string>();
export const filmstripMetaCache = new Map<string, FilmstripMeta>();
export const filmstripMetaByUrl = new Map<string, FilmstripMeta>();
export const filmstripFailCountMap = new Map<string, number>();

const MAX_THUMBNAIL_CACHE_ENTRIES = 2400;
const MAX_FILMSTRIP_CACHE_ENTRIES = 450;

export const trimBoundedMediaCaches = () => {
  if (thumbnailCache.size > MAX_THUMBNAIL_CACHE_ENTRIES) {
    const excess = thumbnailCache.size - MAX_THUMBNAIL_CACHE_ENTRIES;
    let removed = 0;
    for (const [k, url] of thumbnailCache) {
      if (removed >= excess) break;
      thumbnailCache.delete(k);
      thumbnailStageMap.delete(k);
      if (url && url.startsWith('blob:')) {
        try { URL.revokeObjectURL(url); } catch {}
      }
      removed++;
    }
    invalidateThumbnailCount();
  }
  if (filmstripCache.size > MAX_FILMSTRIP_CACHE_ENTRIES) {
    const excess = filmstripCache.size - MAX_FILMSTRIP_CACHE_ENTRIES;
    let removed = 0;
    for (const [k, url] of filmstripCache) {
      if (removed >= excess) break;
      filmstripCache.delete(k);
      filmstripMetaCache.delete(k);
      if (url) filmstripMetaByUrl.delete(url);
      if (url && url.startsWith('blob:')) {
        try { URL.revokeObjectURL(url); } catch {}
      }
      removed++;
    }
    invalidateThumbnailCount();
  }
};

export const setThumbnailCacheEntry = (key: string, url: string) => {
  if (!key) return;
  if (thumbnailCache.has(key)) {
    const prev = thumbnailCache.get(key);
    if (prev && prev !== url && prev.startsWith('blob:')) {
      try { URL.revokeObjectURL(prev); } catch {}
    }
    thumbnailCache.delete(key);
  }
  thumbnailCache.set(key, url);
  trimBoundedMediaCaches();
};

export const setFilmstripCacheEntry = (key: string, url: string) => {
  if (!key) return;
  if (filmstripCache.has(key)) {
    const prev = filmstripCache.get(key);
    if (prev && prev !== url && prev.startsWith('blob:')) {
      try { URL.revokeObjectURL(prev); } catch {}
    }
    filmstripCache.delete(key);
  }
  filmstripCache.set(key, url);
  trimBoundedMediaCaches();
};

export const isNativeTauriFile = (file?: File | null): boolean => {
  if (!file) return false;
  const f = file as any;
  return (
    (typeof f.__tauriPath === 'string' && f.__tauriPath.length > 0) ||
    (typeof f.absolutePath === 'string' && f.absolutePath.length > 0)
  );
};

export const applyMediaCorsForUrl = (
  el: HTMLMediaElement | HTMLImageElement | null | undefined,
  url?: string | null
): void => {
  if (!el || !url) return;
  if (/^(blob|data):/i.test(url)) {
    try {
      el.removeAttribute('crossorigin');
    } catch {}
  } else {
    el.crossOrigin = 'anonymous';
  }
};

export const createBlobMediaUrlFallback = async (
  file?: File | null,
  maxBytes: number = 150 * 1024 * 1024
): Promise<string | null> => {
  if (!file) return null;
  const tauriPath = (file as any)?.__tauriPath || (file as any)?.absolutePath;
  if (typeof tauriPath === 'string' && tauriPath.length > 0) {
    try {
      const size = Number(file.size || 0);
      if (size > maxBytes) return null;
      const chunkSize = 16 * 1024 * 1024;
      const parts: ArrayBuffer[] = [];
      if (size > 0) {
        for (let offset = 0; offset < size; offset += chunkSize) {
          const end = Math.min(size, offset + chunkSize);
          const buf = await readNativeFileSlice(tauriPath, offset, end);
          if (!buf || buf.byteLength === 0) break;
          parts.push(buf);
        }
      } else {
        const buf = await readNativeFileSlice(tauriPath, 0, chunkSize);
        if (buf && buf.byteLength > 0) parts.push(buf);
      }
      if (parts.length === 0) return null;
      const blob = new Blob(parts, { type: file.type || 'application/octet-stream' });
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }
  try {
    const playable = getPlayableFile(file);
    return playable ? URL.createObjectURL(playable) : null;
  } catch {
    return null;
  }
};

const isCanvasSecurityError = (err: any): boolean => {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  return name === 'SecurityError' || /tainted|cross-origin/i.test(msg);
};

/**
 * Returns the configured Thumbnail Generation Threshold from local storage.
 * Defaults safely to 10,000 if not set, NaN, or non-positive.
 */
export function getThumbnailLimit(): number {
  const saved = safeLocalStorage.getItem("stitch_dvr_thumbnail_limit");
  if (saved) {
    const parsed = parseInt(saved, 10);
    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return 10000;
}

let cachedGeneratedThumbCount = 0;
let lastGeneratedThumbCountAt = 0;
let thumbCountDirty = true;

export function invalidateThumbnailCount(): void {
  thumbCountDirty = true;
}

/**
 * Returns total valid thumbnails + filmstrips cached in memory using a fast cached count
 * to avoid hashing thousands of data URLs on every event.
 */
export function getTotalGeneratedThumbnailCount(forceRecount: boolean = false): number {
  const now = performance.now();
  if (!forceRecount && !thumbCountDirty && now - lastGeneratedThumbCountAt < 400) {
    return cachedGeneratedThumbCount;
  }
  let count = 0;
  for (const url of thumbnailCache.values()) {
    if (url && url !== "error") count++;
  }
  for (const url of filmstripCache.values()) {
    if (url && url !== "error") count++;
  }
  cachedGeneratedThumbCount = count;
  lastGeneratedThumbCountAt = now;
  thumbCountDirty = false;
  return count;
}

const getStageThumbDimensions = (stage: number, srcWidth: number, srcHeight: number) => {
  const s1Str = safeLocalStorage.getItem('stitch_dvr_thumb_s1_res');
  const s2Str = safeLocalStorage.getItem('stitch_dvr_thumb_s2_res');
  const s3Str = safeLocalStorage.getItem('stitch_dvr_thumb_s3_res');
  const s1 = s1Str ? parseFloat(s1Str) : 1.0;
  const s2 = s2Str ? parseFloat(s2Str) : 2.0;
  const s3 = s3Str ? parseFloat(s3Str) : 5.0;

  const qCfg = getMediaQualitySettings();
  const qScale = Math.max(0.5, Math.min(2.5, qCfg.thumbStageScale || 1.0));
  const baseJpeg = Math.max(0.45, Math.min(0.96, qCfg.thumbJpegQuality || 0.8));

  let width = 160;
  if (stage <= 1) {
    width = Math.min(440, Math.max(96, Math.round(160 * (isFinite(s1) && s1 > 0 ? s1 : 1.0) * qScale)));
  } else if (stage === 2) {
    width = Math.min(680, Math.max(160, Math.round(160 * Math.min(3.5, isFinite(s2) && s2 > 0 ? s2 : 2.0) * qScale)));
  } else {
    width = Math.min(960, Math.max(220, Math.round(100 * Math.min(7.5, isFinite(s3) && s3 > 0 ? s3 : 5.0) * qScale)));
  }
  const safeW = srcWidth > 0 ? srcWidth : 640;
  const safeH = srcHeight > 0 ? srcHeight : 360;
  const height = Math.max(36, Math.round((safeH / safeW) * width));
  const quality = stage <= 1 ? baseJpeg : Math.min(0.97, baseJpeg + 0.05);
  return { width, height, quality };
};

/** 'forced': the mouse asked for it on the Gapless bar. It is as important as the playing video. */
export type ThumbPriorityTier = 'forced' | 'immediate' | 'visible' | 'background';

interface QueuedThumbTask {
  file: File;
  stage: number;
  seekTimeSeconds?: number;
  priorityTier: ThumbPriorityTier;
  dedupeKey: string;
  enqueuedAt: number;
  resolve: (url: string) => void;
  onActiveStart?: () => void;
  extraOnActiveStarts?: Array<() => void>;
}

const videoThumbQueue: QueuedThumbTask[] = [];
const videoThumbInFlight = new Map<string, Promise<string>>();
let activeVideoThumbDecoders = 0;
let visibleThumbsRunning = 0;
let immediateThumbsRunning = 0;
let gpuThumbsRunning = 0;
const GPU_THUMB_WORKERS = 2;
/** The scrub bar preview being decoded. A newer one takes its place. */
let cancelHoverDecode: { startedAt: number; cancel: () => void } | null = null;
const HOVER_DECODE_GRACE_MS = 500;

const photoThumbQueue: QueuedThumbTask[] = [];
let activePhotoThumbDecoders = 0;

const forcedThumbQueue: QueuedThumbTask[] = [];
let forcedThumbsRunning = 0;
let slowForcedThumbs = 0;
/** Forced thumbnails that are being looked for on the disk. */
let forcedThumbLookups = 0;
const SLOW_FORCED_THUMB_MS = 4000;
const hasForcedThumbWork = (): boolean => forcedThumbsRunning > 0 || forcedThumbQueue.length > 0;

export const isThumbDecoderBusy = (): boolean =>
  activeVideoThumbDecoders > 0 ||
  activePhotoThumbDecoders > 0 ||
  videoThumbQueue.length > 0 ||
  photoThumbQueue.length > 0 ||
  hasForcedThumbWork();

const getThumbPriorityWeight = (tier: ThumbPriorityTier): number => {
  if (tier === 'forced') return -1;
  if (tier === 'immediate') return 0;
  if (tier === 'visible') return 1;
  return 2;
};

const attemptVideoThumbDecode = (
  url: string,
  stage: number,
  seekTimeSeconds?: number,
  isHoverPreview: boolean = false
): Promise<{ dataUrl: string; shouldRetryBlob: boolean }> => {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = ThumbnailPrioritization.isPlaying ? 'metadata' : 'auto';
    applyMediaCorsForUrl(video, url);
    video.src = url;

    let hasFinished = false;
    let seekInitiated = false;
    const cleanup = () => {
      if (hasFinished) return;
      hasFinished = true;
      if (cancelHoverDecode === hoverDecode) cancelHoverDecode = null;
      clearTimeout(timeout);
      clearTimeout(fallbackTimer);
      video.onerror = null;
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.removeAttribute('src');
      video.load();
      revokePlayableMediaUrl(url);
    };

    const giveUp = () => {
      cleanup();
      resolve({ dataUrl: '', shouldRetryBlob: false });
    };
    const timeout = setTimeout(() => {
      emitPerfSpan(
        "ENGINE",
        `[THUMB-TIMEOUT] no picture after 10 s (ready=${video.readyState}, net=${video.networkState}, thumbs=${activeVideoThumbDecoders}, filmstrips=${activeFilmstripWorkers}, playing=${ThumbnailPrioritization.isPlaying})`,
      );
      giveUp();
    }, 10000);
    const hoverDecode = isHoverPreview ? { startedAt: performance.now(), cancel: giveUp } : null;
    if (hoverDecode) cancelHoverDecode = hoverDecode;

    const doCapture = () => {
      if (hasFinished) return;
      const runDrawAndExport = () => {
        if (hasFinished) return;
        try {
          const canvas = document.createElement('canvas');
          const vw = video.videoWidth || 640;
          const vh = video.videoHeight || 360;
          const { width, height, quality } = getStageThumbDimensions(stage, vw, vh);
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx && vw > 0) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = ThumbnailPrioritization.isPlaying
              ? 'low'
              : (stage <= 1 ? 'medium' : 'high');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', ThumbnailPrioritization.isPlaying ? Math.min(quality, 0.78) : quality);
            cleanup();
            resolve({ dataUrl, shouldRetryBlob: false });
          } else {
            cleanup();
            resolve({ dataUrl: '', shouldRetryBlob: false });
          }
        } catch (err) {
          const secErr = isCanvasSecurityError(err);
          if (secErr) {
            emitPerfSpan("ERROR", `videoThumb SecurityError on cross-origin canvas export`);
          }
          cleanup();
          resolve({ dataUrl: '', shouldRetryBlob: secErr && !url.startsWith('blob:') });
        }
      };

      if (!ThumbnailPrioritization.isPlaying) {
        runDrawAndExport();
        return;
      }

      // Yield a paint frame and idle slice so active playback never drops frames during thumbnail canvas export
      let ran = false;
      const runOnce = () => {
        if (ran || hasFinished) return;
        ran = true;
        if (typeof (window as any).requestIdleCallback === "function") {
          (window as any).requestIdleCallback(runDrawAndExport, { timeout: 250 });
        } else {
          setTimeout(runDrawAndExport, 0);
        }
      };
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => setTimeout(runOnce, 0));
        setTimeout(runOnce, 80);
      } else {
        setTimeout(runOnce, 16);
      }
    };

    const initiateSeekOrCapture = () => {
      if (hasFinished || seekInitiated) return;
      seekInitiated = true;
      let safeTime = 0.2;
      if (seekTimeSeconds !== undefined && seekTimeSeconds >= 0) {
        safeTime = Math.min(seekTimeSeconds, Math.max(0.1, (video.duration || 10) - 0.2));
      } else {
        const dur = video.duration;
        safeTime = dur && !isNaN(dur) && dur > 2 ? Math.min(1.0, dur / 2) : 0.2;
      }

      if (Math.abs(video.currentTime - safeTime) < 0.05 && video.readyState >= 2) {
        doCapture();
      } else {
        try {
          video.currentTime = safeTime;
        } catch {
          if (video.readyState >= 2) doCapture();
        }
      }
    };

    video.onloadedmetadata = () => {
      if (!hasFinished && !seekInitiated && video.duration && !isNaN(video.duration)) {
        initiateSeekOrCapture();
      }
    };

    video.onloadeddata = () => {
      if (!hasFinished) {
        if (!seekInitiated) {
          initiateSeekOrCapture();
        } else if (video.readyState >= 2 && !video.seeking) {
          doCapture();
        }
      }
    };

    video.onseeked = () => {
      doCapture();
    };

    const fallbackTimer = setTimeout(() => {
      if (!hasFinished && video.readyState >= 2 && video.videoWidth > 0) {
        doCapture();
      }
    }, 2500);

    video.onerror = () => {
      const nonBlob = !url.startsWith('blob:') && !url.startsWith('data:');
      cleanup();
      resolve({ dataUrl: '', shouldRetryBlob: nonBlob });
    };
  });
};

/** One thumbnail made by FFmpeg. Returns '' when the built-in player should do it instead. */
const decodeVideoThumbOnCpu = async (file: File, stage: number, seekTimeSeconds?: number): Promise<string> => {
  const path = getFilmstripSourcePath(file);
  const key = getFileDedupeKey(file);
  if (!path || !isThumbCpuEngineSelected() || cpuFilmstripFailures.has(key)) return '';
  try {
    const time = seekTimeSeconds !== undefined && seekTimeSeconds >= 0 ? seekTimeSeconds : 1;
    const width = getStageThumbDimensions(stage, 16, 9).width;
    const threads = ThumbnailPrioritization.isPlaying && getEffectiveFilmstripPriority() !== "aggressive" ? 1 : 2;
    const image = await readFilmstripFrame(path, time, width, threads, false);
    const canvas = document.createElement('canvas');
    const size = getStageThumbDimensions(stage, image.width, image.height);
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext('2d')?.drawImage(image, 0, 0, size.width, size.height);
    image.close();
    return canvas.toDataURL('image/jpeg', size.quality);
  } catch {
    return '';
  }
};

const runVideoThumbDecode = async (
  file: File,
  stage: number,
  seekTimeSeconds?: number,
  isHoverPreview: boolean = false,
  gpuFirst: boolean = false
): Promise<string> => {
  // Fast single-chunk FFmpeg thumbnail extraction for unremuxed Steam DASH recordings
  const steamFolder = (file as any)?.__steamDashFolderPath as string | undefined;
  const steamCached = (file as any)?.__steamDashCachedPath as string | undefined;
  if ((file as any)?.__isSteamDash && steamFolder && !steamCached) {
    try {
      const dataUrl = await extractSteamDashThumbnail(steamFolder, undefined, seekTimeSeconds);
      if (dataUrl && dataUrl.length > 20) return dataUrl;
    } catch {}
    return '';
  }

  if (gpuFirst) {
    const url = createPlayableMediaUrl(file) || '';
    const first = url ? await attemptVideoThumbDecode(url, stage, seekTimeSeconds) : null;
    if (first?.dataUrl) return first.dataUrl;
  }

  if (!isHoverPreview) {
    const cpuThumb = await decodeVideoThumbOnCpu(file, stage, seekTimeSeconds);
    if (cpuThumb) return cpuThumb;
  }

  let url = '';
  try {
    url = createPlayableMediaUrl(file) || '';
  } catch {
    url = '';
  }
  if (url) {
    const first = await attemptVideoThumbDecode(url, stage, seekTimeSeconds, isHoverPreview);
    if (first.dataUrl) return first.dataUrl;
    if (!first.shouldRetryBlob) return '';
  }

  // Belt-and-suspenders same-origin Blob fallback if cross-origin asset streaming failed CORS
  const blobUrl = await createBlobMediaUrlFallback(file, 150 * 1024 * 1024);
  if (!blobUrl) return '';
  const second = await attemptVideoThumbDecode(blobUrl, stage, seekTimeSeconds);
  return second.dataUrl || '';
};

const attemptPhotoThumbDecode = (
  url: string,
  stage: number
): Promise<{ dataUrl: string; shouldRetryBlob: boolean }> => {
  return new Promise((resolve) => {
    let finished = false;
    const img = new Image();
    applyMediaCorsForUrl(img, url);
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      img.onload = null;
      img.onerror = null;
      revokePlayableMediaUrl(url);
      resolve({ dataUrl: '', shouldRetryBlob: false });
    }, 8000);
    const finish = (res: string, shouldRetryBlob: boolean = false) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      revokePlayableMediaUrl(url);
      resolve({ dataUrl: res, shouldRetryBlob });
    };
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const { width, height, quality } = getStageThumbDimensions(stage, img.width || 640, img.height || 360);
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = stage <= 1 ? 'medium' : 'high';
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          finish(dataUrl, false);
        } else {
          finish('', false);
        }
      } catch (err) {
        const secErr = isCanvasSecurityError(err);
        if (secErr) {
          emitPerfSpan("ERROR", `photoThumb SecurityError on cross-origin canvas export`);
        }
        finish('', secErr && !url.startsWith('blob:'));
      }
    };
    img.onerror = () => {
      finish('', !url.startsWith('blob:') && !url.startsWith('data:'));
    };
    img.src = url;
  });
};

const runPhotoThumbDecode = async (file: File, stage: number): Promise<string> => {
  const url = createPlayableMediaUrl(file);
  if (url) {
    const first = await attemptPhotoThumbDecode(url, stage);
    if (first.dataUrl) return first.dataUrl;
    if (!first.shouldRetryBlob) return '';
  }

  const blobUrl = await createBlobMediaUrlFallback(file, 96 * 1024 * 1024);
  if (!blobUrl) return '';
  const second = await attemptPhotoThumbDecode(blobUrl, stage);
  return second.dataUrl || '';
};

let pumpVideoThumbScheduled: any = null;
const scheduleVideoThumbPump = (delayMs: number = 80) => {
  if (pumpVideoThumbScheduled) return;
  pumpVideoThumbScheduled = setTimeout(() => {
    pumpVideoThumbScheduled = null;
    pumpVideoThumbQueue();
  }, delayMs);
};

let pumpPhotoThumbScheduled: any = null;
const schedulePhotoThumbPump = (delayMs: number = 120) => {
  if (pumpPhotoThumbScheduled) return;
  pumpPhotoThumbScheduled = setTimeout(() => {
    pumpPhotoThumbScheduled = null;
    pumpPhotoThumbQueue();
  }, delayMs);
};

// Synchronize queue priority tiers with currently visible/active/hovered items so
// old hover trails never starve visible scrub-bar thumbnails.
export const syncQueuedVisibleThumbTiers = (
  visibleFiles: File[],
  activeFile?: File | null,
  hoveredFile?: File | null
) => {
  if (videoThumbQueue.length === 0 && photoThumbQueue.length === 0) return;

  const visibleFileSet = new Set<File>();
  const visibleKeySet = new Set<string>();
  for (let i = 0; i < visibleFiles.length; i++) {
    const f = visibleFiles[i];
    if (f) {
      visibleFileSet.add(f);
      visibleKeySet.add(getFileDedupeKey(f));
    }
  }

  const activeKey = activeFile ? getFileDedupeKey(activeFile) : '';
  const hoveredKey = hoveredFile ? getFileDedupeKey(hoveredFile) : '';

  const isFileMatch = (qFile: File, targetFile?: File | null, targetKey?: string): boolean => {
    if (!targetFile) return false;
    return qFile === targetFile || (Boolean(targetKey) && getFileDedupeKey(qFile) === targetKey);
  };

  const syncQueue = (queue: QueuedThumbTask[]): boolean => {
    let promoted = false;
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      const isHovered = isFileMatch(q.file, hoveredFile, hoveredKey);
      const isActive = isFileMatch(q.file, activeFile, activeKey);
      const isVisible = visibleFileSet.has(q.file) || visibleKeySet.has(getFileDedupeKey(q.file));

      if (q.priorityTier === 'immediate') {
        if (!isHovered && !isActive) {
          q.priorityTier = isVisible ? 'visible' : 'background';
        }
      } else if (q.priorityTier === 'visible') {
        if (isHovered) {
          q.priorityTier = 'immediate';
          promoted = true;
        } else if (!isVisible && !isActive) {
          q.priorityTier = 'background';
        }
      } else if (q.priorityTier === 'background') {
        if (isHovered) {
          q.priorityTier = 'immediate';
          promoted = true;
        } else if (isVisible || isActive) {
          q.priorityTier = 'visible';
          promoted = true;
        }
      }
    }
    return promoted;
  };

  const vPromoted = syncQueue(videoThumbQueue);
  const pPromoted = syncQueue(photoThumbQueue);
  if (vPromoted) pumpVideoThumbQueue();
  if (pPromoted) pumpPhotoThumbQueue();
};

/** The engine the playing video leaves free, unless the filmstrip settings name one. */
const isForcedThumbOnGpu = (): boolean => {
  if (!isThumbCpuEngineSelected()) return true;
  return (
    getFilmstripSettings().engine === "auto" &&
    ThumbnailPrioritization.isPlaying &&
    ThumbnailPrioritization.videoDecoder === "cpu"
  );
};

const getForcedThumbWorkers = (): number => {
  if (isForcedThumbOnGpu()) return GPU_THUMB_WORKERS;
  const cores = navigator.hardwareConcurrency || 4;
  return cores >= 12 ? 3 : cores >= 8 ? 2 : 1;
};

/** How many more forced thumbnails to hand in, with `spare` of them waiting for a free worker. */
export const getForcedThumbRoom = (spare: number): number =>
  Math.max(0, getForcedThumbWorkers() + spare - forcedThumbsRunning - forcedThumbQueue.length - forcedThumbLookups);

/**
 * Thumbnails the mouse asked for on the Gapless bar. The user prefers them over perfectly smooth
 * playback, so nothing but the user's own pause and scrubbing holds them back.
 */
const pumpForcedThumbQueue = () => {
  if (forcedThumbQueue.length === 0) return;
  if (isBackgroundProcessingPaused() || ThumbnailPrioritization.isScrubbing) {
    setTimeout(pumpForcedThumbQueue, 250);
    return;
  }
  while (forcedThumbsRunning < getForcedThumbWorkers() && forcedThumbQueue.length > 0) {
    const task = forcedThumbQueue.shift()!;
    const onGpu = isForcedThumbOnGpu();
    const startedAt = performance.now();
    forcedThumbsRunning++;
    // A file that hangs must not hold up the others
    let holdsWorker = true;
    let isSlow = false;
    const freeWorker = () => {
      if (!holdsWorker) return;
      holdsWorker = false;
      forcedThumbsRunning--;
    };
    const slowTimer = setTimeout(() => {
      if (slowForcedThumbs >= getForcedThumbWorkers()) return;
      slowForcedThumbs++;
      isSlow = true;
      freeWorker();
      pumpForcedThumbQueue();
    }, SLOW_FORCED_THUMB_MS);
    (isPhoto(task.file)
      ? runPhotoThumbDecode(task.file, task.stage)
      : runVideoThumbDecode(task.file, task.stage, task.seekTimeSeconds, false, onGpu)
    )
      .catch(() => '')
      .then((res) => {
        clearTimeout(slowTimer);
        if (isSlow) slowForcedThumbs--;
        freeWorker();
        videoThumbInFlight.delete(task.dedupeKey);
        if (res) {
          invalidateThumbnailCount();
          trimBoundedMediaCaches();
        }
        emitPerfSpan("ENGINE", `thumb(mouse on Gapless bar, ${onGpu ? "GPU" : "CPU"}) ${task.file.name}`, Math.round(performance.now() - startedAt));
        task.resolve(res);
        if (forcedThumbQueue.length > 0) pumpForcedThumbQueue();
        else {
          pumpVideoThumbQueue();
          pumpPhotoThumbQueue();
        }
      });
  }
};

/**
 * How many extra scrub bar pictures (detailFrames.ts) may be made at once. Those the mouse asked for
 * follow the rules of pumpForcedThumbQueue, the others those of the thumbnails on screen.
 */
export const getDetailFrameWorkers = (isForMouse: boolean): { cpu: number; gpu: number } => {
  const none = { cpu: 0, gpu: 0 };
  if (isBackgroundProcessingPaused() || ThumbnailPrioritization.isScrubbing) return none;
  const hasFreeGpu = areBothEnginesFree() && !isFilmstripOnGpu();
  if (isForMouse) {
    const room = forcedThumbQueue.length > 0 ? 0 : getForcedThumbWorkers() - forcedThumbsRunning;
    if (room <= 0) return none;
    return isForcedThumbOnGpu() ? { cpu: 0, gpu: 1 } : { cpu: room, gpu: hasFreeGpu ? 1 : 0 };
  }
  // Every clip gets its first thumbnail before any clip gets more
  if (hasForcedThumbWork() || hasVisibleThumbWork() || hasMapThumbWork()) return none;
  if (ThumbnailPrioritization.isPlaying) return canMakeVisibleThumbsWhilePlaying() ? { cpu: 1, gpu: 0 } : none;

  const idleCfg = getThumbIdleConfig();
  const waitsForMouse =
    idleCfg.mouseIdleHaltEnabled && idleCfg.pauseVisibleDuringMouseMove && isMouseMoving(idleCfg.mouseIdleDelayMs);
  if (waitsForMouse || isQueuesPausedForUiOrPlayback() || isUiBusy() || isActiveVideoFilmstripHeldOff()) return none;
  if (!areBothEnginesFree() && activeFilmstripWorkers > 0) return none;
  if (!isThumbCpuEngineSelected()) return { cpu: 0, gpu: 1 };
  const cores = navigator.hardwareConcurrency || 4;
  return { cpu: cores >= 12 ? 4 : cores >= 8 ? 3 : 1, gpu: hasFreeGpu ? 1 : 0 };
};

/** Notes an extra scrub bar picture, for the choppy playback check. Returns how long to rest after it. */
export const noteDetailFrame = (tookMs: number): number => {
  if (!ThumbnailPrioritization.isPlaying) return 0;
  lastPlaybackThumbAt = performance.now();
  return getPlaybackThumbRestMs(tookMs);
};

const clearCacheListeners = new Set<() => void>();
/** For picture stores outside this file, when all media caches are cleared. */
export const onClearMediaCaches = (listener: () => void): void => {
  clearCacheListeners.add(listener);
};

export const pumpVideoThumbQueue = () => {
  if (videoThumbQueue.length === 0) return;

  const suppressDuringPlayback = shouldHoldHoverThumbDuringPlayback();
  const isPlaybackTheOnlyPause = ThumbnailPrioritization.isPlaying && !suppressDuringPlayback && !isUiPausingQueues();
  const canPlayVisible =
    videoThumbQueue.some((q) => q.priorityTier === 'visible') && canMakeVisibleThumbsWhilePlaying();
  if (
    isBackgroundProcessingPaused() ||
    (isQueuesPausedForUiOrPlayback() && !isPlaybackTheOnlyPause && !canPlayVisible)
  ) {
    scheduleVideoThumbPump(350);
    return;
  }

  const idleCfg = getThumbIdleConfig();
  const isPlaying = ThumbnailPrioritization.isPlaying;
  const uiBusy = isUiBusy();
  const mouseMoving = idleCfg.mouseIdleHaltEnabled && isMouseMoving(idleCfg.mouseIdleDelayMs);
  const hasImmediate = videoThumbQueue.some((q) => q.priorityTier === 'immediate');
  const hasVisible = videoThumbQueue.some((q) => q.priorityTier === 'visible');

  if (isPlaying && !canPlayVisible && (suppressDuringPlayback || !hasImmediate)) {
    scheduleVideoThumbPump(suppressDuringPlayback ? 750 : activeFilmstripWorkers > 0 ? 450 : 380);
    return;
  }

  // Never overlap video thumbnail decode with a filmstrip on the graphics card during playback
  if (isPlaying && !isThumbCpuEngineSelected() && isFilmstripAheadOfThumbs()) {
    scheduleVideoThumbPump(400);
    return;
  }

  // Immediate hover previews bypass idle waits (outside active fullscreen playback). Visible thumbnails wait cleanly
  // during mouse movement when pauseVisibleDuringMouseMove is enabled, then burst immediately once idle.
  if (!hasImmediate) {
    if (uiBusy) {
      scheduleVideoThumbPump(160);
      return;
    }
    if (isPlaying && !canPlayVisible) {
      scheduleVideoThumbPump(320);
      return;
    }
    if (!isPlaying && hasVisible && mouseMoving && idleCfg.pauseVisibleDuringMouseMove) {
      scheduleVideoThumbPump(Math.max(40, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 15));
      return;
    }
    if (!hasVisible && mouseMoving) {
      scheduleVideoThumbPump(Math.max(40, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 15));
      return;
    }
  }

  const visibleLimit = Math.max(1, Math.min(4, idleCfg.visibleThumbConcurrency || 2));
  // During active playback, strictly cap gapless thumbnail decoding to 1 gentle worker at a time
  const cores = navigator.hardwareConcurrency || 4;
  const bothEngines = areBothEnginesFree();
  const cpuLimit = isThumbCpuEngineSelected()
    ? Math.max(visibleLimit, bothEngines && cores >= 12 ? 4 : cores >= 12 || (bothEngines && cores >= 8) ? 3 : 1)
    : visibleLimit;
  // Paused: the graphics card joins the processor as soon as it has no filmstrip to make
  const gpuLimit = bothEngines && !isFilmstripOnGpu() ? GPU_THUMB_WORKERS : 0;
  const idleLimit = Math.max(1, cpuLimit + gpuLimit - forcedThumbsRunning);
  const maxWorkers = isPlaying
    ? 1
    : hasImmediate
      ? Math.max(2, visibleLimit, immediateThumbsRunning === 0 ? activeVideoThumbDecoders + 1 : 0)
      : hasVisible
        ? (mouseMoving || isFilmstripAheadOfThumbs() ? 1 : idleLimit)
        : 1;

  while (activeVideoThumbDecoders < maxWorkers && videoThumbQueue.length > 0) {
    // Pick highest priority (immediate -> visible -> background)
    let bestIdx = 0;
    let bestWeight = getThumbPriorityWeight(videoThumbQueue[0].priorityTier);
    for (let i = 1; i < videoThumbQueue.length; i++) {
      const w = getThumbPriorityWeight(videoThumbQueue[i].priorityTier);
      if (w < bestWeight || (w === bestWeight && videoThumbQueue[i].enqueuedAt > videoThumbQueue[bestIdx].enqueuedAt && w < 2)) {
        bestIdx = i;
        bestWeight = w;
      }
    }

    if (bestWeight >= 1 && (uiBusy || hasMapThumbWork())) {
      scheduleVideoThumbPump(uiBusy ? 220 : 500);
      break;
    }
    // Strictly cap background decoders to 1 and block during active playback or busy UI
    if (bestWeight >= 2 && (activeVideoThumbDecoders >= 1 || isPlaying || uiBusy || isQueuesPausedForUiOrPlayback())) {
      scheduleVideoThumbPump(400);
      break;
    }
    if (isPlaying && bestWeight === 1 && !canPlayVisible) {
      scheduleVideoThumbPump(350);
      break;
    }
    if (!isPlaying && bestWeight === 1 && mouseMoving && idleCfg.pauseVisibleDuringMouseMove) {
      scheduleVideoThumbPump(Math.max(40, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 15));
      break;
    }
    if (!isPlaying && bestWeight >= 2 && mouseMoving) {
      scheduleVideoThumbPump(Math.max(50, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 20));
      break;
    }

    const task = videoThumbQueue.splice(bestIdx, 1)[0];
    if (!task) break;

    const isGpuTask =
      task.priorityTier === 'visible' &&
      gpuThumbsRunning < gpuLimit &&
      visibleThumbsRunning - immediateThumbsRunning - gpuThumbsRunning >= cpuLimit;
    if (isGpuTask) gpuThumbsRunning++;
    activeVideoThumbDecoders++;
    const isVisibleTask = task.priorityTier !== 'background';
    if (isVisibleTask) visibleThumbsRunning++;
    const isImmediateTask = task.priorityTier === 'immediate';
    if (isImmediateTask) immediateThumbsRunning++;
    try {
      task.onActiveStart?.();
      task.extraOnActiveStarts?.forEach((fn) => fn());
    } catch {
      // Ignore callback errors
    }

    const thumbT0 = performance.now();
    if (isPlaying && !isImmediateTask) lastPlaybackThumbAt = thumbT0;
    runVideoThumbDecode(task.file, task.stage, task.seekTimeSeconds, isImmediateTask, isGpuTask)
      .then((res) => {
        if (res) {
          invalidateThumbnailCount();
          trimBoundedMediaCaches();
        }
        const dt = Math.round(performance.now() - thumbT0);
        if (dt >= 12) {
          emitPerfSpan("ENGINE", `videoThumb(${task.priorityTier}, s${task.stage}) ${task.file.name}`, dt);
        }
        task.resolve(res);
      })
      .catch(() => task.resolve(''))
      .finally(() => {
        activeVideoThumbDecoders = Math.max(0, activeVideoThumbDecoders - 1);
        if (isVisibleTask) visibleThumbsRunning--;
        if (isImmediateTask) immediateThumbsRunning--;
        if (isGpuTask) gpuThumbsRunning--;
        if (isPlaying && !isImmediateTask) lastPlaybackThumbAt = performance.now();
        videoThumbInFlight.delete(task.dedupeKey);
        if (videoThumbQueue.length > 0) {
          // Slower, gentler spacing between thumbnails during active playback (especially fullscreen/ultra)
          const nextDelay = ThumbnailPrioritization.isPlaying
            ? (isImmediateTask ? 400 : getPlaybackThumbRestMs(performance.now() - thumbT0))
            : task.priorityTier === 'background'
              ? 35
              : 8;
          scheduleVideoThumbPump(nextDelay);
        }
      });
  }
};

const pumpPhotoThumbQueue = () => {
  if (photoThumbQueue.length === 0) return;
  const canPlayVisible =
    photoThumbQueue.some((q) => q.priorityTier === 'visible') && canMakeVisibleThumbsWhilePlaying();
  if (isBackgroundProcessingPaused() || (isQueuesPausedForUiOrPlayback() && !canPlayVisible)) {
    schedulePhotoThumbPump(350);
    return;
  }

  const idleCfg = getThumbIdleConfig();
  const uiBusy = isUiBusy();
  const mouseMoving = idleCfg.mouseIdleHaltEnabled && isMouseMoving(idleCfg.mouseIdleDelayMs);
  const hasImmediate = photoThumbQueue.some((q) => q.priorityTier === 'immediate');
  const hasVisible = photoThumbQueue.some((q) => q.priorityTier === 'visible');
  const hasPriorityPhoto = hasImmediate || hasVisible;

  const isPlaying = ThumbnailPrioritization.isPlaying;
  const rawPlaybackPrio = safeLocalStorage.getItem("stitch_dvr_playback_priority");
  const isExclusivePlayback =
    isPlaying && (rawPlaybackPrio === "ultra" || ThumbnailPrioritization.isFullscreenPriorityActive);
  const suppressDuringPlayback = shouldSuppressSecondaryDecodersDuringPlayback();

  if (isPlaying && !canPlayVisible && (suppressDuringPlayback || !hasImmediate)) {
    schedulePhotoThumbPump(suppressDuringPlayback ? 750 : 380);
    return;
  }

  if (isPlaying && activeFilmstripWorkers > 0) {
    schedulePhotoThumbPump(400);
    return;
  }

  if (ThumbnailPrioritization.isScrubbing || (!hasPriorityPhoto && uiBusy)) {
    schedulePhotoThumbPump(140);
    return;
  }
  if (!isPlaying && !hasImmediate && hasVisible && mouseMoving && idleCfg.pauseVisibleDuringMouseMove) {
    schedulePhotoThumbPump(Math.max(40, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 15));
    return;
  }
  if (!hasPriorityPhoto && mouseMoving) {
    schedulePhotoThumbPump(Math.max(40, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 15));
    return;
  }

  const visibleLimit = Math.max(1, Math.min(4, idleCfg.visibleThumbConcurrency || 2));
  const maxWorkers = isPlaying ? 1 : (hasPriorityPhoto && !mouseMoving ? visibleLimit : 1);

  while (activePhotoThumbDecoders < maxWorkers && photoThumbQueue.length > 0) {
    let bestIdx = 0;
    let bestWeight = getThumbPriorityWeight(photoThumbQueue[0].priorityTier);
    for (let i = 1; i < photoThumbQueue.length; i++) {
      const w = getThumbPriorityWeight(photoThumbQueue[i].priorityTier);
      if (w < bestWeight) {
        bestIdx = i;
        bestWeight = w;
      }
    }

    if (bestWeight >= 1 && hasMapThumbWork()) {
      schedulePhotoThumbPump(500);
      break;
    }
    if (!isPlaying && bestWeight === 1 && mouseMoving && idleCfg.pauseVisibleDuringMouseMove) {
      schedulePhotoThumbPump(Math.max(40, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 15));
      break;
    }
    if ((bestWeight >= 2 && (mouseMoving || uiBusy)) || (isPlaying && (bestWeight >= 2 || (bestWeight === 1 && !canPlayVisible)))) {
      schedulePhotoThumbPump(Math.max(50, getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs) + 20));
      break;
    }

    const task = photoThumbQueue.splice(bestIdx, 1)[0];
    if (!task) break;
    activePhotoThumbDecoders++;
    try {
      task.onActiveStart?.();
    } catch {
      // Ignore callback errors
    }
    runPhotoThumbDecode(task.file, task.stage)
      .then((res) => {
        if (res) invalidateThumbnailCount();
        task.resolve(res);
      })
      .catch(() => task.resolve(''))
      .finally(() => {
        activePhotoThumbDecoders = Math.max(0, activePhotoThumbDecoders - 1);
        if (photoThumbQueue.length > 0) {
          const nextDelay = isPlaying
            ? (isExclusivePlayback ? 900 : 550)
            : (task.priorityTier === 'background' ? 24 : 4);
          schedulePhotoThumbPump(nextDelay);
        }
      });
  }
};

/** The mouse has moved on, so previews of earlier places must not hold up the new one. */
const dropOlderHoverPreviews = (newKey: string): void => {
  for (let i = videoThumbQueue.length - 1; i >= 0; i--) {
    const task = videoThumbQueue[i];
    if (task.priorityTier !== 'immediate' || task.dedupeKey === newKey) continue;
    videoThumbQueue.splice(i, 1);
    videoThumbInFlight.delete(task.dedupeKey);
    task.resolve('');
  }
  if (
    cancelHoverDecode &&
    !videoThumbInFlight.has(newKey) &&
    performance.now() - cancelHoverDecode.startedAt > HOVER_DECODE_GRACE_MS
  ) {
    cancelHoverDecode.cancel();
  }
};

/** Goes up when an album is closed, so that what was asked for before is not made any more. */
let mediaGeneration = 0;

/** A thumbnail from the disk, or a new one, which is then kept there. */
export const generateThumb = async (
  file?: File | null,
  stage: number = 2,
  seekTimeSeconds?: number,
  priorityTier: ThumbPriorityTier = 'background',
  onActiveStart?: () => void
): Promise<string> => {
  if (!file) throw "No file";
  // Hover previews are of any moment the mouse happens to be at: not worth keeping
  const { width, quality } = getStageThumbDimensions(stage, 16, 9);
  const seekKey = seekTimeSeconds !== undefined ? seekTimeSeconds.toFixed(2) : "auto";
  const storeKey =
    priorityTier === 'immediate' ? null : getFileStoreKey(file, `thumb|${stage}|${seekKey}|${width}|${quality}`);
  if (!storeKey) return makeThumb(file, stage, seekTimeSeconds, priorityTier, onActiveStart);

  const startedGeneration = mediaGeneration;
  if (priorityTier === 'forced') forcedThumbLookups++;
  const stored = await readPicture(storeKey).finally(() => {
    if (priorityTier === 'forced') forcedThumbLookups--;
  });
  if (stored) return stored.url;
  if (mediaGeneration !== startedGeneration) return '';
  const url = await makeThumb(file, stage, seekTimeSeconds, priorityTier, onActiveStart);
  if (url) storePicture(storeKey, url, {});
  return url;
};

const makeThumb = (
  file: File,
  stage: number,
  seekTimeSeconds: number | undefined,
  priorityTier: ThumbPriorityTier,
  onActiveStart?: () => void
): Promise<string> => {
  const seekKey = seekTimeSeconds !== undefined ? seekTimeSeconds.toFixed(2) : "auto";
  const dedupeKey = `${file.name}_${file.size}_${file.lastModified}_s${stage}_${seekKey}`;

  if (priorityTier === 'forced') {
    const inFlight = videoThumbInFlight.get(dedupeKey);
    const queuedAt = videoThumbQueue.findIndex((q) => q.dedupeKey === dedupeKey);
    if (queuedAt >= 0) {
      forcedThumbQueue.push({ ...videoThumbQueue.splice(queuedAt, 1)[0], priorityTier });
      pumpForcedThumbQueue();
    }
    if (inFlight) return inFlight;
    const made = new Promise<string>((resolve) => {
      forcedThumbQueue.push({
        file,
        stage,
        seekTimeSeconds,
        priorityTier,
        dedupeKey,
        enqueuedAt: performance.now(),
        resolve,
        onActiveStart,
      });
    });
    videoThumbInFlight.set(dedupeKey, made);
    pumpForcedThumbQueue();
    return made;
  }

  if (isPhoto(file)) {
    return new Promise((resolve) => {
      photoThumbQueue.push({
        file,
        stage,
        seekTimeSeconds,
        priorityTier,
        dedupeKey,
        enqueuedAt: performance.now(),
        resolve,
        onActiveStart,
      });
      pumpPhotoThumbQueue();
    });
  }

  if (priorityTier === 'immediate') dropOlderHoverPreviews(dedupeKey);

  const existingInFlight = videoThumbInFlight.get(dedupeKey);
  if (existingInFlight) {
    const queued = videoThumbQueue.find((q) => q.dedupeKey === dedupeKey);
    if (queued) {
      if (getThumbPriorityWeight(priorityTier) < getThumbPriorityWeight(queued.priorityTier)) {
        queued.priorityTier = priorityTier;
        queued.enqueuedAt = performance.now();
        pumpVideoThumbQueue();
      }
      if (onActiveStart) {
        queued.extraOnActiveStarts = queued.extraOnActiveStarts || [];
        queued.extraOnActiveStarts.push(onActiveStart);
      }
    } else {
      // Already actively decoding; start timer immediately
      onActiveStart?.();
    }
    return existingInFlight;
  }

  const p = new Promise<string>((resolve) => {
    videoThumbQueue.push({
      file,
      stage,
      seekTimeSeconds,
      priorityTier,
      dedupeKey,
      enqueuedAt: performance.now(),
      resolve,
      onActiveStart,
    });
    pumpVideoThumbQueue();
  });
  videoThumbInFlight.set(dedupeKey, p);
  return p;
};

export interface ZoomThumbTarget {
  id: string;
  seekSec: number;
  blockIndex: number;
  stage?: number;
  randomRank?: number;
}

export const generateMultipleThumbsForFile = async (
  file: File,
  targets: ZoomThumbTarget[],
  onEachThumb?: (id: string, dataUrl: string) => void,
  getHoveredBlockIndex?: () => number | null,
  shouldCancel?: () => boolean
): Promise<Map<string, string>> => {
  const results = new Map<string, string>();
  if (!file || targets.length === 0) return results;

  let url = '';
  try {
    url = createPlayableMediaUrl(file) || '';
  } catch (e) {
    return results;
  }
  if (!url) return results;

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  applyMediaCorsForUrl(video, url);
  video.src = url;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: false });

  const captureCurrentFrame = (stage: number = 1) => {
    try {
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 360;
      const { width, height, quality } = getStageThumbDimensions(stage, vw, vh);
      canvas.width = width;
      canvas.height = height;
      if (ctx && vw > 0) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = stage <= 1 ? 'medium' : 'high';
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', quality);
      }
    } catch (e) {
      if (isCanvasSecurityError(e)) {
        emitPerfSpan("ERROR", `zoomThumb SecurityError on cross-origin canvas export`);
      }
    }
    return '';
  };

  const remainingTargets: (ZoomThumbTarget & { randomRank: number })[] = targets.map((t) => ({
    ...t,
    randomRank: t.randomRank ?? Math.random(),
  }));

  await new Promise<void>((resolve) => {
    let seekTimeout: NodeJS.Timeout | null = null;
    let yieldTimer: NodeJS.Timeout | null = null;
    let isDone = false;
    let currentTarget: (ZoomThumbTarget & { randomRank: number }) | null = null;

    const finish = () => {
      if (isDone) return;
      isDone = true;
      if (seekTimeout) clearTimeout(seekTimeout);
      if (yieldTimer) clearTimeout(yieldTimer);
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      revokePlayableMediaUrl(url);
      resolve();
    };

    const overallTimeout = setTimeout(() => {
      finish();
    }, Math.max(8000, targets.length * 1400));

    const pickNextTarget = (): (ZoomThumbTarget & { randomRank: number }) | null => {
      if (remainingTargets.length === 0) return null;

      const hoveredIdx = getHoveredBlockIndex ? getHoveredBlockIndex() : null;
      if (hoveredIdx !== null && hoveredIdx !== undefined && hoveredIdx >= 0) {
        remainingTargets.sort((a, b) => {
          const distA = Math.abs(a.blockIndex - hoveredIdx);
          const distB = Math.abs(b.blockIndex - hoveredIdx);
          const inRadiusA = distA <= 10;
          const inRadiusB = distB <= 10;
          if (inRadiusA && inRadiusB) return distA - distB;
          if (inRadiusA) return -1;
          if (inRadiusB) return 1;
          return a.randomRank - b.randomRank;
        });
      } else {
        remainingTargets.sort((a, b) => a.randomRank - b.randomRank);
      }

      return remainingTargets.shift() || null;
    };

    const scheduleNextSeek = (customDelayMs?: number) => {
      if (isDone) return;
      const delayMs = customDelayMs ?? (isUiBusy() ? 160 : (ThumbnailPrioritization.isPlaying ? 260 : 28));
      yieldTimer = setTimeout(() => {
        if (!isDone) processNext();
      }, delayMs);
    };

    const processNext = () => {
      if (isDone) return;
      if (isBackgroundProcessingPaused() || (shouldCancel && shouldCancel())) {
        clearTimeout(overallTimeout);
        finish();
        return;
      }
      if (isUiBusy() || isQueuesPausedForUiOrPlayback() || (ThumbnailPrioritization.isPlaying && ThumbnailPrioritization.isFullscreenPriorityActive)) {
        scheduleNextSeek(350);
        return;
      }
      if (ThumbnailPrioritization.isPlaying && (!getHoveredBlockIndex || getHoveredBlockIndex() === null)) {
        scheduleNextSeek(280);
        return;
      }

      currentTarget = pickNextTarget();
      if (!currentTarget) {
        clearTimeout(overallTimeout);
        finish();
        return;
      }

      const target = currentTarget;
      const dur = video.duration || 10;
      const safeTime = Math.min(Math.max(0.01, target.seekSec), Math.max(0.01, dur - 0.05));

      if (seekTimeout) clearTimeout(seekTimeout);
      seekTimeout = setTimeout(() => {
        if (isDone) return;
        const dataUrl = captureCurrentFrame(target.stage || 1);
        if (dataUrl) {
          invalidateThumbnailCount();
          results.set(target.id, dataUrl);
          if (onEachThumb) onEachThumb(target.id, dataUrl);
        }
        scheduleNextSeek();
      }, 900);

      video.currentTime = safeTime;
    };

    video.onerror = () => {
      clearTimeout(overallTimeout);
      finish();
    };

    video.onloadeddata = () => {
      processNext();
    };

    video.onseeked = () => {
      if (isDone) return;
      if (seekTimeout) clearTimeout(seekTimeout);
      if (currentTarget) {
        const dataUrl = captureCurrentFrame(currentTarget.stage || 1);
        if (dataUrl) {
          invalidateThumbnailCount();
          results.set(currentTarget.id, dataUrl);
          if (onEachThumb) onEachThumb(currentTarget.id, dataUrl);
        }
      }
      scheduleNextSeek();
    };
  });

  return results;
};

interface FilmstripQueueItem {
  file: File;
  fileKey: string;
  frames: number;
  focusTime: number;
  isHighPriority?: boolean;
  /** Set for the player's own filmstrips: the upcoming video is still in the buffer window. */
  isWanted?: () => boolean;
  resolve: (url: string) => void;
  onActiveStart?: () => void;
  reportError?: (error: string) => void;
}

export const getFileDedupeKey = (file: File): string => `${file.name}_${file.size}_${file.lastModified}`;
const filmstripQueue: FilmstripQueueItem[] = [];
const filmstripInFlightPromises = new Map<string, Promise<string>>();
const preemptedFilmstripKeys = new Set<string>();
type FilmstripWorkEngine = "cpu" | "gpu";
/** Engines that are taken, including the short rest after a filmstrip. */
const busyFilmstripEngines = new Set<FilmstripWorkEngine>();
const runningFilmstrips = new Set<{ item: FilmstripQueueItem; engine: FilmstripWorkEngine }>();
let activeFilmstripWorkers = 0;
let filmstripRetryTimer: any = null;

const getRunningFilmstrip = (fileKey: string): FilmstripQueueItem | undefined =>
  [...runningFilmstrips].find((r) => r.item.fileKey === fileKey)?.item;

/** Paused with the Automatic engine: processor and graphics card may both work, each on its own file. */
export const areBothEnginesFree = (): boolean =>
  isTauriDesktop() && !ThumbnailPrioritization.isPlaying && getFilmstripSettings().engine === "auto";

const isFilmstripOnGpu = (): boolean => [...runningFilmstrips].some((r) => r.engine === "gpu");

const getFreeFilmstripEngine = (): FilmstripWorkEngine | null => {
  if (!areBothEnginesFree()) {
    return activeFilmstripWorkers > 0 ? null : isFilmstripCpuEngineSelected() ? "cpu" : "gpu";
  }
  return !busyFilmstripEngines.has("gpu") ? "gpu" : !busyFilmstripEngines.has("cpu") ? "cpu" : null;
};

export const wasLastFilmstripPreempted = (file?: File | null): boolean => {
  if (!file) return false;
  return preemptedFilmstripKeys.has(getFileDedupeKey(file));
};

const shouldPauseNonActiveFilmstrips = (): boolean => {
  const idleCfg = getThumbIdleConfig();
  return (
    isBackgroundProcessingPaused() ||
    isQueuesPausedForUiOrPlayback() ||
    isUiBusy() ||
    ThumbnailPrioritization.isScrubbing ||
    (idleCfg.mouseIdleHaltEnabled && isMouseMoving(idleCfg.mouseIdleDelayMs)) ||
    ThumbnailPrioritization.isPlaying ||
    isActiveVideoFilmstripHeldOff()
  );
};

const getNonActiveFilmstripWaitMs = (): number => {
  const idleCfg = getThumbIdleConfig();
  const holdRem = isActiveVideoFilmstripHeldOff() ? getActiveVideoFilmstripHoldRemainingMs() : 0;
  const idleRem = idleCfg.mouseIdleHaltEnabled && isMouseMoving(idleCfg.mouseIdleDelayMs)
    ? getMouseIdleRemainingMs(idleCfg.mouseIdleDelayMs)
    : 0;
  return Math.max(80, holdRem, idleRem) + 20;
};

if (typeof window !== "undefined") {
  window.addEventListener(FILMSTRIP_SETTINGS_EVENT, () => void processFilmstripQueue());
}

const scheduleFilmstripQueueRetry = (delayMs: number = 150) => {
  if (filmstripRetryTimer) return;
  filmstripRetryTimer = setTimeout(() => {
    filmstripRetryTimer = null;
    void processFilmstripQueue();
  }, delayMs);
};

type FilmstripKind = "active" | "ahead" | "other";
interface FilmstripWait {
  reason: "paused" | "off" | "delay" | "playback" | "busy";
  ms: number;
}

const isActiveFilmstripFile = (file: File, fileKey: string): boolean => {
  const activeFile = ThumbnailPrioritization.activeVideo?.file;
  return (
    ThumbnailPrioritization.activeFilmstripVisible !== false &&
    Boolean(activeFile) &&
    (file === activeFile || fileKey === getFileDedupeKey(activeFile))
  );
};

const getFilmstripKind = (item: FilmstripQueueItem): FilmstripKind =>
  isActiveFilmstripFile(item.file, item.fileKey) ? "active" : item.isWanted ? "ahead" : "other";

/** Why a filmstrip can't be built right now, or null when it can. */
const getFilmstripWait = (kind: FilmstripKind): FilmstripWait | null => {
  if (isBackgroundProcessingPaused()) return { reason: "paused", ms: 400 };
  // Paused: thumbnails on screen go before every filmstrip that is not on screen
  if (kind !== "active" && !ThumbnailPrioritization.isPlaying && visibleThumbsRunning > immediateThumbsRunning) {
    return { reason: "busy", ms: 250 };
  }
  // The "other" ones can be on the map itself
  if (kind !== "other" && hasMapThumbWork()) return { reason: "busy", ms: 500 };
  if (kind === "other") {
    return shouldPauseNonActiveFilmstrips() ? { reason: "busy", ms: getNonActiveFilmstripWaitMs() } : null;
  }
  if (ThumbnailPrioritization.isPlaying) {
    if (getEffectiveFilmstripPriority() === "off") return { reason: "off", ms: 400 };
    const dwellMs = getActiveVideoFilmstripDwellRemainingMs();
    if (dwellMs > 0) return { reason: "delay", ms: dwellMs + 30 };
    if (shouldHoldFilmstripDuringPlayback()) return { reason: "playback", ms: 400 };
    if (kind === "ahead" && isPlaybackSettling()) return { reason: "playback", ms: 160 };
  } else if (kind === "ahead" && getEffectiveFilmstripPriority() === "passive" && isMouseMoving()) {
    return { reason: "busy", ms: getNonActiveFilmstripWaitMs() };
  }
  if (gpsBatchYieldCount > 0 || isViewTransitionBusy() || isMapWorkBusy() || ThumbnailPrioritization.isScrubbing) {
    return { reason: "busy", ms: 400 };
  }
  if (isActiveVideoFilmstripHeldOff()) {
    return { reason: "busy", ms: Math.max(100, getActiveVideoFilmstripHoldRemainingMs() + 15) };
  }
  return null;
};

const isFilmstripStillWanted = (item: FilmstripQueueItem): boolean =>
  !item.isWanted || isActiveFilmstripFile(item.file, item.fileKey) || item.isWanted();

/** Takes the most important filmstrip that may run now, or schedules the next look. */
const takeNextFilmstrip = (): FilmstripQueueItem | null => {
  for (let i = filmstripQueue.length - 1; i >= 0; i--) {
    const item = filmstripQueue[i];
    if (isFilmstripStillWanted(item)) continue;
    filmstripQueue.splice(i, 1);
    filmstripInFlightPromises.delete(item.fileKey);
    preemptedFilmstripKeys.add(item.fileKey);
    item.resolve('');
  }
  if (filmstripQueue.length === 0) return null;
  // Keep UI responsiveness strictly 1st priority during clicks, wheel, or scrub drags
  if (isUiBusy()) {
    scheduleFilmstripQueueRetry(180);
    return null;
  }

  const focus = getGlobalFocusTime();
  const rank = { active: 0, ahead: 1, other: 2 };
  const kinds = new Map(filmstripQueue.map((item) => [item, getFilmstripKind(item)]));
  filmstripQueue.sort((a, b) => {
    const byKind = rank[kinds.get(a)!] - rank[kinds.get(b)!];
    if (byKind !== 0) return byKind;
    if (a.isHighPriority !== b.isHighPriority) return a.isHighPriority ? -1 : 1;
    return Math.abs(a.focusTime - focus) - Math.abs(b.focusTime - focus);
  });

  const waits = new Map<FilmstripKind, FilmstripWait | null>();
  let waitMs = 1000;
  for (let i = 0; i < filmstripQueue.length; i++) {
    const kind = kinds.get(filmstripQueue[i])!;
    if (!waits.has(kind)) waits.set(kind, getFilmstripWait(kind));
    const wait = waits.get(kind);
    if (!wait) return filmstripQueue.splice(i, 1)[0];
    waitMs = Math.min(waitMs, wait.ms);
  }
  scheduleFilmstripQueueRetry(Math.max(80, waitMs));
  return null;
};

const buildFilmstrip = async (running: FilmstripQueueItem, engine: FilmstripWorkEngine): Promise<void> => {
  const { file, fileKey, reportError } = running;
  const entry = { item: running, engine };
  activeFilmstripWorkers++;
  busyFilmstripEngines.add(engine);
  runningFilmstrips.add(entry);
  preemptedFilmstripKeys.delete(fileKey);
  let url = '';

  try {
    running.onActiveStart?.();
    const shouldAbortTask = () => {
      if (!isFilmstripStillWanted(running)) return true;
      // Playback started: the graphics card belongs to the video, the processor carries on with the filmstrip
      if (engine === "gpu" && ThumbnailPrioritization.isPlaying && isFilmstripCpuEngineSelected() && !cpuFilmstripFailures.has(fileKey)) {
        return true;
      }
      const kind = getFilmstripKind(running);
      if (getFilmstripWait(kind)) return true;
      // The video on screen goes first
      return (
        kind !== "active" &&
        filmstripQueue.some((q) => getFilmstripKind(q) === "active") &&
        !getFilmstripWait("active")
      );
    };
    url = await doGenerateFilmstrip(file, running.frames, engine, reportError, shouldAbortTask, () => {
      preemptedFilmstripKeys.add(fileKey);
    });
  } catch (err: any) {
    reportError?.(err?.message || "Unexpected filmstrip error");
  }

  runningFilmstrips.delete(entry);
  if (url) {
    preemptedFilmstripKeys.delete(fileKey);
    invalidateThumbnailCount();
    const storeKey = getFilmstripStoreKey(file);
    const meta = filmstripMetaByUrl.get(url);
    if (storeKey && meta) storePicture(storeKey, url, meta);
  }
  if (
    !url &&
    preemptedFilmstripKeys.has(fileKey) &&
    filmstripInFlightPromises.has(fileKey) &&
    running.isWanted &&
    isFilmstripStillWanted(running)
  ) {
    // The player still needs it: carry on from the last finished picture once the reason to wait is gone
    filmstripQueue.push(running);
  } else {
    filmstripInFlightPromises.delete(fileKey);
    running.resolve(url);
  }

  // Brief yield between filmstrips so event loop and UI stay snappy
  await new Promise((r) => setTimeout(r, ThumbnailPrioritization.isPlaying ? 140 : 45));
  busyFilmstripEngines.delete(engine);
  activeFilmstripWorkers--;
  void processFilmstripQueue();
  if (activeFilmstripWorkers === 0 && !isBackgroundProcessingPaused()) {
    // Thumbnails take their turn
    if (videoThumbQueue.length > 0) scheduleVideoThumbPump(20);
    if (photoThumbQueue.length > 0) schedulePhotoThumbPump(20);
  }
};

export const processFilmstripQueue = async () => {
  while (filmstripQueue.length > 0) {
    const engine = getFreeFilmstripEngine();
    if (!engine) return;
    const item = takeNextFilmstrip();
    if (!item) return;
    void buildFilmstrip(item, engine);
  }
};

export interface FilmstripStatus {
  percent: number;
  /** Set while the filmstrip is held back. */
  waiting: string | null;
}

/** Progress of a filmstrip that is not ready yet, for the "Loading filmstrip" text. */
export const getFilmstripStatus = (file?: File | null): FilmstripStatus => {
  if (!file) return { percent: 0, waiting: null };
  const fileKey = getFileDedupeKey(file);
  const work = filmstripWork.get(fileKey);
  const percent = work ? Math.floor((work.done / work.frames) * 100) : 0;
  if (getRunningFilmstrip(fileKey)) return { percent, waiting: null };
  const queued = filmstripQueue.find((q) => q.fileKey === fileKey);
  const kind = queued ? getFilmstripKind(queued) : isActiveFilmstripFile(file, fileKey) ? "active" : "other";
  const wait = getFilmstripWait(kind);
  let waiting: string | null = null;
  if (wait?.reason === "paused") waiting = "background work is paused";
  else if (wait?.reason === "off" || (kind === "other" && ThumbnailPrioritization.isPlaying)) waiting = "loads when you pause";
  else if (wait?.reason === "delay") waiting = `starts in ${Math.ceil(wait.ms / 1000)}s`;
  else if (wait?.reason === "playback") waiting = "waiting for smooth playback";
  return { percent, waiting };
};

export const setBackgroundProcessingPaused = (paused: boolean): void => {
  backgroundProcessingPausedState = Boolean(paused);
  safeLocalStorage.removeItem(BACKGROUND_PROCESSING_PAUSE_KEY);
  emitPerfSpan("ENGINE", paused ? "Background processing PAUSED" : "Background processing RESUMED");
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(BACKGROUND_PROCESSING_PAUSE_EVENT, { detail: { paused: backgroundProcessingPausedState } }),
    );
  }
  if (!backgroundProcessingPausedState) {
    pumpVideoThumbQueue();
    pumpPhotoThumbQueue();
    void processFilmstripQueue();
  }
};

export const resetBackgroundProcessingPaused = (): void => {
  if (backgroundProcessingPausedState) {
    setBackgroundProcessingPaused(false);
  } else {
    safeLocalStorage.removeItem(BACKGROUND_PROCESSING_PAUSE_KEY);
  }
};

export interface RuntimeResourceSnapshot {
  thumbnailCacheSize: number;
  validThumbnailCount: number;
  filmstripCacheSize: number;
  validFilmstripCount: number;
  thumbnailStageSize: number;
  thumbnailFailCountSize: number;
  metadataCacheSize: number;
  videoThumbQueueLen: number;
  photoThumbQueueLen: number;
  filmstripQueueLen: number;
  videoThumbInFlightSize: number;
  filmstripInFlightSize: number;
  activeVideoThumbDecoders: number;
  activePhotoThumbDecoders: number;
  activeFilmstripWorkers: number;
  isBackgroundPaused: boolean;
  isManualBackgroundPaused: boolean;
  isTransitionBusy: boolean;
  isMapBusy: boolean;
  isPlaybackBuffering: boolean;
  isUiBusy: boolean;
  isMouseMoving: boolean;
  mouseIdleRemainingMs: number;
  isPlaying: boolean;
  isScrubbing: boolean;
  visibleVideosCount: number;
  userPriorityIdsCount: number;
  activeVideoId: string | null;
}

export const getRuntimeResourceSnapshot = (): RuntimeResourceSnapshot => {
  let validThumbs = 0;
  for (const url of thumbnailCache.values()) {
    if (url && url !== 'error' && url.length > 20) validThumbs++;
  }
  let validFilmstrips = 0;
  for (const url of filmstripCache.values()) {
    if (url && url !== 'error' && url.length > 20) validFilmstrips++;
  }
  const manualPaused = isBackgroundProcessingPaused();
  const transitionBusy = isViewTransitionBusy();
  const mapBusy = isMapWorkBusy();
  const playbackBuffering = isPlaybackBufferingActive();
  const gatedPaused = manualPaused || isQueuesPausedForUiOrPlayback();
  return {
    thumbnailCacheSize: thumbnailCache.size,
    validThumbnailCount: validThumbs,
    filmstripCacheSize: filmstripCache.size,
    validFilmstripCount: validFilmstrips,
    thumbnailStageSize: thumbnailStageMap.size,
    thumbnailFailCountSize: thumbnailFailCountMap.size,
    metadataCacheSize: memoryMetadataCache.size,
    videoThumbQueueLen: videoThumbQueue.length,
    photoThumbQueueLen: photoThumbQueue.length,
    filmstripQueueLen: filmstripQueue.length,
    videoThumbInFlightSize: videoThumbInFlight.size,
    filmstripInFlightSize: filmstripInFlightPromises.size,
    activeVideoThumbDecoders,
    activePhotoThumbDecoders,
    activeFilmstripWorkers,
    isBackgroundPaused: gatedPaused,
    isManualBackgroundPaused: manualPaused,
    isTransitionBusy: transitionBusy,
    isMapBusy: mapBusy,
    isPlaybackBuffering: playbackBuffering,
    isUiBusy: isUiBusy(),
    isMouseMoving: isMouseMoving(),
    mouseIdleRemainingMs: Math.round(getMouseIdleRemainingMs()),
    isPlaying: ThumbnailPrioritization.isPlaying,
    isScrubbing: ThumbnailPrioritization.isScrubbing,
    visibleVideosCount: ThumbnailPrioritization.visibleVideos?.length || 0,
    userPriorityIdsCount: ThumbnailPrioritization.userPriorityIds.size,
    activeVideoId: ThumbnailPrioritization.activeVideo?.id || null,
  };
};

export const PICTURES_RELEASED_EVENT = "stitch-pictures-released";

/** Lets go of thumbnails and filmstrips that are not on screen. Returns how many. */
export const releaseHiddenPictures = (): number => {
  const T = ThumbnailPrioritization;
  const kept = new Set<string | undefined | null>([
    ...T.visibleVideos.flatMap((v) => [v.id, v.originalId, ...(v.clusterVideos?.map((c: { id: string }) => c.id) || [])]),
    T.hoveredVideo?.id,
    T.activeVideo?.id,
    T.lastInteractedId,
    ...T.userPriorityIds,
  ]);
  let released = 0;
  for (const cache of [filmstripCache, thumbnailCache]) {
    for (const [id, url] of cache) {
      // A blob address would have to be revoked, and a view that still shows it would go blank
      if (kept.has(id) || !url.startsWith("data:")) continue;
      cache.delete(id);
      if (cache === thumbnailCache) thumbnailStageMap.delete(id);
      released += 1;
    }
  }
  invalidateThumbnailCount();
  window.dispatchEvent(new CustomEvent("thumbnail_count_change", { detail: getTotalGeneratedThumbnailCount(true) }));
  window.dispatchEvent(new CustomEvent(PICTURES_RELEASED_EVENT));
  return released;
};

export const clearAllBackgroundMediaQueuesAndCaches = (options?: { clearCaches?: boolean }) => {
  const clearCaches = options?.clearCaches !== false;

  if (pumpVideoThumbScheduled) {
    clearTimeout(pumpVideoThumbScheduled);
    pumpVideoThumbScheduled = null;
  }
  if (pumpPhotoThumbScheduled) {
    clearTimeout(pumpPhotoThumbScheduled);
    pumpPhotoThumbScheduled = null;
  }
  if (filmstripRetryTimer) {
    clearTimeout(filmstripRetryTimer);
    filmstripRetryTimer = null;
  }

  while (videoThumbQueue.length > 0) {
    const task = videoThumbQueue.pop();
    try { task?.resolve(''); } catch {}
  }
  while (forcedThumbQueue.length > 0) {
    const task = forcedThumbQueue.pop();
    try { task?.resolve(''); } catch {}
  }
  while (photoThumbQueue.length > 0) {
    const task = photoThumbQueue.pop();
    try { task?.resolve(''); } catch {}
  }
  while (filmstripQueue.length > 0) {
    const item = filmstripQueue.pop();
    try { item?.resolve(''); } catch {}
  }

  videoThumbInFlight.clear();
  filmstripInFlightPromises.clear();
  filmstripLookups.clear();
  mediaGeneration++;
  filmstripWork.clear();
  preemptedFilmstripKeys.clear();

  ThumbnailPrioritization.activeVideo = null;
  ThumbnailPrioritization.hoveredVideo = null;
  ThumbnailPrioritization.visibleVideos = [];
  ThumbnailPrioritization.userPriorityIds.clear();
  ThumbnailPrioritization.lastInteractedId = null;
  ThumbnailPrioritization.forceRenderAllActive = false;
  ThumbnailPrioritization.isPlaying = false;
  ThumbnailPrioritization.isFullscreenPriorityActive = false;
  ThumbnailPrioritization.isScrubbing = false;
  activeVideoDwellId = null;
  activeVideoShownAt = 0;

  if (clearCaches) {
    for (const url of thumbnailCache.values()) {
      if (url && url.startsWith('blob:')) {
        try { URL.revokeObjectURL(url); } catch {}
      }
    }
    for (const url of filmstripCache.values()) {
      if (url && url.startsWith('blob:')) {
        try { URL.revokeObjectURL(url); } catch {}
      }
    }
    thumbnailCache.clear();
    thumbnailStageMap.clear();
    thumbnailFailCountMap.clear();
    filmstripCache.clear();
    filmstripMetaCache.clear();
    filmstripMetaByUrl.clear();
    filmstripFailCountMap.clear();
    clearCacheListeners.forEach((listener) => listener());
    invalidateThumbnailCount();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("thumbnail_count_change", { detail: 0 }));
    }
  }

  emitPerfSpan("CACHE", `Cleared background queues${clearCaches ? " & media caches" : ""}`);
};

export const generateFilmstrip = (
  file?: File | null,
  requestedFrames?: number,
  focusTime: number = 0,
  onActiveStart?: () => void,
  reportError?: (error: string) => void,
  isHighPriority: boolean = false,
  isWanted?: () => boolean
): Promise<string> => {
  if (!file) return Promise.resolve('');
  const activeBarVisible = ThumbnailPrioritization.activeFilmstripVisible !== false;
  const activeFile = ThumbnailPrioritization.activeVideo?.file;
  const fileKey = getFileDedupeKey(file);
  const matchesActive = Boolean(activeFile) && (file === activeFile || getFileDedupeKey(activeFile) === fileKey);
  const highPrio = activeBarVisible && (isHighPriority || matchesActive);
  const frames = Math.min(20, Math.max(4, requestedFrames || 8));

  const existingPromise = filmstripInFlightPromises.get(fileKey);
  if (existingPromise) {
    // Promote existing queued item if newly elevated to active video priority
    const running = getRunningFilmstrip(fileKey);
    if (isWanted && running) running.isWanted = isWanted;
    const queuedItem = filmstripQueue.find((q) => q.fileKey === fileKey) ?? filmstripLookups.get(fileKey);
    if (queuedItem) {
      if (isWanted) queuedItem.isWanted = isWanted;
      queuedItem.frames = Math.max(queuedItem.frames, frames);
      if (highPrio && !queuedItem.isHighPriority) {
        queuedItem.isHighPriority = true;
        processFilmstripQueue();
      }
    }
    return existingPromise;
  }

  preemptedFilmstripKeys.delete(fileKey);

  const p = new Promise<string>((resolve) => {
    const item: FilmstripQueueItem = {
      file,
      fileKey,
      frames,
      focusTime,
      isHighPriority: highPrio,
      isWanted,
      resolve,
      onActiveStart,
      reportError,
    };
    const enqueue = () => {
      if (item.isHighPriority) filmstripQueue.unshift(item);
      else filmstripQueue.push(item);
      processFilmstripQueue();
    };
    if (!getFilmstripStoreKey(file)) {
      enqueue();
      return;
    }
    filmstripLookups.set(fileKey, item);
    void readStoredFilmstrip(file, frames).then((url) => {
      const isStillWanted = filmstripLookups.get(fileKey) === item;
      if (isStillWanted) filmstripLookups.delete(fileKey);
      if (isStillWanted && !url) {
        enqueue();
        return;
      }
      if (isStillWanted) filmstripInFlightPromises.delete(fileKey);
      // The album was closed meanwhile: that is no failure of the file
      else if (!url) preemptedFilmstripKeys.add(fileKey);
      resolve(url);
    });
  });
  filmstripInFlightPromises.set(fileKey, p);
  return p;
};

/** Filmstrips that are being looked for on the disk, before they go into the queue. */
const filmstripLookups = new Map<string, FilmstripQueueItem>();
/** As many pictures as any view needs; the scrub bars add their own on top. */
const ENOUGH_STORED_FRAMES = 8;

const getFilmstripStoreKey = (file: File): string | null => {
  if (isPhoto(file)) return null;
  const { thumbStageScale, thumbJpegQuality } = getMediaQualitySettings();
  return getFileStoreKey(file, `strip|${thumbStageScale}|${thumbJpegQuality}`);
};

/** A filmstrip that was made before, or '' when there is none with enough pictures. */
export const readStoredFilmstrip = async (file: File, requestedFrames: number = ENOUGH_STORED_FRAMES): Promise<string> => {
  const key = getFilmstripStoreKey(file);
  const stored = key && (await readPicture<FilmstripMeta>(key));
  if (!stored || !(stored.note.frames > 0)) return '';
  const { frames, durationSec } = stored.note;
  const needed = durationSec ? getFilmstripFrameCount(durationSec, requestedFrames) : 1;
  if (frames < Math.min(ENOUGH_STORED_FRAMES, needed)) return '';
  filmstripMetaCache.set(getFileDedupeKey(file), stored.note);
  filmstripMetaByUrl.set(stored.url, stored.note);
  return stored.url;
};

interface FilmstripWork {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  requestedFrames: number;
  frames: number;
  frameWidth: number;
  frameHeight: number;
  timestamps: number[];
  /** Pictures already drawn, so an interrupted filmstrip carries on instead of starting over. */
  done: number;
}

const MAX_UNFINISHED_FILMSTRIPS = 4;
const filmstripWork = new Map<string, FilmstripWork>();

const getUnfinishedFilmstrip = (fileKey: string, requestedFrames: number): FilmstripWork | null => {
  const work = filmstripWork.get(fileKey);
  return work && work.requestedFrames >= requestedFrames ? work : null;
};

const getFilmstripFrameCount = (duration: number, requested: number): number => {
  const max = duration < 2.5 ? 4 : duration < 6 ? 8 : duration < 20 ? 12 : 20;
  return Math.max(4, Math.min(requested, max));
};

const isExclusivePlaybackActive = (): boolean =>
  ThumbnailPrioritization.isPlaying &&
  (ThumbnailPrioritization.isFullscreenPriorityActive ||
    safeLocalStorage.getItem("stitch_dvr_playback_priority") === "ultra");

const getFilmstripFrameWidth = (frames: number): number => {
  const target = Math.round(Math.max(192, Math.min(460, 280 * (getMediaQualitySettings().thumbStageScale || 1.0))));
  // Slightly lighter frames during fullscreen/ultra playback keep GPU compositing effortless
  const base = isExclusivePlaybackActive() ? Math.min(256, target) : target;
  // Keep total canvas strip width safely under WebGL/2D 8192px texture limit even with 20 frames
  return Math.min(base, Math.max(140, Math.floor(7200 / frames)));
};

const startFilmstripWork = (
  fileKey: string,
  duration: number,
  requestedFrames: number,
  frames: number,
  frameWidth: number,
  frameHeight: number,
): FilmstripWork => {
  const canvas = document.createElement('canvas');
  canvas.width = frameWidth * frames;
  canvas.height = frameHeight;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = isExclusivePlaybackActive()
      ? 'low'
      : getMediaQualitySettings().thumbStageScale >= 1.25 ? 'high' : 'medium';
  }
  const work: FilmstripWork = {
    canvas,
    ctx,
    requestedFrames,
    frames,
    frameWidth,
    frameHeight,
    timestamps: Array.from({ length: frames }, (_, i) => (duration / frames) * (i + 0.5)),
    done: 0,
  };
  filmstripWork.delete(fileKey);
  filmstripWork.set(fileKey, work);
  while (filmstripWork.size > MAX_UNFINISHED_FILMSTRIPS) {
    filmstripWork.delete(filmstripWork.keys().next().value as string);
  }
  return work;
};

const finishFilmstripWork = (fileKey: string, work: FilmstripWork): string => {
  filmstripWork.delete(fileKey);
  const quality = getMediaQualitySettings().thumbJpegQuality;
  const dataUrl = work.canvas.toDataURL(
    'image/jpeg',
    isExclusivePlaybackActive() ? Math.min(0.8, quality || 0.78) : Math.min(0.95, (quality || 0.8) + 0.05),
  );
  if (dataUrl) {
    const meta: FilmstripMeta = {
      frames: work.frames,
      frameWidth: work.frameWidth,
      frameHeight: work.frameHeight,
      frameAspect: work.frameWidth / Math.max(1, work.frameHeight),
      durationSec: work.timestamps[0] * 2 * work.frames,
    };
    filmstripMetaCache.set(fileKey, meta);
    filmstripMetaByUrl.set(dataUrl, meta);
  }
  return dataUrl;
};

// Files FFmpeg could not read; the built-in video player builds their filmstrips
const cpuFilmstripFailures = new Set<string>();

/** True when filmstrips are decoded by the bundled FFmpeg on the processor right now. */
const isFilmstripCpuEngineSelected = (): boolean => {
  if (!isTauriDesktop()) return false;
  const engine = getFilmstripSettings().engine;
  return engine === "cpu" || (engine === "auto" && ThumbnailPrioritization.isPlaying);
};

export const getFilmstripSourcePath = (file: File): string => {
  const f = file as any;
  return f.__steamDashCachedPath || f.__tauriPath || f.absolutePath || '';
};

/** Builds a filmstrip with FFmpeg. Returns null when the built-in player should do it instead. */
const generateFilmstripOnCpu = async (
  path: string,
  fileKey: string,
  requestedFrames: number,
  shouldAbort: () => boolean,
  onPreempted?: () => void
): Promise<string | null> => {
  try {
    let work = getUnfinishedFilmstrip(fileKey, requestedFrames);
    let duration = 0;
    if (!work) {
      duration = await probeFilmstripDuration(path);
      if (!(duration > 0)) throw new Error("unknown duration");
    }
    const frames = work?.frames ?? getFilmstripFrameCount(duration, requestedFrames);
    const frameWidth = work?.frameWidth ?? getFilmstripFrameWidth(frames);

    while (!work || work.done < work.frames) {
      if (shouldAbort()) {
        onPreempted?.();
        return '';
      }
      if (isUiBusy()) {
        await new Promise((r) => setTimeout(r, 120));
        continue;
      }
      const index = work?.done ?? 0;
      const step = work ? work.timestamps[1] - work.timestamps[0] : duration / frames;
      const playing = ThumbnailPrioritization.isPlaying;
      const level = getEffectiveFilmstripPriority();
      const image = await readFilmstripFrame(
        path,
        step * (index + 0.5),
        frameWidth,
        !playing || level === "aggressive" ? 4 : level === "balanced" ? 2 : 1,
        step >= 12,
      );
      if (!work) {
        const height = Math.round((image.height / Math.max(1, image.width)) * frameWidth);
        work = startFilmstripWork(fileKey, duration, requestedFrames, frames, frameWidth, height);
      }
      work.ctx?.drawImage(image, index * work.frameWidth, 0, work.frameWidth, work.frameHeight);
      image.close();
      work.done = index + 1;
      const restMs = !playing || level === "aggressive" ? 0 : level === "balanced" ? 60 : 250;
      if (restMs > 0) await new Promise((r) => setTimeout(r, restMs));
    }
    return finishFilmstripWork(fileKey, work);
  } catch (err: any) {
    emitPerfSpan("ERROR", `CPU filmstrip failed, using the built-in player: ${err?.message || err}`);
    cpuFilmstripFailures.add(fileKey);
    return null;
  }
};

const attemptGenerateFilmstrip = (
  file: File,
  url: string,
  frames: number,
  reportError?: (error: string) => void,
  shouldAbort?: () => boolean,
  onPreempted?: () => void
): Promise<{ dataUrl: string; shouldRetryBlob: boolean }> => {
  return new Promise((resolve) => {
    if (shouldAbort && shouldAbort()) {
      onPreempted?.();
      revokePlayableMediaUrl(url);
      resolve({ dataUrl: '', shouldRetryBlob: false });
      return;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    applyMediaCorsForUrl(video, url);
    video.src = url;

    let isCleanedUp = false;
    let seekTimer: any = null;
    let nextSeekTimer: any = null;

    const cleanup = () => {
      if (isCleanedUp) return;
      isCleanedUp = true;
      if (seekTimer) clearTimeout(seekTimer);
      if (nextSeekTimer) clearTimeout(nextSeekTimer);
      video.onerror = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.removeAttribute('src');
      video.load();
      revokePlayableMediaUrl(url);
    };

    const doneAtStart = filmstripWork.get(getFileDedupeKey(file))?.done ?? 0;
    const overallTimeout = setTimeout(() => {
      // Slow but moving: keep what is done and carry on later instead of counting it as a failure
      if ((filmstripWork.get(getFileDedupeKey(file))?.done ?? 0) > doneAtStart) onPreempted?.();
      else reportError?.("Filmstrip generation timed out");
      cleanup();
      resolve({ dataUrl: '', shouldRetryBlob: false });
    }, ThumbnailPrioritization.isPlaying ? 26000 : 15000);

    const resetSeekTimer = (frameIdx: number, targetTime: number) => {
      if (seekTimer) clearTimeout(seekTimer);
      seekTimer = setTimeout(() => {
        reportError?.(`Seek stall: Video failed to seek to frame ${frameIdx + 1}/${frames} (${targetTime.toFixed(1)}s) within 5s`);
        clearTimeout(overallTimeout);
        cleanup();
        resolve({ dataUrl: '', shouldRetryBlob: false });
      }, 5000);
    };

    const handleVideoError = () => {
      const err = video.error;
      let errorMsg = "HTML5 Video playback error";
      if (err) {
        if (err.code === 1) errorMsg = "MEDIA_ERR_ABORTED: Video loading aborted";
        else if (err.code === 2) errorMsg = "MEDIA_ERR_NETWORK: Network or file read error";
        else if (err.code === 3) errorMsg = "MEDIA_ERR_DECODE: Video decoding error (unsupported codec profile or corrupted stream)";
        else if (err.code === 4) errorMsg = "MEDIA_ERR_SRC_NOT_SUPPORTED: Format/codec (e.g. H.265/HEVC) is not natively supported by this browser";
        if (err.message) errorMsg += ` (${err.message})`;
      }
      const nonBlob = !url.startsWith('blob:') && !url.startsWith('data:');
      if (!nonBlob) {
        reportError?.(errorMsg);
      }
      clearTimeout(overallTimeout);
      cleanup();
      resolve({ dataUrl: '', shouldRetryBlob: nonBlob });
    };

    video.onerror = handleVideoError;

    video.onloadeddata = () => {
      if (video.duration === 0 || isNaN(video.duration)) {
        reportError?.("Video loaded with zero or invalid duration");
        clearTimeout(overallTimeout);
        cleanup();
        resolve({ dataUrl: '', shouldRetryBlob: false });
        return;
      }

      if (shouldAbort && shouldAbort()) {
        onPreempted?.();
        clearTimeout(overallTimeout);
        cleanup();
        resolve({ dataUrl: '', shouldRetryBlob: false });
        return;
      }

      const fileKey = getFileDedupeKey(file);
      let work = getUnfinishedFilmstrip(fileKey, frames);
      if (!work) {
        const count = getFilmstripFrameCount(video.duration, frames);
        const width = getFilmstripFrameWidth(count);
        const height = Math.round(((video.videoHeight || 360) / (video.videoWidth || 640)) * width) || Math.round((width * 9) / 16);
        work = startFilmstripWork(fileKey, video.duration, frames, count, width, height);
      }
      const { ctx, frameWidth, frameHeight, timestamps, frames: actualFrames } = work;
      let currentFrame = work.done;

      const yieldFrameIfPlaying = (cb: () => void) => {
        if (!ThumbnailPrioritization.isPlaying) {
          cb();
          return;
        }
        let ran = false;
        const runOnce = () => {
          if (ran || isCleanedUp) return;
          ran = true;
          cb();
        };
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => setTimeout(runOnce, 0));
          setTimeout(runOnce, 60);
        } else {
          setTimeout(runOnce, 16);
        }
      };

      const advanceSeek = () => {
        if (isCleanedUp) return;
        if (shouldAbort && shouldAbort()) {
          onPreempted?.();
          clearTimeout(overallTimeout);
          cleanup();
          resolve({ dataUrl: '', shouldRetryBlob: false });
          return;
        }
        // Cooperative breathing room between seeks so active video playback stays silky-smooth without frame drops
        const delayMs = isUiBusy()
          ? 180
          : !ThumbnailPrioritization.isPlaying
            ? 8
            : getEffectiveFilmstripPriority() === "aggressive"
              ? 60
              : isExclusivePlaybackActive()
                ? 240
                : 180;
        nextSeekTimer = setTimeout(() => {
          if (isCleanedUp) return;
          if (shouldAbort && shouldAbort()) {
            onPreempted?.();
            clearTimeout(overallTimeout);
            cleanup();
            resolve({ dataUrl: '', shouldRetryBlob: false });
            return;
          }
          if (isUiBusy()) {
            advanceSeek();
            return;
          }
          yieldFrameIfPlaying(() => {
            if (isCleanedUp) return;
            resetSeekTimer(currentFrame, timestamps[currentFrame]);
            video.currentTime = timestamps[currentFrame];
          });
        }, delayMs);
      };

      video.onseeked = () => {
        if (isCleanedUp) return;
        if (seekTimer) clearTimeout(seekTimer);
        yieldFrameIfPlaying(() => {
          if (isCleanedUp) return;
          if (ctx) {
            try {
              ctx.drawImage(video, currentFrame * frameWidth, 0, frameWidth, frameHeight);
            } catch {}
          }
          currentFrame++;
          work.done = currentFrame;

          if (currentFrame < actualFrames) {
            advanceSeek();
          } else {
            clearTimeout(overallTimeout);
            const exportStrip = () => {
              if (isCleanedUp) return;
              try {
                const dataUrl = finishFilmstripWork(fileKey, work);
                cleanup();
                resolve({ dataUrl, shouldRetryBlob: false });
              } catch (err: any) {
                const secErr = isCanvasSecurityError(err);
                if (secErr) {
                  emitPerfSpan("ERROR", `filmstrip SecurityError on cross-origin canvas export`);
                }
                if (!secErr || url.startsWith('blob:')) {
                  reportError?.(err?.message || "Failed to export filmstrip canvas");
                }
                cleanup();
                resolve({ dataUrl: '', shouldRetryBlob: secErr && !url.startsWith('blob:') });
              }
            };
            if (ThumbnailPrioritization.isPlaying && typeof (window as any).requestIdleCallback === "function") {
              (window as any).requestIdleCallback(exportStrip, { timeout: 250 });
            } else {
              exportStrip();
            }
          }
        });
      };

      if (currentFrame >= actualFrames) currentFrame = actualFrames - 1;
      resetSeekTimer(currentFrame, timestamps[currentFrame]);
      video.currentTime = timestamps[currentFrame];
    };
  });
};

const doGenerateFilmstrip = async (
  file: File,
  frames: number = 8,
  engine: FilmstripWorkEngine,
  reportError?: (error: string) => void,
  shouldAbort?: () => boolean,
  onPreempted?: () => void
): Promise<string> => {
  const fileKey = getFileDedupeKey(file);
  if (isPhoto(file)) {
    try {
      const thumbUrl = await generateThumb(file, 1, undefined, 'visible');
      if (thumbUrl) {
        const meta: FilmstripMeta = { frames: 1, frameWidth: 320, frameHeight: 180, frameAspect: 16 / 9 };
        filmstripMetaCache.set(fileKey, meta);
        filmstripMetaByUrl.set(thumbUrl, meta);
      }
      return thumbUrl;
    } catch {
      return '';
    }
  }
  if (shouldAbort && shouldAbort()) {
    onPreempted?.();
    return '';
  }

  // Fast multi-chunk stitched preview for unremuxed Steam DASH recordings (never triggers full-session remux)
  const steamFolder = (file as any)?.__steamDashFolderPath as string | undefined;
  const steamCached = (file as any)?.__steamDashCachedPath as string | undefined;
  if ((file as any)?.__isSteamDash && steamFolder && !steamCached) {
    try {
      const minC = Number((file as any)?.__steamDashMinChunk ?? 0);
      const maxC = Number((file as any)?.__steamDashMaxChunk ?? minC);
      const count = Math.min(12, Math.max(1, frames || 4));
      const targets: number[] = [];
      if (maxC <= minC || count === 1) {
        targets.push(minC);
      } else {
        for (let i = 0; i < count; i++) {
          targets.push(Math.round(minC + ((maxC - minC) * (i + 0.5)) / count));
        }
      }
      const urls: string[] = [];
      for (const ci of targets) {
        if (shouldAbort && shouldAbort()) {
          onPreempted?.();
          return '';
        }
        const dUrl = await extractSteamDashThumbnail(steamFolder, ci, undefined);
        if (dUrl && dUrl.length > 20) urls.push(dUrl);
      }
      if (urls.length === 0) return '';
      if (urls.length === 1) {
        const meta: FilmstripMeta = { frames: 1, frameWidth: 320, frameHeight: 180, frameAspect: 16 / 9 };
        filmstripMetaCache.set(fileKey, meta);
        filmstripMetaByUrl.set(urls[0], meta);
        return urls[0];
      }
      const loadedImgs = await Promise.all(
        urls.map(
          (u) =>
            new Promise<HTMLImageElement | null>((res) => {
              const im = new Image();
              im.onload = () => res(im);
              im.onerror = () => res(null);
              im.src = u;
            })
        )
      );
      const valid = loadedImgs.filter((im): im is HTMLImageElement => Boolean(im));
      if (valid.length === 0) return '';
      const fw = 280;
      const fh = Math.round(((valid[0].naturalHeight || 180) / (valid[0].naturalWidth || 320)) * fw) || 158;
      const canvas = document.createElement('canvas');
      canvas.width = fw * valid.length;
      canvas.height = fh;
      const ctx = canvas.getContext('2d');
      if (!ctx) return urls[0];
      valid.forEach((im, idx) => {
        ctx.drawImage(im, idx * fw, 0, fw, fh);
      });
      const outUrl = canvas.toDataURL('image/jpeg', 0.82);
      const meta: FilmstripMeta = { frames: valid.length, frameWidth: fw, frameHeight: fh, frameAspect: fw / Math.max(1, fh) };
      filmstripMetaCache.set(fileKey, meta);
      filmstripMetaByUrl.set(outUrl, meta);
      return outUrl;
    } catch {
      return '';
    }
  }

  const sourcePath = getFilmstripSourcePath(file);
  if (sourcePath && engine === "cpu" && isTauriDesktop() && !cpuFilmstripFailures.has(fileKey)) {
    const strip = await generateFilmstripOnCpu(sourcePath, fileKey, frames, shouldAbort || (() => false), onPreempted);
    if (strip !== null) return strip;
    if (shouldAbort && shouldAbort()) {
      onPreempted?.();
      return '';
    }
  }

  let url = '';
  try {
    url = createPlayableMediaUrl(file) || '';
  } catch {
    url = '';
  }
  if (url) {
    const first = await attemptGenerateFilmstrip(file, url, frames, reportError, shouldAbort, onPreempted);
    if (first.dataUrl) return first.dataUrl;
    if (!first.shouldRetryBlob) return '';
  }

  if (shouldAbort && shouldAbort()) {
    onPreempted?.();
    return '';
  }

  const blobUrl = await createBlobMediaUrlFallback(file, 150 * 1024 * 1024);
  if (!blobUrl) {
    reportError?.("Cross-origin filmstrip export blocked and file exceeds safe fallback buffer");
    return '';
  }
  const second = await attemptGenerateFilmstrip(file, blobUrl, frames, reportError, shouldAbort, onPreempted);
  return second.dataUrl || '';
};

export const sanitizeFileName = (name: string): string => {
  if (!name) return "";
  // Replace various non-breaking and strange spaces with standard space
  return name.replace(/[\u00A0\u1680\u180E\u2000-\u200B\u202F\u205F\u3000]/g, " ");
};

const MONTH_MAP: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11
};

const MONTH_NAMES_REGEX = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";

export const extractTimeFromText = (str: string): { h: number; min: number; sec: number; ms?: number } | null => {
  // Check 12-hour format with AM/PM: e.g. "9:29 AM", "09:29:30 PM", "9.29am", "9_29_AM", "7:22:26 PM"
  const ampmMatch = str.match(/(?:^|[\s_\-T])(\d{1,2})[:\.\-_](\d{2})(?:[:\.\-_](\d{2}))?(?:\.(\d{1,4}))?\s*(am|pm)/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const min = parseInt(ampmMatch[2], 10);
    const sec = ampmMatch[3] ? parseInt(ampmMatch[3], 10) : 0;
    const ms = ampmMatch[4] ? parseInt(ampmMatch[4].padEnd(3, '0').slice(0, 3), 10) : 0;
    const isPm = ampmMatch[5].toLowerCase() === "pm";
    if (isPm && h < 12) h += 12;
    if (!isPm && h === 12) h = 0;
    return { h, min, sec, ms };
  }

  // Check 24-hour time with delimiters: e.g. "19:12:28", "19.12.28", "19-12-28", "19_12_28", "T191228"
  const h24Match = str.match(/(?:^|[\s_\-T])([01]\d|2[0-3])[:\.\-_]([0-5]\d)(?:[:\.\-_]([0-5]\d))?(?:\.(\d{1,4}))?(?:[^\d]|$)/);
  if (h24Match) {
    return {
      h: parseInt(h24Match[1], 10),
      min: parseInt(h24Match[2], 10),
      sec: h24Match[3] ? parseInt(h24Match[3], 10) : 0,
      ms: h24Match[4] ? parseInt(h24Match[4].padEnd(3, '0').slice(0, 3), 10) : 0
    };
  }

  // Check compact time: e.g. "191228" or "191228430" (InShot / Android camera / dashcam with optional milliseconds)
  const compactMatch = str.match(/(?:^|[\s_\-T])([01]\d|2[0-3])([0-5]\d)([0-5]\d)(?:(\d{1,4}))?(?:[^\d]|$)/);
  if (compactMatch) {
    return {
      h: parseInt(compactMatch[1], 10),
      min: parseInt(compactMatch[2], 10),
      sec: parseInt(compactMatch[3], 10),
      ms: compactMatch[4] ? parseInt(compactMatch[4].padEnd(3, '0').slice(0, 3), 10) : 0
    };
  }

  // Do NOT default to noon 12:00:00! Return null so caller knows time is omitted.
  return null;
};

export interface ParsedDateDetail {
  timestamp: number;
  hasExplicitTime: boolean;
}

export const parseDateFromStringWithDetail = (str?: string): ParsedDateDetail | null => {
  if (!str) return null;
  const s = str.trim();

  // Pattern 2: YYYYMMDD_HHMMSS or YYYYMMDD-HHMMSS or InShot_YYYYMMDD_HHMMSSmmm
  // e.g. "InShot_20260102_030405678 Sample Clip 2026.mp4" or "20260102_030405.mp4"
  const mIsoCompact = s.match(/(?:^|[^\d])(19\d\d|20\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[_\-T\s]([01]\d|2[0-3])([0-5]\d)([0-5]\d)(?:(\d{1,4}))?)?(?:[^\d]|$)/);
  if (mIsoCompact) {
    const y = parseInt(mIsoCompact[1], 10);
    const m = parseInt(mIsoCompact[2], 10) - 1;
    const d = parseInt(mIsoCompact[3], 10);
    if (mIsoCompact[4]) {
      const h = parseInt(mIsoCompact[4], 10);
      const min = parseInt(mIsoCompact[5], 10);
      const sec = parseInt(mIsoCompact[6], 10);
      const ms = mIsoCompact[7] ? parseInt(mIsoCompact[7].padEnd(3, '0').slice(0, 3), 10) : 0;
      return { timestamp: new Date(y, m, d, h, min, sec, ms).getTime(), hasExplicitTime: true };
    } else {
      // Date only without explicit time
      return { timestamp: new Date(y, m, d, 0, 0, 0, 0).getTime(), hasExplicitTime: false };
    }
  }

  // Pattern 1: Natural date with month name (e.g. "April 15, 2010", "Apr 15, 2010", "April 15 2010")
  const mMonthDayYear = s.match(new RegExp(`(?:^|[\\s_\\-\\(])(${MONTH_NAMES_REGEX})[\\s_\\-\\.]+(\\d{1,2})(?:st|nd|rd|th)?[,\\s_\\-\\.]+(\\d{4}|\\d{2})`, "i"));
  if (mMonthDayYear) {
    const month = MONTH_MAP[mMonthDayYear[1].toLowerCase()];
    const day = parseInt(mMonthDayYear[2], 10);
    let year = parseInt(mMonthDayYear[3], 10);
    if (year < 100) year += year > 70 ? 1900 : 2000;
    if (month !== undefined && day >= 1 && day <= 31 && year >= 1970 && year <= 2099) {
      const time = extractTimeFromText(s);
      if (time) {
        return { timestamp: new Date(year, month, day, time.h, time.min, time.sec, time.ms || 0).getTime(), hasExplicitTime: true };
      }
      return { timestamp: new Date(year, month, day, 0, 0, 0).getTime(), hasExplicitTime: false };
    }
  }

  // Pattern 1b: Day Month Year (e.g. "15-Apr-10", "15 April 2010", "15-Apr-2010")
  const mDayMonthYear = s.match(new RegExp(`(?:^|[\\s_\\-\\(])(\\d{1,2})(?:st|nd|rd|th)?[\\s_\\-\\.]+(${MONTH_NAMES_REGEX})[\\s_\\-\\.]+(\\d{4}|\\d{2})`, "i"));
  if (mDayMonthYear) {
    const day = parseInt(mDayMonthYear[1], 10);
    const month = MONTH_MAP[mDayMonthYear[2].toLowerCase()];
    let year = parseInt(mDayMonthYear[3], 10);
    if (year < 100) year += year > 70 ? 1900 : 2000;
    if (month !== undefined && day >= 1 && day <= 31 && year >= 1970 && year <= 2099) {
      const time = extractTimeFromText(s);
      if (time) {
        return { timestamp: new Date(year, month, day, time.h, time.min, time.sec, time.ms || 0).getTime(), hasExplicitTime: true };
      }
      return { timestamp: new Date(year, month, day, 0, 0, 0).getTime(), hasExplicitTime: false };
    }
  }

  // Pattern 3: YYYY-MM-DD or YYYY_MM_DD or YYYY.MM.DD
  const mIsoDelim = s.match(/(?:^|[^\d])(19\d\d|20\d\d)[_\-\.](0[1-9]|1[0-2])[_\-\.](0[1-9]|[12]\d|3[01])(?:[^\d]|$)/);
  if (mIsoDelim) {
    const y = parseInt(mIsoDelim[1], 10);
    const m = parseInt(mIsoDelim[2], 10) - 1;
    const d = parseInt(mIsoDelim[3], 10);
    const time = extractTimeFromText(s.replace(mIsoDelim[0], " "));
    if (time) {
      return { timestamp: new Date(y, m, d, time.h, time.min, time.sec, time.ms || 0).getTime(), hasExplicitTime: true };
    }
    return { timestamp: new Date(y, m, d, 0, 0, 0).getTime(), hasExplicitTime: false };
  }

  // Pattern 4: MM-DD-YYYY or MM_DD_YYYY or MM.DD.YYYY
  const mUsDate = s.match(/(?:^|[^\d])(0[1-9]|1[0-2])[_\-\.](0[1-9]|[12]\d|3[01])[_\-\.](19\d\d|20\d\d)(?:[^\d]|$)/);
  if (mUsDate) {
    const m = parseInt(mUsDate[1], 10) - 1;
    const d = parseInt(mUsDate[2], 10);
    const y = parseInt(mUsDate[3], 10);
    const time = extractTimeFromText(s.replace(mUsDate[0], " "));
    if (time) {
      return { timestamp: new Date(y, m, d, time.h, time.min, time.sec, time.ms || 0).getTime(), hasExplicitTime: true };
    }
    return { timestamp: new Date(y, m, d, 0, 0, 0).getTime(), hasExplicitTime: false };
  }

  // Pattern 5: Month Year (e.g. "April 2010", "Apr 2010")
  const mMonthYear = s.match(new RegExp(`(?:^|[\\s_\\-\\/\\(])(${MONTH_NAMES_REGEX})[\\s_\\-\\.]+(19\\d\\d|20\\d\\d)(?:[\\s_\\-\\/\\)]|$)`, "i"));
  if (mMonthYear) {
    const month = MONTH_MAP[mMonthYear[1].toLowerCase()];
    const year = parseInt(mMonthYear[2], 10);
    return { timestamp: new Date(year, month, 1, 0, 0, 0).getTime(), hasExplicitTime: false };
  }

  // Pattern 6: Year only in folder context (e.g. "2010" or "2024 JANE")
  const mYearOnly = s.match(/(?:^|[^\d])(19\d\d|20\d\d)(?:[^\d]|$)/);
  if (mYearOnly) {
    const year = parseInt(mYearOnly[1], 10);
    return { timestamp: new Date(year, 0, 1, 0, 0, 0).getTime(), hasExplicitTime: false };
  }

  return null;
};

export const parseDateFromString = (str?: string): number | null => {
  const res = parseDateFromStringWithDetail(str);
  return res ? res.timestamp : null;
};

export const extractDateFromFolderWithDetail = (path: string): ParsedDateDetail | null => {
  if (!path) return null;
  const segments = path.replace(/\\/g, '/').split('/').filter(Boolean);
  // Scan from closest parent folder backwards to root
  for (let i = segments.length - 2; i >= 0; i--) {
    const folderDetail = parseDateFromStringWithDetail(segments[i]);
    if (folderDetail) return folderDetail;
  }
  return null;
};

export const extractDateFromFolder = (path: string): number | null => {
  const res = extractDateFromFolderWithDetail(path);
  return res ? res.timestamp : null;
};

export const extractDateFromNameWithDetail = (name: string, path: string = ""): ParsedDateDetail | null => {
  // 1. Try parsing directly from filename first
  const fromName = parseDateFromStringWithDetail(name);
  if (fromName) return fromName;

  // 2. Try parsing from folder path
  if (path) {
    const fromFolder = extractDateFromFolderWithDetail(path);
    if (fromFolder) return fromFolder;
  }

  return null;
};

export const extractDateFromName = (name: string, path: string = ""): number | null => {
  const res = extractDateFromNameWithDetail(name, path);
  return res ? res.timestamp : null;
};

export const scanFiles = async (
  files: FileList | File[],
  onProgress: (progress: ScanProgress) => void,
  includePhotos: boolean = false,
  baseAbsolutePath?: string,
  photoDuration: number = 1,
  includeVideos: boolean = true,
  onCorruptFile?: (fileInfo: {id: string; name: string; directoryPath: string; album: string; fileSize: number; timeThrown: number; error: string; video: VideoFile}) => void,
  fastEstimateMode: boolean = false
): Promise<VideoFile[]> => {
  await loadMetadataCache(); // Wait for cache once

  const minValidYearStr = safeLocalStorage.getItem("stitch_dvr_min_valid_year");
  const allowFutureHoursStr = safeLocalStorage.getItem("stitch_dvr_allow_future_hours");
  const minValidYear = minValidYearStr ? parseInt(minValidYearStr, 10) : 1925;
  const allowFutureHours = allowFutureHoursStr ? parseInt(allowFutureHoursStr, 10) : 14;

  const nowTime = Date.now();
  const maxValidTime = nowTime + (allowFutureHours * 3600 * 1000);
  const minValidTime = new Date(`${minValidYear}-01-01T00:00:00Z`).getTime();

  // Hoist savedRotations read outside the loop (avoids 4,471 localStorage+JSON.parse calls)
  const savedRotations = getMediaRotations();

  // 1. Gather matching files cleanly
  const fileArray: File[] = [];
  let totalSize = 0;
  const initSegments = new Map<string, File>();

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const isSteamDash = Boolean((f as any)?.__isSteamDash);
    if (!isSteamDash && isSteamDashFragmentName(f.name)) {
      continue;
    }
    const isVid = includeVideos && (isSteamDash || f.type.startsWith('video/') || /\.(mp4|webm|mov|avi|mkv|m4s)$/i.test(f.name));
    const isPic = includePhotos && !isSteamDash && isPhoto(f);

    if (isVid || isPic) {
      fileArray.push(f);
      totalSize += f.size;
    }
    if (i > 0 && i % 2000 === 0) await new Promise(r => setTimeout(r, 0));
  }
  void initSegments;

  const total = fileArray.length;
  if (total === 0) return [];

  const results: VideoFile[] = new Array(total);
  let processedCount = 0;
  let processedSize = 0;
  let lastProgressEmit = 0;
  let lastYieldTime = performance.now();

  onProgress({ loaded: 0, total, processedSize: 0, totalSize, currentFile: fileArray[0]?.name || 'Initializing...' });

  const normalizedBase = baseAbsolutePath ? baseAbsolutePath.replace(/\\/g, '/').replace(/\/$/, '') : '';

  const processSingleFile = async (index: number): Promise<void> => {
    const file = fileArray[index];
    const id = `${file.name}-${file.size}-${file.lastModified}`;
    const cachedMeta = getCachedMetadata(id, file);

    const isSteamDash = Boolean((file as any)?.__isSteamDash);
    const isPic = !isSteamDash && isPhoto(file);
    let duration = isSteamDash
      ? Math.max(1, Number((file as any)?.__steamDashDurationSec || 10))
      : photoDuration;
    let fps: number | undefined = cachedMeta?.fps;
    let isRefined = isSteamDash;
    let mediaCreationTime: number | undefined = isSteamDash && file.lastModified > 0 ? file.lastModified : undefined;

    if (isSteamDash) {
      duration = Math.max(1, Number((file as any)?.__steamDashDurationSec || 10));
      isRefined = true;
    } else if (isPic) {
      duration = photoDuration;
      isRefined = true;
      if (cachedMeta?.startTime) {
        mediaCreationTime = cachedMeta.startTime;
      } else if (!fastEstimateMode && /\.(jpe?g|tiff?)$/i.test(file.name)) {
        // Fast concurrent EXIF extraction (reads first ~32KB via native arrayBuffer)
        const photoMeta = await getFastPhotoMetadata(file);
        if (photoMeta.creationTime) {
          mediaCreationTime = photoMeta.creationTime;
        }
      }
    } else if (cachedMeta && cachedMeta.refined && cachedMeta.duration !== undefined && cachedMeta.duration > 0) {
      duration = cachedMeta.duration;
      isRefined = true;
      if (cachedMeta.fps) fps = cachedMeta.fps;
      if (cachedMeta.startTime) mediaCreationTime = cachedMeta.startTime;
    } else if (fastEstimateMode) {
      duration = Math.max(1, Math.round((file.size / 3000000) * 100) / 100);
      isRefined = false;
    } else {
      const fastMeta = await getFastVideoMetadata(file);
      if (fastMeta.duration > 0) {
        duration = fastMeta.duration;
        if (fastMeta.fps) fps = fastMeta.fps;
        if (fastMeta.creationTime) mediaCreationTime = fastMeta.creationTime;
        isRefined = true;
        updateCachedMetadata(id, {
          id,
          name: file.name,
          size: file.size,
          lastModified: file.lastModified,
          duration: fastMeta.duration,
          fps: fastMeta.fps,
          startTime: fastMeta.creationTime,
          refined: true
        }, true);
      } else {
        if (fastMeta.creationTime) mediaCreationTime = fastMeta.creationTime;
        duration = (cachedMeta?.duration !== undefined && cachedMeta.duration > 0)
          ? cachedMeta.duration
          : Math.max(1, file.size / 3000000);
        isRefined = false;
      }
    }

    const path = (file as any).relativePath || file.webkitRelativePath || '';
    let startTime: number = 0;
    let needsTimeCalibration = false;

    const nameOrFolderDetail = extractDateFromNameWithDetail(file.name, path);
    const durationMs = Math.max(0, (duration || 0) * 1000);
    const hasValidLastModified = typeof file.lastModified === 'number' && !isNaN(file.lastModified) && file.lastModified > 0 && file.lastModified >= minValidTime && file.lastModified <= maxValidTime;

    if (cachedMeta?.userCalibrated && cachedMeta.startTime !== undefined && cachedMeta.startTime > 0) {
      startTime = cachedMeta.startTime;
    } else if (mediaCreationTime && mediaCreationTime >= minValidTime && mediaCreationTime <= maxValidTime) {
      startTime = mediaCreationTime;
    } else if (hasValidLastModified) {
      startTime = file.lastModified - durationMs;
    } else if (nameOrFolderDetail?.hasExplicitTime && nameOrFolderDetail.timestamp >= minValidTime && nameOrFolderDetail.timestamp <= maxValidTime) {
      startTime = nameOrFolderDetail.timestamp;
    } else {
      needsTimeCalibration = true;
      startTime = 0;
    }

    // Persist resolved photo timestamp into metadata cache so subsequent reloads hit 0 disk I/O
    if (isPic && !needsTimeCalibration && startTime > 0 && !cachedMeta?.startTime) {
      updateCachedMetadata(id, {
        id,
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
        duration: photoDuration,
        startTime,
        refined: true
      }, true);
    }

    let absolutePath = (file as any).absolutePath;
    if (!absolutePath && normalizedBase && path) {
      const pathParts = path.split('/');
      if (normalizedBase.endsWith(pathParts[0])) {
        const remainder = pathParts.slice(1).join('/');
        absolutePath = `${normalizedBase}/${remainder}`.replace(/\//g, '\\');
      } else {
        absolutePath = `${normalizedBase}/${path}`.replace(/\//g, '\\');
      }
    }

    let isCorrupt = false;
    let errorMsg = "";

    if (isNaN(duration) || duration <= 0 || duration === Infinity) {
      isCorrupt = true;
      errorMsg = "Duration is invalid (NaN/0/Infinity)";
      duration = isPic ? photoDuration : 1;
    }

    if (needsTimeCalibration || isNaN(startTime) || startTime <= 0 || startTime === Infinity) {
      isCorrupt = true;
      needsTimeCalibration = true;
      errorMsg = "Missing creation date & last-modified timestamp (Time calibration required)";
      startTime = hasValidLastModified ? file.lastModified - durationMs : Date.now();
    } else if (startTime < minValidTime) {
      isCorrupt = true;
      needsTimeCalibration = true;
      errorMsg = `Creation date is earlier than ${minValidYear} (Time calibration required)`;
      if (hasValidLastModified) startTime = file.lastModified - durationMs;
    } else if (startTime > maxValidTime) {
      isCorrupt = true;
      needsTimeCalibration = true;
      errorMsg = `Creation date is in the future (Time calibration required)`;
      if (hasValidLastModified) startTime = file.lastModified - durationMs;
    }

    const itemRotation = cachedMeta?.rotation !== undefined
      ? cachedMeta.rotation
      : (savedRotations[file.name] !== undefined
          ? savedRotations[file.name]
          : (path && savedRotations[path] !== undefined ? savedRotations[path] : 0));

    const videoFile: VideoFile = {
      id,
      file,
      name: sanitizeFileName(cachedMeta?.name || file.name),
      originalName: file.name,
      size: cachedMeta?.size !== undefined ? cachedMeta.size : file.size,
      lastModified: file.lastModified,
      startTime,
      duration,
      fps: cachedMeta?.fps !== undefined ? cachedMeta.fps : fps,
      refined: cachedMeta?.refined !== undefined ? cachedMeta.refined : (isRefined || !!isPic),
      gpsRefined: cachedMeta?.gpsExtractionVersion === 2 ? Boolean(cachedMeta?.gpsRefined) : false,
      gps: cachedMeta?.gpsExtractionVersion === 2 ? cachedMeta?.gps : undefined,
      locationName: cachedMeta?.gpsExtractionVersion === 2 ? cachedMeta?.locationName : undefined,
      gpsExtractionVersion: cachedMeta?.gpsExtractionVersion === 2 ? 2 : undefined,
      cameraModel: cachedMeta?.cameraModel,
      exposureTime: cachedMeta?.exposureTime,
      rotation: itemRotation,
      absolutePath,
      relativePath: path,
      needsTimeCalibration: needsTimeCalibration || undefined,
      timeOffsetHours: cachedMeta?.timeOffsetHours,
      excluded: cachedMeta?.excluded || false,
      ...(isSteamDash
        ? {
            type: 'steam_dash' as const,
            steamDashFolderPath: (file as any).__steamDashFolderPath,
            steamDashDurationSec: Number((file as any).__steamDashDurationSec || duration),
            steamDashMinChunk: Number((file as any).__steamDashMinChunk ?? 0),
            steamDashMaxChunk: Number((file as any).__steamDashMaxChunk ?? 0),
            steamDashChunkCount: Number((file as any).__steamDashChunkCount ?? 0),
            steamDashHasAudio: Boolean((file as any).__steamDashHasAudio),
            steamDashAppId: (file as any).__steamDashAppId,
            steamDashKind: (file as any).__steamDashKind,
            steamDashNominalSegSec: Number((file as any).__steamDashNominalSegSec || 2),
          }
        : {}),
    };

    if (isCorrupt && onCorruptFile) {
      onCorruptFile({
        id,
        name: file.name,
        directoryPath: absolutePath || path,
        album: baseAbsolutePath || "Unknown",
        fileSize: file.size,
        timeThrown: Date.now(),
        error: errorMsg,
        video: videoFile
      });
    }

    results[index] = videoFile;
    processedCount++;
    processedSize += file.size;

    const now = performance.now();
    if (processedCount === total || now - lastProgressEmit >= 90) {
      lastProgressEmit = now;
      onProgress({
        loaded: processedCount,
        total,
        processedSize,
        totalSize,
        currentFile: file.name
      });
    }
  };

  // Bounded concurrent worker pool (yields frequently to keep UI and playback smooth)
  const WORKER_CONCURRENCY = Math.min(total, 6);
  let nextIdx = 0;

  const runWorker = async () => {
    while (nextIdx < total) {
      const idx = nextIdx++;
      await processSingleFile(idx);
      if (isUiBusy() || performance.now() - lastYieldTime > 12) {
        lastYieldTime = performance.now();
        await new Promise((r) => setTimeout(r, ThumbnailPrioritization.isScrubbing ? 24 : 0));
      }
    }
  };

  await Promise.all(Array.from({ length: WORKER_CONCURRENCY }, () => runWorker()));

  saveMetadataCache(false);

  return results.sort((a, b) => a.startTime - b.startTime);
};

export const isPhoto = (file?: File | { name?: string; type?: string } | string | null): boolean => {
  if (!file) return false;
  if (typeof file === 'string') {
    return /\.(jpe?g|png|heic|gif|webp|bmp|tiff|avif|svg)$/i.test(file);
  }
  if (file.type && file.type.startsWith('image/')) return true;
  const fileName = file.name || (file as any)?.file?.name || '';
  return /\.(jpe?g|png|heic|gif|webp|bmp|tiff|avif|svg)$/i.test(fileName);
};

export const isSteamDashFragmentName = (name?: string | null): boolean => {
  if (!name) return false;
  const base = name.split(/[/\\]/).pop() || name;
  return /^(chunk|init)-stream.*\.m4s$/i.test(base);
};

export const isVideo = (file?: File | { name?: string; type?: string } | string | null): boolean => {
  if (!file) return false;
  if (typeof file === 'string') {
    if (isSteamDashFragmentName(file)) return false;
    return /\.(mp4|webm|mov|avi|mkv|m4s|m4v|3gp|mts|m2ts)$/i.test(file);
  }
  if ((file as any)?.__isSteamDash || (file as any)?.type === 'steam_dash') return true;
  const fileName = file.name || (file as any)?.file?.name || '';
  if (isSteamDashFragmentName(fileName)) return false;
  if (file.type && file.type.startsWith('video/')) return true;
  return /\.(mp4|webm|mov|avi|mkv|m4s|m4v|3gp|mts|m2ts)$/i.test(fileName);
};

export const isMedia = (file?: File | { name?: string; type?: string } | string | null): boolean => {
  return isPhoto(file) || isVideo(file);
};

const readSliceWithTimeout = async (file: File, start: number, end: number, timeoutMs = 1500): Promise<ArrayBuffer> => {
  const safeStart = Math.max(0, start);
  const safeEnd = Math.min(file.size, Math.max(safeStart, end));
  if (safeEnd <= safeStart) return new ArrayBuffer(0);
  const tauriPath = (file as any)?.__tauriPath || (file as any)?.absolutePath;
  const readPromise = tauriPath
    ? readNativeFileSlice(tauriPath, safeStart, safeEnd)
    : file.slice(safeStart, safeEnd).arrayBuffer();
  return await Promise.race([
    readPromise,
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error("readSlice timeout")), timeoutMs))
  ]);
};

export const getFastPhotoMetadata = async (file: File): Promise<{ creationTime?: number }> => {
  if (!file || !isPhoto(file)) return {};
  try {
    const parseExifFromBuffer = (buffer: ArrayBuffer): { creationTime?: number; needLarger?: number } => {
      const view = new DataView(buffer);
      if (view.byteLength < 32) return {};
      if (view.getUint16(0) !== 0xFFD8) return {};

      let offset = 2;
      while (offset < view.byteLength - 4) {
        const marker = view.getUint16(offset);
        offset += 2;
        if (marker === 0xFFDA || marker === 0xFFD9) break; // SOS or EOI
        if (offset + 2 > view.byteLength) break;
        const segmentLen = view.getUint16(offset);
        if (segmentLen < 2) break;

        if (marker === 0xFFE1) { // APP1 Exif
          if (offset + segmentLen > view.byteLength) {
            return { needLarger: offset + segmentLen };
          }
          const headerPos = offset + 2;
          if (headerPos + 6 <= view.byteLength) {
            const exifHeader = String.fromCharCode(
              view.getUint8(headerPos), view.getUint8(headerPos + 1),
              view.getUint8(headerPos + 2), view.getUint8(headerPos + 3)
            );
            if (exifHeader === "Exif") {
              const tiffOffset = headerPos + 6;
              if (tiffOffset + 8 > view.byteLength) return {};
              const byteOrder = view.getUint16(tiffOffset);
              if (byteOrder !== 0x4949 && byteOrder !== 0x4D4D) return {};
              const littleEndian = byteOrder === 0x4949;
              const ifd0Offset = view.getUint32(tiffOffset + 4, littleEndian);
              const ifdOffset = tiffOffset + ifd0Offset;

              if (ifdOffset + 2 <= view.byteLength) {
                const numEntries = view.getUint16(ifdOffset, littleEndian);
                let entryOffset = ifdOffset + 2;
                let exifIfdOffset: number | null = null;
                let dateTimeStr: string | null = null;

                for (let i = 0; i < numEntries && entryOffset + 12 <= view.byteLength; i++, entryOffset += 12) {
                  const tag = view.getUint16(entryOffset, littleEndian);
                  if (tag === 0x0132) { // DateTime
                    const valOffset = tiffOffset + view.getUint32(entryOffset + 8, littleEndian);
                    if (valOffset + 19 <= view.byteLength) {
                      let str = "";
                      for (let j = 0; j < 19; j++) str += String.fromCharCode(view.getUint8(valOffset + j));
                      dateTimeStr = str;
                    }
                  } else if (tag === 0x8769) { // ExifIFDPointer
                    exifIfdOffset = tiffOffset + view.getUint32(entryOffset + 8, littleEndian);
                  }
                }

                if (exifIfdOffset && exifIfdOffset + 2 <= view.byteLength) {
                  const subEntries = view.getUint16(exifIfdOffset, littleEndian);
                  let subOffset = exifIfdOffset + 2;
                  for (let j = 0; j < subEntries && subOffset + 12 <= view.byteLength; j++, subOffset += 12) {
                    const subTag = view.getUint16(subOffset, littleEndian);
                    if (subTag === 0x9003 || subTag === 0x9004) { // DateTimeOriginal / CreateDate
                      const subValOffset = tiffOffset + view.getUint32(subOffset + 8, littleEndian);
                      if (subValOffset + 19 <= view.byteLength) {
                        let str = "";
                        for (let k = 0; k < 19; k++) str += String.fromCharCode(view.getUint8(subValOffset + k));
                        dateTimeStr = str;
                        break;
                      }
                    }
                  }
                }

                if (dateTimeStr) {
                  const m = dateTimeStr.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
                  if (m) {
                    const ts = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), parseInt(m[4], 10), parseInt(m[5], 10), parseInt(m[6], 10)).getTime();
                    if (ts > 0 && ts <= Date.now() + 86400000 * 365) {
                      return { creationTime: ts };
                    }
                  }
                }
              }
              return {};
            }
          }
          offset += segmentLen;
        } else if ((marker & 0xFF00) === 0xFF00 && marker !== 0xFFD8) {
          offset += segmentLen;
        } else {
          break;
        }
      }
      if (offset >= view.byteLength - 4 && view.byteLength < Math.min(file.size, 128 * 1024)) {
        return { needLarger: 128 * 1024 };
      }
      return {};
    };

    const initialBuf = await readSliceWithTimeout(file, 0, Math.min(32 * 1024, file.size), 600);
    const firstPass = parseExifFromBuffer(initialBuf);
    if (firstPass.creationTime) return { creationTime: firstPass.creationTime };
    if (firstPass.needLarger && file.size > 32 * 1024) {
      const largerSize = Math.min(file.size, Math.max(64 * 1024, Math.min(256 * 1024, firstPass.needLarger + 1024)));
      const biggerBuf = await readSliceWithTimeout(file, 0, largerSize, 800);
      const secondPass = parseExifFromBuffer(biggerBuf);
      if (secondPass.creationTime) return { creationTime: secondPass.creationTime };
    }
  } catch {}
  return {};
};

export const getPlayableFile = (file?: File | null): File | null => {
  if (!file) return null;
  if (isPhoto(file)) return file;
  
  const initSeg = (file as any).initSegment;
  if (initSeg) {
    return new File([initSeg, file], file.name.replace(/\.m4s$/i, '.mp4'), { type: 'video/mp4' });
  }

  // Native Tauri desktop files stream directly from disk via asset protocol without cloning into RAM
  if ((file as any).__tauriPath || (file as any).absolutePath) {
    return file;
  }

  if (!file.type || /\.(mov|mkv|avi|webm|m4s)$/i.test(file.name)) {
    return new File([file], file.name, { type: 'video/mp4' });
  }
  return file;
};

export const createPlayableMediaUrl = (file?: File | null): string | null => {
  if (!file) return null;
  const initSeg = (file as any).initSegment;
  if (initSeg) {
    const merged = getPlayableFile(file);
    return merged ? URL.createObjectURL(merged) : null;
  }
  const steamCachedPath = (file as any)?.__steamDashCachedPath;
  if (typeof steamCachedPath === 'string' && steamCachedPath.length > 0) {
    return convertNativeFileSrc(steamCachedPath);
  }
  if ((file as any)?.__isSteamDash) {
    // Lazy materialization: must be remuxed on demand via Tauri FFmpeg sidecar before playback
    return null;
  }
  const tauriPath = (file as any)?.__tauriPath || (file as any)?.absolutePath;
  if (typeof tauriPath === 'string' && tauriPath.length > 0) {
    // A damaged video plays from its repaired copy
    const repairedUrl = getRepairedUrl(tauriPath);
    if (repairedUrl) return repairedUrl;
    return convertNativeFileSrc(tauriPath);
  }
  const ytProxyUrl = (file as any)?.__youtubeProxyUrl;
  if (typeof ytProxyUrl === 'string' && ytProxyUrl.length > 0) {
    return ytProxyUrl;
  }
  if ((file as any)?.__isYouTube) {
    return null;
  }
  const playable = getPlayableFile(file);
  if (!playable) return null;
  return URL.createObjectURL(playable);
};

export const revokePlayableMediaUrl = (url?: string | null): void => {
  if (url && typeof url === 'string' && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
};

export const getFastVideoMetadata = async (file: File): Promise<{ duration: number; fps?: number; creationTime?: number }> => {
  if (!file) return { duration: 0 };
  if (isPhoto(file)) {
    const photoMeta = await getFastPhotoMetadata(file);
    return { duration: 5000, creationTime: photoMeta.creationTime };
  }
  if (!/\.(mp4|mov|m4v|3gp|3g2|m4a|m4b)$/i.test(file.name)) return { duration: 0 };

  const fileSize = file.size;
  if (fileSize < 16) return { duration: 0 };

  const parseBoxSize = (view: DataView, pos: number, endLimit: number, fileEndLimit: number): { boxSize: number; headerSize: number; type: string } | null => {
    if (pos + 8 > endLimit) return null;
    const size32 = view.getUint32(pos);
    const type = String.fromCharCode(
      view.getUint8(pos + 4), view.getUint8(pos + 5),
      view.getUint8(pos + 6), view.getUint8(pos + 7)
    );
    let headerSize = 8;
    let boxSize = size32;
    if (size32 === 1) {
      if (pos + 16 > endLimit) return null;
      if (typeof view.getBigUint64 === 'function') {
        boxSize = Number(view.getBigUint64(pos + 8));
      } else {
        boxSize = (view.getUint32(pos + 8) * 4294967296) + view.getUint32(pos + 12);
      }
      headerSize = 16;
    } else if (size32 === 0) {
      boxSize = fileEndLimit - pos;
    }
    if (boxSize < headerSize) return null;
    return { boxSize, headerSize, type };
  };

  const parseMvhdFromView = (view: DataView, offset: number): { duration: number; creationTime?: number } | null => {
    try {
      if (offset + 28 > view.byteLength) return null;
      const version = view.getUint8(offset);
      let timescale = 0;
      let duration = 0;
      let creationTimeRaw = 0;

      if (version === 0) {
        if (offset + 20 > view.byteLength) return null;
        creationTimeRaw = view.getUint32(offset + 4);
        timescale = view.getUint32(offset + 12);
        duration = view.getUint32(offset + 16);
      } else if (version === 1) {
        if (offset + 32 > view.byteLength) return null;
        if (typeof view.getBigUint64 === 'function') {
          creationTimeRaw = Number(view.getBigUint64(offset + 4));
          duration = Number(view.getBigUint64(offset + 24));
        } else {
          creationTimeRaw = (view.getUint32(offset + 4) * 4294967296) + view.getUint32(offset + 8);
          duration = (view.getUint32(offset + 24) * 4294967296) + view.getUint32(offset + 28);
        }
        timescale = view.getUint32(offset + 20);
      } else {
        return null;
      }

      let parsedCreationTime: number | undefined = undefined;
      const MP4_EPOCH_DIFF_SEC = 2082844800;
      if (creationTimeRaw > MP4_EPOCH_DIFF_SEC) {
        const unixMs = (creationTimeRaw - MP4_EPOCH_DIFF_SEC) * 1000;
        if (unixMs > 157766400000 && unixMs <= Date.now() + 86400000 * 365 * 10) {
          parsedCreationTime = unixMs;
        }
      }

      if (timescale > 0 && duration > 0) {
        const result = duration / timescale;
        if (isFinite(result) && result > 0) {
          return { duration: result, creationTime: parsedCreationTime };
        }
      } else if (parsedCreationTime) {
        return { duration: 0, creationTime: parsedCreationTime };
      }
    } catch {}
    return null;
  };

  const findVideoMetaInPayload = (buffer: ArrayBuffer): { duration: number | null; fps: number | null; creationTime: number | null } => {
    const view = new DataView(buffer);
    let duration: number | null = null;
    let fps: number | null = null;
    let creationTime: number | null = null;

    function getSubBoxes(start: number, end: number) {
      const boxes: { type: string; payloadStart: number; payloadEnd: number; size: number }[] = [];
      let pos = start;
      while (pos <= end - 8) {
        const subSize32 = view.getUint32(pos);
        const type = String.fromCharCode(
          view.getUint8(pos + 4), view.getUint8(pos + 5),
          view.getUint8(pos + 6), view.getUint8(pos + 7)
        );
        let headerSize = 8;
        let subSize = subSize32;
        if (subSize32 === 1) {
          if (pos + 16 > end) break;
          if (typeof view.getBigUint64 === 'function') {
            subSize = Number(view.getBigUint64(pos + 8));
          } else {
            subSize = (view.getUint32(pos + 8) * 4294967296) + view.getUint32(pos + 12);
          }
          headerSize = 16;
        } else if (subSize32 === 0) {
          subSize = end - pos;
        }
        if (subSize < headerSize) break;
        const boxEnd = Math.min(pos + subSize, end);
        boxes.push({ type, payloadStart: pos + headerSize, payloadEnd: boxEnd, size: subSize });
        pos += subSize;
      }
      return boxes;
    }

    const topBoxes = getSubBoxes(0, buffer.byteLength);
    for (const box of topBoxes) {
      if (box.type === 'mvhd' && duration === null) {
        const parsed = parseMvhdFromView(view, box.payloadStart);
        if (parsed !== null) {
          if (parsed.duration > 0) duration = parsed.duration;
          if (parsed.creationTime) creationTime = parsed.creationTime;
        }
      }

      if (box.type === 'trak' && fps === null) {
        const trakBoxes = getSubBoxes(box.payloadStart, box.payloadEnd);
        const mdia = trakBoxes.find(b => b.type === 'mdia');
        if (mdia) {
          const mdiaBoxes = getSubBoxes(mdia.payloadStart, mdia.payloadEnd);
          const hdlr = mdiaBoxes.find(b => b.type === 'hdlr');
          let isVideo = true;
          if (hdlr && hdlr.payloadStart + 12 <= hdlr.payloadEnd) {
            const handler = String.fromCharCode(
              view.getUint8(hdlr.payloadStart + 8),
              view.getUint8(hdlr.payloadStart + 9),
              view.getUint8(hdlr.payloadStart + 10),
              view.getUint8(hdlr.payloadStart + 11)
            );
            if (handler !== 'vide') isVideo = false;
          }

          if (isVideo) {
            const mdhd = mdiaBoxes.find(b => b.type === 'mdhd');
            let timescale = 0;
            if (mdhd && mdhd.payloadStart + 16 <= mdhd.payloadEnd) {
              const ver = view.getUint8(mdhd.payloadStart);
              if (ver === 0) {
                const mdhdCreationRaw = view.getUint32(mdhd.payloadStart + 4);
                if (!creationTime && mdhdCreationRaw > 2082844800) {
                  const unixMs = (mdhdCreationRaw - 2082844800) * 1000;
                  if (unixMs > 157766400000 && unixMs <= Date.now() + 86400000 * 365 * 10) creationTime = unixMs;
                }
                timescale = view.getUint32(mdhd.payloadStart + 12);
              } else if (ver === 1 && mdhd.payloadStart + 24 <= mdhd.payloadEnd) {
                if (!creationTime) {
                  const cRaw = typeof view.getBigUint64 === 'function'
                    ? Number(view.getBigUint64(mdhd.payloadStart + 4))
                    : (view.getUint32(mdhd.payloadStart + 4) * 4294967296) + view.getUint32(mdhd.payloadStart + 8);
                  if (cRaw > 2082844800) {
                    const unixMs = (cRaw - 2082844800) * 1000;
                    if (unixMs > 157766400000 && unixMs <= Date.now() + 86400000 * 365 * 10) creationTime = unixMs;
                  }
                }
                timescale = view.getUint32(mdhd.payloadStart + 20);
              }
            }

            const minf = mdiaBoxes.find(b => b.type === 'minf');
            if (minf) {
              const minfBoxes = getSubBoxes(minf.payloadStart, minf.payloadEnd);
              const stbl = minfBoxes.find(b => b.type === 'stbl');
              if (stbl) {
                const stblBoxes = getSubBoxes(stbl.payloadStart, stbl.payloadEnd);
                const stts = stblBoxes.find(b => b.type === 'stts');
                if (stts && stts.payloadStart + 16 <= stts.payloadEnd) {
                  const entryCount = view.getUint32(stts.payloadStart + 4);
                  if (entryCount > 0 && timescale > 0) {
                    const sampleDelta = view.getUint32(stts.payloadStart + 12);
                    if (sampleDelta > 0) {
                      const rawFps = timescale / sampleDelta;
                      if (isFinite(rawFps) && rawFps >= 1 && rawFps <= 1000) {
                        if (Math.abs(rawFps - 23.976) < 0.05) fps = 23.976;
                        else if (Math.abs(rawFps - 24) < 0.05) fps = 24;
                        else if (Math.abs(rawFps - 25) < 0.05) fps = 25;
                        else if (Math.abs(rawFps - 29.97) < 0.05) fps = 29.97;
                        else if (Math.abs(rawFps - 30) < 0.05) fps = 30;
                        else if (Math.abs(rawFps - 50) < 0.05) fps = 50;
                        else if (Math.abs(rawFps - 59.94) < 0.05) fps = 59.94;
                        else if (Math.abs(rawFps - 60) < 0.05) fps = 60;
                        else if (Math.abs(rawFps - 120) < 0.05) fps = 120;
                        else if (Math.abs(rawFps - 240) < 0.05) fps = 240;
                        else fps = Math.round(rawFps * 1000) / 1000;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      if (duration !== null && fps !== null) break;
    }

    return { duration, fps, creationTime };
  };

  const VALID_MOOV_CHILD = new Set(['mvhd', 'trak', 'iods', 'udta', 'meta', 'mvex', 'pssh', 'cmov', 'rmra']);

  const walkTopLevelFromOffset = async (startOffset: number, initialBufLen: number): Promise<{ duration: number; fps?: number; creationTime?: number } | null> => {
    let cursor = startOffset;
    let steps = 0;
    while (cursor < fileSize - 8 && steps < 12) {
      steps++;
      const readLen = Math.min(initialBufLen, fileSize - cursor);
      const buf = await readSliceWithTimeout(file, cursor, cursor + readLen, 1500);
      if (buf.byteLength < 8) break;
      const view = new DataView(buf);
      let rel = 0;
      let jumped = false;

      while (rel <= buf.byteLength - 8) {
        const box = parseBoxSize(view, rel, buf.byteLength, fileSize - cursor + rel);
        if (!box) break;

        if (box.type === 'moov') {
          const payloadSize = Math.min(box.boxSize - box.headerSize, 4 * 1024 * 1024);
          let moovBuffer: ArrayBuffer;
          if (rel + box.headerSize + payloadSize <= buf.byteLength) {
            moovBuffer = buf.slice(rel + box.headerSize, rel + box.headerSize + payloadSize);
          } else {
            const absPayload = cursor + rel + box.headerSize;
            moovBuffer = await readSliceWithTimeout(file, absPayload, absPayload + payloadSize, 2000);
          }
          const meta = findVideoMetaInPayload(moovBuffer);
          if (meta.duration !== null && meta.duration > 0) {
            return { duration: meta.duration, fps: meta.fps || undefined, creationTime: meta.creationTime || undefined };
          }
          return null;
        }

        if (rel + box.boxSize <= buf.byteLength) {
          rel += box.boxSize;
        } else {
          // Box extends beyond current buffer (e.g. 'mdat' or 'free'): jump straight past it!
          const nextAbs = cursor + rel + box.boxSize;
          if (nextAbs > cursor + rel && nextAbs < fileSize) {
            cursor = nextAbs;
            jumped = true;
          }
          break;
        }
      }
      if (!jumped) break;
    }
    return null;
  };

  try {
    // Pass 1 & 1.5: Read first 64KB in ONE native slice; walks front boxes OR jumps straight past 'mdat' directly to 'moov'!
    // Replaces N 16-byte FileReader roundtrips + 24MB blind tail reads with ~100KB total I/O!
    const directHit = await walkTopLevelFromOffset(0, 64 * 1024);
    if (directHit) return directHit;

    // Pass 2: Tiered Progressive Tail Fallback (256KB -> 2MB -> 12MB) only if box-walking failed
    const tailTiers = [256 * 1024, 2 * 1024 * 1024, 12 * 1024 * 1024];
    let prevCheckedStart = fileSize;

    for (const tierSize of tailTiers) {
      const tailStart = Math.max(0, fileSize - tierSize);
      if (tailStart >= prevCheckedStart) continue;

      const sliceEnd = Math.min(fileSize, prevCheckedStart + 32);
      const tailBuffer = await readSliceWithTimeout(file, tailStart, sliceEnd, 2000);
      prevCheckedStart = tailStart;
      if (tailBuffer.byteLength < 16) continue;

      const tailBytes = new Uint8Array(tailBuffer);
      const view = new DataView(tailBuffer);

      for (let i = tailBytes.length - 8; i >= 4; i--) {
        if (
          tailBytes[i] === 0x6D &&
          tailBytes[i + 1] === 0x6F &&
          tailBytes[i + 2] === 0x6F &&
          tailBytes[i + 3] === 0x76
        ) {
          const boxStartInTail = i - 4;
          const moovAbsoluteOffset = tailStart + boxStartInTail;
          const size32 = view.getUint32(boxStartInTail);

          let headerSize = 8;
          let boxSize = size32;
          if (size32 === 1) {
            if (boxStartInTail + 16 > tailBuffer.byteLength) continue;
            boxSize = typeof view.getBigUint64 === 'function'
              ? Number(view.getBigUint64(boxStartInTail + 8))
              : (view.getUint32(boxStartInTail + 8) * 4294967296) + view.getUint32(boxStartInTail + 12);
            headerSize = 16;
          } else if (size32 === 0) {
            boxSize = fileSize - moovAbsoluteOffset;
          }

          if (boxSize < 16 || boxSize > fileSize - moovAbsoluteOffset + 16) continue;

          // Verify first child atom inside 'moov' is a legitimate MP4 container atom (prevents false matches in video frames)
          const childPos = boxStartInTail + headerSize;
          if (childPos + 8 <= tailBuffer.byteLength) {
            const childType = String.fromCharCode(
              tailBytes[childPos + 4], tailBytes[childPos + 5],
              tailBytes[childPos + 6], tailBytes[childPos + 7]
            );
            if (!VALID_MOOV_CHILD.has(childType)) continue;
          }

          const payloadReadSize = Math.min(boxSize - headerSize, 4 * 1024 * 1024);
          const payloadStartInTail = boxStartInTail + headerSize;
          let moovBuffer: ArrayBuffer;
          if (payloadStartInTail + payloadReadSize <= tailBuffer.byteLength) {
            moovBuffer = tailBuffer.slice(payloadStartInTail, payloadStartInTail + payloadReadSize);
          } else {
            const moovPayloadOffset = moovAbsoluteOffset + headerSize;
            moovBuffer = await readSliceWithTimeout(file, moovPayloadOffset, moovPayloadOffset + payloadReadSize, 2000);
          }

          const meta = findVideoMetaInPayload(moovBuffer);
          if (meta.duration !== null && meta.duration > 0) {
            return { duration: meta.duration, fps: meta.fps || undefined, creationTime: meta.creationTime || undefined };
          }
        }
      }

      if (tailStart === 0) break;
    }
  } catch {}

  return { duration: 0 };
};

export const getFastVideoDuration = async (file: File): Promise<number> => {
  const meta = await getFastVideoMetadata(file);
  return meta.duration;
};

export const detectFpsFromVideoElement = (videoEl: HTMLVideoElement): number | null => {
  if (!videoEl) return null;
  try {
    const stream = (videoEl as any).captureStream?.() || (videoEl as any).mozCaptureStream?.();
    const track = stream?.getVideoTracks?.()?.[0];
    const settings = track?.getSettings?.();
    if (settings?.frameRate && settings.frameRate > 0 && settings.frameRate <= 240) {
      return settings.frameRate;
    }
  } catch {}
  return null;
};

export const getVideoDuration = async (file?: File | null): Promise<number> => {
  if (!file) return Promise.resolve(0);
  if (isPhoto(file)) return Promise.resolve(5000);
  
  const id = `${file.name}-${file.size}-${file.lastModified}`;
  
  // Tier 1 (Instant): Check database/cache for a saved duration IF REFINED
  const cachedMeta = getCachedMetadata(id);
  if (cachedMeta && cachedMeta.refined && cachedMeta.duration !== undefined && cachedMeta.duration > 0) {
    return cachedMeta.duration;
  }
  
  const playableFile = getPlayableFile(file) || file;

  // Tier 2 (Fast): Try fast MP4 parser without opening full stream
  const fastMeta = await getFastVideoMetadata(playableFile);
  if (fastMeta.duration > 0) {
    updateCachedMetadata(id, {
      duration: fastMeta.duration,
      fps: fastMeta.fps,
      startTime: fastMeta.creationTime || undefined,
      refined: true
    });
    return fastMeta.duration;
  }

  // Tier 3 (Legacy/Safe): Fallback to HTML5 video element
  return new Promise((resolve) => {
    let url = '';
    try {
      url = createPlayableMediaUrl(playableFile) || '';
    } catch (e) {
      resolve(0);
      return;
    }
    if (!url) {
      resolve(0);
      return;
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    
    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      revokePlayableMediaUrl(url);
    };

    const timeout = setTimeout(() => {
      cleanup();
      resolve(0);
    }, 8000);
    
    video.onloadedmetadata = () => {
      clearTimeout(timeout);
      const dur = video.duration;
      const detectedFps = detectFpsFromVideoElement(video);
      cleanup();
      if (dur > 0 && isFinite(dur)) {
        updateCachedMetadata(id, { duration: dur, fps: detectedFps || undefined, refined: true });
      }
      resolve(dur || 0);
    };
    
    video.onerror = () => {
      clearTimeout(timeout);
      cleanup();
      resolve(0);
    };
    
    video.src = url;
  });
};

export const formatBytes = (bytes: number, decimals = 2) => {
  if (!+bytes) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
};

export const formatSize = formatBytes;

export const formatInfoSize = (bytes?: number): string => {
  if (bytes === undefined || isNaN(bytes) || bytes === Infinity || bytes === -Infinity || bytes <= 0) {
    return '0 MB';
  }
  const ONE_GB = 1024 * 1024 * 1024;
  const ONE_MB = 1024 * 1024;

  if (bytes >= ONE_GB) {
    const gbVal = bytes / ONE_GB;
    const formatted = gbVal.toFixed(1);
    const cleanGB = formatted.endsWith('.0') ? Math.round(gbVal).toString() : formatted;
    return `${cleanGB} GB`;
  } else {
    const mbVal = Math.round(bytes / ONE_MB);
    return `${mbVal > 0 ? mbVal : '< 1'} MB`;
  }
};

export const formatDuration = (seconds?: number): string => {
  if (seconds === undefined || isNaN(seconds) || seconds === Infinity || seconds === -Infinity || seconds < 0) {
     return 'Unknown Duration';
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m ${Math.floor(s)}s`;
  if (m > 0) return `${m}m ${Math.floor(s)}s`;
  if (s < 1) return `${Math.round(s * 1000)}ms`;
  return Number.isInteger(s) ? `${s}s` : `${parseFloat(s.toFixed(2))}s`;
};

export const formatInfoDuration = (seconds?: number): string => {
  if (seconds === undefined || isNaN(seconds) || seconds === Infinity || seconds === -Infinity || seconds <= 0) {
    return '0m';
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  if (h >= 1) {
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  if (m >= 1) {
    return s > 0 ? `${m}m ${s}s` : `${m}m`;
  }
  return `${s}s`;
};

// Start of Day from a timestamp
export const getStartOfDay = (timestamp: number) => {
  const d = new Date(timestamp);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

// End of Day from a timestamp
export const getEndOfDay = (timestamp: number) => {
  const d = new Date(timestamp);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
};

export const getStartOfWeek = (timestamp: number) => {
  const d = new Date(timestamp);
  d.setDate(d.getDate() - d.getDay());
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export const getEndOfWeek = (timestamp: number) => {
  const start = new Date(getStartOfWeek(timestamp));
  start.setDate(start.getDate() + 6);
  start.setHours(23, 59, 59, 999);
  return start.getTime();
};

export const getStartOfMonth = (timestamp: number) => {
  const d = new Date(timestamp);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export const getEndOfMonth = (timestamp: number) => {
  const d = new Date(timestamp);
  d.setMonth(d.getMonth() + 1);
  d.setDate(0);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
};

export const getStartOfYear = (timestamp: number) => {
  const d = new Date(timestamp);
  d.setMonth(0, 1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export const getEndOfYear = (timestamp: number) => {
  const d = new Date(timestamp);
  d.setMonth(11, 31);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
};

export async function getMobileFiles(albumId: string): Promise<File[]> {
  return (await idbGet(`mobile_album_${albumId}`)) || [];
}

export async function saveMobileFiles(albumId: string, files: File[]) {
  await idbSet(`mobile_album_${albumId}`, files);
}

export type TimeFormatPreference = '12h' | '24h';

export const getGlobalTimeFormat = (): TimeFormatPreference => {
  return (safeLocalStorage.getItem('stitch_dvr_time_format') as TimeFormatPreference) || '12h';
};

export const setGlobalTimeFormat = (fmt: TimeFormatPreference) => {
  safeLocalStorage.setItem('stitch_dvr_time_format', fmt);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('stitch-time-format-changed', { detail: fmt }));
  }
};

export const formatScrubbedFullDateTime = (ts: number, fmt?: TimeFormatPreference): string => {
  if (!ts || isNaN(ts) || !isFinite(ts) || ts <= 0) return "";
  const preference = fmt || getGlobalTimeFormat();
  const d = new Date(ts);
  return d.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: preference !== "24h",
  });
};

export const formatCreatedAtDateTime = (ts: number, fmt?: TimeFormatPreference): string => {
  if (!ts || isNaN(ts) || !isFinite(ts) || ts <= 0) return "";
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  const sec = String(d.getSeconds()).padStart(2, "0");
  const preference = fmt || getGlobalTimeFormat();
  if (preference === "24h") {
    const h = String(d.getHours()).padStart(2, "0");
    return `${y}-${m}-${day}, ${h}:${min}:${sec}`;
  }
  const hours = d.getHours();
  const ampm = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 || 12;
  return `${y}-${m}-${day}, ${h12}:${min}:${sec} ${ampm}`;
};

export const formatTimeByPreference = (ts: number, fmt?: TimeFormatPreference): string => {
  if (!ts || isNaN(ts) || !isFinite(ts) || ts <= 0) return "--:--:--";
  const preference = fmt || getGlobalTimeFormat();
  const d = new Date(ts);
  if (preference === "24h") {
    const h = String(d.getHours()).padStart(2, "0");
    const m = String(d.getMinutes()).padStart(2, "0");
    const s = String(d.getSeconds()).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
};

/**
 * Normalizes any path to Windows-style backslashes and ensures proper Windows drive/separator formatting.
 */
export function formatWindowsPath(path: string): string {
  if (!path) return "";
  let p = path.replace(/\//g, "\\");
  if (p.startsWith("\\\\")) {
    p = "\\\\" + p.slice(2).replace(/\\+/g, "\\");
  } else {
    p = p.replace(/\\+/g, "\\");
  }
  return p;
}

/**
 * Formats a directory path to fit within a character limit, prioritizing the RIGHT-most (deepest) folder parts
 * with "..." at the beginning if truncated, as Windows users need to see the specific subfolder name.
 * e.g. "D:\Videos\Dashcam Recordings Archive\2026-01-02 - Sample Trip"
 * -> "...\2026-01-02 - Sample Trip"
 */
export function formatFolderDisplay(path: string, maxLength: number = 42): string {
  if (!path) return "";
  const winPath = formatWindowsPath(path).replace(/\\+$/, "");
  if (winPath.length <= maxLength) return winPath;

  const parts = winPath.split("\\").filter(Boolean);
  if (parts.length <= 1) {
    return "..." + winPath.slice(-Math.max(10, maxLength - 3));
  }

  // Build segments from right to left
  let accumulated = parts[parts.length - 1];
  for (let i = parts.length - 2; i >= 0; i--) {
    const nextCandidate = parts[i] + "\\" + accumulated;
    if (nextCandidate.length + 4 > maxLength) {
      break;
    }
    accumulated = nextCandidate;
  }

  return "...\\" + accumulated;
}

/**
 * Generates a Windows-safe export filename for Stitch DVR config files with version and album names.
 * Ensures the filename does not exceed Windows MAX_PATH/MAX_FILENAME limits (safe default 210 chars).
 * If the album names exceed the allowed space, it limits each album name to fit in the allowed space.
 *
 * Example output:
 * "2027-01-01 17h34m StitchDVR V1.1.77 - Album One, Album Two, Album Three.txt"
 */
export function generateConfigExportFilename(
  albums: { name: string }[],
  version?: string,
  maxTotalLength: number = 210
): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const dateStr = `${yyyy}-${mo}-${dd}`;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');

  const verString = version ? formatDisplayVersion(version) : getCurrentDisplayVersion();
  const basePrefix = `${dateStr} ${hh}h${mm}m StitchDVR ${verString}`;
  const ext = ".txt";

  const rawCleanNames = albums
    .map(a => (a.name || "").replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  if (rawCleanNames.length === 0) {
    return `${basePrefix}${ext}`;
  }

  // Maximum allowed length for the album list portion:
  // Total filename = basePrefix + " - " + albumString + ext
  const separator = " - ";
  const availableForAlbums = maxTotalLength - basePrefix.length - separator.length - ext.length;

  if (availableForAlbums <= 10) {
    return `${basePrefix}${ext}`;
  }

  const fullAlbumString = rawCleanNames.join(', ');
  if (fullAlbumString.length <= availableForAlbums) {
    return `${basePrefix}${separator}${fullAlbumString}${ext}`;
  }

  // Album names exceed allowed space: limit each album name to fit in the allowed space
  // Find the maximum character length cap per individual album name (down to 6 chars for readability)
  let bestCandidateString = "";
  const maxNameLen = Math.max(...rawCleanNames.map(n => n.length));
  for (let cap = maxNameLen; cap >= 6; cap--) {
    const candidate = rawCleanNames.map(name => {
      if (name.length <= cap) return name;
      return name.slice(0, cap).trim();
    }).join(', ');

    if (candidate.length <= availableForAlbums) {
      bestCandidateString = candidate;
      break;
    }
  }

  if (bestCandidateString) {
    return `${basePrefix}${separator}${bestCandidateString}${ext}`;
  }

  // If even with 3 chars per album there are too many albums to fit all:
  // include as many albums as possible with "+N more" indicator
  const selected: string[] = [];
  for (let i = 0; i < rawCleanNames.length; i++) {
    const remainingCount = rawCleanNames.length - i - 1;
    const moreSuffix = remainingCount > 0 ? `, +${remainingCount} more` : "";
    const testList = [...selected, rawCleanNames[i].slice(0, 15).trim()];
    const testStr = testList.join(', ') + moreSuffix;
    if (testStr.length <= availableForAlbums) {
      selected.push(rawCleanNames[i].slice(0, 15).trim());
    } else {
      break;
    }
  }

  if (selected.length > 0) {
    const remainingCount = rawCleanNames.length - selected.length;
    const moreSuffix = remainingCount > 0 ? `, +${remainingCount} more` : "";
    const finalAlbumStr = selected.join(', ') + moreSuffix;
    return `${basePrefix}${separator}${finalAlbumStr}${ext}`;
  }

  // Fallback to safe slice
  const truncatedFallback = fullAlbumString.slice(0, availableForAlbums).trim();
  return `${basePrefix}${separator}${truncatedFallback}${ext}`;
}

// ============================================================
// Photo Preload Offset & Dynamic System Auto-Calibration Engine
// ============================================================
const DEFAULT_PHOTO_PRELOAD_OFFSET = 500; // 500ms default
const MIN_PHOTO_PRELOAD_OFFSET = 25;      // 25ms minimum
const MAX_PHOTO_PRELOAD_OFFSET = 1000;    // 1000ms maximum

let lastMeasuredAvgPhotoLoadTime = 0;
let measuredPhotoSamplesCount = 0;

export function getPhotoPreloadOffset(): number {
  if (typeof window === "undefined") return DEFAULT_PHOTO_PRELOAD_OFFSET;
  const raw = safeLocalStorage.getItem("stitch_dvr_photo_preload_offset");
  if (!raw) return DEFAULT_PHOTO_PRELOAD_OFFSET;
  const parsed = parseInt(raw, 10);
  if (isNaN(parsed)) return DEFAULT_PHOTO_PRELOAD_OFFSET;
  return Math.max(MIN_PHOTO_PRELOAD_OFFSET, Math.min(MAX_PHOTO_PRELOAD_OFFSET, parsed));
}

export function isPhotoPreloadOffsetAuto(): boolean {
  if (typeof window === "undefined") return true;
  const raw = safeLocalStorage.getItem("stitch_dvr_photo_preload_offset_auto");
  if (raw === null) return true; // defaults to auto-adjust
  return raw === "true";
}

export function setPhotoPreloadOffset(val: number, isManual: boolean = false): void {
  const clamped = Math.max(MIN_PHOTO_PRELOAD_OFFSET, Math.min(MAX_PHOTO_PRELOAD_OFFSET, Math.round(val)));
  safeLocalStorage.setItem("stitch_dvr_photo_preload_offset", clamped.toString());
  if (isManual) {
    safeLocalStorage.setItem("stitch_dvr_photo_preload_offset_auto", "false");
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-preload-offset-changed", {
      detail: { offset: clamped, isAuto: !isManual, avgLoadMs: Math.round(lastMeasuredAvgPhotoLoadTime) }
    }));
  }
}

export function setPhotoPreloadOffsetAuto(enabled: boolean): void {
  safeLocalStorage.setItem("stitch_dvr_photo_preload_offset_auto", enabled ? "true" : "false");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-preload-offset-changed", {
      detail: { offset: getPhotoPreloadOffset(), isAuto: enabled, avgLoadMs: Math.round(lastMeasuredAvgPhotoLoadTime) }
    }));
  }
}

export function getMeasuredAvgPhotoLoadTime(): number {
  return lastMeasuredAvgPhotoLoadTime;
}

/**
 * Feeds a real measured image decode/load duration into the auto-calibration engine.
 * Drifts the preload offset up or down smoothly between 25ms and 1000ms based on detected system performance.
 */
export function recordPhotoLoadDuration(durationMs: number): void {
  if (durationMs <= 0 || durationMs > 10000) return;
  measuredPhotoSamplesCount++;
  
  if (lastMeasuredAvgPhotoLoadTime <= 0) {
    lastMeasuredAvgPhotoLoadTime = durationMs;
  } else {
    // Exponential smoothing (70% history, 30% new sample)
    lastMeasuredAvgPhotoLoadTime = lastMeasuredAvgPhotoLoadTime * 0.7 + durationMs * 0.3;
  }

  // Only auto-drift if user hasn't overridden with a manual setting
  if (isPhotoPreloadOffsetAuto()) {
    const current = getPhotoPreloadOffset();
    // Provide a 25% safety headroom over raw decode time
    const targetWithHeadroom = Math.round(Math.min(MAX_PHOTO_PRELOAD_OFFSET, Math.max(MIN_PHOTO_PRELOAD_OFFSET, lastMeasuredAvgPhotoLoadTime * 1.25)));
    // Drift smoothly towards target
    const drifted = Math.round(current * 0.82 + targetWithHeadroom * 0.18);
    const clamped = Math.max(MIN_PHOTO_PRELOAD_OFFSET, Math.min(MAX_PHOTO_PRELOAD_OFFSET, drifted));
    
    if (clamped !== current) {
      safeLocalStorage.setItem("stitch_dvr_photo_preload_offset", clamped.toString());
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("stitch-preload-offset-changed", {
          detail: { offset: clamped, isAuto: true, avgLoadMs: Math.round(lastMeasuredAvgPhotoLoadTime) }
        }));
      }
    }
  }
}

export type DaypartFilter = 'all' | 'dawn' | 'day' | 'dusk' | 'night';

export function isHourMatchingDaypart(hour: number, daypart: DaypartFilter): boolean {
  if (daypart === 'all') return true;
  if (daypart === 'dawn') return hour >= 5 && hour <= 8;     // 5:00 AM - 8:59 AM
  if (daypart === 'day') return hour >= 9 && hour <= 16;     // 9:00 AM - 4:59 PM
  if (daypart === 'dusk') return hour >= 17 && hour <= 20;   // 5:00 PM - 8:59 PM
  if (daypart === 'night') return hour >= 21 || hour <= 4;   // 9:00 PM - 4:59 AM
  return true;
}

export function isVideoMatchingDaypart(
  video: { startTime: number },
  daypart: DaypartFilter
): boolean {
  if (daypart === 'all') return true;
  const h = new Date(video.startTime).getHours();
  return isHourMatchingDaypart(h, daypart);
}

export function getDaypartMeta(daypart: DaypartFilter): {
  label: string;
  rangeText: string;
  icon: string;
} {
  switch (daypart) {
    case 'dawn':
      return { label: 'Dawn', rangeText: '5:00 AM - 8:59 AM', icon: '🌅' };
    case 'day':
      return { label: 'Day', rangeText: '9:00 AM - 4:59 PM', icon: '☀️' };
    case 'dusk':
      return { label: 'Dusk', rangeText: '5:00 PM - 8:59 PM', icon: '🌆' };
    case 'night':
      return { label: 'Night', rangeText: '9:00 PM - 4:59 AM', icon: '🌙' };
    default:
      return { label: 'All', rangeText: '12:00 AM - 11:59 PM', icon: '🌐' };
  }
}

export const normalizeMediaPathForMatch = (p?: string | null): string => {
  if (!p) return '';
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
};

interface CachedNormMediaPaths {
  absRaw: string;
  relRaw: string;
  abs: string;
  rel: string;
  absDir: string;
  relDir: string;
  relSegments: string[];
}

const normMediaPathsCache = new WeakMap<object, CachedNormMediaPaths>();

const getCachedNormMediaPaths = (
  v: { absolutePath?: string; relativePath?: string; name?: string; file?: any },
): CachedNormMediaPaths => {
  const absRaw = v.absolutePath || (v.file as any)?.__tauriPath || (v.file as any)?.absolutePath || '';
  const relRaw = v.relativePath || (v.file as any)?.relativePath || (v.file as any)?.webkitRelativePath || v.name || '';
  const existing = normMediaPathsCache.get(v as object);
  if (existing && existing.absRaw === absRaw && existing.relRaw === relRaw) {
    return existing;
  }
  const abs = normalizeMediaPathForMatch(absRaw);
  const rel = normalizeMediaPathForMatch(relRaw);
  const absSlash = abs.lastIndexOf('/');
  const relSlash = rel.lastIndexOf('/');
  const absDir = absSlash > 0 ? abs.slice(0, absSlash) : '';
  const relDir = relSlash > 0 ? rel.slice(0, relSlash) : '';
  const relSegments = relDir ? relDir.split('/').filter(Boolean) : [];
  const entry: CachedNormMediaPaths = { absRaw, relRaw, abs, rel, absDir, relDir, relSegments };
  normMediaPathsCache.set(v as object, entry);
  return entry;
};

export interface CompiledAlbumEntry {
  raw: string;
  norm: string;
  prefix: string;
  leaf: string;
}

export interface CompiledAlbumMatcher {
  entries: CompiledAlbumEntry[];
  exactSet: Set<string>;
  folderPrefixSet: Set<string>;
  leafSet: Set<string>;
}

export const compileAlbumEntryMatcher = (rawEntries: string[]): CompiledAlbumMatcher => {
  const entries: CompiledAlbumEntry[] = [];
  const exactSet = new Set<string>();
  const folderPrefixSet = new Set<string>();
  const leafSet = new Set<string>();
  for (let i = 0; i < rawEntries.length; i++) {
    const raw = rawEntries[i];
    const norm = normalizeMediaPathForMatch(raw);
    if (!norm) continue;
    const prefix = norm.endsWith('/') ? norm : `${norm}/`;
    const lastSlash = norm.lastIndexOf('/');
    const leaf = lastSlash >= 0 ? norm.slice(lastSlash + 1) : norm;
    entries.push({ raw, norm, prefix, leaf });
    exactSet.add(norm);
    folderPrefixSet.add(norm);
    if (leaf) leafSet.add(leaf);
  }
  return { entries, exactSet, folderPrefixSet, leafSet };
};

export const doesVideoMatchCompiledEntries = (
  v: { absolutePath?: string; relativePath?: string; name?: string; file?: any },
  matcher: CompiledAlbumMatcher,
): boolean => {
  if (matcher.entries.length === 0) return false;
  const p = getCachedNormMediaPaths(v);

  // 1. O(1) exact file match
  if (p.abs && matcher.exactSet.has(p.abs)) return true;
  if (p.rel && matcher.exactSet.has(p.rel)) return true;

  // 2. O(path depth) ancestor folder match via hash set (beats O(116) linear scan!)
  if (p.absDir) {
    let dir = p.absDir;
    while (dir.length > 0) {
      if (matcher.folderPrefixSet.has(dir)) return true;
      const idx = dir.lastIndexOf('/');
      if (idx <= 0) break;
      dir = dir.slice(0, idx);
    }
  }
  if (p.relDir) {
    let dir = p.relDir;
    while (dir.length > 0) {
      if (matcher.folderPrefixSet.has(dir)) return true;
      const idx = dir.lastIndexOf('/');
      if (idx <= 0) break;
      dir = dir.slice(0, idx);
    }
  }

  // 3. O(segments) tail-segment match via hash set for browser-nicknamed folders
  if (p.relSegments.length > 0) {
    for (let i = 0; i < p.relSegments.length; i++) {
      if (matcher.leafSet.has(p.relSegments[i])) return true;
    }
  }

  return false;
};

/** Marks all album directory entries satisfied by a single video into `outMatchedRaw` in O(path depth). */
export const collectMatchedAlbumEntriesForVideo = (
  v: { absolutePath?: string; relativePath?: string; name?: string; file?: any },
  matcher: CompiledAlbumMatcher,
  outMatchedNorm: Set<string>,
): void => {
  if (matcher.entries.length === 0 || outMatchedNorm.size >= matcher.exactSet.size) return;
  const p = getCachedNormMediaPaths(v);
  if (p.abs && matcher.exactSet.has(p.abs)) outMatchedNorm.add(p.abs);
  if (p.rel && matcher.exactSet.has(p.rel)) outMatchedNorm.add(p.rel);
  if (p.absDir) {
    let dir = p.absDir;
    while (dir.length > 0) {
      if (matcher.folderPrefixSet.has(dir)) outMatchedNorm.add(dir);
      const idx = dir.lastIndexOf('/');
      if (idx <= 0) break;
      dir = dir.slice(0, idx);
    }
  }
  if (p.relDir) {
    let dir = p.relDir;
    while (dir.length > 0) {
      if (matcher.folderPrefixSet.has(dir)) outMatchedNorm.add(dir);
      const idx = dir.lastIndexOf('/');
      if (idx <= 0) break;
      dir = dir.slice(0, idx);
    }
  }
  if (p.relSegments.length > 0) {
    for (let i = 0; i < p.relSegments.length; i++) {
      const seg = p.relSegments[i];
      if (!matcher.leafSet.has(seg)) continue;
      for (let e = 0; e < matcher.entries.length; e++) {
        if (matcher.entries[e].leaf === seg) {
          outMatchedNorm.add(matcher.entries[e].norm);
        }
      }
    }
  }
};

export const doesMediaMatchAlbumEntry = (
  v: { absolutePath?: string; relativePath?: string; name?: string; file?: any },
  entryPath: string,
): boolean => {
  const normEntry = normalizeMediaPathForMatch(entryPath);
  if (!normEntry) return false;

  const p = getCachedNormMediaPaths(v);

  // 1. Exact file match (supports individual files added directly to an album)
  if (p.abs && p.abs === normEntry) return true;
  if (p.rel && p.rel === normEntry) return true;

  // 2. Folder prefix match with boundary check (avoids D:\Trip matching D:\Trip2)
  const entryPrefix = normEntry.endsWith('/') ? normEntry : `${normEntry}/`;
  if (p.abs && p.abs.startsWith(entryPrefix)) return true;
  if (p.rel && p.rel.startsWith(entryPrefix)) return true;

  // 3. Tail segment match for browser-nicknamed directory entries
  const normLeaf = normEntry.split('/').pop() || normEntry;
  if (normLeaf && p.rel) {
    if (p.rel.includes(`/${normLeaf}/`) || p.rel.startsWith(`${normLeaf}/`) || p.rel.endsWith(`/${normLeaf}`)) {
      return true;
    }
  }
  return false;
};




