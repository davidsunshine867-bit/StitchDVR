import { useEffect, useSyncExternalStore } from "react";
import { getAlbumMediaSavedTimes, loadAlbumVideosInBuckets } from "../albumMediaCache";
import type { FilterSelectionItem } from "../components/FilterSelectionModal";
import type { MapBuildProgressState } from "../components/MapBuildingOverlay";
import {
  RERUN_GPS_INFERENCE_EVENT,
  ensureAlbumGpsItemsLoaded,
  getAlbumGpsRecord,
  getAlbumGpsSummary,
  getAnyCachedGpsCoordsForVideo,
  getAnyCachedGpsRecordForVideo,
  startBackgroundGpsScanner,
} from "../gpsIndexStore";
import {
  type CalculatedGpsSettings,
  type GpsCoordinates,
  computeCalculatedGpsLookupAsync,
  formatGpsForGoogleMaps,
  getItemFolderPath,
  reverseGeocodeCoords,
} from "../gpsUtils";
import {
  MANUAL_GPS_OVERRIDES_UPDATED_EVENT,
  getAllManualGpsOverrides,
  getManualGpsOverride,
} from "../gpsManualStore";
import {
  AI_GPS_UPDATED_EVENT,
  getAiGpsForVideo,
  getAllAiGpsFolderRecords,
  hydrateAiGpsStore,
} from "../aiGpsStore";
import { getCachedMediaDetails, getEffectiveGpsCoords } from "../mediaDetailsCache";
import type { Album, VideoFile } from "../types";
import {
  ThumbnailPrioritization,
  compileAlbumEntryMatcher,
  doesVideoMatchCompiledEntries,
  isMouseMoving,
  isPhoto,
  isUiBusy,
  isViewTransitionBusy,
  setMapWorkBusy,
} from "../utils";
import { type WorkerMapPoints, uploadMapDatasetToWorker } from "../workers/mediaQueryClient";
import { MapMediaPool, type MapPoolEntry, getMapBuildSignature } from "./mapMediaPool";
import { loadMapSnapshot, saveMapSnapshot } from "./mapSnapshot";
import {
  type BuiltMapDataset,
  EMPTY_BUILT_MAP_DATASET,
  type PlottedMediaPoint,
  getNormalizedCityKey,
} from "./mapTypes";
import {
  BERMUDA_TRIANGLE_GEO,
  placeUnassignedInBermudaTriangle,
} from "./bermudaTriangle";
import { ensureOfflineCitiesLoaded } from "./offlineMapData";
import { type SlicePace, type TimeSlicer, createTimeSlicer, sortInSlices } from "./timeSlicer";

/**
 * Everything the map shows, kept for as long as the program runs. It does not belong to the Map view, so
 * leaving the view never throws work away.
 *
 * The map opens with what is known: the data in memory, or else the copy saved last time. Changes are
 * then worked in quietly, in small slices that wait for clicks, scrubbing and playback. Only a map
 * without any data shows the building screen.
 */

export interface MapDataSources {
  /** Without YouTube albums. */
  albums: Album[];
  /** The videos of the open album, which can be newer than its saved list. */
  videos: VideoFile[];
  /** Lists that the program already holds in memory. */
  albumVideos: Record<string, VideoFile[]> | undefined;
  calc: CalculatedGpsSettings;
}

interface BuildRun {
  aborted: boolean;
  signature: string;
  revision: number;
}

/** The first refresh after opening the map lets thumbnails and the first clicks go ahead. */
const QUIET_START_MS = 2500;
/** The GPS scan finds locations all the time: put them on the map at most this often. */
const GPS_UPDATE_EVERY_MS = 3 * 60_000;

let data: BuiltMapDataset | null = null;
let dataSignature = "";
let dataRevision = -1;
let dataRealCount = 0;
let lastBuiltAt = 0;
let revision = 0;
let datasetVersion = 0;
let isSnapshotTried = false;
let isMapOpen = false;
/** Somebody looks at a loading screen that waits for this data. */
let isAwaited = false;
let run: BuildRun | null = null;
let sources: MapDataSources | null = null;
let progress: MapBuildProgressState | null = null;
/** 0 to 100 while a map that is already on screen is brought up to date. */
let refreshPercent: number | null = null;
/** Album lists read for the map. The GPS scan uses them too. */
const loadedAlbums = new Map<string, VideoFile[]>();

