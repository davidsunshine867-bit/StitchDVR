import { get, set, del } from 'idb-keyval';
import { Album, VideoFile, isYouTubeAlbum } from './types';
import {
  CalculatedGpsSettings,
  GpsCoordinates,
  computeCalculatedGpsForItem,
  computeCalculatedGpsForItemAsync,
  extractRealMediaGps,
  normalizeGpsInput,
  reverseGeocodeCoords,
} from './gpsUtils';
import { getCachedMediaDetails, getEffectiveGpsCoords } from './mediaDetailsCache';
import { loadAlbumMediaCache, rehydrateCachedVideosAsync } from './albumMediaCache';
import {
  ThumbnailPrioritization,
  isBackgroundProcessingPaused,
  isQueuesPausedForUiOrPlayback,
  isUiBusy,
  safeLocalStorage,
} from './utils';

export const ALBUM_GPS_PROGRESS_EVENT = 'stitch-album-gps-progress-updated';
const GPS_SUMMARY_STORAGE_KEY = 'stitch_album_gps_summaries_v1';
const GPS_ITEMS_IDB_PREFIX = 'stitch_album_gps_items_v1:';

export type GpsItemStatus = 'real' | 'na';

export interface GpsItemRecord {
  s: GpsItemStatus;
  lat?: number;
  lng?: number;
  loc?: string;
}

export interface AlbumGpsSummary {
  albumId: string;
  total: number;
  checked: number;
  realCount: number;
  naCount: number;
  updatedAt: number;
}

interface AlbumGpsItemStore {
  version: number;
  items: Record<string, GpsItemRecord>;
}

const GPS_STORE_VERSION = 1;

// In-memory fast caches
const albumItemsMap = new Map<string, Record<string, GpsItemRecord>>();
const albumItemsLoaded = new Set<string>();
const albumSummaries = new Map<string, AlbumGpsSummary>();
const pendingIdbWriteTimers = new Map<string, ReturnType<typeof setTimeout>>();

// O(1) cross-album secondary indexes so checking 350k+ items doesn't loop all albums repeatedly
const globalRealGpsByKey = new Map<string, { coords: GpsCoordinates; loc?: string }>();
const globalNoGpsKeys = new Set<string>();

function indexGpsRecordGlobally(key: string, rec: GpsItemRecord): void {
  if (rec.s === 'real' && typeof rec.lat === 'number' && typeof rec.lng === 'number') {
    globalRealGpsByKey.set(key, { coords: { lat: rec.lat, lng: rec.lng }, loc: rec.loc });
    globalNoGpsKeys.delete(key);
  } else if (rec.s === 'na' && !globalRealGpsByKey.has(key)) {
    globalNoGpsKeys.add(key);
  }
}

function rebuildGlobalGpsIndexes(): void {
  globalRealGpsByKey.clear();
  globalNoGpsKeys.clear();
  for (const [, map] of albumItemsMap) {
    for (const key in map) {
      indexGpsRecordGlobally(key, map[key]);
    }
  }
}

let summariesHydrated = false;
let emitTimer: ReturnType<typeof setTimeout> | null = null;
let summarySaveTimer: ReturnType<typeof setTimeout> | null = null;

function hydrateSummariesSync(): void {
  if (summariesHydrated) return;
  summariesHydrated = true;
  try {
    const raw = safeLocalStorage.getItem(GPS_SUMMARY_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, AlbumGpsSummary>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [albumId, s] of Object.entries(parsed)) {
      if (s && typeof s.checked === 'number') {
        albumSummaries.set(albumId, {
          albumId,
          total: Number.isFinite(s.total) ? s.total : 0,
          checked: Number.isFinite(s.checked) ? s.checked : 0,
          realCount: Number.isFinite(s.realCount) ? s.realCount : 0,
          naCount: Number.isFinite(s.naCount) ? s.naCount : 0,
          updatedAt: Number.isFinite(s.updatedAt) ? s.updatedAt : 0,
        });
      }
    }
  } catch {
    // ignore storage errors
  }
}

