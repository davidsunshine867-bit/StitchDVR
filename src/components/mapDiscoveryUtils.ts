import { GpsCoordinates } from "../gpsUtils";
import { PlottedMediaPoint } from "./WorldMapView";

export interface DetectedHomeBase {
  cityLabel: string;
  coords: GpsCoordinates;
  itemCount: number;
  distinctMonths: number;
}

export interface DiscoveryChapter {
  id: string;
  cityLabel: string;
  countryOrRegion: string;
  year: number | null;
  monthLabel: string;
  seasonLabel: string;
  coords: GpsCoordinates;
  isHomeBase: boolean;
  isFlight: boolean;
  distanceFromPrevKm: number;
  originLabel: string | null;
  originCoords: GpsCoordinates | null;
  phrase: string;
  styleIndex: number; // 0 = Cinema Serif, 1 = Tracked Caps, 2 = Warm Glass, 3 = Minimal Stamp
  items: PlottedMediaPoint[];
}

export function haversineKm(a: GpsCoordinates, b: GpsCoordinates): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function getCleanCityLabel(pt: PlottedMediaPoint): string {
  const raw = (pt.geo.nearestCity || pt.locationLabel || "").trim();
  if (!raw) return "Unknown Place";
  return raw;
}

function getShortPlaceName(fullLabel: string): string {
  const parts = fullLabel.split(",").map((s) => s.trim()).filter(Boolean);
  return parts[0] || fullLabel;
}

function getMonthAndSeason(tsMs: number): {
  year: number | null;
  monthLabel: string;
  seasonLabel: string;
} {
  if (!tsMs || tsMs <= 0) {
    return { year: null, monthLabel: "", seasonLabel: "" };
  }
  const d = new Date(tsMs);
  const year = d.getFullYear();
  const monthIdx = d.getMonth();
  const monthLabel = d.toLocaleDateString(undefined, { month: "short" });
  const seasonLabel =
    monthIdx <= 1 || monthIdx === 11
      ? "winter"
      : monthIdx <= 4
        ? "spring"
        : monthIdx <= 7
          ? "summer"
          : "autumn";
  return { year, monthLabel, seasonLabel };
}

/**
 * Estimates the user's home base from where the majority of memories & distinct months cluster.
 */
export function detectHomeBase(points: PlottedMediaPoint[]): DetectedHomeBase | null {
  if (points.length < 3) return null;
  const buckets = new Map<
    string,
    {
      labelCounts: Map<string, number>;
      sumLat: number;
      sumLng: number;
      count: number;
      months: Set<string>;
    }
  >();

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.geo.isOcean) continue;
    const key = `${Math.round(pt.coords.lat * 2) / 2},${Math.round(pt.coords.lng * 2) / 2}`;
    let b = buckets.get(key);
    if (!b) {
      b = { labelCounts: new Map(), sumLat: 0, sumLng: 0, count: 0, months: new Set() };
      buckets.set(key, b);
    }
    b.sumLat += pt.coords.lat;
    b.sumLng += pt.coords.lng;
    b.count += 1;
    const lbl = getCleanCityLabel(pt);
    b.labelCounts.set(lbl, (b.labelCounts.get(lbl) || 0) + 1);
    if (pt.timestampMs > 0) {
      const d = new Date(pt.timestampMs);
      b.months.add(`${d.getFullYear()}-${d.getMonth()}`);
    }
  }

  let bestScore = -1;
  let best: DetectedHomeBase | null = null;
  buckets.forEach((b) => {
    // Score combines volume with persistence across distinct months so a 1-week trip with 500 shots doesn't beat home
    const monthBoost = Math.max(1, Math.sqrt(b.months.size));
    const score = b.count * monthBoost;
    if (score > bestScore) {
      bestScore = score;
      let topLabel = "Home";
      let topCnt = 0;
      b.labelCounts.forEach((cnt, lbl) => {
        if (cnt > topCnt) {
          topCnt = cnt;
          topLabel = lbl;
        }
      });
      best = {
        cityLabel: topLabel,
        coords: { lat: b.sumLat / b.count, lng: b.sumLng / b.count },
        itemCount: b.count,
        distinctMonths: b.months.size,
      };
    }
  });
  return best;
}

const AWAY_TEMPLATES: Array<
  (place: string, full: string, year: string, month: string, season: string) => string
