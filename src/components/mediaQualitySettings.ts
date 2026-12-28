import { useEffect, useState } from "react";

export type MediaQualityTier = "low" | "medium" | "high" | "ultra" | "custom";
export type MediaQualityPresetTier = "low" | "medium" | "high" | "ultra";

export interface ThumbQualityPresetSpec {
  tier: MediaQualityPresetTier;
  label: string;
  shortDesc: string;
  thumbMapWidth: number;
  thumbJpegQuality: number;
  thumbStageScale: number;
  mapConcurrentNormal: number;
  mapConcurrentHigh: number;
  mapConcurrentVideos: number;
  mapMaxLoadedImages: number;
}

export interface PreviewQualityPresetSpec {
  tier: MediaQualityPresetTier;
  label: string;
  shortDesc: string;
  previewMaxDim: number;
  previewJpegQuality: number;
  previewNativePhotos: boolean;
  previewCacheCount: number;
}

export const THUMB_QUALITY_PRESETS: Record<MediaQualityPresetTier, ThumbQualityPresetSpec> = {
  low: {
    tier: "low",
    label: "Low (Fast)",
    shortDesc: "144×81 thumbs · 65% JPEG · lightest RAM/CPU for slow PCs",
    thumbMapWidth: 144,
    thumbJpegQuality: 0.65,
    thumbStageScale: 0.75,
    mapConcurrentNormal: 1,
    mapConcurrentHigh: 2,
    mapConcurrentVideos: 1,
    mapMaxLoadedImages: 140,
  },
  medium: {
    tier: "medium",
    label: "Balanced",
    shortDesc: "224×126 thumbs · 78% JPEG · smooth everyday balance",
    thumbMapWidth: 224,
    thumbJpegQuality: 0.78,
    thumbStageScale: 1.0,
    mapConcurrentNormal: 2,
    mapConcurrentHigh: 4,
    mapConcurrentVideos: 2,
    mapMaxLoadedImages: 220,
  },
  high: {
    tier: "high",
    label: "High (Snappy)",
    shortDesc: "320×180 crisp thumbs · 86% JPEG · fast & sharp for strong PCs",
    thumbMapWidth: 320,
    thumbJpegQuality: 0.86,
    thumbStageScale: 1.35,
    mapConcurrentNormal: 3,
    mapConcurrentHigh: 6,
    mapConcurrentVideos: 3,
    mapMaxLoadedImages: 320,
  },
  ultra: {
    tier: "ultra",
    label: "Ultra",
    shortDesc: "480×270 max-detail thumbs · 94% JPEG · heaviest memory & decode",
    thumbMapWidth: 480,
    thumbJpegQuality: 0.94,
    thumbStageScale: 1.75,
    mapConcurrentNormal: 4,
    mapConcurrentHigh: 8,
    mapConcurrentVideos: 4,
    mapMaxLoadedImages: 420,
  },
};

export const PREVIEW_QUALITY_PRESETS: Record<MediaQualityPresetTier, PreviewQualityPresetSpec> = {
  low: {
    tier: "low",
    label: "Low (Fast)",
    shortDesc: "720px max preview · 72% JPEG · downscales large photos for speed",
    previewMaxDim: 720,
    previewJpegQuality: 0.72,
    previewNativePhotos: false,
    previewCacheCount: 10,
  },
  medium: {
    tier: "medium",
    label: "Balanced",
    shortDesc: "1280px HD preview · 85% JPEG · downscales oversized photos",
    previewMaxDim: 1280,
    previewJpegQuality: 0.85,
    previewNativePhotos: false,
    previewCacheCount: 20,
  },
  high: {
    tier: "high",
    label: "High (Snappy)",
    shortDesc: "1600px HD video frames · native full photos · instant & crisp",
    previewMaxDim: 1600,
    previewJpegQuality: 0.9,
    previewNativePhotos: true,
    previewCacheCount: 32,
  },
  ultra: {
    tier: "ultra",
    label: "Ultra",
    shortDesc: "2560px QHD+ video frames · native full photos · 96% JPEG",
    previewMaxDim: 2560,
    previewJpegQuality: 0.96,
    previewNativePhotos: true,
    previewCacheCount: 48,
  },
};

