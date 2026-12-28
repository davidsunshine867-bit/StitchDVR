import type { VideoFile } from "./types";
import {
  getCachedMediaDetails,
  getEffectiveBitrateKbps,
  getEffectiveFps,
  getEffectiveResolution,
} from "./mediaDetailsCache";
import {
  CameraTypeCategory,
  getEffectiveCameraInfo,
} from "./cameraTypeUtils";
import {
  DaypartFilter,
  isHourMatchingDaypart,
  safeLocalStorage,
} from "./utils";

export type ResolutionTierFilter =
  | "8k"
  | "4k"
  | "1440p"
  | "1080p"
  | "720p"
  | "sd"
  | "unknown";

export type FpsBucketFilter = "24" | "30" | "60" | "120plus" | "other" | "unknown";

export type IncludeExcludeMode = "off" | "include" | "exclude";

export interface MapDateRangeRule {
  id: string;
  /** YYYY-MM-DD (local timezone, inclusive start of day) */
  startDate: string;
  /** YYYY-MM-DD (local timezone, inclusive end of day) */
  endDate: string;
  label?: string;
}

export interface MapAdvancedFilterState {
  folders: string[];
  folderMode: "include" | "exclude";
  resolutionTiers: ResolutionTierFilter[];
  minWidth: number | null;
  minHeight: number | null;
  fpsBuckets: FpsBucketFilter[];
  fpsMin: number | null;
  fpsMax: number | null;
  bitrateMinMbps: number | null;
  bitrateMaxMbps: number | null;
  cameraTypes: CameraTypeCategory[];
  cameraModels: string[];
  cameraQuery: string;
  dayparts: Exclude<DaypartFilter, "all">[];
  dateRanges: MapDateRangeRule[];
  yearsMode: IncludeExcludeMode;
  selectedYears: number[];
  monthsMode: IncludeExcludeMode;
  selectedMonths: number[]; // 1..12
  includeUnknownSpecs: boolean;
}

export const MAP_ADVANCED_FILTER_STORAGE_KEY = "stitch_dvr_map_advanced_filter_v1";

export const DEFAULT_MAP_ADVANCED_FILTER: MapAdvancedFilterState = {
  folders: [],
  folderMode: "include",
  resolutionTiers: [],
  minWidth: null,
  minHeight: null,
  fpsBuckets: [],
  fpsMin: null,
  fpsMax: null,
  bitrateMinMbps: null,
  bitrateMaxMbps: null,
  cameraTypes: [],
  cameraModels: [],
  cameraQuery: "",
  dayparts: [],
  dateRanges: [],
  yearsMode: "off",
  selectedYears: [],
  monthsMode: "off",
  selectedMonths: [],
  includeUnknownSpecs: false,
};

export const MONTH_LABELS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const RESOLUTION_TIER_OPTIONS: Array<{
  id: ResolutionTierFilter;
  label: string;
  hint: string;
}> = [
  { id: "8k", label: "8K", hint: "≥7600w / 4300h" },
  { id: "4k", label: "4K", hint: "≥3800w / 2100h" },
  { id: "1440p", label: "1440p", hint: "≥2500w / 1400h" },
  { id: "1080p", label: "1080p", hint: "≥1900w / 1060h" },
  { id: "720p", label: "720p", hint: "≥1260w / 700h" },
  { id: "sd", label: "SD", hint: "<720p" },
  { id: "unknown", label: "Unprobed", hint: "No dims yet" },
];

export const FPS_BUCKET_OPTIONS: Array<{
  id: FpsBucketFilter;
  label: string;
  hint: string;
}> = [
  { id: "24", label: "24 fps", hint: "≤25.5" },
  { id: "30", label: "30 fps", hint: "25.5–35" },
  { id: "60", label: "60 fps", hint: "45–65" },
  { id: "120plus", label: "90–120+", hint: "≥85" },
  { id: "other", label: "Other", hint: "Unusual rate" },
  { id: "unknown", label: "Unprobed", hint: "No FPS / photo" },
];

