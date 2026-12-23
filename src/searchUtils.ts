import { Album, VideoFile } from "./types";
import { safeLocalStorage, isPhoto, createPlayableMediaUrl, revokePlayableMediaUrl, applyMediaCorsForUrl, formatDuration } from "./utils";

export interface SearchScope {
  includeFolders: boolean;
  includeFiles: boolean;
}

export interface SearchHistoryItem {
  id: string;
  query: string;
  matchCount: number;
  scope: SearchScope;
  timestamp: number;
}

export interface WatchHistoryItem {
  id: string;
  videoId: string;
  videoName: string;
  folderPath: string;
  timestamp: number; // millisecond playback timestamp
  dateFormatted: string;
  durationSec: number;
  visitedAt: number; // Date.now()
  thumbnailUrl?: string;
  actionDetected?: string;
  albumId?: string;
  albumName?: string;
  absolutePath?: string;
  relativePath?: string;
  fileSize?: number;
  lastModified?: number;
  videoStartTimeMs?: number;
  isPhoto?: boolean;
  rotation?: number;
  directoryPath?: string;
}

// ---------------------------------------------------------------------------
// V6.02: Car DVR Action Detection & Pre-Roll Engine Interfaces
// ---------------------------------------------------------------------------

export interface DetectedActionTime {
  actionSeconds: number; // exact second offset where incident happens
  jumpSeconds: number; // second offset clamped after subtracting pre-roll
  rawText: string; // original matched substring, e.g. "at 1m14s"
  formatted: string; // e.g. "1m 14s"
  jumpFormatted: string; // e.g. "1m 11s"
  source: "filename" | "folder" | "query";
  preRollSec: number; // seconds subtracted (e.g. 3)
}

export type SizeUnit = "B" | "KB" | "MB" | "GB";

export interface SearchEngineConfig {
  actionPreRollSec: number; // default: 3s
  actionDetectionEnabled: boolean; // default: true
  // File size filtering
  sizeFilterEnabled: boolean; // default: false
  minSizeBytes: number | null; // e.g. 0
  maxSizeBytes: number | null; // e.g. 104857600
  minSizeValue: string; // "0"
  minSizeUnit: SizeUnit; // "MB"
  maxSizeValue: string; // "100"
  maxSizeUnit: SizeUnit; // "MB"
  // Duration filtering
  durationFilterEnabled: boolean; // default: false
  minDurationSec: number | null;
  maxDurationSec: number | null;
  minDurationValue: string; // "0"
  maxDurationValue: string; // "300"
  // Match options
  matchMode: "and" | "or" | "exact"; // "and"
  caseSensitive: boolean; // false
  showActionBadge: boolean; // true
  // Playback & Auto-Advance options
  autoPlayOnJump: boolean; // default: true
  autoAdvanceNextSearchResult: boolean; // default: false
}

export const DEFAULT_SEARCH_CONFIG: SearchEngineConfig = {
  actionPreRollSec: 3,
  actionDetectionEnabled: true,
  sizeFilterEnabled: false,
  minSizeBytes: null,
  maxSizeBytes: null,
  minSizeValue: "0",
  minSizeUnit: "MB",
  maxSizeValue: "100",
  maxSizeUnit: "MB",
  durationFilterEnabled: false,
  minDurationSec: null,
  maxDurationSec: null,
  minDurationValue: "0",
  maxDurationValue: "300",
  matchMode: "and",
  caseSensitive: false,
  showActionBadge: true,
  autoPlayOnJump: true,
  autoAdvanceNextSearchResult: false,
};

const SEARCH_CONFIG_KEY = "stitch_dvr_search_config";
const PREROLL_STORAGE_KEY = "stitch_dvr_search_preroll_sec";

export function parseSizeToBytes(value: string | number, unit: SizeUnit): number {
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (isNaN(num) || num < 0) return 0;
  switch (unit) {
    case "KB":
      return Math.round(num * 1024);
    case "MB":
      return Math.round(num * 1024 * 1024);
    case "GB":
      return Math.round(num * 1024 * 1024 * 1024);
    case "B":
    default:
      return Math.round(num);
  }
}

