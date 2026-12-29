import { trackLongJob } from "./services/longJobTracker";
import { safeLocalStorage } from "./utils";
import { isTauriEnvironment } from "./tauriWindowUtils";

export type HardwareAccelerationMode = "auto" | "hardware" | "software";

export type TargetFrameRatePreset =
  | "match-monitor"
  | "source"
  | "60"
  | "90"
  | "120"
  | "144"
  | "240"
  | "custom";

export type RuntimeEnvironmentType =
  | "windows-desktop"
  | "desktop-other"
  | "web-browser";

export type GpuVendorType =
  | "nvidia"
  | "amd"
  | "intel"
  | "apple"
  | "software"
  | "unknown";

export type GpuPowerProfile = "balanced" | "ultra-gpu";

export type LiquidFlowMethod = "fast" | "rife";

export type NativeFullscreenBypassMode = "off" | "neutral" | "always";

export type WebView2CompositorPreset = "win10-auto" | "native-dcomp" | "compat-no-dcomp";

export interface VideoPerformanceSettings {
  hardwareAccelerationMode: HardwareAccelerationMode;
  targetFrameRatePreset: TargetFrameRatePreset;
  customTargetFps: number;
  prioritizeFullscreenPlayback: boolean;
  lowLatencyWebGL: boolean;
  nativeFullscreenBypassMode: NativeFullscreenBypassMode;
  webview2CompositorPreset: WebView2CompositorPreset;
  gpuPowerProfile: GpuPowerProfile;
  liquidFlowEnabled: boolean;
  liquidFlowMethod: LiquidFlowMethod;
  liquidFlowGpuIndex: number;
  showRealFps: boolean;
  fullScreenKeepAwake: boolean;
}

export interface CodecHwCapability {
  codec: string;
  codecId: string;
  webcodecsHardware: boolean | null;
  mediaCapSupported: boolean | null;
  mediaCapSmooth: boolean | null;
  mediaCapPowerEfficient: boolean | null;
}

export interface PipelineInterpolationSupport {
  supported: boolean;
  activeMode: "native-source" | "display-paced-native" | "hardware-interpolated";
  statusLabel: string;
  fallbackReason: string | null;
}

export interface DesktopNativeProbeResult {
  os: string;
  webview2ArgsApplied: string | null;
  persistedGpuMode: string | null;
  persistedWebview2Preset?: string | null;
  webview2PresetEffective?: string | null;
  windowsBuildNumber?: number | null;
  ffmpegSidecarAvailable: boolean;
  ffmpegHwAccels: string[];
  recommendedRestartMode: string | null;
}

export interface OsPowerThrottlingProbe {
  supported: boolean;
  acLineStatus: string | null;
  batteryFlag: string | null;
  batteryLifePercent: number | null;
  systemStatusSaver: boolean | null;
  activePowerScheme: string | null;
  windowsBuildNumber: number | null;
  priorityClass: string;
  ecoQosDisabled: boolean;
  displayWakeLock: boolean;
}

export interface EnvironmentPerformanceCapabilities {
  environment: RuntimeEnvironmentType;
  environmentLabel: string;
  isDesktopTauri: boolean;
  isWindows: boolean;
  desktopOverridesAllowed: boolean;
  gpuVendor: GpuVendorType;
  gpuVendorLabel: string;
  gpuRenderer: string;
  gpuCleanName: string;
  isCapableDiscreteGpu: boolean;
  gpuUnmaskedVendor: string;
  webglVersion: "WebGL2" | "WebGL1" | "None";
  isSoftwareRenderer: boolean;
  hwAccelEffectiveStatus: string;
  displayRefreshRateHz: number | null;
  codecCapabilities: CodecHwCapability[];
  ffmpegSidecarAvailable: boolean;
  ffmpegHwAccels: string[];
  webview2GpuArgsApplied: string | null;
  persistedWebview2Preset: WebView2CompositorPreset | null;
  webview2PresetEffective: string | null;
  windowsBuildNumber: number | null;
  requiresRestartForHwChange: boolean;
  requiresRestartForCompositorChange: boolean;
  interpolationSupport: PipelineInterpolationSupport;
  detectedAt: number;
}

export interface InterpolationProgressEvent {
  sourcePath?: string;
  targetFps?: number;
  sourceFps?: number;
  durationSec?: number;
  percent?: number;
  progress?: number;
  framesDone?: number;
  framesTotal?: number;
  genFps?: number;
  stage?: string;
  label?: string;
  message?: string;
}

export interface LiquidFlowSelfTestResult {
  ok: boolean;
  ffmpegFound: boolean;
  ffmpegPath: string;
  rifeFound: boolean;
  rifePath: string;
  modelDir: string;
  modelFilesOk: boolean;
  vulkanDevice: string;
  hwEncoders: string[];
  synthFps: number;
  elapsedMs: number;
  summary: string;
  logs: string[];
}

export interface ClearLiquidFlowCacheResult {
  ok: boolean;
  message: string;
  deletedFiles?: number;
  freedBytes?: number;
  skippedActive?: number;
  cacheDir?: string;
}

export interface LiquidFlowCacheStats {
  cacheDir: string;
  defaultCacheDir: string;
  isCustomDir: boolean;
  rifeVideosDir?: string;
  rifeVideosBytes?: number;
  rifeVideosCount?: number;
  usedBytes: number;
  activeBytes: number;
  clearableBytes: number;
  fileCount: number;
  activeWorkDirs: number;
  freeBytes: number | null;
  totalBytes: number | null;
  hasActiveJob: boolean;
}

export interface RifeExportProgressEvent {
  sourcePath?: string;
  outputPath?: string;
  targetFps?: number;
  sourceFps?: number;
  durationSec?: number;
  stage?: string;
  percent?: number;
  framesDone?: number;
  framesTotal?: number;
  genFps?: number;
  message?: string;
}

export interface RifeExportResult {
  outputPath: string;
  sourceFps: number;
  targetFps: number;
  framesGenerated: number;
  encoderUsed: string;
  elapsedMs: number;
  reusedCache: boolean;
}

export interface VideoFileProbeInfo {
  durationSec: number;
  sourceFps: number;
  fileSizeBytes: number;
}

export interface LiquidFlowDiagnosticSnapshot {
  playbackState: string;
  activeMethod: LiquidFlowMethod;
  activeClipName: string | null;
  targetFps: number | null;
  appliedHz: number | null;
  fastFlowActive: boolean;
  fastFlowOutputFps: number | null;
  fastFlowSourceFps: number | null;
  fallbackReason: string | null;
  rifeJobStage: string | null;
  rifeJobPercent: number | null;
  exportStatus: string;
  lastExportPath: string | null;
  lastExportError: string | null;
  updatedAt: number;
}

