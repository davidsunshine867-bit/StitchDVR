import { getMediaFileDetails, isTauriDesktop, readNativeFileSlice } from "./platformFs";
import { isPhoto } from "./utils";
import { findNearestOfflineCity, getOfflineCitiesSync } from "./map/offlineMapData";
import { type TimeSlicer, sortInSlices } from "./map/timeSlicer";

export interface GpsCoordinates {
  lat: number;
  lng: number;
}

export interface ReverseGeocodeResult {
  city: string | null;
  country: string | null;
  label: string | null;
  isOcean?: boolean;
  oceanName?: string | null;
  nearestCity?: string | null;
  nearestCityCountry?: string | null;
  nearestCityDistanceKm?: number | null;
  nearestCityBearing?: string | null;
}

export interface ExtractedGpsResult {
  gps: GpsCoordinates | null;
  locationName: string | null;
  cameraModel: string | null;
  exposureTime: string | null;
}

export const CURRENT_GPS_SCHEMA_VERSION = 2;

export function validateGpsCoords(
  lat: number | null | undefined,
  lng: number | null | undefined,
): GpsCoordinates | null {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !isFinite(lat) ||
    !isFinite(lng)
  ) {
    return null;
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  // Reject "Null Island" (0, 0)
  if (Math.abs(lat) < 0.00001 && Math.abs(lng) < 0.00001) {
    return null;
  }
  return { lat, lng };
}

export function formatGpsCoordinates(
  coords: GpsCoordinates | null | undefined,
  decimals: number = 6,
): string | null {
  if (!coords) return null;
  const valid = validateGpsCoords(coords.lat, coords.lng);
  if (!valid) return null;
  return `${valid.lat.toFixed(decimals)}, ${valid.lng.toFixed(decimals)}`;
}

/** Formats coordinates cleanly for pasting straight into Google Maps search. */
export function formatGpsForGoogleMaps(
  coords: GpsCoordinates | null | undefined,
): string | null {
  return formatGpsCoordinates(coords, 6);
}

/** Builds a direct Google Maps search URL for a coordinate pair. */
export function getGoogleMapsSearchUrl(
  coords: GpsCoordinates | null | undefined,
): string | null {
  const formatted = formatGpsForGoogleMaps(coords);
  if (!formatted) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formatted.replace(/\s+/g, ""))}`;
}

// ISO 6709 concatenated lat/lng/alt parser, e.g.:
// +49.2855-123.1116+023.816/ , +34.0522-118.2437/ , -33.8688+151.2093
const ISO6709_DECIMAL_RE =
  /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?\/?$/;

function parseCompactIso6709Component(raw: string, isLon: boolean): number | null {
  const sign = raw.startsWith("-") ? -1 : 1;
  const unsigned = raw.slice(1);
  const dotIdx = unsigned.indexOf(".");
  const intPart = dotIdx >= 0 ? unsigned.slice(0, dotIdx) : unsigned;
  const fracPart = dotIdx >= 0 ? unsigned.slice(dotIdx) : "";
  const degLen = isLon ? 3 : 2;
  if (intPart.length <= degLen) {
    const val = parseFloat(raw);
    return isFinite(val) ? val : null;
  }
  if (intPart.length === degLen + 2) {
    // DDMM.MMMM or DDDMM.MMMM
    const deg = parseInt(intPart.slice(0, degLen), 10);
    const min = parseFloat(intPart.slice(degLen) + fracPart);
    return sign * (deg + min / 60);
  }
  if (intPart.length === degLen + 4) {
    // DDMMSS.SS or DDDMMSS.SS
    const deg = parseInt(intPart.slice(0, degLen), 10);
    const min = parseInt(intPart.slice(degLen, degLen + 2), 10);
    const sec = parseFloat(intPart.slice(degLen + 2) + fracPart);
    return sign * (deg + min / 60 + sec / 3600);
  }
  const val = parseFloat(raw);
  return isFinite(val) ? val : null;
}

function parseDmsToken(token: string): number | null {
  const clean = token.trim();
  if (!clean) return null;
  const refMatch = clean.match(/[NSEW]$/i);
  const ref = refMatch ? refMatch[0].toUpperCase() : "";
  const body = clean.replace(/[NSEW°'"\s]+$/i, "").trim();

  // XMP "49,17.13N" or "49,17,7.80N"
  if (/^-?\d+(?:,\d+(?:\.\d+)?){1,2}$/.test(body)) {
    const parts = body.split(",").map(Number);
    if (parts.some((n) => !isFinite(n))) return null;
    const sign = parts[0] < 0 || ref === "S" || ref === "W" ? -1 : 1;
    const d = Math.abs(parts[0]);
    const m = parts[1] || 0;
    const s = parts[2] || 0;
    return sign * (d + m / 60 + s / 3600);
  }

  // ExifTool/FFmpeg DMS e.g. `49 deg 17' 7.80" N`
  const dmsMatch = clean.match(
    /(-?\d+(?:\.\d+)?)\s*(?:deg|°)\s*(\d+(?:\.\d+)?)\s*['′]\s*(\d+(?:\.\d+)?)?\s*["″]?\s*([NSEW])?/i,
  );
  if (dmsMatch) {
    const d = Math.abs(parseFloat(dmsMatch[1]));
    const m = parseFloat(dmsMatch[2]) || 0;
    const s = dmsMatch[3] ? parseFloat(dmsMatch[3]) : 0;
    const dir = (dmsMatch[4] || ref || "").toUpperCase();
    const sign =
      parseFloat(dmsMatch[1]) < 0 || dir === "S" || dir === "W" ? -1 : 1;
    return sign * (d + m / 60 + s / 3600);
  }

  // Plain decimal with optional N/S/E/W
  const decMatch = clean.match(/^(-?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?$/i);
  if (decMatch) {
    let val = parseFloat(decMatch[1]);
    if (!isFinite(val)) return null;
    const dir = (decMatch[2] || "").toUpperCase();
    if (dir === "S" || dir === "W") val = -Math.abs(val);
    else if (dir === "N" || dir === "E") val = Math.abs(val);
    return val;
  }

  return null;
}

export function parseGpsString(
  raw: string | null | undefined,
): GpsCoordinates | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\u0000/g, "");
  if (!trimmed) return null;

  // 1. ISO 6709 concatenated coordinates e.g. +49.2855-123.1116+023.816/
  const isoMatch = trimmed.match(ISO6709_DECIMAL_RE);
  if (isoMatch) {
    const rawLat = isoMatch[1];
    const rawLng = isoMatch[2];
    const latIntDigits = rawLat.slice(1).split(".")[0].length;
    const lngIntDigits = rawLng.slice(1).split(".")[0].length;
    const lat =
      latIntDigits > 2
        ? parseCompactIso6709Component(rawLat, false)
        : parseFloat(rawLat);
    const lng =
      lngIntDigits > 3
        ? parseCompactIso6709Component(rawLng, true)
        : parseFloat(rawLng);
    return validateGpsCoords(lat, lng);
  }

  // 2. Comma/semicolon/slash-separated coordinate pair
  // Avoid breaking XMP "49,17.13N, 123,6.42W" by checking N/S/E/W delimiters first
  const dmsPair = trimmed.match(
    /(.+?[NS])\s*[,;\s]\s*(.+?[EW])/i,
  );
  if (dmsPair) {
    const lat = parseDmsToken(dmsPair[1]);
    const lng = parseDmsToken(dmsPair[2]);
    return validateGpsCoords(lat, lng);
  }

  // Standard "lat, lng" or "lat lng"
  const parts = trimmed.includes(",")
    ? trimmed.split(",").map((p) => p.trim()).filter(Boolean)
    : trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const lat = parseDmsToken(parts[0]);
    const lng = parseDmsToken(parts[1]);
    return validateGpsCoords(lat, lng);
  }

  return null;
}

export function normalizeGpsInput(
  gps?: { lat: number; lng: number } | string | null,
): GpsCoordinates | null {
  if (!gps) return null;
  if (typeof gps === "string") return parseGpsString(gps);
  return validateGpsCoords(gps.lat, gps.lng);
}

// ============================================================================
// Offline City & Region/Country Bounds Reverse-Geocoder
// ============================================================================

interface CityEntry {
  city: string;
  country: string;
  lat: number;
  lng: number;
  radiusKm: number;
}