const listeners = new Set<() => void>();
const notify = (): void => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useMapDataset = (): BuiltMapDataset =>
  useSyncExternalStore(subscribe, () => data ?? EMPTY_BUILT_MAP_DATASET);
/** Building with nothing to show yet. */
export const useIsFirstMapBuild = (): boolean =>
  useSyncExternalStore(subscribe, () => run !== null && data === null);
export const useMapBuildProgress = (): MapBuildProgressState | null =>
  useSyncExternalStore(subscribe, () => progress);
export const useMapRefreshPercent = (): number | null =>
  useSyncExternalStore(subscribe, () => refreshPercent);

export const hasMapData = (): boolean => data !== null;

export const toggleMapBuildMinimized = (): void => {
  if (!progress) return;
  progress = { ...progress, isMinimized: !progress.isMinimized };
  notify();
};

const getPace = (): SlicePace | "wait" => {
  const isPlaying = ThumbnailPrioritization.isPlaying;
  // The user is looking at the building screen
  if ((data === null && isMapOpen) || isAwaited) return { workMs: isPlaying ? 8 : 14, restMs: 0 };
  if (ThumbnailPrioritization.isScrubbing || isUiBusy() || isViewTransitionBusy()) return "wait";
  if (isPlaying || ThumbnailPrioritization.isFullscreenPriorityActive) return { workMs: 3, restMs: 40 };
  return isMouseMoving(500) ? { workMs: 4, restMs: 24 } : { workMs: 6, restMs: 6 };
};

const getSignature = (s: MapDataSources): string =>
  getMapBuildSignature(s.albums.map((a) => a.id), s.videos.length, s.calc);

const getLibraryTotal = (albums: Album[]): number =>
  albums.reduce(
    (sum, a) => sum + Math.max(a.scanStats?.totalFiles ?? 0, getAlbumGpsSummary(a.id).total),
    0,
  );

const getRealCount = (albums: Album[]): number =>
  albums.reduce((sum, a) => sum + getAlbumGpsSummary(a.id).realCount, 0);

const mix = (hash: number, value: number): number => Math.imul(hash ^ value, 16777619);
const mixText = (hash: number, text: string): number => {
  let h = hash;
  for (let i = 0; i < text.length; i++) h = mix(h, text.charCodeAt(i));
  return h;
};

/** What the map is made from. Null when it can't be known without reading everything. */
const getSourceSignature = async (s: MapDataSources): Promise<string | null> => {
  const ids = s.albums.map((a) => a.id);
  const savedTimes = await getAlbumMediaSavedTimes(ids).catch(() => null);
  if (!savedTimes) return null;
  let manual = 7;
  for (const m of getAllManualGpsOverrides()) {
    manual = mixText(manual, `${m.key}|${m.lat}|${m.lng}|${m.locationName ?? ""}`);
  }
  for (const a of getAllAiGpsFolderRecords()) {
    manual = mixText(manual, `ai:${a.normalizedPath}|${a.lat}|${a.lon}|${a.confidence}|${a.placeName}`);
  }
  const albums = s.albums.map((a, i) => {
    const gps = getAlbumGpsSummary(a.id);
    return `${a.id}:${savedTimes[i]}:${gps.checked}:${gps.realCount}`;
  });
  return `${albums.sort().join("|")}::${manual}`;
};

/** The files still to be read for GPS need the album lists, which the full build loads. */
const isGpsScanDone = (albums: Album[]): boolean =>
  albums.every((a) => {
    const { checked, total } = getAlbumGpsSummary(a.id);
    return checked >= Math.max(total, a.scanStats?.totalFiles ?? 0);
  });

const isCheckedForGps = ({ video, albumIds }: MapPoolEntry): boolean =>
  albumIds.some((id) => getAlbumGpsRecord(id, video)) || getAnyCachedGpsRecordForVideo(video) !== null;