function scheduleSummarySave(): void {
  if (summarySaveTimer) return;
  summarySaveTimer = setTimeout(() => {
    summarySaveTimer = null;
    try {
      const obj: Record<string, AlbumGpsSummary> = {};
      albumSummaries.forEach((v, k) => {
        obj[k] = v;
      });
      safeLocalStorage.setItem(GPS_SUMMARY_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // ignore storage errors
    }
  }, 400);
}

function scheduleProgressEmit(): void {
  if (emitTimer) return;
  emitTimer = setTimeout(() => {
    emitTimer = null;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(ALBUM_GPS_PROGRESS_EVENT));
    }
  }, 1500);
}

function scheduleItemsPersist(albumId: string): void {
  if (pendingIdbWriteTimers.has(albumId)) return;
  const timer = setTimeout(() => {
    pendingIdbWriteTimers.delete(albumId);
    const items = albumItemsMap.get(albumId);
    if (!items) return;
    const payload: AlbumGpsItemStore = { version: GPS_STORE_VERSION, items };
    void set(`${GPS_ITEMS_IDB_PREFIX}${albumId}`, payload).catch(() => {});
  }, 1200);
  pendingIdbWriteTimers.set(albumId, timer);
}

export function getGpsFileKey(v: VideoFile): string {
  const abs =
    v.absolutePath ||
    (v.file as any)?.__tauriPath ||
    (v.file as any)?.absolutePath ||
    '';
  if (abs) return abs.replace(/\\/g, '/').toLowerCase();
  const rel = v.relativePath || v.file?.webkitRelativePath || '';
  if (rel) return `${rel.replace(/\\/g, '/').toLowerCase()}::${v.size || 0}`;
  return v.id;
}

export async function ensureAlbumGpsItemsLoaded(albumId: string): Promise<Record<string, GpsItemRecord>> {
  hydrateSummariesSync();
  if (albumItemsLoaded.has(albumId)) {
    return albumItemsMap.get(albumId) || {};
  }
  albumItemsLoaded.add(albumId);
  try {
    const rec = await get<AlbumGpsItemStore>(`${GPS_ITEMS_IDB_PREFIX}${albumId}`);
    if (rec && rec.version === GPS_STORE_VERSION && rec.items && typeof rec.items === 'object') {
      const existing = albumItemsMap.get(albumId) || {};
      const merged = { ...rec.items, ...existing };
      albumItemsMap.set(albumId, merged);
      for (const key in merged) {
        indexGpsRecordGlobally(key, merged[key]);
      }
      return merged;
    }
  } catch {
    // ignore read errors
  }
  const existing = albumItemsMap.get(albumId) || {};
  albumItemsMap.set(albumId, existing);
  return existing;
}

export function getAlbumGpsRecord(albumId: string, v: VideoFile): GpsItemRecord | null {
  const map = albumItemsMap.get(albumId);
  if (!map) return null;
  const key = getGpsFileKey(v);
  return map[key] || map[v.id] || null;
}

export function getAnyCachedGpsCoordsForVideo(v: VideoFile): { coords: GpsCoordinates; loc?: string } | null {
  const key = getGpsFileKey(v);
  return globalRealGpsByKey.get(key) || globalRealGpsByKey.get(v.id) || null;
}

export function isVideoExplicitlyMarkedNoGps(v: VideoFile): boolean {
  const key = getGpsFileKey(v);
  if (globalRealGpsByKey.has(key) || globalRealGpsByKey.has(v.id)) {
    return false;
  }
  return globalNoGpsKeys.has(key) || globalNoGpsKeys.has(v.id);
}

export function resolveRealGpsForVideoSync(v: VideoFile): GpsCoordinates | null {
  const det = getCachedMediaDetails(v);
  const direct = getEffectiveGpsCoords(v, det) || normalizeGpsInput(v.gps);
  if (direct) return direct;
  const indexed = getAnyCachedGpsCoordsForVideo(v);
  return indexed ? indexed.coords : null;
}