export function formatActionSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}h ${m}m ${s.toString().padStart(2, "0")}s`;
  }
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

export function getSearchEngineConfig(): SearchEngineConfig {
  try {
    const raw = safeLocalStorage.getItem(SEARCH_CONFIG_KEY);
    let parsed: any = raw ? JSON.parse(raw) : null;
    const legacyPreroll = safeLocalStorage.getItem(PREROLL_STORAGE_KEY);

    const config: SearchEngineConfig = {
      ...DEFAULT_SEARCH_CONFIG,
      ...(parsed || {}),
    };

    if (legacyPreroll !== null && (!parsed || parsed.actionPreRollSec === undefined)) {
      const p = parseFloat(legacyPreroll);
      if (!isNaN(p) && p >= 0) {
        config.actionPreRollSec = p;
      }
    }

    if (config.autoPlayOnJump === undefined) {
      config.autoPlayOnJump = true;
    }
    if (config.autoAdvanceNextSearchResult === undefined) {
      config.autoAdvanceNextSearchResult = false;
    }

    return config;
  } catch {
    return { ...DEFAULT_SEARCH_CONFIG };
  }
}

export function saveSearchEngineConfig(
  partial: Partial<SearchEngineConfig>
): SearchEngineConfig {
  try {
    const current = getSearchEngineConfig();
    const updated: SearchEngineConfig = {
      ...current,
      ...partial,
    };

    // Keep minSizeBytes & maxSizeBytes synchronized if string values or units changed
    if (
      partial.minSizeValue !== undefined ||
      partial.minSizeUnit !== undefined ||
      partial.sizeFilterEnabled !== undefined
    ) {
      if (updated.sizeFilterEnabled && updated.minSizeValue.trim() !== "") {
        updated.minSizeBytes = parseSizeToBytes(updated.minSizeValue, updated.minSizeUnit);
      } else if (!updated.sizeFilterEnabled) {
        updated.minSizeBytes = null;
      }
    }

    if (
      partial.maxSizeValue !== undefined ||
      partial.maxSizeUnit !== undefined ||
      partial.sizeFilterEnabled !== undefined
    ) {
      if (updated.sizeFilterEnabled && updated.maxSizeValue.trim() !== "") {
        updated.maxSizeBytes = parseSizeToBytes(updated.maxSizeValue, updated.maxSizeUnit);
      } else if (!updated.sizeFilterEnabled) {
        updated.maxSizeBytes = null;
      }
    }

    // Keep minDurationSec & maxDurationSec synchronized
    if (
      partial.minDurationValue !== undefined ||
      partial.durationFilterEnabled !== undefined
    ) {
      if (updated.durationFilterEnabled && updated.minDurationValue.trim() !== "") {
        const d = parseFloat(updated.minDurationValue);
        updated.minDurationSec = !isNaN(d) ? d : null;
      } else if (!updated.durationFilterEnabled) {
        updated.minDurationSec = null;
      }
    }

    if (
      partial.maxDurationValue !== undefined ||
      partial.durationFilterEnabled !== undefined
    ) {
      if (updated.durationFilterEnabled && updated.maxDurationValue.trim() !== "") {
        const d = parseFloat(updated.maxDurationValue);
        updated.maxDurationSec = !isNaN(d) ? d : null;
      } else if (!updated.durationFilterEnabled) {
        updated.maxDurationSec = null;
      }
    }

    safeLocalStorage.setItem(SEARCH_CONFIG_KEY, JSON.stringify(updated));
    safeLocalStorage.setItem(PREROLL_STORAGE_KEY, String(updated.actionPreRollSec));

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("stitch-search-config-updated", { detail: updated })
      );
    }
    return updated;
  } catch {
    return getSearchEngineConfig();
  }
}

export function resetSearchEngineConfig(): SearchEngineConfig {
  return saveSearchEngineConfig(DEFAULT_SEARCH_CONFIG);
}

// ---------------------------------------------------------------------------
// V6.02: Timestamp Parser for Car DVR Action Detection
// ---------------------------------------------------------------------------

/**
 * Parses timestamp notations from text (file name or search query).
 * Accurately parses:
 * - "T-Bone at 1m14s" -> 74s
 * - "1m14" -> 74s
 * - "1:14" -> 74s
 * - "1m 14" / "1m 14s" -> 74s
 * - "1min 14sec" -> 74s
 * - "01m14s" -> 74s
 * - "at 45s" / "45sec" -> 45s
 * - "1h14m20s" -> 4460s
 */
export function parseActionTimestamp(
  text: string
): { seconds: number; rawText: string; formatted: string } | null {
  if (!text || typeof text !== "string") return null;

  // 1. Hours, Minutes, Seconds (e.g., 1h14m20s, 1h 14m 20s, 1h14m, 1h 14, 1 hour 14 mins, 1h14m20s_H265)
  // Use (?![a-zA-Z0-9]) instead of \b so that underscores ('_H265', '_edit') and extensions properly delimit timestamps
  const hmsRegex =
    /(?:(?:at|@|time|around|ts|incident)\s*[:=_ -]?\s*)?(\d{1,2})\s*(?:h|hr|hrs|hours?)\s*[-_ ]?\s*(\d{1,2})\s*(?:m|min|mins?|minutes?)?(?:\s*[-_ ]?\s*(\d{1,2})\s*(?:s|sec|secs?|seconds?)?)?(?![a-zA-Z0-9])/i;
  const hmsMatch = text.match(hmsRegex);
  if (hmsMatch) {
    const hours = parseInt(hmsMatch[1], 10);
    const mins = hmsMatch[2] ? parseInt(hmsMatch[2], 10) : 0;
    const secs = hmsMatch[3] ? parseInt(hmsMatch[3], 10) : 0;
    const total = hours * 3600 + mins * 60 + secs;
    if (total > 0 && mins < 60 && secs < 60) {
      return {
        seconds: total,
        rawText: hmsMatch[0].trim(),
        formatted: `${hours}h ${mins}m${secs > 0 ? ` ${secs.toString().padStart(2, "0")}s` : ""}`,
      };
    }
  }

  // 2. Minutes & Seconds with m/min indicator:
  // e.g. "1m22s_H265", "1m22s", "1m14", "1m 14s", "1m 14", "1min 14sec", "1min14", "01m14s", "1m-14s", "1m_14s", "1m22sec"
  const msRegex =
    /(?:(?:at|@|time|around|ts|incident)\s*[:=_ -]?\s*)?(\d{1,3})\s*(?:m|min|mins?|minutes?)\s*[-_ ]?\s*(\d{1,2})\s*(?:s|sec|secs?|seconds?)?(?![a-zA-Z0-9])/i;
  const msMatch = text.match(msRegex);
  if (msMatch) {
    const mins = parseInt(msMatch[1], 10);
    const secs = parseInt(msMatch[2], 10);
    if (secs < 60) {
      const total = mins * 60 + secs;
      return {
        seconds: total,
        rawText: msMatch[0].trim(),
        formatted: `${mins}m ${secs.toString().padStart(2, "0")}s`,
      };
    }
  }

  // 2b. Standalone minutes with explicit m/min:
  // e.g. "at 2m", "2min", "2mins", "2 minutes", "2m_H265.mp4"
  const mOnlyRegex =
    /(?:(?:at|@|time|around|ts|incident)\s*[:=_ -]?\s*)?(\d{1,3})\s*(?:m|min|mins|minutes)(?![a-zA-Z0-9])/i;
  const mOnlyMatch = text.match(mOnlyRegex);
  if (mOnlyMatch) {
    const mins = parseInt(mOnlyMatch[1], 10);
    if (mins > 0 && mins < 360) {
      return {
        seconds: mins * 60,
        rawText: mOnlyMatch[0].trim(),
        formatted: `${mins}m 00s`,
      };
    }
  }

  // 3a. Colon time notation with H:MM:SS:
  // e.g. "at 1:14:20" or "01:14:20" or "1:14:20_H265"
  const colonHmsRegex =
    /(?:(?:at|@|time|around|ts|incident)\s*[:=_ -]?\s*)?(\d{1,2}):(\d{2}):(\d{2})(?![a-zA-Z0-9])/i;
  const colonHmsMatch = text.match(colonHmsRegex);
  if (colonHmsMatch) {
    const hours = parseInt(colonHmsMatch[1], 10);
    const mins = parseInt(colonHmsMatch[2], 10);
    const secs = parseInt(colonHmsMatch[3], 10);
    if (mins < 60 && secs < 60) {
      const total = hours * 3600 + mins * 60 + secs;
      return {
        seconds: total,
        rawText: colonHmsMatch[0].trim(),
        formatted: `${hours}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`,
      };
    }
  }

  // 3b. Colon time notation with M:SS:
  // e.g. "at 1:14", "@ 1:14", "1:14", "01:14"
  // Make sure not part of a date like 2024-05-01 12:30 or 2016_0211_170547
  const colonMsRegex =
    /(?:(?:at|@|time|around|ts|incident)\s*[:=_ -]?\s*)?(\d{1,3}):(\d{2})(?![a-zA-Z0-9])/i;
  const colonMsMatch = text.match(colonMsRegex);
  if (colonMsMatch) {
    const matchIndex = colonMsMatch.index ?? -1;
    const preceding = matchIndex > 0 ? text.substring(Math.max(0, matchIndex - 6), matchIndex) : "";
    if (!preceding.match(/202\d[-_/]/) && !preceding.match(/201\d[-_/]/)) {
      const mins = parseInt(colonMsMatch[1], 10);
      const secs = parseInt(colonMsMatch[2], 10);
      if (secs < 60 && mins < 300) {
        const total = mins * 60 + secs;
        return {
          seconds: total,
          rawText: colonMsMatch[0].trim(),
          formatted: `${mins}:${secs.toString().padStart(2, "0")}`,
        };
      }
    }
  }

  // 4. Seconds only (e.g. "at 45s", "45sec", "45s_H265.mp4", "74s")
  const secRegex =
    /(?:(?:at|@|time|around|ts|incident)\s*[:=_ -]?\s*)?(\d{1,4})\s*(?:s|sec|secs|seconds)(?![a-zA-Z0-9])/i;
  const secMatch = text.match(secRegex);
  if (secMatch) {
    const secs = parseInt(secMatch[1], 10);
    if (secs > 0 && secs < 14400) {
      const m = Math.floor(secs / 60);
      const s = secs % 60;
      return {
        seconds: secs,
        rawText: secMatch[0].trim(),
        formatted: m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${secs}s`,
      };
    }
  }

  return null;
}

