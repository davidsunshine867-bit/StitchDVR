import { set, del } from 'idb-keyval';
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
import { getManualGpsOverride } from './gpsManualStore';
import { readStoredList } from './workers/mapDataClient';
import { loadAlbumVideosInBuckets } from './albumMediaCache';
import {
  ThumbnailPrioritization,
  isBackgroundProcessingPaused,
  isMouseMoving,
  isQueuesPausedForUiOrPlayback,
  isUiBusy,
  safeLocalStorage,
} from './utils';

export const ALBUM_GPS_PROGRESS_EVENT = 'stitch-album-gps-progress-updated';
export const RERUN_GPS_INFERENCE_EVENT = 'stitch-gps-inference-rerun-requested';
const GPS_SUMMARY_STORAGE_KEY = 'stitch_album_gps_summaries_v1';
const GPS_ITEMS_IDB_PREFIX = 'stitch_album_gps_items_v1:';

export type GpsItemStatus = 'real' | 'calc' | 'na';

export interface GpsItemRecord {
  s: GpsItemStatus;
  lat?: number;
  lng?: number;
  loc?: string;
}

export interface AlbumGpsSeedInput {
  video: VideoFile;
  coords: GpsCoordinates | null;
  isCalculated?: boolean;
  locationName?: string | null;
}