export interface DetectedHardwareProfile {
  cpuThreads: number;
  deviceMemoryGb: number | null;
  gpuName: string;
  gpuVendorLabel: string;
  isCapableDiscreteGpu: boolean;
  isSoftwareRenderer: boolean;
  recommendedTier: "low" | "medium" | "high";
  reason: string;
}

export interface MediaQualitySettings {
  autoAdjust: boolean;
  thumbTier: MediaQualityTier;
  thumbMapWidth: number;
  thumbJpegQuality: number;
  thumbStageScale: number;
  mapConcurrentNormal: number;
  mapConcurrentHigh: number;
  mapConcurrentVideos: number;
  mapMaxLoadedImages: number;

  previewTier: MediaQualityTier;
  previewMaxDim: number;
  previewJpegQuality: number;
  previewNativePhotos: boolean;
  previewCacheCount: number;
}

export const MEDIA_QUALITY_STORAGE_KEY = "stitch_dvr_media_quality_settings_v1";
export const MEDIA_QUALITY_SETTINGS_EVENT = "stitch-media-quality-settings-changed";
const PERF_CAPABILITIES_EVENT_NAME = "stitch-performance-capabilities-changed";

function readLocalItem(key: string): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalItem(key: string, val: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, val);
  } catch {
    // ignore storage quota errors
  }
}

interface QuickGpuProbe {
  gpuName: string;
  gpuRenderer: string;
  gpuVendorLabel: string;
  isSoftwareRenderer: boolean;
  isCapableDiscreteGpu: boolean;
}

function extractCleanGpuNameLocal(rawRenderer: string): string {
  if (!rawRenderer) return "Standard GPU";
  let s = rawRenderer.trim();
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

  const rtxMatch = s.match(/((?:NVIDIA\s+)?(?:GeForce\s+)?(?:RTX|GTX)\s+\d{3,4}(?:\s+(?:Ti|SUPER|Ada|Laptop GPU))*)/i);
  if (rtxMatch) return rtxMatch[1].replace(/\s+/g, " ").trim();
  const rxMatch = s.match(/((?:AMD\s+)?(?:Radeon\s+)?RX\s+\d{4}(?:\s+(?:XT|XTX|GRE|M))*)/i);
  if (rxMatch) return rxMatch[1].replace(/\s+/g, " ").trim();
  const arcMatch = s.match(/((?:Intel\s+)?Arc\s+[AB]\d{3,4}(?:\s+M)?)/i);
  if (arcMatch) return arcMatch[1].replace(/\s+/g, " ").trim();
  const appleMatch = s.match(/(Apple\s+M\d+(?:\s+(?:Pro|Max|Ultra))?)/i);
  if (appleMatch) return appleMatch[1].replace(/\s+/g, " ").trim();
  return s.replace(/^[,.\-\s]+|[,.\-\s]+$/g, "") || "Standard GPU";
}