export const PERFORMANCE_SETTINGS_STORAGE_KEY = "stitch_dvr_performance_settings";
export const LEGACY_HW_ACCEL_STORAGE_KEY = "stitch_dvr_hw_acceleration";
export const LIQUIDFLOW_ONBOARDED_STORAGE_KEY = "stitchdvr_liquidflow_onboarded";
export const LIQUIDFLOW_ENABLED_STORAGE_KEY = "stitchdvr_liquidflow_enabled";
export const LIQUIDFLOW_METHOD_STORAGE_KEY = "stitchdvr_liquidflow_method";
export const SHOW_REAL_FPS_STORAGE_KEY = "stitchdvr_show_real_fps";
export const DETECTED_REFRESH_HZ_STORAGE_KEY = "stitchdvr_detected_refresh_hz";
export const PERFORMANCE_SETTINGS_EVENT = "stitch-performance-settings-changed";
export const PERFORMANCE_CAPABILITIES_EVENT = "stitch-performance-capabilities-changed";

export const MIN_CUSTOM_FPS = 24;
export const MAX_CUSTOM_FPS = 240;
export const STANDARD_MONITOR_REFRESH_RATES = [60, 75, 100, 120, 144, 165, 240] as const;

export const DEFAULT_PERFORMANCE_SETTINGS: VideoPerformanceSettings = {
  hardwareAccelerationMode: "auto",
  targetFrameRatePreset: "match-monitor",
  customTargetFps: 120,
  prioritizeFullscreenPlayback: true,
  lowLatencyWebGL: true,
  nativeFullscreenBypassMode: "neutral",
  webview2CompositorPreset: "win10-auto",
  gpuPowerProfile: "ultra-gpu",
  liquidFlowEnabled: false,
  liquidFlowMethod: "fast",
  liquidFlowGpuIndex: 0,
  showRealFps: false,
  fullScreenKeepAwake: true,
};

export const TARGET_FPS_PRESETS: Array<{
  value: TargetFrameRatePreset;
  label: string;
  fps: number | null;
  shortDesc: string;
}> = [
  {
    value: "match-monitor",
    label: "Match Monitor",
    fps: null,
    shortDesc: "Automatically synchronize LiquidFlow to your detected display refresh rate (60 to 240Hz)",
  },
  {
    value: "source",
    label: "Source (Native)",
    fps: null,
    shortDesc: "Lock render pacing 1:1 to decoded video frames without frame synthesis",
  },
  {
    value: "60",
    label: "60 FPS",
    fps: 60,
    shortDesc: "Standard smooth 60 Hz display cadence",
  },
  {
    value: "90",
    label: "90 FPS",
    fps: 90,
    shortDesc: "Elevated frame pacing for 90+ Hz panels",
  },
  {
    value: "120",
    label: "120 FPS",
    fps: 120,
    shortDesc: "High refresh synthesis target for 120 Hz monitors / GPUs",
  },
  {
    value: "144",
    label: "144 FPS",
    fps: 144,
    shortDesc: "High-demand 144 Hz gaming display target",
  },
  {
    value: "240",
    label: "240 FPS",
    fps: 240,
    shortDesc: "Maximum 240 Hz optical-flow synthesis target",
  },
  {
    value: "custom",
    label: "Custom",
    fps: null,
    shortDesc: `Custom frame rate (${MIN_CUSTOM_FPS} to ${MAX_CUSTOM_FPS} FPS)`,
  },
];

export function clampCustomFps(value: unknown, fallback = 120): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  return Math.max(MIN_CUSTOM_FPS, Math.min(MAX_CUSTOM_FPS, rounded));
}

export function clampGpuIndex(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(7, Math.round(num)));
}

export function getStoredDetectedRefreshRateHz(): number | null {
  try {
    const raw = safeLocalStorage.getItem(DETECTED_REFRESH_HZ_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 60 && parsed <= 240) {
      return Math.round(parsed);
    }
  } catch {}
  return null;
}

export function sanitizePerformanceSettings(
  raw: Partial<VideoPerformanceSettings> | null | undefined,
): VideoPerformanceSettings {
  const legacyHw = safeLocalStorage.getItem(LEGACY_HW_ACCEL_STORAGE_KEY);
  const defaultHwMode: HardwareAccelerationMode =
    legacyHw === "false" ? "software" : "auto";

  const storedLiquidFlow = safeLocalStorage.getItem(LIQUIDFLOW_ENABLED_STORAGE_KEY);
  const storedLiquidFlowMethod = safeLocalStorage.getItem(LIQUIDFLOW_METHOD_STORAGE_KEY);
  const storedRealFps = safeLocalStorage.getItem(SHOW_REAL_FPS_STORAGE_KEY);

  const hwMode: HardwareAccelerationMode =
    raw?.hardwareAccelerationMode === "auto" ||
    raw?.hardwareAccelerationMode === "hardware" ||
    raw?.hardwareAccelerationMode === "software"
      ? raw.hardwareAccelerationMode
      : defaultHwMode;

  const validPresets: TargetFrameRatePreset[] = [
    "match-monitor",
    "source",
    "60",
    "90",
    "120",
    "144",
    "240",
    "custom",
  ];
  const preset: TargetFrameRatePreset =
    raw?.targetFrameRatePreset && validPresets.includes(raw.targetFrameRatePreset)
      ? raw.targetFrameRatePreset
      : "match-monitor";

  const method: LiquidFlowMethod =
    raw?.liquidFlowMethod === "fast" || raw?.liquidFlowMethod === "rife"
      ? raw.liquidFlowMethod
      : storedLiquidFlowMethod === "rife"
        ? "rife"
        : "fast";

  const nativeFullscreenBypassMode: NativeFullscreenBypassMode =
    raw?.nativeFullscreenBypassMode === "off" ||
    raw?.nativeFullscreenBypassMode === "neutral" ||
    raw?.nativeFullscreenBypassMode === "always"
      ? raw.nativeFullscreenBypassMode
      : "neutral";

  const webview2CompositorPreset: WebView2CompositorPreset =
    raw?.webview2CompositorPreset === "win10-auto" ||
    raw?.webview2CompositorPreset === "native-dcomp" ||
    raw?.webview2CompositorPreset === "compat-no-dcomp"
      ? raw.webview2CompositorPreset
      : "win10-auto";

  return {
    hardwareAccelerationMode: hwMode,
    targetFrameRatePreset: preset,
    customTargetFps: clampCustomFps(raw?.customTargetFps, 120),
    prioritizeFullscreenPlayback:
      typeof raw?.prioritizeFullscreenPlayback === "boolean"
        ? raw.prioritizeFullscreenPlayback
        : true,
    lowLatencyWebGL:
      typeof raw?.lowLatencyWebGL === "boolean" ? raw.lowLatencyWebGL : true,
    nativeFullscreenBypassMode,
    webview2CompositorPreset,
    gpuPowerProfile:
      raw?.gpuPowerProfile === "balanced" || raw?.gpuPowerProfile === "ultra-gpu"
        ? raw.gpuPowerProfile
        : "ultra-gpu",
    liquidFlowEnabled:
      typeof raw?.liquidFlowEnabled === "boolean"
        ? raw.liquidFlowEnabled
        : storedLiquidFlow === "true",
    liquidFlowMethod: method,
    liquidFlowGpuIndex: clampGpuIndex(raw?.liquidFlowGpuIndex, 0),
    showRealFps:
      typeof raw?.showRealFps === "boolean"
        ? raw.showRealFps
        : storedRealFps === "true",
    fullScreenKeepAwake:
      typeof raw?.fullScreenKeepAwake === "boolean"
        ? raw.fullScreenKeepAwake
        : true,
  };
}

