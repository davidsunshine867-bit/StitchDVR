import type { VideoFile } from "../types";
import { isPhoto, safeLocalStorage } from "../utils";
import { getWatchProgress } from "../resumePlayback";
import {
  ensureAlbumGpsItemsLoaded,
  getAnyCachedCalcGpsForVideo,
  resolveRealGpsForVideoSync,
} from "../gpsIndexStore";
import { haversineDistanceKm, type GpsCoordinates } from "../gpsUtils";
import { ensureOfflineCitiesLoaded, findNearestOfflineCity, type OfflineCity } from "../map/offlineMapData";
import { getMapCoords } from "../map/mapDataset";
import { videoPath } from "./cinemaLibrary";

/**
 * Finds the vacations in an album: days away from home that follow each other. Home is where videos
 * were made in many different weeks. Within a vacation, the places visited are its "seasons".
 */

const DAY_MS = 24 * 3600 * 1000;
const WEEK_MS = 7 * DAY_MS;
/** Closer to home than this is not a vacation. */
const AWAY_KM = 80;
/** A longer pause without videos ends a vacation. */
const MAX_PAUSE_DAYS = 4;
/** Files of one stay can be days apart. How far apart depends on how likely a visit home in between is. */
const FAR_KM = 1000;
const VERY_FAR_KM = 3000;
const SAME_STAY_DAYS = 21;
const SAME_STAY_NEAR_DAYS = 7;
/** From one country straight on to the next. */
const NEXT_COUNTRY_DAYS = 7;
/** In a stitched album, somebody already put these videos together. */
const MAX_PAUSE_DAYS_STITCHED = 10;
/** Towns this close to each other are one place. */
const SAME_PLACE_KM = 15;
/** Farther from any town than this, the place is only "near" it. */
const IN_TOWN_KM = 60;
/** A stop on the way, such as an airport, does not name the vacation. */
const NAMES_FROM_SHARE = 0.15;
/** In these countries, a state says more than the country. */
const COUNTRIES_WITH_STATES = new Set(["United States of America", "United States", "Canada", "Australia"]);

export interface TripItem {
  video: VideoFile;
  isPhoto: boolean;
  placeId: string;
}

export interface TripPlace {
  id: string;
  name: string;
}

export interface CinemaTrip {
  id: string;
  /** Such as "Hawaii 2026". */
  title: string;
  startMs: number;
  endMs: number;
  /** In the order they were made. */
  items: TripItem[];
  /** In the order they were visited. */
  places: TripPlace[];
  videoCount: number;
}

interface Point {
  video: VideoFile;
  isPhoto: boolean;
  at: number;
  coords: GpsCoordinates | null;
}

// ----- Home -----

const HOMES_KEY = "stitch_dvr_cinema_homes";

/** Homes found in the largest album so far. An album with only vacations can't tell where home is. */
function loadHomes(): { points: number; homes: GpsCoordinates[] } {
  try {
    const saved = JSON.parse(safeLocalStorage.getItem(HOMES_KEY) || "null");
    if (saved && Array.isArray(saved.homes)) return saved;
  } catch {
    // Found again below.
  }
  return { points: 0, homes: [] };
}

