import { get, set, del } from 'idb-keyval';
import { Album, AlbumScanStats, VideoFile } from './types';
import { createNativeFileProxy, NativeMediaEntry } from './platformFs';

export const ALBUM_MEDIA_CACHE_PREFIX = 'stitch_album_media_cache_v1:';
const CACHE_VERSION = 1;
const SAVE_DEBOUNCE_MS = 3000;

export interface CachedAlbumMediaEntry {
  id: string;
  name: string;
  originalName?: string;
  size: number;
  lastModified: number;
  startTime: number;
  duration: number;
  fps?: number;
  refined?: boolean;
  absolutePath?: string;
  relativePath?: string;
  excluded?: boolean;
  gpsRefined?: boolean;
  gps?: { lat: number; lng: number } | string | null;
  locationName?: string | null;
  gpsExtractionVersion?: number;
  cameraModel?: string;
  exposureTime?: string;
  rotation?: number;
  needsTimeCalibration?: boolean;
  timeOffsetHours?: number;
  type?: 'steam_dash' | 'standard' | string;
  steamDashFolderPath?: string;
  steamDashDurationSec?: number;
  steamDashMinChunk?: number;
  steamDashMaxChunk?: number;
  steamDashChunkCount?: number;
  steamDashHasAudio?: boolean;
  steamDashAppId?: string;
  steamDashKind?: 'bg' | 'clip' | 'session' | string;
  steamDashNominalSegSec?: number;
}

export interface CachedAlbumMediaRecord {
  version: number;
  albumId: string;
  dirSignature: string;
  includeSubfolders: boolean;
  includePhotos: boolean;
  includeVideos: boolean;
  savedAt: number;
  entries: CachedAlbumMediaEntry[];
  scanStats?: AlbumScanStats;
}

const pendingSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingSaveSnapshots = new Map<
  string,
  { album: Album; videos: VideoFile[]; scanStats?: AlbumScanStats }
>();

const getStoreKey = (albumId: string): string => `${ALBUM_MEDIA_CACHE_PREFIX}${albumId}`;

export const getAlbumMediaDirSignature = (album: Album): string => {
  const dirs = Array.from(new Set(album.directories || []))
    .map((d) => d.trim().replace(/\\/g, '/').toLowerCase())
    .sort()
    .join('|');
  const sub = album.includeSubfolders !== false ? '1' : '0';
  const pho = album.includePhotos === true ? '1' : '0';
  const vid = album.includeVideos !== false ? '1' : '0';
  return `${dirs}::sub=${sub}::p=${pho}::v=${vid}`;
};

export const serializeVideoToCacheEntry = (v: VideoFile): CachedAlbumMediaEntry | null => {
  if (!v || v.isYouTube) return null;
  const absPath =
    v.absolutePath ||
    (v.file as any)?.__tauriPath ||
    (v.file as any)?.absolutePath ||
    undefined;
  const relPath =
    v.relativePath ||
    (v.file as any)?.relativePath ||
    v.file?.webkitRelativePath ||
    undefined;

  const entry: CachedAlbumMediaEntry = {
    id: v.id,
    name: v.name || v.file?.name || '',
    size: Number.isFinite(v.size) ? v.size : v.file?.size || 0,
    lastModified: Number.isFinite(v.lastModified) ? v.lastModified : v.file?.lastModified || 0,
    startTime: Number.isFinite(v.startTime) ? v.startTime : 0,
    duration: Number.isFinite(v.duration) ? v.duration : 0,
  };

  if (v.originalName) entry.originalName = v.originalName;
  if (v.fps !== undefined) entry.fps = v.fps;
  if (v.refined) entry.refined = true;
  if (absPath) entry.absolutePath = absPath;
  if (relPath) entry.relativePath = relPath;
  if (v.excluded) entry.excluded = true;
  if (v.gpsRefined) entry.gpsRefined = true;
  if (v.gps !== undefined) entry.gps = v.gps;
  if (v.locationName !== undefined) entry.locationName = v.locationName;
  if (v.gpsExtractionVersion !== undefined) entry.gpsExtractionVersion = v.gpsExtractionVersion;
  if (v.cameraModel) entry.cameraModel = v.cameraModel;
  if (v.exposureTime) entry.exposureTime = v.exposureTime;
  if (v.rotation !== undefined) entry.rotation = v.rotation;
  if (v.needsTimeCalibration) entry.needsTimeCalibration = true;
  if (v.timeOffsetHours !== undefined) entry.timeOffsetHours = v.timeOffsetHours;

  if (v.type === 'steam_dash' || v.steamDashFolderPath) {
    entry.type = 'steam_dash';
    entry.steamDashFolderPath = v.steamDashFolderPath;
    entry.steamDashDurationSec = v.steamDashDurationSec;
    entry.steamDashMinChunk = v.steamDashMinChunk;
    entry.steamDashMaxChunk = v.steamDashMaxChunk;
    entry.steamDashChunkCount = v.steamDashChunkCount;
    entry.steamDashHasAudio = v.steamDashHasAudio;
    entry.steamDashAppId = v.steamDashAppId;
    entry.steamDashKind = v.steamDashKind;
    entry.steamDashNominalSegSec = v.steamDashNominalSegSec;
  }

  return entry;
};