/**
 * Checks a video file (and optionally the active search query) for an action timestamp.
 * Automatically computes pre-roll offset (default: 3s).
 */
export function detectVideoActionTime(
  video: VideoFile,
  query?: string,
  preRollSec: number = 3
): DetectedActionTime | null {
  const fileName = video.file?.name || video.name || "";
  const folder = getCleanFolderPath(video);

  // 1. Check filename first
  let match = parseActionTimestamp(fileName);
  let source: "filename" | "folder" | "query" = "filename";

  // 2. Check folder name
  if (!match && folder) {
    match = parseActionTimestamp(folder);
    if (match) source = "folder";
  }

  // 3. Check search query if user typed specific time in search
  if (!match && query && query.trim()) {
    match = parseActionTimestamp(query);
    if (match) source = "query";
  }

  if (!match) return null;

  const actionSeconds = match.seconds;
  const videoDuration = video.duration || 0;

  // FAIL SAFE FOR CUT CLIPS:
  // If the video's actual duration is known and is less than or equal to the parsed incident/action time
  // (e.g. filename has "1m 54s" [114s], but user cut/trimmed the clip to 50.56s), ignore the jump time
  // so the player starts cleanly from 0s instead of jumping to the end of the clip!
  if (videoDuration > 0 && (actionSeconds >= videoDuration || actionSeconds - preRollSec >= videoDuration)) {
    return null;
  }

  // Pre-roll calculation: jump to X seconds before the action point
  const jumpSecRaw = Math.max(0, actionSeconds - preRollSec);
  // Clamp jump within video duration if available
  const jumpSeconds =
    videoDuration > 0
      ? Math.min(jumpSecRaw, Math.max(0, videoDuration - 0.5))
      : jumpSecRaw;

  return {
    actionSeconds,
    jumpSeconds,
    rawText: match.rawText,
    formatted: match.formatted,
    jumpFormatted: formatActionSeconds(jumpSeconds),
    source,
    preRollSec,
  };
}

/**
 * Extracts a clean relative or absolute folder directory from a VideoFile.
 */
export function getCleanFolderPath(video: VideoFile): string {
  if (video.file?.webkitRelativePath) {
    const parts = video.file.webkitRelativePath.replace(/\\/g, "/").split("/");
    if (parts.length > 1) {
      return parts.slice(0, -1).join("/");
    }
  }
  if (video.absolutePath) {
    const norm = video.absolutePath.replace(/\\/g, "/");
    const lastSlash = norm.lastIndexOf("/");
    if (lastSlash > 0) {
      return norm.substring(0, lastSlash);
    }
  }
  return "";
}

// ---------------------------------------------------------------------------
// V6.02j: Advanced Windows Explorer & Boolean Search Engine Parser
// ---------------------------------------------------------------------------

export interface ParsedSearchClause {
  negated: boolean; // NOT or '-'
  raw: string;
  field?: "name" | "folder" | "ext" | "kind" | "size" | "duration" | "date" | "action";
  operator?: "=" | "!=" | ">" | "<" | ">=" | "<=" | "between";
  value: string;
  numValue1?: number;
  numValue2?: number;
  isExactPhrase?: boolean;
  isWildcard?: boolean;
}

export interface ParsedSearchQuery {
  isWildcardAll: boolean; // query is '*' or '*.*'
  conjunction: "AND" | "OR"; // default conjunction between terms
  clauses: ParsedSearchClause[];
  actionTime?: { seconds: number; rawText: string; formatted: string } | null;
}

/**
 * Checks if a string pattern matches with '*' (0+ chars) and '?' (1 char) wildcards.
 */
export function matchWildcardPattern(text: string, pattern: string, caseSensitive: boolean = false): boolean {
  if (!pattern || pattern === "*" || pattern === "*.*" || pattern === "*.*.*") return true;
  if (!text) return false;

  const targetText = caseSensitive ? text : text.toLowerCase();
  const targetPattern = caseSensitive ? pattern : pattern.toLowerCase();

  // If no wildcards, do standard substring inclusion
  if (!targetPattern.includes("*") && !targetPattern.includes("?")) {
    return targetText.includes(targetPattern);
  }

  // Escape special regex chars except * and ?
  const escaped = targetPattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const regexStr = "^" + escaped.replace(/\*/g, ".*").replace(/\?/g, ".") + "$";
  try {
    const rx = new RegExp(regexStr, caseSensitive ? "" : "i");
    return rx.test(targetText);
  } catch {
    return targetText.includes(targetPattern.replace(/[*?]/g, ""));
  }
}