const report = (() => {
  let lastAt = 0;
  return (change: Partial<MapBuildProgressState>, isStep = false): void => {
    if (!isStep && performance.now() - lastAt < 100) return;
    lastAt = performance.now();
    if (data !== null) {
      const percent = change.percent ?? refreshPercent;
      if (percent === refreshPercent) return;
      refreshPercent = percent;
    } else {
      progress = {
        isOpen: true,
        isMinimized: false,
        stageIndex: 0,
        stageLabel: "Preparing map...",
        percent: 2,
        processed: 0,
        total: 0,
        realFound: 0,
        calcFound: 0,
        albumsLoaded: 0,
        albumsTotal: 0,
        startedAt: Date.now(),
        ...progress,
        ...change,
      };
    }
    notify();
  };
})();

const readingLists = new Map<string, Promise<VideoFile[]>>();

/** The files of an album: from memory, or else as they were saved. */
const readAlbumList = async (
  s: MapDataSources,
  albumId: string,
  slicer: TimeSlicer,
  isAborted: () => boolean,
): Promise<VideoFile[]> => {
  const inMemory = () => {
    const list = s.albumVideos?.[albumId];
    return list?.length ? list : loadedAlbums.get(albumId);
  };
  // The map and Cinema can want the same album at the same time
  await readingLists.get(albumId);
  const known = inMemory();
  if (known?.length || isAborted()) return known ?? [];
  const reading = loadAlbumVideosInBuckets(albumId, slicer, { isAborted })
    .then((saved) => {
      const list = saved?.videos ?? [];
      if (list.length > 0 && !isAborted()) loadedAlbums.set(albumId, list);
      return list;
    })
    .catch(() => [] as VideoFile[]);
  readingLists.set(albumId, reading);
  const list = await reading;
  if (readingLists.get(albumId) === reading) readingLists.delete(albumId);
  return list;
};

const collectMedia = async (
  s: MapDataSources,
  slicer: TimeSlicer,
  isAborted: () => boolean,
): Promise<MapPoolEntry[] | null> => {
  const pool = new MapMediaPool();
  const total = s.albums.length;
  for (let a = 0; a < total; a++) {
    const album = s.albums[a];
    report({ stageLabel: `Reading album: ${album.name}`, albumsLoaded: a, albumsTotal: total }, true);
    await ensureAlbumGpsItemsLoaded(album.id);
    if (isAborted()) return null;
    const list = await readAlbumList(s, album.id, slicer, isAborted);
    if (isAborted()) return null;
    for (let i = 0; i < list.length; i++) {
      pool.add(list[i], album.id);
      if ((i & 63) === 63) {
        await slicer.tick();
        if (isAborted()) return null;
        const done = (a + i / list.length) / total;
        report({ percent: Math.round(2 + done * 26), processed: pool.entries.length });
      }
    }
  }

  const matchers = s.albums.map((a) => ({ id: a.id, matcher: compileAlbumEntryMatcher(a.directories || []) }));
  for (let i = 0; i < s.videos.length; i++) {
    const v = s.videos[i];
    const matching = matchers.filter((m) => doesVideoMatchCompiledEntries(v, m.matcher));
    if (matching.length === 0) pool.add(v);
    for (const m of matching) pool.add(v, m.id);
    if ((i & 63) === 63) {
      await slicer.tick();
      if (isAborted()) return null;
    }
  }
  return pool.entries;
};

export interface AllMedia {
  /** Every file once, with the open album's own entries first. */
  videos: VideoFile[];
  /** An album that holds the file, by the file's id. */
  albumOf: Map<string, string>;
}

/** All files of all albums, for Cinema. They stay in memory for the map, and the other way round. */
export const collectAllMedia = async (
  s: MapDataSources,
  /** Its files are in `videos`; null while they are not complete. */
  openAlbumId: string | null,
  onProgress: (progress: { albumName: string; albumsDone: number; albumsTotal: number; files: number }) => void,
  isAborted: () => boolean,
): Promise<AllMedia | null> => {
  const slicer = createTimeSlicer(getPace, isAborted);
  const pool = new MapMediaPool();
  const add = async (list: VideoFile[], albumId?: string): Promise<boolean> => {
    for (let i = 0; i < list.length; i++) {
      pool.add(list[i], albumId);
      if ((i & 63) === 63) {
        await slicer.tick();
        if (isAborted()) return false;
      }
    }
    return !isAborted();
  };
  if (!(await add(s.videos, openAlbumId ?? undefined))) return null;
  for (let a = 0; a < s.albums.length; a++) {
    const { id, name } = s.albums[a];
    onProgress({ albumName: name, albumsDone: a, albumsTotal: s.albums.length, files: pool.entries.length });
    await ensureAlbumGpsItemsLoaded(id);
    if (isAborted()) return null;
    if (id === openAlbumId && s.videos.length > 0) continue;
    if (!(await add(await readAlbumList(s, id, slicer, isAborted), id))) return null;
  }
  const albumOf = new Map<string, string>();
  const videos: VideoFile[] = [];
  for (let i = 0; i < pool.entries.length; i++) {
    const { video, albumIds } = pool.entries[i];
    videos.push(video);
    if (albumIds.length > 0) albumOf.set(video.id, albumIds[0]);
  }
  return { videos, albumOf };
};

