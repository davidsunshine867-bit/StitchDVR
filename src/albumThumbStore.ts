import { get, set, del } from 'idb-keyval';

export const ALBUM_THUMB_STORE_PREFIX = 'stitch_album_persist_v1:';
export const MAX_ALBUM_STRIP_THUMBS = 24;
export const DEFAULT_ALBUM_SCRUB_MAX_STOPS = 300;
export const MAX_ALBUM_SCRUB_SAMPLES = DEFAULT_ALBUM_SCRUB_MAX_STOPS;
export const MAX_ALBUM_SAMPLED_KEYS = 350;
export const ALBUM_SCRUB_MAX_STOPS_STORAGE_KEY = 'stitch_dvr_album_scrub_max_stops';
export const ALBUM_SCRUB_MAX_STOPS_EVENT = 'stitch-album-scrub-max-stops-changed';
export const ALBUM_SCRUB_AUTO_ADJUST_STORAGE_KEY = 'stitch_dvr_album_scrub_auto_adjust';
export const ALBUM_SCRUB_AUTO_ADJUST_EVENT = 'stitch-album-scrub-auto-adjust-changed';
export const ALBUM_SCRUB_AUTO_STATE_STORAGE_KEY = 'stitch_dvr_album_scrub_auto_state';
export const DEFAULT_ALBUM_SCRUB_AUTO_ADJUST = true;

export const AUTO_STOP_TARGET_MIN_MS = 2000;
export const AUTO_STOP_TARGET_MAX_MS = 3000;
export const AUTO_STOP_MIN_STEP = 50;
export const AUTO_STOP_MIN_FLOOR = 50;
export const AUTO_STOP_MAX_CEILING = 10_000_000;

export interface AlbumScrubAutoState {
  fastBound: number | null;
  slowBound: number | null;
  oscillations: number;
  lastDirection: 'up' | 'down' | 'settled' | null;
  lastLoadMs: number | null;
  adjustCount: number;
}

const createEmptyAutoState = (): AlbumScrubAutoState => ({
  fastBound: null,
  slowBound: null,
  oscillations: 0,
  lastDirection: null,
  lastLoadMs: null,
  adjustCount: 0,
});

export function getAlbumScrubAutoState(): AlbumScrubAutoState {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(ALBUM_SCRUB_AUTO_STATE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AlbumScrubAutoState>;
        return {
          fastBound: typeof parsed.fastBound === 'number' && Number.isFinite(parsed.fastBound) ? parsed.fastBound : null,
          slowBound: typeof parsed.slowBound === 'number' && Number.isFinite(parsed.slowBound) ? parsed.slowBound : null,
          oscillations: typeof parsed.oscillations === 'number' && Number.isFinite(parsed.oscillations) ? Math.max(0, Math.floor(parsed.oscillations)) : 0,
          lastDirection:
            parsed.lastDirection === 'up' || parsed.lastDirection === 'down' || parsed.lastDirection === 'settled'
              ? parsed.lastDirection
              : null,
          lastLoadMs: typeof parsed.lastLoadMs === 'number' && Number.isFinite(parsed.lastLoadMs) ? parsed.lastLoadMs : null,
          adjustCount: typeof parsed.adjustCount === 'number' && Number.isFinite(parsed.adjustCount) ? Math.max(0, Math.floor(parsed.adjustCount)) : 0,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return createEmptyAutoState();
}

const saveAlbumScrubAutoState = (state: AlbumScrubAutoState): void => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ALBUM_SCRUB_AUTO_STATE_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
};

export function resetAlbumScrubAutoState(): void {
  saveAlbumScrubAutoState(createEmptyAutoState());
}

export function getAlbumScrubAutoAdjust(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(ALBUM_SCRUB_AUTO_ADJUST_STORAGE_KEY);
      if (raw === 'false') return false;
      if (raw === 'true') return true;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_ALBUM_SCRUB_AUTO_ADJUST;
}

export function setAlbumScrubAutoAdjust(
  enabled: boolean,
  options?: { resetConvergence?: boolean }
): boolean {
  const next = Boolean(enabled);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ALBUM_SCRUB_AUTO_ADJUST_STORAGE_KEY, next ? 'true' : 'false');
    }
    if (options?.resetConvergence ?? next) {
      // Re-enabling auto adjustment keeps the user's current stop value intact and starts fresh from there
      resetAlbumScrubAutoState();
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(ALBUM_SCRUB_AUTO_ADJUST_EVENT, { detail: next })
      );
    }
  } catch {
    // ignore storage/dispatch errors
  }
  return next;
}