export const rehydrateCachedVideos = (entries: CachedAlbumMediaEntry[]): VideoFile[] => {
  const out: VideoFile[] = [];
  rehydrateRange(entries, 0, entries.length, out);
  return out;
};

/**
 * Same result as rehydrateCachedVideos, in short slices so a library with hundreds of thousands
 * of items does not freeze the screen. Stops early (with a partial list) once shouldStop() is true.
 */
export const rehydrateCachedVideosAsync = async (
  entries: CachedAlbumMediaEntry[],
  shouldStop?: () => boolean,
): Promise<VideoFile[]> => {
  const out: VideoFile[] = [];
  const STEP = 500;
  let sliceStart = performance.now();
  for (let i = 0; i < entries.length; i += STEP) {
    rehydrateRange(entries, i, Math.min(entries.length, i + STEP), out);
    if (performance.now() - sliceStart >= 12) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (shouldStop?.()) return out;
      sliceStart = performance.now();
    }
  }
  return out;
};

const rehydrateRange = (
  entries: CachedAlbumMediaEntry[],
  from: number,
  to: number,
  out: VideoFile[],
): void => {
  for (let i = from; i < to; i++) {
    const e = entries[i];
    if (!e || !e.absolutePath) continue;
    const nativeEntry: NativeMediaEntry = {
      path: e.absolutePath,
      relativePath: e.relativePath || e.name,
      name: e.name,
      size: e.size || 0,
      modifiedMs: e.lastModified || 0,
    };
    if (e.type === 'steam_dash' && e.steamDashFolderPath) {
      nativeEntry.entryType = 'steam_dash';
      nativeEntry.steamDashFolder = e.steamDashFolderPath;
      nativeEntry.steamDashDurationSec = e.steamDashDurationSec;
      nativeEntry.steamDashMinChunk = e.steamDashMinChunk;
      nativeEntry.steamDashMaxChunk = e.steamDashMaxChunk;
      nativeEntry.steamDashChunkCount = e.steamDashChunkCount;
      nativeEntry.steamDashHasAudio = e.steamDashHasAudio;
      nativeEntry.steamDashAppId = e.steamDashAppId;
      nativeEntry.steamDashKind = e.steamDashKind;
      nativeEntry.steamDashNominalSegSec = e.steamDashNominalSegSec;
    }

    const fileProxy = createNativeFileProxy(nativeEntry);
    const vf: VideoFile = {
      id: e.id,
      file: fileProxy,
      name: e.name,
      originalName: e.originalName,
      size: e.size || 0,
      lastModified: e.lastModified || 0,
      startTime: e.startTime || 0,
      duration: e.duration || 0,
      fps: e.fps,
      refined: e.refined,
      absolutePath: e.absolutePath,
      relativePath: e.relativePath || e.name,
      excluded: e.excluded,
      gpsRefined: e.gpsRefined,
      gps: e.gps,
      locationName: e.locationName,
      gpsExtractionVersion: e.gpsExtractionVersion,
      cameraModel: e.cameraModel,
      exposureTime: e.exposureTime,
      rotation: e.rotation,
      needsTimeCalibration: e.needsTimeCalibration,
      timeOffsetHours: e.timeOffsetHours,
    };
    if (e.type === 'steam_dash' && e.steamDashFolderPath) {
      vf.type = 'steam_dash';
      vf.steamDashFolderPath = e.steamDashFolderPath;
      vf.steamDashDurationSec = e.steamDashDurationSec;
      vf.steamDashMinChunk = e.steamDashMinChunk;
      vf.steamDashMaxChunk = e.steamDashMaxChunk;
      vf.steamDashChunkCount = e.steamDashChunkCount;
      vf.steamDashHasAudio = e.steamDashHasAudio;
      vf.steamDashAppId = e.steamDashAppId;
      vf.steamDashKind = e.steamDashKind;
      vf.steamDashNominalSegSec = e.steamDashNominalSegSec;
    }
    out.push(vf);
  }
};

