import { safeLocalStorage } from "./utils";
import { isTauriEnvironment } from "./tauriWindowUtils";
import { invokeTauriCommand } from "./performanceSettings";

export type DecoderEngine = "gpu" | "cpu";
export type DecoderSwitchMode = "auto" | "gpu" | "cpu";
export type DecoderSensitivity = "conservative" | "balanced" | "aggressive";

export interface DecoderAutoSwitchSettings {
  mode: DecoderSwitchMode;
  showTopBarButtons: boolean;
  pauseBgDecodersOnStutter: boolean;
  sensitivity: DecoderSensitivity;
  cooldownSec: number;
  minSampleSec: number;
  stutterScoreThreshold: number;
  procLatencyThresholdMs: number;
  dropBurstThreshold: number;
}

export interface DecoderStatsBucket {
  engine: DecoderEngine;
  sampleCount: number;
  durationSec: number;
  fpsSum: number;
  avgFps: number | null;
  minFps: number | null;
  maxFps: number | null;
  procMsSum: number;
  procMsSamples: number;
  avgProcMs: number | null;
  peakProcMs: number | null;
  totalDroppedFrames: number;
  dropBurstEvents: number;
  stallEvents: number;
  slowdownEvents: number;
  rafStallEvents: number;
  gpuUtilSum: number;
  gpuUtilSamples: number;
  avgGpuUtilPct: number | null;
  cpuUtilSum: number;
  cpuUtilSamples: number;
  avgCpuUtilPct: number | null;
  stutterScore: number; // 0 (glass smooth) -> 100 (severe lockup)
  lastActiveAt: number | null;
  lastClipName: string | null;
  scoreHistory: number[];
}

export interface DecoderSwitchEvent {
  id: string;
  timestamp: number;
  from: DecoderEngine;
  to: DecoderEngine;
  trigger: "auto-stutter" | "auto-least-stutter" | "manual" | "ab-test" | "mode-change";
  reason: string;
  fromStutterScore: number;
  toStutterScore: number;
}

export interface SystemResourceSnapshot {
  timestamp: number;
  source: "tauri-native" | "server-api" | "browser-fallback";
  cpuUsagePct: number | null;
  gpuUsagePct: number | null;
  gpuMemUsedMb: number | null;
  gpuMemTotalMb: number | null;
  gpuName: string | null;
  ramUsedMb: number | null;
  ramTotalMb: number | null;
  procAvgMs: number | null;
  decodedFps: number | null;
  activeEngine: DecoderEngine;
  note: string | null;
}

export interface AbTestState {
  active: boolean;
  phase: "idle" | "phase1" | "phase2" | "complete";
  phase1Engine: DecoderEngine | null;
  phase2Engine: DecoderEngine | null;
  phaseDurationSec: number;
  elapsedSec: number;
  winner: DecoderEngine | "tie" | null;
  summary: string | null;
}

export interface DecoderTelemetrySample {
  winSec: number;
  clipName: string | null;
  decodedFps: number | null;
  expectedFps: number | null;
  vfcFps: number | null;
  avgProcMs: number | null;
  droppedPerSec: number | null;
  corruptedPerSec: number | null;
  speedRatio: number | null;
  rafMaxGapMs: number;
  vfcMaxGapMs: number | null;
  readyState: number | null;
  bufferedAheadSec: number | null;
  isStall: boolean;
  isDropBurst: boolean;
  isSlowdown: boolean;
  isRafStall: boolean;
  gpuUtilPct: number | null;
  cpuUtilPct: number | null;
  /** Whether the user is in a clean steady playing state (not paused/seeking/loading) */
  isSettledPlaying: boolean;
  /** Whether fullscreen native <video> bypass is currently active (runtime switch cannot change WebView2 decoder without restart) */
  nativeBypassActive?: boolean;
}

export interface DecoderRuntimeState {
  settings: DecoderAutoSwitchSettings;
  activeEngine: DecoderEngine;
  isManualOverride: boolean;
  lastSwitchAt: number;
  lastSwitchReason: string | null;
  requiresRestartForFullDecode: boolean;
  restartTargetMode: DecoderEngine | null;
  consecutiveStutterSec: number;
  currentStutterScore: number;
  stats: Record<DecoderEngine, DecoderStatsBucket>;
  events: DecoderSwitchEvent[];
  resourceHistory: SystemResourceSnapshot[];
  latestResource: SystemResourceSnapshot | null;
  abTest: AbTestState;
  detectedSourceFps: number | null;
  captureReportedFps: number | null;
  fpsMismatchNote: string | null;
}

export const DECODER_SETTINGS_KEY = "stitch_dvr_decoder_autoswitch_settings_v1";
export const DECODER_STATS_KEY = "stitch_dvr_decoder_stats_v1";
export const DECODER_EVENTS_KEY = "stitch_dvr_decoder_events_v1";
export const DECODER_STATE_EVENT = "stitch-decoder-state-changed";

const MAX_SCORE_HISTORY = 40;
const MAX_RESOURCE_HISTORY = 60; // ~60 seconds at 1Hz
const MAX_EVENTS = 30;

export const SENSITIVITY_PRESETS: Record<
  DecoderSensitivity,
  {
    label: string;
    desc: string;
    stutterScoreThreshold: number;
    procLatencyThresholdMs: number;
    dropBurstThreshold: number;
    minSampleSec: number;
    cooldownSec: number;
  }
> = {
  conservative: {
    label: "Conservative",
    desc: "Waits for sustained severe stutter before switching (fewer switches).",
    stutterScoreThreshold: 55,
    procLatencyThresholdMs: 280,
    dropBurstThreshold: 6,
    minSampleSec: 8,
    cooldownSec: 30,
  },
  balanced: {
    label: "Balanced",
    desc: "Good default for watching movies while running background LLM or GPU jobs.",
    stutterScoreThreshold: 38,
    procLatencyThresholdMs: 210,
    dropBurstThreshold: 4,
    minSampleSec: 5,
    cooldownSec: 20,
  },
  aggressive: {
    label: "Aggressive",
    desc: "Reacts rapidly to rising decode latency or frame drops.",
    stutterScoreThreshold: 24,
    procLatencyThresholdMs: 165,
    dropBurstThreshold: 2,
    minSampleSec: 4,
    cooldownSec: 12,
  },
};