/** Where the map shows this file, also when that was worked out from the files around it. */
export const getMapCoords = (video: VideoFile): GpsCoordinates | null =>
  data?.allPoints[data.pointIndexById.get(video.id) ?? -1]?.coords ?? null;

/** While a loading screen waits for the lists or the places, they come as fast as possible. */
export const setMapDataAwaited = (next: boolean): void => {
  isAwaited = next;
};

/** The album's saved list changed. */
export const forgetAlbumList = (albumId: string): void => void loadedAlbums.delete(albumId);

const findRealLocation = (
  { video, albumIds }: MapPoolEntry,
): { coords: GpsCoordinates; storedLabel?: string } | null => {
  const own = getEffectiveGpsCoords(video, getCachedMediaDetails(video));
  if (own) return { coords: own };
  for (const albumId of albumIds) {
    const rec = getAlbumGpsRecord(albumId, video);
    if (rec?.s === "real" && typeof rec.lat === "number" && typeof rec.lng === "number") {
      return { coords: { lat: rec.lat, lng: rec.lng }, storedLabel: rec.loc };
    }
  }
  const shared = getAnyCachedGpsCoordsForVideo(video);
  return shared ? { coords: shared.coords, storedLabel: shared.loc } : null;
};

const createPoint = (
  { video, albumIds, copies }: MapPoolEntry,
  place: Pick<
    PlottedMediaPoint,
    "coords" | "isCalculated" | "geo" | "locationLabel" | "calcMatch" | "gpsSource" | "gpsConfidence" | "gpsReasoning" | "gpsPlaceName"
  >,
): PlottedMediaPoint => ({
  video,
  ...place,
  isPhotoItem: isPhoto(video.name || video.file),
  folderPath: getItemFolderPath(video),
  timestampMs: video.startTime > 0 ? video.startTime : video.lastModified || 0,
  albumIds,
  copies,
});

interface FinishedDataset {
  dataset: BuiltMapDataset;
  /** For the worker that groups the pins. */
  forWorker: WorkerMapPoints;
}