const FS_KEEP_AWAKE_DEFAULT_ON_MIGRATION_KEY =
  "stitch_dvr_fs_keep_awake_default_on_v111";

export function getPerformanceSettings(): VideoPerformanceSettings {
  try {
    const rawStr = safeLocalStorage.getItem(PERFORMANCE_SETTINGS_STORAGE_KEY);
    if (rawStr) {
      const parsed = JSON.parse(rawStr);
      const settings = sanitizePerformanceSettings(parsed);
      // One-time upgrade: Full Screen Keep Awake defaulted to off in v1.1.0 while testing.
      // Now that testing confirmed it prevents fullscreen DWM/WebView2 stalls, enable it
      // once for upgrading installs without overriding future manual opt-outs.
      if (!safeLocalStorage.getItem(FS_KEEP_AWAKE_DEFAULT_ON_MIGRATION_KEY)) {
        safeLocalStorage.setItem(FS_KEEP_AWAKE_DEFAULT_ON_MIGRATION_KEY, "1");
        if (!settings.fullScreenKeepAwake) {
          const migrated = { ...settings, fullScreenKeepAwake: true };
          safeLocalStorage.setItem(
            PERFORMANCE_SETTINGS_STORAGE_KEY,
            JSON.stringify(migrated),
          );
          return migrated;
        }
      }
      return settings;
    }
    if (!safeLocalStorage.getItem(FS_KEEP_AWAKE_DEFAULT_ON_MIGRATION_KEY)) {
      safeLocalStorage.setItem(FS_KEEP_AWAKE_DEFAULT_ON_MIGRATION_KEY, "1");
    }
  } catch {
    // ignore parse failures
  }
  return sanitizePerformanceSettings({});
}

export async function invokeTauriCommand<T = unknown>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<T>(command, args);
  } catch (err) {
    const winInvoke = (typeof window !== "undefined" ? (window as any).__TAURI__?.core?.invoke : null);
    if (typeof winInvoke === "function") {
      return await winInvoke(command, args);
    }
    throw err;
  }
}

export async function listenTauriEvent<T = unknown>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");
    const unlisten = await listen<T>(eventName, (event) => {
      handler(event.payload);
    });
    return unlisten;
  } catch {
    const winListen = typeof window !== "undefined" ? (window as any).__TAURI__?.event?.listen : null;
    if (typeof winListen === "function") {
      const unlisten = await winListen(eventName, (event: { payload: T }) => {
        handler(event.payload);
      });
      return unlisten;
    }
    return () => {};
  }
}

export async function syncDesktopGpuModeToTauri(
  mode: HardwareAccelerationMode,
): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    await invokeTauriCommand("set_desktop_gpu_mode", { mode });
    return true;
  } catch {
    return false;
  }
}

export async function syncWebview2PresetToTauri(
  preset: WebView2CompositorPreset,
): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    await invokeTauriCommand("set_webview2_compositor_preset", { preset });
    return true;
  } catch {
    return false;
  }
}

export interface PlaybackPowerPriorityStatus {
  supported: boolean;
  active: boolean;
  fullscreen: boolean;
  priorityClass: string;
  ecoQosDisabled: boolean;
  displayWakeLock: boolean;
}

let cachedPlaybackPowerStatus: PlaybackPowerPriorityStatus | null = null;
let cachedOsPowerProbe: OsPowerThrottlingProbe | null = null;

export function getCachedPlaybackPowerPriorityStatus(): PlaybackPowerPriorityStatus | null {
  return cachedPlaybackPowerStatus;
}

export function getCachedOsPowerThrottlingProbe(): OsPowerThrottlingProbe | null {
  return cachedOsPowerProbe;
}

const OS_POWER_PROBE_MAX_AGE_MS = 10 * 60 * 1000;
let osPowerProbeStartedAt = -Infinity;

/** Starts powercfg.exe, and the answer is only used in diagnostics reports, so ask rarely. */
export async function refreshOsPowerThrottlingProbe(): Promise<OsPowerThrottlingProbe | null> {
  if (!isTauriEnvironment()) return null;
  const now = performance.now();
  if (now - osPowerProbeStartedAt < OS_POWER_PROBE_MAX_AGE_MS) return cachedOsPowerProbe;
  osPowerProbeStartedAt = now;
  try {
    const probe = await invokeTauriCommand<OsPowerThrottlingProbe>(
      "get_os_power_throttling_probe",
    );
    if (probe && typeof probe === "object") {
      cachedOsPowerProbe = probe;
      return probe;
    }
    return null;
  } catch {
    return null;
  }
}

let powerSyncRunning = false;
let powerSyncNext: { active: boolean; fullscreen: boolean } | null = null;

/** One request at a time and the latest wins, so quick skipping cannot pile up or reorder them. */
export async function syncPlaybackPowerPriorityToTauri(
  active: boolean,
  fullscreen: boolean,
): Promise<void> {
  if (!isTauriEnvironment()) return;
  powerSyncNext = { active, fullscreen };
  if (powerSyncRunning) return;
  powerSyncRunning = true;
  try {
    while (powerSyncNext) {
      const args = powerSyncNext;
      powerSyncNext = null;
      try {
        const status = await invokeTauriCommand<PlaybackPowerPriorityStatus>(
          "set_playback_power_priority",
          args,
        );
        if (status && typeof status === "object") cachedPlaybackPowerStatus = status;
      } catch {
        // Best effort: playback works without the priority boost.
      }
    }
  } finally {
    powerSyncRunning = false;
  }
}

export async function invokeInterpolateClipFps(params: {
  sourcePath: string;
  targetFps: number;
  gpuIndex: number;
}): Promise<string> {
  const clampedFps = clampCustomFps(params.targetFps, 60);
  const clampedGpu = clampGpuIndex(params.gpuIndex, 0);
  const result = await invokeTauriCommand<string>("interpolate_clip_fps", {
    sourcePath: params.sourcePath,
    targetFps: clampedFps,
    gpuIndex: clampedGpu,
  });
  return String(result || "");
}

export async function invokeCancelLiquidFlowJob(): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invokeTauriCommand("cancel_liquidflow_job");
  } catch {
    // ignore
  }
}