export const DEFAULT_DECODER_SETTINGS: DecoderAutoSwitchSettings = {
  mode: "auto",
  showTopBarButtons: true,
  pauseBgDecodersOnStutter: true,
  sensitivity: "balanced",
  cooldownSec: SENSITIVITY_PRESETS.balanced.cooldownSec,
  minSampleSec: SENSITIVITY_PRESETS.balanced.minSampleSec,
  stutterScoreThreshold: SENSITIVITY_PRESETS.balanced.stutterScoreThreshold,
  procLatencyThresholdMs: SENSITIVITY_PRESETS.balanced.procLatencyThresholdMs,
  dropBurstThreshold: SENSITIVITY_PRESETS.balanced.dropBurstThreshold,
};

export function createEmptyBucket(engine: DecoderEngine): DecoderStatsBucket {
  return {
    engine,
    sampleCount: 0,
    durationSec: 0,
    fpsSum: 0,
    avgFps: null,
    minFps: null,
    maxFps: null,
    procMsSum: 0,
    procMsSamples: 0,
    avgProcMs: null,
    peakProcMs: null,
    totalDroppedFrames: 0,
    dropBurstEvents: 0,
    stallEvents: 0,
    slowdownEvents: 0,
    rafStallEvents: 0,
    gpuUtilSum: 0,
    gpuUtilSamples: 0,
    avgGpuUtilPct: null,
    cpuUtilSum: 0,
    cpuUtilSamples: 0,
    avgCpuUtilPct: null,
    stutterScore: 0,
    lastActiveAt: null,
    lastClipName: null,
    scoreHistory: [],
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function getStutterRating(score: number, sampleCount: number): {
  label: string;
  tone: "emerald" | "amber" | "orange" | "red" | "zinc";
} {
  if (sampleCount < 2) return { label: "Untested", tone: "zinc" };
  if (score < 15) return { label: "Smooth", tone: "emerald" };
  if (score < 35) return { label: "Minor", tone: "amber" };
  if (score < 60) return { label: "Choppy", tone: "orange" };
  return { label: "Severe", tone: "red" };
}

export function getDropsPerMinute(bucket: DecoderStatsBucket): number {
  if (bucket.durationSec < 1) return 0;
  return Math.round(((bucket.totalDroppedFrames / bucket.durationSec) * 60) * 10) / 10;
}

export function sanitizeDecoderSettings(
  raw: Partial<DecoderAutoSwitchSettings> | null | undefined,
): DecoderAutoSwitchSettings {
  const mode: DecoderSwitchMode =
    raw?.mode === "auto" || raw?.mode === "gpu" || raw?.mode === "cpu"
      ? raw.mode
      : "auto";
  const sensitivity: DecoderSensitivity =
    raw?.sensitivity === "conservative" ||
    raw?.sensitivity === "balanced" ||
    raw?.sensitivity === "aggressive"
      ? raw.sensitivity
      : "balanced";
  const preset = SENSITIVITY_PRESETS[sensitivity];
  return {
    mode,
    showTopBarButtons:
      typeof raw?.showTopBarButtons === "boolean" ? raw.showTopBarButtons : true,
    pauseBgDecodersOnStutter:
      typeof raw?.pauseBgDecodersOnStutter === "boolean"
        ? raw.pauseBgDecodersOnStutter
        : true,
    sensitivity,
    cooldownSec: clamp(Number(raw?.cooldownSec) || preset.cooldownSec, 6, 120),
    minSampleSec: clamp(Number(raw?.minSampleSec) || preset.minSampleSec, 2, 30),
    stutterScoreThreshold: clamp(
      Number(raw?.stutterScoreThreshold) || preset.stutterScoreThreshold,
      10,
      90,
    ),
    procLatencyThresholdMs: clamp(
      Number(raw?.procLatencyThresholdMs) || preset.procLatencyThresholdMs,
      80,
      600,
    ),
    dropBurstThreshold: clamp(
      Number(raw?.dropBurstThreshold) || preset.dropBurstThreshold,
      1,
      20,
    ),
  };
}

function loadSettings(): DecoderAutoSwitchSettings {
  try {
    const raw = safeLocalStorage.getItem(DECODER_SETTINGS_KEY);
    if (raw) return sanitizeDecoderSettings(JSON.parse(raw));
  } catch {}
  return { ...DEFAULT_DECODER_SETTINGS };
}

function sanitizeBucket(engine: DecoderEngine, raw: any): DecoderStatsBucket {
  if (!raw || typeof raw !== "object") return createEmptyBucket(engine);
  const numOrNull = (v: any) =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const numOrZero = (v: any) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
  return {
    engine,
    sampleCount: numOrZero(raw.sampleCount),
    durationSec: numOrZero(raw.durationSec),
    fpsSum: numOrZero(raw.fpsSum),
    avgFps: numOrNull(raw.avgFps),
    minFps: numOrNull(raw.minFps),
    maxFps: numOrNull(raw.maxFps),
    procMsSum: numOrZero(raw.procMsSum),
    procMsSamples: numOrZero(raw.procMsSamples),
    avgProcMs: numOrNull(raw.avgProcMs),
    peakProcMs: numOrNull(raw.peakProcMs),
    totalDroppedFrames: numOrZero(raw.totalDroppedFrames),
    dropBurstEvents: numOrZero(raw.dropBurstEvents),
    stallEvents: numOrZero(raw.stallEvents),
    slowdownEvents: numOrZero(raw.slowdownEvents),
    rafStallEvents: numOrZero(raw.rafStallEvents),
    gpuUtilSum: numOrZero(raw.gpuUtilSum),
    gpuUtilSamples: numOrZero(raw.gpuUtilSamples),
    avgGpuUtilPct: numOrNull(raw.avgGpuUtilPct),
    cpuUtilSum: numOrZero(raw.cpuUtilSum),
    cpuUtilSamples: numOrZero(raw.cpuUtilSamples),
    avgCpuUtilPct: numOrNull(raw.avgCpuUtilPct),
    stutterScore: clamp(numOrZero(raw.stutterScore), 0, 100),
    lastActiveAt: numOrNull(raw.lastActiveAt),
    lastClipName: typeof raw.lastClipName === "string" ? raw.lastClipName : null,
    scoreHistory: Array.isArray(raw.scoreHistory)
      ? raw.scoreHistory
          .filter((v: any) => typeof v === "number" && Number.isFinite(v))
          .slice(-MAX_SCORE_HISTORY)
      : [],
  };
}

function loadStats(): Record<DecoderEngine, DecoderStatsBucket> {
  try {
    const raw = safeLocalStorage.getItem(DECODER_STATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        gpu: sanitizeBucket("gpu", parsed?.gpu),
        cpu: sanitizeBucket("cpu", parsed?.cpu),
      };
    }
  } catch {}
  return {
    gpu: createEmptyBucket("gpu"),
    cpu: createEmptyBucket("cpu"),
  };
}

function loadEvents(): DecoderSwitchEvent[] {
  try {
    const raw = safeLocalStorage.getItem(DECODER_EVENTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.slice(-MAX_EVENTS);
    }
  } catch {}
  return [];
}

/**
 * Compute a 0-100 instantaneous stutter score from one playback telemetry window.
 * Higher = worse stutter/contention.
 */
export function computeSampleStutterScore(
  sample: DecoderTelemetrySample,
  settings: DecoderAutoSwitchSettings,
): number {
  let score = 0;

  // Frame drops are the most visible symptom
  const drops = sample.droppedPerSec ?? 0;
  if (drops > 0) {
    score += Math.min(40, drops * (40 / Math.max(2, settings.dropBurstThreshold * 2)));
  }

  // Decode-to-present latency (procAvgMs): in the user's RTX 3090 log, healthy baseline was ~142ms,
  // contention spiked it 200 -> 583ms!
  const proc = sample.avgProcMs ?? 0;
  if (proc > 110) {
    const norm = (proc - 110) / Math.max(100, settings.procLatencyThresholdMs - 110 + 180);
    score += Math.min(35, norm * 35);
  }

  // Speed ratio slowdown (0.44x, 0.00x = freeze)
  if (sample.speedRatio !== null && sample.speedRatio < 0.92) {
    score += Math.min(35, ((0.92 - sample.speedRatio) / 0.72) * 35);
  }

  // Frame cadence vs actual expected source FPS
  if (
    sample.expectedFps !== null &&
    sample.expectedFps > 5 &&
    sample.decodedFps !== null &&
    sample.decodedFps < sample.expectedFps * 0.85
  ) {
    const deficitRatio = (sample.expectedFps - sample.decodedFps) / sample.expectedFps;
    score += Math.min(25, deficitRatio * 35);
  }

  // Corrupted frames
  if ((sample.corruptedPerSec ?? 0) > 0) {
    score += Math.min(20, (sample.corruptedPerSec ?? 0) * 10);
  }

  // Hard stalls / compositor rAF freeze
  if (sample.isStall) score += 28;
  if (sample.isRafStall) score += 16;
  if (sample.rafMaxGapMs >= 200) {
    score += Math.min(18, ((sample.rafMaxGapMs - 140) / 500) * 18);
  }
  if (sample.vfcMaxGapMs !== null && sample.vfcMaxGapMs >= 280) {
    score += Math.min(16, ((sample.vfcMaxGapMs - 240) / 600) * 16);
  }

  return Math.round(clamp(score, 0, 100));
}

export function computeBucketStutterScore(bucket: DecoderStatsBucket): number {
  if (bucket.sampleCount === 0) return 0;
  const durationMin = Math.max(0.15, bucket.durationSec / 60);
  const dropsPerMin = bucket.totalDroppedFrames / durationMin;
  const burstsPerMin = bucket.dropBurstEvents / durationMin;
  const stallsPerMin = bucket.stallEvents / durationMin;
  const slowdownsPerMin = bucket.slowdownEvents / durationMin;
  const rafStallsPerMin = bucket.rafStallEvents / durationMin;

  let score = 0;
  // Blend rolling sample history (weighted recent) + cumulative event density
  if (bucket.scoreHistory.length > 0) {
    const avgHist =
      bucket.scoreHistory.reduce((a, b) => a + b, 0) / bucket.scoreHistory.length;
    score += avgHist * 0.55;
  }
  score += Math.min(22, (dropsPerMin / 60) * 22);
  score += Math.min(18, burstsPerMin * 3.5);
  score += Math.min(20, stallsPerMin * 6);
  score += Math.min(12, slowdownsPerMin * 3);
  score += Math.min(10, rafStallsPerMin * 2.5);
  if (bucket.avgProcMs !== null && bucket.avgProcMs > 120) {
    score += Math.min(18, ((bucket.avgProcMs - 120) / 400) * 18);
  }

  return Math.round(clamp(score, 0, 100));
}

export function computeSideBySideWinner(
  gpu: DecoderStatsBucket,
  cpu: DecoderStatsBucket,
): {
  winner: DecoderEngine | "tie" | null;
  scoreDiff: number;
  summary: string;
} {
  if (gpu.sampleCount < 3 || cpu.sampleCount < 3) {
    if (gpu.sampleCount >= 3) {
      return {
        winner: null,
        scoreDiff: 0,
        summary: "Test CPU mode to compare side by side.",
      };
    }
    if (cpu.sampleCount >= 3) {
      return {
        winner: null,
        scoreDiff: 0,
        summary: "Test GPU mode to compare side by side.",
      };
    }
    return {
      winner: null,
      scoreDiff: 0,
      summary: "Play video on both GPU and CPU to compare stutter stats.",
    };
  }

  const diff = gpu.stutterScore - cpu.stutterScore;
  if (Math.abs(diff) <= 4) {
    return {
      winner: "tie",
      scoreDiff: Math.abs(diff),
      summary: `Neck and neck (GPU ${gpu.stutterScore} vs CPU ${cpu.stutterScore} stutter score).`,
    };
  }
  if (diff > 0) {
    return {
      winner: "cpu",
      scoreDiff: diff,
      summary: `CPU is smoother by ${diff} pts (${cpu.stutterScore} vs GPU ${gpu.stutterScore}).`,
    };
  }
  return {
    winner: "gpu",
    scoreDiff: Math.abs(diff),
    summary: `GPU is smoother by ${Math.abs(diff)} pts (${gpu.stutterScore} vs CPU ${cpu.stutterScore}).`,
  };
}

class DecoderSwitchEngine {
  private settings: DecoderAutoSwitchSettings;
  private activeEngine: DecoderEngine;
  private isManualOverride: boolean;
  private lastSwitchAt = 0;
  private lastSwitchReason: string | null = null;
  private launchEngine: DecoderEngine = "gpu";
  private consecutiveStutterSec = 0;
  private currentStutterScore = 0;
  private stats: Record<DecoderEngine, DecoderStatsBucket>;
  private events: DecoderSwitchEvent[];
  private resourceHistory: SystemResourceSnapshot[] = [];
  private latestResource: SystemResourceSnapshot | null = null;
  private abTest: AbTestState = {
    active: false,
    phase: "idle",
    phase1Engine: null,
    phase2Engine: null,
    phaseDurationSec: 15,
    elapsedSec: 0,
    winner: null,
    summary: null,
  };
  private detectedSourceFps: number | null = null;
  private captureReportedFps: number | null = null;
  private fpsMismatchNote: string | null = null;
  private recentObservedFps: number[] = [];
  private lastStatsPersistAt = 0;
  private listeners = new Set<(state: DecoderRuntimeState) => void>();
  private pollTimer: number | null = null;
  private pollInFlight = false;
  private monitorOpenCount = 0;
  private lastAbPhaseStartAt = 0;
  private lastNotifiedAt = 0;

  constructor() {
    this.settings = loadSettings();
    this.stats = loadStats();
    this.events = loadEvents();

    // Sync initial launch engine from stored performance settings if software mode was forced
    let initialGpuMode = "auto";
    try {
      const rawPerf = safeLocalStorage.getItem("stitch_dvr_performance_settings");
      if (rawPerf) {
        const parsed = JSON.parse(rawPerf);
        if (parsed?.hardwareAccelerationMode) {
          initialGpuMode = String(parsed.hardwareAccelerationMode);
        }
      }
    } catch {}
    this.launchEngine = initialGpuMode === "software" ? "cpu" : "gpu";

    if (this.settings.mode === "cpu") {
      this.activeEngine = "cpu";
      this.isManualOverride = true;
    } else if (this.settings.mode === "gpu") {
      this.activeEngine = "gpu";
      this.isManualOverride = true;
    } else {
      this.activeEngine = this.launchEngine;
      this.isManualOverride = false;
    }
  }

  public getState(): DecoderRuntimeState {
    const requiresRestart =
      isTauriEnvironment() && this.activeEngine !== this.launchEngine;
    return {
      settings: { ...this.settings },
      activeEngine: this.activeEngine,
      isManualOverride: this.isManualOverride,
      lastSwitchAt: this.lastSwitchAt,
      lastSwitchReason: this.lastSwitchReason,
      requiresRestartForFullDecode: requiresRestart,
      restartTargetMode: requiresRestart ? this.activeEngine : null,
      consecutiveStutterSec: this.consecutiveStutterSec,
      currentStutterScore: this.currentStutterScore,
      stats: {
        gpu: { ...this.stats.gpu, scoreHistory: [...this.stats.gpu.scoreHistory] },
        cpu: { ...this.stats.cpu, scoreHistory: [...this.stats.cpu.scoreHistory] },
      },
      events: [...this.events],
      resourceHistory: [...this.resourceHistory],
      latestResource: this.latestResource ? { ...this.latestResource } : null,
      abTest: { ...this.abTest },
      detectedSourceFps: this.detectedSourceFps,
      captureReportedFps: this.captureReportedFps,
      fpsMismatchNote: this.fpsMismatchNote,
    };
  }

  public subscribe(listener: (state: DecoderRuntimeState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    this.ensurePolling();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.monitorOpenCount <= 0) {
        this.stopPolling();
      }
    };
  }

  public setMonitorOpen(open: boolean): void {
    this.monitorOpenCount = Math.max(0, this.monitorOpenCount + (open ? 1 : -1));
    this.ensurePolling();
    if (open) {
      void this.pollSystemResourcesNow();
    }
  }

  private emit(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastNotifiedAt < 180) return;
    this.lastNotifiedAt = now;
    const snap = this.getState();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {}
    });
    if (typeof window !== "undefined") {
      try {
        window.dispatchEvent(new CustomEvent(DECODER_STATE_EVENT, { detail: snap }));
      } catch {}
    }
  }

  private persistSettings(): void {
    try {
      safeLocalStorage.setItem(DECODER_SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {}
  }

  private persistStats(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastStatsPersistAt < 2500) return;
    this.lastStatsPersistAt = now;
    try {
      safeLocalStorage.setItem(DECODER_STATS_KEY, JSON.stringify(this.stats));
    } catch {}
  }

  private persistEvents(): void {
    try {
      safeLocalStorage.setItem(
        DECODER_EVENTS_KEY,
        JSON.stringify(this.events.slice(-MAX_EVENTS)),
      );
    } catch {}
  }

  public updateSettings(partial: Partial<DecoderAutoSwitchSettings>): DecoderAutoSwitchSettings {
    const prevMode = this.settings.mode;
    let nextRaw = { ...this.settings, ...partial };
    // Apply sensitivity preset defaults when user picks a preset without manually overriding numbers
    if (
      partial.sensitivity &&
      partial.sensitivity !== this.settings.sensitivity &&
      partial.stutterScoreThreshold === undefined &&
      partial.procLatencyThresholdMs === undefined &&
      partial.dropBurstThreshold === undefined
    ) {
      const p = SENSITIVITY_PRESETS[partial.sensitivity];
      nextRaw = {
        ...nextRaw,
        stutterScoreThreshold: p.stutterScoreThreshold,
        procLatencyThresholdMs: p.procLatencyThresholdMs,
        dropBurstThreshold: p.dropBurstThreshold,
        minSampleSec: p.minSampleSec,
        cooldownSec: p.cooldownSec,
      };
    }

    this.settings = sanitizeDecoderSettings(nextRaw);
    this.persistSettings();

    if (this.settings.mode !== prevMode) {
      if (this.settings.mode === "gpu") {
        this.performSwitch("gpu", "mode-change", "Forced GPU mode selected in settings.");
        this.isManualOverride = true;
      } else if (this.settings.mode === "cpu") {
        this.performSwitch("cpu", "mode-change", "Forced CPU mode selected in settings.");
        this.isManualOverride = true;
      } else {
        this.isManualOverride = false;
        this.consecutiveStutterSec = 0;
        // If both buckets already have data, start on whichever has been smoother
        const cmp = computeSideBySideWinner(this.stats.gpu, this.stats.cpu);
        if (cmp.winner === "cpu" || cmp.winner === "gpu") {
          if (cmp.winner !== this.activeEngine) {
            this.performSwitch(
              cmp.winner,
              "auto-least-stutter",
              `Auto mode resumed — picking smoother engine (${cmp.summary})`,
            );
          }
        }
      }
    }

    this.ensurePolling();
    this.emit(true);
    return { ...this.settings };
  }

  public manualOverride(engine: DecoderEngine, reason?: string): void {
    this.cancelAbTest();
    this.isManualOverride = true;
    this.settings = { ...this.settings, mode: engine };
    this.persistSettings();
    this.performSwitch(
      engine,
      "manual",
      reason ||
        `Manual override: locked to ${engine.toUpperCase()} decoding from player top bar.`,
    );
    this.emit(true);
  }

  public resumeAutoMode(): void {
    this.cancelAbTest();
    this.isManualOverride = false;
    this.consecutiveStutterSec = 0;
    this.settings = { ...this.settings, mode: "auto" };
    this.persistSettings();
    const cmp = computeSideBySideWinner(this.stats.gpu, this.stats.cpu);
    if (cmp.winner && cmp.winner !== "tie" && cmp.winner !== this.activeEngine) {
      this.performSwitch(
        cmp.winner,
        "auto-least-stutter",
        `Returned to Auto — switched to ${cmp.winner.toUpperCase()} (${cmp.summary})`,
      );
    }
    this.emit(true);
  }

  public resetStats(target: DecoderEngine | "both"): void {
    if (target === "both") {
      this.stats = {
        gpu: createEmptyBucket("gpu"),
        cpu: createEmptyBucket("cpu"),
      };
    } else {
      this.stats[target] = createEmptyBucket(target);
    }
    this.persistStats(true);
    this.emit(true);
  }

  public clearEvents(): void {
    this.events = [];
    this.persistEvents();
    this.emit(true);
  }

  public startAbTest(durationPerPhaseSec = 15): void {
    const startEngine = this.activeEngine;
    const secondEngine: DecoderEngine = startEngine === "gpu" ? "cpu" : "gpu";
    this.abTest = {
      active: true,
      phase: "phase1",
      phase1Engine: startEngine,
      phase2Engine: secondEngine,
      phaseDurationSec: clamp(durationPerPhaseSec, 8, 60),
      elapsedSec: 0,
      winner: null,
      summary: `Sampling ${startEngine.toUpperCase()} first, then ${secondEngine.toUpperCase()}...`,
    };
    this.lastAbPhaseStartAt = Date.now();
    // Reset only before starting a fresh A/B run so comparisons are apples-to-apples
    this.stats.gpu = createEmptyBucket("gpu");
    this.stats.cpu = createEmptyBucket("cpu");
    this.persistStats(true);
    this.emit(true);
  }

  public cancelAbTest(): void {
    if (!this.abTest.active) return;
    this.abTest = {
      active: false,
      phase: "idle",
      phase1Engine: null,
      phase2Engine: null,
      phaseDurationSec: 15,
      elapsedSec: 0,
      winner: null,
      summary: null,
    };
    this.emit(true);
  }

  public reportFpsSources(observedFps: number | null, captureFps: number | null): void {
    if (observedFps !== null && Number.isFinite(observedFps) && observedFps > 1 && observedFps <= 240) {
      this.recentObservedFps.push(observedFps);
      if (this.recentObservedFps.length > 10) this.recentObservedFps.shift();
      const sorted = [...this.recentObservedFps].sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      // Snap cleanly to common cinema/video frame rates if within tolerance
      const stdRates = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120];
      let snapped = Math.round(med * 100) / 100;
      for (const r of stdRates) {
        if (Math.abs(med - r) <= 1.2) {
          snapped = r;
          break;
        }
      }
      this.detectedSourceFps = snapped;
    }
    this.captureReportedFps =
      captureFps !== null && Number.isFinite(captureFps) && captureFps > 1 ? captureFps : null;

    if (
      this.detectedSourceFps !== null &&
      this.captureReportedFps !== null &&
      Math.abs(this.captureReportedFps - this.detectedSourceFps) >= 3.5
    ) {
      this.fpsMismatchNote = `Source runs at ~${this.detectedSourceFps}fps, but browser captureStream reported ${this.captureReportedFps}fps (false droop guard avoided).`;
    } else {
      this.fpsMismatchNote = null;
    }
  }

  /**
   * Called ~1Hz by UnifiedPlayer telemetry loop. Updates the active engine's stats bucket
   * (preserving the other engine's stats intact!) and runs auto-switch / A/B test logic.
   */
  public recordTelemetrySample(sample: DecoderTelemetrySample): {
    switched: boolean;
    from: DecoderEngine;
    to: DecoderEngine;
    reason: string | null;
  } {
    const engine = this.activeEngine;
    const now = Date.now();

    // Update A/B test progression even if clock advances via real time
    if (this.abTest.active && this.lastAbPhaseStartAt > 0) {
      this.abTest.elapsedSec = Math.round((now - this.lastAbPhaseStartAt) / 1000);
      if (this.abTest.phase === "phase1" && this.abTest.elapsedSec >= this.abTest.phaseDurationSec) {
        const nextEng = this.abTest.phase2Engine || (engine === "gpu" ? "cpu" : "gpu");
        this.abTest.phase = "phase2";
        this.abTest.elapsedSec = 0;
        this.lastAbPhaseStartAt = now;
        this.abTest.summary = `Phase 2: testing ${nextEng.toUpperCase()}...`;
        this.performSwitch(
          nextEng,
          "ab-test",
          `A/B compare phase 2: switching to ${nextEng.toUpperCase()} for ${this.abTest.phaseDurationSec}s.`,
        );
        this.emit(true);
        return {
          switched: true,
          from: engine,
          to: nextEng,
          reason: this.lastSwitchReason,
        };
      } else if (
        this.abTest.phase === "phase2" &&
        this.abTest.elapsedSec >= this.abTest.phaseDurationSec
      ) {
        const cmp = computeSideBySideWinner(this.stats.gpu, this.stats.cpu);
        this.abTest.active = false;
        this.abTest.phase = "complete";
        this.abTest.winner = cmp.winner;
        this.abTest.summary = cmp.summary;
        if (cmp.winner && cmp.winner !== "tie" && cmp.winner !== this.activeEngine) {
          this.performSwitch(
            cmp.winner,
            "ab-test",
            `A/B test complete: ${cmp.summary}`,
          );
          this.emit(true);
          return {
            switched: true,
            from: engine,
            to: cmp.winner,
            reason: cmp.summary,
          };
        }
        this.emit(true);
      }
    }

    if (!sample.isSettledPlaying) {
      this.consecutiveStutterSec = 0;
      this.emit(false);
      return { switched: false, from: engine, to: engine, reason: null };
    }

    // Record into the ACTIVE engine's bucket only — NEVER clear the other bucket!
    const bucket = this.stats[engine];
    const instantScore = computeSampleStutterScore(sample, this.settings);
    this.currentStutterScore = instantScore;

    bucket.sampleCount += 1;
    bucket.durationSec += Math.max(0.25, sample.winSec);
    bucket.lastActiveAt = now;
    if (sample.clipName) bucket.lastClipName = sample.clipName;

    const fpsSample = sample.decodedFps ?? sample.vfcFps;
    if (fpsSample !== null && Number.isFinite(fpsSample) && fpsSample >= 0) {
      bucket.fpsSum += fpsSample;
      bucket.avgFps = Math.round((bucket.fpsSum / bucket.sampleCount) * 10) / 10;
      if (bucket.minFps === null || fpsSample < bucket.minFps) bucket.minFps = Math.round(fpsSample * 10) / 10;
      if (bucket.maxFps === null || fpsSample > bucket.maxFps) bucket.maxFps = Math.round(fpsSample * 10) / 10;
    }

    if (sample.avgProcMs !== null && Number.isFinite(sample.avgProcMs) && sample.avgProcMs > 0) {
      bucket.procMsSum += sample.avgProcMs;
      bucket.procMsSamples += 1;
      bucket.avgProcMs = Math.round((bucket.procMsSum / bucket.procMsSamples) * 10) / 10;
      if (bucket.peakProcMs === null || sample.avgProcMs > bucket.peakProcMs) {
        bucket.peakProcMs = Math.round(sample.avgProcMs * 10) / 10;
      }
    }

    if (sample.droppedPerSec !== null && sample.droppedPerSec > 0) {
      bucket.totalDroppedFrames += Math.round(sample.droppedPerSec);
    }
    if (sample.isDropBurst) bucket.dropBurstEvents += 1;
    if (sample.isStall) bucket.stallEvents += 1;
    if (sample.isSlowdown) bucket.slowdownEvents += 1;
    if (sample.isRafStall) bucket.rafStallEvents += 1;

    const gpuUtil = sample.gpuUtilPct ?? this.latestResource?.gpuUsagePct ?? null;
    if (gpuUtil !== null && Number.isFinite(gpuUtil)) {
      bucket.gpuUtilSum += gpuUtil;
      bucket.gpuUtilSamples += 1;
      bucket.avgGpuUtilPct = Math.round((bucket.gpuUtilSum / bucket.gpuUtilSamples) * 10) / 10;
    }
    const cpuUtil = sample.cpuUtilPct ?? this.latestResource?.cpuUsagePct ?? null;
    if (cpuUtil !== null && Number.isFinite(cpuUtil)) {
      bucket.cpuUtilSum += cpuUtil;
      bucket.cpuUtilSamples += 1;
      bucket.avgCpuUtilPct = Math.round((bucket.cpuUtilSum / bucket.cpuUtilSamples) * 10) / 10;
    }

    bucket.scoreHistory.push(instantScore);
    if (bucket.scoreHistory.length > MAX_SCORE_HISTORY) {
      bucket.scoreHistory.shift();
    }
    bucket.stutterScore = computeBucketStutterScore(bucket);

    this.persistStats(false);

    // Update latest resource snapshot live player metrics if no OS poll just fired
    if (this.latestResource) {
      this.latestResource = {
        ...this.latestResource,
        procAvgMs: sample.avgProcMs ?? this.latestResource.procAvgMs,
        decodedFps: fpsSample ?? this.latestResource.decodedFps,
        activeEngine: engine,
      };
    }

    // Track sustained stutter for auto-switching
    const isStutteringNow =
      instantScore >= this.settings.stutterScoreThreshold ||
      (sample.avgProcMs ?? 0) >= this.settings.procLatencyThresholdMs ||
      (sample.droppedPerSec ?? 0) >= this.settings.dropBurstThreshold ||
      sample.isStall;

    if (isStutteringNow) {
      this.consecutiveStutterSec += Math.max(0.5, sample.winSec);
    } else {
      this.consecutiveStutterSec = Math.max(0, this.consecutiveStutterSec - 0.6);
    }

    // Smart Auto-Switch decision (only when in Auto mode & not running manual A/B test)
    if (
      this.settings.mode === "auto" &&
      !this.isManualOverride &&
      !this.abTest.active
    ) {
      const other: DecoderEngine = engine === "gpu" ? "cpu" : "gpu";
      const cooldownMs = this.settings.cooldownSec * 1000;
      const sinceLastSwitch = this.lastSwitchAt > 0 ? now - this.lastSwitchAt : Infinity;

      if (
        this.consecutiveStutterSec >= this.settings.minSampleSec &&
        sinceLastSwitch >= cooldownMs
      ) {
        const currentBucket = this.stats[engine];
        const otherBucket = this.stats[other];
        const otherUntestedOrOld =
          otherBucket.sampleCount < 4 ||
          (otherBucket.lastActiveAt !== null && now - otherBucket.lastActiveAt > 180_000);
        const otherBetter =
          otherBucket.sampleCount >= 4 && otherBucket.stutterScore + 6 < currentBucket.stutterScore;

        // Also check hardware load hint (e.g., RTX 3090 pinned by LLM while CPU is idle)
        const resGpuHigh =
          (this.latestResource?.gpuUsagePct ?? 0) >= 85 &&
          (this.latestResource?.cpuUsagePct ?? 100) <= 65;

        // Avoid futile GPU <-> CPU ping-ponging during unfocused fullscreen DWM/compositor stalls
        // when WebGL2 is already natively bypassed and WebView2's hardware/software decoder flag
        // cannot change until app restart (unless the GPU is genuinely pinned by an LLM/workload).
        const isFutileNativeBypassPingPong =
          Boolean(sample.nativeBypassActive) &&
          isTauriEnvironment() &&
          !resGpuHigh &&
          otherBucket.sampleCount >= 4 &&
          otherBucket.stutterScore >= 35;

        if (
          !isFutileNativeBypassPingPong &&
          (otherUntestedOrOld || otherBetter || (engine === "gpu" && resGpuHigh))
        ) {
          const trigger: DecoderSwitchEvent["trigger"] =
            otherBucket.sampleCount >= 4 ? "auto-least-stutter" : "auto-stutter";
          const loadDetail =
            engine === "gpu" && resGpuHigh
              ? ` (GPU load ${Math.round(this.latestResource?.gpuUsagePct ?? 0)}% vs CPU ${Math.round(this.latestResource?.cpuUsagePct ?? 0)}%)`
              : "";
          const reason =
            trigger === "auto-least-stutter"
              ? `${engine.toUpperCase()} stutter score ${currentBucket.stutterScore} > ${other.toUpperCase()} ${otherBucket.stutterScore} · procAvg=${Math.round(sample.avgProcMs ?? 0)}ms, drops=${sample.droppedPerSec ?? 0}/s${loadDetail}`
              : `${engine.toUpperCase()} sustained stutter (${Math.round(this.consecutiveStutterSec)}s, score ${instantScore}) · procAvg=${Math.round(sample.avgProcMs ?? 0)}ms, drops=${sample.droppedPerSec ?? 0}/s${loadDetail}`;
          this.performSwitch(other, trigger, reason);
          this.emit(true);
          return { switched: true, from: engine, to: other, reason };
        }
      }
    }

    this.emit(false);
    return { switched: false, from: engine, to: engine, reason: null };
  }

  private performSwitch(
    to: DecoderEngine,
    trigger: DecoderSwitchEvent["trigger"],
    reason: string,
  ): void {
    const from = this.activeEngine;
    const now = Date.now();
    this.activeEngine = to;
    this.lastSwitchAt = now;
    this.lastSwitchReason = reason;
    this.consecutiveStutterSec = 0;

    // Persist hardwareAccelerationMode intent to Tauri desktop so WebView2 flags match on restart
    if (isTauriEnvironment()) {
      const targetHwMode = to === "cpu" ? "software" : "hardware";
      void invokeTauriCommand("set_desktop_gpu_mode", { mode: targetHwMode }).catch(() => {});
    }

    if (from !== to || trigger === "manual" || trigger === "ab-test") {
      this.events.push({
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        from,
        to,
        trigger,
        reason,
        fromStutterScore: this.stats[from].stutterScore,
        toStutterScore: this.stats[to].stutterScore,
      });
      if (this.events.length > MAX_EVENTS) {
        this.events = this.events.slice(-MAX_EVENTS);
      }
      this.persistEvents();
    }
    this.persistStats(true);
  }

  private ensurePolling(): void {
    const shouldPoll = this.monitorOpenCount > 0 || this.settings.mode === "auto";
    if (!shouldPoll) {
      this.stopPolling();
      return;
    }
    const desiredMs = this.monitorOpenCount > 0 ? 1000 : 2500;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
    }
    this.pollTimer = window.setInterval(() => {
      void this.pollSystemResourcesNow();
    }, desiredMs);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public async pollSystemResourcesNow(): Promise<SystemResourceSnapshot> {
    if (this.pollInFlight && this.latestResource) return this.latestResource;
    this.pollInFlight = true;
    const now = Date.now();
    try {
      let snap: SystemResourceSnapshot | null = null;

      if (isTauriEnvironment()) {
        try {
          const res = await invokeTauriCommand<{
            supported?: boolean;
            cpuUsagePct?: number | null;
            gpuUsagePct?: number | null;
            gpuMemUsedMb?: number | null;
            gpuMemTotalMb?: number | null;
            gpuName?: string | null;
            ramUsedMb?: number | null;
            ramTotalMb?: number | null;
            note?: string | null;
          }>("get_system_resource_usage");
          if (res && typeof res === "object") {
            snap = {
              timestamp: now,
              source: "tauri-native",
              cpuUsagePct: typeof res.cpuUsagePct === "number" ? Math.round(res.cpuUsagePct * 10) / 10 : null,
              gpuUsagePct: typeof res.gpuUsagePct === "number" ? Math.round(res.gpuUsagePct * 10) / 10 : null,
              gpuMemUsedMb: typeof res.gpuMemUsedMb === "number" ? Math.round(res.gpuMemUsedMb) : null,
              gpuMemTotalMb: typeof res.gpuMemTotalMb === "number" ? Math.round(res.gpuMemTotalMb) : null,
              gpuName: typeof res.gpuName === "string" && res.gpuName.trim() ? res.gpuName.trim() : null,
              ramUsedMb: typeof res.ramUsedMb === "number" ? Math.round(res.ramUsedMb) : null,
              ramTotalMb: typeof res.ramTotalMb === "number" ? Math.round(res.ramTotalMb) : null,
              procAvgMs: this.latestResource?.procAvgMs ?? null,
              decodedFps: this.latestResource?.decodedFps ?? null,
              activeEngine: this.activeEngine,
              note: res.note || null,
            };
          }
        } catch {
          // fall through to browser fallback
        }
      }

      if (!snap && typeof fetch === "function") {
        try {
          const controller = new AbortController();
          const tid = window.setTimeout(() => controller.abort(), 900);
          const resp = await fetch("/api/system-resources", {
            signal: controller.signal,
            cache: "no-store",
          });
          window.clearTimeout(tid);
          if (resp.ok) {
            const data = await resp.json();
            if (data && typeof data === "object") {
              snap = {
                timestamp: now,
                source: "server-api",
                cpuUsagePct: typeof data.cpuUsagePct === "number" ? Math.round(data.cpuUsagePct * 10) / 10 : null,
                gpuUsagePct: typeof data.gpuUsagePct === "number" ? Math.round(data.gpuUsagePct * 10) / 10 : null,
                gpuMemUsedMb: typeof data.gpuMemUsedMb === "number" ? Math.round(data.gpuMemUsedMb) : null,
                gpuMemTotalMb: typeof data.gpuMemTotalMb === "number" ? Math.round(data.gpuMemTotalMb) : null,
                gpuName: typeof data.gpuName === "string" ? data.gpuName : null,
                ramUsedMb: typeof data.ramUsedMb === "number" ? Math.round(data.ramUsedMb) : null,
                ramTotalMb: typeof data.ramTotalMb === "number" ? Math.round(data.ramTotalMb) : null,
                procAvgMs: this.latestResource?.procAvgMs ?? null,
                decodedFps: this.latestResource?.decodedFps ?? null,
                activeEngine: this.activeEngine,
                note: typeof data.note === "string" ? data.note : null,
              };
            }
          }
        } catch {
          // static host or offline
        }
      }

      if (!snap) {
        snap = {
          timestamp: now,
          source: "browser-fallback",
          cpuUsagePct: null,
          gpuUsagePct: null,
          gpuMemUsedMb: null,
          gpuMemTotalMb: null,
          gpuName: null,
          ramUsedMb: null,
          ramTotalMb: null,
          procAvgMs: this.latestResource?.procAvgMs ?? null,
          decodedFps: this.latestResource?.decodedFps ?? null,
          activeEngine: this.activeEngine,
          note: "OS GPU/CPU % requires StitchDVR Desktop (.exe) or local Node server.",
        };
      }

      this.latestResource = snap;
      this.resourceHistory.push(snap);
      if (this.resourceHistory.length > MAX_RESOURCE_HISTORY) {
        this.resourceHistory.shift();
      }
      this.emit(true);
      return snap;
    } finally {
      this.pollInFlight = false;
    }
  }

  public buildComparisonReport(): string {
    const g = this.stats.gpu;
    const c = this.stats.cpu;
    const cmp = computeSideBySideWinner(g, c);
    const fmt = (v: number | null, suffix = "") => (v === null ? "N/A" : `${v}${suffix}`);
    const lines = [
      `StitchDVR V1.0.99 — GPU vs CPU Decoder Comparison Report`,
      `Generated: ${new Date().toISOString()}`,
      `Mode: ${this.settings.mode.toUpperCase()} | Active: ${this.activeEngine.toUpperCase()} | Verdict: ${cmp.summary}`,
      ``,
      `Metric                  | GPU (Hardware)    | CPU (Software)`,
      `------------------------|-------------------|------------------`,
      `Stutter Score (0=best)  | ${String(g.stutterScore).padEnd(17)} | ${c.stutterScore}`,
      `Rating                  | ${getStutterRating(g.stutterScore, g.sampleCount).label.padEnd(17)} | ${getStutterRating(c.stutterScore, c.sampleCount).label}`,
      `Sampled Duration        | ${`${Math.round(g.durationSec)}s (${g.sampleCount} ticks)`.padEnd(17)} | ${Math.round(c.durationSec)}s (${c.sampleCount} ticks)`,
      `Avg / Min / Max FPS     | ${`${fmt(g.avgFps)}/${fmt(g.minFps)}/${fmt(g.maxFps)}`.padEnd(17)} | ${fmt(c.avgFps)}/${fmt(c.minFps)}/${fmt(c.maxFps)}`,
      `Avg / Peak procAvg ms   | ${`${fmt(g.avgProcMs, "ms")}/${fmt(g.peakProcMs, "ms")}`.padEnd(17)} | ${fmt(c.avgProcMs, "ms")}/${fmt(c.peakProcMs, "ms")}`,
      `Dropped (Total / min)   | ${`${g.totalDroppedFrames} (${getDropsPerMinute(g)}/m)`.padEnd(17)} | ${c.totalDroppedFrames} (${getDropsPerMinute(c)}/m)`,
      `Drop Bursts / Stalls    | ${`${g.dropBurstEvents} / ${g.stallEvents}`.padEnd(17)} | ${c.dropBurstEvents} / ${c.stallEvents}`,
      `Slowdowns / rAF Stalls  | ${`${g.slowdownEvents} / ${g.rafStallEvents}`.padEnd(17)} | ${c.slowdownEvents} / ${c.rafStallEvents}`,
      `Avg GPU% / Avg CPU%     | ${`${fmt(g.avgGpuUtilPct, "%")} / ${fmt(g.avgCpuUtilPct, "%")}`.padEnd(17)} | ${fmt(c.avgGpuUtilPct, "%")} / ${fmt(c.avgCpuUtilPct, "%")}`,
      ``,
      `Source FPS: ${fmt(this.detectedSourceFps, "fps")} | captureStream Reported: ${fmt(this.captureReportedFps, "fps")}`,
      this.fpsMismatchNote ? `FPS Note: ${this.fpsMismatchNote}` : "",
      this.events.length > 0 ? `` : "",
      this.events.length > 0 ? `Recent Switch Events:` : "",
      ...this.events
        .slice(-8)
        .reverse()
        .map(
          (e) =>
            `  [${new Date(e.timestamp).toLocaleTimeString()}] ${e.from.toUpperCase()} -> ${e.to.toUpperCase()} (${e.trigger}): ${e.reason}`,
        ),
    ];
    return lines.filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== "")).join("\n");
  }
}

export const decoderSwitchEngine = new DecoderSwitchEngine();