/**
 * Parses size specifier (e.g. ">100MB", "<1GB", "large", "50MB..200MB")
 */
function parseSizeExpression(expr: string): { op: "=" | "!=" | ">" | "<" | ">=" | "<=" | "between"; min: number; max: number } {
  const clean = expr.trim().toLowerCase();
  
  // Windows Explorer named size presets
  if (clean === "empty") return { op: "between", min: 0, max: 0 };
  if (clean === "tiny") return { op: "between", min: 0, max: 10 * 1024 }; // 0 - 10 KB
  if (clean === "small") return { op: "between", min: 10 * 1024, max: 1024 * 1024 }; // 10 KB - 1 MB
  if (clean === "medium") return { op: "between", min: 1024 * 1024, max: 128 * 1024 * 1024 }; // 1 MB - 128 MB
  if (clean === "large") return { op: "between", min: 128 * 1024 * 1024, max: 1024 * 1024 * 1024 }; // 128 MB - 1 GB
  if (clean === "huge") return { op: "between", min: 1024 * 1024 * 1024, max: 4 * 1024 * 1024 * 1024 }; // 1 GB - 4 GB
  if (clean === "gigantic") return { op: ">", min: 4 * 1024 * 1024 * 1024, max: Infinity }; // > 4 GB

  const parseBytes = (str: string): number => {
    const m = str.match(/^([\d.]+)\s*(gb|mb|kb|b|g|m|k)?$/i);
    if (!m) return 0;
    const num = parseFloat(m[1]);
    const unit = (m[2] || "mb").toUpperCase();
    if (unit.startsWith("G")) return num * 1024 * 1024 * 1024;
    if (unit.startsWith("M")) return num * 1024 * 1024;
    if (unit.startsWith("K")) return num * 1024;
    return num;
  };

  if (clean.includes("..")) {
    const [p1, p2] = clean.split("..");
    return { op: "between", min: parseBytes(p1), max: parseBytes(p2) };
  }
  if (clean.startsWith(">=")) return { op: ">=", min: parseBytes(clean.substring(2)), max: Infinity };
  if (clean.startsWith(">")) return { op: ">", min: parseBytes(clean.substring(1)), max: Infinity };
  if (clean.startsWith("<=")) return { op: "<=", min: 0, max: parseBytes(clean.substring(2)) };
  if (clean.startsWith("<")) return { op: "<", min: 0, max: parseBytes(clean.substring(1)) };

  // Default to greater than or equal if just a number, or approximate
  return { op: ">=", min: parseBytes(clean), max: Infinity };
}

/**
 * Parses duration specifier (e.g. ">1m", "<30s", "short", "1m..5m")
 */
function parseDurationExpression(expr: string): { op: "=" | "!=" | ">" | "<" | ">=" | "<=" | "between"; min: number; max: number } {
  const clean = expr.trim().toLowerCase();

  // Windows Explorer named duration presets
  if (clean === "veryshort") return { op: "between", min: 0, max: 60 }; // < 1 min
  if (clean === "short") return { op: "between", min: 60, max: 300 }; // 1 - 5 mins
  if (clean === "medium") return { op: "between", min: 300, max: 1800 }; // 5 - 30 mins
  if (clean === "long") return { op: ">", min: 1800, max: Infinity }; // > 30 mins

  const parseSec = (str: string): number => {
    const tsMatch = parseActionTimestamp(str);
    if (tsMatch) return tsMatch.seconds;
    const m = str.match(/^([\d.]+)\s*(h|hr|m|min|s|sec)?$/i);
    if (!m) return 0;
    const num = parseFloat(m[1]);
    const unit = (m[2] || "s").toLowerCase();
    if (unit.startsWith("h")) return num * 3600;
    if (unit.startsWith("m")) return num * 60;
    return num;
  };

  if (clean.includes("..")) {
    const [p1, p2] = clean.split("..");
    return { op: "between", min: parseSec(p1), max: parseSec(p2) };
  }
  if (clean.startsWith(">=")) return { op: ">=", min: parseSec(clean.substring(2)), max: Infinity };
  if (clean.startsWith(">")) return { op: ">", min: parseSec(clean.substring(1)), max: Infinity };
  if (clean.startsWith("<=")) return { op: "<=", min: 0, max: parseSec(clean.substring(2)) };
  if (clean.startsWith("<")) return { op: "<", min: 0, max: parseSec(clean.substring(1)) };

  return { op: ">=", min: parseSec(clean), max: Infinity };
}

/**
 * Parses full search query with quotes, Windows Explorer property filters, wildcards, and booleans.
 */
