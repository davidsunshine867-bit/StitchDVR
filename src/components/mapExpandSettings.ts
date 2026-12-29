import { useEffect, useState } from "react";
import { safeLocalStorage } from "../utils";

export type MapExpandTriggerMode = "hover" | "click";

export interface MapExpandSettings {
  groupExpandEnabled: boolean;
  preventCoveringMapThumbs: boolean;
  groupExpandMode: MapExpandTriggerMode;
  groupExpandDelayMs: number;
  previewExpandMode: MapExpandTriggerMode;
  previewExpandDelayMs: number;
  previewHideDelayMs: number;
  highResPreview: boolean;
  /** Where a moused-over card plays: the large preview, the main player, the map player. */
  autoPlayPreviewVideos: boolean;
  autoPlayMainPlayer: boolean;
  autoPlayMapPlayer: boolean;
}

export const MAP_EXPAND_SETTINGS_STORAGE_KEY = "stitch_dvr_map_expand_settings_v1";
export const LEGACY_MAP_EXPAND_THUMBS_KEY = "stitch_dvr_map_expand_thumbs_v1";
export const MAP_EXPAND_SETTINGS_EVENT = "stitch-map-expand-settings-changed";

export const DEFAULT_MAP_EXPAND_SETTINGS: MapExpandSettings = {
  groupExpandEnabled: true,
  preventCoveringMapThumbs: true,
  groupExpandMode: "hover",
  groupExpandDelayMs: 750,
  previewExpandMode: "hover",
  previewExpandDelayMs: 500,
  previewHideDelayMs: 75,
  highResPreview: true,
  autoPlayPreviewVideos: true,
  autoPlayMainPlayer: false,
  autoPlayMapPlayer: false,
};

function clampMs(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeSettings(raw: Partial<MapExpandSettings> | null | undefined): MapExpandSettings {
  const d = DEFAULT_MAP_EXPAND_SETTINGS;
  return {
    groupExpandEnabled:
      typeof raw?.groupExpandEnabled === "boolean" ? raw.groupExpandEnabled : d.groupExpandEnabled,
    preventCoveringMapThumbs:
      typeof raw?.preventCoveringMapThumbs === "boolean"
        ? raw.preventCoveringMapThumbs
        : d.preventCoveringMapThumbs,
    groupExpandMode: raw?.groupExpandMode === "click" ? "click" : "hover",
    groupExpandDelayMs: clampMs(raw?.groupExpandDelayMs, d.groupExpandDelayMs, 150, 2500),
    previewExpandMode: raw?.previewExpandMode === "click" ? "click" : "hover",
    previewExpandDelayMs: clampMs(raw?.previewExpandDelayMs, d.previewExpandDelayMs, 100, 2500),
    previewHideDelayMs: clampMs(raw?.previewHideDelayMs, d.previewHideDelayMs, 0, 1500),
    highResPreview:
      typeof raw?.highResPreview === "boolean" ? raw.highResPreview : d.highResPreview,
    autoPlayPreviewVideos:
      typeof raw?.autoPlayPreviewVideos === "boolean"
        ? raw.autoPlayPreviewVideos
        : d.autoPlayPreviewVideos,
    autoPlayMainPlayer: raw?.autoPlayMainPlayer === true,
    autoPlayMapPlayer: raw?.autoPlayMapPlayer === true,
  };
}

export function getMapExpandSettings(): MapExpandSettings {
  try {
    const raw = safeLocalStorage.getItem(MAP_EXPAND_SETTINGS_STORAGE_KEY);
    if (raw) {
      return normalizeSettings(JSON.parse(raw) as Partial<MapExpandSettings>);
    }
    const legacyEnabled = safeLocalStorage.getItem(LEGACY_MAP_EXPAND_THUMBS_KEY);
    if (legacyEnabled !== null) {
      return {
        ...DEFAULT_MAP_EXPAND_SETTINGS,
        groupExpandEnabled: legacyEnabled !== "false",
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_MAP_EXPAND_SETTINGS };
}

export function saveMapExpandSettings(patch: Partial<MapExpandSettings>): MapExpandSettings {
  const next = normalizeSettings({ ...getMapExpandSettings(), ...patch });
  try {
    safeLocalStorage.setItem(MAP_EXPAND_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    safeLocalStorage.setItem(LEGACY_MAP_EXPAND_THUMBS_KEY, String(next.groupExpandEnabled));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MAP_EXPAND_SETTINGS_EVENT, { detail: next }));
  }
  return next;
}

export function resetMapExpandSettings(): MapExpandSettings {
  return saveMapExpandSettings({ ...DEFAULT_MAP_EXPAND_SETTINGS });
}

export function useMapExpandSettings(): MapExpandSettings {
  const [settings, setSettings] = useState<MapExpandSettings>(() => getMapExpandSettings());

  useEffect(() => {
    const sync = (e?: Event) => {
      const custom = e as CustomEvent<MapExpandSettings> | undefined;
      if (custom?.detail) {
        setSettings(normalizeSettings(custom.detail));
      } else {
        setSettings(getMapExpandSettings());
      }
    };
    window.addEventListener(MAP_EXPAND_SETTINGS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(MAP_EXPAND_SETTINGS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return settings;
}