function quickProbeGpu(): QuickGpuProbe {
  if (typeof document === "undefined") {
    return {
      gpuName: "Unavailable",
      gpuRenderer: "",
      gpuVendorLabel: "Unknown",
      isSoftwareRenderer: false,
      isCapableDiscreteGpu: false,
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
    const gl =
      (canvas.getContext("webgl2", attrs) as WebGLRenderingContext | null) ||
      (canvas.getContext("webgl", attrs) as WebGLRenderingContext | null);
    if (!gl) {
      return {
        gpuName: "Software / WebGL Disabled",
        gpuRenderer: "",
        gpuVendorLabel: "Software",
        isSoftwareRenderer: true,
        isCapableDiscreteGpu: false,
      };
    }
    let renderer = String(gl.getParameter(gl.RENDERER) || "WebGL Renderer");
    let vendor = String(gl.getParameter(gl.VENDOR) || "");
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      const r = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      const v = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
      if (r) renderer = String(r);
      if (v) vendor = String(v);
    }
    const loseExt = gl.getExtension("WEBGL_lose_context");
    if (loseExt) loseExt.loseContext();

    const hay = `${renderer} ${vendor}`.toLowerCase();
    const isSoftware =
      /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render driver|angle \(.*,.*software|gdi generic/.test(
        hay,
      );
    const clean = extractCleanGpuNameLocal(renderer);
    const isBasicIgpu =
      /intel.*uhd|intel.*hd graphics|intel.*iris|microsoft basic render|swiftshader|llvmpipe|softpipe|gdi generic|mesa/.test(
        hay,
      );
    const isDiscrete =
      !isSoftware &&
      !isBasicIgpu &&
      (/\bgtx\s*16\d{2}\b/.test(hay) ||
        /\brtx\s*[2345]\d{3}\b/.test(hay) ||
        /\brtx\s*(pro|ada|[2-9]\d{3})\b/.test(hay) ||
        /\btitan\s*rtx\b/.test(hay) ||
        /\brx\s*[5678]\d{3}\b/.test(hay) ||
        /\barc\s*[ab]\d{3}\b/.test(hay) ||
        /\bapple\s*m[1-9]\b/.test(hay));

    const gpuVendorLabel = isSoftware
      ? "Software Rasterizer"
      : /nvidia|geforce|rtx|gtx/.test(hay)
        ? "NVIDIA"
        : /amd|radeon|rx /.test(hay)
          ? "AMD Radeon"
          : /intel|arc/.test(hay)
            ? "Intel"
            : /apple|m[1-9]/.test(hay)
              ? "Apple Silicon"
              : "Hardware GPU";

    return {
      gpuName: clean,
      gpuRenderer: renderer,
      gpuVendorLabel,
      isSoftwareRenderer: isSoftware,
      isCapableDiscreteGpu: isDiscrete,
    };
  } catch {
    return {
      gpuName: "Hardware GPU",
      gpuRenderer: "",
      gpuVendorLabel: "GPU",
      isSoftwareRenderer: false,
      isCapableDiscreteGpu: false,
    };
  }
}

let cachedHwProfile: DetectedHardwareProfile | null = null;
let latestPerfEventProbe: QuickGpuProbe | null = null;

export function detectHardwareProfile(forceRefresh = false): DetectedHardwareProfile {
  if (cachedHwProfile && !forceRefresh) return cachedHwProfile;

  const cpuThreads =
    typeof navigator !== "undefined" && Number.isFinite(navigator.hardwareConcurrency)
      ? Math.max(1, Math.round(navigator.hardwareConcurrency))
      : 4;

  const rawMem =
    typeof navigator !== "undefined" && Number.isFinite((navigator as any).deviceMemory)
      ? Number((navigator as any).deviceMemory)
      : null;

  const gpu = latestPerfEventProbe || quickProbeGpu();
  const gpuLower = `${gpu.gpuName} ${gpu.gpuRenderer}`.toLowerCase();

  // Flag strong desktop GPUs (e.g. RTX 3070/3080/3090/40xx/50xx, RX 6800+/7800+, Apple M Pro/Max/Ultra)
  const isUpperDiscreteGpu =
    /\brtx\s*(?:[345]0[789]0|40\d{2}|50\d{2}|titan|pro\s+\d{4})\b/.test(gpuLower) ||
    /\brx\s*(?:6[89]00|7[89]00|8\d{3})\b/.test(gpuLower) ||
    /\bapple\s*m\d+\s*(?:pro|max|ultra)\b/.test(gpuLower);

  let recommendedTier: "low" | "medium" | "high" = "medium";
  let reason = "";

  if (
    gpu.isSoftwareRenderer ||
    (rawMem !== null && rawMem <= 4) ||
    (cpuThreads <= 4 && !gpu.isCapableDiscreteGpu)
  ) {
    recommendedTier = "low";
    reason = gpu.isSoftwareRenderer
      ? "Software graphics detected — Low preset keeps scrolling & decoding responsive."
      : `${cpuThreads} CPU threads${rawMem ? `, ${rawMem} GB RAM` : ""} — Low preset prevents decode stalls.`;
  } else if (
    (gpu.isCapableDiscreteGpu && cpuThreads >= 12) ||
    (isUpperDiscreteGpu && cpuThreads >= 8) ||
    (cpuThreads >= 20 && !gpu.isSoftwareRenderer)
  ) {
    // High-end PCs (e.g., Ryzen 9 5900X 24-thread + RTX 3090) target High (Snappy), avoiding heavy Ultra overhead
    recommendedTier = "high";
    reason = `${cpuThreads} CPU threads + ${gpu.gpuName} — auto-set to High (Snappy) for crisp detail without Ultra decode lag.`;
  } else {
    recommendedTier = "medium";
    reason = `${cpuThreads} CPU threads + ${gpu.gpuName} — Balanced quality for smooth responsiveness.`;
  }

  cachedHwProfile = {
    cpuThreads,
    deviceMemoryGb: rawMem,
    gpuName: gpu.gpuName,
    gpuVendorLabel: gpu.gpuVendorLabel,
    isCapableDiscreteGpu: gpu.isCapableDiscreteGpu,
    isSoftwareRenderer: gpu.isSoftwareRenderer,
    recommendedTier,
    reason,
  };
  return cachedHwProfile;
}

export function buildSettingsForPresets(
  thumbPreset: MediaQualityPresetTier,
  previewPreset: MediaQualityPresetTier,
  autoAdjust: boolean,
): MediaQualitySettings {
  const t = THUMB_QUALITY_PRESETS[thumbPreset];
  const p = PREVIEW_QUALITY_PRESETS[previewPreset];
  return {
    autoAdjust,
    thumbTier: thumbPreset,
    thumbMapWidth: t.thumbMapWidth,
    thumbJpegQuality: t.thumbJpegQuality,
    thumbStageScale: t.thumbStageScale,
    mapConcurrentNormal: t.mapConcurrentNormal,
    mapConcurrentHigh: t.mapConcurrentHigh,
    mapConcurrentVideos: t.mapConcurrentVideos,
    mapMaxLoadedImages: t.mapMaxLoadedImages,

    previewTier: previewPreset,
    previewMaxDim: p.previewMaxDim,
    previewJpegQuality: p.previewJpegQuality,
    previewNativePhotos: p.previewNativePhotos,
    previewCacheCount: p.previewCacheCount,
  };
}

export function buildAutoRecommendedQualitySettings(forceRefreshHw = false): MediaQualitySettings {
  const hw = detectHardwareProfile(forceRefreshHw);
  return buildSettingsForPresets(hw.recommendedTier, hw.recommendedTier, true);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeTier(val: unknown, fallback: MediaQualityTier): MediaQualityTier {
  if (val === "low" || val === "medium" || val === "high" || val === "ultra" || val === "custom") {
    return val;
  }
  return fallback;
}

function sanitizeMediaQualitySettings(raw: Partial<MediaQualitySettings> | null | undefined): MediaQualitySettings {
  const autoBase = buildAutoRecommendedQualitySettings(false);
  if (!raw || typeof raw !== "object") return autoBase;

  const autoAdjust = typeof raw.autoAdjust === "boolean" ? raw.autoAdjust : false;
  const thumbTier = sanitizeTier(raw.thumbTier, autoBase.thumbTier);
  const previewTier = sanitizeTier(raw.previewTier, autoBase.previewTier);

  return {
    autoAdjust,
    thumbTier,
    thumbMapWidth: Math.round(clampNum(raw.thumbMapWidth, 96, 640, autoBase.thumbMapWidth)),
    thumbJpegQuality: Number(clampNum(raw.thumbJpegQuality, 0.45, 0.98, autoBase.thumbJpegQuality).toFixed(2)),
    thumbStageScale: Number(clampNum(raw.thumbStageScale, 0.5, 2.5, autoBase.thumbStageScale).toFixed(2)),
    mapConcurrentNormal: Math.round(clampNum(raw.mapConcurrentNormal, 1, 6, autoBase.mapConcurrentNormal)),
    mapConcurrentHigh: Math.round(clampNum(raw.mapConcurrentHigh, 1, 10, autoBase.mapConcurrentHigh)),
    mapConcurrentVideos: Math.round(clampNum(raw.mapConcurrentVideos, 1, 6, autoBase.mapConcurrentVideos)),
    mapMaxLoadedImages: Math.round(clampNum(raw.mapMaxLoadedImages, 80, 600, autoBase.mapMaxLoadedImages)),

    previewTier,
    previewMaxDim: Math.round(clampNum(raw.previewMaxDim, 480, 3840, autoBase.previewMaxDim)),
    previewJpegQuality: Number(clampNum(raw.previewJpegQuality, 0.5, 0.98, autoBase.previewJpegQuality).toFixed(2)),
    previewNativePhotos:
      typeof raw.previewNativePhotos === "boolean" ? raw.previewNativePhotos : autoBase.previewNativePhotos,
    previewCacheCount: Math.round(clampNum(raw.previewCacheCount, 6, 64, autoBase.previewCacheCount)),
  };
}

let inMemorySettings: MediaQualitySettings | null = null;

export function getMediaQualitySettings(): MediaQualitySettings {
  if (inMemorySettings) return inMemorySettings;
  try {
    const raw = readLocalItem(MEDIA_QUALITY_STORAGE_KEY);
    if (raw) {
      inMemorySettings = sanitizeMediaQualitySettings(JSON.parse(raw));
      return inMemorySettings;
    }
  } catch {
    // ignore storage parse failure
  }
  const initial = buildAutoRecommendedQualitySettings(false);
  inMemorySettings = initial;
  return initial;
}

function persistAndEmit(next: MediaQualitySettings): MediaQualitySettings {
  const sanitized = sanitizeMediaQualitySettings(next);
  inMemorySettings = sanitized;
  writeLocalItem(MEDIA_QUALITY_STORAGE_KEY, JSON.stringify(sanitized));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MEDIA_QUALITY_SETTINGS_EVENT, { detail: sanitized }));
  }
  return sanitized;
}