export function getAlbumScrubMaxStops(): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(ALBUM_SCRUB_MAX_STOPS_STORAGE_KEY);
      if (raw !== null && raw.trim() !== '') {
        const parsed = Math.floor(Number(raw));
        if (Number.isFinite(parsed) && parsed >= 0) {
          return parsed;
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_ALBUM_SCRUB_MAX_STOPS;
}

export function setAlbumScrubMaxStops(
  val: number,
  options?: { source?: 'manual' | 'auto' | 'reset' }
): number {
  const prev = getAlbumScrubMaxStops();
  const normalized =
    Number.isFinite(val) && val >= 0
      ? Math.floor(val)
      : DEFAULT_ALBUM_SCRUB_MAX_STOPS;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ALBUM_SCRUB_MAX_STOPS_STORAGE_KEY, String(normalized));
    }
    if (options?.source === 'manual') {
      if (getAlbumScrubAutoAdjust()) {
        setAlbumScrubAutoAdjust(false, { resetConvergence: true });
      } else {
        resetAlbumScrubAutoState();
      }
    } else if (options?.source === 'reset') {
      resetAlbumScrubAutoState();
    }
    if (normalized > 0 && normalized < prev) {
      shrinkCachedScrubSamplesToCap(normalized);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(ALBUM_SCRUB_MAX_STOPS_EVENT, {
          detail: { value: normalized, source: options?.source || 'manual' },
        })
      );
    }
  } catch {
    // ignore storage/dispatch errors
  }
  return normalized;
}

/**
 * Computes and silently applies the next album scrub stops cap based on Album view load time.
 * Target window: 2.0s - 3.0s (~2.5s equilibrium).
 * - >3s: scales down proportionally by excess latency (e.g. 6s -> 50%, 4s -> 75%) and at least 50 stops.
 * - <2s: scales up by headroom ratio (~6 loads to reach capacity), narrowing smoothly once bracketed.
 */
