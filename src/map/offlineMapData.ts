export interface SvecFeature {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
  rank: number;
  subtype: number;
  /** Each part is interleaved [lng0, lat0, lng1, lat1, ...] in scaled Int32 degrees */
  parts: Int32Array[];
}

export interface SvecLayer {
  kind: 1 | 2; // 1 = polygons, 2 = polylines
  scale: number;
  invScale: number;
  features: SvecFeature[];
}

export interface CountryLabel {
  name: string;
  iso3: string;
  lng: number;
  lat: number;
  rank: number;
  pop: number;
}

export interface OfflineCity {
  name: string;
  country: string;
  state: string;
  lng: number;
  lat: number;
  pop: number;
  rank: number;
  /** 1 = national capital, 2 = state/province capital, 0 = city */
  capType: number;
}

export interface OfflineAirport {
  iata: string;
  name: string;
  lng: number;
  lat: number;
  rank: number;
}

export interface MarineLabel {
  name: string;
  lng: number;
  lat: number;
  rank: number;
}

export interface RoadLabel {
  name: string;
  subtype: number;
  lng: number;
  lat: number;
  rank: number;
}

export interface OfflineMapBundle {
  // Fast 50m base layers (1.27 MB total, renders instantly)
  countries50m: SvecLayer | null;
  states50m: SvecLayer | null;
  lakes50m: SvecLayer | null;
  rivers50m: SvecLayer | null;
  // Detailed 10m layers (loaded progressively right after base)
  countries10m: SvecLayer | null;
  states10m: SvecLayer | null;
  lakes10m: SvecLayer | null;
  rivers10m: SvecLayer | null;
  urban10m: SvecLayer | null;
  roads10m: SvecLayer | null;
  // Label & coordinate databases
  countryLabels: CountryLabel[];
  marineLabels: MarineLabel[];
  cities: OfflineCity[];
  airports: OfflineAirport[];
  roadLabels: RoadLabel[];
  baseReady: boolean;
  detailReady: boolean;
  roadsReady: boolean;
}

const MAP_ASSET_BASE = "/assets/map";

export function parseSvecBuffer(buffer: ArrayBuffer): SvecLayer {
  const view = new DataView(buffer);
  const magic =
    String.fromCharCode(view.getUint8(0)) +
    String.fromCharCode(view.getUint8(1)) +
    String.fromCharCode(view.getUint8(2)) +
    String.fromCharCode(view.getUint8(3));
  if (magic !== "SVEC") {
    throw new Error(`Invalid SVEC vector file header: ${magic}`);
  }
  const version = view.getUint16(4, true);
  if (version !== 1) {
    throw new Error(`Unsupported SVEC version: ${version}`);
  }
  const kind = view.getUint16(6, true) as 1 | 2;
  const featureCount = view.getUint32(8, true);
  const scale = view.getUint32(12, true);
  const invScale = 1 / scale;

  const features: SvecFeature[] = new Array(featureCount);
  let off = 16;

  for (let i = 0; i < featureCount; i++) {
    const minLng = view.getInt32(off, true) * invScale;
    const minLat = view.getInt32(off + 4, true) * invScale;
    const maxLng = view.getInt32(off + 8, true) * invScale;
    const maxLat = view.getInt32(off + 12, true) * invScale;
    const rank = view.getUint8(off + 16);
    const subtype = view.getUint8(off + 17);
    const partCount = view.getUint16(off + 18, true);
    off += 20;

    const parts: Int32Array[] = new Array(partCount);
    for (let p = 0; p < partCount; p++) {
      const pointCount = view.getUint32(off, true);
      off += 4;
      const intCount = pointCount * 2;
      const byteLen = intCount * 4;
      // Copy only when unaligned; Int32Array requires 4-byte offset alignment (always true here, safe guard anyway)
      const coords =
        (off & 3) === 0
          ? new Int32Array(buffer, off, intCount)
          : new Int32Array(buffer.slice(off, off + byteLen));
      parts[p] = coords;
      off += byteLen;
    }

    features[i] = {
      minLng,
      minLat,
      maxLng,
      maxLat,
      rank,
      subtype,
      parts,
    };
  }

  return { kind, scale, invScale, features };
}

async function fetchSvec(fileName: string): Promise<SvecLayer | null> {
  try {
    const res = await fetch(`${MAP_ASSET_BASE}/${fileName}`);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return parseSvecBuffer(buf);
  } catch (err) {
    console.warn(`[OfflineMap] Failed to load ${fileName}:`, err);
    return null;
  }
}