export function saveMediaQualitySettings(patch: Partial<MediaQualitySettings>): MediaQualitySettings {
  const cur = getMediaQualitySettings();
  const next = sanitizeMediaQualitySettings({ ...cur, ...patch });
  return persistAndEmit(next);
}

export function applyThumbQualityPreset(tier: MediaQualityPresetTier): MediaQualitySettings {
  const cur = getMediaQualitySettings();
  const spec = THUMB_QUALITY_PRESETS[tier];
  return persistAndEmit({
    ...cur,
    autoAdjust: false,
    thumbTier: tier,
    thumbMapWidth: spec.thumbMapWidth,
    thumbJpegQuality: spec.thumbJpegQuality,
    thumbStageScale: spec.thumbStageScale,
    mapConcurrentNormal: spec.mapConcurrentNormal,
    mapConcurrentHigh: spec.mapConcurrentHigh,
    mapConcurrentVideos: spec.mapConcurrentVideos,
    mapMaxLoadedImages: spec.mapMaxLoadedImages,
  });
}

export function applyPreviewQualityPreset(tier: MediaQualityPresetTier): MediaQualitySettings {
  const cur = getMediaQualitySettings();
  const spec = PREVIEW_QUALITY_PRESETS[tier];
  return persistAndEmit({
    ...cur,
    autoAdjust: false,
    previewTier: tier,
    previewMaxDim: spec.previewMaxDim,
    previewJpegQuality: spec.previewJpegQuality,
    previewNativePhotos: spec.previewNativePhotos,
    previewCacheCount: spec.previewCacheCount,
  });
}