export function applyAutoAdjustAlbumStops(
  loadTimeMs: number,
  options?: { maxUsefulStops?: number | null }
): { changed: boolean; prevStops: number; nextStops: number; loadTimeMs: number } {
  const prevStops = getAlbumScrubMaxStops();
  if (!getAlbumScrubAutoAdjust() || !Number.isFinite(loadTimeMs) || loadTimeMs < 0) {
    return { changed: false, prevStops, nextStops: prevStops, loadTimeMs };
  }

  const state = getAlbumScrubAutoState();
  const maxUseful =
    options?.maxUsefulStops !== null &&
    options?.maxUsefulStops !== undefined &&
    Number.isFinite(options.maxUsefulStops) &&
    options.maxUsefulStops > 0
      ? Math.floor(options.maxUsefulStops)
      : null;

  // Settled near 2.5s (within 2.0s - 3.0s window) -> stop changing
  if (loadTimeMs >= AUTO_STOP_TARGET_MIN_MS && loadTimeMs <= AUTO_STOP_TARGET_MAX_MS) {
    state.lastDirection = 'settled';
    state.lastLoadMs = Math.round(loadTimeMs);
    saveAlbumScrubAutoState(state);
    return { changed: false, prevStops, nextStops: prevStops, loadTimeMs };
  }

  let nextStops = prevStops;

  if (loadTimeMs > AUTO_STOP_TARGET_MAX_MS) {
    // Too slow (> 3.0s): decrease stops proportional to latency excess
    if (prevStops <= AUTO_STOP_MIN_FLOOR) {
      state.lastDirection = 'settled';
      state.lastLoadMs = Math.round(loadTimeMs);
      saveAlbumScrubAutoState(state);
      return { changed: false, prevStops, nextStops: prevStops, loadTimeMs };
    }

    if (state.lastDirection === 'up') {
      state.oscillations += 1;
    }
    state.slowBound = state.slowBound !== null ? Math.min(state.slowBound, prevStops) : prevStops;
    if (state.fastBound !== null && prevStops <= state.fastBound) {
      state.fastBound = null;
    }

    const loadSec = loadTimeMs / 1000;
    const excessSec = loadSec - 3.0;
    // Matches 6s -> 50% (3/6), 4s -> 75% (3/4), tapering smoothly toward 1.0 near 3s
    const rawRatio = Math.max(0.15, Math.min(0.985, 3.0 / loadSec));
    let targetStops = Math.round(prevStops * rawRatio);

    if (state.fastBound !== null && state.fastBound < prevStops) {
      const damping = 1 / (1 + 0.35 * state.oscillations);
      const rawDrop = prevStops - targetStops;
      const dampedDrop = Math.round(rawDrop * damping);
      targetStops = prevStops - dampedDrop;
      if (excessSec < 1.5 && targetStops < state.fastBound) {
        const bracketGap = prevStops - state.fastBound;
        const minSafe = state.fastBound + Math.min(AUTO_STOP_MIN_STEP, Math.floor(bracketGap / 2));
        targetStops = Math.max(targetStops, minSafe);
      }
    }

    const rawDelta = Math.max(0, prevStops - targetStops);
    const roundedDrop = Math.max(AUTO_STOP_MIN_STEP, Math.round(rawDelta / 50) * 50);
    nextStops = Math.max(AUTO_STOP_MIN_FLOOR, prevStops - roundedDrop);
    state.lastDirection = 'down';
  } else {
    // Fast (< 2.0s): room for higher accuracy — increase stops
    if (maxUseful !== null && prevStops >= maxUseful) {
      state.lastDirection = 'settled';
      state.lastLoadMs = Math.round(loadTimeMs);
      saveAlbumScrubAutoState(state);
      return { changed: false, prevStops, nextStops: prevStops, loadTimeMs };
    }

    if (state.lastDirection === 'down') {
      state.oscillations += 1;
    }
    state.fastBound = state.fastBound !== null ? Math.max(state.fastBound, prevStops) : prevStops;
    if (state.slowBound !== null && prevStops >= state.slowBound) {
      state.slowBound = null;
    }

    const loadSec = Math.max(0.05, loadTimeMs / 1000);
    const headroomRatio = Math.max(0, Math.min(1, (2.0 - loadSec) / 2.0));

    if (state.slowBound !== null && state.slowBound > prevStops) {
      const gap = state.slowBound - prevStops;
      if (gap <= AUTO_STOP_MIN_STEP) {
        // Bracket has narrowed within 50 stops of the slow ceiling; settle cleanly
        state.lastDirection = 'settled';
        state.lastLoadMs = Math.round(loadTimeMs);
        saveAlbumScrubAutoState(state);
        return { changed: false, prevStops, nextStops: prevStops, loadTimeMs };
      }
      const damping = 1 / (1 + 0.3 * state.oscillations);
      const fraction = Math.max(0.15, Math.min(0.65, (0.25 + 0.4 * headroomRatio) * damping));
      const stepUp = Math.max(AUTO_STOP_MIN_STEP, Math.round((gap * fraction) / 50) * 50);
      nextStops = Math.min(prevStops + stepUp, state.slowBound - AUTO_STOP_MIN_STEP);
      if (nextStops <= prevStops) {
        nextStops = Math.min(prevStops + AUTO_STOP_MIN_STEP, state.slowBound - Math.floor(gap / 2));
      }
    } else {
      // Unbracketed ramp-up: ~3.8x at instant loads, tapering smoothly to +50 near 2.0s (~6 loads to max)
      const multiplier = 1 + 3.0 * Math.pow(headroomRatio, 1.35);
      const rawIncrease = prevStops === 0 ? AUTO_STOP_MIN_STEP : Math.round(prevStops * (multiplier - 1));
      const stepUp = Math.max(AUTO_STOP_MIN_STEP, Math.round(rawIncrease / 50) * 50);
      nextStops = prevStops + stepUp;
    }

    if (maxUseful !== null) {
      nextStops = Math.min(nextStops, Math.max(prevStops, maxUseful));
    }
    nextStops = Math.min(AUTO_STOP_MAX_CEILING, nextStops);
    state.lastDirection = 'up';
  }

  state.lastLoadMs = Math.round(loadTimeMs);
  if (nextStops !== prevStops) {
    state.adjustCount += 1;
    saveAlbumScrubAutoState(state);
    setAlbumScrubMaxStops(nextStops, { source: 'auto' });
    return { changed: true, prevStops, nextStops, loadTimeMs };
  }

  saveAlbumScrubAutoState(state);
  return { changed: false, prevStops, nextStops: prevStops, loadTimeMs };
}