// Accurate verified coordinates and metro radii for global cities & hubs
const WORLD_CITIES: CityEntry[] = [
  // United States
  { city: "Los Angeles, CA", country: "United States", lat: 34.0522, lng: -118.2437, radiusKm: 55 },
  { city: "San Francisco, CA", country: "United States", lat: 37.7749, lng: -122.4194, radiusKm: 35 },
  { city: "San Jose, CA", country: "United States", lat: 37.3382, lng: -121.8863, radiusKm: 38 },
  { city: "Oakland, CA", country: "United States", lat: 37.8044, lng: -122.2712, radiusKm: 25 },
  { city: "Sacramento, CA", country: "United States", lat: 38.5816, lng: -121.4944, radiusKm: 40 },
  { city: "San Diego, CA", country: "United States", lat: 32.7157, lng: -117.1611, radiusKm: 45 },
  { city: "Santa Barbara, CA", country: "United States", lat: 34.4208, lng: -119.6982, radiusKm: 35 },
  { city: "Monterey, CA", country: "United States", lat: 36.6002, lng: -121.8947, radiusKm: 35 },
  { city: "Yosemite Valley, CA", country: "United States", lat: 37.7456, lng: -119.5936, radiusKm: 45 },
  { city: "Fresno, CA", country: "United States", lat: 36.7378, lng: -119.7871, radiusKm: 40 },
  { city: "Bakersfield, CA", country: "United States", lat: 35.3733, lng: -119.0187, radiusKm: 40 },
  { city: "Palm Springs, CA", country: "United States", lat: 33.8303, lng: -116.5453, radiusKm: 40 },
  { city: "Seattle, WA", country: "United States", lat: 47.6062, lng: -122.3321, radiusKm: 45 },
  { city: "Tacoma, WA", country: "United States", lat: 47.2529, lng: -122.4443, radiusKm: 30 },
  { city: "Spokane, WA", country: "United States", lat: 47.6588, lng: -117.426, radiusKm: 40 },
  { city: "Portland, OR", country: "United States", lat: 45.5152, lng: -122.6784, radiusKm: 45 },
  { city: "Eugene, OR", country: "United States", lat: 44.0521, lng: -123.0868, radiusKm: 35 },
  { city: "Las Vegas, NV", country: "United States", lat: 36.1699, lng: -115.1398, radiusKm: 45 },
  { city: "Reno, NV", country: "United States", lat: 39.5296, lng: -119.8138, radiusKm: 40 },
  { city: "Lake Tahoe, CA/NV", country: "United States", lat: 39.0968, lng: -120.0324, radiusKm: 35 },
  { city: "Phoenix, AZ", country: "United States", lat: 33.4484, lng: -112.074, radiusKm: 55 },
  { city: "Tucson, AZ", country: "United States", lat: 32.2226, lng: -110.9747, radiusKm: 45 },
  { city: "Grand Canyon, AZ", country: "United States", lat: 36.0544, lng: -112.1401, radiusKm: 55 },
  { city: "Flagstaff, AZ", country: "United States", lat: 35.1983, lng: -111.6513, radiusKm: 35 },
  { city: "Salt Lake City, UT", country: "United States", lat: 40.7608, lng: -111.891, radiusKm: 45 },
  { city: "Denver, CO", country: "United States", lat: 39.7392, lng: -104.9903, radiusKm: 50 },
  { city: "Colorado Springs, CO", country: "United States", lat: 38.8339, lng: -104.8214, radiusKm: 35 },
  { city: "Boulder, CO", country: "United States", lat: 40.015, lng: -105.2705, radiusKm: 25 },
  { city: "Albuquerque, NM", country: "United States", lat: 35.0844, lng: -106.6504, radiusKm: 45 },
  { city: "Santa Fe, NM", country: "United States", lat: 35.687, lng: -105.9378, radiusKm: 35 },
  { city: "Boise, ID", country: "United States", lat: 43.615, lng: -116.2023, radiusKm: 40 },
  { city: "Jackson Hole, WY", country: "United States", lat: 43.4799, lng: -110.7624, radiusKm: 45 },
  { city: "Yellowstone, WY", country: "United States", lat: 44.428, lng: -110.5885, radiusKm: 65 },
  { city: "Anchorage, AK", country: "United States", lat: 61.2181, lng: -149.9003, radiusKm: 55 },
  { city: "Honolulu, HI", country: "United States", lat: 21.3069, lng: -157.8583, radiusKm: 45 },
  { city: "Maui, HI", country: "United States", lat: 20.7984, lng: -156.3319, radiusKm: 45 },
  { city: "Dallas, TX", country: "United States", lat: 32.7767, lng: -96.797, radiusKm: 55 },
  { city: "Fort Worth, TX", country: "United States", lat: 32.7555, lng: -97.3308, radiusKm: 38 },
  { city: "Houston, TX", country: "United States", lat: 29.7604, lng: -95.3698, radiusKm: 60 },
  { city: "Austin, TX", country: "United States", lat: 30.2672, lng: -97.7431, radiusKm: 45 },
  { city: "San Antonio, TX", country: "United States", lat: 29.4241, lng: -98.4936, radiusKm: 45 },
  { city: "El Paso, TX", country: "United States", lat: 31.7619, lng: -106.485, radiusKm: 40 },
  { city: "Oklahoma City, OK", country: "United States", lat: 35.4676, lng: -97.5164, radiusKm: 45 },
  { city: "Kansas City, MO", country: "United States", lat: 39.0997, lng: -94.5786, radiusKm: 45 },
  { city: "St. Louis, MO", country: "United States", lat: 38.627, lng: -90.1994, radiusKm: 45 },
  { city: "Minneapolis, MN", country: "United States", lat: 44.9778, lng: -93.265, radiusKm: 45 },
  { city: "Milwaukee, WI", country: "United States", lat: 43.0389, lng: -87.9065, radiusKm: 40 },
  { city: "Chicago, IL", country: "United States", lat: 41.8781, lng: -87.6298, radiusKm: 55 },
  { city: "Detroit, MI", country: "United States", lat: 42.3314, lng: -83.0458, radiusKm: 45 },
  { city: "Indianapolis, IN", country: "United States", lat: 39.7684, lng: -86.1581, radiusKm: 45 },
  { city: "Columbus, OH", country: "United States", lat: 39.9612, lng: -82.9988, radiusKm: 40 },
  { city: "Cleveland, OH", country: "United States", lat: 41.4993, lng: -81.6944, radiusKm: 40 },
  { city: "Cincinnati, OH", country: "United States", lat: 39.1031, lng: -84.512, radiusKm: 40 },
  { city: "Nashville, TN", country: "United States", lat: 36.1627, lng: -86.7816, radiusKm: 45 },
  { city: "Memphis, TN", country: "United States", lat: 35.1495, lng: -90.049, radiusKm: 40 },
  { city: "New Orleans, LA", country: "United States", lat: 29.9511, lng: -90.0715, radiusKm: 45 },
  { city: "Atlanta, GA", country: "United States", lat: 33.749, lng: -84.388, radiusKm: 55 },
  { city: "Charlotte, NC", country: "United States", lat: 35.2271, lng: -80.8431, radiusKm: 45 },
  { city: "Raleigh, NC", country: "United States", lat: 35.7796, lng: -78.6382, radiusKm: 40 },
  { city: "Miami, FL", country: "United States", lat: 25.7617, lng: -80.1918, radiusKm: 50 },
  { city: "Orlando, FL", country: "United States", lat: 28.5383, lng: -81.3792, radiusKm: 45 },
  { city: "Tampa, FL", country: "United States", lat: 27.9506, lng: -82.4572, radiusKm: 45 },
  { city: "Jacksonville, FL", country: "United States", lat: 30.3322, lng: -81.6557, radiusKm: 45 },
  { city: "Washington, DC", country: "United States", lat: 38.9072, lng: -77.0369, radiusKm: 45 },
  { city: "Baltimore, MD", country: "United States", lat: 39.2904, lng: -76.6122, radiusKm: 35 },
  { city: "Philadelphia, PA", country: "United States", lat: 39.9526, lng: -75.1652, radiusKm: 45 },
  { city: "Pittsburgh, PA", country: "United States", lat: 40.4406, lng: -79.9959, radiusKm: 40 },
  { city: "New York, NY", country: "United States", lat: 40.7128, lng: -74.006, radiusKm: 55 },
  { city: "Boston, MA", country: "United States", lat: 42.3601, lng: -71.0589, radiusKm: 45 },

  // Canada
  { city: "Vancouver, BC", country: "Canada", lat: 49.2827, lng: -123.1207, radiusKm: 45 },
  { city: "Victoria, BC", country: "Canada", lat: 48.4284, lng: -123.3656, radiusKm: 35 },
  { city: "Whistler, BC", country: "Canada", lat: 50.1163, lng: -122.9574, radiusKm: 35 },
  { city: "Kelowna, BC", country: "Canada", lat: 49.888, lng: -119.496, radiusKm: 35 },
  { city: "Calgary, AB", country: "Canada", lat: 51.0447, lng: -114.0719, radiusKm: 50 },
  { city: "Banff, AB", country: "Canada", lat: 51.1784, lng: -115.5708, radiusKm: 45 },
  { city: "Edmonton, AB", country: "Canada", lat: 53.5461, lng: -113.4938, radiusKm: 50 },
  { city: "Winnipeg, MB", country: "Canada", lat: 49.8951, lng: -97.1384, radiusKm: 45 },
  { city: "Toronto, ON", country: "Canada", lat: 43.6532, lng: -79.3832, radiusKm: 55 },
  { city: "Ottawa, ON", country: "Canada", lat: 45.4215, lng: -75.6972, radiusKm: 45 },
  { city: "Montreal, QC", country: "Canada", lat: 45.5017, lng: -73.5673, radiusKm: 50 },
  { city: "Quebec City, QC", country: "Canada", lat: 46.8139, lng: -71.208, radiusKm: 45 },
  { city: "Halifax, NS", country: "Canada", lat: 44.6488, lng: -63.5752, radiusKm: 40 },

  // Mexico & Caribbean
  { city: "Tijuana", country: "Mexico", lat: 32.5149, lng: -117.0382, radiusKm: 35 },
  { city: "Mexico City", country: "Mexico", lat: 19.4326, lng: -99.1332, radiusKm: 55 },
  { city: "Guadalajara", country: "Mexico", lat: 20.6597, lng: -103.3496, radiusKm: 45 },
  { city: "Monterrey", country: "Mexico", lat: 25.6866, lng: -100.3161, radiusKm: 45 },
  { city: "Cancun", country: "Mexico", lat: 21.1619, lng: -86.8515, radiusKm: 45 },
  { city: "Cabo San Lucas", country: "Mexico", lat: 22.8905, lng: -109.9167, radiusKm: 40 },
  { city: "Puerto Vallarta", country: "Mexico", lat: 20.6534, lng: -105.2253, radiusKm: 35 },
  { city: "Havana", country: "Cuba", lat: 23.1136, lng: -82.3666, radiusKm: 40 },
  { city: "Nassau", country: "Bahamas", lat: 25.0443, lng: -77.3504, radiusKm: 35 },
  { city: "San Juan", country: "Puerto Rico", lat: 18.4655, lng: -66.1057, radiusKm: 40 },

  // South America
  { city: "Bogota", country: "Colombia", lat: 4.711, lng: -74.0721, radiusKm: 45 },
  { city: "Medellin", country: "Colombia", lat: 6.2442, lng: -75.5812, radiusKm: 40 },
  { city: "Lima", country: "Peru", lat: -12.0464, lng: -77.0428, radiusKm: 45 },
  { city: "Cusco", country: "Peru", lat: -13.5319, lng: -71.9675, radiusKm: 45 },
  { city: "Santiago", country: "Chile", lat: -33.4489, lng: -70.6693, radiusKm: 50 },
  { city: "Buenos Aires", country: "Argentina", lat: -34.6037, lng: -58.3816, radiusKm: 55 },
  { city: "Sao Paulo", country: "Brazil", lat: -23.5505, lng: -46.6333, radiusKm: 55 },
  { city: "Rio de Janeiro", country: "Brazil", lat: -22.9068, lng: -43.1729, radiusKm: 50 },

  // Europe
  { city: "London", country: "United Kingdom", lat: 51.5074, lng: -0.1278, radiusKm: 55 },
  { city: "Manchester", country: "United Kingdom", lat: 53.4808, lng: -2.2426, radiusKm: 40 },
  { city: "Birmingham", country: "United Kingdom", lat: 52.4862, lng: -1.8904, radiusKm: 35 },
  { city: "Edinburgh", country: "United Kingdom", lat: 55.9533, lng: -3.1883, radiusKm: 40 },
  { city: "Glasgow", country: "United Kingdom", lat: 55.8642, lng: -4.2518, radiusKm: 35 },
  { city: "Dublin", country: "Ireland", lat: 53.3498, lng: -6.2603, radiusKm: 45 },
  { city: "Reykjavik", country: "Iceland", lat: 64.1466, lng: -21.9426, radiusKm: 55 },
  { city: "Paris", country: "France", lat: 48.8566, lng: 2.3522, radiusKm: 50 },
  { city: "Nice", country: "France", lat: 43.7102, lng: 7.262, radiusKm: 35 },
  { city: "Lyon", country: "France", lat: 45.764, lng: 4.8357, radiusKm: 40 },
  { city: "Marseille", country: "France", lat: 43.2965, lng: 5.3698, radiusKm: 40 },
  { city: "Brussels", country: "Belgium", lat: 50.8503, lng: 4.3517, radiusKm: 35 },
  { city: "Amsterdam", country: "Netherlands", lat: 52.3676, lng: 4.9041, radiusKm: 40 },
  { city: "Rotterdam", country: "Netherlands", lat: 51.9244, lng: 4.4777, radiusKm: 30 },
  { city: "Berlin", country: "Germany", lat: 52.52, lng: 13.405, radiusKm: 50 },
  { city: "Munich", country: "Germany", lat: 48.1351, lng: 11.582, radiusKm: 45 },
  { city: "Frankfurt", country: "Germany", lat: 50.1109, lng: 8.6821, radiusKm: 40 },
  { city: "Hamburg", country: "Germany", lat: 53.5511, lng: 9.9937, radiusKm: 40 },
  { city: "Zurich", country: "Switzerland", lat: 47.3769, lng: 8.5417, radiusKm: 40 },
  { city: "Geneva", country: "Switzerland", lat: 46.2044, lng: 6.1432, radiusKm: 35 },
  { city: "Vienna", country: "Austria", lat: 48.2082, lng: 16.3738, radiusKm: 45 },
  { city: "Madrid", country: "Spain", lat: 40.4168, lng: -3.7038, radiusKm: 50 },
  { city: "Barcelona", country: "Spain", lat: 41.3874, lng: 2.1686, radiusKm: 45 },
  { city: "Seville", country: "Spain", lat: 37.3891, lng: -5.9845, radiusKm: 40 },
  { city: "Lisbon", country: "Portugal", lat: 38.7223, lng: -9.1393, radiusKm: 40 },
  { city: "Porto", country: "Portugal", lat: 41.1579, lng: -8.6291, radiusKm: 35 },
  { city: "Rome", country: "Italy", lat: 41.9028, lng: 12.4964, radiusKm: 50 },
  { city: "Milan", country: "Italy", lat: 45.4642, lng: 9.19, radiusKm: 45 },
  { city: "Venice", country: "Italy", lat: 45.4408, lng: 12.3155, radiusKm: 35 },
  { city: "Florence", country: "Italy", lat: 43.7696, lng: 11.2558, radiusKm: 35 },
  { city: "Naples", country: "Italy", lat: 40.8518, lng: 14.2681, radiusKm: 40 },
  { city: "Athens", country: "Greece", lat: 37.9838, lng: 23.7275, radiusKm: 45 },
  { city: "Santorini", country: "Greece", lat: 36.3932, lng: 25.4615, radiusKm: 25 },
  { city: "Prague", country: "Czechia", lat: 50.0755, lng: 14.4378, radiusKm: 40 },
  { city: "Budapest", country: "Hungary", lat: 47.4979, lng: 19.0402, radiusKm: 45 },
  { city: "Warsaw", country: "Poland", lat: 52.2297, lng: 21.0122, radiusKm: 45 },
  { city: "Krakow", country: "Poland", lat: 50.0647, lng: 19.945, radiusKm: 35 },
  { city: "Copenhagen", country: "Denmark", lat: 55.6761, lng: 12.5683, radiusKm: 40 },
  { city: "Oslo", country: "Norway", lat: 59.9139, lng: 10.7522, radiusKm: 45 },
  { city: "Stockholm", country: "Sweden", lat: 59.3293, lng: 18.0686, radiusKm: 45 },
  { city: "Helsinki", country: "Finland", lat: 60.1699, lng: 24.9384, radiusKm: 40 },
  { city: "Istanbul", country: "Turkey", lat: 41.0082, lng: 28.9784, radiusKm: 55 },
  { city: "Moscow", country: "Russia", lat: 55.7558, lng: 37.6173, radiusKm: 60 },

  // Middle East & Africa
  { city: "Dubai", country: "UAE", lat: 25.2048, lng: 55.2708, radiusKm: 50 },
  { city: "Abu Dhabi", country: "UAE", lat: 24.4539, lng: 54.3773, radiusKm: 45 },
  { city: "Doha", country: "Qatar", lat: 25.2854, lng: 51.531, radiusKm: 40 },
  { city: "Tel Aviv", country: "Israel", lat: 32.0853, lng: 34.7818, radiusKm: 35 },
  { city: "Jerusalem", country: "Israel", lat: 31.7683, lng: 35.2137, radiusKm: 30 },
  { city: "Cairo", country: "Egypt", lat: 30.0444, lng: 31.2357, radiusKm: 50 },
  { city: "Marrakech", country: "Morocco", lat: 31.6295, lng: -7.9811, radiusKm: 40 },
  { city: "Nairobi", country: "Kenya", lat: -1.2921, lng: 36.8219, radiusKm: 45 },
  { city: "Cape Town", country: "South Africa", lat: -33.9249, lng: 18.4241, radiusKm: 50 },
  { city: "Johannesburg", country: "South Africa", lat: -26.2041, lng: 28.0473, radiusKm: 50 },

  // Asia & Oceania
  { city: "Tokyo", country: "Japan", lat: 35.6762, lng: 139.6503, radiusKm: 55 },
  { city: "Yokohama", country: "Japan", lat: 35.4437, lng: 139.638, radiusKm: 30 },
  { city: "Osaka", country: "Japan", lat: 34.6937, lng: 135.5023, radiusKm: 40 },
  { city: "Kyoto", country: "Japan", lat: 35.0116, lng: 135.7681, radiusKm: 35 },
  { city: "Sapporo", country: "Japan", lat: 43.0618, lng: 141.3545, radiusKm: 45 },
  { city: "Seoul", country: "South Korea", lat: 37.5665, lng: 126.978, radiusKm: 50 },
  { city: "Busan", country: "South Korea", lat: 35.1796, lng: 129.0756, radiusKm: 40 },
  { city: "Beijing", country: "China", lat: 39.9042, lng: 116.4074, radiusKm: 60 },
  { city: "Shanghai", country: "China", lat: 31.2304, lng: 121.4737, radiusKm: 55 },
  { city: "Shenzhen", country: "China", lat: 22.5431, lng: 114.0579, radiusKm: 38 },
  { city: "Guangzhou", country: "China", lat: 23.1291, lng: 113.2644, radiusKm: 45 },
  { city: "Hong Kong", country: "Hong Kong", lat: 22.3193, lng: 114.1694, radiusKm: 32 },
  { city: "Taipei", country: "Taiwan", lat: 25.033, lng: 121.5654, radiusKm: 45 },
  { city: "Bangkok", country: "Thailand", lat: 13.7563, lng: 100.5018, radiusKm: 50 },
  { city: "Phuket", country: "Thailand", lat: 7.8804, lng: 98.3923, radiusKm: 40 },
  { city: "Ho Chi Minh City", country: "Vietnam", lat: 10.8231, lng: 106.6297, radiusKm: 45 },
  { city: "Hanoi", country: "Vietnam", lat: 21.0278, lng: 105.8342, radiusKm: 45 },
  { city: "Singapore", country: "Singapore", lat: 1.3521, lng: 103.8198, radiusKm: 35 },
  { city: "Kuala Lumpur", country: "Malaysia", lat: 3.139, lng: 101.6869, radiusKm: 45 },
  { city: "Bali / Denpasar", country: "Indonesia", lat: -8.6705, lng: 115.2126, radiusKm: 50 },
  { city: "Jakarta", country: "Indonesia", lat: -6.2088, lng: 106.8456, radiusKm: 50 },
  { city: "Manila", country: "Philippines", lat: 14.5995, lng: 120.9842, radiusKm: 45 },
  { city: "Mumbai", country: "India", lat: 19.076, lng: 72.8777, radiusKm: 50 },
  { city: "New Delhi", country: "India", lat: 28.6139, lng: 77.209, radiusKm: 55 },
  { city: "Bengaluru", country: "India", lat: 12.9716, lng: 77.5946, radiusKm: 45 },
  { city: "Sydney", country: "Australia", lat: -33.8688, lng: 151.2093, radiusKm: 55 },
  { city: "Melbourne", country: "Australia", lat: -37.8136, lng: 144.9631, radiusKm: 55 },
  { city: "Brisbane", country: "Australia", lat: -27.4698, lng: 153.0251, radiusKm: 45 },
  { city: "Perth", country: "Australia", lat: -31.9505, lng: 115.8605, radiusKm: 45 },
  { city: "Auckland", country: "New Zealand", lat: -36.8485, lng: 174.7633, radiusKm: 45 },
  { city: "Queenstown", country: "New Zealand", lat: -45.0312, lng: 168.6626, radiusKm: 40 },
];