export function parseAdvancedQuery(
  rawQuery: string,
  options?: { caseSensitive?: boolean; defaultConjunction?: "AND" | "OR" }
): ParsedSearchQuery {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { isWildcardAll: true, conjunction: "AND", clauses: [] };
  }

  // Check if wildcard all: '*', '*.*', '*.*.*'
  if (/^(\*|\*\.\*|\*\.\*\.\*)$/.test(trimmed)) {
    return { isWildcardAll: true, conjunction: "AND", clauses: [] };
  }

  // Extract action timestamp if present in query
  const actionTime = parseActionTimestamp(trimmed);

  // Detect explicit OR vs AND in query
  const hasExplicitOr = /\bOR\b|\|/.test(trimmed);
  const defaultConj = hasExplicitOr ? "OR" : (options?.defaultConjunction || "AND");

  // Tokenize preserving quotes and operators
  const tokens: string[] = [];
  const regex = /"([^"]+)"|(\S+)/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(trimmed)) !== null) {
    if (match[1] !== undefined) {
      tokens.push(`"${match[1]}"`);
    } else if (match[2] !== undefined) {
      tokens.push(match[2]);
    }
  }

  const clauses: ParsedSearchClause[] = [];
  let nextNegated = false;

  for (let i = 0; i < tokens.length; i++) {
    let tok = tokens[i].trim();
    if (!tok) continue;

    // Handle boolean keywords
    const upperTok = tok.toUpperCase();
    if (upperTok === "AND" || tok === "&" || tok === "+") {
      continue;
    }
    if (upperTok === "OR" || tok === "|") {
      continue;
    }
    if (upperTok === "NOT" || tok === "!") {
      nextNegated = true;
      continue;
    }

    let isNegated = nextNegated;
    nextNegated = false;

    if (tok.startsWith("-") && tok.length > 1) {
      isNegated = true;
      tok = tok.substring(1);
    }

    // Check if exact phrase quoted
    let isExactPhrase = false;
    if (tok.startsWith('"') && tok.endsWith('"') && tok.length >= 2) {
      isExactPhrase = true;
      tok = tok.substring(1, tok.length - 1);
    }

    // Check for Windows Explorer property filter prefixes:
    // name:, filename:, file:, folder:, path:, dir:, ext:, type:, kind:, is:, size:, duration:, date:, year:, month:
    const colonIdx = tok.indexOf(":");
    if (colonIdx > 0 && !isExactPhrase) {
      const prefix = tok.substring(0, colonIdx).toLowerCase();
      const val = tok.substring(colonIdx + 1).replace(/^"|"$/g, "");

      if (prefix === "name" || prefix === "filename" || prefix === "file") {
        clauses.push({
          negated: isNegated,
          raw: tok,
          field: "name",
          value: val,
          isWildcard: val.includes("*") || val.includes("?"),
        });
        continue;
      }
      if (prefix === "folder" || prefix === "path" || prefix === "dir" || prefix === "directory") {
        clauses.push({
          negated: isNegated,
          raw: tok,
          field: "folder",
          value: val,
          isWildcard: val.includes("*") || val.includes("?"),
        });
        continue;
      }
      if (prefix === "ext" || prefix === "extension") {
        const cleanExt = val.startsWith(".") ? val.substring(1) : val;
        clauses.push({
          negated: isNegated,
          raw: tok,
          field: "ext",
          value: cleanExt,
        });
        continue;
      }
      if (prefix === "kind" || prefix === "type" || prefix === "is") {
        clauses.push({
          negated: isNegated,
          raw: tok,
          field: "kind",
          value: val.toLowerCase(),
        });
        continue;
      }
      if (prefix === "size" || prefix === "filesize") {
        const parsedSize = parseSizeExpression(val);
        clauses.push({
          negated: isNegated,
          raw: tok,
          field: "size",
          operator: parsedSize.op,
          value: val,
          numValue1: parsedSize.min,
          numValue2: parsedSize.max,
        });
        continue;
      }
      if (prefix === "duration" || prefix === "length" || prefix === "len") {
        const parsedDur = parseDurationExpression(val);
        clauses.push({
          negated: isNegated,
          raw: tok,
          field: "duration",
          operator: parsedDur.op,
          value: val,
          numValue1: parsedDur.min,
          numValue2: parsedDur.max,
        });
        continue;
      }
      if (prefix === "date" || prefix === "datemodified" || prefix === "year" || prefix === "month") {
        clauses.push({
          negated: isNegated,
          raw: tok,
          field: "date",
          value: prefix === "year" ? `year:${val}` : prefix === "month" ? `month:${val}` : val,
        });
        continue;
      }
      if (prefix === "at" || prefix === "ts" || prefix === "incident") {
        clauses.push({
          negated: isNegated,
          raw: tok,
          field: "action",
          value: val,
        });
        continue;
      }
    }

    // Standard keyword or phrase clause
    clauses.push({
      negated: isNegated,
      raw: tok,
      value: tok,
      isExactPhrase,
      isWildcard: tok.includes("*") || tok.includes("?"),
    });
  }

  return {
    isWildcardAll: false,
    conjunction: defaultConj,
    clauses,
    actionTime,
  };
}

/**
 * Extracts individual clean word tokens for highlighting in UI.
 * Strips out boolean keywords and field syntax prefixes like "name:", "ext:", etc.
 */
export function getHighlightTokens(query: string, caseSensitive: boolean = false): string[] {
  if (!query || !query.trim()) return [];
  const parsed = parseAdvancedQuery(query, { caseSensitive });
  if (parsed.isWildcardAll) return [];

  const tokens: string[] = [];
  for (const clause of parsed.clauses) {
    if (clause.negated) continue; // Don't highlight excluded words!
    if (clause.field === "size" || clause.field === "duration" || clause.field === "kind") continue;

    let v = clause.value.trim();
    if (!v || v === "*" || v === "*.*") continue;
    // Strip wildcards for highlighting
    v = v.replace(/[*?]/g, "").trim();
    if (v.length > 0) {
      tokens.push(caseSensitive ? v : v.toLowerCase());
    }
  }

  return Array.from(new Set(tokens)).sort((a, b) => b.length - a.length);
}

export interface MatchResult {
  matches: boolean;
  matchType?: "file" | "folder" | "both";
  matchedFolder?: string;
  tokens: string[];
  actionTime?: DetectedActionTime | null;
}

/**
 * Evaluates whether a video file matches a search query using full Windows Explorer operators.
 */