export interface AlbumScrubSample {
  id: string;
  name: string;
  startTime: number;
  duration: number;
  size: number;
  isPhoto: boolean;
  relativePath?: string;
  absolutePath?: string;
  thumbUrl?: string;
  youtubeVideoId?: string;
  youtubeChannel?: string;
}

export interface PersistedAlbumThumbRecord {
  albumId: string;
  coverThumb?: string;
  stripThumbs: string[];
  /** Video/photo keys already sampled so random filling covers unique items across sessions */
  sampledKeys: string[];
  /** Map from media/video id to thumbnail data URL (or YT thumbnail URL) for exact slot rendering */
  videoThumbs: Record<string, string>;
  /** Downsampled chronological timeline anchor index (max 300 items) for fast scrubbing on all albums, including 100k-1M+ file libraries */
  scrubSamples?: AlbumScrubSample[];
  /** True total item count represented by scrubSamples before downsampling */
  scrubTotalCount?: number;
  /** Permanently marks album thumbnailing/filmstrip as complete for the given directory/media signature */
  complete?: boolean;
  completeDirSig?: string;
  completeTargetCount?: number;
  updatedAt: number;
}

/**
 * Uniformly downsamples any chronologically sorted array down to at most `maxCount` entries
 * in O(maxCount) time, always preserving the very first and very last items.
 */
export function downsampleChronologicalItems<T>(
  items: readonly T[],
  maxCount: number = getAlbumScrubMaxStops()
): T[] {
  const n = items.length;
  if (n <= 0 || maxCount <= 0) {
    return [];
  }
  if (n <= maxCount) {
    return items.slice();
  }
  if (maxCount === 1) return [items[0]];
  const out: T[] = new Array(maxCount);
  const denom = maxCount - 1;
  const lastIdx = n - 1;
  for (let i = 0; i < maxCount; i++) {
    out[i] = items[Math.round((i * lastIdx) / denom)];
  }
  return out;
}

const memoryCache = new Map<string, PersistedAlbumThumbRecord>();
const pendingWriteTimers = new Map<string, ReturnType<typeof setTimeout>>();

const getStoreKey = (albumId: string) => `${ALBUM_THUMB_STORE_PREFIX}${albumId}`;

const createEmptyRecord = (albumId: string): PersistedAlbumThumbRecord => ({
  albumId,
  stripThumbs: [],
  sampledKeys: [],
  videoThumbs: {},
  scrubSamples: [],
  scrubTotalCount: 0,
  updatedAt: Date.now(),
});