export interface CountryBound {
  country: string;
  region?: string;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

// Ordered from smallest / island / enclave regions to broader country regions
export const COUNTRY_BOUNDS: CountryBound[] = [
  { country: "Singapore", minLat: 1.15, maxLat: 1.48, minLng: 103.6, maxLng: 104.1 },
  { country: "Hong Kong", minLat: 22.15, maxLat: 22.58, minLng: 113.82, maxLng: 114.45 },
  { country: "Taiwan", minLat: 21.85, maxLat: 25.35, minLng: 119.95, maxLng: 122.05 },
  { country: "United States", region: "Hawaii", minLat: 18.8, maxLat: 22.35, minLng: -160.3, maxLng: -154.7 },
  { country: "Puerto Rico", minLat: 17.85, maxLat: 18.55, minLng: -67.35, maxLng: -65.2 },
  { country: "Iceland", minLat: 63.2, maxLat: 66.6, minLng: -24.6, maxLng: -13.4 },
  { country: "Ireland", minLat: 51.35, maxLat: 55.45, minLng: -10.7, maxLng: -5.9 },
  { country: "Switzerland", minLat: 45.8, maxLat: 47.82, minLng: 5.95, maxLng: 10.5 },
  { country: "Netherlands", minLat: 50.75, maxLat: 53.6, minLng: 3.3, maxLng: 7.25 },
  { country: "Belgium", minLat: 49.49, maxLat: 51.51, minLng: 2.52, maxLng: 6.41 },
  { country: "Denmark", minLat: 54.5, maxLat: 57.8, minLng: 8.0, maxLng: 15.2 },
  { country: "Austria", minLat: 46.37, maxLat: 49.03, minLng: 9.53, maxLng: 17.17 },
  { country: "Portugal", minLat: 36.9, maxLat: 42.16, minLng: -9.55, maxLng: -6.18 },
  { country: "United Kingdom", minLat: 49.85, maxLat: 60.9, minLng: -8.65, maxLng: 1.8 },
  { country: "South Korea", minLat: 33.1, maxLat: 38.62, minLng: 124.6, maxLng: 131.0 },
  { country: "Japan", minLat: 24.0, maxLat: 45.6, minLng: 122.9, maxLng: 145.9 },
  { country: "Italy", minLat: 36.6, maxLat: 47.1, minLng: 6.6, maxLng: 18.6 },
  { country: "Spain", minLat: 35.9, maxLat: 43.8, minLng: -9.35, maxLng: 4.35 },
  { country: "France", minLat: 41.3, maxLat: 51.1, minLng: -5.2, maxLng: 9.6 },
  { country: "Germany", minLat: 47.27, maxLat: 55.1, minLng: 5.85, maxLng: 15.05 },
  { country: "Greece", minLat: 34.8, maxLat: 41.75, minLng: 19.35, maxLng: 29.65 },
  { country: "Poland", minLat: 49.0, maxLat: 54.85, minLng: 14.1, maxLng: 24.15 },
  { country: "Norway", minLat: 57.9, maxLat: 71.2, minLng: 4.5, maxLng: 31.2 },
  { country: "Sweden", minLat: 55.3, maxLat: 69.1, minLng: 10.9, maxLng: 24.2 },
  { country: "Finland", minLat: 59.7, maxLat: 70.1, minLng: 19.5, maxLng: 31.6 },
  { country: "UAE", minLat: 22.6, maxLat: 26.1, minLng: 51.5, maxLng: 56.4 },
  { country: "Israel", minLat: 29.45, maxLat: 33.35, minLng: 34.2, maxLng: 35.9 },
  { country: "Turkey", minLat: 35.8, maxLat: 42.15, minLng: 25.6, maxLng: 44.85 },
  { country: "Thailand", minLat: 5.6, maxLat: 20.5, minLng: 97.3, maxLng: 105.65 },
  { country: "Vietnam", minLat: 8.4, maxLat: 23.4, minLng: 102.1, maxLng: 109.5 },
  { country: "Philippines", minLat: 4.5, maxLat: 21.2, minLng: 116.8, maxLng: 126.7 },
  { country: "Malaysia", minLat: 0.85, maxLat: 7.4, minLng: 99.6, maxLng: 119.3 },
  { country: "Indonesia", minLat: -11.1, maxLat: 6.1, minLng: 95.0, maxLng: 141.0 },
  { country: "New Zealand", minLat: -47.4, maxLat: -34.0, minLng: 166.2, maxLng: 178.7 },
  { country: "United States", region: "California", minLat: 32.5, maxLat: 42.0, minLng: -124.5, maxLng: -114.1 },
  { country: "United States", region: "Pacific Northwest", minLat: 42.0, maxLat: 49.0, minLng: -124.8, maxLng: -116.4 },
  { country: "United States", region: "Alaska", minLat: 51.2, maxLat: 71.5, minLng: -179.2, maxLng: -129.9 },
  { country: "Canada", region: "British Columbia", minLat: 48.3, maxLat: 60.0, minLng: -139.1, maxLng: -114.05 },
  { country: "United States", minLat: 24.4, maxLat: 49.4, minLng: -125.0, maxLng: -66.9 },
  { country: "Canada", minLat: 41.6, maxLat: 83.2, minLng: -141.0, maxLng: -52.6 },
  { country: "Mexico", minLat: 14.5, maxLat: 32.72, minLng: -117.15, maxLng: -86.7 },
  { country: "Colombia", minLat: -4.25, maxLat: 12.6, minLng: -79.1, maxLng: -66.8 },
  { country: "Peru", minLat: -18.35, maxLat: -0.02, minLng: -81.4, maxLng: -68.6 },
  { country: "Chile", minLat: -56.0, maxLat: -17.5, minLng: -75.7, maxLng: -66.4 },
  { country: "Argentina", minLat: -55.2, maxLat: -21.7, minLng: -73.6, maxLng: -53.6 },
  { country: "Brazil", minLat: -33.8, maxLat: 5.3, minLng: -74.0, maxLng: -34.7 },
  { country: "Egypt", minLat: 22.0, maxLat: 31.7, minLng: 24.7, maxLng: 36.9 },
  { country: "South Africa", minLat: -34.9, maxLat: -22.1, minLng: 16.4, maxLng: 32.9 },
  { country: "India", minLat: 6.7, maxLat: 35.6, minLng: 68.1, maxLng: 97.4 },
  { country: "China", minLat: 18.1, maxLat: 53.6, minLng: 73.5, maxLng: 134.8 },
  { country: "Australia", minLat: -43.7, maxLat: -10.6, minLng: 113.3, maxLng: 153.7 },
];

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Never more than the real distance, and far quicker: how far apart two latitudes are. */
const minDistanceKm = (lat1: number, lat2: number): number => Math.abs(lat1 - lat2) * 111.19;

interface OceanBox {
  name: string;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  /** Optional priority override: checked before coarse COUNTRY_BOUNDS rectangles */
  overrideCountryBox?: boolean;
}

// Well-known open-water cruise seas & gulfs that can sit inside coarse country bounding boxes
const OPEN_WATER_BOXES: OceanBox[] = [
  // Gulf of Mexico (open water east of Texas/Mexico, south of LA/MS/AL, west of FL)
  { name: "Gulf of Mexico", minLat: 19.5, maxLat: 28.9, minLng: -96.2, maxLng: -82.8, overrideCountryBox: true },
  // Caribbean Sea
  { name: "Caribbean Sea", minLat: 10.2, maxLat: 19.2, minLng: -85.5, maxLng: -61.2, overrideCountryBox: true },
  { name: "Caribbean Sea", minLat: 19.2, maxLat: 21.8, minLng: -84.0, maxLng: -75.0, overrideCountryBox: true },
  // Atlantic off SE US & Bahamas corridor
  { name: "North Atlantic Ocean", minLat: 24.0, maxLat: 35.0, minLng: -75.0, maxLng: -60.0, overrideCountryBox: true },
  { name: "North Atlantic Ocean", minLat: 35.0, maxLat: 40.5, minLng: -73.0, maxLng: -60.0, overrideCountryBox: true },
  // Open Pacific off California / Baja California
  { name: "North Pacific Ocean", minLat: 23.0, maxLat: 32.3, minLng: -128.0, maxLng: -117.5, overrideCountryBox: true },
  { name: "North Pacific Ocean", minLat: 32.3, maxLat: 40.0, minLng: -128.0, maxLng: -124.2, overrideCountryBox: true },
  // Gulf of Alaska (south of Anchorage/mainland AK)
  { name: "Gulf of Alaska", minLat: 54.0, maxLat: 59.5, minLng: -152.0, maxLng: -136.5, overrideCountryBox: true },
  // Mediterranean Sea
  { name: "Mediterranean Sea", minLat: 32.0, maxLat: 41.2, minLng: -4.8, maxLng: 10.5, overrideCountryBox: true },
  { name: "Mediterranean Sea", minLat: 31.5, maxLat: 39.2, minLng: 11.2, maxLng: 20.5, overrideCountryBox: true },
  { name: "Mediterranean Sea", minLat: 31.6, maxLat: 36.2, minLng: 21.5, maxLng: 34.0, overrideCountryBox: true },
  // Aegean / Ionian / Adriatic
  { name: "Aegean Sea", minLat: 35.5, maxLat: 40.2, minLng: 23.9, maxLng: 26.8, overrideCountryBox: true },
  { name: "Adriatic Sea", minLat: 40.4, maxLat: 45.2, minLng: 13.0, maxLng: 18.8, overrideCountryBox: true },
  // Red Sea & Arabian Sea & Persian Gulf
  { name: "Red Sea", minLat: 13.0, maxLat: 28.0, minLng: 33.5, maxLng: 42.5, overrideCountryBox: true },
  { name: "Arabian Sea", minLat: 5.0, maxLat: 24.0, minLng: 55.0, maxLng: 72.5, overrideCountryBox: true },
  { name: "Bay of Bengal", minLat: 5.0, maxLat: 21.5, minLng: 81.5, maxLng: 96.5, overrideCountryBox: true },
  // Sea of Japan & Philippine Sea & South China Sea
  { name: "Sea of Japan", minLat: 36.0, maxLat: 44.0, minLng: 129.8, maxLng: 136.0, overrideCountryBox: true },
  { name: "Philippine Sea", minLat: 10.0, maxLat: 32.0, minLng: 127.0, maxLng: 145.0, overrideCountryBox: true },
  { name: "South China Sea", minLat: 5.0, maxLat: 21.2, minLng: 109.5, maxLng: 118.8, overrideCountryBox: true },
  // Bering Sea
  { name: "Bering Sea", minLat: 52.0, maxLat: 65.5, minLng: -179.9, maxLng: -162.0, overrideCountryBox: true },
  // Tasman Sea & Coral Sea
  { name: "Tasman Sea", minLat: -46.0, maxLat: -31.0, minLng: 152.5, maxLng: 171.0, overrideCountryBox: true },
  { name: "Coral Sea", minLat: -26.0, maxLat: -11.0, minLng: 147.0, maxLng: 166.0, overrideCountryBox: true },
];

function detectOceanName(lat: number, lng: number): string {
  // Check specific seas/gulfs first
  for (const box of OPEN_WATER_BOXES) {
    if (lat >= box.minLat && lat <= box.maxLat && lng >= box.minLng && lng <= box.maxLng) {
      return box.name;
    }
  }
  if (lat >= 66.5) return "Arctic Ocean";
  if (lat <= -60.0) return "Southern Ocean";

  // Regional sub-seas
  if (lat >= 41.0 && lat <= 46.8 && lng >= 27.5 && lng <= 41.8) return "Black Sea";
  if (lat >= 51.0 && lat <= 61.0 && lng >= -2.5 && lng <= 8.5) return "North Sea";
  if (lat >= 54.0 && lat <= 65.8 && lng >= 10.5 && lng <= 30.0) return "Baltic Sea";
  if (lat >= 23.8 && lat <= 30.0 && lng >= 48.0 && lng <= 56.3) return "Persian Gulf";
  if (lat >= 22.0 && lat <= 31.8 && lng >= -114.5 && lng <= -107.0) return "Gulf of California";
  if (lat >= 24.0 && lat <= 42.0 && lng >= 118.0 && lng <= 127.0) return "East China Sea";
  if (lat >= -10.0 && lat <= 4.0 && lng >= 105.0 && lng <= 120.0) return "Java Sea";
  if (lat >= 58.0 && lat <= 68.0 && lng >= -95.0 && lng <= -76.0) return "Hudson Bay";
  if (lat >= 53.0 && lat <= 66.0 && lng >= -63.0 && lng <= -45.0) return "Labrador Sea";
  if (lat >= 48.0 && lat <= 70.0 && lng >= -25.0 && lng <= 10.0) return "Norwegian / North Atlantic Ocean";

  // Major ocean basins
  // Indian Ocean: roughly 20°E to 147°E south of Asia
  if (lat < 30.0 && lng >= 20.0 && lng <= 115.0) return "Indian Ocean";
  if (lat < -10.0 && lng > 115.0 && lng <= 147.0) return "Indian Ocean";

  // Atlantic Ocean: Americas east coast (~-100 to -60 depending on lat) to Europe/Africa (~20°E)
  const westAtlanticEdge = lat > 18 ? -98 : -70;
  if (lng >= westAtlanticEdge && lng <= 20.0) {
    return lat >= 0 ? "North Atlantic Ocean" : "South Atlantic Ocean";
  }

  // Everything else is Pacific Ocean
  return lat >= 0 ? "North Pacific Ocean" : "South Pacific Ocean";
}

const COMPASS_16 = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
];

/** Returns compass bearing from (lat1, lng1) -> (lat2, lng2) as N/NE/E/... */
function computeCompassBearing(lat1: number, lng1: number, lat2: number, lng2: number): string {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const deg = (toDeg(Math.atan2(y, x)) + 360) % 360;
  return COMPASS_16[Math.round(deg / 22.5) % 16];
}

function getOfflineCityRadiusKm(pop: number): number {
  if (pop >= 5_000_000) return 55;
  if (pop >= 1_000_000) return 42;
  if (pop >= 250_000) return 28;
  if (pop >= 50_000) return 20;
  return 14;
}