/** Counts the cities and numbers the points. */
const finishDataset = async (
  points: PlottedMediaPoint[],
  poolCount: number,
  gpsScan: BuiltMapDataset["gpsScan"],
  slicer: TimeSlicer,
  isAborted: () => boolean,
  unassignedPoints: PlottedMediaPoint[] = [],
): Promise<FinishedDataset | null> => {
  const counts = new Map<string, { count: number; isOcean: boolean }>();
  const pointIndexById = new Map<string, number>();
  const lat = new Float64Array(points.length);
  const lng = new Float64Array(points.length);
  const flags = new Uint8Array(points.length);
  let calcCount = 0;
  let fingerprint = 2166136261;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    pointIndexById.set(pt.video.id, i);
    const city = getNormalizedCityKey(pt);
    const known = counts.get(city);
    if (known) known.count += 1;
    else counts.set(city, { count: 1, isOcean: Boolean(pt.geo.isOcean) });
    lat[i] = pt.coords.lat;
    lng[i] = pt.coords.lng;
    flags[i] = (pt.isCalculated ? 1 : 0) | (pt.geo.isOcean ? 2 : 0);
    if (pt.isCalculated) calcCount += 1;
    fingerprint = mixText(fingerprint, pt.video.id);
    fingerprint = mixText(fingerprint, pt.video.absolutePath ?? "");
    fingerprint = mixText(fingerprint, pt.locationLabel);
    fingerprint = mix(fingerprint, Math.round(pt.coords.lat * 1e6));
    fingerprint = mix(fingerprint, Math.round(pt.coords.lng * 1e6));
    fingerprint = mix(fingerprint, flags[i]);
    for (const id of pt.albumIds) fingerprint = mixText(fingerprint, id);
    fingerprint = mix(fingerprint, pt.copies?.length ?? 0);
    if ((i & 63) === 63) {
      await slicer.tick();
      if (isAborted()) return null;
      report({ percent: 85 + Math.round((i / points.length) * 12), processed: i });
    }
  }
  const cityFilterItems: FilterSelectionItem[] = Array.from(counts)
    .sort((a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1))
    .map(([label, entry]) => ({
      id: label,
      label,
      subLabel: entry.isOcean ? "Ocean / Water" : undefined,
      countText: entry.count.toLocaleString(),
      countTone: "emerald" as const,
    }));

  datasetVersion += 1;
  const dataset: BuiltMapDataset = {
    poolCount,
    allPoints: points,
    unassignedPoints,
    realCount: points.length - calcCount,
    calcCount,
    missingCount: Math.max(0, poolCount - points.length),
    cityFilterItems,
    pointIndexById,
    datasetVersion,
    fingerprint,
    gpsScan,
  };
  return { dataset, forWorker: { lat, lng, flags } };
};