const sanitizeScrubSample = (raw: unknown): AlbumScrubSample | null => {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<AlbumScrubSample>;
  if (typeof s.id !== 'string' || !s.id || typeof s.name !== 'string' || !s.name) return null;
  return {
    id: s.id,
    name: s.name,
    startTime: typeof s.startTime === 'number' && Number.isFinite(s.startTime) ? s.startTime : 0,
    duration: typeof s.duration === 'number' && Number.isFinite(s.duration) ? s.duration : 0,
    size: typeof s.size === 'number' && Number.isFinite(s.size) ? s.size : 0,
    isPhoto: Boolean(s.isPhoto),
    relativePath: typeof s.relativePath === 'string' && s.relativePath ? s.relativePath : undefined,
    absolutePath: typeof s.absolutePath === 'string' && s.absolutePath ? s.absolutePath : undefined,
    thumbUrl: typeof s.thumbUrl === 'string' && s.thumbUrl ? s.thumbUrl : undefined,
    youtubeVideoId: typeof s.youtubeVideoId === 'string' && s.youtubeVideoId ? s.youtubeVideoId : undefined,
    youtubeChannel: typeof s.youtubeChannel === 'string' && s.youtubeChannel ? s.youtubeChannel : undefined,
  };
};

const sanitizeRecord = (albumId: string, raw: unknown): PersistedAlbumThumbRecord => {
  if (!raw || typeof raw !== 'object') return createEmptyRecord(albumId);
  const obj = raw as Partial<PersistedAlbumThumbRecord>;
  const rawSamples = Array.isArray(obj.scrubSamples)
    ? obj.scrubSamples.map(sanitizeScrubSample).filter((s): s is AlbumScrubSample => Boolean(s))
    : [];
  const scrubSamples = downsampleChronologicalItems(rawSamples, getAlbumScrubMaxStops());
  return {
    albumId,
    coverThumb: typeof obj.coverThumb === 'string' && obj.coverThumb ? obj.coverThumb : undefined,
    stripThumbs: Array.isArray(obj.stripThumbs)
      ? obj.stripThumbs.filter((s): s is string => typeof s === 'string' && s.length > 0).slice(0, MAX_ALBUM_STRIP_THUMBS)
      : [],
    sampledKeys: Array.isArray(obj.sampledKeys)
      ? obj.sampledKeys.filter((s): s is string => typeof s === 'string' && s.length > 0).slice(-MAX_ALBUM_SAMPLED_KEYS)
      : [],
    videoThumbs:
      obj.videoThumbs && typeof obj.videoThumbs === 'object'
        ? Object.fromEntries(
            Object.entries(obj.videoThumbs).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0
            )
          )
        : {},
    scrubSamples,
    scrubTotalCount: typeof obj.scrubTotalCount === 'number' && Number.isFinite(obj.scrubTotalCount)
      ? Math.max(scrubSamples.length, obj.scrubTotalCount)
      : scrubSamples.length,
    complete: Boolean(obj.complete),
    completeDirSig: typeof obj.completeDirSig === 'string' ? obj.completeDirSig : undefined,
    completeTargetCount: typeof obj.completeTargetCount === 'number' ? obj.completeTargetCount : undefined,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
};

const flushWrite = async (albumId: string): Promise<void> => {
  const existingTimer = pendingWriteTimers.get(albumId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pendingWriteTimers.delete(albumId);
  }
  const rec = memoryCache.get(albumId);
  if (!rec) return;
  try {
    await set(getStoreKey(albumId), rec);
  } catch (err) {
    // IndexedDB quota or private-browsing fallback — keep in memory for this session
    console.warn('[AlbumThumbStore] Failed to persist album thumbnails:', err);
  }
};

const scheduleWrite = (albumId: string, delayMs: number = 650): void => {
  const existingTimer = pendingWriteTimers.get(albumId);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }
  const timer = setTimeout(() => {
    void flushWrite(albumId);
  }, delayMs);
  pendingWriteTimers.set(albumId, timer);
};

