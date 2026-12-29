import type { GpsCoordinates } from "../gpsUtils";

/**
 * Reads a typed or pasted position in the notations GPS users have: decimal degrees, degrees and
 * minutes, degrees minutes seconds, ISO 6709, geo: and map links, UTM, MGRS and full plus codes.
 * Returns null for anything else, so that city names keep working in the same box.
 */
export function parseGpsSearch(raw: string): GpsCoordinates | null {
  // First the marks that normalizing would turn into something else.
  const text = raw.replace(/º/g, "°").replace(/´/g, "'").normalize("NFKC").trim();
  if (!text || !/\d/.test(text)) return null;
  return (
    parseLink(text) ??
    parsePlusCode(text) ??
    parseUtm(text) ??
    parseMgrs(text) ??
    parseIso6709(text) ??
    parseDegrees(text)
  );
}

function valid(lat: number, lng: number): GpsCoordinates | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

const PAIR = "(-?\\d+(?:\\.\\d+)?)\\s*(?:,|%2C)\\s*(?:\\+|%20)?(-?\\d+(?:\\.\\d+)?)";

function parseLink(text: string): GpsCoordinates | null {
  if (!/^(geo:|https?:|www\.|maps\.|goo\.gl)/i.test(text)) return null;
  // Google Maps: the !3d/!4d pair is the place itself, @ is only the middle of the view.
  const place = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  const osm = text.match(/mlat=(-?[\d.]+)&mlon=(-?[\d.]+)/) ?? text.match(/#map=[\d.]+\/(-?[\d.]+)\/(-?[\d.]+)/);
  const m =
    place ??
    text.match(new RegExp(`(?:^geo:|[?&](?:q|query|ll|destination|center)=(?:loc:)?)${PAIR}`, "i")) ??
    text.match(new RegExp(`(?:/@|/place/|/search/)${PAIR}`, "i")) ??
    osm;
  return m ? valid(Number(m[1]), Number(m[2])) : null;
}

function parseIso6709(text: string): GpsCoordinates | null {
  const m = text.match(/^([+-])(\d+)(\.\d+)?([+-])(\d+)(\.\d+)?(?:[+-]\d+(?:\.\d+)?)?(?:CRS\w+)?\/?$/);
  if (!m) return null;
  const read = (sign: string, digits: string, frac = "", degreeDigits: number) => {
    const deg = Number(digits.slice(0, degreeDigits));
    const rest = digits.slice(degreeDigits);
    let value: number;
    if (!rest) value = Number(digits + frac);
    else if (rest.length === 2) value = deg + Number(rest + frac) / 60;
    else if (rest.length === 4) value = deg + Number(rest.slice(0, 2)) / 60 + Number(rest.slice(2) + frac) / 3600;
    else return NaN;
    return sign === "-" ? -value : value;
  };
  return valid(read(m[1], m[2], m[3], 2), read(m[4], m[5], m[6], 3));
}

/** Everything written as degrees, with or without minutes, seconds and compass letters. */
function parseDegrees(text: string): GpsCoordinates | null {
  let s = text
    .toUpperCase()
    .replace(/[\u2212\u2010-\u2015]/g, "-")
    // A decimal comma, as in "35,625167 139,775361" or "35,625167; 139,775361".
    .replace(/^([^\d]*\d{1,3}),(\d{3,})([^\d,.]+\d{1,3}),(\d{3,}[^\d]*)$/, "$1.$2$3.$4")
    .replace(/\b(LATITUDE|LAT|LONGITUDE|LONG|LNG|LON|GPS|COORDINATES|COORDS?|POSITION)\b\.?\s*[:=]?/g, " ")
    .replace(/\bNORTH\b/g, "N")
    .replace(/\bSOUTH\b/g, "S")
    .replace(/\bEAST\b/g, "E")
    .replace(/\bWEST\b/g, "W")
    .replace(/DEGREES?|\bDEG\b|[°º˚∘]/g, "D ")
    .replace(/MINUTES?|\bMIN\b/g, "' ")
    .replace(/SECONDS?|\bSEC\b/g, '" ')
    .replace(/''|[\u2033\u201C\u201D\u201F\u02BA]|\u2032\u2032|’’|‘’/g, '"')
    .replace(/[\u2032\u2018\u2019\u201B\u02B9\u00B4`]/g, "'")
    .replace(/[()[\]{}]/g, " ")
    .trim();
  // Only numbers, signs, unit marks, separators and compass letters may be left.
  if (!s || /[^\d\s.,;:/|+\-D'"NSEW]/.test(s)) return null;

  const tokens = s.match(/[NSEW]|[+-]?\d+(?:\.\d+)?|[D'",;/|:]/g);
  if (!tokens) return null;
  const isNumber = (t: string) => /\d/.test(t);
  const isLetter = (t: string) => /^[NSEW]$/.test(t);
  const letters = tokens.filter(isLetter);
  if (letters.length !== 0 && letters.length !== 2) return null;
  const hasUnits = tokens.some((t) => t === "D" || t === "'" || t === '"');
  const numbers = tokens.filter(isNumber);
  if (numbers.length < 2 || numbers.length > 6) return null;

  let first: string[];
  let second: string[];
  if (letters.length === 2) {
    if (/[NS]/.test(letters[0]) === /[NS]/.test(letters[1])) return null;
    // The letters stand either before both values or after both values.
    const at = isLetter(tokens[0]) ? tokens.findIndex((t, i) => i > 0 && isLetter(t)) : tokens.findIndex(isLetter);
    first = tokens.slice(0, at).filter(isNumber);
    second = tokens.slice(at).filter(isNumber);
  } else {
    const degreeMarks = tokens.flatMap((t, i) => (t === "D" ? [i] : []));
    const separator = tokens.findIndex((t) => /^[,;/|]$/.test(t));
    if (degreeMarks.length === 2) {
      const at = degreeMarks[1] - 1;
      first = tokens.slice(0, at).filter(isNumber);
      second = tokens.slice(at).filter(isNumber);
    } else if (separator > 0) {
      first = tokens.slice(0, separator).filter(isNumber);
      second = tokens.slice(separator).filter(isNumber);
    } else if (numbers.length % 2 === 0) {
      first = numbers.slice(0, numbers.length / 2);
      second = numbers.slice(numbers.length / 2);
    } else {
      return null;
    }
    // "12 34" could be anything; a position without marks has decimals or a separator.
    if (!hasUnits && separator < 0 && !numbers.some((n) => n.includes("."))) return null;
  }

  const read = (parts: string[]): number => {
    if (parts.length < 1 || parts.length > 3) return NaN;
    const [deg, min = 0, sec = 0] = parts.map((p) => Math.abs(Number(p)));
    if (min >= 60 || sec >= 60) return NaN;
    if (parts.length > 1 && parts[0].includes(".")) return NaN;
    const value = deg + min / 60 + sec / 3600;
    return parts[0].startsWith("-") ? -value : value;
  };
  let a = read(first);
  let b = read(second);
  if (letters.length === 2) {
    if (/[SW]/.test(letters[0])) a = -Math.abs(a);
    if (/[SW]/.test(letters[1])) b = -Math.abs(b);
    return /[NS]/.test(letters[0]) ? valid(a, b) : valid(b, a);
  }
  // Longitude first is the only possible reading when the first value cannot be a latitude.
  return valid(a, b) ?? valid(b, a);
}

const PLUS_DIGITS = "23456789CFGHJMPQRVWX";

function parsePlusCode(text: string): GpsCoordinates | null {
  const m = text.toUpperCase().match(/^([2-9CFGHJMPQRVWX]{8})\+([2-9CFGHJMPQRVWX]{2,7})?$/);
  if (!m) return null;
  const code = m[1] + (m[2] ?? "");
  let lat = -90;
  let lng = -180;
  let step = 20;
  for (let i = 0; i < Math.min(code.length, 10); i += 2) {
    lat += PLUS_DIGITS.indexOf(code[i]) * step;
    lng += PLUS_DIGITS.indexOf(code[i + 1]) * step;
    if (i + 2 < Math.min(code.length, 10)) step /= 20;
  }
  let latStep = step;
  let lngStep = step;
  for (const c of code.slice(10)) {
    latStep /= 5;
    lngStep /= 4;
    const d = PLUS_DIGITS.indexOf(c);
    lat += Math.floor(d / 4) * latStep;
    lng += (d % 4) * lngStep;
  }
  return valid(lat + latStep / 2, lng + lngStep / 2);
}

function utmToGps(zone: number, isNorth: boolean, easting: number, northing: number): GpsCoordinates | null {
  if (zone < 1 || zone > 60 || easting < 100_000 || easting > 900_000 || northing < 0 || northing > 10_000_000) {
    return null;
  }
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const x = easting - 500_000;
  const y = isNorth ? northing : northing - 10_000_000;
  const mu = y / k0 / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const c = ep2 * Math.cos(p) ** 2;
  const t = Math.tan(p) ** 2;
  const n = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const r = (a * (1 - e2)) / (1 - e2 * Math.sin(p) ** 2) ** 1.5;
  const d = x / (n * k0);
  const lat =
    p -
    ((n * Math.tan(p)) / r) *
      (d ** 2 / 2 -
        ((5 + 3 * t + 10 * c - 4 * c ** 2 - 9 * ep2) * d ** 4) / 24 +
        ((61 + 90 * t + 298 * c + 45 * t ** 2 - 252 * ep2 - 3 * c ** 2) * d ** 6) / 720);
  const lng =
    (d -
      ((1 + 2 * t + c) * d ** 3) / 6 +
      ((5 - 2 * c + 28 * t - 3 * c ** 2 + 8 * ep2 + 24 * t ** 2) * d ** 5) / 120) /
    Math.cos(p);
  const deg = 180 / Math.PI;
  return valid(lat * deg, zone * 6 - 183 + lng * deg);
}

const BANDS = "CDEFGHJKLMNPQRSTUVWX";

function parseUtm(text: string): GpsCoordinates | null {
  const m = text
    .toUpperCase()
    .match(/^(?:UTM\s*)?(?:ZONE\s*)?(\d{1,2})\s*([C-HJ-NP-X])[\s,]+(\d{6}(?:\.\d+)?)\s*(?:ME?|E)?[\s,]+(\d{1,8}(?:\.\d+)?)\s*(?:MN?|N)?$/);
  if (!m) return null;
  // The letter is the latitude band. "S" is a northern band, as on GPS receivers.
  return utmToGps(Number(m[1]), m[2] >= "N", Number(m[3]), Number(m[4]));
}

function parseMgrs(text: string): GpsCoordinates | null {
  const m = text
    .toUpperCase()
    .replace(/^MGRS\s*/, "")
    .replace(/\s+/g, "")
    .match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])((?:\d\d){1,5})$/);
  if (!m) return null;
  const zone = Number(m[1]);
  const column = "ABCDEFGHJKLMNPQRSTUVWXYZ".indexOf(m[3]) - ((zone - 1) % 3) * 8 + 1;
  if (column < 1 || column > 8) return null;
  const digits = m[5].length / 2;
  const unit = 10 ** (5 - digits);
  const easting = column * 100_000 + (Number(m[5].slice(0, digits)) + 0.5) * unit;
  const row = ("ABCDEFGHJKLMNPQRSTUV".indexOf(m[4]) + (zone % 2 === 0 ? 15 : 0)) % 20;
  const inCycle = row * 100_000 + (Number(m[5].slice(digits)) + 0.5) * unit;
  const isNorth = m[2] >= "N";
  // Rows repeat every 2,000 km; the band letter says which repeat is meant.
  const bandSouth = -80 + BANDS.indexOf(m[2]) * 8;
  const bandNorth = m[2] === "X" ? 84 : bandSouth + 8;
  for (let n = inCycle; n < 10_000_000; n += 2_000_000) {
    const at = utmToGps(zone, isNorth, easting, n);
    if (at && at.lat >= bandSouth - 1 && at.lat <= bandNorth + 1) return at;
  }
  return null;
}

const TILE = 256;
const EQUATOR_M_PER_PX = 156543.03392;
/** Metres per pixel at which the scale bar reads 200 m, and at which it reads 1 km. */
const CLOSE_M_PER_PX = 2.5;
const NEAR_M_PER_PX = 12;
const WANTED_THUMBS = 3;
const EXTRA_ZOOM_OUT_FOR_MORE = 3;

/**
 * The zoom for looking at a searched position: between the 200 m and 1 km scale, at the closest
 * step that shows about three separate thumbnails, and further out only when there are fewer.
 */
export function chooseGpsSearchZoom(
  target: GpsCoordinates,
  points: ReadonlyArray<{ coords: GpsCoordinates }>,
  view: { width: number; height: number },
  thumb: { width: number; height: number },
): number {
  const mercX = (lng: number) => (lng + 180) / 360;
  const mercY = (lat: number) => {
    const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
    return (1 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / Math.PI) / 2;
  };
  const zoomFor = (mPerPx: number) =>
    Math.log2((EQUATOR_M_PER_PX * Math.cos((Math.min(85, Math.abs(target.lat)) * Math.PI) / 180)) / mPerPx);
  const closest = zoomFor(CLOSE_M_PER_PX);
  if (points.length === 0) return zoomFor(NEAR_M_PER_PX);

  const halfW = Math.max(60, view.width / 2 - thumb.width);
  const halfH = Math.max(60, view.height / 2 - thumb.height);
  const x0 = mercX(target.lng);
  const y0 = mercY(target.lat);
  // The furthest zoom step at which each point is still inside the view.
  const near = points.map(({ coords }) => {
    let dx = mercX(coords.lng) - x0;
    if (dx > 0.5) dx -= 1;
    else if (dx < -0.5) dx += 1;
    const dy = mercY(coords.lat) - y0;
    const zoom = Math.log2(Math.min(halfW / Math.max(1e-12, Math.abs(dx)), halfH / Math.max(1e-12, Math.abs(dy))) / TILE);
    return { dx, dy, zoom };
  });
  near.sort((a, b) => b.zoom - a.zoom);

  let best = { count: 0, zoom: zoomFor(NEAR_M_PER_PX) };
  let firstSeenZoom: number | null = null;
  for (let zoom = closest; zoom >= 1.2; zoom -= 0.25) {
    // One thumbnail near the spot beats a view of half the world that shows three.
    if (firstSeenZoom !== null && zoom < firstSeenZoom - EXTRA_ZOOM_OUT_FOR_MORE) break;
    const px = TILE * 2 ** zoom;
    const shown: Array<{ dx: number; dy: number }> = [];
    for (const p of near) {
      if (p.zoom < zoom) break;
      const isApart = shown.every(
        (q) => Math.abs(p.dx - q.dx) * px >= thumb.width || Math.abs(p.dy - q.dy) * px >= thumb.height,
      );
      if (isApart) shown.push(p);
      if (shown.length >= WANTED_THUMBS) return zoom;
    }
    if (shown.length > 0 && firstSeenZoom === null) firstSeenZoom = zoom;
    if (shown.length > best.count) best = { count: shown.length, zoom };
  }
  return best.zoom;
}
