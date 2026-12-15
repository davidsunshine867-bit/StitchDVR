import { safeLocalStorage } from "./utils";
import { isTauriEnvironment } from "./tauriWindowUtils";

export type LiquidFlowTargetMode =
  | "match-monitor"
  | "60"
  | "120"
  | "144"
  | "240"
  | "custom";

export interface LiquidFlowSettings {
  enabled: boolean;
  targetMode: LiquidFlowTargetMode;
  customFps: number;
  gpuIndex: number;
}

export interface LiquidFlowProgressEvent {
  sourcePath?: string;
  stage: string;
  percent: number;
  message?: string;
}

export interface ClearLiquidFlowCacheResult {
  deletedFiles: number;
  freedBytes: number;
  cacheDir?: string;
}

export const LIQUIDFLOW_ENABLED_KEY = "stitchdvr_liquidflow_enabled";
export const LIQUIDFLOW_TARGET_MODE_KEY = "stitchdvr_liquidflow_target_mode";
export const LIQUIDFLOW_CUSTOM_FPS_KEY = "stitchdvr_liquidflow_custom_fps";
export const LIQUIDFLOW_GPU_INDEX_KEY = "stitchdvr_liquidflow_gpu_index";
export const LIQUIDFLOW_ONBOARDED_KEY = "stitchdvr_liquidflow_onboarded";

export const LIQUIDFLOW_SETTINGS_EVENT = "stitch-liquidflow-settings-changed";
export const LIQUIDFLOW_TOAST_EVENT = "stitch-liquidflow-toast";

export const LIQUIDFLOW_MIN_CUSTOM_FPS = 24;
export const LIQUIDFLOW_MAX_CUSTOM_FPS = 240;

const VALID_TARGET_MODES: LiquidFlowTargetMode[] = [
  "match-monitor",
  "60",
  "120",
  "144",
  "240",
  "custom",
];

export function clampLiquidFlowCustomFps(
  value: unknown,
  fallback = 120,
): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(
    LIQUIDFLOW_MIN_CUSTOM_FPS,
    Math.min(LIQUIDFLOW_MAX_CUSTOM_FPS, Math.round(num)),
  );
}

export function clampLiquidFlowGpuIndex(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(7, Math.floor(num)));
}

export function getLiquidFlowSettings(): LiquidFlowSettings {
  const enabled = safeLocalStorage.getItem(LIQUIDFLOW_ENABLED_KEY) === "true";
  const rawMode = safeLocalStorage.getItem(
    LIQUIDFLOW_TARGET_MODE_KEY,
  ) as LiquidFlowTargetMode | null;
  const targetMode: LiquidFlowTargetMode =
    rawMode && VALID_TARGET_MODES.includes(rawMode)
      ? rawMode
      : "match-monitor";
  const customFps = clampLiquidFlowCustomFps(
    safeLocalStorage.getItem(LIQUIDFLOW_CUSTOM_FPS_KEY),
    120,
  );
  const gpuIndex = clampLiquidFlowGpuIndex(
    safeLocalStorage.getItem(LIQUIDFLOW_GPU_INDEX_KEY),
    0,
  );
  return { enabled, targetMode, customFps, gpuIndex };
}

export function saveLiquidFlowSettings(
  partial: Partial<LiquidFlowSettings>,
): LiquidFlowSettings {
  const current = getLiquidFlowSettings();
  const next: LiquidFlowSettings = {
    enabled:
      typeof partial.enabled === "boolean" ? partial.enabled : current.enabled,
    targetMode:
      partial.targetMode && VALID_TARGET_MODES.includes(partial.targetMode)
        ? partial.targetMode
        : current.targetMode,
    customFps:
      partial.customFps !== undefined
        ? clampLiquidFlowCustomFps(partial.customFps, current.customFps)
        : current.customFps,
    gpuIndex:
      partial.gpuIndex !== undefined
        ? clampLiquidFlowGpuIndex(partial.gpuIndex, current.gpuIndex)
        : current.gpuIndex,
  };

  safeLocalStorage.setItem(LIQUIDFLOW_ENABLED_KEY, String(next.enabled));
  safeLocalStorage.setItem(LIQUIDFLOW_TARGET_MODE_KEY, next.targetMode);
  safeLocalStorage.setItem(LIQUIDFLOW_CUSTOM_FPS_KEY, String(next.customFps));
  safeLocalStorage.setItem(LIQUIDFLOW_GPU_INDEX_KEY, String(next.gpuIndex));

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(LIQUIDFLOW_SETTINGS_EVENT, { detail: next }),
    );
  }
  return next;
}

export function resolveLiquidFlowTargetFps(
  settings: LiquidFlowSettings,
  detectedRefreshRateHz: number | null,
): number {
  if (settings.targetMode === "match-monitor") {
    if (
      detectedRefreshRateHz &&
      Number.isFinite(detectedRefreshRateHz) &&
      detectedRefreshRateHz >= 24
    ) {
      return Math.min(1000, Math.round(detectedRefreshRateHz));
    }
    return 60;
  }
  if (settings.targetMode === "custom") {
    return clampLiquidFlowCustomFps(settings.customFps, 120);
  }
  const numeric = Number(settings.targetMode);
  return Number.isFinite(numeric) && numeric >= 24 ? numeric : 60;
}

