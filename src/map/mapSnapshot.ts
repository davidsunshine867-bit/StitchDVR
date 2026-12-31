import {
  type CachedAlbumMediaEntry,
  rehydrateCachedVideo,
  serializeVideoToCacheEntry,
} from "../albumMediaCache";
import { type CalculatedGpsMatch, type ReverseGeocodeResult, getItemFolderPath } from "../gpsUtils";
import { isPhoto } from "../utils";
import { deleteStored, readStored, writeStored } from "../workers/mapDataClient";
import type { BuiltMapDataset, PlottedMediaPoint } from "./mapTypes";
import type { TimeSlicer } from "./timeSlicer";

/**
 * The finished map, kept between program starts, so that it opens with what it showed last time instead
 * of going through all albums first. It is stored in buckets: each one is read quickly.
 */
const META_KEY = "stitch_map_snapshot_v1:meta";
const SNAPSHOT_VERSION = 1;
const BUCKET = 1500;

const bucketKey = (generation: number, index: number): string =>
  `stitch_map_snapshot_v1:${generation}:${index}`;

interface SnapshotMeta {
  version: number;
  generation: number;
  buckets: number;
  buildSig: string;
  /** What the map was built from. While it is the same, there is nothing to refresh. */
  sourceSig: string;
  albumIds: string[];
  poolCount: number;
  fingerprint: number;
  gpsScan: BuiltMapDataset["gpsScan"];
}

type StoredCalcMatch = Omit<CalculatedGpsMatch, "coords" | "geo" | "locationLabel">;

interface StoredPoint {
  e: CachedAlbumMediaEntry;
  lat: number;
  lng: number;
  g: ReverseGeocodeResult;
  l: string;
  a: number[];
  k?: CachedAlbumMediaEntry[];
  /** Only on calculated locations. */
  c?: StoredCalcMatch;
}

const isMeta = (meta: SnapshotMeta | null): meta is SnapshotMeta =>
  meta?.version === SNAPSHOT_VERSION && meta.buckets > 0;

export interface LoadedMapSnapshot {
  points: PlottedMediaPoint[];
  meta: Pick<SnapshotMeta, "buildSig" | "sourceSig" | "poolCount" | "gpsScan">;
}

export const loadMapSnapshot = async (
  currentAlbumIds: ReadonlySet<string>,
  slicer: TimeSlicer,
  isAborted: () => boolean,
): Promise<LoadedMapSnapshot | null> => {
  const meta = await readStored<SnapshotMeta>(META_KEY).catch(() => null);
  if (!isMeta(meta) || isAborted()) return null;

  const points: PlottedMediaPoint[] = [];
  // Many items share a place: keep one object for each
  const places = new Map<string, ReverseGeocodeResult>();
  const albumSets = new Map<string, string[]>();
  let next = readStored<StoredPoint[]>(bucketKey(meta.generation, 0));
  for (let b = 0; b < meta.buckets; b++) {
    const bucket = await next.catch(() => null);
    if (!bucket || isAborted()) return null;
    if (b + 1 < meta.buckets) next = readStored<StoredPoint[]>(bucketKey(meta.generation, b + 1));
    for (let i = 0; i < bucket.length; i++) {
      const s = bucket[i];
      const setKey = s.a.join();
      let albumIds = albumSets.get(setKey);
      if (!albumIds) {
        albumIds = s.a.map((n) => meta.albumIds[n]).filter((id) => currentAlbumIds.has(id));
        albumSets.set(setKey, albumIds);
      }
      // Every album it was in is gone
      if (s.a.length > 0 && albumIds.length === 0) continue;
      const video = rehydrateCachedVideo(s.e, true);
      if (!video) continue;
      let geo = s.g;
      if (!geo.isOcean) {
        const placeKey = `${geo.label}|${geo.city}|${geo.country}`;
        const known = places.get(placeKey);
        if (known) geo = known;
        else places.set(placeKey, geo);
      }
      const locationLabel = s.l === geo.label ? geo.label : s.l;
      const coords = { lat: s.lat, lng: s.lng };
      const point: PlottedMediaPoint = {
        video,
        coords,
        isCalculated: Boolean(s.c),
        isPhotoItem: isPhoto(video.name),
        geo,
        locationLabel,
        folderPath: getItemFolderPath(video),
        timestampMs: video.startTime > 0 ? video.startTime : video.lastModified || 0,
        // Each point needs its own list: more albums can be added to it later
        albumIds: albumIds.slice(),
      };
      if (s.k) point.copies = s.k.flatMap((e) => rehydrateCachedVideo(e, true) ?? []);
      if (s.c) point.calcMatch = { ...s.c, coords, geo, locationLabel };
      points.push(point);
      if ((i & 63) === 63) {
        await slicer.tick();
        if (isAborted()) return null;
      }
    }
  }
  return points.length > 0 ? { points, meta } : null;
};