async function fetchJson<T>(fileName: string): Promise<T | null> {
  try {
    const res = await fetch(`${MAP_ASSET_BASE}/${fileName}`);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`[OfflineMap] Failed to load ${fileName}:`, err);
    return null;
  }
}

const emptyBundle: OfflineMapBundle = {
  countries50m: null,
  states50m: null,
  lakes50m: null,
  rivers50m: null,
  countries10m: null,
  states10m: null,
  lakes10m: null,
  rivers10m: null,
  urban10m: null,
  roads10m: null,
  countryLabels: [],
  marineLabels: [],
  cities: [],
  airports: [],
  roadLabels: [],
  baseReady: false,
  detailReady: false,
  roadsReady: false,
};

let currentBundle: OfflineMapBundle = { ...emptyBundle };
let loadStarted = false;
let citiesPromise: Promise<OfflineCity[]> | null = null;
const listeners = new Set<(bundle: OfflineMapBundle) => void>();

/** Each city as a point on a ball of size 1 (x, y, z): the nearest one is found without trigonometry. */
let cityVectors = new Float64Array(0);

const toVector = (lat: number, lng: number): [number, number, number] => {
  const phi = (lat * Math.PI) / 180;
  const lambda = (lng * Math.PI) / 180;
  return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
};

function indexCities(cities: OfflineCity[]): void {
  cityVectors = new Float64Array(cities.length * 3);
  cities.forEach((c, i) => cityVectors.set(toVector(c.lat, c.lng), i * 3));
}

