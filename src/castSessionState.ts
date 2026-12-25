export type CastCaptureScope = "desktop" | "window";

export type CastLayoutMode =
  | "single"
  | "split_h"
  | "split_v"
  | "pip"
  | "overlay"
  | "all_span"
  | "custom";

export interface CastLayerConfig {
  id: string;
  source: "monitor" | "window" | "all_span";
  monitorIndex: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  opacity: number;
  fit: "contain" | "cover" | "stretch";
  borderPx: number;
  borderColor: string;
}

export interface CastLayoutConfig {
  layoutMode: CastLayoutMode;
  outputWidth: number;
  outputHeight: number;
  fps: number;
  bitrateKbps: number;
  showCursor: boolean;
  backgroundColor: string;
  layers: CastLayerConfig[];
}

export interface SharedCastDevice {
  id: string;
  name: string;
  protocol: "dlna" | "roku" | "chromecast" | "kodi" | string;
  host: string;
  port: number;
  model: string;
  manufacturer: string;
  controlUrl: string | null;
  renderingControlUrl: string | null;
  note?: string | null;
}

export interface SharedCastSession {
  activeDevice: SharedCastDevice | null;
  mode: "mirror" | "media" | null;
  streamUrl: string | null;
  captureSource: "monitor" | "window" | "desktop";
}

export interface CastStudioPrefs {
  captureScope: CastCaptureScope;
  layoutMode: CastLayoutMode;
  splitRatio: number;
  pipCorner: "br" | "bl" | "tr" | "tl";
  outputPreset: "540p" | "720p" | "1080p";
  fps: number;
  bitrateKbps: number;
  showCursor: boolean;
  backgroundColor: string;
  layers: CastLayerConfig[];
}

export const CAST_SESSION_EVENT = "stitch-cast-session-changed";
const CAST_STUDIO_PREFS_KEY = "stitch_cast_studio_prefs_v1";

const DEFAULT_STUDIO_PREFS: CastStudioPrefs = {
  captureScope: "desktop",
  layoutMode: "single",
  splitRatio: 50,
  pipCorner: "br",
  outputPreset: "720p",
  fps: 30,
  bitrateKbps: 4000,
  showCursor: true,
  backgroundColor: "#09090b",
  layers: [
    {
      id: "layer-1",
      source: "monitor",
      monitorIndex: 0,
      xPct: 0,
      yPct: 0,
      wPct: 100,
      hPct: 100,
      opacity: 1,
      fit: "contain",
      borderPx: 0,
      borderColor: "#3b82f6",
    },
  ],
};

let currentSession: SharedCastSession = {
  activeDevice: null,
  mode: null,
  streamUrl: null,
  captureSource: "desktop",
};

export function getSharedCastSession(): SharedCastSession {
  return currentSession;
}

export function setSharedCastSession(next: Partial<SharedCastSession>): SharedCastSession {
  currentSession = {
    ...currentSession,
    ...next,
  };
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(CAST_SESSION_EVENT, { detail: currentSession }));
    }
  } catch {
    // Ignore event dispatch errors
  }
  return currentSession;
}

export function clearSharedCastSession(): void {
  setSharedCastSession({
    activeDevice: null,
    mode: null,
    streamUrl: null,
  });
}

export function loadCastStudioPrefs(): CastStudioPrefs {
  try {
    if (typeof window === "undefined") return DEFAULT_STUDIO_PREFS;
    const raw = window.localStorage.getItem(CAST_STUDIO_PREFS_KEY);
    if (!raw) return DEFAULT_STUDIO_PREFS;
    const parsed = JSON.parse(raw) as Partial<CastStudioPrefs>;
    return {
      ...DEFAULT_STUDIO_PREFS,
      ...parsed,
      layers:
        Array.isArray(parsed.layers) && parsed.layers.length > 0
          ? parsed.layers.slice(0, 4)
          : DEFAULT_STUDIO_PREFS.layers,
    };
  } catch {
    return DEFAULT_STUDIO_PREFS;
  }
}

export function saveCastStudioPrefs(prefs: CastStudioPrefs): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(CAST_STUDIO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}
