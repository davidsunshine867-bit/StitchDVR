import { safeLocalStorage } from "./utils";
import { isTauriEnvironment } from "./tauriWindowUtils";

export type HardwareAccelerationMode = "auto" | "hardware" | "software";

export type TargetFrameRatePreset =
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

export interface VideoPerformanceSettings {
  hardwareAccelerationMode: HardwareAccelerationMode;
  targetFrameRatePreset: TargetFrameRatePreset;
  customTargetFps: number;
  prioritizeFullscreenPlayback: boolean;
  lowLatencyWebGL: boolean;
  gpuPowerProfile: GpuPowerProfile;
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
  ffmpegSidecarAvailable: boolean;
  ffmpegHwAccels: string[];
  recommendedRestartMode: string | null;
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
  gpuUnmaskedVendor: string;
  webglVersion: "WebGL2" | "WebGL1" | "None";
  isSoftwareRenderer: boolean;
  hwAccelEffectiveStatus: string;
  displayRefreshRateHz: number | null;
  codecCapabilities: CodecHwCapability[];
  ffmpegSidecarAvailable: boolean;
  ffmpegHwAccels: string[];
  webview2GpuArgsApplied: string | null;
  requiresRestartForHwChange: boolean;
  interpolationSupport: PipelineInterpolationSupport;
  detectedAt: number;
}

export const PERFORMANCE_SETTINGS_STORAGE_KEY = "stitch_dvr_performance_settings";
export const LEGACY_HW_ACCEL_STORAGE_KEY = "stitch_dvr_hw_acceleration";
export const PERFORMANCE_SETTINGS_EVENT = "stitch-performance-settings-changed";
export const PERFORMANCE_CAPABILITIES_EVENT = "stitch-performance-capabilities-changed";

export const MIN_CUSTOM_FPS = 24;
export const MAX_CUSTOM_FPS = 480;

export const DEFAULT_PERFORMANCE_SETTINGS: VideoPerformanceSettings = {
  hardwareAccelerationMode: "auto",
  targetFrameRatePreset: "source",
  customTargetFps: 120,
  prioritizeFullscreenPlayback: true,
  lowLatencyWebGL: true,
  gpuPowerProfile: "ultra-gpu",
};

export const TARGET_FPS_PRESETS: Array<{
  value: TargetFrameRatePreset;
  label: string;
  fps: number | null;
  shortDesc: string;
}> = [
  {
    value: "source",
    label: "Source (Native)",
    fps: null,
    shortDesc: "Lock render pacing 1:1 to decoded video frames",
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
    shortDesc: "High refresh pacing for 120 Hz monitors / GPUs",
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
    shortDesc: "Extreme refresh target (requires strong GPU)",
  },
  {
    value: "custom",
    label: "Custom",
    fps: null,
    shortDesc: `Custom frame rate (${MIN_CUSTOM_FPS}–${MAX_CUSTOM_FPS} FPS)`,
  },
];

export function clampCustomFps(value: unknown, fallback = 120): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  return Math.max(MIN_CUSTOM_FPS, Math.min(MAX_CUSTOM_FPS, rounded));
}

export function sanitizePerformanceSettings(
  raw: Partial<VideoPerformanceSettings> | null | undefined,
): VideoPerformanceSettings {
  const legacyHw = safeLocalStorage.getItem(LEGACY_HW_ACCEL_STORAGE_KEY);
  const defaultHwMode: HardwareAccelerationMode =
    legacyHw === "false" ? "software" : "auto";

  const hwMode: HardwareAccelerationMode =
    raw?.hardwareAccelerationMode === "auto" ||
    raw?.hardwareAccelerationMode === "hardware" ||
    raw?.hardwareAccelerationMode === "software"
      ? raw.hardwareAccelerationMode
      : defaultHwMode;

  const validPresets: TargetFrameRatePreset[] = [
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
      : "source";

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
    gpuPowerProfile:
      raw?.gpuPowerProfile === "balanced" || raw?.gpuPowerProfile === "ultra-gpu"
        ? raw.gpuPowerProfile
        : "ultra-gpu",
  };
}

export function getPerformanceSettings(): VideoPerformanceSettings {
  try {
    const rawStr = safeLocalStorage.getItem(PERFORMANCE_SETTINGS_STORAGE_KEY);
    if (rawStr) {
      const parsed = JSON.parse(rawStr);
      return sanitizePerformanceSettings(parsed);
    }
  } catch {
    // ignore parse failures
  }
  return sanitizePerformanceSettings({});
}

