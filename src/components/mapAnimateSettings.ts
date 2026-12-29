import { useEffect, useState } from "react";
import { safeLocalStorage } from "../utils";

export type MapAnimateMode = "sequential" | "random" | "all";

export interface MapAnimateSettings {
  enabled: boolean;
  mode: MapAnimateMode;
  sequentialIntervalSec: number;
  randomIntervalSec: number;
  randomReplaceCount: number;
  allIntervalSec: number;
  groupAdvanceHoldSec: number;
}

export const MAP_ANIMATE_SETTINGS_STORAGE_KEY = "stitch_dvr_map_animate_settings_v1";
export const MAP_ANIMATE_SETTINGS_EVENT = "stitch-map-animate-settings-changed";

export const DEFAULT_MAP_ANIMATE_SETTINGS: MapAnimateSettings = {
  enabled: false,
  mode: "sequential",
  sequentialIntervalSec: 0.1,
  randomIntervalSec: 0.5,
  randomReplaceCount: 1,
  allIntervalSec: 5,
  groupAdvanceHoldSec: 2.5,
};

function clampSec(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Parses human-friendly duration strings OR raw decimal numbers into seconds.
 * Supports: "0.001", "0.1", "1.5", "5s", "50ms", "5m30s", "10m", "60m", "1h30m", "5:30".
 * Returns null if the input cannot be parsed as a valid positive duration.
 */
export function parseDurationToSec(
  rawInput: string,
  minSec = 0.001,
  maxSec = 86400,
): number | null {
  const trimmed = rawInput.trim().toLowerCase().replace(/,/g, "");
  if (!trimmed) return null;

  // Plain number (e.g. "0.001", "0.1", "1.5", "9999") -> seconds
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.max(minSec, Math.min(maxSec, n));
  }

  // Single millisecond value (e.g. "250ms")
  const msMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*ms$/);
  if (msMatch) {
    const n = Number(msMatch[1]) / 1000;
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.max(minSec, Math.min(maxSec, n));
  }

  // Clock notation mm:ss or hh:mm:ss (e.g. "5:30", "1:05:30")
  if (/^\d+(:\d{1,2}(\.\d+)?){1,2}$/.test(trimmed)) {
    const parts = trimmed.split(":").map(Number);
    if (parts.some((p) => !Number.isFinite(p))) return null;
    let total = 0;
    if (parts.length === 2) {
      total = parts[0] * 60 + parts[1];
    } else if (parts.length === 3) {
      total = parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    if (total <= 0) return null;
    return Math.max(minSec, Math.min(maxSec, total));
  }

  // Compound h / m / s tokens (e.g. "5m30s", "10m", "60m", "1h 5m 10.5s")
  const compact = trimmed.replace(/\s+/g, "");
  const tokenRegex = /(\d+(?:\.\d+)?)(ms|h|hr|hrs|m|min|mins|s|sec|secs)/g;
  let totalSec = 0;
  let consumed = "";
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(compact)) !== null) {
    const num = Number(m[1]);
    const unit = m[2];
    if (!Number.isFinite(num)) return null;
    consumed += m[0];
    if (unit === "ms") totalSec += num / 1000;
    else if (unit.startsWith("h")) totalSec += num * 3600;
    else if (unit.startsWith("m")) totalSec += num * 60;
    else totalSec += num;
  }

  if (consumed.length === compact.length && totalSec > 0) {
    return Math.max(minSec, Math.min(maxSec, totalSec));
  }

  return null;
}

export function formatDurationInputSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0.1s";
  if (sec < 60) {
    const clean = Number(sec.toFixed(4));
    return `${clean}s`;
  }
  const hrs = Math.floor(sec / 3600);
  const remAfterHrs = sec - hrs * 3600;
  const mins = Math.floor(remAfterHrs / 60);
  const secs = Number((remAfterHrs - mins * 60).toFixed(2));
  const parts: string[] = [];
  if (hrs > 0) parts.push(`${hrs}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (secs > 0) parts.push(`${secs}s`);
  return parts.join("") || `${sec}s`;
}

function normalizeAnimateSettings(
  raw: Partial<MapAnimateSettings> | null | undefined,
): MapAnimateSettings {
  const d = DEFAULT_MAP_ANIMATE_SETTINGS;
  const mode: MapAnimateMode =
    raw?.mode === "random" || raw?.mode === "all" ? raw.mode : "sequential";
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : d.enabled,
    mode,
    sequentialIntervalSec: clampSec(raw?.sequentialIntervalSec, d.sequentialIntervalSec, 0.001, 86400),
    randomIntervalSec: clampSec(raw?.randomIntervalSec, d.randomIntervalSec, 0.001, 86400),
    randomReplaceCount: clampInt(raw?.randomReplaceCount, d.randomReplaceCount, 1, 999),
    allIntervalSec: clampSec(raw?.allIntervalSec, d.allIntervalSec, 0.01, 86400),
    groupAdvanceHoldSec: clampSec(raw?.groupAdvanceHoldSec, d.groupAdvanceHoldSec, 0.05, 86400),
  };
}

export function getMapAnimateSettings(): MapAnimateSettings {
  try {
    const raw = safeLocalStorage.getItem(MAP_ANIMATE_SETTINGS_STORAGE_KEY);
    if (raw) {
      return normalizeAnimateSettings(JSON.parse(raw) as Partial<MapAnimateSettings>);
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_MAP_ANIMATE_SETTINGS };
}

export function saveMapAnimateSettings(
  patch: Partial<MapAnimateSettings>,
): MapAnimateSettings {
  const next = normalizeAnimateSettings({ ...getMapAnimateSettings(), ...patch });
  try {
    safeLocalStorage.setItem(MAP_ANIMATE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MAP_ANIMATE_SETTINGS_EVENT, { detail: next }));
  }
  return next;
}

export function resetMapAnimateSettings(): MapAnimateSettings {
  return saveMapAnimateSettings({ ...DEFAULT_MAP_ANIMATE_SETTINGS });
}

export function useMapAnimateSettings(): MapAnimateSettings {
  const [settings, setSettings] = useState<MapAnimateSettings>(() => getMapAnimateSettings());

  useEffect(() => {
    const sync = (e?: Event) => {
      const custom = e as CustomEvent<MapAnimateSettings> | undefined;
      if (custom?.detail) {
        setSettings(normalizeAnimateSettings(custom.detail));
      } else {
        setSettings(getMapAnimateSettings());
      }
    };
    window.addEventListener(MAP_ANIMATE_SETTINGS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(MAP_ANIMATE_SETTINGS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return settings;
}