export interface AlbumGpsSummary {
  albumId: string;
  total: number;
  checked: number;
  realCount: number;
  calcCount?: number;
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

// O(1) cross-album secondary indexes so overlapping albums never re-poll or re-calculate GPS
// Real GPS is kept strictly separate from Calculated GPS so calc anchors never contaminate real calculations.
const globalRealGpsByKey = new Map<string, { coords: GpsCoordinates; loc?: string }>();
const globalRealGpsByIdentity = new Map<string, { coords: GpsCoordinates; loc?: string }>();
const globalCalcGpsByKey = new Map<string, { coords: GpsCoordinates; loc?: string }>();
const globalCalcGpsByIdentity = new Map<string, { coords: GpsCoordinates; loc?: string }>();
const globalNoGpsKeys = new Set<string>();
const globalNoGpsIdentities = new Set<string>();

export function getGpsIdentityKey(v: VideoFile): string | null {
  const normName = (v.name || v.file?.name || '').trim().toLowerCase();
  const sz = Number.isFinite(v.size) && v.size > 0 ? v.size : v.file?.size || 0;
  const lm = Number.isFinite(v.lastModified) && v.lastModified > 0 ? v.lastModified : v.file?.lastModified || 0;
  if (normName && sz > 0 && lm > 0) {
    return `id:${normName}|${sz}|${lm}`;
  }
  return null;
}

function indexGpsRecordGlobally(key: string, rec: GpsItemRecord, idKey?: string | null): void {
  if (rec.s === 'real' && typeof rec.lat === 'number' && typeof rec.lng === 'number') {
    const val = { coords: { lat: rec.lat, lng: rec.lng }, loc: rec.loc };
    globalRealGpsByKey.set(key, val);
    globalCalcGpsByKey.delete(key);
    globalNoGpsKeys.delete(key);
    if (idKey) {
      globalRealGpsByIdentity.set(idKey, val);
      globalCalcGpsByIdentity.delete(idKey);
      globalNoGpsIdentities.delete(idKey);
    }
  } else if (rec.s === 'calc' && typeof rec.lat === 'number' && typeof rec.lng === 'number') {
    const val = { coords: { lat: rec.lat, lng: rec.lng }, loc: rec.loc };
    if (!globalRealGpsByKey.has(key)) {
      globalCalcGpsByKey.set(key, val);
      globalNoGpsKeys.delete(key);
    }
    if (idKey && !globalRealGpsByIdentity.has(idKey)) {
      globalCalcGpsByIdentity.set(idKey, val);
      globalNoGpsIdentities.delete(idKey);
    }
  } else if (rec.s === 'na') {
    if (!globalRealGpsByKey.has(key) && !globalCalcGpsByKey.has(key)) {
      globalNoGpsKeys.add(key);
    }
    if (idKey && !globalRealGpsByIdentity.has(idKey) && !globalCalcGpsByIdentity.has(idKey)) {
      globalNoGpsIdentities.add(idKey);
    }
  }
}

function rebuildGlobalGpsIndexes(): void {
  globalRealGpsByKey.clear();
  globalRealGpsByIdentity.clear();
  globalCalcGpsByKey.clear();
  globalCalcGpsByIdentity.clear();
  globalNoGpsKeys.clear();
  globalNoGpsIdentities.clear();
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
          calcCount: Number.isFinite(s.calcCount) ? s.calcCount : 0,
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

const inFlightIdbWrites = new Set<string>();
const dirtyAfterIdbWrite = new Set<string>();
let idbUnloadHookAttached = false;

/** The whole album is written each time, so a big album is saved less often. */
const getPersistDelayMs = (albumId: string): number => {
  const count = albumSummaries.get(albumId)?.checked ?? 0;
  return count > 100_000 ? 180_000 : count > 50_000 ? 120_000 : count > 5_000 ? 30_000 : 1200;
};

async function persistAlbumItemsNow(albumId: string): Promise<void> {
  if (inFlightIdbWrites.has(albumId)) {
    dirtyAfterIdbWrite.add(albumId);
    return;
  }
  if (!albumItemsLoaded.has(albumId)) await ensureAlbumGpsItemsLoaded(albumId);
  const items = albumItemsMap.get(albumId);
  if (!items) return;
  inFlightIdbWrites.add(albumId);
  try {
    const payload: AlbumGpsItemStore = { version: GPS_STORE_VERSION, items };
    await set(`${GPS_ITEMS_IDB_PREFIX}${albumId}`, payload);
  } catch {
    // ignore storage errors
  } finally {
    inFlightIdbWrites.delete(albumId);
    if (dirtyAfterIdbWrite.has(albumId)) {
      dirtyAfterIdbWrite.delete(albumId);
      scheduleItemsPersist(albumId);
    }
  }
}

function attachIdbFlushHook(): void {
  if (idbUnloadHookAttached || typeof window === 'undefined') return;
  idbUnloadHookAttached = true;
  const flushAllPending = () => {
    for (const [albumId, timer] of pendingIdbWriteTimers) {
      clearTimeout(timer);
      pendingIdbWriteTimers.delete(albumId);
      void persistAlbumItemsNow(albumId);
    }
  };
  window.addEventListener('beforeunload', flushAllPending);
  window.addEventListener('pagehide', flushAllPending);
}

function scheduleItemsPersist(albumId: string): void {
  attachIdbFlushHook();
  if (pendingIdbWriteTimers.has(albumId)) return;
  const timer = setTimeout(() => {
    if (pendingIdbWriteTimers.get(albumId) !== timer) return;
    pendingIdbWriteTimers.delete(albumId);
    void persistAlbumItemsNow(albumId);
  }, getPersistDelayMs(albumId));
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

const albumItemsLoading = new Map<string, Promise<Record<string, GpsItemRecord>>>();

export function ensureAlbumGpsItemsLoaded(albumId: string): Promise<Record<string, GpsItemRecord>> {
  hydrateSummariesSync();
  if (albumItemsLoaded.has(albumId)) {
    return Promise.resolve(albumItemsMap.get(albumId) || {});
  }
  let loading = albumItemsLoading.get(albumId);
  if (!loading) {
    loading = loadAlbumGpsItems(albumId).finally(() => albumItemsLoading.delete(albumId));
    albumItemsLoading.set(albumId, loading);
  }
  return loading;
}

/** Read in buckets: a big album's index in one piece would hold the page up. */
async function loadAlbumGpsItems(albumId: string): Promise<Record<string, GpsItemRecord>> {
  const stored: Record<string, GpsItemRecord> = {};
  const yieldToPage = createPageYielder();
  const read = await readStoredList<[string, GpsItemRecord]>(
    `${GPS_ITEMS_IDB_PREFIX}${albumId}`,
    'items',
    async (bucket) => {
      for (let i = 0; i < bucket.length; i++) {
        stored[bucket[i][0]] = bucket[i][1];
        if (i % 200 === 0) await yieldToPage();
      }
    },
  ).catch(() => null);
  if (read?.version === GPS_STORE_VERSION) {
    let n = 0;
    for (const key in stored) {
      indexGpsRecordGlobally(key, stored[key]);
      if (++n % 200 === 0) await yieldToPage();
    }
    // What was found meanwhile is newer
    const found = albumItemsMap.get(albumId);
    for (const key in found) {
      stored[key] = found[key];
      indexGpsRecordGlobally(key, found[key]);
    }
    albumItemsMap.set(albumId, stored);
  }
  const items = albumItemsMap.get(albumId) || {};
  albumItemsMap.set(albumId, items);
  albumItemsLoaded.add(albumId);
  return items;
}

export function getAlbumGpsRecord(albumId: string, v: VideoFile): GpsItemRecord | null {
  const map = albumItemsMap.get(albumId);
  if (!map) return null;
  const key = getGpsFileKey(v);
  return map[key] || map[v.id] || null;
}

export function getAnyCachedGpsCoordsForVideo(v: VideoFile): { coords: GpsCoordinates; loc?: string } | null {
  const key = getGpsFileKey(v);
  const direct = globalRealGpsByKey.get(key) || globalRealGpsByKey.get(v.id);
  if (direct) return direct;
  const idKey = getGpsIdentityKey(v);
  if (idKey) {
    return globalRealGpsByIdentity.get(idKey) || null;
  }
  return null;
}

export function getAnyCachedCalcGpsForVideo(v: VideoFile): { coords: GpsCoordinates; loc?: string } | null {
  const key = getGpsFileKey(v);
  const direct = globalCalcGpsByKey.get(key) || globalCalcGpsByKey.get(v.id);
  if (direct) return direct;
  const idKey = getGpsIdentityKey(v);
  if (idKey) {
    return globalCalcGpsByIdentity.get(idKey) || null;
  }
  return null;
}

export function getAnyCachedGpsRecordForVideo(v: VideoFile): GpsItemRecord | null {
  const real = getAnyCachedGpsCoordsForVideo(v);
  if (real) {
    return {
      s: 'real',
      lat: real.coords.lat,
      lng: real.coords.lng,
      ...(real.loc ? { loc: real.loc } : {}),
    };
  }
  const calc = getAnyCachedCalcGpsForVideo(v);
  if (calc) {
    return {
      s: 'calc',
      lat: calc.coords.lat,
      lng: calc.coords.lng,
      ...(calc.loc ? { loc: calc.loc } : {}),
    };
  }
  const key = getGpsFileKey(v);
  if (globalNoGpsKeys.has(key) || globalNoGpsKeys.has(v.id)) {
    return { s: 'na' };
  }
  const idKey = getGpsIdentityKey(v);
  if (idKey && globalNoGpsIdentities.has(idKey)) {
    return { s: 'na' };
  }
  return null;
}

export function isVideoExplicitlyMarkedNoGps(v: VideoFile): boolean {
  const key = getGpsFileKey(v);
  const idKey = getGpsIdentityKey(v);
  if (
    globalRealGpsByKey.has(key) ||
    globalRealGpsByKey.has(v.id) ||
    (idKey && globalRealGpsByIdentity.has(idKey))
  ) {
    return false;
  }
  return (
    globalNoGpsKeys.has(key) ||
    globalNoGpsKeys.has(v.id) ||
    Boolean(idKey && globalNoGpsIdentities.has(idKey))
  );
}

export function resolveRealGpsForVideoSync(v: VideoFile): GpsCoordinates | null {
  const manual = getManualGpsOverride(v);
  if (manual) {
    return { lat: manual.lat, lng: manual.lng };
  }
  const det = getCachedMediaDetails(v);
  const direct = getEffectiveGpsCoords(v, det) || normalizeGpsInput(v.gps);
  if (direct) return direct;
  const indexed = getAnyCachedGpsCoordsForVideo(v);
  return indexed ? indexed.coords : null;
}

export function invalidateCalculatedGpsRecords(albumIds?: string[]): number {
  let cleared = 0;
  const targets = albumIds && albumIds.length > 0 ? albumIds : Array.from(albumItemsMap.keys());
  for (const albumId of targets) {
    const map = albumItemsMap.get(albumId);
    if (!map) continue;
    let changed = false;
    for (const key of Object.keys(map)) {
      if (map[key]?.s === 'calc') {
        delete map[key];
        changed = true;
        cleared++;
      }
    }
    if (changed) {
      scheduleItemsPersist(albumId);
      recomputeAlbumSummary(albumId);
    }
  }
  if (!albumIds || albumIds.length === 0) {
    globalCalcGpsByKey.clear();
    globalCalcGpsByIdentity.clear();
  }
  scheduleProgressEmit();
  return cleared;
}

export function requestRerunGpsInference(
  scope: 'current' | 'all' = 'all',
  albumId?: string | null,
): void {
  if (scope === 'current' && albumId) {
    invalidateCalculatedGpsRecords([albumId]);
  } else {
    invalidateCalculatedGpsRecords();
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(RERUN_GPS_INFERENCE_EVENT, {
        detail: { scope, albumId: albumId || null, ts: Date.now() },
      }),
    );
  }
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
  if (!calculatedGpsSettings.enabled) {
    return null;
  }
  const cachedCalc = getAnyCachedCalcGpsForVideo(video);
  if (cachedCalc) {
    return { coords: cachedCalc.coords, isCalculated: true };
  }
  if (candidatePool.length === 0) {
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

  if (!calculatedGpsSettings.enabled) {
    return null;
  }
  const cachedCalc = getAnyCachedCalcGpsForVideo(video);
  if (cachedCalc) {
    return { coords: cachedCalc.coords, isCalculated: true };
  }
  if (candidatePool.length === 0) {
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
      calcCount: 0,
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

/** The records each album's summary was counted from. While they match, one new file needs no recount. */
const countedItems = new Map<string, Record<string, GpsItemRecord>>();

function recomputeAlbumSummary(albumId: string, totalOverride?: number): AlbumGpsSummary {
  const items = albumItemsMap.get(albumId) || {};
  let realCount = 0;
  let calcCount = 0;
  let naCount = 0;
  for (const key in items) {
    const rec = items[key];
    if (rec.s === 'real') realCount++;
    else if (rec.s === 'calc') calcCount++;
    else naCount++;
  }
  countedItems.set(albumId, items);
  return storeAlbumSummary(albumId, realCount, calcCount, naCount, totalOverride);
}

function storeAlbumSummary(
  albumId: string,
  realCount: number,
  calcCount: number,
  naCount: number,
  totalOverride?: number,
): AlbumGpsSummary {
  const checked = realCount + calcCount + naCount;
  const prev = albumSummaries.get(albumId);
  const total = Math.max(checked, totalOverride ?? prev?.total ?? 0);
  const summary: AlbumGpsSummary = {
    albumId,
    total,
    checked,
    realCount,
    calcCount,
    naCount,
    updatedAt: Date.now(),
  };
  albumSummaries.set(albumId, summary);
  scheduleSummarySave();
  scheduleProgressEmit();
  return summary;
}

function rankGpsStatus(s: GpsItemStatus): number {
  if (s === 'real') return 3;
  if (s === 'calc') return 2;
  return 1;
}

export function setAlbumGpsItemRecord(
  albumId: string,
  v: VideoFile,
  coords: GpsCoordinates | null,
  locationName?: string | null,
  albumTotal?: number,
  isCalculated?: boolean,
): void {
  let map = albumItemsMap.get(albumId);
  if (!map) {
    map = {};
    albumItemsMap.set(albumId, map);
  }
  const key = getGpsFileKey(v);
  const idKey = getGpsIdentityKey(v);
  const rec: GpsItemRecord = coords
    ? {
        s: isCalculated ? 'calc' : 'real',
        lat: coords.lat,
        lng: coords.lng,
        ...(locationName ? { loc: locationName } : {}),
      }
    : { s: 'na' };

  const existing = map[key];
  if (!existing || rankGpsStatus(rec.s) >= rankGpsStatus(existing.s)) {
    map[key] = rec;
    indexGpsRecordGlobally(key, rec, idKey);
  }
  const added = map[key];

  // Only mutate video.gps for genuine embedded/polled REAL coordinates
  if (coords && !isCalculated) {
    v.gps = coords;
    if (locationName && !v.locationName) v.locationName = locationName;
    v.gpsRefined = true;
  }

  scheduleItemsPersist(albumId);
  const summary = albumSummaries.get(albumId);
  if (!summary || countedItems.get(albumId) !== map) {
    recomputeAlbumSummary(albumId, albumTotal);
    return;
  }
  const change = (status: GpsItemStatus) =>
    (added.s === status ? 1 : 0) - (existing?.s === status ? 1 : 0);
  storeAlbumSummary(
    albumId,
    summary.realCount + change('real'),
    summary.calcCount + change('calc'),
    summary.naCount + change('na'),
    albumTotal,
  );
}

/**
 * Bulk-seed GPS records into an album in a single O(N) pass (one IDB persist, one summary update).
 * Ideal when creating a Map View Album from already-plotted map pins so GPS shows N/N instantaneously.
 */
export function seedAlbumGpsRecordsBulk(
  albumId: string,
  seeds: AlbumGpsSeedInput[],
  albumTotal?: number,
): AlbumGpsSummary {
  hydrateSummariesSync();
  let map = albumItemsMap.get(albumId);
  if (!map) {
    map = {};
    albumItemsMap.set(albumId, map);
  }
  albumItemsLoaded.add(albumId);

  let changed = false;
  for (let i = 0; i < seeds.length; i++) {
    const entry = seeds[i];
    const v = entry.video;
    if (!v) continue;
    const key = getGpsFileKey(v);
    const idKey = getGpsIdentityKey(v);
    const rec: GpsItemRecord = entry.coords
      ? {
          s: entry.isCalculated ? 'calc' : 'real',
          lat: entry.coords.lat,
          lng: entry.coords.lng,
          ...(entry.locationName ? { loc: entry.locationName } : {}),
        }
      : { s: 'na' };

    const existing = map[key];
    if (!existing || rankGpsStatus(rec.s) > rankGpsStatus(existing.s) || (!existing.loc && rec.loc)) {
      map[key] = rec;
      changed = true;
    }
    indexGpsRecordGlobally(key, rec, idKey);

    if (entry.coords && !entry.isCalculated) {
      v.gps = entry.coords;
      if (entry.locationName && !v.locationName) v.locationName = entry.locationName;
      v.gpsRefined = true;
    }
  }

  if (changed) {
    scheduleItemsPersist(albumId);
  }
  return recomputeAlbumSummary(albumId, albumTotal ?? seeds.length);
}

/**
 * Fast O(N) cross-album deduplication sweep. Copies any already-known Real, Calculated, or N/A
 * GPS results from RAM, mediaDetailsCache, or any other loaded album without touching disk.
 */
/** Lets the page paint and respond during a long sweep: await it every few hundred items. */
function createPageYielder(sliceMs = 8): () => Promise<void> | undefined {
  let sliceStart = performance.now();
  return () => {
    if (performance.now() - sliceStart < sliceMs) return undefined;
    return new Promise((resolve) =>
      setTimeout(() => {
        sliceStart = performance.now();
        resolve();
      }, 0),
    );
  };
}

export async function reconcileAlbumGpsFromGlobalIndex(
  albumId: string,
  videos: VideoFile[],
  albumTotal?: number,
): Promise<number> {
  if (!videos || videos.length === 0) return 0;
  let map = albumItemsMap.get(albumId);
  if (!map) {
    map = {};
    albumItemsMap.set(albumId, map);
  }

  let resolvedCount = 0;
  const yieldToPage = createPageYielder();
  for (let i = 0; i < videos.length; i++) {
    if (i % 200 === 0) {
      await yieldToPage();
      // Album deleted or reloaded meanwhile
      if (albumItemsMap.get(albumId) !== map) return resolvedCount;
      countedItems.delete(albumId);
    }
    const v = videos[i];
    if (!v) continue;
    const key = getGpsFileKey(v);
    const idKey = getGpsIdentityKey(v);
    const existing = map[key];

    // If already confirmed real, just ensure identity index is warm
    if (existing && existing.s === 'real') {
      indexGpsRecordGlobally(key, existing, idKey);
      continue;
    }

    // 1. Check RAM / mediaDetailsCache for real coords
    const det = getCachedMediaDetails(v);
    const knownReal = getEffectiveGpsCoords(v, det) || normalizeGpsInput(v.gps);
    if (knownReal) {
      const loc = v.locationName || reverseGeocodeCoords(knownReal).label;
      const rec: GpsItemRecord = {
        s: 'real',
        lat: knownReal.lat,
        lng: knownReal.lng,
        ...(loc ? { loc } : {}),
      };
      map[key] = rec;
      indexGpsRecordGlobally(key, rec, idKey);
      v.gps = knownReal;
      if (loc && !v.locationName) v.locationName = loc;
      v.gpsRefined = true;
      resolvedCount++;
      continue;
    }

    // 2. Check global cross-album index (real > calc > na) by path key OR canonical identity
    const globalRec = getAnyCachedGpsRecordForVideo(v);
    if (globalRec) {
      if (!existing || rankGpsStatus(globalRec.s) > rankGpsStatus(existing.s)) {
        map[key] = globalRec;
        indexGpsRecordGlobally(key, globalRec, idKey);
        if (globalRec.s === 'real' && typeof globalRec.lat === 'number' && typeof globalRec.lng === 'number') {
          v.gps = { lat: globalRec.lat, lng: globalRec.lng };
          if (globalRec.loc && !v.locationName) v.locationName = globalRec.loc;
          v.gpsRefined = true;
        }
        resolvedCount++;
      }
      continue;
    }

    // Keep existing 'calc' or 'na' indexed by identity too
    if (existing) {
      indexGpsRecordGlobally(key, existing, idKey);
    }
  }

  if (resolvedCount > 0) {
    countedItems.delete(albumId);
    scheduleItemsPersist(albumId);
    recomputeAlbumSummary(albumId, albumTotal ?? videos.length);
  }
  return resolvedCount;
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
    calcCount: prev?.calcCount || 0,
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

/** The scan reads every file, often from the drive that a video or a scrub bar preview needs. */
const shouldScanWait = (): boolean =>
  isBackgroundProcessingPaused() ||
  isQueuesPausedForUiOrPlayback() ||
  isUiBusy() ||
  isMouseMoving(1500) ||
  ThumbnailPrioritization.isPlaying ||
  ThumbnailPrioritization.isFullscreenPriorityActive;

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
        if (shouldScanWait()) {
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

        // Ensure all persisted album GPS stores are hydrated once so cross-album dedupe covers every album
        for (const alb of albums) {
          if (workerStopRequested) break;
          if (!albumItemsLoaded.has(alb.id)) {
            await ensureAlbumGpsItemsLoaded(alb.id);
          }
        }
        if (workerStopRequested) break;

        let didWork = false;

        for (const album of ordered) {
          if (workerStopRequested) break;
          const isMapCol =
            (!isYouTubeAlbum(album) && Boolean(album.isMapCollection)) ||
            !album.directories ||
            album.directories.length === 0;

          const itemsMap = await ensureAlbumGpsItemsLoaded(album.id);
          let vids = currentVideosProvider?.(album) || [];

          if (vids.length === 0) {
            const yieldToPage = createPageYielder();
            const stored = await loadAlbumVideosInBuckets(album.id, { tick: yieldToPage });
            vids = stored?.videos ?? [];
          }

          if (vids.length === 0) continue;

          const total = vids.length;

          // Instant zero-disk cross-album reconciliation sweep first!
          // Copies any already-polled Real, Calculated, or N/A records from other albums in O(N).
          await reconcileAlbumGpsFromGlobalIndex(album.id, vids, total);

          // Build remaining unchecked queue (only truly never-seen files ever touch disk!)
          const unchecked: VideoFile[] = [];
          const yieldToPage = createPageYielder();
          for (let i = 0; i < total; i++) {
            if (i % 200 === 0) await yieldToPage();
            const v = vids[i];
            const key = getGpsFileKey(v);
            if (!itemsMap[key]) {
              unchecked.push(v);
            }
          }

          // Recompute summary if total drifted or album is now fully reconciled
          const prevSum = getAlbumGpsSummary(album.id);
          if (prevSum.total !== total || (unchecked.length === 0 && prevSum.checked < total)) {
            recomputeAlbumSummary(album.id, total);
          }

          // Map Collection albums reuse GPS purely from the global cache — never hit disk
          if (isMapCol || unchecked.length === 0) continue;

          didWork = true;
          activeScanAlbumId = album.id;
          scheduleProgressEmit();

          // Process the unchecked list in a single pass per album instead of rescanning the full album every 400 items.
          // Yield regularly and pause cleanly whenever the user interacts or plays media.
          const MAX_ITEMS_BEFORE_REORDER = 1600;
          let processedInPass = 0;
          for (let ui = 0; ui < unchecked.length; ui++) {
            if (workerStopRequested || shouldScanWait()) break;
            const v = unchecked[ui];

            // Fast path 1: already has coords in RAM or mediaDetailsCache
            const det = getCachedMediaDetails(v);
            const knownCoords = getEffectiveGpsCoords(v, det) || normalizeGpsInput(v.gps);
            if (knownCoords) {
              const loc = v.locationName || reverseGeocodeCoords(knownCoords).label;
              setAlbumGpsItemRecord(album.id, v, knownCoords, loc, total, false);
              processedInPass++;
              if ((processedInPass & 63) === 0) await new Promise((r) => setTimeout(r, 0));
              if (processedInPass >= MAX_ITEMS_BEFORE_REORDER) break;
              continue;
            }

            // Fast path 2: already checked under ANY other album (Real, Calculated, OR N/A)!
            const sharedAny = getAnyCachedGpsRecordForVideo(v);
            if (sharedAny) {
              if (sharedAny.s === 'real' && typeof sharedAny.lat === 'number' && typeof sharedAny.lng === 'number') {
                setAlbumGpsItemRecord(album.id, v, { lat: sharedAny.lat, lng: sharedAny.lng }, sharedAny.loc, total, false);
              } else if (sharedAny.s === 'calc' && typeof sharedAny.lat === 'number' && typeof sharedAny.lng === 'number') {
                setAlbumGpsItemRecord(album.id, v, { lat: sharedAny.lat, lng: sharedAny.lng }, sharedAny.loc, total, true);
              } else {
                setAlbumGpsItemRecord(album.id, v, null, null, total);
              }
              processedInPass++;
              if ((processedInPass & 63) === 0) await new Promise((r) => setTimeout(r, 0));
              if (processedInPass >= MAX_ITEMS_BEFORE_REORDER) break;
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
            setAlbumGpsItemRecord(album.id, v, extractedCoords, extractedLoc, total, false);
            processedInPass++;

            // Yield gently to main thread so scrolling and playback never stutter
            await new Promise((r) => setTimeout(r, 8));
            if (processedInPass >= MAX_ITEMS_BEFORE_REORDER) break;
          }

          if (didWork) {
            // Break out of album loop after one pass to re-check priorities/pause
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
