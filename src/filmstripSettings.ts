import { useEffect, useState } from "react";
import { safeLocalStorage } from "./utils";

export type FilmstripPriority = "aggressive" | "balanced" | "passive" | "off";
export type FilmstripEngine = "auto" | "cpu" | "gpu";

export interface FilmstripSettings {
  /** Picks the priority from this computer's processor and graphics card. */
  autoTune: boolean;
  /** Used when Auto Tune is off. */
  priority: FilmstripPriority;
  /** Seconds a video plays before its filmstrip starts. */
  startDelaySec: number;
  /** Upcoming filmstrips to keep ready while playing. */
  playbackBuffer: number;
  /** Extra upcoming filmstrips to build while paused. */
  idleBuffer: number;
  engine: FilmstripEngine;
}

export const FILMSTRIP_SETTINGS_EVENT = "stitch-filmstrip-settings-changed";
const STORAGE_KEY = "stitch_dvr_filmstrip_settings";

export const DEFAULT_FILMSTRIP_SETTINGS: FilmstripSettings = {
  autoTune: true,
  priority: "balanced",
  startDelaySec: 3,
  playbackBuffer: 1,
  idleBuffer: 5,
  engine: "auto",
};

const clamp = (raw: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(raw);
  return raw === null || raw === "" || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n));
};

const normalize = (raw: Partial<FilmstripSettings>): FilmstripSettings => {
  const d = DEFAULT_FILMSTRIP_SETTINGS;
  return {
    autoTune: typeof raw.autoTune === "boolean" ? raw.autoTune : d.autoTune,
    priority: ["aggressive", "balanced", "passive", "off"].includes(raw.priority as string)
      ? (raw.priority as FilmstripPriority)
      : d.priority,
    startDelaySec: clamp(raw.startDelaySec, 0, 60, d.startDelaySec),
    playbackBuffer: Math.round(clamp(raw.playbackBuffer, 0, 10, d.playbackBuffer)),
    idleBuffer: Math.round(clamp(raw.idleBuffer, 0, 30, d.idleBuffer)),
    engine: ["auto", "cpu", "gpu"].includes(raw.engine as string) ? (raw.engine as FilmstripEngine) : d.engine,
  };
};

let cached: FilmstripSettings | null = null;

export const getFilmstripSettings = (): FilmstripSettings => {
  if (!cached) {
    try {
      cached = normalize(JSON.parse(safeLocalStorage.getItem(STORAGE_KEY) || "{}") || {});
    } catch {
      cached = { ...DEFAULT_FILMSTRIP_SETTINGS };
    }
  }
  return cached;
};

export const saveFilmstripSettings = (partial: Partial<FilmstripSettings>): FilmstripSettings => {
  cached = normalize({ ...getFilmstripSettings(), ...partial });
  safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(cached));
  window.dispatchEvent(new CustomEvent(FILMSTRIP_SETTINGS_EVENT));
  return cached;
};

export interface FilmstripAutoTune {
  priority: FilmstripPriority;
  cores: number;
  gpuName: string;
}

let autoTuneResult: FilmstripAutoTune | null = null;

export const getFilmstripAutoTune = (): FilmstripAutoTune => {
  if (!autoTuneResult) {
    const cores = navigator.hardwareConcurrency || 4;
    const byCores: FilmstripPriority = cores >= 6 ? "balanced" : "passive";
    autoTuneResult = { cores, gpuName: "checking graphics card", priority: byCores };
    // Loaded here because performanceSettings needs utils, and utils needs this file
    void import("./performanceSettings").then(({ probeWebGLCapabilities }) => {
      const gpu = probeWebGLCapabilities();
      autoTuneResult = {
        cores,
        gpuName: gpu.gpuCleanName || gpu.gpuRenderer,
        priority: cores >= 12 && gpu.isCapableDiscreteGpu ? "aggressive" : byCores,
      };
      window.dispatchEvent(new CustomEvent(FILMSTRIP_SETTINGS_EVENT));
    });
  }
  return autoTuneResult;
};

export const getEffectiveFilmstripPriority = (): FilmstripPriority => {
  const s = getFilmstripSettings();
  return s.autoTune ? getFilmstripAutoTune().priority : s.priority;
};

export const useFilmstripSettings = (): FilmstripSettings => {
  const [settings, setSettings] = useState(getFilmstripSettings);
  useEffect(() => {
    const sync = () => setSettings({ ...getFilmstripSettings() });
    window.addEventListener(FILMSTRIP_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(FILMSTRIP_SETTINGS_EVENT, sync);
  }, []);
  return settings;
};