export function isVideoMatchingSearch(
  video: VideoFile,
  query: string,
  scope: SearchScope = { includeFolders: true, includeFiles: true },
  config?: SearchEngineConfig
): MatchResult {
  const activeConfig = config || getSearchEngineConfig();

  // 1. Configured GUI File Size Filter
  if (activeConfig.sizeFilterEnabled) {
    const minBytes =
      activeConfig.minSizeBytes !== null && !isNaN(activeConfig.minSizeBytes)
        ? activeConfig.minSizeBytes
        : 0;
    const maxBytes =
      activeConfig.maxSizeBytes !== null && !isNaN(activeConfig.maxSizeBytes)
        ? activeConfig.maxSizeBytes
        : Infinity;
    const size = video.size || video.file?.size || 0;
    if (size < minBytes || size > maxBytes) {
      return { matches: false, tokens: [] };
    }
  }

  // 2. Configured GUI Duration Filter
  if (activeConfig.durationFilterEnabled) {
    const minDur =
      activeConfig.minDurationSec !== null && !isNaN(activeConfig.minDurationSec)
        ? activeConfig.minDurationSec
        : 0;
    const maxDur =
      activeConfig.maxDurationSec !== null && !isNaN(activeConfig.maxDurationSec)
        ? activeConfig.maxDurationSec
        : Infinity;
    const dur = video.duration || 0;
    if (dur < minDur || dur > maxDur) {
      return { matches: false, tokens: [] };
    }
  }

  // 3. Action Time Detection
  let actionTime: DetectedActionTime | null = null;
  if (activeConfig.actionDetectionEnabled) {
    actionTime = detectVideoActionTime(video, query, activeConfig.actionPreRollSec);
  }

  // If no query string, it matches (passed size/duration filters)
  if (!query || !query.trim()) {
    return { matches: true, tokens: [], actionTime };
  }

  const parsed = parseAdvancedQuery(query, {
    caseSensitive: activeConfig.caseSensitive,
    defaultConjunction: activeConfig.matchMode === "or" ? "OR" : "AND",
  });

  // Check if wildcard all: '*' or '*.*'
  if (parsed.isWildcardAll) {
    return { matches: true, tokens: ["*"], actionTime };
  }

  if (parsed.clauses.length === 0) {
    return { matches: true, tokens: [], actionTime };
  }

  const caseSensitive = activeConfig.caseSensitive;
  const fileName = caseSensitive
    ? video.file?.name || video.name || ""
    : (video.file?.name || video.name || "").toLowerCase();
  const baseName = caseSensitive ? video.name || "" : (video.name || "").toLowerCase();
  const folder = caseSensitive
    ? getCleanFolderPath(video)
    : getCleanFolderPath(video).toLowerCase();

  const fileExt = (video.file?.name || video.name || "").split(".").pop()?.toLowerCase() || "";
  const isVideoItem = !isPhoto(video.file as any);
  const isPhotoItem = isPhoto(video.file as any);
  const fileSize = video.size || video.file?.size || 0;
  const fileDuration = video.duration || 0;

  const incFiles = scope.includeFiles || (!scope.includeFolders && !scope.includeFiles);
  const incFolders = scope.includeFolders;

  let anyInFile = false;
  let anyInFolder = false;

  // Helper to evaluate a single clause against this video
  const evaluateClause = (clause: ParsedSearchClause): boolean => {
    let result = false;

    // Field-specific filter: name
    if (clause.field === "name") {
      const match = matchWildcardPattern(fileName, clause.value, caseSensitive) ||
                    matchWildcardPattern(baseName, clause.value, caseSensitive);
      if (match) {
        anyInFile = true;
        result = true;
      }
    }
    // Field-specific filter: folder / path
    else if (clause.field === "folder") {
      const match = matchWildcardPattern(folder, clause.value, caseSensitive);
      if (match) {
        anyInFolder = true;
        result = true;
      }
    }
    // Field-specific filter: ext / extension
    else if (clause.field === "ext") {
      const cleanExt = clause.value.toLowerCase().replace(/^\./, "");
      if (fileExt === cleanExt || matchWildcardPattern(fileExt, cleanExt)) {
        anyInFile = true;
        result = true;
      }
    }
    // Field-specific filter: kind / type / is
    else if (clause.field === "kind") {
      const v = clause.value.toLowerCase();
      if (v === "video" || v === "movie" || v === "clip") {
        result = isVideoItem;
      } else if (v === "photo" || v === "image" || v === "picture" || v === "pic") {
        result = isPhotoItem;
      }
    }
    // Field-specific filter: size
    else if (clause.field === "size") {
      const min = clause.numValue1 ?? 0;
      const max = clause.numValue2 ?? Infinity;
      result = fileSize >= min && fileSize <= max;
    }
    // Field-specific filter: duration
    else if (clause.field === "duration") {
      const min = clause.numValue1 ?? 0;
      const max = clause.numValue2 ?? Infinity;
      result = fileDuration >= min && fileDuration <= max;
    }
    // Field-specific filter: date
    else if (clause.field === "date") {
      const v = clause.value.toLowerCase();
      const videoDate = new Date(video.startTime);
      const now = new Date();

      if (v.startsWith("year:")) {
        const yr = parseInt(v.replace("year:", ""), 10);
        result = videoDate.getFullYear() === yr;
      } else if (v.startsWith("month:")) {
        const mStr = v.replace("month:", "").toLowerCase();
        const mNum = parseInt(mStr, 10);
        if (!isNaN(mNum)) {
          result = videoDate.getMonth() + 1 === mNum;
        } else {
          const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
          const idx = months.findIndex((m) => mStr.startsWith(m));
          result = idx >= 0 && videoDate.getMonth() === idx;
        }
      } else if (v === "today") {
        result = videoDate.toDateString() === now.toDateString();
      } else if (v === "yesterday") {
        const yest = new Date(now);
        yest.setDate(yest.getDate() - 1);
        result = videoDate.toDateString() === yest.toDateString();
      } else if (v === "thisweek") {
        const weekAgo = new Date(now.getTime() - 7 * 86400000);
        result = videoDate >= weekAgo && videoDate <= now;
      } else if (v === "thismonth") {
        result = videoDate.getFullYear() === now.getFullYear() && videoDate.getMonth() === now.getMonth();
      } else if (v === "thisyear") {
        result = videoDate.getFullYear() === now.getFullYear();
      } else {
        // Date substring or ISO match like "2024-05-12"
        const dateStr = videoDate.toISOString().substring(0, 10);
        result = dateStr.includes(v) || matchWildcardPattern(dateStr, v);
      }
    }
    // Action timestamp filter
    else if (clause.field === "action") {
      result = !!actionTime;
    }
    // Generic keyword or phrase search across files & folders
    else {
      let matchedInFile = false;
      let matchedInFolder = false;

      if (incFiles) {
        if (clause.isExactPhrase) {
          const phrase = caseSensitive ? clause.value : clause.value.toLowerCase();
          matchedInFile = fileName.includes(phrase) || baseName.includes(phrase);
        } else {
          matchedInFile = matchWildcardPattern(fileName, clause.value, caseSensitive) ||
                          matchWildcardPattern(baseName, clause.value, caseSensitive);
        }
      }

      if (incFolders) {
        if (clause.isExactPhrase) {
          const phrase = caseSensitive ? clause.value : clause.value.toLowerCase();
          matchedInFolder = folder.includes(phrase);
        } else {
          matchedInFolder = matchWildcardPattern(folder, clause.value, caseSensitive);
        }
      }

      if (matchedInFile) anyInFile = true;
      if (matchedInFolder) anyInFolder = true;
      result = matchedInFile || matchedInFolder;
    }

    return clause.negated ? !result : result;
  };

  // Evaluate clauses with AND / OR conjunction
  let matches = false;

  if (parsed.conjunction === "OR") {
    // In OR mode: at least one positive clause must match
    // Any negated clauses must also not be violated
    const positiveClauses = parsed.clauses.filter((c) => !c.negated);
    const negativeClauses = parsed.clauses.filter((c) => c.negated);

    const negOk = negativeClauses.every((c) => evaluateClause(c));
    if (!negOk) {
      return { matches: false, tokens: getHighlightTokens(query, caseSensitive), actionTime };
    }

    if (positiveClauses.length === 0) {
      matches = true;
    } else {
      matches = positiveClauses.some((c) => evaluateClause(c));
    }
  } else {
    // In AND mode: EVERY clause must match
    matches = parsed.clauses.every((c) => evaluateClause(c));
  }

  if (!matches) {
    return { matches: false, tokens: getHighlightTokens(query, caseSensitive), actionTime };
  }

  let matchType: "file" | "folder" | "both" = "file";
  if (anyInFile && anyInFolder) {
    matchType = "both";
  } else if (anyInFolder) {
    matchType = "folder";
  } else {
    matchType = "file";
  }

  return {
    matches: true,
    matchType,
    matchedFolder: anyInFolder ? folder : undefined,
    tokens: getHighlightTokens(query, caseSensitive),
    actionTime,
  };
}