export function resolveVideoGpsForMap(
  video: VideoFile | null | undefined,
  candidatePool: VideoFile[],
  calculatedGpsSettings: CalculatedGpsSettings,
): { coords: GpsCoordinates; isCalculated: boolean } | null {
  if (!video) return null;
  const real = resolveRealGpsForVideoSync(video);
  if (real) {
    return { coords: real, isCalculated: false };
  }
  if (!calculatedGpsSettings.enabled || candidatePool.length === 0) {
    return null;
  }
  const match = computeCalculatedGpsForItem(
    video,
    candidatePool,
    calculatedGpsSettings,
    (it) => resolveRealGpsForVideoSync(it as VideoFile),
  );
  if (match) {
    return { coords: match.coords, isCalculated: true };
  }
  return null;
}

export async function resolveVideoGpsForMapAsync(
  video: VideoFile | null | undefined,
  candidatePool: VideoFile[],
  calculatedGpsSettings: CalculatedGpsSettings,
  albumId?: string | null,
): Promise<{ coords: GpsCoordinates; isCalculated: boolean } | null> {
  if (!video) return null;
  if (albumId) {
    await ensureAlbumGpsItemsLoaded(albumId);
  }
  const realSync = resolveRealGpsForVideoSync(video);
  if (realSync) {
    return { coords: realSync, isCalculated: false };
  }

  // Try extracting embedded real GPS on demand if not already known NA
  const absPath =
    video.absolutePath ||
    (video.file as any)?.__tauriPath ||
    (video.file as any)?.absolutePath ||
    '';
  if ((video.file || absPath) && !isVideoExplicitlyMarkedNoGps(video)) {
    try {
      const res = await extractRealMediaGps(video.file, absPath);
      if (res.gps) {
        video.gps = res.gps;
        if (res.locationName && !video.locationName) {
          video.locationName = res.locationName;
        }
        return { coords: res.gps, isCalculated: false };
      }
    } catch {
      // fall through to calculated GPS
    }
  }

  if (!calculatedGpsSettings.enabled || candidatePool.length === 0) {
    return null;
  }
  const match = await computeCalculatedGpsForItemAsync(
    video,
    candidatePool,
    calculatedGpsSettings,
    (it) => resolveRealGpsForVideoSync(it as VideoFile),
  );
  if (match) {
    return { coords: match.coords, isCalculated: true };
  }
  return null;
}

export function getAlbumGpsSummary(albumId: string): AlbumGpsSummary {
  hydrateSummariesSync();
  return (
    albumSummaries.get(albumId) || {
      albumId,
      total: 0,
      checked: 0,
      realCount: 0,
      naCount: 0,
      updatedAt: 0,
    }
  );
}