> = [
  (p, _f, y) => (y ? `In ${y}, you visited ${p}` : `Visiting ${p}`),
  (p, _f, y) => (y ? `${p}, ${y}` : p),
  (p, _f, y, m) => (y && m ? `Back in ${m} ${y} in ${p}` : y ? `Memories from ${p} (${y})` : `Memories from ${p}`),
  (_p, f, y) => (y ? `You were in ${f} in ${y}` : `Exploring ${f}`),
  (p, _f, y, _m, s) => (y && s ? `A chapter from ${p}, ${s} ${y}` : `A chapter from ${p}`),
  (p, _f, y) => (y ? `Remembering your trip to ${p}, ${y}` : `Remembering ${p}`),
  (p, _f, y, m) => (y && m ? `From your archives: ${p}, ${m} ${y}` : `From your archives: ${p}`),
  (p, _f, y) => (y ? `Rediscovering ${p} (${y})` : `Rediscovering ${p}`),
];

const HOME_TEMPLATES: Array<
  (place: string, year: string, month: string, season: string) => string
> = [
  (p, y) => (y ? `Back home in ${p}, ${y}` : `Back home in ${p}`),
  (p, y, m) => (y && m ? `Home days in ${p}, ${m} ${y}` : `Everyday moments in ${p}`),
  (p, y, _m, s) => (y && s ? `${p} in ${s} ${y}` : `Around ${p}`),
  (p, y) => (y ? `Life in ${p} (${y})` : `Life in ${p}`),
];

export function pickDiscoveryPhrase(
  cityLabel: string,
  tsMs: number,
  isHomeBase: boolean,
): string {
  const shortPlace = getShortPlaceName(cityLabel);
  const { year, monthLabel, seasonLabel } = getMonthAndSeason(tsMs);
  const yrStr = year ? String(year) : "";
  if (isHomeBase) {
    const fn = HOME_TEMPLATES[Math.floor(Math.random() * HOME_TEMPLATES.length)];
    return fn(shortPlace, yrStr, monthLabel, seasonLabel);
  }
  const fn = AWAY_TEMPLATES[Math.floor(Math.random() * AWAY_TEMPLATES.length)];
  return fn(shortPlace, cityLabel, yrStr, monthLabel, seasonLabel);
}

export function pickExplorePhrase(seed: PlottedMediaPoint): string {
  const place = getCleanCityLabel(seed);
  const { year, monthLabel } = getMonthAndSeason(seed.timestampMs);
  if (year && monthLabel) return `In ${monthLabel} ${year} in ${place}`;
  if (year) return `In ${year} in ${place}`;
  return `Exploring ${place}`;
}