function emitUpdate(): void {
  currentBundle = { ...currentBundle };
  for (const fn of listeners) {
    try {
      fn(currentBundle);
    } catch {
      // ignore listener errors
    }
  }
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getOfflineMapBundle(): OfflineMapBundle {
  return currentBundle;
}

export function getOfflineCitiesSync(): OfflineCity[] {
  return currentBundle.cities;
}

export function ensureOfflineCitiesLoaded(): Promise<OfflineCity[]> {
  if (currentBundle.cities.length > 0) {
    return Promise.resolve(currentBundle.cities);
  }
  if (citiesPromise) return citiesPromise;
  citiesPromise = fetchJson<[string, string, string, number, number, number, number, number][]>(
    "cities-db.json",
  ).then((raw) => {
    if (!raw) return [];
    const parsed: OfflineCity[] = raw.map((r) => ({
      name: r[0],
      country: r[1],
      state: r[2],
      lng: r[3],
      lat: r[4],
      pop: r[5],
      rank: r[6],
      capType: r[7],
    }));
    currentBundle.cities = parsed;
    indexCities(parsed);
    emitUpdate();
    return parsed;
  });
  return citiesPromise;
}

export function findNearestOfflineCity(
  lat: number,
  lng: number,
): { city: OfflineCity; distanceKm: number } | null {
  const [x, y, z] = toVector(lat, lng);
  let best = -1;
  let bestDot = -Infinity;
  for (let i = 0; i < cityVectors.length; i += 3) {
    const dot = x * cityVectors[i] + y * cityVectors[i + 1] + z * cityVectors[i + 2];
    if (dot > bestDot) {
      bestDot = dot;
      best = i / 3;
    }
  }
  const city = currentBundle.cities[best];
  return city ? { city, distanceKm: haversineKm(lat, lng, city.lat, city.lng) } : null;
}

const REGION_ALIASES: Record<string, string[]> = {
  // Canada provinces/territories
  bc: ["british columbia"],
  ab: ["alberta"],
  sk: ["saskatchewan"],
  mb: ["manitoba"],
  on: ["ontario"],
  qc: ["quebec", "québec"],
  nb: ["new brunswick"],
  ns: ["nova scotia"],
  pe: ["prince edward island"],
  nl: ["newfoundland and labrador", "newfoundland"],
  nt: ["northwest territories"],
  yt: ["yukon"],
  nu: ["nunavut"],
  // US states (common abbreviations)
  al: ["alabama"],
  ak: ["alaska"],
  az: ["arizona"],
  ar: ["arkansas"],
  ca: ["california", "canada"],
  co: ["colorado"],
  ct: ["connecticut"],
  de: ["delaware", "germany"],
  fl: ["florida"],
  ga: ["georgia"],
  hi: ["hawaii"],
  id: ["idaho"],
  il: ["illinois"],
  in: ["indiana"],
  ia: ["iowa"],
  ks: ["kansas"],
  ky: ["kentucky"],
  la: ["louisiana"],
  me: ["maine"],
  md: ["maryland"],
  ma: ["massachusetts"],
  mi: ["michigan"],
  mn: ["minnesota"],
  ms: ["mississippi"],
  mo: ["missouri"],
  mt: ["montana"],
  ne: ["nebraska"],
  nv: ["nevada"],
  nh: ["new hampshire"],
  nj: ["new jersey"],
  nm: ["new mexico"],
  ny: ["new york"],
  nc: ["north carolina"],
  nd: ["north dakota"],
  oh: ["ohio"],
  ok: ["oklahoma"],
  or: ["oregon"],
  pa: ["pennsylvania"],
  ri: ["rhode island"],
  sc: ["south carolina"],
  sd: ["south dakota"],
  tn: ["tennessee"],
  tx: ["texas"],
  ut: ["utah"],
  vt: ["vermont"],
  va: ["virginia"],
  wa: ["washington"],
  wv: ["west virginia"],
  wi: ["wisconsin"],
  wy: ["wyoming"],
  dc: ["district of columbia"],
  // Countries
  us: ["united states", "united states of america"],
  usa: ["united states", "united states of america"],
  uk: ["united kingdom"],
  gb: ["united kingdom"],
  can: ["canada"],
  fr: ["france"],
  jp: ["japan"],
  jpn: ["japan"],
  ger: ["germany"],
  it: ["italy"],
  es: ["spain"],
  mx: ["mexico"],
  au: ["australia"],
  nz: ["new zealand"],
  kr: ["south korea", "korea"],
  cn: ["china"],
  hk: ["hong kong"],
  sg: ["singapore"],
  th: ["thailand"],
  vn: ["vietnam"],
  nl_c: ["netherlands"],
  ch: ["switzerland"],
  at: ["austria"],
  pt: ["portugal"],
  gr: ["greece"],
  se: ["sweden"],
  no: ["norway"],
  fi: ["finland"],
  dk: ["denmark"],
  ie: ["ireland"],
  pl: ["poland"],
  tr: ["turkey"],
  ae: ["united arab emirates"],
  uae: ["united arab emirates"],
  br: ["brazil"],
  ar_c: ["argentina"],
  cl: ["chile"],
  pe_c: ["peru"],
  co_c: ["colombia"],
  za: ["south africa"],
  eg: ["egypt"],
  in_c: ["india"],
};

function normalizeGeoToken(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function searchOfflineCities(query: string, limit: number = 12): OfflineCity[] {
  const cleaned = normalizeGeoToken(query).replace(/[,]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || currentBundle.cities.length === 0) return [];
  const tokens = cleaned.split(" ").filter(Boolean);
  if (tokens.length === 0) return [];

  const scored: { city: OfflineCity; score: number }[] = [];

  for (const c of currentBundle.cities) {
    const nameLow = normalizeGeoToken(c.name);
    const stateLow = normalizeGeoToken(c.state);
    const countryLow = normalizeGeoToken(c.country);
    const fullHay = `${nameLow} ${stateLow} ${countryLow}`;

    let allMatch = true;
    let score = 0;

    for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
      const tok = tokens[tIdx];
      const aliases = REGION_ALIASES[tok];
      let matched = false;

      if (nameLow === tok) {
        score += tIdx === 0 ? 120 : 60;
        matched = true;
      } else if (nameLow.startsWith(tok)) {
        score += tIdx === 0 ? 90 : 40;
        matched = true;
      } else if (nameLow.includes(tok)) {
        score += tIdx === 0 ? 55 : 25;
        matched = true;
      } else if (stateLow && (stateLow === tok || stateLow.startsWith(tok) || stateLow.includes(tok))) {
        score += 45;
        matched = true;
      } else if (countryLow && (countryLow === tok || countryLow.startsWith(tok) || countryLow.includes(tok))) {
        score += 35;
        matched = true;
      } else if (aliases) {
        if (aliases.some((al) => stateLow === al || stateLow.includes(al))) {
          score += 50;
          matched = true;
        } else if (aliases.some((al) => countryLow === al || countryLow.includes(al))) {
          score += 40;
          matched = true;
        }
      } else if (tok.length >= 2 && fullHay.includes(tok)) {
        score += 20;
        matched = true;
      }

      if (!matched) {
        allMatch = false;
        break;
      }
    }

    if (!allMatch) continue;

    // Bonus for full query matching exact city name, plus population tie-breaker
    if (nameLow === cleaned) score += 80;
    else if (nameLow.startsWith(cleaned)) score += 45;
    if (c.capType === 1) score += 12;
    score += Math.min(20, Math.log10(Math.max(10, c.pop || 10)) * 2.5);

    scored.push({ city: c, score });
  }

  scored.sort((a, b) => b.score - a.score || (b.city.pop || 0) - (a.city.pop || 0));
  return scored.slice(0, limit).map((s) => s.city);
}

export function subscribeOfflineMapBundle(
  cb: (bundle: OfflineMapBundle) => void,
): () => void {
  listeners.add(cb);
  cb(currentBundle);
  if (!loadStarted) {
    loadStarted = true;
    void loadAllLayers();
  }
  return () => {
    listeners.delete(cb);
  };
}

/** Loads the drawn map before it is needed. */
export const preloadOfflineMap = (): void => subscribeOfflineMapBundle(() => {})();

async function loadAllLayers(): Promise<void> {
  // Phase 1: Instant 50m world base + labels + cities (total ~1.8 MB)
  const [c50, s50, l50, r50, cLabelsRaw, mLabelsRaw] = await Promise.all([
    fetchSvec("countries-50m.bin"),
    fetchSvec("states-50m.bin"),
    fetchSvec("lakes-50m.bin"),
    fetchSvec("rivers-50m.bin"),
    fetchJson<[string, string, number, number, number, number][]>("countries-labels.json"),
    fetchJson<[string, number, number, number][]>("marine-labels.json"),
    ensureOfflineCitiesLoaded(),
  ]);

  currentBundle.countries50m = c50;
  currentBundle.states50m = s50;
  currentBundle.lakes50m = l50;
  currentBundle.rivers50m = r50;
  if (cLabelsRaw) {
    currentBundle.countryLabels = cLabelsRaw.map((r) => ({
      name: r[0],
      iso3: r[1],
      lng: r[2],
      lat: r[3],
      rank: r[4],
      pop: r[5],
    }));
  }
  if (mLabelsRaw) {
    currentBundle.marineLabels = mLabelsRaw.map((r) => ({
      name: r[0],
      lng: r[1],
      lat: r[2],
      rank: r[3],
    }));
  }
  currentBundle.baseReady = Boolean(c50);
  emitUpdate();

  // Phase 2: Crisp 1:10m boundaries, lakes, rivers, urban areas, airports (~10 MB)
  const [c10, s10, l10, r10, u10, apRaw] = await Promise.all([
    fetchSvec("countries-10m.bin"),
    fetchSvec("states-10m.bin"),
    fetchSvec("lakes-10m.bin"),
    fetchSvec("rivers-10m.bin"),
    fetchSvec("urban-10m.bin"),
    fetchJson<[string, string, number, number, number][]>("airports-db.json"),
  ]);

  currentBundle.countries10m = c10;
  currentBundle.states10m = s10;
  currentBundle.lakes10m = l10;
  currentBundle.rivers10m = r10;
  currentBundle.urban10m = u10;
  if (apRaw) {
    currentBundle.airports = apRaw.map((r) => ({
      iata: r[0],
      name: r[1],
      lng: r[2],
      lat: r[3],
      rank: r[4],
    }));
  }
  currentBundle.detailReady = Boolean(c10);
  emitUpdate();

  // Phase 3: Global 56,600 major highways, arterial roads & route shields (~6.4 MB)
  const [rd10, rlRaw] = await Promise.all([
    fetchSvec("roads-10m.bin"),
    fetchJson<[string, number, number, number, number][]>("roads-labels.json"),
  ]);
  currentBundle.roads10m = rd10;
  if (rlRaw) {
    currentBundle.roadLabels = rlRaw.map((r) => ({
      name: r[0],
      subtype: r[1],
      lng: r[2],
      lat: r[3],
      rank: r[4],
    }));
  }
  currentBundle.roadsReady = Boolean(rd10);
  emitUpdate();
}

export const OFFLINE_MAP_UPDATE_EVENT = "stitch-offline-map-updated";