const buildDataset = async (
  s: MapDataSources,
  slicer: TimeSlicer,
  isAborted: () => boolean,
): Promise<FinishedDataset | null> => {
  // Place names come from the city list; hydrate saved AI GPS records even when LLM is disconnected
  await Promise.all([
    ensureOfflineCitiesLoaded().catch(() => undefined),
    hydrateAiGpsStore().catch(() => undefined),
  ]);
  const entries = await collectMedia(s, slicer, isAborted);
  if (!entries) return null;

  const total = entries.length;
  report({ stageIndex: 1, stageLabel: "Placing files on the map...", percent: 28, processed: 0, total }, true);
  const points: PlottedMediaPoint[] = [];
  const realById = new Map<string, GpsCoordinates>();
  const aiById = new Map<string, boolean>();
  const previous = data;
  let checked = 0;
  for (let i = 0; i < total; i++) {
    const entry = entries[i];
    const v = entry.video;
    const real = findRealLocation(entry);
    if (real || isCheckedForGps(entry)) checked += 1;
    if (real) {
      const { coords } = real;
      realById.set(v.id, coords);
      // Finding the nearest city is the slow part, and most files have not moved since last time
      const before = previous?.allPoints[previous.pointIndexById.get(v.id) ?? -1];
      const geo =
        before && before.coords.lat === coords.lat && before.coords.lng === coords.lng
          ? before.geo
          : reverseGeocodeCoords(coords);
      const manualRec = getManualGpsOverride(v);
      const locationLabel =
        manualRec?.locationName?.trim() ||
        (geo.isOcean ? geo.label : v.locationName?.trim() || real.storedLabel || geo.label) ||
        formatGpsForGoogleMaps(coords) ||
        "";
      points.push(
        createPoint(entry, {
          coords,
          isCalculated: false,
          gpsSource: manualRec ? "manual" : "exif",
          gpsConfidence: 1.0,
          geo,
          locationLabel,
        }),
      );
    } else {
      // Precedence 3: Saved AI Calculated GPS (always displayed even when LLM is disconnected)
      const aiRec = getAiGpsForVideo(v);
      if (aiRec) {
        const coords = { lat: aiRec.lat, lng: aiRec.lon };
        aiById.set(v.id, true);
        const geo = reverseGeocodeCoords(coords);
        const locationLabel = aiRec.placeName || geo.label || formatGpsForGoogleMaps(coords) || "";
        points.push(
          createPoint(entry, {
            coords,
            isCalculated: true,
            gpsSource: "ai_calculated",
            gpsConfidence: aiRec.confidence,
            gpsReasoning: aiRec.reasoning,
            gpsPlaceName: aiRec.placeName,
            geo,
            locationLabel,
          }),
        );
      }
    }
    if ((i & 31) === 31) {
      await slicer.tick();
      if (isAborted()) return null;
      report({ percent: 28 + Math.round((i / total) * 28), processed: i, realFound: points.length });
    }
  }

  const realFound = points.length - aiById.size;
  if (s.calc.enabled && realFound > 0) {
    report({ stageIndex: 2, stageLabel: "Matching calculated locations...", percent: 56, realFound }, true);
    const matches = await computeCalculatedGpsLookupAsync(
      entries.map((e) => e.video).filter((v) => !aiById.has(v.id)),
      s.calc,
      (it) => realById.get(it.id) || null,
      {
        slicer,
        isCancelled: isAborted,
        onProgress: (processed, missing, calcFound) =>
          report({ percent: 56 + Math.round((processed / Math.max(1, missing)) * 22), processed, total: missing, calcFound }),
      },
    );
    if (isAborted()) return null;
    for (let i = 0; i < total; i++) {
      const v = entries[i].video;
      const match = realById.has(v.id) || aiById.has(v.id) ? undefined : matches.get(v.id);
      if (match) {
        const { coords, geo, locationLabel } = match;
        points.push(createPoint(entries[i], { coords, isCalculated: true, gpsSource: "inferred", geo, locationLabel, calcMatch: match }));
      }
      if ((i & 63) === 63) {
        await slicer.tick();
        if (isAborted()) return null;
      }
    }
  }

  const locatedIds = new Set<string>();
  for (let i = 0; i < points.length; i++) locatedIds.add(points[i].video.id);
  const rawUnassigned: PlottedMediaPoint[] = [];
  for (let i = 0; i < total; i++) {
    const entry = entries[i];
    if (!locatedIds.has(entry.video.id)) {
      rawUnassigned.push(
        createPoint(entry, {
          coords: { lat: 25.0, lng: -71.0 },
          isCalculated: false,
          geo: BERMUDA_TRIANGLE_GEO,
          locationLabel: "Bermuda Triangle (Unassigned)",
        }),
      );
    }
    if ((i & 127) === 127) {
      await slicer.tick();
      if (isAborted()) return null;
    }
  }
  const unassignedPoints = placeUnassignedInBermudaTriangle(rawUnassigned);

  report({ stageIndex: 3, stageLabel: "Grouping pins...", percent: 80, total: points.length, realFound, calcFound: points.length - realFound }, true);
  const sorted = await sortInSlices(points, (a, b) => a.timestampMs - b.timestampMs, slicer, isAborted);
  if (!sorted) return null;
  const sortedUnassigned = await sortInSlices(
    unassignedPoints,
    (a, b) => a.timestampMs - b.timestampMs,
    slicer,
    isAborted,
  );
  if (!sortedUnassigned) return null;
  return finishDataset(
    sorted,
    total,
    { total: total || getLibraryTotal(s.albums), checked },
    slicer,
    isAborted,
    sortedUnassigned,
  );
};

const publish = ({ dataset, forWorker }: FinishedDataset, forRun: BuildRun): void => {
  uploadMapDatasetToWorker(dataset.datasetVersion, forWorker);
  data = dataset;
  markUpToDate(forRun);
};

const markUpToDate = (forRun: BuildRun): void => {
  dataSignature = forRun.signature;
  dataRevision = forRun.revision;
};