export async function verifyRifeVideoFiles(paths: string[]): Promise<string[]> {
  if (!isTauriEnvironment() || paths.length === 0) return [];
  try {
    const res = await invokeTauriCommand<string[]>("verify_rife_video_files", { paths });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function deleteRifeVideoFile(path: string): Promise<boolean> {
  if (!isTauriEnvironment() || !path) return false;
  try {
    return Boolean(await invokeTauriCommand<boolean>("delete_rife_video_file", { path }));
  } catch {
    return false;
  }
}

export async function invokeExportRifeVideo(params: {
  sourcePath: string;
  outputPath?: string | null;
  targetFps: number;
  gpuIndex: number;
}): Promise<RifeExportResult> {
  const clampedFps = clampCustomFps(params.targetFps, 60);
  const clampedGpu = clampGpuIndex(params.gpuIndex, 0);
  return trackLongJob(invokeTauriCommand<RifeExportResult>("export_rife_video", {
    sourcePath: params.sourcePath,
    outputPath: params.outputPath && params.outputPath.trim() ? params.outputPath.trim() : null,
    targetFps: clampedFps,
    gpuIndex: clampedGpu,
  }));
}

export async function invokeCancelRifeExportJob(): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invokeTauriCommand("cancel_rife_export_job");
  } catch {
    // ignore
  }
}

export async function pickRifeSavePath(params?: {
  defaultDir?: string | null;
  defaultName?: string | null;
}): Promise<string | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const res = await invokeTauriCommand<string | null>("pick_rife_save_path", {
      defaultDir: params?.defaultDir || null,
      defaultName: params?.defaultName || null,
    });
    return res ? String(res) : null;
  } catch {
    return null;
  }
}

export async function pickRifeSourceVideo(defaultDir?: string | null): Promise<string | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const res = await invokeTauriCommand<string | null>("pick_rife_source_video", {
      defaultDir: defaultDir || null,
    });
    return res ? String(res) : null;
  } catch {
    return null;
  }
}

export async function pickRifeOutputFolder(defaultDir?: string | null): Promise<string | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const res = await invokeTauriCommand<string | null>("pick_rife_output_folder", {
      defaultDir: defaultDir || null,
    });
    return res ? String(res) : null;
  } catch {
    return null;
  }
}

export async function probeVideoFileInfo(sourcePath: string): Promise<VideoFileProbeInfo | null> {
  if (!isTauriEnvironment() || !sourcePath.trim()) return null;
  try {
    return await invokeTauriCommand<VideoFileProbeInfo>("probe_video_file_info", {
      sourcePath: sourcePath.trim(),
    });
  } catch {
    return null;
  }
}

export async function revealInFileExplorer(path: string): Promise<boolean> {
  if (!isTauriEnvironment() || !path) return false;
  try {
    await invokeTauriCommand("reveal_in_file_explorer", { path });
    return true;
  } catch {
    return false;
  }
}

let liquidFlowDiagSnapshot: LiquidFlowDiagnosticSnapshot = {
  playbackState: "Idle",
  activeMethod: getPerformanceSettings().liquidFlowMethod,
  activeClipName: null,
  targetFps: null,
  appliedHz: null,
  fastFlowActive: false,
  fastFlowOutputFps: null,
  fastFlowSourceFps: null,
  fallbackReason: null,
  rifeJobStage: null,
  rifeJobPercent: null,
  exportStatus: "None",
  lastExportPath: null,
  lastExportError: null,
  updatedAt: 0,
};

export function updateLiquidFlowDiagnosticState(
  partial: Partial<LiquidFlowDiagnosticSnapshot>,
): void {
  liquidFlowDiagSnapshot = {
    ...liquidFlowDiagSnapshot,
    ...partial,
    updatedAt: Date.now(),
  };
}

export function getLiquidFlowDiagnosticSnapshot(): LiquidFlowDiagnosticSnapshot {
  return { ...liquidFlowDiagSnapshot };
}

export async function runLiquidFlowSelfTest(
  gpuIndex: number,
): Promise<LiquidFlowSelfTestResult> {
  if (!isTauriEnvironment()) {
    return {
      ok: false,
      ffmpegFound: false,
      ffmpegPath: "Browser mode",
      rifeFound: false,
      rifePath: "Browser mode",
      modelDir: "Unavailable",
      modelFilesOk: false,
      vulkanDevice: "Browser Web Build",
      hwEncoders: [],
      synthFps: 0,
      elapsedMs: 0,
      summary: "Self-test requires the StitchDVR Windows Desktop App.",
      logs: ["Not running in Tauri desktop environment."],
    };
  }
  const clampedGpu = clampGpuIndex(gpuIndex, 0);
  return invokeTauriCommand<LiquidFlowSelfTestResult>("run_liquidflow_self_test", {
    gpuIndex: clampedGpu,
  });
}

export async function getLiquidFlowCacheStats(): Promise<LiquidFlowCacheStats | null> {
  if (!isTauriEnvironment()) return null;
  try {
    return await invokeTauriCommand<LiquidFlowCacheStats>("get_liquidflow_cache_stats");
  } catch {
    return null;
  }
}

export async function setLiquidFlowCacheDir(
  cacheDir: string | null,
): Promise<LiquidFlowCacheStats> {
  if (!isTauriEnvironment()) {
    throw new Error("RIFE cache folder settings are only available in the StitchDVR Desktop App.");
  }
  const stats = await invokeTauriCommand<LiquidFlowCacheStats>("set_liquidflow_cache_dir", {
    cacheDir: cacheDir && cacheDir.trim() ? cacheDir.trim() : null,
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("stitch-liquidflow-cache-changed", { detail: stats }));
  }
  return stats;
}

export async function pickLiquidFlowCacheFolder(
  defaultDir?: string | null,
): Promise<string | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const res = await invokeTauriCommand<string | null>("pick_liquidflow_cache_folder", {
      defaultDir: defaultDir && defaultDir.trim() ? defaultDir.trim() : null,
    });
    return res ? String(res) : null;
  } catch {
    return null;
  }
}