const toStoredPoint = (pt: PlottedMediaPoint, albumIndex: Map<string, number>): StoredPoint | null => {
  const entry = serializeVideoToCacheEntry(pt.video);
  if (!entry?.absolutePath) return null;
  const stored: StoredPoint = {
    e: entry,
    lat: pt.coords.lat,
    lng: pt.coords.lng,
    g: pt.geo,
    l: pt.locationLabel,
    a: pt.albumIds.flatMap((id) => albumIndex.get(id) ?? []),
  };
  if (pt.copies?.length) stored.k = pt.copies.flatMap((v) => serializeVideoToCacheEntry(v) ?? []);
  if (pt.calcMatch) {
    const { coords: _coords, geo: _geo, locationLabel: _label, ...match } = pt.calcMatch;
    stored.c = match;
  }
  return stored;
};

const listBuckets = (meta: Pick<SnapshotMeta, "generation" | "buckets">): string[] =>
  Array.from({ length: meta.buckets }, (_, i) => bucketKey(meta.generation, i));

/** The old copy stays valid until the new one is complete. */
export const saveMapSnapshot = async (
  data: BuiltMapDataset,
  buildSig: string,
  sourceSig: string,
  albumIds: string[],
  slicer: TimeSlicer,
  isAborted: () => boolean,
): Promise<void> => {
  const previous = await readStored<SnapshotMeta>(META_KEY).catch(() => null);
  const summary = {
    version: SNAPSHOT_VERSION,
    buildSig,
    sourceSig,
    albumIds,
    poolCount: data.poolCount,
    fingerprint: data.fingerprint,
    gpsScan: data.gpsScan,
  };
  if (
    isMeta(previous) &&
    previous.fingerprint === data.fingerprint &&
    previous.albumIds.join() === albumIds.join()
  ) {
    await writeStored(META_KEY, { ...previous, ...summary });
    return;
  }

  const generation = Math.max(Date.now(), (previous?.generation ?? 0) + 1);
  const albumIndex = new Map(albumIds.map((id, i) => [id, i]));
  let buckets = 0;
  let bucket: StoredPoint[] = [];
  const flush = async (): Promise<void> => {
    await writeStored(bucketKey(generation, buckets), bucket);
    buckets += 1;
    bucket = [];
  };
  try {
    for (let i = 0; i < data.allPoints.length; i++) {
      const stored = toStoredPoint(data.allPoints[i], albumIndex);
      if (stored) bucket.push(stored);
      if (bucket.length >= BUCKET) await flush();
      if ((i & 63) === 63) await slicer.tick();
      if (isAborted()) break;
    }
    if (!isAborted()) {
      if (bucket.length > 0) await flush();
      if (buckets === 0) return;
      await writeStored(META_KEY, { ...summary, generation, buckets } satisfies SnapshotMeta);
      if (previous?.buckets) await deleteStored(listBuckets(previous));
      return;
    }
  } catch (err) {
    console.warn("[Map] The map could not be saved for the next start:", err);
  }
  await deleteStored(listBuckets({ generation, buckets: buckets + 1 })).catch(() => undefined);
};