function findNearestCity(
  lat: number,
  lng: number,
): { city: CityEntry; distanceKm: number; bearing: string } {
  const offline = findNearestOfflineCity(lat, lng);
  if (offline) {
    const cityName =
      offline.city.state && offline.city.state !== offline.city.name
        ? `${offline.city.name}, ${offline.city.state}`
        : offline.city.name;
    const entry: CityEntry = {
      city: cityName,
      country: offline.city.country === "United States of America" ? "United States" : offline.city.country,
      lat: offline.city.lat,
      lng: offline.city.lng,
      radiusKm: getOfflineCityRadiusKm(offline.city.pop),
    };
    const bearing = computeCompassBearing(entry.lat, entry.lng, lat, lng);
    return { city: entry, distanceKm: offline.distanceKm, bearing };
  }
  let nearest = WORLD_CITIES[0];
  let bestDist = Infinity;
  for (const entry of WORLD_CITIES) {
    if (minDistanceKm(lat, entry.lat) > bestDist) continue;
    const dist = haversineKm(lat, lng, entry.lat, entry.lng);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = entry;
    }
  }
  const bearing = computeCompassBearing(nearest.lat, nearest.lng, lat, lng);
  return { city: nearest, distanceKm: bestDist, bearing };
}

function formatOceanResult(
  oceanName: string,
  lat: number,
  lng: number,
): ReverseGeocodeResult {
  const nearest = findNearestCity(lat, lng);
  const distKm = Math.round(nearest.distanceKm);
  const distMi = Math.round(nearest.distanceKm * 0.621371);
  const nearestCityLabel = `${nearest.city.city}, ${nearest.city.country}`;
  const label = `${oceanName} · ~${distMi.toLocaleString()} mi (${distKm.toLocaleString()} km) ${nearest.bearing} of ${nearestCityLabel}`;
  return {
    city: null,
    country: null,
    label,
    isOcean: true,
    oceanName,
    nearestCity: nearest.city.city,
    nearestCityCountry: nearest.city.country,
    nearestCityDistanceKm: distKm,
    nearestCityBearing: nearest.bearing,
  };
}

const REVERSE_GEO_CACHE_MAX = 30_000;
const reverseGeoCache = new Map<string, ReverseGeocodeResult>();

export function reverseGeocodeCoords(
  coords: GpsCoordinates | null | undefined,
): ReverseGeocodeResult {
  const valid = coords ? validateGpsCoords(coords.lat, coords.lng) : null;
  if (!valid) {
    return { city: null, country: null, label: null };
  }

  const citiesReady = getOfflineCitiesSync().length > 0 ? 1 : 0;
  const cacheKey = `${citiesReady}:${Math.round(valid.lat * 1000)}:${Math.round(valid.lng * 1000)}`;
  const cached = reverseGeoCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const storeResult = (res: ReverseGeocodeResult): ReverseGeocodeResult => {
    if (reverseGeoCache.size >= REVERSE_GEO_CACHE_MAX) {
      reverseGeoCache.clear();
    }
    reverseGeoCache.set(cacheKey, res);
    return res;
  };

  // Prefer the built-in 7,342-city global offline database when hydrated
  if (citiesReady) {
    const offlineNearest = findNearestOfflineCity(valid.lat, valid.lng);
    if (offlineNearest) {
      const matchRadius = getOfflineCityRadiusKm(offlineNearest.city.pop);
      if (offlineNearest.distanceKm <= matchRadius) {
        const c = offlineNearest.city;
        const country = c.country === "United States of America" ? "United States" : c.country;
        const city = c.state && c.state !== c.name ? `${c.name}, ${c.state}` : c.name;
        const label = country ? `${city}, ${country}` : city;
        return storeResult({ city, country: country || null, label, isOcean: false });
      }
    }
  }

  let bestCity: CityEntry | null = null;
  let bestDistKm = Infinity;

  for (const entry of WORLD_CITIES) {
    if (minDistanceKm(valid.lat, entry.lat) > entry.radiusKm) continue;
    const dist = haversineKm(valid.lat, valid.lng, entry.lat, entry.lng);
    if (dist <= entry.radiusKm && dist < bestDistKm) {
      bestDistKm = dist;
      bestCity = entry;
    }
  }

  if (bestCity) {
    const label = `${bestCity.city}, ${bestCity.country}`;
    return storeResult({ city: bestCity.city, country: bestCity.country, label, isOcean: false });
  }

  // Check explicit open-water cruise seas/gulfs before coarse rectangular country bounds
  for (const box of OPEN_WATER_BOXES) {
    if (
      box.overrideCountryBox &&
      valid.lat >= box.minLat &&
      valid.lat <= box.maxLat &&
      valid.lng >= box.minLng &&
      valid.lng <= box.maxLng
    ) {
      // Guard: ensure small island hubs (e.g. Bahamas, Puerto Rico, Singapore, Hawaii, Taiwan) stay land
      const inSmallIsland = COUNTRY_BOUNDS.some(
        (b) =>
          (b.country === "Puerto Rico" ||
            b.country === "Singapore" ||
            b.country === "Hong Kong" ||
            b.country === "Taiwan" ||
            b.region === "Hawaii") &&
          valid.lat >= b.minLat &&
          valid.lat <= b.maxLat &&
          valid.lng >= b.minLng &&
          valid.lng <= b.maxLng,
      );
      if (!inSmallIsland) {
        return storeResult(formatOceanResult(box.name, valid.lat, valid.lng));
      }
    }
  }

  for (const b of COUNTRY_BOUNDS) {
    if (
      valid.lat >= b.minLat &&
      valid.lat <= b.maxLat &&
      valid.lng >= b.minLng &&
      valid.lng <= b.maxLng
    ) {
      const label = b.region ? `${b.region}, ${b.country}` : b.country;
      return storeResult({ city: b.region || null, country: b.country, label, isOcean: false });
    }
  }

  // Outside all land regions -> Ocean location with nearest major city for cruises
  const oceanName = detectOceanName(valid.lat, valid.lng);
  return storeResult(formatOceanResult(oceanName, valid.lat, valid.lng));
}

// ============================================================================
// Binary Container & EXIF/XMP Real GPS Extractors
// ============================================================================

async function readFileSliceFast(
  file: File,
  start: number,
  end: number,
  timeoutMs: number = 3000,
): Promise<ArrayBuffer> {
  const fileSize = file.size || 0;
  const safeStart = Math.max(0, start);
  const safeEnd = fileSize > 0 ? Math.min(fileSize, Math.max(safeStart, end)) : Math.max(safeStart, end);
  if (safeEnd <= safeStart) return new ArrayBuffer(0);
  const tauriPath = (file as any)?.__tauriPath || (file as any)?.absolutePath;
  const p = tauriPath
    ? readNativeFileSlice(tauriPath, safeStart, safeEnd)
    : file.slice(safeStart, safeEnd).arrayBuffer();
  return await Promise.race([
    p,
    new Promise<ArrayBuffer>((_, rej) =>
      setTimeout(() => rej(new Error("GPS slice read timeout")), timeoutMs),
    ),
  ]);
}

function readAscii(view: DataView, offset: number, maxBytes: number): string {
  let out = "";
  const limit = Math.min(view.byteLength, offset + maxBytes);
  for (let i = offset; i < limit; i++) {
    const c = view.getUint8(i);
    if (c === 0) break;
    if (c >= 32 && c < 127) out += String.fromCharCode(c);
  }
  return out.trim();
}

function readExifString(
  view: DataView,
  tiffOffset: number,
  entryOffset: number,
  littleEndian: boolean,
): string {
  const count = view.getUint32(entryOffset + 4, littleEndian);
  if (count === 0 || count > 256) return "";
  if (count <= 4) {
    return readAscii(view, entryOffset + 8, count);
  }
  const rel = view.getUint32(entryOffset + 8, littleEndian);
  const abs = tiffOffset + rel;
  if (abs < 0 || abs >= view.byteLength) return "";
  return readAscii(view, abs, count);
}

function readRational(
  view: DataView,
  offset: number,
  littleEndian: boolean,
  isSigned: boolean = false,
): number | null {
  if (offset < 0 || offset + 8 > view.byteLength) return null;
  const num = isSigned
    ? view.getInt32(offset, littleEndian)
    : view.getUint32(offset, littleEndian);
  const den = isSigned
    ? view.getInt32(offset + 4, littleEndian)
    : view.getUint32(offset + 4, littleEndian);
  if (!den) return null;
  return num / den;
}

function parseExifCoordValue(
  view: DataView,
  tiffOffset: number,
  entryOffset: number,
  littleEndian: boolean,
  ref: string,
): number | null {
  const tagType = view.getUint16(entryOffset + 2, littleEndian);
  const count = view.getUint32(entryOffset + 4, littleEndian);

  // ASCII string coordinate (tagType === 2)
  if (tagType === 2) {
    const str = readExifString(view, tiffOffset, entryOffset, littleEndian);
    const val = parseDmsToken(str);
    if (val === null) return null;
    if ((ref === "S" || ref === "W") && val > 0) return -val;
    return val;
  }

  // Float (11) or Double (12)
  if (tagType === 11 && count >= 1) {
    const val = view.getFloat32(entryOffset + 8, littleEndian);
    if (!isFinite(val)) return null;
    if ((ref === "S" || ref === "W") && val > 0) return -val;
    return val;
  }

  const valOffset = tiffOffset + view.getUint32(entryOffset + 8, littleEndian);
  if (tagType === 12 && count >= 1 && valOffset >= 0 && valOffset + 8 <= view.byteLength) {
    const val = view.getFloat64(valOffset, littleEndian);
    if (!isFinite(val)) return null;
    if ((ref === "S" || ref === "W") && val > 0) return -val;
    return val;
  }

  // Rational (5) or SRational (10)
  if (tagType === 5 || tagType === 10) {
    const signed = tagType === 10;
    if (count === 1) {
      const val = readRational(view, valOffset, littleEndian, signed);
      if (val === null) return null;
      if ((ref === "S" || ref === "W") && val > 0) return -val;
      return val;
    }
    if (count >= 3) {
      const d = readRational(view, valOffset, littleEndian, signed);
      const m = readRational(view, valOffset + 8, littleEndian, signed);
      const s = readRational(view, valOffset + 16, littleEndian, signed);
      if (d === null || m === null || s === null) return null;
      let deg = Math.abs(d) + Math.abs(m) / 60 + Math.abs(s) / 3600;
      if (d < 0 || ref === "S" || ref === "W") deg = -deg;
      return isFinite(deg) ? deg : null;
    }
  }

  return null;
}

function parseTiffBlockForExif(
  view: DataView,
  tiffOffset: number,
): {
  gps: GpsCoordinates | null;
  cameraModel: string | null;
  exposureTime: string | null;
} {
  const out = {
    gps: null as GpsCoordinates | null,
    cameraModel: null as string | null,
    exposureTime: null as string | null,
  };
  if (tiffOffset < 0 || tiffOffset + 8 > view.byteLength) return out;
  const byteOrder = view.getUint16(tiffOffset);
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return out;
  const le = byteOrder === 0x4949;
  const ifd0Rel = view.getUint32(tiffOffset + 4, le);
  const ifd0 = tiffOffset + ifd0Rel;
  if (ifd0 < tiffOffset || ifd0 + 2 > view.byteLength) return out;

  let make = "";
  let model = "";
  let exifIfd: number | null = null;
  let gpsIfd: number | null = null;

  const num0 = view.getUint16(ifd0, le);
  for (let i = 0, p = ifd0 + 2; i < num0 && p + 12 <= view.byteLength; i++, p += 12) {
    const tag = view.getUint16(p, le);
    if (tag === 0x010f) make = readExifString(view, tiffOffset, p, le);
    else if (tag === 0x0110) model = readExifString(view, tiffOffset, p, le);
    else if (tag === 0x8769) exifIfd = tiffOffset + view.getUint32(p + 8, le);
    else if (tag === 0x8825) gpsIfd = tiffOffset + view.getUint32(p + 8, le);
  }

  if (model || make) {
    out.cameraModel =
      model && make && !model.toLowerCase().startsWith(make.toLowerCase())
        ? `${make} ${model}`.trim()
        : (model || make).trim();
  }

  if (exifIfd !== null && exifIfd >= tiffOffset && exifIfd + 2 <= view.byteLength) {
    const numE = view.getUint16(exifIfd, le);
    for (let i = 0, p = exifIfd + 2; i < numE && p + 12 <= view.byteLength; i++, p += 12) {
      const tag = view.getUint16(p, le);
      if (tag === 0x829a) {
        const expOffset = tiffOffset + view.getUint32(p + 8, le);
        const val = readRational(view, expOffset, le);
        if (val && val > 0) {
          out.exposureTime =
            val < 1 ? `1/${Math.round(1 / val)}s` : `${val.toFixed(1)}s`;
        }
      }
    }
  }

  if (gpsIfd !== null && gpsIfd >= tiffOffset && gpsIfd + 2 <= view.byteLength) {
    const numG = view.getUint16(gpsIfd, le);
    let latRef = "";
    let lngRef = "";
    let latEntry: number | null = null;
    let lngEntry: number | null = null;

    for (let i = 0, p = gpsIfd + 2; i < numG && p + 12 <= view.byteLength; i++, p += 12) {
      const tag = view.getUint16(p, le);
      if (tag === 0x0001) {
        latRef = readExifString(view, tiffOffset, p, le).toUpperCase().slice(0, 1);
      } else if (tag === 0x0002) {
        latEntry = p;
      } else if (tag === 0x0003) {
        lngRef = readExifString(view, tiffOffset, p, le).toUpperCase().slice(0, 1);
      } else if (tag === 0x0004) {
        lngEntry = p;
      }
    }

    if (latEntry !== null && lngEntry !== null) {
      const lat = parseExifCoordValue(view, tiffOffset, latEntry, le, latRef);
      const lng = parseExifCoordValue(view, tiffOffset, lngEntry, le, lngRef);
      out.gps = validateGpsCoords(lat, lng);
    }
  }

  return out;
}

function parseXmpStringForGps(xmpText: string): {
  gps: GpsCoordinates | null;
  cameraModel: string | null;
} {
  let gps: GpsCoordinates | null = null;
  let cameraModel: string | null = null;

  const latMatch = xmpText.match(
    /(?:exif:GPSLatitude\s*=\s*["']([^"']+)["']|<exif:GPSLatitude>([^<]+)<\/exif:GPSLatitude>)/i,
  );
  const lngMatch = xmpText.match(
    /(?:exif:GPSLongitude\s*=\s*["']([^"']+)["']|<exif:GPSLongitude>([^<]+)<\/exif:GPSLongitude>)/i,
  );
  const latRefMatch = xmpText.match(
    /(?:exif:GPSLatitudeRef\s*=\s*["']([^"']+)["']|<exif:GPSLatitudeRef>([^<]+)<\/exif:GPSLatitudeRef>)/i,
  );
  const lngRefMatch = xmpText.match(
    /(?:exif:GPSLongitudeRef\s*=\s*["']([^"']+)["']|<exif:GPSLongitudeRef>([^<]+)<\/exif:GPSLongitudeRef>)/i,
  );

  const rawLat = (latMatch?.[1] || latMatch?.[2] || "").trim();
  const rawLng = (lngMatch?.[1] || lngMatch?.[2] || "").trim();
  if (rawLat && rawLng) {
    const latRef = (latRefMatch?.[1] || latRefMatch?.[2] || "").trim().toUpperCase();
    const lngRef = (lngRefMatch?.[1] || lngRefMatch?.[2] || "").trim().toUpperCase();
    let lat = parseDmsToken(rawLat);
    let lng = parseDmsToken(rawLng);
    if (lat !== null && latRef === "S") lat = -Math.abs(lat);
    if (lng !== null && lngRef === "W") lng = -Math.abs(lng);
    gps = validateGpsCoords(lat, lng);
  }

  if (!gps) {
    // Also check ISO 6709 or GPSCoordinates in XMP
    const isoTag = xmpText.match(
      /([+-]\d{1,3}\.\d+[+-]\d{1,3}\.\d+(?:[+-]\d+(?:\.\d+)?)?\/?)/,
    );
    if (isoTag) {
      gps = parseGpsString(isoTag[1]);
    }
  }

  const modelMatch = xmpText.match(
    /(?:tiff:Model\s*=\s*["']([^"']+)["']|<tiff:Model>([^<]+)<\/tiff:Model>)/i,
  );
  if (modelMatch) {
    cameraModel = (modelMatch[1] || modelMatch[2] || "").trim() || null;
  }

  return { gps, cameraModel };
}