export async function clearLiquidFlowCache(): Promise<ClearLiquidFlowCacheResult> {
  if (!isTauriEnvironment()) {
    return {
      ok: false,
      message: "LiquidFlow disk cache is only stored in the StitchDVR Desktop App.",
    };
  }
  try {
    const res = await invokeTauriCommand<
      | string
      | {
          deletedFiles?: number;
          freedBytes?: number;
          skippedActive?: number;
          cacheDir?: string;
        }
      | null
    >("clear_interpolated_cache");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("stitch-liquidflow-cache-cleared"));
    }
    if (typeof res === "string") {
      return { ok: true, message: res || "LiquidFlow disk cache cleared." };
    }
    const deleted = typeof res?.deletedFiles === "number" ? res.deletedFiles : 0;
    const freedBytes = typeof res?.freedBytes === "number" ? res.freedBytes : 0;
    const skippedActive = typeof res?.skippedActive === "number" ? res.skippedActive : 0;
    const freedLabel =
      freedBytes >= 1024 * 1024 * 1024
        ? `${(freedBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
        : `${(freedBytes / (1024 * 1024)).toFixed(1)} MB`;

    let message = "LiquidFlow disk cache is already clean (0 B used).";
    if (deleted > 0 && skippedActive > 0) {
      message = `Cleared ${deleted} cache file${deleted === 1 ? "" : "s"} (${freedLabel} freed) · preserved ${skippedActive} active export item${skippedActive === 1 ? "" : "s"}.`;
    } else if (deleted > 0) {
      message = `Cleared ${deleted} cache file${deleted === 1 ? "" : "s"} (${freedLabel} freed).`;
    } else if (skippedActive > 0) {
      message = `Preserved ${skippedActive} active export item${skippedActive === 1 ? "" : "s"} in use (0 inactive files removed).`;
    }

    return {
      ok: true,
      deletedFiles: deleted,
      freedBytes,
      skippedActive,
      cacheDir: res?.cacheDir,
      message,
    };
  } catch (err: any) {
    return {
      ok: false,
      message: err?.message || String(err) || "Failed to clear LiquidFlow cache.",
    };
  }
}

export function savePerformanceSettings(
  partial: Partial<VideoPerformanceSettings>,
): VideoPerformanceSettings {
  const current = getPerformanceSettings();
  const next = sanitizePerformanceSettings({ ...current, ...partial });

  safeLocalStorage.setItem(PERFORMANCE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  safeLocalStorage.setItem(
    LEGACY_HW_ACCEL_STORAGE_KEY,
    next.hardwareAccelerationMode !== "software" ? "true" : "false",
  );
  safeLocalStorage.setItem(LIQUIDFLOW_ENABLED_STORAGE_KEY, String(next.liquidFlowEnabled));
  safeLocalStorage.setItem(LIQUIDFLOW_METHOD_STORAGE_KEY, next.liquidFlowMethod);
  safeLocalStorage.setItem(SHOW_REAL_FPS_STORAGE_KEY, String(next.showRealFps));

  if (next.hardwareAccelerationMode !== current.hardwareAccelerationMode) {
    void syncDesktopGpuModeToTauri(next.hardwareAccelerationMode);
  }
  if (next.webview2CompositorPreset !== current.webview2CompositorPreset) {
    void syncWebview2PresetToTauri(next.webview2CompositorPreset);
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(PERFORMANCE_SETTINGS_EVENT, { detail: next }),
    );
  }
  return next;
}

export function resetPerformanceSettings(): VideoPerformanceSettings {
  safeLocalStorage.removeItem(PERFORMANCE_SETTINGS_STORAGE_KEY);
  safeLocalStorage.setItem(LEGACY_HW_ACCEL_STORAGE_KEY, "true");
  safeLocalStorage.setItem(LIQUIDFLOW_ENABLED_STORAGE_KEY, "false");
  safeLocalStorage.setItem(LIQUIDFLOW_METHOD_STORAGE_KEY, "fast");
  safeLocalStorage.setItem(SHOW_REAL_FPS_STORAGE_KEY, "false");
  const next = { ...DEFAULT_PERFORMANCE_SETTINGS };
  void syncDesktopGpuModeToTauri(next.hardwareAccelerationMode);
  void syncWebview2PresetToTauri(next.webview2CompositorPreset);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(PERFORMANCE_SETTINGS_EVENT, { detail: next }),
    );
  }
  return next;
}

export function getEffectiveTargetFps(
  settings: VideoPerformanceSettings,
  desktopOverridesAllowed: boolean,
  detectedRefreshRateHz?: number | null,
): number | null {
  if (!desktopOverridesAllowed && !settings.liquidFlowEnabled) return null;
  if (settings.targetFrameRatePreset === "source") return null;
  if (settings.targetFrameRatePreset === "match-monitor") {
    const hz = detectedRefreshRateHz ?? getStoredDetectedRefreshRateHz() ?? 60;
    return Math.max(60, Math.min(240, Math.round(hz)));
  }
  if (settings.targetFrameRatePreset === "custom") {
    return clampCustomFps(settings.customTargetFps, 120);
  }
  const parsed = Number(settings.targetFrameRatePreset);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(MAX_CUSTOM_FPS, parsed) : null;
}

export function getTargetFpsLabel(
  settings: VideoPerformanceSettings,
  desktopOverridesAllowed: boolean,
  detectedRefreshRateHz?: number | null,
): string {
  if (!desktopOverridesAllowed) return "Browser-Managed (Native)";
  if (settings.targetFrameRatePreset === "source") return "Source (Native)";
  if (settings.targetFrameRatePreset === "match-monitor") {
    const hz = detectedRefreshRateHz ?? getStoredDetectedRefreshRateHz() ?? 60;
    return `Match Monitor (${Math.max(60, Math.min(240, Math.round(hz)))}Hz)`;
  }
  if (settings.targetFrameRatePreset === "custom") {
    return `Custom (${clampCustomFps(settings.customTargetFps, 120)} FPS)`;
  }
  return `${settings.targetFrameRatePreset} FPS`;
}

export function detectRuntimeEnvironment(): {
  environment: RuntimeEnvironmentType;
  environmentLabel: string;
  isDesktopTauri: boolean;
  isWindows: boolean;
  desktopOverridesAllowed: boolean;
} {
  const isDesktopTauri = isTauriEnvironment();
  let isWindows = false;

  if (typeof navigator !== "undefined") {
    const uaDataPlatform = (navigator as any)?.userAgentData?.platform || "";
    const platform = navigator.platform || "";
    const ua = navigator.userAgent || "";
    isWindows =
      /win/i.test(String(uaDataPlatform)) ||
      /win/i.test(platform) ||
      /windows/i.test(ua);
  }

  if (isDesktopTauri && isWindows) {
    return {
      environment: "windows-desktop",
      environmentLabel: "Windows Desktop (.exe / WebView2)",
      isDesktopTauri: true,
      isWindows: true,
      desktopOverridesAllowed: true,
    };
  }

  if (isDesktopTauri) {
    return {
      environment: "desktop-other",
      environmentLabel: "Desktop App (Non-Windows)",
      isDesktopTauri: true,
      isWindows: false,
      desktopOverridesAllowed: false,
    };
  }

  return {
    environment: "web-browser",
    environmentLabel: isWindows
      ? "Browser Web Build (Windows)"
      : "Browser Web Build",
    isDesktopTauri: false,
    isWindows,
    desktopOverridesAllowed: false,
  };
}

function classifyGpuRenderer(
  renderer: string,
  vendor: string,
): { gpuVendor: GpuVendorType; gpuVendorLabel: string; isSoftwareRenderer: boolean } {
  const hay = `${renderer} ${vendor}`.toLowerCase();

  const isSoftware =
    /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render driver|angle \(.*,.*software|gdi generic/.test(
      hay,
    );
  if (isSoftware) {
    return {
      gpuVendor: "software",
      gpuVendorLabel: "Software Rasterizer",
      isSoftwareRenderer: true,
    };
  }

  if (/nvidia|geforce|rtx|gtx|quadro|tesla|nvenc|nvdec/.test(hay)) {
    return {
      gpuVendor: "nvidia",
      gpuVendorLabel: "NVIDIA GeForce / RTX",
      isSoftwareRenderer: false,
    };
  }

  if (/amd|radeon|rx |rdna|vega|ryzen.*graphics|ati /.test(hay)) {
    return {
      gpuVendor: "amd",
      gpuVendorLabel: "AMD Radeon",
      isSoftwareRenderer: false,
    };
  }

  if (/intel|arc|uhd graphics|iris|hd graphics/.test(hay)) {
    return {
      gpuVendor: "intel",
      gpuVendorLabel: "Intel Graphics / Arc",
      isSoftwareRenderer: false,
    };
  }

  if (/apple|m1|m2|m3|m4/.test(hay)) {
    return {
      gpuVendor: "apple",
      gpuVendorLabel: "Apple Silicon GPU",
      isSoftwareRenderer: false,
    };
  }

  return {
    gpuVendor: "unknown",
    gpuVendorLabel: renderer ? "Hardware GPU" : "Unknown GPU",
    isSoftwareRenderer: false,
  };
}

export function extractCleanGpuModel(rawRenderer: string): string {
  if (!rawRenderer) return "";
  let s = rawRenderer.trim();

  // Unwrap ANGLE (Vendor, Renderer, Backend)
  const angleMatch = s.match(/^ANGLE\s*\((.+)\)$/i);
  if (angleMatch) {
    const parts = angleMatch[1]
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    const gpuPart =
      parts.find(
        (p) =>
          !/^(nvidia|amd|intel|ati|apple|google|microsoft)$/i.test(p) &&
          !/(direct3d|opengl|vulkan|metal|d3d11|vs_|ps_)/i.test(p),
      ) ||
      parts[1] ||
      parts[0] ||
      s;
    s = gpuPart;
  }

  // Strip Direct3D / Shader Model / PCI IDs / RAM suffixes
  s = s
    .replace(/\bDirect3D\d*\b.*$/i, "")
    .replace(/\bvs_\d+_\d+\b.*$/i, "")
    .replace(/\bps_\d+_\d+\b.*$/i, "")
    .replace(/\bOpenGL\s+Engine\b/i, "")
    .replace(/\bVulkan\b/i, "")
    .replace(/\bPCIe\/SSE2\b/gi, "")
    .replace(/\(0x[0-9a-fA-F]+\)/g, "")
    .replace(/\bSeries\b/gi, "")
    .replace(/\/PCIe\/.*$/i, "")
    .replace(/\(R\)|\(TM\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  // Extract well-known discrete GPU names cleanly
  const rtxMatch = s.match(/((?:NVIDIA\s+)?(?:GeForce\s+)?(?:RTX|GTX)\s+\d{3,4}(?:\s+(?:Ti|SUPER|Ada|Laptop GPU))*)/i);
  if (rtxMatch) return rtxMatch[1].replace(/\s+/g, " ").trim();

  const rxMatch = s.match(/((?:AMD\s+)?(?:Radeon\s+)?RX\s+\d{4}(?:\s+(?:XT|XTX|GRE|M))*)/i);
  if (rxMatch) return rxMatch[1].replace(/\s+/g, " ").trim();

  const arcMatch = s.match(/((?:Intel\s+)?Arc\s+[AB]\d{3,4}(?:\s+M)?)/i);
  if (arcMatch) return arcMatch[1].replace(/\s+/g, " ").trim();

  const appleMatch = s.match(/(Apple\s+M\d+(?:\s+(?:Pro|Max|Ultra))?)/i);
  if (appleMatch) return appleMatch[1].replace(/\s+/g, " ").trim();

  return s.replace(/^[,.\-\s]+|[,.\-\s]+$/g, "");
}

export function evaluateDiscreteGpuCapability(
  cleanModel: string,
  rawRenderer: string,
  vendor: string,
): { isCapableDiscreteGpu: boolean; cleanGpuName: string } {
  const hay = `${cleanModel} ${rawRenderer} ${vendor}`.toLowerCase();
  const display = cleanModel || rawRenderer || "Detected GPU";

  // Hard reject software rasterizers and basic integrated graphics
  if (
    /intel.*uhd|intel.*hd graphics|intel.*iris|microsoft basic render|swiftshader|llvmpipe|softpipe|gdi generic|mesa|webgl.*disabled|probe failed|unavailable/.test(
      hay,
    )
  ) {
    return { isCapableDiscreteGpu: false, cleanGpuName: display };
  }

  // NVIDIA GTX 16-series (1650/1660) or RTX 20/30/40/50-series / Titan RTX
  const isCapableNvidia =
    /\bgtx\s*16\d{2}\b/.test(hay) ||
    /\brtx\s*[2345]\d{3}\b/.test(hay) ||
    /\brtx\s*(pro|ada|[2-9]\d{3})\b/.test(hay) ||
    /\btitan\s*rtx\b/.test(hay);

  // AMD Radeon RX 5000 / 6000 / 7000 / 8000 series
  const isCapableAmd = /\brx\s*[5678]\d{3}\b/.test(hay);

  // Intel Arc A/B series
  const isCapableIntelArc = /\barc\s*[ab]\d{3}\b/.test(hay);

  // Apple Silicon M-series
  const isCapableApple = /\bapple\s*m[1-9]\b/.test(hay);

  return {
    isCapableDiscreteGpu:
      isCapableNvidia || isCapableAmd || isCapableIntelArc || isCapableApple,
    cleanGpuName: display,
  };
}

export function probeWebGLCapabilities(): {
  webglVersion: "WebGL2" | "WebGL1" | "None";
  gpuRenderer: string;
  gpuCleanName: string;
  isCapableDiscreteGpu: boolean;
  gpuUnmaskedVendor: string;
  gpuVendor: GpuVendorType;
  gpuVendorLabel: string;
  isSoftwareRenderer: boolean;
} {
  if (typeof document === "undefined") {
    return {
      webglVersion: "None",
      gpuRenderer: "Unavailable",
      gpuCleanName: "Unavailable",
      isCapableDiscreteGpu: false,
      gpuUnmaskedVendor: "Unavailable",
      gpuVendor: "unknown",
      gpuVendorLabel: "Unknown",
      isSoftwareRenderer: false,
    };
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const attrs: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: false,
    };

    let webglVersion: "WebGL2" | "WebGL1" | "None" = "None";
    let gl: WebGLRenderingContext | null = canvas.getContext(
      "webgl2",
      attrs,
    ) as WebGLRenderingContext | null;
    if (gl) {
      webglVersion = "WebGL2";
    } else {
      gl = canvas.getContext("webgl", attrs) as WebGLRenderingContext | null;
      if (gl) webglVersion = "WebGL1";
    }

    if (!gl) {
      return {
        webglVersion: "None",
        gpuRenderer: "WebGL Context Unavailable",
        gpuCleanName: "WebGL Context Unavailable",
        isCapableDiscreteGpu: false,
        gpuUnmaskedVendor: "None",
        gpuVendor: "software",
        gpuVendorLabel: "Software / WebGL Disabled",
        isSoftwareRenderer: true,
      };
    }

    let renderer = String(gl.getParameter(gl.RENDERER) || "WebGL Renderer");
    let unmaskedVendor = String(gl.getParameter(gl.VENDOR) || "WebGL Vendor");
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      const unmaskedR = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      const unmaskedV = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
      if (unmaskedR) renderer = String(unmaskedR);
      if (unmaskedV) unmaskedVendor = String(unmaskedV);
    }

    const loseExt = gl.getExtension("WEBGL_lose_context");
    if (loseExt) {
      loseExt.loseContext();
    }

    const classified = classifyGpuRenderer(renderer, unmaskedVendor);
    const gpuCleanName = extractCleanGpuModel(renderer);
    const discreteGate = evaluateDiscreteGpuCapability(
      gpuCleanName,
      renderer,
      unmaskedVendor,
    );
    return {
      webglVersion,
      gpuRenderer: renderer,
      gpuCleanName: discreteGate.cleanGpuName,
      isCapableDiscreteGpu: !classified.isSoftwareRenderer && discreteGate.isCapableDiscreteGpu,
      gpuUnmaskedVendor: unmaskedVendor,
      ...classified,
    };
  } catch {
    return {
      webglVersion: "None",
      gpuRenderer: "Probe Failed",
      gpuCleanName: "Probe Failed",
      isCapableDiscreteGpu: false,
      gpuUnmaskedVendor: "Unknown",
      gpuVendor: "unknown",
      gpuVendorLabel: "Unknown GPU",
      isSoftwareRenderer: false,
    };
  }
}

export async function measureDisplayRefreshRateHz(
  sampleCount = 25,
): Promise<number | null> {
  if (
    typeof window === "undefined" ||
    typeof requestAnimationFrame === "undefined" ||
    document.visibilityState === "hidden"
  ) {
    return null;
  }

  return new Promise<number | null>((resolve) => {
    const timestamps: number[] = [];
    let rafId = 0;
    const timeoutId = window.setTimeout(() => {
      cancelAnimationFrame(rafId);
      resolve(null);
    }, 1200);

    const step = (ts: number) => {
      timestamps.push(ts);
      if (timestamps.length >= sampleCount) {
        window.clearTimeout(timeoutId);
        const deltas: number[] = [];
        for (let i = 1; i < timestamps.length; i++) {
          const dt = timestamps[i] - timestamps[i - 1];
          if (dt > 1 && dt < 100) {
            deltas.push(dt);
          }
        }
        if (deltas.length < 6) {
          resolve(null);
          return;
        }
        deltas.sort((a, b) => a - b);
        const medianDt = deltas[Math.floor(deltas.length / 2)];
        const rawHz = 1000 / medianDt;
        const clampedRawHz = Math.max(60, Math.min(240, rawHz));
        let nearestStd: number = STANDARD_MONITOR_REFRESH_RATES[0];
        let minDiff = Infinity;
        for (const std of STANDARD_MONITOR_REFRESH_RATES) {
          const diff = Math.abs(clampedRawHz - std);
          if (diff < minDiff) {
            minDiff = diff;
            nearestStd = std;
          }
        }
        const snapped = Math.max(60, Math.min(240, nearestStd));
        safeLocalStorage.setItem(DETECTED_REFRESH_HZ_STORAGE_KEY, String(snapped));
        resolve(snapped);
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  });
}

export async function probeCodecCapabilities(): Promise<CodecHwCapability[]> {
  const codecSpecs = [
    {
      codec: "H.264 / AVC",
      codecId: "avc1.64002a",
      mime: 'video/mp4; codecs="avc1.64002a"',
    },
    {
      codec: "H.265 / HEVC",
      codecId: "hvc1.1.6.L150.90",
      mime: 'video/mp4; codecs="hvc1.1.6.L150.90"',
    },
    {
      codec: "VP9",
      codecId: "vp09.00.41.08",
      mime: 'video/webm; codecs="vp09.00.41.08"',
    },
    {
      codec: "AV1",
      codecId: "av01.0.08M.08",
      mime: 'video/mp4; codecs="av01.0.08M.08"',
    },
  ];

  const hasVideoDecoder =
    typeof window !== "undefined" &&
    typeof (window as any).VideoDecoder?.isConfigSupported === "function";
  const hasMediaCaps =
    typeof navigator !== "undefined" &&
    typeof navigator.mediaCapabilities?.decodingInfo === "function";

  return Promise.all(
    codecSpecs.map(async (spec) => {
      let webcodecsHardware: boolean | null = null;
      let mediaCapSupported: boolean | null = null;
      let mediaCapSmooth: boolean | null = null;
      let mediaCapPowerEfficient: boolean | null = null;

      if (hasVideoDecoder) {
        try {
          const res = await (window as any).VideoDecoder.isConfigSupported({
            codec: spec.codecId,
            codedWidth: 1920,
            codedHeight: 1080,
            hardwareAcceleration: "prefer-hardware",
          });
          webcodecsHardware = Boolean(res?.supported);
        } catch {
          webcodecsHardware = false;
        }
      }

      if (hasMediaCaps) {
        try {
          const info = await navigator.mediaCapabilities.decodingInfo({
            type: "file",
            video: {
              contentType: spec.mime,
              width: 3840,
              height: 2160,
              bitrate: 25_000_000,
              framerate: 60,
            },
          });
          mediaCapSupported = Boolean(info.supported);
          mediaCapSmooth = Boolean(info.smooth);
          mediaCapPowerEfficient = Boolean(info.powerEfficient);
        } catch {
          // leave null if codec mime rejected
        }
      }

      return {
        codec: spec.codec,
        codecId: spec.codecId,
        webcodecsHardware,
        mediaCapSupported,
        mediaCapSmooth,
        mediaCapPowerEfficient,
      };
    }),
  );
}

export function evaluateInterpolationSupport(
  settings: VideoPerformanceSettings,
  desktopOverridesAllowed: boolean,
  ffmpegHwAccels: string[],
  detectedRefreshRateHz?: number | null,
  ffmpegSidecarAvailable?: boolean,
): PipelineInterpolationSupport {
  const effectiveTargetFps = getEffectiveTargetFps(
    settings,
    desktopOverridesAllowed,
    detectedRefreshRateHz,
  );

  if (!desktopOverridesAllowed && !isTauriEnvironment()) {
    return {
      supported: false,
      activeMode: "native-source",
      statusLabel: "Browser-Managed Native Pacing",
      fallbackReason:
        "LiquidFlow requires the StitchDVR Desktop App for local Vulkan GPU acceleration.",
    };
  }

  if (!settings.liquidFlowEnabled) {
    if (effectiveTargetFps === null) {
      return {
        supported: true,
        activeMode: "native-source",
        statusLabel: "Source (Native): 1:1 Decoded Frame Sync",
        fallbackReason: null,
      };
    }
    return {
      supported: false,
      activeMode: "display-paced-native",
      statusLabel: `Display-Paced Native (${effectiveTargetFps} FPS target, LiquidFlow Off)`,
      fallbackReason:
        "Enable LiquidFlow above to synthesize intermediate frames up to your target refresh rate using local disk caching.",
    };
  }

  if (effectiveTargetFps === null) {
    return {
      supported: true,
      activeMode: "native-source",
      statusLabel: "LiquidFlow Standby (Source Native Selected)",
      fallbackReason: null,
    };
  }

  if (settings.liquidFlowMethod === "fast") {
    const fastSupported = settings.hardwareAccelerationMode !== "software";
    return {
      supported: fastSupported,
      activeMode: fastSupported ? "hardware-interpolated" : "native-source",
      statusLabel: fastSupported
        ? `Fast Optical Flow (${effectiveTargetFps} Hz Target)`
        : "Fast Optical Flow Suspended (Software Fallback Active)",
      fallbackReason: fastSupported
        ? null
        : "Switch Hardware Acceleration back to Auto or Hardware to enable real-time GPU Fast Optical Flow.",
    };
  }

  return {
    supported: Boolean(ffmpegSidecarAvailable || isTauriEnvironment()),
    activeMode: "hardware-interpolated",
    statusLabel: `RIFE (Vulkan) Active (${effectiveTargetFps} Hz Target · GPU #${settings.liquidFlowGpuIndex})`,
    fallbackReason: ffmpegSidecarAvailable
      ? null
      : ffmpegHwAccels.length > 0
        ? `GPU hwaccels (${ffmpegHwAccels.join(", ")}) ready; clips synthesize to local disk cache on playback.`
        : "RIFE dispatches clip synthesis to the Tauri desktop worker and falls back cleanly to native playback if unavailable.",
  };
}