export function normalizeFolderForFilter(raw: string): string {
  let cleaned = (raw || "").trim().replace(/\//g, "\\");
  if (!cleaned) return "";
  if (/^[a-zA-Z]$/.test(cleaned)) {
    cleaned = cleaned.toUpperCase() + ":\\";
  } else if (/^[a-zA-Z]:$/.test(cleaned)) {
    cleaned = cleaned.toUpperCase() + "\\";
  } else if (/^[a-zA-Z]:[^\\]/.test(cleaned)) {
    cleaned = cleaned[0].toUpperCase() + ":\\" + cleaned.slice(2);
  } else if (/^[a-zA-Z]:\\/.test(cleaned)) {
    cleaned = cleaned[0].toUpperCase() + cleaned.slice(1);
  }
  if (cleaned.length > 3) {
    cleaned = cleaned.replace(/[\\]+$/, "");
  }
  return cleaned;
}

export function getFolderFromMediaPath(rawPath?: string | null): string {
  if (!rawPath) return "";
  const cleaned = String(rawPath).trim().replace(/\//g, "\\");
  if (!cleaned) return "";
  // If it already looks like a drive root
  if (/^[a-zA-Z]:\\?$/.test(cleaned)) {
    return cleaned[0].toUpperCase() + ":\\";
  }
  const lastSlash = cleaned.lastIndexOf("\\");
  if (lastSlash === -1) return "";
  if (lastSlash === 2 && /^[a-zA-Z]:\\/.test(cleaned)) {
    return cleaned.slice(0, 3);
  }
  return normalizeFolderForFilter(cleaned.slice(0, lastSlash));
}

function normalizePathKeyLower(p: string): string {
  return normalizeFolderForFilter(p).toLowerCase();
}

export function loadMapAdvancedFilter(): MapAdvancedFilterState {
  try {
    const raw = safeLocalStorage.getItem(MAP_ADVANCED_FILTER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MAP_ADVANCED_FILTER };
    const parsed = JSON.parse(raw) as Partial<MapAdvancedFilterState>;
    return {
      ...DEFAULT_MAP_ADVANCED_FILTER,
      ...parsed,
      folders: Array.isArray(parsed.folders)
        ? parsed.folders.map(normalizeFolderForFilter).filter(Boolean)
        : [],
      folderMode: parsed.folderMode === "exclude" ? "exclude" : "include",
      resolutionTiers: Array.isArray(parsed.resolutionTiers) ? parsed.resolutionTiers : [],
      fpsBuckets: Array.isArray(parsed.fpsBuckets) ? parsed.fpsBuckets : [],
      cameraTypes: Array.isArray(parsed.cameraTypes) ? parsed.cameraTypes : [],
      cameraModels: Array.isArray(parsed.cameraModels) ? parsed.cameraModels : [],
      dayparts: Array.isArray(parsed.dayparts) ? parsed.dayparts : [],
      dateRanges: Array.isArray(parsed.dateRanges) ? parsed.dateRanges : [],
      selectedYears: Array.isArray(parsed.selectedYears) ? parsed.selectedYears : [],
      selectedMonths: Array.isArray(parsed.selectedMonths) ? parsed.selectedMonths : [],
      yearsMode:
        parsed.yearsMode === "include" || parsed.yearsMode === "exclude"
          ? parsed.yearsMode
          : "off",
      monthsMode:
        parsed.monthsMode === "include" || parsed.monthsMode === "exclude"
          ? parsed.monthsMode
          : "off",
      cameraQuery: typeof parsed.cameraQuery === "string" ? parsed.cameraQuery : "",
      includeUnknownSpecs: Boolean(parsed.includeUnknownSpecs),
    };
  } catch {
    return { ...DEFAULT_MAP_ADVANCED_FILTER };
  }
}

export function saveMapAdvancedFilter(state: MapAdvancedFilterState): void {
  try {
    safeLocalStorage.setItem(MAP_ADVANCED_FILTER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function countActiveMapAdvancedFilterRules(f: MapAdvancedFilterState): number {
  let count = 0;
  if (f.folders.length > 0) count++;
  if (f.resolutionTiers.length > 0 || f.minWidth !== null || f.minHeight !== null) count++;
  if (f.fpsBuckets.length > 0 || f.fpsMin !== null || f.fpsMax !== null) count++;
  if (f.bitrateMinMbps !== null || f.bitrateMaxMbps !== null) count++;
  if (f.cameraTypes.length > 0 || f.cameraModels.length > 0 || f.cameraQuery.trim().length > 0) {
    count++;
  }
  if (f.dayparts.length > 0) count++;
  if (f.dateRanges.some((r) => r.startDate || r.endDate)) count++;
  if (f.yearsMode !== "off" && f.selectedYears.length > 0) count++;
  if (f.monthsMode !== "off" && f.selectedMonths.length > 0) count++;
  return count;
}

export function hasActiveMapAdvancedFilter(f: MapAdvancedFilterState): boolean {
  return countActiveMapAdvancedFilterRules(f) > 0;
}

export function describeActiveMapAdvancedFilter(f: MapAdvancedFilterState): string[] {
  const parts: string[] = [];
  if (f.folders.length > 0) {
    parts.push(
      `${f.folderMode === "exclude" ? "Excl." : ""} ${f.folders.length} folder${f.folders.length === 1 ? "" : "s"}`.trim(),
    );
  }
  if (f.dayparts.length > 0) {
    parts.push(f.dayparts.map((d) => d[0].toUpperCase() + d.slice(1)).join("/"));
  }
  if (f.dateRanges.some((r) => r.startDate || r.endDate)) {
    const valid = f.dateRanges.filter((r) => r.startDate || r.endDate).length;
    parts.push(`${valid} date range${valid === 1 ? "" : "s"}`);
  }
  if (f.yearsMode !== "off" && f.selectedYears.length > 0) {
    parts.push(
      `${f.yearsMode === "exclude" ? "Not " : ""}${f.selectedYears.slice().sort().join(", ")}`,
    );
  }
  if (f.monthsMode !== "off" && f.selectedMonths.length > 0) {
    const names = f.selectedMonths
      .slice()
      .sort((a, b) => a - b)
      .map((m) => MONTH_LABELS_SHORT[m - 1])
      .filter(Boolean);
    parts.push(`${f.monthsMode === "exclude" ? "No " : ""}${names.slice(0, 3).join("/")}${names.length > 3 ? ` +${names.length - 3}` : ""}`);
  }
  if (f.resolutionTiers.length > 0 || f.minWidth || f.minHeight) {
    parts.push(
      f.resolutionTiers.length > 0
        ? f.resolutionTiers.map((t) => t.toUpperCase()).join("/")
        : `≥${f.minWidth || 0}×${f.minHeight || 0}`,
    );
  }
  if (f.fpsBuckets.length > 0 || f.fpsMin !== null || f.fpsMax !== null) {
    parts.push(
      f.fpsBuckets.length > 0
        ? `${f.fpsBuckets.join("/")} fps`
        : `${f.fpsMin ?? 0}–${f.fpsMax ?? "∞"} fps`,
    );
  }
  if (f.bitrateMinMbps !== null || f.bitrateMaxMbps !== null) {
    parts.push(`${f.bitrateMinMbps ?? 0}–${f.bitrateMaxMbps ?? "∞"} Mbps`);
  }
  if (f.cameraTypes.length > 0) {
    parts.push(f.cameraTypes.slice(0, 2).join(", ") + (f.cameraTypes.length > 2 ? ` +${f.cameraTypes.length - 2}` : ""));
  }
  if (f.cameraModels.length > 0) {
    parts.push(`${f.cameraModels.length} cam${f.cameraModels.length === 1 ? "" : "s"}`);
  }
  if (f.cameraQuery.trim()) {
    parts.push(`cam:"${f.cameraQuery.trim()}"`);
  }
  return parts;
}

export function classifyResolutionTier(
  width: number,
  height: number,
): Exclude<ResolutionTierFilter, "unknown"> {
  const longEdge = Math.max(width, height);
  const shortEdge = Math.min(width, height);
  if (longEdge >= 7600 || shortEdge >= 4300) return "8k";
  if (longEdge >= 3800 || shortEdge >= 2100) return "4k";
  if (longEdge >= 2500 || shortEdge >= 1400) return "1440p";
  if (longEdge >= 1900 || shortEdge >= 1060) return "1080p";
  if (longEdge >= 1260 || shortEdge >= 700) return "720p";
  return "sd";
}

export function classifyFpsBucket(fps: number): Exclude<FpsBucketFilter, "unknown"> {
  if (fps <= 25.5) return "24";
  if (fps <= 35) return "30";
  if (fps >= 45 && fps <= 65) return "60";
  if (fps >= 85) return "120plus";
  return "other";
}

function parseLocalDateStartMs(ymd: string): number | null {
  if (!ymd) return null;
  const parts = ymd.split("-").map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0).getTime();
}

function parseLocalDateEndMs(ymd: string): number | null {
  if (!ymd) return null;
  const parts = ymd.split("-").map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999).getTime();
}

export interface CompiledMapAdvancedFilter {
  active: boolean;
  foldersNorm: string[];
  folderMode: "include" | "exclude";
  resolutionSet: Set<ResolutionTierFilter> | null;
  minWidth: number | null;
  minHeight: number | null;
  fpsSet: Set<FpsBucketFilter> | null;
  fpsMin: number | null;
  fpsMax: number | null;
  bitrateMinKbps: number | null;
  bitrateMaxKbps: number | null;
  cameraTypeSet: Set<CameraTypeCategory> | null;
  cameraModelSet: Set<string> | null;
  cameraQueryLow: string;
  dayparts: Exclude<DaypartFilter, "all">[];
  dateRangesMs: Array<{ startMs: number | null; endMs: number | null }>;
  yearsMode: IncludeExcludeMode;
  yearSet: Set<number> | null;
  monthsMode: IncludeExcludeMode;
  monthSet: Set<number> | null;
  includeUnknownSpecs: boolean;
}

export function compileMapAdvancedFilter(
  f: MapAdvancedFilterState,
): CompiledMapAdvancedFilter {
  const foldersNorm = f.folders.map(normalizePathKeyLower).filter(Boolean);
  const dateRangesMs = f.dateRanges
    .map((r) => ({
      startMs: parseLocalDateStartMs(r.startDate),
      endMs: parseLocalDateEndMs(r.endDate),
    }))
    .filter((r) => r.startMs !== null || r.endMs !== null);
  const cameraQueryLow = f.cameraQuery.trim().toLowerCase();

  return {
    active: hasActiveMapAdvancedFilter(f),
    foldersNorm,
    folderMode: f.folderMode,
    resolutionSet: f.resolutionTiers.length > 0 ? new Set(f.resolutionTiers) : null,
    minWidth: f.minWidth !== null && Number.isFinite(f.minWidth) ? f.minWidth : null,
    minHeight: f.minHeight !== null && Number.isFinite(f.minHeight) ? f.minHeight : null,
    fpsSet: f.fpsBuckets.length > 0 ? new Set(f.fpsBuckets) : null,
    fpsMin: f.fpsMin !== null && Number.isFinite(f.fpsMin) ? f.fpsMin : null,
    fpsMax: f.fpsMax !== null && Number.isFinite(f.fpsMax) ? f.fpsMax : null,
    bitrateMinKbps:
      f.bitrateMinMbps !== null && Number.isFinite(f.bitrateMinMbps)
        ? f.bitrateMinMbps * 1000
        : null,
    bitrateMaxKbps:
      f.bitrateMaxMbps !== null && Number.isFinite(f.bitrateMaxMbps)
        ? f.bitrateMaxMbps * 1000
        : null,
    cameraTypeSet: f.cameraTypes.length > 0 ? new Set(f.cameraTypes) : null,
    cameraModelSet:
      f.cameraModels.length > 0
        ? new Set(f.cameraModels.map((m) => m.trim().toLowerCase()))
        : null,
    cameraQueryLow,
    dayparts: f.dayparts,
    dateRangesMs,
    yearsMode: f.yearsMode,
    yearSet:
      f.yearsMode !== "off" && f.selectedYears.length > 0
        ? new Set(f.selectedYears)
        : null,
    monthsMode: f.monthsMode,
    monthSet:
      f.monthsMode !== "off" && f.selectedMonths.length > 0
        ? new Set(f.selectedMonths)
        : null,
    includeUnknownSpecs: f.includeUnknownSpecs,
  };
}

export function doesPointMatchCompiledAdvancedFilter(
  pt: {
    video: VideoFile;
    folderPath: string;
    timestampMs: number;
    isPhotoItem: boolean;
  },
  c: CompiledMapAdvancedFilter,
): boolean {
  if (!c.active) return true;
  const v = pt.video;

  // 1. Folders Filter
  if (c.foldersNorm.length > 0) {
    const rawCandidate =
      v.absolutePath ||
      (v.file as any)?.__tauriPath ||
      (v.file as any)?.absolutePath ||
      pt.folderPath ||
      v.relativePath ||
      "";
    const candidateFolder = normalizePathKeyLower(
      rawCandidate.includes(".") &&
        /\\\s*[^\\]+\.[a-z0-9]{2,5}$/i.test(rawCandidate.replace(/\//g, "\\"))
        ? getFolderFromMediaPath(rawCandidate)
        : pt.folderPath || getFolderFromMediaPath(rawCandidate),
    );
    const fullLower = normalizePathKeyLower(rawCandidate);
    const matchedFolder = c.foldersNorm.some((target) => {
      if (target.endsWith("\\")) {
        return (
          candidateFolder.startsWith(target) ||
          fullLower.startsWith(target) ||
          candidateFolder === target
        );
      }
      return (
        candidateFolder === target ||
        candidateFolder.startsWith(target + "\\") ||
        fullLower.startsWith(target + "\\")
      );
    });
    if (c.folderMode === "include" && !matchedFolder) return false;
    if (c.folderMode === "exclude" && matchedFolder) return false;
  }

  // 2. Date Ranges, Years, Months, Dayparts (Dawn/Day/Dusk/Night)
  const ts = pt.timestampMs || v.startTime || v.lastModified || 0;
  if (
    c.dateRangesMs.length > 0 ||
    c.yearSet ||
    c.monthSet ||
    c.dayparts.length > 0
  ) {
    if (!ts || !Number.isFinite(ts) || ts <= 0) return false;
    if (c.dateRangesMs.length > 0) {
      const inAnyRange = c.dateRangesMs.some((r) => {
        if (r.startMs !== null && ts < r.startMs) return false;
        if (r.endMs !== null && ts > r.endMs) return false;
        return true;
      });
      if (!inAnyRange) return false;
    }
    const d = new Date(ts);
    if (c.yearSet) {
      const yr = d.getFullYear();
      const hasYr = c.yearSet.has(yr);
      if (c.yearsMode === "include" && !hasYr) return false;
      if (c.yearsMode === "exclude" && hasYr) return false;
    }
    if (c.monthSet) {
      const mo = d.getMonth() + 1;
      const hasMo = c.monthSet.has(mo);
      if (c.monthsMode === "include" && !hasMo) return false;
      if (c.monthsMode === "exclude" && hasMo) return false;
    }
    if (c.dayparts.length > 0) {
      const hour = d.getHours();
      const matchesDaypart = c.dayparts.some((dp) => isHourMatchingDaypart(hour, dp));
      if (!matchesDaypart) return false;
    }
  }

  // Lazily fetch cached details only when a spec or camera filter is active
  const needsDetails =
    Boolean(c.resolutionSet) ||
    c.minWidth !== null ||
    c.minHeight !== null ||
    Boolean(c.fpsSet) ||
    c.fpsMin !== null ||
    c.fpsMax !== null ||
    c.bitrateMinKbps !== null ||
    c.bitrateMaxKbps !== null ||
    Boolean(c.cameraTypeSet) ||
    Boolean(c.cameraModelSet) ||
    Boolean(c.cameraQueryLow);

  if (!needsDetails) return true;
  const det = getCachedMediaDetails(v);

  // 3. Resolution
  if (c.resolutionSet || c.minWidth !== null || c.minHeight !== null) {
    const res = getEffectiveResolution(v, det);
    if (!res) {
      if (c.resolutionSet?.has("unknown") || c.includeUnknownSpecs) {
        // allowed
      } else {
        return false;
      }
    } else {
      if (c.resolutionSet) {
        const tier = classifyResolutionTier(res.width, res.height);
        if (!c.resolutionSet.has(tier)) return false;
      }
      if (c.minWidth !== null && Math.max(res.width, res.height) < c.minWidth) return false;
      if (c.minHeight !== null && Math.min(res.width, res.height) < c.minHeight) return false;
    }
  }

  // 4. FPS
  if (c.fpsSet || c.fpsMin !== null || c.fpsMax !== null) {
    const fps = pt.isPhotoItem ? null : getEffectiveFps(v, det);
    if (!fps || !Number.isFinite(fps) || fps <= 0) {
      if (c.fpsSet?.has("unknown") || c.includeUnknownSpecs) {
        // allowed
      } else {
        return false;
      }
    } else {
      if (c.fpsSet && !c.fpsSet.has(classifyFpsBucket(fps))) return false;
      if (c.fpsMin !== null && fps < c.fpsMin) return false;
      if (c.fpsMax !== null && fps > c.fpsMax) return false;
    }
  }

  // 5. Bitrate
  if (c.bitrateMinKbps !== null || c.bitrateMaxKbps !== null) {
    const kbps = pt.isPhotoItem ? null : getEffectiveBitrateKbps(v, det);
    if (!kbps || !Number.isFinite(kbps) || kbps <= 0) {
      if (!c.includeUnknownSpecs) return false;
    } else {
      if (c.bitrateMinKbps !== null && kbps < c.bitrateMinKbps) return false;
      if (c.bitrateMaxKbps !== null && kbps > c.bitrateMaxKbps) return false;
    }
  }

  // 6. Camera Type & Model
  if (c.cameraTypeSet || c.cameraModelSet || c.cameraQueryLow) {
    const cam = getEffectiveCameraInfo(v, det);
    if (c.cameraTypeSet && !c.cameraTypeSet.has(cam.type)) return false;
    if (c.cameraModelSet) {
      const mLow = cam.model.toLowerCase();
      if (!mLow || !c.cameraModelSet.has(mLow)) return false;
    }
    if (c.cameraQueryLow) {
      const hay = `${cam.model} ${cam.type}`.toLowerCase();
      if (!hay.includes(c.cameraQueryLow)) return false;
    }
  }

  return true;
}