export async function syncDesktopGpuModeToTauri(
  mode: HardwareAccelerationMode,
): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_desktop_gpu_mode", { mode });
    return true;
  } catch {
    return false;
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

  if (next.hardwareAccelerationMode !== current.hardwareAccelerationMode) {
    void syncDesktopGpuModeToTauri(next.hardwareAccelerationMode);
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
  const next = { ...DEFAULT_PERFORMANCE_SETTINGS };
  void syncDesktopGpuModeToTauri(next.hardwareAccelerationMode);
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
): number | null {
  if (!desktopOverridesAllowed) return null;
  if (settings.targetFrameRatePreset === "source") return null;
  if (settings.targetFrameRatePreset === "custom") {
    return clampCustomFps(settings.customTargetFps, 120);
  }
  const parsed = Number(settings.targetFrameRatePreset);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function getTargetFpsLabel(
  settings: VideoPerformanceSettings,
  desktopOverridesAllowed: boolean,
): string {
  if (!desktopOverridesAllowed) return "Browser-Managed (Native)";
  if (settings.targetFrameRatePreset === "source") return "Source (Native)";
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

export function probeWebGLCapabilities(): {
  webglVersion: "WebGL2" | "WebGL1" | "None";
  gpuRenderer: string;
  gpuUnmaskedVendor: string;
  gpuVendor: GpuVendorType;
  gpuVendorLabel: string;
  isSoftwareRenderer: boolean;
} {
  if (typeof document === "undefined") {
    return {
      webglVersion: "None",
      gpuRenderer: "Unavailable",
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
    return {
      webglVersion,
      gpuRenderer: renderer,
      gpuUnmaskedVendor: unmaskedVendor,
      ...classified,
    };
  } catch {
    return {
      webglVersion: "None",
      gpuRenderer: "Probe Failed",
      gpuUnmaskedVendor: "Unknown",
      gpuVendor: "unknown",
      gpuVendorLabel: "Unknown GPU",
      isSoftwareRenderer: false,
    };
  }
}

export async function measureDisplayRefreshRateHz(
  sampleCount = 24,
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
        const standardRates = [
          48, 50, 59.94, 60, 72, 75, 90, 100, 120, 144, 165, 180, 200, 240, 280,
          300, 360, 480,
        ];
        let matched = Math.round(rawHz);
        for (const std of standardRates) {
          if (Math.abs(rawHz - std) <= Math.max(1.8, std * 0.025)) {
            matched = Math.round(std);
            break;
          }
        }
        resolve(Math.max(24, Math.min(500, matched)));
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
): PipelineInterpolationSupport {
  const effectiveTargetFps = getEffectiveTargetFps(
    settings,
    desktopOverridesAllowed,
  );

  if (!desktopOverridesAllowed) {
    return {
      supported: false,
      activeMode: "native-source",
      statusLabel: "Browser-Managed Native Pacing",
      fallbackReason:
        "Standard browser web builds lock frame pacing and hardware acceleration to the browser compositor.",
    };
  }

  if (effectiveTargetFps === null) {
    return {
      supported: true,
      activeMode: "native-source",
      statusLabel: "Source (Native) — 1:1 Decoded Frame Sync",
      fallbackReason: null,
    };
  }

  // Real runtime check: HTML5 <video> + WebGL shader pipeline handles shader grading and
  // display-paced presentation, but live motion-compensated frame synthesis (interpolating
  // synthetic intermediate frames between source timestamps) requires an active native/sidecar
  // optical-flow engine. Never fake high FPS.
  const hasNativeHwAccels = ffmpegHwAccels.length > 0;
  return {
    supported: false,
    activeMode: "display-paced-native",
    statusLabel: `Target ${effectiveTargetFps} FPS Requested -> Native Display-Paced Fallback`,
    fallbackReason: hasNativeHwAccels
      ? `Detected native FFmpeg hwaccels (${ffmpegHwAccels.join(", ")}) for export/batch processing, but live HTML5/WebView2 playback does not run real-time optical-flow frame synthesis. Playing smoothly at source frame cadence without breaking A/V sync.`
      : "Active WebView2/HTML5 video pipeline does not support real-time optical-flow frame interpolation. Falling back cleanly to display-synced native playback while preserving A/V sync.",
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
    measureDisplayRefreshRateHz(24),
    probeCodecCapabilities(),
    (async (): Promise<DesktopNativeProbeResult | null> => {
      if (!env.isDesktopTauri) return null;
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        return await invoke<DesktopNativeProbeResult>("get_desktop_gpu_capabilities");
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
        ? "Hardware Requested — Software Rasterizer Detected (Driver / Restart Check)"
        : "Auto -> Software Rasterizer Fallback";
  } else {
    hwAccelEffectiveStatus = `Hardware Accelerated (${webgl.webglVersion} · ${webgl.gpuVendorLabel})`;
  }

  const requiresRestartForHwChange = Boolean(
    env.desktopOverridesAllowed &&
      desktopProbe?.persistedGpuMode &&
      desktopProbe.persistedGpuMode !== settings.hardwareAccelerationMode,
  );

  const interpolationSupport = evaluateInterpolationSupport(
    settings,
    env.desktopOverridesAllowed,
    ffmpegHwAccels,
  );

  const result: EnvironmentPerformanceCapabilities = {
    ...env,
    gpuVendor: webgl.gpuVendor,
    gpuVendorLabel: webgl.gpuVendorLabel,
    gpuRenderer: webgl.gpuRenderer,
    gpuUnmaskedVendor: webgl.gpuUnmaskedVendor,
    webglVersion: webgl.webglVersion,
    isSoftwareRenderer: webgl.isSoftwareRenderer,
    hwAccelEffectiveStatus,
    displayRefreshRateHz: refreshRateHz,
    codecCapabilities,
    ffmpegSidecarAvailable,
    ffmpegHwAccels,
    webview2GpuArgsApplied: desktopProbe?.webview2ArgsApplied || null,
    requiresRestartForHwChange,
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