/** Swapping the pins under a moving mouse would feel like a stutter. */
const waitForCalmMoment = async (isAborted: () => boolean): Promise<void> => {
  const latest = performance.now() + 8000;
  while (!isAborted() && performance.now() < latest && (isMouseMoving(400) || isUiBusy())) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

const openSnapshot = async (
  s: MapDataSources,
  current: BuildRun,
  slicer: TimeSlicer,
  isAborted: () => boolean,
): Promise<"none" | "outdated" | "fresh"> => {
  const albumIds = new Set(s.albums.map((a) => a.id));
  const snapshot = await loadMapSnapshot(albumIds, slicer, isAborted).catch(() => null);
  if (!snapshot || isAborted()) return "none";
  const { meta } = snapshot;
  const next = await finishDataset(snapshot.points, meta.poolCount, meta.gpsScan, slicer, isAborted);
  if (!next) return "none";
  const sourceSignature = current.revision === 0 ? await getSourceSignature(s) : null;
  if (isAborted()) return "none";
  const isFresh =
    meta.buildSig === current.signature && meta.sourceSig === sourceSignature && isGpsScanDone(s.albums);
  publish(next, isFresh ? current : { ...current, revision: -1 });
  dataRealCount = getRealCount(s.albums);
  progress = null;
  notify();
  return isFresh ? "fresh" : "outdated";
};

const execute = async (requested: MapDataSources, current: BuildRun): Promise<void> => {
  let s = requested;
  const isAborted = () => current.aborted;
  const slicer = createTimeSlicer(getPace, isAborted);
  const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const isFirst = data === null;
  // Thumbnails wait only while there is no map to put them on
  let isHoldingThumbnails = isFirst;
  if (isFirst) setMapWorkBusy(true, 30000);
  const releaseThumbnails = () => {
    if (isHoldingThumbnails) setMapWorkBusy(false);
    isHoldingThumbnails = false;
  };
  try {
    // The Map view is drawn first
    await pause(isFirst ? 16 : QUIET_START_MS);
    if (isFirst && !isSnapshotTried && s.albums.length > 0) {
      const found = await openSnapshot(s, current, slicer, isAborted);
      if (isAborted()) return;
      isSnapshotTried = true;
      if (found !== "none") releaseThumbnails();
      if (found === "fresh") return;
      if (found === "outdated") await pause(QUIET_START_MS);
    }
    if (isAborted()) return;
    // A scan hands over its new lists right after it asked for this
    if (sources && getSignature(sources) === current.signature) s = sources;
    for (const id of loadedAlbums.keys()) {
      if (!s.albums.some((a) => a.id === id)) loadedAlbums.delete(id);
    }
    report({ percent: 1, albumsTotal: s.albums.length }, true);
    const sourceSignature = await getSourceSignature(s);
    const next = await buildDataset(s, slicer, isAborted);
    if (!next || isAborted()) return;

    const { dataset } = next;
    const isIncomplete = dataset.poolCount === 0 && s.albums.length > 0 && getLibraryTotal(s.albums) > 0;
    // The album lists are not there yet: keep what is shown, and try again when the map is opened next
    if (isIncomplete && data) return;
    if (data && data.fingerprint === dataset.fingerprint) {
      const { poolCount, missingCount, gpsScan, unassignedPoints } = dataset;
      data = { ...data, poolCount, missingCount, gpsScan, unassignedPoints };
      markUpToDate(current);
    } else {
      if (data) await waitForCalmMoment(isAborted);
      if (isAborted()) return;
      publish(next, current);
    }
    if (isIncomplete) dataSignature = "";
    dataRealCount = getRealCount(s.albums);
    lastBuiltAt = Date.now();
    progress = null;
    refreshPercent = null;
    releaseThumbnails();
    notify();

    if (s.albums.length > 0) {
      startBackgroundGpsScanner(
        () => sources?.albums ?? [],
        (album) => sources?.albumVideos?.[album.id] ?? loadedAlbums.get(album.id) ?? [],
      );
      if (sourceSignature && !isIncomplete && data) {
        const albumIds = s.albums.map((a) => a.id);
        await saveMapSnapshot(data, current.signature, sourceSignature, albumIds, slicer, isAborted);
      }
    }
  } catch (err) {
    if (isAborted()) return;
    console.error("[Map] Building the map failed:", err);
    // Keep showing what there is. Without data, the building screen offers to try again.
    if (data === null) {
      const errorText = err instanceof Error ? err.message : "Unexpected error while building the map.";
      report({ isMinimized: false, errorText }, true);
    }
  } finally {
    releaseThumbnails();
    if (run === current) {
      run = null;
      refreshPercent = null;
      notify();
    }
  }
};

/** Makes sure the map has data for these albums. Does nothing when it is already up to date. */
export const requestMapData = (next: MapDataSources): void => {
  sources = next;
  if (next.albums.length === 0 && next.videos.length === 0) return;
  const signature = getSignature(next);
  if (run ? run.signature === signature && run.revision === revision : data && dataSignature === signature && dataRevision === revision) {
    return;
  }
  if (run) run.aborted = true;
  run = { aborted: false, signature, revision };
  progress = null;
  void execute(next, run);
  notify();
};

/** Files, manual locations or GPS rules changed. An album's list is read again if it is named. */
export const invalidateMapData = (albumId?: string): void => {
  revision += 1;
  if (albumId) loadedAlbums.delete(albumId);
  if (isMapOpen && sources) requestMapData(sources);
};

let unassignedLoadPromise: Promise<PlottedMediaPoint[]> | null = null;

/**
 * Loads unassigned media placed in the Bermuda Triangle on demand when the user opened from a
 * cached snapshot and clicked Unassigned before a full background dataset build finished.
 */
export const ensureUnassignedPointsLoaded = async (): Promise<PlottedMediaPoint[]> => {
  if (!data) return [];
  if (data.unassignedPoints.length > 0 || data.missingCount === 0) return data.unassignedPoints;
  if (!sources) return [];
  if (unassignedLoadPromise) return unassignedLoadPromise;

  const snapSources = sources;
  const targetVersion = data.datasetVersion;
  unassignedLoadPromise = (async () => {
    const slicer = createTimeSlicer(() => ({ workMs: 12, restMs: 0 }), () => !data || data.datasetVersion !== targetVersion);
    const entries = await collectMedia(
      snapSources,
      slicer,
      () => !data || data.datasetVersion !== targetVersion,
    );
    if (!entries || !data || data.datasetVersion !== targetVersion) return data?.unassignedPoints ?? [];
    const located = data.pointIndexById;
    const rawUnassigned: PlottedMediaPoint[] = [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!located.has(entry.video.id)) {
        rawUnassigned.push(
          createPoint(entry, {
            coords: { lat: 25.0, lng: -71.0 },
            isCalculated: false,
            geo: BERMUDA_TRIANGLE_GEO,
            locationLabel: "Bermuda Triangle (Unassigned)",
          }),
        );
      }
      if ((i & 127) === 127) {
        await slicer.tick();
        if (!data || data.datasetVersion !== targetVersion) return data?.unassignedPoints ?? [];
      }
    }
    const placed = placeUnassignedInBermudaTriangle(rawUnassigned);
    const sorted = await sortInSlices(
      placed,
      (a, b) => a.timestampMs - b.timestampMs,
      slicer,
      () => !data || data.datasetVersion !== targetVersion,
    );
    if (!sorted || !data || data.datasetVersion !== targetVersion) return data?.unassignedPoints ?? [];
    data = { ...data, unassignedPoints: sorted };
    notify();
    return sorted;
  })().finally(() => {
    unassignedLoadPromise = null;
  });
  return unassignedLoadPromise;
};

