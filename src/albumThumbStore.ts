import { get, set, del } from 'idb-keyval';

export const ALBUM_THUMB_STORE_PREFIX = 'stitch_album_persist_v1:';
export const MAX_ALBUM_STRIP_THUMBS = 24;
export const DEFAULT_ALBUM_SCRUB_MAX_STOPS = 300;
export const MAX_ALBUM_SCRUB_SAMPLES = DEFAULT_ALBUM_SCRUB_MAX_STOPS;
export const MAX_ALBUM_SAMPLED_KEYS = 350;
export const ALBUM_SCRUB_MAX_STOPS_STORAGE_KEY = 'stitch_dvr_album_scrub_max_stops';
export const ALBUM_SCRUB_MAX_STOPS_EVENT = 'stitch-album-scrub-max-stops-changed';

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

export function setAlbumScrubMaxStops(val: number): number {
  const normalized =
    Number.isFinite(val) && val >= 0
      ? Math.floor(val)
      : DEFAULT_ALBUM_SCRUB_MAX_STOPS;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ALBUM_SCRUB_MAX_STOPS_STORAGE_KEY, String(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(ALBUM_SCRUB_MAX_STOPS_EVENT, { detail: normalized })
      );
    }
  } catch {
    // ignore storage/dispatch errors
  }
  return normalized;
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