export function shrinkCachedScrubSamplesToCap(maxStops: number): void {
  if (!Number.isFinite(maxStops) || maxStops <= 0) return;
  const cap = Math.floor(maxStops);
  for (const [albumId, rec] of memoryCache.entries()) {
    if (rec.scrubSamples && rec.scrubSamples.length > cap) {
      const trimmed = downsampleChronologicalItems(rec.scrubSamples, cap);
      memoryCache.set(albumId, {
        ...rec,
        scrubSamples: trimmed,
        updatedAt: Date.now(),
      });
      scheduleWrite(albumId, 500);
    }
  }
}

export const flushAllPendingAlbumThumbWrites = async (): Promise<void> => {
  const ids = Array.from(pendingWriteTimers.keys());
  await Promise.all(ids.map((id) => flushWrite(id)));
};

export const getCachedAlbumThumbRecord = (albumId: string): PersistedAlbumThumbRecord | undefined => {
  return memoryCache.get(albumId);
};

export const loadAllAlbumThumbRecords = async (
  albumIds: string[]
): Promise<Record<string, PersistedAlbumThumbRecord>> => {
  const result: Record<string, PersistedAlbumThumbRecord> = {};
  await Promise.all(
    albumIds.map(async (albumId) => {
      if (memoryCache.has(albumId)) {
        result[albumId] = memoryCache.get(albumId)!;
        return;
      }
      try {
        const raw = await get(getStoreKey(albumId));
        if (raw) {
          const rec = sanitizeRecord(albumId, raw);
          memoryCache.set(albumId, rec);
          result[albumId] = rec;
        }
      } catch {
        // ignore individual read failures
      }
    })
  );
  return result;
};

export const setAlbumPersistedCover = (albumId: string, dataUrl: string): PersistedAlbumThumbRecord => {
  const existing = memoryCache.get(albumId) || createEmptyRecord(albumId);
  const next: PersistedAlbumThumbRecord = {
    ...existing,
    coverThumb: dataUrl,
    updatedAt: Date.now(),
  };
  memoryCache.set(albumId, next);
  scheduleWrite(albumId);
  return next;
};

export const setAlbumScrubSamples = (
  albumId: string,
  samples: AlbumScrubSample[],
  totalCount: number
): PersistedAlbumThumbRecord => {
  const existing = memoryCache.get(albumId) || createEmptyRecord(albumId);
  const prevThumbByKey = new Map<string, string>();
  if (existing.scrubSamples) {
    for (const ps of existing.scrubSamples) {
      if (ps.thumbUrl) {
        prevThumbByKey.set(ps.id, ps.thumbUrl);
        if (ps.absolutePath) prevThumbByKey.set(`abs:${ps.absolutePath.toLowerCase()}`, ps.thumbUrl);
        if (ps.relativePath) prevThumbByKey.set(`rel:${ps.relativePath.toLowerCase()}`, ps.thumbUrl);
        prevThumbByKey.set(`nm:${ps.name}_${ps.size}`, ps.thumbUrl);
      }
    }
  }
  const capped = downsampleChronologicalItems(samples, getAlbumScrubMaxStops()).map((s) => {
    if (s.thumbUrl) return s;
    const restored =
      existing.videoThumbs[s.id] ||
      prevThumbByKey.get(s.id) ||
      (s.absolutePath ? prevThumbByKey.get(`abs:${s.absolutePath.toLowerCase()}`) : undefined) ||
      (s.relativePath ? prevThumbByKey.get(`rel:${s.relativePath.toLowerCase()}`) : undefined) ||
      prevThumbByKey.get(`nm:${s.name}_${s.size}`);
    return restored ? { ...s, thumbUrl: restored } : s;
  });

  const next: PersistedAlbumThumbRecord = {
    ...existing,
    scrubSamples: capped,
    scrubTotalCount: Math.max(capped.length, totalCount),
    updatedAt: Date.now(),
  };
  memoryCache.set(albumId, next);
  scheduleWrite(albumId, 500);
  return next;
};