/**
 * Loads the permanently persisted album media list from IndexedDB.
 */
export const loadAlbumMediaCache = async (
  albumId: string,
): Promise<CachedAlbumMediaRecord | null> => {
  if (!albumId) return null;
  try {
    const rec = await get<CachedAlbumMediaRecord>(getStoreKey(albumId));
    if (!rec || rec.version !== CACHE_VERSION || !Array.isArray(rec.entries)) {
      return null;
    }
    return rec;
  } catch (err) {
    console.warn('[AlbumMediaCache] Failed to load album cache:', err);
    return null;
  }
};

/**
 * Immediately saves an album's loaded media list & refined metadata permanently to IndexedDB.
 */
export const saveAlbumMediaCacheNow = async (
  album: Album,
  videos: VideoFile[],
  scanStats?: AlbumScanStats,
): Promise<void> => {
  if (!album?.id || album.kind === 'youtube') return;

  const timer = pendingSaveTimers.get(album.id);
  if (timer) {
    clearTimeout(timer);
    pendingSaveTimers.delete(album.id);
  }
  pendingSaveSnapshots.delete(album.id);

  try {
    const entries: CachedAlbumMediaEntry[] = [];
    for (let i = 0; i < videos.length; i++) {
      const serialized = serializeVideoToCacheEntry(videos[i]);
      if (serialized) entries.push(serialized);
    }
    const record: CachedAlbumMediaRecord = {
      version: CACHE_VERSION,
      albumId: album.id,
      dirSignature: getAlbumMediaDirSignature(album),
      includeSubfolders: album.includeSubfolders !== false,
      includePhotos: album.includePhotos === true,
      includeVideos: album.includeVideos !== false,
      savedAt: Date.now(),
      entries,
      scanStats: scanStats || album.scanStats,
    };
    await set(getStoreKey(album.id), record);
  } catch (err) {
    console.warn('[AlbumMediaCache] Failed to save album cache:', err);
  }
};

/**
 * Debounced save used during background metadata refinement (durations, FPS, GPS, etc.)
 * so all completed work persists forever without hammering IndexedDB.
 */
export const scheduleAlbumMediaCacheSave = (
  album: Album | null | undefined,
  videos: VideoFile[],
  scanStats?: AlbumScanStats,
): void => {
  if (!album?.id || album.kind === 'youtube' || videos.length === 0) return;

  pendingSaveSnapshots.set(album.id, { album, videos, scanStats });
  if (pendingSaveTimers.has(album.id)) return;

  const timer = setTimeout(() => {
    pendingSaveTimers.delete(album.id);
    const snap = pendingSaveSnapshots.get(album.id);
    pendingSaveSnapshots.delete(album.id);
    if (snap) {
      void saveAlbumMediaCacheNow(snap.album, snap.videos, snap.scanStats);
    }
  }, SAVE_DEBOUNCE_MS);
  pendingSaveTimers.set(album.id, timer);
};

/**
 * Permanently deletes an album's cached media timeline.
 * ONLY call when the user explicitly deletes the album completely.
 */
export const deleteAlbumMediaCache = async (albumId: string): Promise<void> => {
  const timer = pendingSaveTimers.get(albumId);
  if (timer) {
    clearTimeout(timer);
    pendingSaveTimers.delete(albumId);
  }
  pendingSaveSnapshots.delete(albumId);
  try {
    await del(getStoreKey(albumId));
  } catch (err) {
    console.warn('[AlbumMediaCache] Failed to delete album cache:', err);
  }
};
