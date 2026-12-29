import { useEffect, useState } from "react";
import { safeLocalStorage } from "../utils";

export type MapCycleStyle =
  | "spotlight"
  | "pulse_tour"
  | "duo_showcase"
  | "memory_burst"
  | "ambient_ripple";

export type MapCycleOrder =
  | "shuffle"
  | "chronological"
  | "nearest"
  | "videos_first"
  | "photos_first";

export interface MapCycleThumbnailsSettings {
  style: MapCycleStyle;
  order: MapCycleOrder;
  holdSec: number;
  videoSnippetSec: number;
  playVideoSnippets: boolean;
  enlargeScale: number;
  maxCardWidthPx: number;
  duoCount: 2 | 3;
  burstCount: 3 | 4 | 5;
  showCaptions: boolean;
  showConnectorArcs: boolean;
  pauseOnHover: boolean;
  rotateUnderlyingThumbs: boolean;
}

export const MAP_CYCLE_THUMBS_SETTINGS_STORAGE_KEY =
  "stitch_dvr_map_cycle_thumbs_settings_v1";
export const MAP_CYCLE_THUMBS_SETTINGS_EVENT =
  "stitch-map-cycle-thumbs-settings-changed";

export const MAP_CYCLE_STYLE_META: Record<
  MapCycleStyle,
  { label: string; shortLabel: string; description: string; accent: string }
> = {
  spotlight: {
    label: "Spotlight Card",
    shortLabel: "Spotlight",
    description:
      "Gently enlarges one thumbnail right over its map spot with a soft glow, caption, and mini video snippet.",
    accent: "amber",
  },
  pulse_tour: {
    label: "Path Tour",
    shortLabel: "Path Tour",
    description:
      "Hops smoothly across visible memories with curved path arcs and glowing beacon rings linking each stop.",
    accent: "sky",
  },
  duo_showcase: {
    label: "Duo / Trio Showcase",
    shortLabel: "Showcase",
    description:
      "Keeps 2–3 thumbnails gently enlarged around the city or country at once, refreshing one memory at a time.",
    accent: "emerald",
  },
  memory_burst: {
    label: "Memory Burst",
    shortLabel: "Burst",
    description:
      "Pops open a compact strip of 3–5 memories from the active pin or neighborhood with live video snippet playback.",
    accent: "violet",
  },
  ambient_ripple: {
    label: "Ambient Ripple",
    shortLabel: "Ripple",
    description:
      "Calm, low-distraction presentation with soft expanding ripple rings and gentle fading hero moments.",
    accent: "cyan",
  },
};

export const DEFAULT_MAP_CYCLE_THUMBS_SETTINGS: MapCycleThumbnailsSettings = {
  style: "spotlight",
  order: "nearest",
  holdSec: 4.0,
  videoSnippetSec: 4.5,
  playVideoSnippets: true,
  enlargeScale: 1.75,
  maxCardWidthPx: 225,
  duoCount: 3,
  burstCount: 4,
  showCaptions: true,
  showConnectorArcs: true,
  pauseOnHover: true,
  rotateUnderlyingThumbs: true,
};

function clampNum(
  val: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeCycleSettings(
  raw: Partial<MapCycleThumbnailsSettings> | null | undefined,
): MapCycleThumbnailsSettings {
  const d = DEFAULT_MAP_CYCLE_THUMBS_SETTINGS;
  const style: MapCycleStyle =
    raw?.style === "pulse_tour" ||
    raw?.style === "duo_showcase" ||
    raw?.style === "memory_burst" ||
    raw?.style === "ambient_ripple"
      ? raw.style
      : "spotlight";
  const order: MapCycleOrder =
    raw?.order === "shuffle" ||
    raw?.order === "chronological" ||
    raw?.order === "videos_first" ||
    raw?.order === "photos_first"
      ? raw.order
      : "nearest";
  const duoCount: 2 | 3 = raw?.duoCount === 2 ? 2 : 3;
  const burstCount: 3 | 4 | 5 =
    raw?.burstCount === 3 || raw?.burstCount === 5 ? raw.burstCount : 4;

  return {
    style,
    order,
    holdSec: Number(clampNum(raw?.holdSec, d.holdSec, 1.5, 15).toFixed(1)),
    videoSnippetSec: Number(
      clampNum(raw?.videoSnippetSec, d.videoSnippetSec, 2, 12).toFixed(1),
    ),
    playVideoSnippets:
      typeof raw?.playVideoSnippets === "boolean"
        ? raw.playVideoSnippets
        : d.playVideoSnippets,
    enlargeScale: Number(
      clampNum(raw?.enlargeScale, d.enlargeScale, 1.2, 2.6).toFixed(2),
    ),
    maxCardWidthPx: Math.round(
      clampNum(raw?.maxCardWidthPx, d.maxCardWidthPx, 150, 340),
    ),
    duoCount,
    burstCount,
    showCaptions:
      typeof raw?.showCaptions === "boolean" ? raw.showCaptions : d.showCaptions,
    showConnectorArcs:
      typeof raw?.showConnectorArcs === "boolean"
        ? raw.showConnectorArcs
        : d.showConnectorArcs,
    pauseOnHover:
      typeof raw?.pauseOnHover === "boolean" ? raw.pauseOnHover : d.pauseOnHover,
    rotateUnderlyingThumbs:
      typeof raw?.rotateUnderlyingThumbs === "boolean"
        ? raw.rotateUnderlyingThumbs
        : d.rotateUnderlyingThumbs,
  };
}

export function getMapCycleThumbnailsSettings(): MapCycleThumbnailsSettings {
  try {
    const raw = safeLocalStorage.getItem(MAP_CYCLE_THUMBS_SETTINGS_STORAGE_KEY);
    if (raw) {
      return normalizeCycleSettings(
        JSON.parse(raw) as Partial<MapCycleThumbnailsSettings>,
      );
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_MAP_CYCLE_THUMBS_SETTINGS };
}

export function saveMapCycleThumbnailsSettings(
  patch: Partial<MapCycleThumbnailsSettings>,
): MapCycleThumbnailsSettings {
  const next = normalizeCycleSettings({
    ...getMapCycleThumbnailsSettings(),
    ...patch,
  });
  try {
    safeLocalStorage.setItem(
      MAP_CYCLE_THUMBS_SETTINGS_STORAGE_KEY,
      JSON.stringify(next),
    );
  } catch {
    // ignore storage errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(MAP_CYCLE_THUMBS_SETTINGS_EVENT, { detail: next }),
    );
  }
  return next;
}

export function resetMapCycleThumbnailsSettings(): MapCycleThumbnailsSettings {
  return saveMapCycleThumbnailsSettings({ ...DEFAULT_MAP_CYCLE_THUMBS_SETTINGS });
}

export function useMapCycleThumbnailsSettings(): MapCycleThumbnailsSettings {
  const [settings, setSettings] = useState<MapCycleThumbnailsSettings>(() =>
    getMapCycleThumbnailsSettings(),
  );

  useEffect(() => {
    const sync = (e?: Event) => {
      const custom = e as CustomEvent<MapCycleThumbnailsSettings> | undefined;
      if (custom?.detail) {
        setSettings(normalizeCycleSettings(custom.detail));
      } else {
        setSettings(getMapCycleThumbnailsSettings());
      }
    };
    window.addEventListener(MAP_CYCLE_THUMBS_SETTINGS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(MAP_CYCLE_THUMBS_SETTINGS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return settings;
}
