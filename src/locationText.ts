import { formatGpsForGoogleMaps, reverseGeocodeCoords, type GpsCoordinates } from "./gpsUtils";

/** What the location text on the player can show. */
export interface LocationParts {
  city: string;
  state: string;
  country: string;
  coords: GpsCoordinates | null;
  /** The name to fall back on, such as one that was typed in for a file. */
  label: string;
}

export function getLocationParts(coords: GpsCoordinates | null, label?: string | null): LocationParts {
  const parts: LocationParts = { city: "", state: "", country: "", coords, label: label && label !== "N/A" ? label : "" };
  if (!coords) return parts;
  const geo = reverseGeocodeCoords(coords);
  if (geo.isOcean) return { ...parts, city: geo.oceanName || "At sea", label: geo.oceanName || parts.label };
  const [city = "", ...state] = (geo.city || "").split(", ");
  return { ...parts, city, state: state.join(", "), country: geo.country || "", label: parts.label || geo.label || "" };
}

export const LOCATION_FORMATS = [
  { id: "city-country", label: "City, Country", pattern: "{CITY}, {COUNTRY}" },
  { id: "city-state-country", label: "City, State, Country", pattern: "{CITY}, {STATE}, {COUNTRY}" },
  { id: "city-state", label: "City, State", pattern: "{CITY}, {STATE}" },
  { id: "two-lines", label: "Country above City (two lines)", pattern: "{COUNTRY} | {CITY}" },
  { id: "two-lines-city", label: "City above Country (two lines)", pattern: "{CITY} | {COUNTRY}" },
  { id: "city", label: "City only", pattern: "{CITY}" },
  { id: "country", label: "Country only", pattern: "{COUNTRY}" },
  { id: "country-city", label: "Country, City", pattern: "{COUNTRY}, {CITY}" },
  { id: "city-coords", label: "GPS position above City, Country", pattern: "{GPS} | {CITY}, {COUNTRY}" },
  { id: "coords", label: "GPS position only", pattern: "{GPS}" },
  { id: "custom", label: "Custom text", pattern: "" },
] as const;
export type LocationFormat = (typeof LOCATION_FORMATS)[number]["id"];
export const LOCATION_TOKENS = ["{CITY}", "{STATE}", "{COUNTRY}", "{GPS}", "{LAT}", "{LNG}"];

/** One or two lines; the first of two is the small one, like the date of the clock. */
export function formatLocation(parts: LocationParts, pattern: string): { small: string; large: string } | null {
  const hasPlace = Boolean(parts.city || parts.country);
  if (!parts.coords && !parts.label) return null;
  const values: Record<string, string> = {
    CITY: parts.city,
    STATE: parts.state,
    COUNTRY: parts.country,
    GPS: parts.coords ? formatGpsForGoogleMaps(parts.coords) || "" : "",
    LAT: parts.coords ? parts.coords.lat.toFixed(5) : "",
    LNG: parts.coords ? parts.coords.lng.toFixed(5) : "",
  };
  const fill = (text: string) =>
    text
      .replace(/\{(\w+)\}/g, (token, name: string) => values[name.toUpperCase()] ?? token)
      // Commas around something that is not known.
      .replace(/(?:\s*,\s*){2,}/g, ", ")
      .replace(/^[\s,]+|[\s,]+$/g, "");
  const lines = pattern.split("|").map(fill).filter(Boolean);
  if (lines.length === 0 || (!hasPlace && !/\{(?:GPS|LAT|LNG)\}/i.test(pattern))) {
    return { small: "", large: parts.label || values.GPS };
  }
  return lines.length > 1 ? { small: lines[0], large: lines.slice(1).join(" ") } : { small: "", large: lines[0] };
}