/** Puts locations on the map that the GPS scan found since the last build. */
const addScannedLocations = (): void => {
  if (!isMapOpen || run || !data || !sources) return;
  if (Date.now() - lastBuiltAt < GPS_UPDATE_EVERY_MS) return;
  if (getRealCount(sources.albums) !== dataRealCount) invalidateMapData();
};

if (typeof window !== "undefined") {
  window.addEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, () => invalidateMapData());
  window.addEventListener(AI_GPS_UPDATED_EVENT, () => invalidateMapData());
  window.addEventListener(RERUN_GPS_INFERENCE_EVENT, () => invalidateMapData());
  window.setInterval(addScannedLocations, 30_000);
}

/** Keeps the map's data up to date while the Map view is there. */
export const useMapDataRequest = (next: MapDataSources): void => {
  const { albums } = next;
  sources = next;
  useEffect(() => {
    isMapOpen = true;
    return () => {
      isMapOpen = false;
    };
  }, []);
  useEffect(() => {
    if (sources) requestMapData(sources);
  }, [albums]);
};

/**
 * Gets the map ready while the program starts. At the deadline the start goes on, and the map is
 * finished in the background.
 */
export const prepareMapData = async (
  next: MapDataSources,
  options: { deadlineMs: number; shouldCancel: () => boolean; onProgress: (fraction: number) => void },
): Promise<BuiltMapDataset | null> => {
  requestMapData(next);
  while (run && data === null) {
    if (options.shouldCancel()) {
      if (!isMapOpen) run.aborted = true;
      return null;
    }
    if (Date.now() >= options.deadlineMs) return null;
    options.onProgress((progress?.percent ?? 0) / 100);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  return data;
};