function shuffle<T>(arr: T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Builds shuffled Discovery Mode chapters grouped by City + Year/Month Visit,
 * favoring away-from-home travel chapters mixed with periodic home-base memories,
 * and computing flight paths (> 300km hops) automatically.
 */
export function buildDiscoveryChapters(
  points: PlottedMediaPoint[],
  homeBase: DetectedHomeBase | null,
): DiscoveryChapter[] {
  if (points.length === 0) return [];

  const groups = new Map<string, PlottedMediaPoint[]>();
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const city = getCleanCityLabel(pt);
    const d = pt.timestampMs > 0 ? new Date(pt.timestampMs) : null;
    const periodKey = d ? `${d.getFullYear()}-${Math.floor(d.getMonth() / 3)}` : "undated";
    const key = `${city}__${periodKey}`;
    const list = groups.get(key);
    if (list) list.push(pt);
    else groups.set(key, [pt]);
  }

  const awayDrafts: DiscoveryChapter[] = [];
  const homeDrafts: DiscoveryChapter[] = [];

  groups.forEach((rawItems, id) => {
    const sorted = rawItems.slice().sort((a, b) => a.timestampMs - b.timestampMs);
    const mid = sorted[Math.floor(sorted.length / 2)];
    const cityLabel = getCleanCityLabel(mid);
    const coords = {
      lat: sorted.reduce((s, p) => s + p.coords.lat, 0) / sorted.length,
      lng: sorted.reduce((s, p) => s + p.coords.lng, 0) / sorted.length,
    };
    const isHome = Boolean(
      homeBase &&
        haversineKm(coords, homeBase.coords) < 75 &&
        groups.size > 1,
    );
    const { year, monthLabel, seasonLabel } = getMonthAndSeason(mid.timestampMs);
    const parts = cityLabel.split(",").map((s) => s.trim()).filter(Boolean);
    const region = parts.length > 1 ? parts.slice(1).join(", ") : "";

    // Pick a representative shuffled burst (4 to 8 memories per visit chapter, prioritizing photos + short videos)
    const maxBurst = Math.min(sorted.length, 4 + Math.floor(Math.random() * 5));
    const curated = shuffle(sorted).slice(0, maxBurst).sort((a, b) => a.timestampMs - b.timestampMs);

    const chapter: DiscoveryChapter = {
      id,
      cityLabel,
      countryOrRegion: region,
      year,
      monthLabel,
      seasonLabel,
      coords,
      isHomeBase: isHome,
      isFlight: false,
      distanceFromPrevKm: 0,
      originLabel: null,
      originCoords: null,
      phrase: pickDiscoveryPhrase(cityLabel, mid.timestampMs, isHome),
      styleIndex: Math.floor(Math.random() * 4),
      items: curated,
    };
    if (isHome) homeDrafts.push(chapter);
    else awayDrafts.push(chapter);
  });

  // Shuffle away trips and interleave occasional home-base chapters (roughly 1 home per 4 away)
  const shuffledAway = shuffle(awayDrafts);
  const shuffledHome = shuffle(homeDrafts);
  const ordered: DiscoveryChapter[] = [];
  let ai = 0;
  let hi = 0;
  while (ai < shuffledAway.length || hi < shuffledHome.length) {
    for (let k = 0; k < 4 && ai < shuffledAway.length; k++) {
      ordered.push(shuffledAway[ai++]);
    }
    if (hi < shuffledHome.length) {
      ordered.push(shuffledHome[hi++]);
    }
  }

  // Assign realistic flight paths & origins
  let prevCoords: GpsCoordinates | null = homeBase ? homeBase.coords : null;
  let prevLabel: string | null = homeBase ? getShortPlaceName(homeBase.cityLabel) : null;
  for (let i = 0; i < ordered.length; i++) {
    const ch = ordered[i];
    if (prevCoords) {
      const dist = Math.round(haversineKm(prevCoords, ch.coords));
      ch.distanceFromPrevKm = dist;
      ch.originCoords = prevCoords;
      ch.originLabel = prevLabel;
      ch.isFlight = dist >= 280;
    } else {
      ch.isFlight = false;
    }
    prevCoords = ch.coords;
    prevLabel = getShortPlaceName(ch.cityLabel);
  }

  return ordered;
}

/**
 * Selects surrounding memories around a seed memory for the 30 to 90 second Explore Memory story.
 */
export function buildExploreStoryPoints(
  seed: PlottedMediaPoint,
  allPoints: PlottedMediaPoint[],
): { items: PlottedMediaPoint[]; targetDurationMs: number; phrase: string } {
  const targetDurationSec = 30 + Math.floor(Math.random() * 61); // 30..90s
  const seedTs = seed.timestampMs || 0;
  const seedCity = getCleanCityLabel(seed).toLowerCase();

  // Score every point by spatial + temporal proximity to the seed memory
  const scored = allPoints
    .map((pt) => {
      const distKm = haversineKm(seed.coords, pt.coords);
      const timeDays =
        seedTs > 0 && pt.timestampMs > 0
          ? Math.abs(pt.timestampMs - seedTs) / (1000 * 60 * 60 * 24)
          : 9999;
      const sameCity = getCleanCityLabel(pt).toLowerCase() === seedCity;
      return { pt, distKm, timeDays, sameCity };
    })
    .filter((entry) => entry.sameCity || entry.distKm <= 85 || entry.timeDays <= 7)
    .sort((a, b) => {
      // Prioritize same moment/city first, then nearby days/distance
      const aScore = (a.sameCity ? 0 : 100) + Math.min(200, a.distKm * 0.8) + Math.min(400, a.timeDays * 3.5);
      const bScore = (b.sameCity ? 0 : 100) + Math.min(200, b.distKm * 0.8) + Math.min(400, b.timeDays * 3.5);
      return aScore - bScore;
    });

  // Always keep seed memory in the story, then pull up to 18 closest memories sorted chronologically
  const chosenMap = new Map<string, PlottedMediaPoint>();
  chosenMap.set(seed.video.id, seed);
  for (let i = 0; i < scored.length && chosenMap.size < 18; i++) {
    chosenMap.set(scored[i].pt.video.id, scored[i].pt);
  }
  const items = Array.from(chosenMap.values()).sort((a, b) => a.timestampMs - b.timestampMs);

  return {
    items,
    targetDurationMs: targetDurationSec * 1000,
    phrase: pickExplorePhrase(seed),
  };
}