function scanBufferForExifAndXmp(buffer: ArrayBuffer): {
  gps: GpsCoordinates | null;
  cameraModel: string | null;
  exposureTime: string | null;
} {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let gps: GpsCoordinates | null = null;
  let cameraModel: string | null = null;
  let exposureTime: string | null = null;

  // 1. Direct TIFF / RAW start (II* or MM*)
  if (
    view.byteLength >= 16 &&
    ((view.getUint16(0) === 0x4949 && view.getUint16(2, true) === 42) ||
      (view.getUint16(0) === 0x4d4d && view.getUint16(2, false) === 42))
  ) {
    const tiffRes = parseTiffBlockForExif(view, 0);
    if (tiffRes.gps) gps = tiffRes.gps;
    if (tiffRes.cameraModel) cameraModel = tiffRes.cameraModel;
    if (tiffRes.exposureTime) exposureTime = tiffRes.exposureTime;
  }

  // 2. Scan for "Exif\0\0" header (covers JPEG APP1, HEIC Exif block, PNG eXIf, WebP EXIF)
  if (!gps) {
    for (let i = 0; i + 16 < bytes.length; i++) {
      if (
        bytes[i] === 0x45 && // E
        bytes[i + 1] === 0x78 && // x
        bytes[i + 2] === 0x69 && // i
        bytes[i + 3] === 0x66 && // f
        bytes[i + 4] === 0x00 &&
        bytes[i + 5] === 0x00
      ) {
        const res = parseTiffBlockForExif(view, i + 6);
        if (res.gps) gps = res.gps;
        if (!cameraModel && res.cameraModel) cameraModel = res.cameraModel;
        if (!exposureTime && res.exposureTime) exposureTime = res.exposureTime;
        if (gps) break;
      }
    }
  }

  // 3. PNG eXIf chunk (chunk type 'eXIf' directly followed by II* or MM* without Exif\0\0)
  if (!gps && bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    for (let i = 8; i + 16 < bytes.length; i++) {
      if (
        bytes[i] === 0x65 && // e
        bytes[i + 1] === 0x58 && // X
        bytes[i + 2] === 0x49 && // I
        bytes[i + 3] === 0x66 // f
      ) {
        const res = parseTiffBlockForExif(view, i + 4);
        if (res.gps) gps = res.gps;
        if (!cameraModel && res.cameraModel) cameraModel = res.cameraModel;
        if (gps) break;
      }
    }
  }

  // 4. WebP RIFF EXIF chunk ('EXIF' + 4-byte size + optional Exif\0\0 + TIFF)
  if (!gps && bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49) {
    for (let i = 12; i + 16 < bytes.length; i++) {
      if (
        bytes[i] === 0x45 && // E
        bytes[i + 1] === 0x58 && // X
        bytes[i + 2] === 0x49 && // I
        bytes[i + 3] === 0x46 // F
      ) {
        const tiffStart =
          bytes[i + 8] === 0x45 && bytes[i + 9] === 0x78 ? i + 14 : i + 8;
        const res = parseTiffBlockForExif(view, tiffStart);
        if (res.gps) gps = res.gps;
        if (!cameraModel && res.cameraModel) cameraModel = res.cameraModel;
        if (gps) break;
      }
    }
  }

  // 5. Embedded XMP packet (<x:xmpmeta or exif:GPSLatitude)
  if (!gps) {
    const latin1 = new TextDecoder("latin1").decode(bytes);
    if (latin1.includes("exif:GPSLatitude") || latin1.includes("x:xmpmeta")) {
      const xmpRes = parseXmpStringForGps(latin1);
      if (xmpRes.gps) gps = xmpRes.gps;
      if (!cameraModel && xmpRes.cameraModel) cameraModel = xmpRes.cameraModel;
    }
  }

  return { gps, cameraModel, exposureTime };
}

function scanVideoBufferForGps(buffer: ArrayBuffer): {
  gps: GpsCoordinates | null;
  cameraModel: string | null;
} {
  const bytes = new Uint8Array(buffer);
  const text = new TextDecoder("latin1").decode(bytes);
  let gps: GpsCoordinates | null = null;
  let cameraModel: string | null = null;

  // 1. Check QuickTime ©xyz atom: literal 0xA9 'x' 'y' 'z' followed by 2-byte str len + 2-byte lang + ISO 6709 string
  for (let i = 0; i + 14 < bytes.length; i++) {
    if (
      bytes[i] === 0xa9 &&
      bytes[i + 1] === 0x78 && // x
      bytes[i + 2] === 0x79 && // y
      bytes[i + 3] === 0x7a // z
    ) {
      const strLen = (bytes[i + 4] << 8) | bytes[i + 5];
      if (strLen >= 10 && strLen <= 96 && i + 8 + strLen <= bytes.length) {
        const val = new TextDecoder("utf-8", { fatal: false }).decode(
          bytes.subarray(i + 8, i + 8 + strLen),
        );
        const parsed = parseGpsString(val);
        if (parsed) {
          gps = parsed;
          break;
        }
      }
    }
  }

  // 2. Check ISO BMFF keys/ilst e.g. com.apple.quicktime.location.ISO6709, GPSCoordinates, location, ©xyz
  if (!gps) {
    const markerRe =
      /(?:com\.apple\.quicktime\.location\.ISO6709|com\.apple\.quicktime\.location|GPSCoordinates|location-eng|location|\xa9xyz)[\s\S]{0,160}?([+-]\d{1,3}\.\d{3,}[+-]\d{1,3}\.\d{3,}(?:[+-]\d+(?:\.\d+)?)?\/?)/gi;
    let m: RegExpExecArray | null;
    while ((m = markerRe.exec(text)) !== null) {
      const parsed = parseGpsString(m[1]);
      if (parsed) {
        gps = parsed;
        break;
      }
    }
  }

  // 3. Broad ISO 6709 scan near any QuickTime/Android/Matroska metadata header (restricted to +/- valid coordinate digits + slash/null)
  if (!gps) {
    const isoRe =
      /([+-](?:[0-8]?\d|90)\.\d{3,}([+-](?:1[0-7]\d|0?\d{1,2}|180)\.\d{3,})(?:[+-]\d+(?:\.\d+)?)?\/)/g;
    let m: RegExpExecArray | null;
    while ((m = isoRe.exec(text)) !== null) {
      const parsed = parseGpsString(m[1]);
      if (parsed) {
        gps = parsed;
        break;
      }
    }
  }

  // 4. XMP GPS inside MP4/MOV uuid/XMP box
  if (!gps && text.includes("exif:GPSLatitude")) {
    const xmpRes = parseXmpStringForGps(text);
    if (xmpRes.gps) gps = xmpRes.gps;
    if (xmpRes.cameraModel) cameraModel = xmpRes.cameraModel;
  }

  return { gps, cameraModel };
}

export async function extractRealMediaGps(
  file?: File | null,
  absPathOverride?: string,
): Promise<ExtractedGpsResult> {
  const empty: ExtractedGpsResult = {
    gps: null,
    locationName: null,
    cameraModel: null,
    exposureTime: null,
  };
  if (!file && !absPathOverride) return empty;

  const absPath =
    absPathOverride ||
    (file as any)?.__tauriPath ||
    (file as any)?.absolutePath ||
    "";
  const fileName = file?.name || absPath;
  const isPic = isPhoto(file as any) || isPhoto(fileName);

  let gps: GpsCoordinates | null = null;
  let cameraModel: string | null = null;
  let exposureTime: string | null = null;

  // 1. In Tauri desktop, ask backend first (runs FFmpeg + native atom/EXIF parser)
  if (isTauriDesktop() && absPath) {
    try {
      const details = await getMediaFileDetails(absPath);
      if (details) {
        if (details.gpsCoordinates) {
          gps = parseGpsString(details.gpsCoordinates);
        }
        if (details.cameraModel) {
          cameraModel = details.cameraModel.trim() || null;
        }
      }
    } catch {
      // Continue with direct file header/tail parser fallback
    }
  }

  // 2. Direct binary slice fallback (works in both Browser & Tauri for Photos/RAW/HEIC/MOV/MP4/MKV)
  if (!gps && file) {
    try {
      const fSize = file.size || 0;
      if (isPic) {
        const headLimit = fSize > 0 ? Math.min(fSize, 262144) : 262144;
        const headBuf = await readFileSliceFast(file, 0, headLimit, 1500);
        const headRes = scanBufferForExifAndXmp(headBuf);
        if (headRes.gps) gps = headRes.gps;
        if (!cameraModel && headRes.cameraModel) cameraModel = headRes.cameraModel;
        if (!exposureTime && headRes.exposureTime) exposureTime = headRes.exposureTime;

        // Some HEIC/RAW store EXIF/XMP near end of file
        if (!gps && fSize > headLimit) {
          const tailStart = Math.max(0, fSize - 262144);
          const tailBuf = await readFileSliceFast(file, tailStart, fSize, 1500);
          const tailRes = scanBufferForExifAndXmp(tailBuf);
          if (tailRes.gps) gps = tailRes.gps;
          if (!cameraModel && tailRes.cameraModel) cameraModel = tailRes.cameraModel;
          if (!exposureTime && tailRes.exposureTime) exposureTime = tailRes.exposureTime;
        }
      } else {
        // Video container: metadata (`moov`) is either in head or tail of file
        const headLimit = fSize > 0 ? Math.min(fSize, 524288) : 524288;
        const headBuf = await readFileSliceFast(file, 0, headLimit, 1500);
        const headRes = scanVideoBufferForGps(headBuf);
        if (headRes.gps) gps = headRes.gps;
        if (!cameraModel && headRes.cameraModel) cameraModel = headRes.cameraModel;

        if (!gps && fSize > headLimit) {
          const tailStart = Math.max(0, fSize - 1048576);
          const tailBuf = await readFileSliceFast(file, tailStart, fSize, 1800);
          const tailRes = scanVideoBufferForGps(tailBuf);
          if (tailRes.gps) gps = tailRes.gps;
          if (!cameraModel && tailRes.cameraModel) cameraModel = tailRes.cameraModel;
        }
      }
    } catch {
      // Treat unreadable/corrupt GPS slice cleanly as missing GPS
    }
  }

  if (!gps) {
    return {
      gps: null,
      locationName: null,
      cameraModel,
      exposureTime,
    };
  }

  const geo = reverseGeocodeCoords(gps);
  return {
    gps,
    locationName: geo.label,
    cameraModel,
    exposureTime,
  };
}

// ============================================================================
// Calculated GPS Location Settings, Folder-Step Distance & Matching Engine
// ============================================================================

export interface CalculatedGpsSettings {
  enabled: boolean;
  /** Normal symmetric time window in minutes (±N minutes, default 60). */
  normalSymmetricMinutes: number;
  /** Post-arrival / transit asymmetric lookback hours (default 2h back). */
  postArrivalBackHours: number;
  /** Post-arrival / transit asymmetric lookahead hours (default 8h forward). */
  postArrivalForwardHours: number;
  /** Pre-departure / end-of-trip asymmetric lookback hours (default 8h back). */
  preDepartureBackHours: number;
  /** Pre-departure / end-of-trip asymmetric lookahead hours (default 2h forward). */
  preDepartureForwardHours: number;
  /** Legacy / overall max window hours fallback. */
  maxHours: number;
  /** Maximum plausible speed between bracketing GPS anchors in km/h (0 = disabled, default 900). */
  maxSpeedKmh: number;
  /** Only interpolate/bridge between two anchors when distance <= closeMaxDistanceKm. */
  interpolateOnlyWhenClose: boolean;
  /** Distance threshold in km for close interpolation / bridging (default 15 km). */
  closeMaxDistanceKm: number;
  /** Maximum folder tree steps between target and donor (default 1). */
  maxFolderSteps: number;
}

export const CALCULATED_GPS_SETTINGS_KEY = "stitch_dvr_calculated_gps_settings";
export const CALCULATED_GPS_SETTINGS_EVENT = "stitch-dvr-calculated-gps-settings-changed";
export const OPEN_MAP_EVENT = "stitch-dvr-open-map";
export const OPEN_SETTINGS_SECTION_EVENT = "stitch-dvr-open-settings-section";

