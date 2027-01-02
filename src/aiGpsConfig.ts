import { safeLocalStorage } from "./utils";

export const AI_GPS_CONFIG_UPDATED_EVENT = "stitch-ai-gps-config-changed";
const AI_GPS_CONFIG_STORAGE_KEY = "stitch_ai_gps_config_v1";

/**
 * Background automation aggression level for AI Calculated GPS:
 * - idle_global (default): run automatically whenever the user is idle anywhere in the app.
 * - idle_map: run automatically only when idle inside the Map view.
 * - continuous: keep running continuously at all times while connected.
 * - paused: completely paused; only manual runs execute.
 */
export type AiGpsAutoMode = "idle_global" | "idle_map" | "continuous" | "paused";

export interface AiGpsConfig {
  autoMode: AiGpsAutoMode;
  /** Pass 1: Fast folder-tree JSON pass creating 1 high-confidence anchor per GPS-less folder. */
  pass1Enabled: boolean;
  /** Pass 2: Deeper detective pass refining individual unlocated photos/videos using folder & timeline clues. */
  pass2Enabled: boolean;
  /** Automatically chain Pass 2 after Pass 1 finishes during auto-run. */
  autoRunPass2AfterPass1: boolean;
  /** Number of parallel LLM requests allowed (default 1 for local LM Studio/Ollama stability). */
  concurrentPredictions: number;
  /** Maximum folders sent in a single Pass 1 JSON batch. */
  maxFoldersPerBatch: number;
  /** Maximum unlocated items sent in a single Pass 2 detective batch. */
  maxItemsPerDeepBatch: number;
  /** Minimum AI confidence (0.0 - 1.0) required to auto-apply a suggestion. */
  minConfidenceToApply: number;
  /** Milliseconds of inactivity before idle automation triggers. */
  idleDelayMs: number;
  /** Include sample filenames inside each folder during Pass 1 for stronger landmark clues. */
  includeFilenamesInPass1: boolean;
  /** Include nearby real EXIF/manual coordinates for itinerary route disambiguation. */
  includeAnchorContext: boolean;
  /** Always keep Manual & EXIF pins locked against AI overwrites unless manually requested. */
  respectExistingRealGps: boolean;
  /** Automatically record every AI/manual/calculated/EXIF action into GPS Historian. */
  recordHistory: boolean;
  /** LLM temperature for GPS JSON inference (low = deterministic & accurate). */
  promptTemperature: number;
  /** Token budget reserved for model output/reasoning. */
  maxResponseTokens: number;
}

export const DEFAULT_AI_GPS_CONFIG: AiGpsConfig = {
  autoMode: "idle_global",
  pass1Enabled: true,
  pass2Enabled: true,
  autoRunPass2AfterPass1: true,
  concurrentPredictions: 1,
  maxFoldersPerBatch: 30,
  maxItemsPerDeepBatch: 20,
  minConfidenceToApply: 0.55,
  idleDelayMs: 3000,
  includeFilenamesInPass1: true,
  includeAnchorContext: true,
  respectExistingRealGps: true,
  recordHistory: true,
  promptTemperature: 0.1,
  maxResponseTokens: 4096,
};

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function getAiGpsConfig(): AiGpsConfig {
  try {
    const raw = safeLocalStorage.getItem(AI_GPS_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_GPS_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiGpsConfig>;
    const mode = parsed?.autoMode;
    const autoMode: AiGpsAutoMode =
      mode === "idle_global" || mode === "idle_map" || mode === "continuous" || mode === "paused"
        ? mode
        : DEFAULT_AI_GPS_CONFIG.autoMode;
    return {
      autoMode,
      pass1Enabled: parsed?.pass1Enabled !== false,
      pass2Enabled: parsed?.pass2Enabled !== false,
      autoRunPass2AfterPass1: parsed?.autoRunPass2AfterPass1 !== false,
      concurrentPredictions: Math.round(clampNum(parsed?.concurrentPredictions, 1, 8, 1)),
      maxFoldersPerBatch: Math.round(clampNum(parsed?.maxFoldersPerBatch, 5, 120, 30)),
      maxItemsPerDeepBatch: Math.round(clampNum(parsed?.maxItemsPerDeepBatch, 5, 60, 20)),
      minConfidenceToApply: Math.round(clampNum(parsed?.minConfidenceToApply, 0.1, 0.99, 0.55) * 100) / 100,
      idleDelayMs: Math.round(clampNum(parsed?.idleDelayMs, 500, 30000, 3000)),
      includeFilenamesInPass1: parsed?.includeFilenamesInPass1 !== false,
      includeAnchorContext: parsed?.includeAnchorContext !== false,
      respectExistingRealGps: parsed?.respectExistingRealGps !== false,
      recordHistory: parsed?.recordHistory !== false,
      promptTemperature: Math.round(clampNum(parsed?.promptTemperature, 0, 1, 0.1) * 100) / 100,
      maxResponseTokens: Math.round(clampNum(parsed?.maxResponseTokens, 512, 16384, 4096)),
    };
  } catch {
    return { ...DEFAULT_AI_GPS_CONFIG };
  }
}

export function saveAiGpsConfig(partial: Partial<AiGpsConfig>): AiGpsConfig {
  const current = getAiGpsConfig();
  const next: AiGpsConfig = {
    ...current,
    ...partial,
    concurrentPredictions: Math.round(
      clampNum(partial.concurrentPredictions ?? current.concurrentPredictions, 1, 8, 1),
    ),
    maxFoldersPerBatch: Math.round(
      clampNum(partial.maxFoldersPerBatch ?? current.maxFoldersPerBatch, 5, 120, 30),
    ),
    maxItemsPerDeepBatch: Math.round(
      clampNum(partial.maxItemsPerDeepBatch ?? current.maxItemsPerDeepBatch, 5, 60, 20),
    ),
    minConfidenceToApply:
      Math.round(
        clampNum(partial.minConfidenceToApply ?? current.minConfidenceToApply, 0.1, 0.99, 0.55) * 100,
      ) / 100,
    idleDelayMs: Math.round(clampNum(partial.idleDelayMs ?? current.idleDelayMs, 500, 30000, 3000)),
    promptTemperature:
      Math.round(clampNum(partial.promptTemperature ?? current.promptTemperature, 0, 1, 0.1) * 100) / 100,
    maxResponseTokens: Math.round(
      clampNum(partial.maxResponseTokens ?? current.maxResponseTokens, 512, 16384, 4096),
    ),
  };
  safeLocalStorage.setItem(AI_GPS_CONFIG_STORAGE_KEY, JSON.stringify(next));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AI_GPS_CONFIG_UPDATED_EVENT, { detail: next }));
  }
  return next;
}

export function resetAiGpsConfig(): AiGpsConfig {
  const next = { ...DEFAULT_AI_GPS_CONFIG };
  safeLocalStorage.setItem(AI_GPS_CONFIG_STORAGE_KEY, JSON.stringify(next));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AI_GPS_CONFIG_UPDATED_EVENT, { detail: next }));
  }
  return next;
}
