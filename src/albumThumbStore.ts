import { get, set, del } from 'idb-keyval';

export const ALBUM_THUMB_STORE_PREFIX = 'stitch_album_persist_v1:';
export const MAX_ALBUM_STRIP_THUMBS = 24;
export const MAX_ALBUM_SAMPLED_KEYS = 250;

export interface PersistedAlbumThumbRecord {
  albumId: string;
  coverThumb?: string;
  stripThumbs: string[];
  /** Video/photo keys already sampled so random filling covers unique items across sessions */
  sampledKeys: string[];
  /** Map from media/video id to thumbnail data URL (or YT thumbnail URL) for exact slot rendering */
  videoThumbs: Record<string, string>;
  /** Permanently marks album thumbnailing/filmstrip as complete for the given directory/media signature */
  complete?: boolean;
  completeDirSig?: string;
  completeTargetCount?: number;
  updatedAt: number;
}

const memoryCache = new Map<string, PersistedAlbumThumbRecord>();
const pendingWriteTimers = new Map<string, ReturnType<typeof setTimeout>>();

const getStoreKey = (albumId: string) => `${ALBUM_THUMB_STORE_PREFIX}${albumId}`;

const createEmptyRecord = (albumId: string): PersistedAlbumThumbRecord => ({
  albumId,
  stripThumbs: [],
  sampledKeys: [],
  videoThumbs: {},
  updatedAt: Date.now(),
});

const sanitizeRecord = (albumId: string, raw: unknown): PersistedAlbumThumbRecord => {
  if (!raw || typeof raw !== 'object') return createEmptyRecord(albumId);
  const obj = raw as Partial<PersistedAlbumThumbRecord>;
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

  // Keep coverThumb populated automatically if none exists yet
  const nextCover = existing.coverThumb || thumbUrl;

  const next: PersistedAlbumThumbRecord = {
    albumId,
    coverThumb: nextCover,
    stripThumbs: nextStrip,
    sampledKeys: nextSampled,
    videoThumbs: nextVideoThumbs,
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