export type LiquidFlowOnboardStatus = "accepted" | "dismissed" | null;

export function getLiquidFlowOnboardedStatus(): LiquidFlowOnboardStatus {
  const val = safeLocalStorage.getItem(LIQUIDFLOW_ONBOARDED_KEY);
  if (val === "accepted" || val === "dismissed") return val;
  return null;
}

export function setLiquidFlowOnboardedStatus(
  status: "accepted" | "dismissed",
): void {
  safeLocalStorage.setItem(LIQUIDFLOW_ONBOARDED_KEY, status);
}

export function isLiquidFlowDesktopRuntime(): boolean {
  return isTauriEnvironment();
}

async function invokeTauri<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (typeof window !== "undefined" && (window as any).__TAURI__?.core?.invoke) {
    return await (window as any).__TAURI__.core.invoke(command, args);
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return await invoke<T>(command, args);
}

async function listenTauri<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  if (typeof window !== "undefined" && (window as any).__TAURI__?.event?.listen) {
    return await (window as any).__TAURI__.event.listen(
      eventName,
      (e: { payload: T }) => handler(e.payload),
    );
  }
  const { listen } = await import("@tauri-apps/api/event");
  return await listen<T>(eventName, (e) => handler(e.payload));
}

const sessionInterpolatedPathCache = new Map<string, string>();

function makeClipCacheKey(
  sourcePath: string,
  targetFps: number,
  gpuIndex: number,
): string {
  return `${sourcePath}::${targetFps}::${gpuIndex}`;
}

export function getCachedInterpolatedClipPath(
  sourcePath: string,
  targetFps: number,
  gpuIndex: number,
): string | null {
  return (
    sessionInterpolatedPathCache.get(
      makeClipCacheKey(sourcePath, targetFps, gpuIndex),
    ) || null
  );
}

export async function interpolateClipWithLiquidFlow(params: {
  sourcePath: string;
  targetFps: number;
  gpuIndex: number;
  onProgress?: (ev: LiquidFlowProgressEvent) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const { sourcePath, targetFps, gpuIndex, onProgress, signal } = params;
  const cacheKey = makeClipCacheKey(sourcePath, targetFps, gpuIndex);
  const existing = sessionInterpolatedPathCache.get(cacheKey);
  if (existing) {
    onProgress?.({
      sourcePath,
      stage: "Cached Ready",
      percent: 100,
    });
    return existing;
  }

  let unlisten: (() => void) | null = null;
  const normalizedSource = sourcePath.replace(/\\/g, "/").toLowerCase();

  try {
    if (onProgress) {
      unlisten = await listenTauri<any>("interpolation-progress", (raw) => {
        if (signal?.aborted) return;
        const payloadSource =
          typeof raw?.sourcePath === "string"
            ? raw.sourcePath.replace(/\\/g, "/").toLowerCase()
            : typeof raw?.source_path === "string"
              ? raw.source_path.replace(/\\/g, "/").toLowerCase()
              : null;
        if (payloadSource && payloadSource !== normalizedSource) {
          return;
        }
        const rawPct =
          typeof raw?.percent === "number"
            ? raw.percent
            : typeof raw?.progress === "number"
              ? raw.progress
              : 0;
        const stage =
          typeof raw?.stage === "string" && raw.stage.trim()
            ? raw.stage.trim()
            : "Synthesizing Motion Vectors";
        const message =
          typeof raw?.message === "string" ? raw.message : undefined;
        onProgress({
          sourcePath,
          stage,
          percent: Math.max(0, Math.min(100, Math.round(rawPct))),
          message,
        });
      });
    }

    if (signal?.aborted) {
      throw new Error("LiquidFlow interpolation canceled");
    }

    const resultPath = await invokeTauri<string>("interpolate_clip_fps", {
      sourcePath,
      targetFps,
      gpuIndex,
    });

    if (signal?.aborted) {
      throw new Error("LiquidFlow interpolation canceled");
    }

    if (typeof resultPath === "string" && resultPath.trim().length > 0) {
      sessionInterpolatedPathCache.set(cacheKey, resultPath);
      return resultPath;
    }
    throw new Error("Empty path returned by interpolate_clip_fps");
  } finally {
    if (unlisten) {
      try {
        unlisten();
      } catch {}
    }
  }
}

export async function clearLiquidFlowCache(): Promise<ClearLiquidFlowCacheResult> {
  sessionInterpolatedPathCache.clear();
  if (!isLiquidFlowDesktopRuntime()) {
    throw new Error("LiquidFlow disk cache requires the StitchDVR Desktop App.");
  }
  const res = await invokeTauri<Partial<ClearLiquidFlowCacheResult> | null>(
    "clear_interpolated_cache",
  );
  return {
    deletedFiles: typeof res?.deletedFiles === "number" ? res.deletedFiles : 0,
    freedBytes: typeof res?.freedBytes === "number" ? res.freedBytes : 0,
    cacheDir: typeof res?.cacheDir === "string" ? res.cacheDir : undefined,
  };
}