export function resetMediaQualityToAuto(): MediaQualitySettings {
  const recommended = buildAutoRecommendedQualitySettings(true);
  return persistAndEmit(recommended);
}

// Re-sync auto-adjusted quality when full WebGL/GPU performance detection finishes
if (typeof window !== "undefined") {
  window.addEventListener(PERF_CAPABILITIES_EVENT_NAME, (ev: Event) => {
    const detail = (ev as CustomEvent<any>).detail;
    if (detail && typeof detail === "object") {
      latestPerfEventProbe = {
        gpuName: String(detail.gpuCleanName || detail.gpuRenderer || "Hardware GPU"),
        gpuRenderer: String(detail.gpuRenderer || ""),
        gpuVendorLabel: String(detail.gpuVendorLabel || "GPU"),
        isSoftwareRenderer: Boolean(detail.isSoftwareRenderer),
        isCapableDiscreteGpu: Boolean(detail.isCapableDiscreteGpu),
      };
    }
    detectHardwareProfile(true);
    const cur = getMediaQualitySettings();
    if (cur.autoAdjust) {
      const updated = buildAutoRecommendedQualitySettings(false);
      if (
        updated.thumbTier !== cur.thumbTier ||
        updated.previewTier !== cur.previewTier ||
        updated.thumbMapWidth !== cur.thumbMapWidth ||
        updated.previewMaxDim !== cur.previewMaxDim
      ) {
        persistAndEmit(updated);
      }
    }
  });
}

export function useMediaQualitySettings(): MediaQualitySettings {
  const [settings, setSettings] = useState<MediaQualitySettings>(() => getMediaQualitySettings());

  useEffect(() => {
    const sync = () => setSettings(getMediaQualitySettings());
    window.addEventListener(MEDIA_QUALITY_SETTINGS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(MEDIA_QUALITY_SETTINGS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return settings;
}