// ---------------------------------------------------------------------------
// Search History Storage & Dispatch
// ---------------------------------------------------------------------------

const SEARCH_HISTORY_KEY = "stitch_dvr_search_history";
const MAX_SEARCH_HISTORY = 30;

export function getSearchHistory(): SearchHistoryItem[] {
  try {
    const raw = safeLocalStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addSearchHistoryItem(
  query: string,
  matchCount: number,
  scope: SearchScope
): SearchHistoryItem[] {
  const trimmed = query.trim();
  if (!trimmed) return getSearchHistory();

  try {
    const list = getSearchHistory();
    // Filter out existing exact query to bump it to the front
    const filtered = list.filter(
      (item) =>
        item.query.toLowerCase() !== trimmed.toLowerCase() ||
        item.scope.includeFiles !== scope.includeFiles ||
        item.scope.includeFolders !== scope.includeFolders
    );

    const newItem: SearchHistoryItem = {
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      query: trimmed,
      matchCount,
      scope: { ...scope },
      timestamp: Date.now(),
    };

    const updated = [newItem, ...filtered].slice(0, MAX_SEARCH_HISTORY);
    safeLocalStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(updated));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("stitch-search-history-updated"));
    }
    return updated;
  } catch {
    return getSearchHistory();
  }
}

export function removeSearchHistoryItem(id: string): SearchHistoryItem[] {
  try {
    const list = getSearchHistory().filter((item) => item.id !== id);
    safeLocalStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("stitch-search-history-updated"));
    }
    return list;
  } catch {
    return getSearchHistory();
  }
}

export function clearSearchHistory(): void {
  safeLocalStorage.removeItem(SEARCH_HISTORY_KEY);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-search-history-updated"));
  }
}

// ---------------------------------------------------------------------------
// Watch / Navigation History Storage & Dispatch (up to 50 points)
// ---------------------------------------------------------------------------

const WATCH_HISTORY_KEY = "stitch_dvr_watch_history";
export const MAX_WATCH_HISTORY = 50;