export function requestOpenSettingsSection(tab: string, sectionId: string): void {
  try {
    sessionStorage.setItem("stitch_dvr_settings_active_tab", tab);
    sessionStorage.setItem("stitch_dvr_settings_focus_section", sectionId);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(
    new CustomEvent(OPEN_SETTINGS_SECTION_EVENT, {
      detail: { tab, sectionId },
    }),
  );
}

export function requestOpenCalculatedGpsSettings(): void {
  requestOpenSettingsSection("engine_options", "eng_calculated_gps");
}

export const DEFAULT_CALCULATED_GPS_SETTINGS: CalculatedGpsSettings = {
  enabled: true,
  normalSymmetricMinutes: 60,
  postArrivalBackHours: 2,
  postArrivalForwardHours: 8,
  preDepartureBackHours: 8,
  preDepartureForwardHours: 2,
  maxHours: 8,
  maxSpeedKmh: 900,
  interpolateOnlyWhenClose: false,
  closeMaxDistanceKm: 15,
  maxFolderSteps: 1,
};

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function getCalculatedGpsSettings(): CalculatedGpsSettings {
  try {
    const raw = window.localStorage.getItem(CALCULATED_GPS_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_CALCULATED_GPS_SETTINGS };
    const parsed = JSON.parse(raw);
    const enabled =
      typeof parsed?.enabled === "boolean"
        ? parsed.enabled
        : DEFAULT_CALCULATED_GPS_SETTINGS.enabled;
    const maxHours = clampNum(
      parsed?.maxHours,
      0.25,
      168,
      DEFAULT_CALCULATED_GPS_SETTINGS.maxHours,
    );
    const normalSymmetricMinutes = clampNum(
      parsed?.normalSymmetricMinutes,
      5,
      10080,
      DEFAULT_CALCULATED_GPS_SETTINGS.normalSymmetricMinutes,
    );
    const postArrivalBackHours = clampNum(
      parsed?.postArrivalBackHours,
      0.25,
      72,
      DEFAULT_CALCULATED_GPS_SETTINGS.postArrivalBackHours,
    );
    const postArrivalForwardHours = clampNum(
      parsed?.postArrivalForwardHours,
      0.25,
      168,
      DEFAULT_CALCULATED_GPS_SETTINGS.postArrivalForwardHours,
    );
    const preDepartureBackHours = clampNum(
      parsed?.preDepartureBackHours,
      0.25,
      168,
      DEFAULT_CALCULATED_GPS_SETTINGS.preDepartureBackHours,
    );
    const preDepartureForwardHours = clampNum(
      parsed?.preDepartureForwardHours,
      0.25,
      72,
      DEFAULT_CALCULATED_GPS_SETTINGS.preDepartureForwardHours,
    );
    const maxSpeedKmh = clampNum(
      parsed?.maxSpeedKmh,
      0,
      10000,
      DEFAULT_CALCULATED_GPS_SETTINGS.maxSpeedKmh,
    );
    const interpolateOnlyWhenClose =
      typeof parsed?.interpolateOnlyWhenClose === "boolean"
        ? parsed.interpolateOnlyWhenClose
        : DEFAULT_CALCULATED_GPS_SETTINGS.interpolateOnlyWhenClose;
    const closeMaxDistanceKm = clampNum(
      parsed?.closeMaxDistanceKm,
      0.2,
      500,
      DEFAULT_CALCULATED_GPS_SETTINGS.closeMaxDistanceKm,
    );
    const maxFolderSteps = Math.round(
      clampNum(parsed?.maxFolderSteps, 0, 10, DEFAULT_CALCULATED_GPS_SETTINGS.maxFolderSteps),
    );
    return {
      enabled,
      normalSymmetricMinutes,
      postArrivalBackHours,
      postArrivalForwardHours,
      preDepartureBackHours,
      preDepartureForwardHours,
      maxHours,
      maxSpeedKmh,
      interpolateOnlyWhenClose,
      closeMaxDistanceKm,
      maxFolderSteps,
    };
  } catch {
    return { ...DEFAULT_CALCULATED_GPS_SETTINGS };
  }
}

export function saveCalculatedGpsSettings(next: CalculatedGpsSettings): void {
  const sanitized: CalculatedGpsSettings = {
    enabled: Boolean(next.enabled),
    normalSymmetricMinutes: clampNum(next.normalSymmetricMinutes, 5, 10080, 60),
    postArrivalBackHours: clampNum(next.postArrivalBackHours, 0.25, 72, 2),
    postArrivalForwardHours: clampNum(next.postArrivalForwardHours, 0.25, 168, 8),
    preDepartureBackHours: clampNum(next.preDepartureBackHours, 0.25, 168, 8),
    preDepartureForwardHours: clampNum(next.preDepartureForwardHours, 0.25, 72, 2),
    maxHours: clampNum(
      next.maxHours,
      0.25,
      168,
      Math.max(
        next.normalSymmetricMinutes / 60,
        next.postArrivalForwardHours,
        next.preDepartureBackHours,
      ),
    ),
    maxSpeedKmh: clampNum(next.maxSpeedKmh, 0, 10000, 900),
    interpolateOnlyWhenClose: Boolean(next.interpolateOnlyWhenClose),
    closeMaxDistanceKm: clampNum(next.closeMaxDistanceKm, 0.2, 500, 15),
    maxFolderSteps: Math.round(clampNum(next.maxFolderSteps, 0, 10, 1)),
  };
  try {
    window.localStorage.setItem(CALCULATED_GPS_SETTINGS_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(CALCULATED_GPS_SETTINGS_EVENT, { detail: sanitized }),
  );
}

export interface OpenLocationOnMapOptions {
  pickGps?: boolean;
  video?: GpsMediaItemLike | null;
}

export function requestOpenLocationOnMap(
  videoId?: string | null,
  coords?: GpsCoordinates | null,
  options?: OpenLocationOnMapOptions,
): void {
  window.dispatchEvent(
    new CustomEvent(OPEN_MAP_EVENT, {
      detail: {
        videoId: videoId || null,
        coords: coords || null,
        pickGps: Boolean(options?.pickGps),
        video: options?.video || null,
      },
    }),
  );
}

export interface GpsMediaItemLike {
  id: string;
  name: string;
  gps?: { lat: number; lng: number } | string | null;
  locationName?: string | null;
  absolutePath?: string;
  relativePath?: string;
  startTime: number;
  lastModified: number;
  file?: File;
}

// Lightweight registry so modals rendered outside App tree (e.g. MediaInfoModal)
// can compute Calculated GPS against the currently loaded album media.
let activeAlbumMediaForCalcGps: GpsMediaItemLike[] = [];

export function setActiveAlbumVideosForCalculatedGps(items: GpsMediaItemLike[]): void {
  activeAlbumMediaForCalcGps = items;
}

export function getActiveAlbumVideosForCalculatedGps(): GpsMediaItemLike[] {
  return activeAlbumMediaForCalcGps;
}

export function getItemFolderPath(item: GpsMediaItemLike): string {
  const full =
    item.absolutePath ||
    (item.file as any)?.__tauriPath ||
    (item.file as any)?.absolutePath ||
    item.relativePath ||
    (item.file as any)?.webkitRelativePath ||
    "";
  if (!full) return "";
  const normalized = full.replace(/\\/g, "/").replace(/\/+$/, "");
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash <= 0) return "";
  return normalized.slice(0, lastSlash);
}

export function getFolderPathSegments(folderPath: string): string[] {
  if (!folderPath) return [];
  return folderPath
    .replace(/\\/g, "/")
    .split("/")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Exact directory-tree edge distance between two folders:
 *  - 0: same folder (c:\Hawaii\iphone3gs <-> c:\Hawaii\iphone3gs)
 *  - 1: parent <-> direct child (c:\Hawaii\iphone3gs <-> c:\Hawaii)
 *  - 2: sibling / grandparent / grandchild (c:\Hawaii\iphone3gs <-> c:\Hawaii\iphone6s)
 */
export function getFolderStepDistance(folderA: string, folderB: string): number {
  const segA = getFolderPathSegments(folderA);
  const segB = getFolderPathSegments(folderB);
  if (segA.length === 0 && segB.length === 0) return 0;
  let common = 0;
  const minLen = Math.min(segA.length, segB.length);
  while (common < minLen && segA[common] === segB[common]) {
    common += 1;
  }
  return segA.length - common + (segB.length - common);
}

export interface CalculatedGpsMatch {
  coords: GpsCoordinates;
  geo: ReverseGeocodeResult;
  locationLabel: string;
  sourceVideoId: string;
  sourceVideoName: string;
  sourceFolder: string;
  folderSteps: number;
  timeDiffMs: number;
  confidence?: number;
  matchMode?: "symmetric" | "post-arrival" | "pre-departure" | "interpolated";
}

export function haversineDistanceKm(a: GpsCoordinates, b: GpsCoordinates): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatTimeDeltaShort(ms: number): string {
  const absSec = Math.max(0, Math.round(Math.abs(ms) / 1000));
  if (absSec < 60) return `${absSec}s`;
  const mins = Math.floor(absSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function getItemTimestampMs(item: GpsMediaItemLike): number {
  return item.startTime && item.startTime > 0 ? item.startTime : item.lastModified || 0;
}

interface IndexedGpsDonor {
  item: GpsMediaItemLike;
  coords: GpsCoordinates;
  folder: string;
  segments: string[];
  timeMs: number;
  cachedGeo?: ReverseGeocodeResult;
  cachedLabel?: string;
}

const folderSegsGlobalCache = new Map<string, string[]>();
function getCachedFolderSegments(folderPath: string): string[] {
  if (!folderPath) return [];
  let segs = folderSegsGlobalCache.get(folderPath);
  if (!segs) {
    segs = getFolderPathSegments(folderPath);
    if (folderSegsGlobalCache.size >= 20_000) {
      folderSegsGlobalCache.clear();
    }
    folderSegsGlobalCache.set(folderPath, segs);
  }
  return segs;
}

function stepDistanceSegments(segA: string[], segB: string[]): number {
  if (segA.length === 0 && segB.length === 0) return 0;
  let common = 0;
  const minLen = Math.min(segA.length, segB.length);
  while (common < minLen && segA[common] === segB[common]) {
    common += 1;
  }
  return segA.length - common + (segB.length - common);
}

function resolveDonorLocation(bestDonor: IndexedGpsDonor): {
  geo: ReverseGeocodeResult;
  locationLabel: string;
} {
  if (!bestDonor.cachedGeo) {
    bestDonor.cachedGeo = reverseGeocodeCoords(bestDonor.coords);
    bestDonor.cachedLabel =
      bestDonor.item.locationName?.trim() ||
      bestDonor.cachedGeo.label ||
      formatGpsForGoogleMaps(bestDonor.coords) ||
      "";
  }
  return {
    geo: bestDonor.cachedGeo,
    locationLabel: bestDonor.cachedLabel || "",
  };
}

interface PreparedCalcWindows {
  symMs: number;
  postBackMs: number;
  postFwdMs: number;
  preBackMs: number;
  preFwdMs: number;
  maxScanSpanMs: number;
  maxSteps: number;
  maxSpeedKmh: number;
  interpolateOnlyWhenClose: boolean;
  closeMaxDistanceKm: number;
}

function prepareCalcWindows(settings: CalculatedGpsSettings): PreparedCalcWindows {
  const symMs = Math.max(5, settings.normalSymmetricMinutes ?? 60) * 60_000;
  const postBackMs = Math.max(0.25, settings.postArrivalBackHours ?? 2) * 3600_000;
  const postFwdMs = Math.max(0.25, settings.postArrivalForwardHours ?? 8) * 3600_000;
  const preBackMs = Math.max(0.25, settings.preDepartureBackHours ?? 8) * 3600_000;
  const preFwdMs = Math.max(0.25, settings.preDepartureForwardHours ?? 2) * 3600_000;
  const maxScanSpanMs = Math.max(
    symMs,
    postBackMs,
    postFwdMs,
    preBackMs,
    preFwdMs,
    Math.max(0.25, settings.maxHours ?? 8) * 3600_000,
  );
  return {
    symMs,
    postBackMs,
    postFwdMs,
    preBackMs,
    preFwdMs,
    maxScanSpanMs,
    maxSteps: Math.max(0, Math.round(settings.maxFolderSteps ?? 1)),
    maxSpeedKmh: Math.max(0, settings.maxSpeedKmh ?? 900),
    interpolateOnlyWhenClose: Boolean(settings.interpolateOnlyWhenClose),
    closeMaxDistanceKm: Math.max(0.2, settings.closeMaxDistanceKm ?? 15),
  };
}

function computeMatchConfidence(dtMs: number, steps: number, mode: CalculatedGpsMatch["matchMode"]): number {
  const dtHours = Math.max(0, dtMs / 3600_000);
  const timeFactor = Math.max(0.2, 1 - dtHours / 14);
  const stepPenalty = Math.min(0.45, steps * 0.12);
  const modeBonus = mode === "interpolated" ? 0.08 : mode === "symmetric" ? 0.04 : -0.08;
  return Math.max(0.15, Math.min(0.95, Math.round((0.88 * timeFactor - stepPenalty + modeBonus) * 100) / 100));
}

function findBestDonorForItem(
  target: GpsMediaItemLike,
  donorsSorted: IndexedGpsDonor[],
  win: PreparedCalcWindows,
): CalculatedGpsMatch | null {
  if (donorsSorted.length === 0) return null;
  const targetTime = getItemTimestampMs(target);
  if (!targetTime || targetTime <= 0) return null;

  const targetFolder = getItemFolderPath(target);
  const targetSegs = getCachedFolderSegments(targetFolder);

  const minTime = targetTime - win.maxScanSpanMs;
  const maxTime = targetTime + win.maxScanSpanMs;
  let lo = 0;
  let hi = donorsSorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (donorsSorted[mid].timeMs < minTime) lo = mid + 1;
    else hi = mid;
  }

  let bestSymDonor: IndexedGpsDonor | null = null;
  let bestSymSteps = Infinity;
  let bestSymDt = Infinity;

  let prevDonor: IndexedGpsDonor | null = null;
  let prevSteps = Infinity;
  let prevDt = Infinity;

  let nextDonor: IndexedGpsDonor | null = null;
  let nextSteps = Infinity;
  let nextDt = Infinity;

  for (let i = lo; i < donorsSorted.length; i++) {
    const d = donorsSorted[i];
    if (d.timeMs > maxTime) break;
    if (d.item.id === target.id) continue;
    const steps = stepDistanceSegments(targetSegs, d.segments);
    if (steps > win.maxSteps) continue;

    const dt = Math.abs(d.timeMs - targetTime);
    if (dt <= win.symMs) {
      if (steps < bestSymSteps || (steps === bestSymSteps && dt < bestSymDt)) {
        bestSymDonor = d;
        bestSymSteps = steps;
        bestSymDt = dt;
      }
    }

    if (d.timeMs <= targetTime) {
      if (steps < prevSteps || (steps === prevSteps && dt < prevDt)) {
        prevDonor = d;
        prevSteps = steps;
        prevDt = dt;
      }
    } else {
      if (steps < nextSteps || (steps === nextSteps && dt < nextDt)) {
        nextDonor = d;
        nextSteps = steps;
        nextDt = dt;
      }
    }
  }

  // Evaluate bracketing anchors (speed gate + close interpolation check)
  if (prevDonor && nextDonor) {
    const pairGapHours = Math.max(0.0001, (nextDonor.timeMs - prevDonor.timeMs) / 3600_000);
    const pairDistKm = haversineDistanceKm(prevDonor.coords, nextDonor.coords);

    if (win.maxSpeedKmh > 0 && pairGapHours > 0.005) {
      const impliedSpeed = pairDistKm / pairGapHours;
      if (impliedSpeed > win.maxSpeedKmh) {
        // Impossible speed jump: only trust very tight symmetric proximity (< 15m) if unambiguous
        const tightSymMs = Math.min(win.symMs, 15 * 60_000);
        if (bestSymDonor && bestSymDt <= tightSymMs) {
          const { geo, locationLabel } = resolveDonorLocation(bestSymDonor);
          return {
            coords: bestSymDonor.coords,
            geo,
            locationLabel,
            sourceVideoId: bestSymDonor.item.id,
            sourceVideoName: bestSymDonor.item.name,
            sourceFolder: bestSymDonor.folder,
            folderSteps: bestSymSteps,
            timeDiffMs: bestSymDt,
            confidence: computeMatchConfidence(bestSymDt, bestSymSteps, "symmetric"),
            matchMode: "symmetric",
          };
        }
        return null;
      }
    }

    const bracketsWithinWindow =
      prevDt <= Math.max(win.symMs, win.postFwdMs) &&
      nextDt <= Math.max(win.symMs, win.preBackMs);

    if (bracketsWithinWindow) {
      if (pairDistKm <= win.closeMaxDistanceKm) {
        const totalSpan = nextDonor.timeMs - prevDonor.timeMs;
        const frac = totalSpan > 0 ? (targetTime - prevDonor.timeMs) / totalSpan : 0.5;
        const interpCoords: GpsCoordinates = {
          lat: prevDonor.coords.lat + (nextDonor.coords.lat - prevDonor.coords.lat) * frac,
          lng: prevDonor.coords.lng + (nextDonor.coords.lng - prevDonor.coords.lng) * frac,
        };
        const closer = prevDt <= nextDt ? prevDonor : nextDonor;
        const closerSteps = prevDt <= nextDt ? prevSteps : nextSteps;
        const closerDt = Math.min(prevDt, nextDt);
        const geo = reverseGeocodeCoords(interpCoords);
        return {
          coords: interpCoords,
          geo,
          locationLabel: geo.label || formatGpsForGoogleMaps(interpCoords) || "",
          sourceVideoId: closer.item.id,
          sourceVideoName: closer.item.name,
          sourceFolder: closer.folder,
          folderSteps: closerSteps,
          timeDiffMs: closerDt,
          confidence: computeMatchConfidence(closerDt, closerSteps, "interpolated"),
          matchMode: "interpolated",
        };
      } else if (win.interpolateOnlyWhenClose) {
        // Anchors are farther apart than closeMaxDistanceKm: require tight symmetric proximity
        if (!bestSymDonor) return null;
      }
    }
  }

  // Prefer symmetric window match when available
  if (bestSymDonor) {
    const { geo, locationLabel } = resolveDonorLocation(bestSymDonor);
    return {
      coords: bestSymDonor.coords,
      geo,
      locationLabel,
      sourceVideoId: bestSymDonor.item.id,
      sourceVideoName: bestSymDonor.item.name,
      sourceFolder: bestSymDonor.folder,
      folderSteps: bestSymSteps,
      timeDiffMs: bestSymDt,
      confidence: computeMatchConfidence(bestSymDt, bestSymSteps, "symmetric"),
      matchMode: "symmetric",
    };
  }

  // Asymmetric Post-Arrival / Transit window (prevDonor: up to postFwdMs forward, or nextDonor within postBackMs back)
  let postArrivalCandidate: { donor: IndexedGpsDonor; steps: number; dt: number } | null = null;
  if (prevDonor && prevDt <= win.postFwdMs) {
    postArrivalCandidate = { donor: prevDonor, steps: prevSteps, dt: prevDt };
  } else if (nextDonor && nextDt <= win.postBackMs) {
    postArrivalCandidate = { donor: nextDonor, steps: nextSteps, dt: nextDt };
  }

  // Asymmetric Pre-Departure / End-of-Trip window (nextDonor: up to preBackMs back, or prevDonor within preFwdMs forward)
  let preDepartureCandidate: { donor: IndexedGpsDonor; steps: number; dt: number } | null = null;
  if (nextDonor && nextDt <= win.preBackMs) {
    preDepartureCandidate = { donor: nextDonor, steps: nextSteps, dt: nextDt };
  } else if (prevDonor && prevDt <= win.preFwdMs) {
    preDepartureCandidate = { donor: prevDonor, steps: prevSteps, dt: prevDt };
  }

  // Choose closer/fewer-steps asymmetric match
  let chosen: {
    donor: IndexedGpsDonor;
    steps: number;
    dt: number;
    mode: "post-arrival" | "pre-departure";
  } | null = null;

  if (postArrivalCandidate && preDepartureCandidate) {
    const takePost =
      postArrivalCandidate.steps < preDepartureCandidate.steps ||
      (postArrivalCandidate.steps === preDepartureCandidate.steps &&
        postArrivalCandidate.dt <= preDepartureCandidate.dt);
    chosen = takePost
      ? { ...postArrivalCandidate, mode: "post-arrival" }
      : { ...preDepartureCandidate, mode: "pre-departure" };
  } else if (postArrivalCandidate) {
    chosen = { ...postArrivalCandidate, mode: "post-arrival" };
  } else if (preDepartureCandidate) {
    chosen = { ...preDepartureCandidate, mode: "pre-departure" };
  }

  if (!chosen) return null;
  const { geo, locationLabel } = resolveDonorLocation(chosen.donor);
  return {
    coords: chosen.donor.coords,
    geo,
    locationLabel,
    sourceVideoId: chosen.donor.item.id,
    sourceVideoName: chosen.donor.item.name,
    sourceFolder: chosen.donor.folder,
    folderSteps: chosen.steps,
    timeDiffMs: chosen.dt,
    confidence: computeMatchConfidence(chosen.dt, chosen.steps, chosen.mode),
    matchMode: chosen.mode,
  };
}

/**
 * Computes Calculated GPS Location matches for all items lacking real GPS.
 * Returns a Record keyed by item.id (never mutates original items).
 */
export function computeCalculatedGpsLookup(
  items: GpsMediaItemLike[],
  settings: CalculatedGpsSettings,
  getRealGps?: (item: GpsMediaItemLike) => GpsCoordinates | null,
): Record<string, CalculatedGpsMatch> {
  const result: Record<string, CalculatedGpsMatch> = {};
  if (!settings.enabled || items.length === 0) return result;

  const win = prepareCalcWindows(settings);
  const resolveGps = getRealGps || ((item: GpsMediaItemLike) => normalizeGpsInput(item.gps));

  const donors: IndexedGpsDonor[] = [];
  const missing: GpsMediaItemLike[] = [];

  for (const item of items) {
    if ((item as any).gpsSource === "manual") continue;
    const real = resolveGps(item);
    if (real) {
      const timeMs = getItemTimestampMs(item);
      if (timeMs > 0) {
        const folder = getItemFolderPath(item);
        donors.push({
          item,
          coords: real,
          folder,
          segments: getCachedFolderSegments(folder),
          timeMs,
        });
      }
    } else {
      missing.push(item);
    }
  }

  if (donors.length === 0 || missing.length === 0) return result;
  donors.sort((a, b) => a.timeMs - b.timeMs);

  for (const item of missing) {
    const match = findBestDonorForItem(item, donors, win);
    if (match) {
      result[item.id] = match;
    }
  }

  return result;
}

export interface AsyncCalculatedGpsOptions {
  isCancelled?: () => boolean;
  onProgress?: (processed: number, total: number, matched: number) => void;
  chunkSize?: number;
  /** Decides when the page gets a turn, instead of every 10 ms. */
  slicer?: TimeSlicer;
}

function yieldControl(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Cooperative, non-blocking Calculated GPS matching across huge (100k–500k+) libraries.
 * Yields to the browser event loop every ~10ms so animations and interactions stay smooth.
 */
export async function computeCalculatedGpsLookupAsync(
  items: GpsMediaItemLike[],
  settings: CalculatedGpsSettings,
  getRealGps?: (item: GpsMediaItemLike) => GpsCoordinates | null,
  options?: AsyncCalculatedGpsOptions,
): Promise<Map<string, CalculatedGpsMatch>> {
  const result = new Map<string, CalculatedGpsMatch>();
  if (!settings.enabled || items.length === 0) return result;

  const isCancelled = options?.isCancelled;
  const onProgress = options?.onProgress;
  const chunkSize = options?.chunkSize ?? 3000;
  const win = prepareCalcWindows(settings);
  const resolveGps = getRealGps || ((item: GpsMediaItemLike) => normalizeGpsInput(item.gps));

  const donors: IndexedGpsDonor[] = [];
  const missing: GpsMediaItemLike[] = [];

  const slicer = options?.slicer;
  let lastYield = performance.now();
  for (let i = 0; i < items.length; i++) {
    if (slicer && (i & 63) === 63) await slicer.tick();
    if (isCancelled?.()) return result;
    const item = items[i];
    const real = resolveGps(item);
    if (real) {
      const timeMs = getItemTimestampMs(item);
      if (timeMs > 0) {
        const folder = getItemFolderPath(item);
        donors.push({
          item,
          coords: real,
          folder,
          segments: getCachedFolderSegments(folder),
          timeMs,
        });
      }
    } else if ((item as any).gpsSource !== "manual") {
      missing.push(item);
    }
    if (!slicer && (i + 1) % chunkSize === 0 && performance.now() - lastYield >= 10) {
      await yieldControl();
      if (isCancelled?.()) return result;
      lastYield = performance.now();
    }
  }

  if (donors.length === 0 || missing.length === 0) {
    onProgress?.(missing.length, missing.length, 0);
    return result;
  }

  const byTime = (a: IndexedGpsDonor, b: IndexedGpsDonor) => a.timeMs - b.timeMs;
  const sorted = slicer
    ? await sortInSlices(donors, byTime, slicer, () => Boolean(isCancelled?.()))
    : donors.sort(byTime);
  if (!sorted) return result;
  if (!slicer) await yieldControl();
  if (isCancelled?.()) return result;

  lastYield = performance.now();
  let matchedCount = 0;
  const totalMissing = missing.length;

  for (let i = 0; i < totalMissing; i++) {
    if (slicer && (i & 15) === 15) await slicer.tick();
    if (isCancelled?.()) return result;
    const item = missing[i];
    const match = findBestDonorForItem(item, sorted, win);
    if (match) {
      result.set(item.id, match);
      matchedCount += 1;
    }
    if ((i + 1) % chunkSize === 0 || i + 1 === totalMissing) {
      if (i + 1 === totalMissing || performance.now() - lastYield >= 10) {
        onProgress?.(i + 1, totalMissing, matchedCount);
        if (!slicer) await yieldControl();
        if (isCancelled?.()) return result;
        lastYield = performance.now();
      }
    }
  }

  return result;
}

/** Computes Calculated GPS Location for a single item without building the full table. */
export function computeCalculatedGpsForItem(
  target: GpsMediaItemLike | null | undefined,
  allItems: GpsMediaItemLike[],
  settings: CalculatedGpsSettings,
  getRealGps?: (item: GpsMediaItemLike) => GpsCoordinates | null,
  alreadySorted: boolean = false,
): CalculatedGpsMatch | null {
  if (!target || !settings.enabled || allItems.length === 0) return null;
  if ((target as any).gpsSource === "manual") return null;
  const resolveGps = getRealGps || ((item: GpsMediaItemLike) => normalizeGpsInput(item.gps));
  if (resolveGps(target)) return null;

  const targetTime = getItemTimestampMs(target);
  if (!targetTime || targetTime <= 0) return null;

  const win = prepareCalcWindows(settings);
  const targetFolder = getItemFolderPath(target);
  const targetSegs = getCachedFolderSegments(targetFolder);

  let startIdx = 0;
  let endIdx = allItems.length;

  // Binary search when list is sorted by timestamp (instant even for 100k+ items!)
  if (alreadySorted && allItems.length > 256) {
    const minT = targetTime - win.maxScanSpanMs;
    const maxT = targetTime + win.maxScanSpanMs;
    let lo = 0;
    let hi = allItems.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (getItemTimestampMs(allItems[mid]) < minT) lo = mid + 1;
      else hi = mid;
    }
    startIdx = lo;

    lo = startIdx;
    hi = allItems.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (getItemTimestampMs(allItems[mid]) <= maxT) lo = mid + 1;
      else hi = mid;
    }
    endIdx = lo;
  }

  const localDonors: IndexedGpsDonor[] = [];
  for (let i = startIdx; i < endIdx; i++) {
    const item = allItems[i];
    if (item.id === target.id) continue;
    const t = getItemTimestampMs(item);
    if (!t || t <= 0) continue;
    if (Math.abs(t - targetTime) > win.maxScanSpanMs) continue;
    const coords = resolveGps(item);
    if (!coords) continue;
    const folder = getItemFolderPath(item);
    const segs = getCachedFolderSegments(folder);
    if (stepDistanceSegments(targetSegs, segs) > win.maxSteps) continue;
    localDonors.push({ item, coords, folder, segments: segs, timeMs: t });
  }

  if (localDonors.length === 0) return null;
  localDonors.sort((a, b) => a.timeMs - b.timeMs);
  return findBestDonorForItem(target, localDonors, win);
}

/**
 * Cooperative async version of computeCalculatedGpsForItem that yields on huge pools
 * so clicking Map while playing never blocks the UI thread.
 */
export async function computeCalculatedGpsForItemAsync(
  target: GpsMediaItemLike | null | undefined,
  allItems: GpsMediaItemLike[],
  settings: CalculatedGpsSettings,
  getRealGps?: (item: GpsMediaItemLike) => GpsCoordinates | null,
  alreadySorted: boolean = false,
  isCancelled?: () => boolean,
): Promise<CalculatedGpsMatch | null> {
  if (!target || !settings.enabled || allItems.length === 0) return null;
  if ((target as any).gpsSource === "manual") return null;
  const resolveGps = getRealGps || ((item: GpsMediaItemLike) => normalizeGpsInput(item.gps));
  if (resolveGps(target)) return null;

  const targetTime = getItemTimestampMs(target);
  if (!targetTime || targetTime <= 0) return null;

  const win = prepareCalcWindows(settings);
  const targetFolder = getItemFolderPath(target);
  const targetSegs = getCachedFolderSegments(targetFolder);

  let startIdx = 0;
  let endIdx = allItems.length;

  if (alreadySorted && allItems.length > 256) {
    const minT = targetTime - win.maxScanSpanMs;
    const maxT = targetTime + win.maxScanSpanMs;
    let lo = 0;
    let hi = allItems.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (getItemTimestampMs(allItems[mid]) < minT) lo = mid + 1;
      else hi = mid;
    }
    startIdx = lo;

    lo = startIdx;
    hi = allItems.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (getItemTimestampMs(allItems[mid]) <= maxT) lo = mid + 1;
      else hi = mid;
    }
    endIdx = lo;
  }

  const localDonors: IndexedGpsDonor[] = [];
  let lastYield = performance.now();

  for (let i = startIdx; i < endIdx; i++) {
    if (isCancelled?.()) return null;
    if ((i - startIdx + 1) % 8000 === 0 && performance.now() - lastYield >= 10) {
      await yieldControl();
      if (isCancelled?.()) return null;
      lastYield = performance.now();
    }
    const item = allItems[i];
    if (item.id === target.id) continue;
    const t = getItemTimestampMs(item);
    if (!t || t <= 0) continue;
    if (Math.abs(t - targetTime) > win.maxScanSpanMs) continue;
    const coords = resolveGps(item);
    if (!coords) continue;
    const folder = getItemFolderPath(item);
    const segs = getCachedFolderSegments(folder);
    if (stepDistanceSegments(targetSegs, segs) > win.maxSteps) continue;
    localDonors.push({ item, coords, folder, segments: segs, timeMs: t });
  }

  if (localDonors.length === 0) return null;
  localDonors.sort((a, b) => a.timeMs - b.timeMs);
  return findBestDonorForItem(target, localDonors, win);
}