let cachedCapabilities: EnvironmentPerformanceCapabilities | null = null;

export function getCachedPerformanceCapabilities(): EnvironmentPerformanceCapabilities | null {
  return cachedCapabilities;
}

export async function runPerformanceDetection(
  settingsOverride?: VideoPerformanceSettings,
): Promise<EnvironmentPerformanceCapabilities> {
  const settings = settingsOverride || getPerformanceSettings();
  const env = detectRuntimeEnvironment();
  const webgl = probeWebGLCapabilities();

  const [refreshRateHz, codecCapabilities, desktopProbe] = await Promise.all([
    measureDisplayRefreshRateHz(25),
    probeCodecCapabilities(),
    (async (): Promise<DesktopNativeProbeResult | null> => {
      if (!env.isDesktopTauri) return null;
      try {
        return await invokeTauriCommand<DesktopNativeProbeResult>("get_desktop_gpu_capabilities");
      } catch {
        return null;
      }
    })(),
  ]);

  const ffmpegHwAccels = desktopProbe?.ffmpegHwAccels || [];
  const ffmpegSidecarAvailable = Boolean(desktopProbe?.ffmpegSidecarAvailable);

  let hwAccelEffectiveStatus = "";
  if (!env.desktopOverridesAllowed) {
    hwAccelEffectiveStatus =
      webgl.webglVersion !== "None" && !webgl.isSoftwareRenderer
        ? `Browser-Managed (${webgl.webglVersion} GPU Active)`
        : "Browser-Managed (Software / Basic)";
  } else if (settings.hardwareAccelerationMode === "software") {
    hwAccelEffectiveStatus = "Software Fallback (WebGL Shader Bypassed -> CSS Filter)";
  } else if (webgl.webglVersion === "None" || webgl.isSoftwareRenderer) {
    hwAccelEffectiveStatus =
      settings.hardwareAccelerationMode === "hardware"
        ? "Hardware Requested, Software Rasterizer Detected (Driver / Restart Check)"
        : "Auto -> Software Rasterizer Fallback";
  } else {
    hwAccelEffectiveStatus = `Hardware Accelerated (${webgl.webglVersion} · ${webgl.gpuVendorLabel})`;
  }

  const requiresRestartForHwChange = Boolean(
    env.desktopOverridesAllowed &&
      desktopProbe?.persistedGpuMode &&
      desktopProbe.persistedGpuMode !== settings.hardwareAccelerationMode,
  );
  const persistedPresetRaw = desktopProbe?.persistedWebview2Preset;
  const persistedWebview2Preset: WebView2CompositorPreset | null =
    persistedPresetRaw === "win10-auto" ||
    persistedPresetRaw === "native-dcomp" ||
    persistedPresetRaw === "compat-no-dcomp"
      ? persistedPresetRaw
      : null;
  const requiresRestartForCompositorChange = Boolean(
    env.desktopOverridesAllowed &&
      persistedWebview2Preset &&
      persistedWebview2Preset !== settings.webview2CompositorPreset,
  );

  const interpolationSupport = evaluateInterpolationSupport(
    settings,
    env.desktopOverridesAllowed,
    ffmpegHwAccels,
    refreshRateHz,
    ffmpegSidecarAvailable,
  );

  const result: EnvironmentPerformanceCapabilities = {
    ...env,
    gpuVendor: webgl.gpuVendor,
    gpuVendorLabel: webgl.gpuVendorLabel,
    gpuRenderer: webgl.gpuRenderer,
    gpuCleanName: webgl.gpuCleanName,
    isCapableDiscreteGpu: webgl.isCapableDiscreteGpu,
    gpuUnmaskedVendor: webgl.gpuUnmaskedVendor,
    webglVersion: webgl.webglVersion,
    isSoftwareRenderer: webgl.isSoftwareRenderer,
    hwAccelEffectiveStatus,
    displayRefreshRateHz: refreshRateHz,
    codecCapabilities,
    ffmpegSidecarAvailable,
    ffmpegHwAccels,
    webview2GpuArgsApplied: desktopProbe?.webview2ArgsApplied || null,
    persistedWebview2Preset,
    webview2PresetEffective: desktopProbe?.webview2PresetEffective || null,
    windowsBuildNumber: desktopProbe?.windowsBuildNumber ?? null,
    requiresRestartForHwChange,
    requiresRestartForCompositorChange,
    interpolationSupport,
    detectedAt: Date.now(),
  };

  cachedCapabilities = result;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(PERFORMANCE_CAPABILITIES_EVENT, { detail: result }),
    );
  }
  return result;
}