export const appendAlbumPersistedThumb = (
  albumId: string,
  thumbUrl: string,
  options: {
    sampleKey: string;
    videoId?: string;
    maxStripCount?: number;
  }
): PersistedAlbumThumbRecord => {
  const maxStrip = options.maxStripCount ?? MAX_ALBUM_STRIP_THUMBS;
  const existing = memoryCache.get(albumId) || createEmptyRecord(albumId);

  const nextSampled = existing.sampledKeys.includes(options.sampleKey)
    ? existing.sampledKeys
    : [...existing.sampledKeys, options.sampleKey].slice(-MAX_ALBUM_SAMPLED_KEYS);

  const alreadyInStrip = existing.stripThumbs.includes(thumbUrl);
  const nextStrip =
    !alreadyInStrip && existing.stripThumbs.length < maxStrip
      ? [...existing.stripThumbs, thumbUrl]
      : existing.stripThumbs;

  const nextVideoThumbs =
    options.videoId && !existing.videoThumbs[options.videoId]
      ? { ...existing.videoThumbs, [options.videoId]: thumbUrl }
      : existing.videoThumbs;

  let nextScrubSamples = existing.scrubSamples;
  if (options.videoId && existing.scrubSamples && existing.scrubSamples.length > 0) {
    const matchIdx = existing.scrubSamples.findIndex((s) => s.id === options.videoId);
    if (matchIdx !== -1 && !existing.scrubSamples[matchIdx].thumbUrl) {
      nextScrubSamples = existing.scrubSamples.slice();
      nextScrubSamples[matchIdx] = { ...nextScrubSamples[matchIdx], thumbUrl };
    }
  }

  // Keep coverThumb populated automatically if none exists yet
  const nextCover = existing.coverThumb || thumbUrl;

  const next: PersistedAlbumThumbRecord = {
    albumId,
    coverThumb: nextCover,
    stripThumbs: nextStrip,
    sampledKeys: nextSampled,
    videoThumbs: nextVideoThumbs,
    scrubSamples: nextScrubSamples,
    scrubTotalCount: existing.scrubTotalCount,
    complete: existing.complete,
    completeDirSig: existing.completeDirSig,
    completeTargetCount: existing.completeTargetCount,
    updatedAt: Date.now(),
  };
  memoryCache.set(albumId, next);
  scheduleWrite(albumId);
  return next;
};

export const markAlbumThumbsComplete = (
  albumId: string,
  dirSig: string,
  targetCount: number
): PersistedAlbumThumbRecord => {
  const existing = memoryCache.get(albumId) || createEmptyRecord(albumId);
  const next: PersistedAlbumThumbRecord = {
    ...existing,
    complete: true,
    completeDirSig: dirSig,
    completeTargetCount: targetCount,
    updatedAt: Date.now(),
  };
  memoryCache.set(albumId, next);
  scheduleWrite(albumId, 300);
  return next;
};

export const isAlbumThumbsComplete = (albumId: string, expectedDirSig: string): boolean => {
  const rec = memoryCache.get(albumId);
  if (!rec || !rec.complete) return false;
  if (rec.completeDirSig && rec.completeDirSig !== expectedDirSig) return false;
  return true;
};

/**
 * Permanently deletes persisted thumbnails for an album.
 * Only call when the user explicitly deletes the album.
 */
export const deleteAlbumThumbRecord = async (albumId: string): Promise<void> => {
  const timer = pendingWriteTimers.get(albumId);
  if (timer) {
    clearTimeout(timer);
    pendingWriteTimers.delete(albumId);
  }
  memoryCache.delete(albumId);
  try {
    await del(getStoreKey(albumId));
  } catch (err) {
    console.warn('[AlbumThumbStore] Failed to delete album thumbnails:', err);
  }
};