export function getAllAlbumGpsSummaries(): Record<string, AlbumGpsSummary> {
  hydrateSummariesSync();
  const out: Record<string, AlbumGpsSummary> = {};
  albumSummaries.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

function recomputeAlbumSummary(albumId: string, totalOverride?: number): AlbumGpsSummary {
  const items = albumItemsMap.get(albumId) || {};
  let realCount = 0;
  let naCount = 0;
  for (const key in items) {
    const rec = items[key];
    if (rec.s === 'real') realCount++;
    else naCount++;
  }
  const checked = realCount + naCount;
  const prev = albumSummaries.get(albumId);
  const total = Math.max(checked, totalOverride ?? prev?.total ?? 0);
  const summary: AlbumGpsSummary = {
    albumId,
    total,
    checked,
    realCount,
    naCount,
    updatedAt: Date.now(),
  };
  albumSummaries.set(albumId, summary);
  scheduleSummarySave();
  scheduleProgressEmit();
  return summary;
}

export function setAlbumGpsItemRecord(
  albumId: string,
  v: VideoFile,
  coords: GpsCoordinates | null,
  locationName?: string | null,
  albumTotal?: number,
): void {
  let map = albumItemsMap.get(albumId);
  if (!map) {
    map = {};
    albumItemsMap.set(albumId, map);
  }
  const key = getGpsFileKey(v);
  const rec: GpsItemRecord = coords
    ? {
        s: 'real',
        lat: coords.lat,
        lng: coords.lng,
        ...(locationName ? { loc: locationName } : {}),
      }
    : { s: 'na' };
  map[key] = rec;
  indexGpsRecordGlobally(key, rec);

  if (coords) {
    v.gps = coords;
    if (locationName && !v.locationName) v.locationName = locationName;
    v.gpsRefined = true;
  }

  scheduleItemsPersist(albumId);
  recomputeAlbumSummary(albumId, albumTotal);
}

export function syncAlbumGpsTotal(albumId: string, total: number): void {
  hydrateSummariesSync();
  const prev = albumSummaries.get(albumId);
  const safeTotal = Math.max(0, Math.floor(total));
  if (prev && prev.total === safeTotal) return;
  const next: AlbumGpsSummary = {
    albumId,
    total: safeTotal,
    checked: Math.min(prev?.checked || 0, safeTotal),
    realCount: prev?.realCount || 0,
    naCount: prev?.naCount || 0,
    updatedAt: prev?.updatedAt || 0,
  };
  if ((prev?.checked || 0) > safeTotal && albumItemsMap.has(albumId)) {
    next.checked = prev!.checked;
    next.total = Math.max(safeTotal, prev!.checked);
  }
  albumSummaries.set(albumId, next);
  scheduleSummarySave();
  scheduleProgressEmit();
}

export async function deleteAlbumGpsData(albumId: string): Promise<void> {
  const timer = pendingIdbWriteTimers.get(albumId);
  if (timer) {
    clearTimeout(timer);
    pendingIdbWriteTimers.delete(albumId);
  }
  albumItemsMap.delete(albumId);
  albumItemsLoaded.delete(albumId);
  albumSummaries.delete(albumId);
  rebuildGlobalGpsIndexes();
  scheduleSummarySave();
  scheduleProgressEmit();
  try {
    await del(`${GPS_ITEMS_IDB_PREFIX}${albumId}`);
  } catch {
    // ignore delete errors
  }
}

// ============================================================================
// Single Background GPS Worker across all albums
// ============================================================================

let workerRunning = false;
let workerStopRequested = false;
let activeScanAlbumId: string | null = null;
let currentAlbumListProvider: (() => Album[]) | null = null;
let currentVideosProvider: ((album: Album) => VideoFile[]) | null = null;

export function getActiveGpsScanAlbumId(): string | null {
  return activeScanAlbumId;
}

export function stopBackgroundGpsScanner(): void {
  workerStopRequested = true;
}

export function startBackgroundGpsScanner(
  getAlbums: () => Album[],
  getVideosForAlbum: (album: Album) => VideoFile[],
  options?: { prioritizedAlbumIds?: string[] },
): void {
  currentAlbumListProvider = getAlbums;
  currentVideosProvider = getVideosForAlbum;
  workerStopRequested = false;

  if (workerRunning) return;
  workerRunning = true;

  void (async () => {
    const priorityIds = new Set(options?.prioritizedAlbumIds || []);
    try {
      while (!workerStopRequested) {
        if (
          isBackgroundProcessingPaused() ||
          isQueuesPausedForUiOrPlayback() ||
          isUiBusy() ||
          ThumbnailPrioritization.isFullscreenPriorityActive
        ) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }

        const albums = (currentAlbumListProvider?.() || []).filter((a) => !isYouTubeAlbum(a));
        if (albums.length === 0) break;

        // Prioritize requested albums first, then partially-scanned, then unscanned
        const ordered = [...albums].sort((a, b) => {
          const pa = priorityIds.has(a.id) ? 0 : 1;
          const pb = priorityIds.has(b.id) ? 0 : 1;
          if (pa !== pb) return pa - pb;
          const sa = getAlbumGpsSummary(a.id);
          const sb = getAlbumGpsSummary(b.id);
          const aDone = sa.total > 0 && sa.checked >= sa.total;
          const bDone = sb.total > 0 && sb.checked >= sb.total;
          if (aDone !== bDone) return aDone ? 1 : -1;
          return 0;
        });

        let didWork = false;

        for (const album of ordered) {
          if (workerStopRequested) break;
          if (!album.directories || album.directories.length === 0) continue;

          const itemsMap = await ensureAlbumGpsItemsLoaded(album.id);
          let vids = currentVideosProvider?.(album) || [];

          if (vids.length === 0) {
            const cachedRec = await loadAlbumMediaCache(album.id);
            if (cachedRec && cachedRec.entries.length > 0) {
              vids = await rehydrateCachedVideosAsync(cachedRec.entries, () => workerStopRequested);
              if (workerStopRequested) break;
            }
          }

          if (vids.length === 0) continue;

          const total = vids.length;
          // Build unchecked queue quickly
          const unchecked: VideoFile[] = [];
          for (let i = 0; i < total; i++) {
            const v = vids[i];
            const key = getGpsFileKey(v);
            if (!itemsMap[key]) {
              unchecked.push(v);
            }
          }

          // Recompute summary if total drifted or first time loaded
          const prevSum = getAlbumGpsSummary(album.id);
          if (prevSum.total !== total || (unchecked.length === 0 && prevSum.checked < total)) {
            recomputeAlbumSummary(album.id, total);
          }

          if (unchecked.length === 0) continue;

          didWork = true;
          activeScanAlbumId = album.id;
          scheduleProgressEmit();

          // Process in gentle micro-batches so UI & scrolling stay 60fps
          const BATCH_LIMIT = 40;
          let processedInBatch = 0;
          for (const v of unchecked) {
            if (workerStopRequested) break;
            if (
              isBackgroundProcessingPaused() ||
              isQueuesPausedForUiOrPlayback() ||
              isUiBusy() ||
              ThumbnailPrioritization.isFullscreenPriorityActive
            ) {
              break;
            }

            // Fast path 1: already has coords in RAM or mediaDetailsCache
            const det = getCachedMediaDetails(v);
            const knownCoords = getEffectiveGpsCoords(v, det) || normalizeGpsInput(v.gps);
            if (knownCoords) {
              const loc = v.locationName || reverseGeocodeCoords(knownCoords).label;
              setAlbumGpsItemRecord(album.id, v, knownCoords, loc, total);
              processedInBatch++;
              if (processedInBatch >= BATCH_LIMIT) break;
              continue;
            }

            // Fast path 2: already checked under another album!
            const sharedRec = getAnyCachedGpsCoordsForVideo(v);
            if (sharedRec) {
              setAlbumGpsItemRecord(album.id, v, sharedRec.coords, sharedRec.loc, total);
              processedInBatch++;
              if (processedInBatch >= BATCH_LIMIT) break;
              continue;
            }

            // Real extraction from file header/tail or native Tauri backend
            const absPath =
              v.absolutePath ||
              (v.file as any)?.__tauriPath ||
              (v.file as any)?.absolutePath ||
              '';
            let extractedCoords: GpsCoordinates | null = null;
            let extractedLoc: string | null = null;
            if (v.file || absPath) {
              try {
                const res = await extractRealMediaGps(v.file, absPath);
                if (res.gps) {
                  extractedCoords = res.gps;
                  extractedLoc = res.locationName || reverseGeocodeCoords(res.gps).label;
                }
              } catch {
                extractedCoords = null;
              }
            }

            // Mark checked either way (real coordinates OR 'na') so X/Y completes cleanly
            setAlbumGpsItemRecord(album.id, v, extractedCoords, extractedLoc, total);
            processedInBatch++;

            // Yield gently to main thread so scrolling and playback never stutter
            await new Promise((r) => setTimeout(r, ThumbnailPrioritization.isPlaying ? 45 : 8));
            if (processedInBatch >= BATCH_LIMIT) break;
          }

          if (didWork) {
            // Break out of album loop after one micro-batch to re-check priorities/pause
            break;
          }
        }

        activeScanAlbumId = null;
        if (!didWork) {
          scheduleProgressEmit();
          // Everything currently loaded/cached is checked — idle cleanly
          break;
        }
        await new Promise((r) => setTimeout(r, 120));
      }
    } finally {
      activeScanAlbumId = null;
      workerRunning = false;
      scheduleProgressEmit();
    }
  })();
}