export type CalculatedGpsFailureReasonCode =
  | "disabled"
  | "missing_timestamp"
  | "no_pool"
  | "no_donors_in_pool"
  | "time_window_too_narrow"
  | "folder_steps_too_strict"
  | "both_too_strict"
  | "no_match";

export interface CalculatedGpsDonorSummary {
  name: string;
  timeDiffMs: number;
  folderSteps: number;
  folder: string;
}

export interface CalculatedGpsDiagnosis {
  match: CalculatedGpsMatch | null;
  reasonCode: CalculatedGpsFailureReasonCode | null;
  title: string;
  reason: string;
  suggestion: string;
  details: {
    totalItemsChecked: number;
    donorCount: number;
    maxHours: number;
    beforeHours: number;
    afterHours: number;
    windowLabel: string;
    maxFolderSteps: number;
    donorDirection?: "before" | "after";
    nearestTimeDonor?: CalculatedGpsDonorSummary;
    nearestStepDonor?: CalculatedGpsDonorSummary;
    suggestedHours?: number;
    suggestedSteps?: number;
  };
}

function formatWindowHoursCompact(hours: number): string {
  const rounded = Math.round(hours * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded}` : `${Number(rounded.toFixed(2))}`;
}

function formatAsymmetricWindowLabel(beforeHours: number, afterHours: number): string {
  const bStr = formatWindowHoursCompact(beforeHours);
  const aStr = formatWindowHoursCompact(afterHours);
  if (Math.abs(beforeHours - afterHours) < 0.01) {
    return `±${bStr}h`;
  }
  return `-${bStr}h / +${aStr}h`;
}

/**
 * Attempts to calculate GPS for a single item and, when no match is found,
 * returns a human-readable diagnostic explaining why and how to fix it.
 */
export function diagnoseCalculatedGpsForItem(
  target: GpsMediaItemLike | null | undefined,
  allItems: GpsMediaItemLike[],
  settings: CalculatedGpsSettings,
  getRealGps?: (item: GpsMediaItemLike) => GpsCoordinates | null,
): CalculatedGpsDiagnosis {
  const symHours = Math.max(5, settings.normalSymmetricMinutes ?? 60) / 60;
  const postBackHours = Math.max(0.25, settings.postArrivalBackHours ?? 2);
  const postFwdHours = Math.max(0.25, settings.postArrivalForwardHours ?? 8);
  const preBackHours = Math.max(0.25, settings.preDepartureBackHours ?? 8);
  const preFwdHours = Math.max(0.25, settings.preDepartureForwardHours ?? 2);
  const beforeHours = Math.max(symHours, postBackHours, preBackHours);
  const afterHours = Math.max(symHours, postFwdHours, preFwdHours);
  const windowLabel = formatAsymmetricWindowLabel(beforeHours, afterHours);
  const beforeMs = beforeHours * 3600 * 1000;
  const afterMs = afterHours * 3600 * 1000;
  const maxHours = Math.max(0.25, settings.maxHours ?? Math.max(beforeHours, afterHours));
  const maxSteps = Math.max(0, Math.round(settings.maxFolderSteps));
  const resolveGps = getRealGps || ((item: GpsMediaItemLike) => normalizeGpsInput(item.gps));

  const baseDetails = {
    totalItemsChecked: allItems.length,
    donorCount: 0,
    maxHours,
    beforeHours,
    afterHours,
    windowLabel,
    maxFolderSteps: maxSteps,
  };

  if (!target || !settings.enabled) {
    return {
      match: null,
      reasonCode: "disabled",
      title: "Calculated GPS Is Turned Off",
      reason: "Calculated GPS Location is currently disabled in Settings.",
      suggestion:
        "Open Calculated GPS Settings and turn the toggle ON to estimate locations from nearby geotagged files.",
      details: baseDetails,
    };
  }

  const targetTime = getItemTimestampMs(target);
  if (!targetTime || targetTime <= 0) {
    return {
      match: null,
      reasonCode: "missing_timestamp",
      title: "Missing Date / Timestamp",
      reason:
        "This file does not have a valid recording date or timestamp, so it cannot be matched against nearby geotagged photos or videos.",
      suggestion:
        "Check that the file has a valid capture date/modified time, or review your Calculated GPS rules in Settings.",
      details: baseDetails,
    };
  }

  if (allItems.length === 0) {
    return {
      match: null,
      reasonCode: "no_pool",
      title: "No Loaded Media To Compare",
      reason:
        "There are no other loaded album files available to borrow GPS coordinates from right now.",
      suggestion:
        "Make sure your album has finished loading its files, then try calculating again.",
      details: baseDetails,
    };
  }

  const targetFolder = getItemFolderPath(target);
  const targetSegs = getFolderPathSegments(targetFolder);

  let bestMatch: {
    item: GpsMediaItemLike;
    coords: GpsCoordinates;
    folder: string;
    steps: number;
    dt: number;
  } | null = null;

  let donorCount = 0;
  let donorsWithoutTime = 0;
  let anyWithinTime = false;
  let anyWithinSteps = false;
  let bestWithinTime: CalculatedGpsDonorSummary | undefined;
  let bestWithinSteps: CalculatedGpsDonorSummary | undefined;
  let bestWithinStepsIsBefore = false;
  let nearestTimeDonor: CalculatedGpsDonorSummary | undefined;
  let nearestTimeIsBefore = false;
  let nearestStepDonor: CalculatedGpsDonorSummary | undefined;

  for (let i = 0; i < allItems.length; i++) {
    const item = allItems[i];
    if (item.id === target.id) continue;
    const coords = resolveGps(item);
    if (!coords) continue;
    donorCount++;

    const t = getItemTimestampMs(item);
    if (!t || t <= 0) {
      donorsWithoutTime++;
      continue;
    }

    const signedDt = t - targetTime;
    const dt = Math.abs(signedDt);
    const isBefore = signedDt <= 0;
    const withinTimeForDir = isBefore ? dt <= beforeMs : dt <= afterMs;
    const folder = getItemFolderPath(item);
    const steps = stepDistanceSegments(targetSegs, getFolderPathSegments(folder));
    const summary: CalculatedGpsDonorSummary = {
      name: item.name,
      timeDiffMs: dt,
      folderSteps: steps,
      folder,
    };

    if (!nearestTimeDonor || dt < nearestTimeDonor.timeDiffMs || (dt === nearestTimeDonor.timeDiffMs && steps < nearestTimeDonor.folderSteps)) {
      nearestTimeDonor = summary;
      nearestTimeIsBefore = isBefore;
    }
    if (!nearestStepDonor || steps < nearestStepDonor.folderSteps || (steps === nearestStepDonor.folderSteps && dt < nearestStepDonor.timeDiffMs)) {
      nearestStepDonor = summary;
    }

    if (withinTimeForDir) {
      anyWithinTime = true;
      if (!bestWithinTime || steps < bestWithinTime.folderSteps || (steps === bestWithinTime.folderSteps && dt < bestWithinTime.timeDiffMs)) {
        bestWithinTime = summary;
      }
    }
    if (steps <= maxSteps) {
      anyWithinSteps = true;
      if (!bestWithinSteps || dt < bestWithinSteps.timeDiffMs || (dt === bestWithinSteps.timeDiffMs && steps < bestWithinSteps.folderSteps)) {
        bestWithinSteps = summary;
        bestWithinStepsIsBefore = isBefore;
      }
    }

    if (withinTimeForDir && steps <= maxSteps) {
      if (!bestMatch || steps < bestMatch.steps || (steps === bestMatch.steps && dt < bestMatch.dt)) {
        bestMatch = { item, coords, folder, steps, dt };
      }
    }
  }

  if (bestMatch) {
    const geo = reverseGeocodeCoords(bestMatch.coords);
    const locationLabel =
      bestMatch.item.locationName?.trim() ||
      geo.label ||
      formatGpsForGoogleMaps(bestMatch.coords) ||
      "";
    return {
      match: {
        coords: bestMatch.coords,
        geo,
        locationLabel,
        sourceVideoId: bestMatch.item.id,
        sourceVideoName: bestMatch.item.name,
        sourceFolder: bestMatch.folder,
        folderSteps: bestMatch.steps,
        timeDiffMs: bestMatch.dt,
      },
      reasonCode: null,
      title: "GPS Calculated",
      reason: "",
      suggestion: "",
      details: {
        ...baseDetails,
        donorCount,
        nearestTimeDonor,
        nearestStepDonor,
      },
    };
  }

  if (donorCount === 0 || donorCount === donorsWithoutTime) {
    return {
      match: null,
      reasonCode: "no_donors_in_pool",
      title: "No Geotagged Files Found",
      reason:
        donorCount === 0
          ? `Checked ${allItems.length.toLocaleString()} loaded file${allItems.length === 1 ? "" : "s"}, and none of them have embedded GPS coordinates yet.`
          : `Found ${donorCount} geotagged file${donorCount === 1 ? "" : "s"}, but none have a valid timestamp to compare against.`,
      suggestion:
        "Wait for the background GPS scan to finish checking other files in this album (or visit Map View to trigger scanning), make sure the album contains at least one photo/video with real GPS coordinates, or adjust your GPS settings.",
      details: {
        ...baseDetails,
        donorCount,
      },
    };
  }

  const formatHoursNeeded = (ms: number) => {
    const hrs = ms / (3600 * 1000);
    if (hrs <= 1) return Math.max(0.5, Math.ceil(hrs * 4) / 4);
    if (hrs <= 24) return Math.ceil(hrs);
    return Math.min(168, Math.ceil(hrs / 6) * 6);
  };

  if (anyWithinTime && bestWithinTime) {
    const suggestedSteps = Math.min(10, bestWithinTime.folderSteps);
    return {
      match: null,
      reasonCode: "folder_steps_too_strict",
      title: "Folder Step Limit Too Strict",
      reason: `Found a geotagged file ("${bestWithinTime.name}") taken ${formatTimeDeltaShort(bestWithinTime.timeDiffMs)} apart (within your ${windowLabel} window), but it is ${bestWithinTime.folderSteps} folder step${bestWithinTime.folderSteps === 1 ? "" : "s"} away, above your limit of ${maxSteps} step${maxSteps === 1 ? "" : "s"}.`,
      suggestion:
        bestWithinTime.folderSteps <= 10
          ? `Increase Max Folder Steps to at least ${suggestedSteps} in Calculated GPS Settings to match "${bestWithinTime.name}".`
          : `The nearest matching file is more than 10 folder steps away. Try moving/grouping related folders closer together or reviewing your GPS settings.`,
      details: {
        ...baseDetails,
        donorCount,
        nearestTimeDonor,
        nearestStepDonor,
        suggestedSteps: bestWithinTime.folderSteps <= 10 ? suggestedSteps : undefined,
      },
    };
  }

  if (anyWithinSteps && bestWithinSteps) {
    const hrsRaw = bestWithinSteps.timeDiffMs / (3600 * 1000);
    const suggestedHours = formatHoursNeeded(bestWithinSteps.timeDiffMs);
    const withinCap = hrsRaw <= 168;
    const dirSide = bestWithinStepsIsBefore ? "before" : "after";
    const settingLabel = bestWithinStepsIsBefore ? "Look Back (-)" : "Look Forward (+)";
    return {
      match: null,
      reasonCode: "time_window_too_narrow",
      title: "Time Window Too Narrow",
      reason: `Found a geotagged file ("${bestWithinSteps.name}") inside your folder limit (${bestWithinSteps.folderSteps} step${bestWithinSteps.folderSteps === 1 ? "" : "s"}), but it was taken ${formatTimeDeltaShort(bestWithinSteps.timeDiffMs)} ${dirSide}, outside your ${windowLabel} window.`,
      suggestion: withinCap
        ? `Increase ${settingLabel} to at least ${suggestedHours}h in Calculated GPS Settings to match "${bestWithinSteps.name}".`
        : `The closest geotagged file in range is over 7 days away (${formatTimeDeltaShort(bestWithinSteps.timeDiffMs)} ${dirSide}). Consider adding a closer geotagged photo/video from the same day.`,
      details: {
        ...baseDetails,
        donorCount,
        donorDirection: dirSide,
        nearestTimeDonor,
        nearestStepDonor,
        suggestedHours: withinCap ? suggestedHours : undefined,
      },
    };
  }

  if (nearestTimeDonor) {
    const hrsRaw = nearestTimeDonor.timeDiffMs / (3600 * 1000);
    const suggestedHours = formatHoursNeeded(nearestTimeDonor.timeDiffMs);
    const suggestedSteps = Math.min(10, nearestTimeDonor.folderSteps);
    const limitForDir = nearestTimeIsBefore ? beforeHours : afterHours;
    const settingLabel = nearestTimeIsBefore ? "Look Back (-)" : "Look Forward (+)";
    const needsTime = hrsRaw > limitForDir;
    const needsSteps = nearestTimeDonor.folderSteps > maxSteps;
    const parts: string[] = [];
    if (needsTime && hrsRaw <= 168) parts.push(`${settingLabel} to at least ${suggestedHours}h`);
    if (needsSteps && nearestTimeDonor.folderSteps <= 10) parts.push(`Max Folder Steps to at least ${suggestedSteps}`);
    return {
      match: null,
      reasonCode: "both_too_strict",
      title: "No Geotagged File Within Parameters",
      reason: `Checked ${donorCount.toLocaleString()} geotagged file${donorCount === 1 ? "" : "s"}, but none matched both your ${windowLabel} window and ${maxSteps} folder step limit. Closest by time is "${nearestTimeDonor.name}" (${formatTimeDeltaShort(nearestTimeDonor.timeDiffMs)} ${nearestTimeIsBefore ? "before" : "after"}, ${nearestTimeDonor.folderSteps} step${nearestTimeDonor.folderSteps === 1 ? "" : "s"} away).`,
      suggestion:
        parts.length > 0
          ? `Open Calculated GPS Settings and increase ${parts.join(" and ")}.`
          : `The nearest geotagged file is very far away (${formatTimeDeltaShort(nearestTimeDonor.timeDiffMs)}, ${nearestTimeDonor.folderSteps} steps). Wait for more files to finish GPS scanning or add closer geotagged media.`,
      details: {
        ...baseDetails,
        donorCount,
        donorDirection: nearestTimeIsBefore ? "before" : "after",
        nearestTimeDonor,
        nearestStepDonor,
        suggestedHours: needsTime && hrsRaw <= 168 ? suggestedHours : undefined,
        suggestedSteps: needsSteps && nearestTimeDonor.folderSteps <= 10 ? suggestedSteps : undefined,
      },
    };
  }

  return {
    match: null,
    reasonCode: "no_match",
    title: "Could Not Calculate GPS",
    reason: "No nearby geotagged file matched your current Calculated GPS settings.",
    suggestion:
      "Open Calculated GPS Settings to widen Max Time Difference or Max Folder Steps, or wait for background GPS scanning to finish.",
    details: {
      ...baseDetails,
      donorCount,
    },
  };
}