export function getWatchHistory(): WatchHistoryItem[] {
  try {
    const raw = safeLocalStorage.getItem(WATCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addWatchHistoryPoint(
  item: Omit<WatchHistoryItem, "id" | "visitedAt">
): WatchHistoryItem[] {
  try {
    const list = getWatchHistory();
    // If top item is the same video and within 10 seconds of timestamp, update it rather than duplicating
    if (list.length > 0) {
      const top = list[0];
      if (
        top.videoId === item.videoId &&
        Math.abs(top.timestamp - item.timestamp) < 10000 &&
        (!item.albumId || !top.albumId || top.albumId === item.albumId)
      ) {
        top.timestamp = item.timestamp;
        top.dateFormatted = item.dateFormatted;
        top.visitedAt = Date.now();
        if (item.thumbnailUrl && !top.thumbnailUrl) {
          top.thumbnailUrl = item.thumbnailUrl;
        }
        if (item.actionDetected && !top.actionDetected) {
          top.actionDetected = item.actionDetected;
        }
        if (item.albumId) top.albumId = item.albumId;
        if (item.albumName) top.albumName = item.albumName;
        if (item.absolutePath) top.absolutePath = item.absolutePath;
        if (item.relativePath) top.relativePath = item.relativePath;
        if (item.directoryPath) top.directoryPath = item.directoryPath;
        if (item.fileSize !== undefined) top.fileSize = item.fileSize;
        if (item.lastModified !== undefined) top.lastModified = item.lastModified;
        if (item.videoStartTimeMs !== undefined) top.videoStartTimeMs = item.videoStartTimeMs;
        if (item.isPhoto !== undefined) top.isPhoto = item.isPhoto;
        if (item.rotation !== undefined) top.rotation = item.rotation;
        safeLocalStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(list));
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("stitch-watch-history-updated"));
        }
        return list;
      }
    }

    const newItem: WatchHistoryItem = {
      ...item,
      id: `wh_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      visitedAt: Date.now(),
    };

    const updated = [newItem, ...list].slice(0, MAX_WATCH_HISTORY);
    safeLocalStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(updated));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("stitch-watch-history-updated"));
    }
    return updated;
  } catch {
    return getWatchHistory();
  }
}

export function removeWatchHistoryPoint(id: string): WatchHistoryItem[] {
  try {
    const list = getWatchHistory().filter((item) => item.id !== id);
    safeLocalStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(list));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("stitch-watch-history-updated"));
    }
    return list;
  } catch {
    return getWatchHistory();
  }
}

export function clearWatchHistory(): void {
  safeLocalStorage.removeItem(WATCH_HISTORY_KEY);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-watch-history-updated"));
  }
}

const normPathSegs = (raw?: string): string =>
  (raw || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase().trim();

export function resolveHistoryItemAlbum(
  item: WatchHistoryItem,
  albums: Album[]
): Album | null {
  if (!albums || albums.length === 0) return null;

  // 1. Exact album ID match (most reliable, mirrors resolveFlagParentAlbum)
  if (item.albumId) {
    const byId = albums.find((a) => a.id === item.albumId);
    if (byId) return byId;
  }

  // 2. Exact album name match (case-insensitive, trimmed)
  if (item.albumName) {
    const targetName = item.albumName.trim().toLowerCase();
    const byName = albums.find((a) => a.name.trim().toLowerCase() === targetName);
    if (byName) return byName;
  }

  const absDir = item.absolutePath
    ? normPathSegs(item.absolutePath.replace(/[\\/][^\\/]+$/, ""))
    : "";
  const candidates = [
    normPathSegs(item.absolutePath),
    absDir,
    normPathSegs(item.directoryPath),
    normPathSegs(item.relativePath),
    normPathSegs(item.folderPath),
  ].filter(Boolean);

  if (candidates.length === 0) return null;

  // 3. Score every (album, dir) pair so the most specific / longest path match wins
  // instead of falsely returning the first album with a shorter parent or generic basename.
  let bestAlbum: Album | null = null;
  let bestScore = 0;
  let bestLen = 0;

  for (const album of albums) {
    for (const dir of album.directories || []) {
      const normDir = normPathSegs(dir);
      if (!normDir) continue;
      const dirBase = normDir.split("/").pop() || normDir;

      for (const cand of candidates) {
        let score = 0;
        if (cand === normDir) {
          score = 4;
        } else if (cand.startsWith(`${normDir}/`)) {
          score = 3;
        } else if (cand.includes(`/${normDir}/`) || cand.endsWith(`/${normDir}`)) {
          score = 2;
        } else if (
          dirBase &&
          dirBase.length >= 3 &&
          (cand === dirBase ||
            cand.startsWith(`${dirBase}/`) ||
            cand.includes(`/${dirBase}/`) ||
            cand.endsWith(`/${dirBase}`))
        ) {
          score = 1;
        }

        if (score > bestScore || (score === bestScore && score > 0 && normDir.length > bestLen)) {
          bestScore = score;
          bestLen = normDir.length;
          bestAlbum = album;
        }
      }
    }
  }

  return bestAlbum;
}

// ---------------------------------------------------------------------------
// Zero-Crash Single-Concurrency Thumbnail Queue for Search
// ---------------------------------------------------------------------------

type QueueTask = {
  video: VideoFile;
  resolve: (url: string) => void;
};

class SafeSearchThumbnailQueue {
  private queue: QueueTask[] = [];
  private isProcessing = false;
  private maxQueueSize = 100;

  public requestThumbnail(video: VideoFile): Promise<string> {
    return new Promise((resolve) => {
      // Prevent unbounded memory growth if user scrolls very fast
      if (this.queue.length >= this.maxQueueSize) {
        const discarded = this.queue.shift();
        if (discarded) discarded.resolve("");
      }

      this.queue.push({ video, resolve });
      this.processNext();
    });
  }

  private async processNext() {
    if (this.isProcessing || this.queue.length === 0) return;
    this.isProcessing = true;

    const task = this.queue.shift();
    if (!task) {
      this.isProcessing = false;
      return;
    }

    try {
      const { video } = task;
      if (!video.file) {
        task.resolve("");
        this.isProcessing = false;
        this.processNext();
        return;
      }

      if (isPhoto(video.file as any)) {
        const url = createPlayableMediaUrl(video.file) || "";
        if (!url) {
          task.resolve("");
          this.isProcessing = false;
          this.processNext();
          return;
        }
        const img = new Image();
        applyMediaCorsForUrl(img, url);
        img.onload = () => {
          try {
            const canvas = document.createElement("canvas");
            canvas.width = 240;
            canvas.height = (img.height / (img.width || 1)) * 240 || 135;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
              task.resolve(dataUrl);
            } else {
              task.resolve("");
            }
          } catch {
            task.resolve("");
          }
          revokePlayableMediaUrl(url);
          this.isProcessing = false;
          this.processNext();
        };
        img.onerror = () => {
          revokePlayableMediaUrl(url);
          task.resolve("");
          this.isProcessing = false;
          this.processNext();
        };
        img.src = url;
        return;
      }

      // Strictly single-worker HTML5 video decoder
      const url = createPlayableMediaUrl(video.file) || "";
      if (!url) {
        task.resolve("");
        this.isProcessing = false;
        this.processNext();
        return;
      }
      const vEl = document.createElement("video");
      vEl.muted = true;
      vEl.playsInline = true;
      vEl.preload = "metadata";

      let completed = false;
      const cleanup = () => {
        if (completed) return;
        completed = true;
        clearTimeout(timer);
        vEl.onloadeddata = null;
        vEl.onerror = null;
        vEl.removeAttribute("src");
        vEl.load();
        revokePlayableMediaUrl(url);
      };

      const timer = setTimeout(() => {
        cleanup();
        task.resolve("");
        this.isProcessing = false;
        this.processNext();
      }, 3500);

      vEl.onloadeddata = () => {
        try {
          const canvas = document.createElement("canvas");
          const vw = vEl.videoWidth || 320;
          const vh = vEl.videoHeight || 180;
          canvas.width = 240;
          canvas.height = Math.max(40, Math.round((vh / vw) * 240));
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(vEl, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
            cleanup();
            task.resolve(dataUrl);
          } else {
            cleanup();
            task.resolve("");
          }
        } catch {
          cleanup();
          task.resolve("");
        }
        this.isProcessing = false;
        this.processNext();
      };

      vEl.onerror = () => {
        cleanup();
        task.resolve("");
        this.isProcessing = false;
        this.processNext();
      };

      applyMediaCorsForUrl(vEl, url);
      vEl.src = url;
    } catch {
      task.resolve("");
      this.isProcessing = false;
      this.processNext();
    }
  }
}

export const searchThumbnailQueue = new SafeSearchThumbnailQueue();