export function findHomes(points: { at: number; coords: GpsCoordinates }[]): GpsCoordinates[] {
  interface Cell {
    lat: number;
    lng: number;
    count: number;
    weeks: Set<number>;
    months: Set<string>;
    weeksInYear: Map<number, Set<number>>;
  }
  const cells = new Map<string, Cell>();
  for (const { at, coords } of points) {
    const key = `${Math.round(coords.lat * 2)},${Math.round(coords.lng * 2)}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = { lat: 0, lng: 0, count: 0, weeks: new Set(), months: new Set(), weeksInYear: new Map() };
      cells.set(key, cell);
    }
    const day = new Date(at);
    const year = day.getFullYear();
    const week = Math.floor(at / WEEK_MS);
    cell.lat += coords.lat;
    cell.lng += coords.lng;
    cell.count++;
    cell.weeks.add(week);
    cell.months.add(`${year}-${day.getMonth()}`);
    const inYear = cell.weeksInYear.get(year) ?? new Set();
    cell.weeksInYear.set(year, inYear.add(week));
  }
  const byWeeks = [...cells.values()].sort((a, b) => b.weeks.size - a.weeks.size || b.count - a.count);
  return byWeeks
    .filter(
      (cell, i) =>
        (i === 0 && cell.weeks.size >= 5 && cell.months.size >= 3) ||
        // An earlier home, or a second one.
        [...cell.weeksInYear.values()].some((weeks) => weeks.size >= 12),
    )
    .map((cell) => ({ lat: cell.lat / cell.count, lng: cell.lng / cell.count }));
}

// ----- What the user said is no vacation -----

const NOT_TRIPS_KEY = "stitch_dvr_cinema_not_vacations";

function loadNotTrips(): [number, number][] {
  try {
    const saved = JSON.parse(safeLocalStorage.getItem(NOT_TRIPS_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function markNotVacation(trip: CinemaTrip): void {
  safeLocalStorage.setItem(NOT_TRIPS_KEY, JSON.stringify([...loadNotTrips(), [trip.startMs, trip.endMs]]));
}

// ----- Finding them -----

interface Stretch {
  from: number;
  to: number;
}

/**
 * Puts together what belongs to one stay: the same country (or the same region at home), as long as
 * nobody can have been home in between. A camera at home, or one photo with a wrong place, would
 * otherwise cut a vacation into pieces.
 */
function joinStays(
  stretches: Stretch[],
  points: Point[],
  homes: GpsCoordinates[],
  homeCountry: string | null,
  isHome: (coords: GpsCoordinates) => boolean,
  isStitched: boolean,
): Stretch[] {
  const describe = ({ from, to }: Stretch) => {
    const countries = new Set<string>();
    const regions = new Set<string>();
    let farthestKm = 0;
    let first: GpsCoordinates | null = null;
    let last: GpsCoordinates | null = null;
    for (let i = from; i <= to; i++) {
      const { coords } = points[i];
      if (!coords || isHome(coords)) continue;
      first ??= coords;
      last = coords;
      const city = cityAt(coords)?.city;
      if (city) {
        countries.add(city.country);
        regions.add(regionOf(city));
      }
      if (homes.length > 0) farthestKm = Math.max(farthestKm, Math.min(...homes.map((home) => haversineDistanceKm(home, coords))));
    }
    return { countries, regions, farthestKm, first, last };
  };
  const joined: Stretch[] = [];
  let before: ReturnType<typeof describe> | null = null;
  for (const stretch of stretches) {
    const now = describe(stretch);
    const last = joined[joined.length - 1];
    if (last && before) {
      const gapDays = (points[stretch.from].at - points[last.to].at) / DAY_MS;
      const shares = (a: Set<string>, b: Set<string>, except: string | null) => [...a].some((name) => name !== except && b.has(name));
      const isSameCountry = shares(before.countries, now.countries, homeCountry);
      const isSamePlace =
        isSameCountry ||
        shares(before.regions, now.regions, null) ||
        (before.last !== null && now.first !== null && haversineDistanceKm(before.last, now.first) < 300);
      const isAbroad = homeCountry !== null && [...now.countries].some((name) => name !== homeCountry);
      const nearestKm = Math.min(before.farthestKm, now.farthestKm);
      // More than a stray file on a day at home means that somebody was there.
      const homeOnDay = new Map<string, number>();
      for (let i = last.to + 1; i < stretch.from; i++) {
        const { coords, at } = points[i];
        if (!coords || !isHome(coords)) continue;
        const day = new Date(at).toDateString();
        homeOnDay.set(day, (homeOnDay.get(day) ?? 0) + 1);
      }
      const wasHome = [...homeOnDay.values()].some((count) => count >= 2);
      let maxGapDays = 0;
      if (wasHome) {
        // There and back again takes longer than this, so the files at home are somebody else's.
        if (isSamePlace) maxGapDays = nearestKm > VERY_FAR_KM ? 4 : nearestKm > FAR_KM ? 2 : 0;
        else if (isAbroad && nearestKm > VERY_FAR_KM) maxGapDays = 2;
      } else if (isSamePlace) {
        maxGapDays = isSameCountry || nearestKm > FAR_KM ? SAME_STAY_DAYS : SAME_STAY_NEAR_DAYS;
      } else if (isAbroad) {
        maxGapDays = NEXT_COUNTRY_DAYS;
      }
      if (isStitched && !wasHome) maxGapDays = Math.max(maxGapDays, MAX_PAUSE_DAYS_STITCHED);
      if (gapDays <= maxGapDays) {
        last.to = stretch.to;
        now.countries.forEach((name) => before!.countries.add(name));
        now.regions.forEach((name) => before!.regions.add(name));
        before.farthestKm = Math.max(before.farthestKm, now.farthestKm);
        before.last = now.last;
        continue;
      }
    }
    joined.push({ ...stretch });
    before = now;
  }
  return joined;
}

const letOthersRun = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const AT_ONCE = 1500;

const folderOf = (video: VideoFile) => videoPath(video).replace(/[\\/][^\\/]*$/, "");

const cityCache = new Map<string, { city: OfflineCity; distanceKm: number } | null>();
function cityAt({ lat, lng }: GpsCoordinates) {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  let found = cityCache.get(key);
  if (found === undefined) {
    found = findNearestOfflineCity(lat, lng);
    if (cityCache.size > 20000) cityCache.clear();
    cityCache.set(key, found);
  }
  return found;
}

const SHORT_COUNTRIES: Record<string, string> = {
  "United States of America": "United States",
};
const regionOf = (city: OfflineCity) =>
  COUNTRIES_WITH_STATES.has(city.country) && city.state ? city.state : SHORT_COUNTRIES[city.country] ?? city.country;

const cityId = (city: OfflineCity) => `${city.name}|${city.state}|${city.country}`;

/** Towns close to each other become the one with the most videos. */
function groupPlaces(points: Point[]): { placeOf: (point: Point) => string; names: Map<string, string> } {
  const towns = new Map<string, { city: OfflineCity; distanceKm: number; count: number }>();
  for (const { coords } of points) {
    const found = coords && cityAt(coords);
    if (!found) continue;
    const id = cityId(found.city);
    const town = towns.get(id);
    if (town) {
      town.count++;
      town.distanceKm = Math.min(town.distanceKm, found.distanceKm);
    } else towns.set(id, { ...found, count: 1 });
  }
  const main: [string, OfflineCity][] = [];
  const belongsTo = new Map<string, string>();
  const names = new Map<string, string>();
  for (const [id, { city, distanceKm }] of [...towns].sort((a, b) => b[1].count - a[1].count)) {
    const near = main.find(([, other]) => haversineDistanceKm(city, other) < SAME_PLACE_KM);
    belongsTo.set(id, near?.[0] ?? id);
    if (near) continue;
    main.push([id, city]);
    names.set(id, distanceKm > IN_TOWN_KM ? `Near ${city.name}` : city.name);
  }
  return {
    placeOf: ({ coords }) => {
      const found = coords && cityAt(coords);
      return found ? belongsTo.get(cityId(found.city)) ?? "" : "";
    },
    names,
  };
}

function nameTrip(points: Point[], homeRegion: string | null, names: Map<string, string>, places: string[]): string {
  // Days count, not videos: one busy hour at an airport is not the vacation.
  const days = new Map<string, Set<number>>();
  const allDays = new Set<number>();
  for (const { coords, at } of points) {
    const found = coords && cityAt(coords);
    if (!found) continue;
    const day = Math.floor(at / DAY_MS);
    allDays.add(day);
    const region = regionOf(found.city);
    days.set(region, (days.get(region) ?? new Set()).add(day));
  }
  let regions = [...days]
    .filter(([, on]) => on.size >= allDays.size * NAMES_FROM_SHARE)
    .sort((a, b) => b[1].size - a[1].size)
    .map(([region]) => region);
  if (regions.length > 1) regions = regions.filter((region) => region !== homeRegion);
  const [first, second] = regions;
  if (!first) return "Vacation";
  // At home in the same state, so its name says little.
  if (regions.length === 1 && first === homeRegion) {
    const counts = new Map<string, number>();
    places.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
    const top = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    return (top && names.get(top)?.replace(/^Near /, "")) || first;
  }
  if (!second) return first;
  return regions.length === 2 ? `${first} and ${second}` : `${first}, ${second} and more`;
}

export interface TripOptions {
  albumId: string;
  /** Where the places of these files are kept. */
  albumIds: string[];
  isStitched: boolean;
  showVideos: boolean;
  showPhotos: boolean;
}

/** null when it was called off. */
export async function findTrips(
  videos: VideoFile[],
  photos: VideoFile[],
  { albumIds, isStitched, showVideos, showPhotos }: TripOptions,
  isStale: () => boolean,
): Promise<CinemaTrip[] | null> {
  await Promise.all([ensureOfflineCitiesLoaded(), ...albumIds.map(ensureAlbumGpsItemsLoaded)]);
  const points: Point[] = [];
  const located: { at: number; coords: GpsCoordinates }[] = [];
  let n = 0;
  for (const list of [videos, photos]) {
    for (const video of list) {
      if (++n % AT_ONCE === 0) {
        await letOthersRun();
        if (isStale()) return null;
      }
      const at = video.startTime;
      if (!(at > 0) || video.isYouTube) continue;
      const coords = resolveRealGpsForVideoSync(video) ?? getAnyCachedCalcGpsForVideo(video)?.coords ?? getMapCoords(video);
      points.push({ video, isPhoto: list === photos, at, coords });
      if (coords) located.push({ at, coords });
    }
  }
  if (located.length === 0) return [];
  points.sort((a, b) => a.at - b.at);
  await letOthersRun();

  const own = findHomes(located);
  const known = loadHomes();
  if (own.length > 0 && located.length >= known.points) {
    safeLocalStorage.setItem(HOMES_KEY, JSON.stringify({ points: located.length, homes: own }));
  }
  const homes = [...own, ...known.homes];
  // Without a home there is nothing to be away from, unless the album was put together by hand.
  if (homes.length === 0 && !isStitched) return [];
  const homeCity = homes[0] && cityAt(homes[0]);
  const homeRegion = homeCity ? regionOf(homeCity.city) : null;
  const isHome = (coords: GpsCoordinates) => homes.some((home) => haversineDistanceKm(home, coords) < AWAY_KM);

  // ----- Stretches of time away from home -----
  const maxPauseMs = (isStitched ? MAX_PAUSE_DAYS_STITCHED : MAX_PAUSE_DAYS) * DAY_MS;
  const stretches: { from: number; to: number }[] = [];
  let current: { from: number; to: number } | null = null;
  let homeInARow = 0;
  for (let i = 0; i < points.length; i++) {
    if (i % AT_ONCE === 0) {
      await letOthersRun();
      if (isStale()) return null;
    }
    const { coords, at } = points[i];
    if (!coords) continue;
    if (isHome(coords)) {
      // A single one can be a wrong position.
      if (++homeInARow >= 2) current = null;
      continue;
    }
    homeInARow = 0;
    if (!current || at - points[current.to].at > maxPauseMs) {
      current = { from: i, to: i };
      stretches.push(current);
    }
    current.to = i;
  }

  const filesIn = new Map<string, number>();
  for (const { video } of points) filesIn.set(folderOf(video), (filesIn.get(folderOf(video)) ?? 0) + 1);
  const homeCountry = homeCity ? homeCity.city.country : null;
  await letOthersRun();
  if (isStale()) return null;

  const notTrips = loadNotTrips();
  const trips: CinemaTrip[] = [];
  for (const { from, to } of joinStays(stretches, points, homes, homeCountry, isHome, isStitched)) {
    const startMs = points[from].at;
    const endMs = points[to].at;
    if (notTrips.some(([start, end]) => Math.min(end, endMs) - Math.max(start, startMs) >= (endMs - startMs) / 2)) continue;
    const span = points.slice(from, to + 1).filter((point) => !point.coords || !isHome(point.coords));
    const withPlace = span.filter((point) => point.coords);
    // Cameras without GPS are part of it when their files are kept with the others.
    const folders = new Set(withPlace.map((point) => folderOf(point.video)));
    // So are folders that hold little else than files from these days.
    const inSpan = new Map<string, number>();
    for (const { video } of span) inSpan.set(folderOf(video), (inSpan.get(folderOf(video)) ?? 0) + 1);
    for (const [folder, count] of inSpan) if (count >= (filesIn.get(folder) ?? 0) * 0.6) folders.add(folder);
    const all = span.filter((point) => point.coords || isStitched || folders.has(folderOf(point.video)));
    const dayCount = new Set(all.map((point) => new Date(point.at).toDateString())).size;
    if (dayCount < 2 && all.length < 5) continue;

    const { placeOf, names } = groupPlaces(withPlace);
    const items: TripItem[] = [];
    const placeIds: string[] = [];
    let lastPlace = placeOf(withPlace[0]);
    for (const point of all) {
      if (point.coords) lastPlace = placeOf(point) || lastPlace;
      placeIds.push(lastPlace);
      if (point.isPhoto ? showPhotos : showVideos) {
        items.push({ video: point.video, isPhoto: point.isPhoto, placeId: lastPlace });
      }
    }
    if (items.length === 0) continue;
    const name = nameTrip(withPlace, homeRegion, names, placeIds);
    trips.push({
      id: `${new Date(startMs).toDateString()}|${name}`,
      title: `${name} ${new Date(startMs).getFullYear()}`,
      startMs,
      endMs,
      items,
      places: [...new Set(items.map((item) => item.placeId))].map((id) => ({ id, name: names.get(id) ?? "Elsewhere" })),
      videoCount: items.filter((item) => !item.isPhoto).length,
    });
  }

  // Twice to the same place in one year.
  const titles = new Map<string, CinemaTrip[]>();
  for (const trip of trips) titles.set(trip.title, [...(titles.get(trip.title) ?? []), trip]);
  for (const same of titles.values()) {
    if (same.length < 2) continue;
    const months = same.map((trip) => new Date(trip.startMs).toLocaleDateString([], { month: "long" }));
    same.forEach((trip, i) => {
      const isAlone = months.filter((month) => month === months[i]).length === 1;
      trip.title += `, ${isAlone ? months[i] : new Date(trip.startMs).toLocaleDateString([], { month: "short", day: "numeric" })}`;
    });
  }
  return trips.reverse();
}

// ----- Watching them -----

export interface TripProgress {
  watched: number;
  isWatched: boolean;
  lastWatchedMs: number;
  /** Where to go on; null when it was not started, or is over. */
  next: TripItem | null;
}

export function getTripProgress(trip: CinemaTrip): TripProgress {
  let watched = 0;
  let last = -1;
  let lastWatchedMs = 0;
  const progress = trip.items.map((item) => getWatchProgress(item.video));
  progress.forEach((p, i) => {
    if (p.status === "watched") watched++;
    if (p.lastWatchedMs > 0 && p.lastWatchedMs >= lastWatchedMs) {
      lastWatchedMs = p.lastWatchedMs;
      last = i;
    }
  });
  const isWatched = watched === trip.items.length;
  let next: TripItem | null = null;
  if (last >= 0 && !isWatched) {
    next =
      progress[last].seconds > 0
        ? trip.items[last]
        : trip.items.find((_, i) => i > last && progress[i].status !== "watched") ?? null;
  }
  return { watched, isWatched, lastWatchedMs, next };
}

export const datesLabel = ({ startMs, endMs }: CinemaTrip): string => {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const label = (date: Date) => date.toLocaleDateString([], { month: "short", day: "numeric" });
  return start.toDateString() === end.toDateString() ? label(start) : `${label(start)} to ${label(end)}`;
};

export const isPhotoFile = (video: VideoFile) => isPhoto(video.file as any) || isPhoto(video.name);
