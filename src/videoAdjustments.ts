import { safeLocalStorage } from "./utils";

export type ChannelMode =
  | "normal"
  | "greyscale"
  | "all_red"
  | "all_green"
  | "all_blue"
  | "red_only"
  | "green_only"
  | "blue_only"
  | "mono_tint";

export type SplitOrientation = "vertical" | "horizontal";
export type SplitCompareTarget = "color" | "liquidflow";

export interface VideoShaderSettings {
  // Tone & Exposure
  brightness: number; // -100 .. 100 (default 0)
  contrast: number; // -100 .. 100 (default 0)
  exposure: number; // -3.0 .. 3.0 EV (default 0)
  highlights: number; // -100 .. 100 (default 0)
  shadows: number; // -100 .. 100 (default 0)
  whites: number; // -100 .. 100 (default 0)
  blacks: number; // -100 .. 100 (default 0)
  gamma: number; // 0.25 .. 3.0 (default 1.0)
  peakWhiteLimit: number; // 0.10 .. 1.00 (default 1.0)
  peakWhiteSoftKnee: boolean; // true = soft roll-off, false = hard clip

  // Color & White Balance
  saturation: number; // -100 .. 100 (default 0)
  vibrance: number; // -100 .. 100 (default 0)
  hue: number; // 0 .. 360 deg (default 0)
  temperature: number; // -100 (cool) .. 100 (warm) (default 0)
  tint: number; // -100 (green) .. 100 (magenta) (default 0)

  // Channel Isolation & Monochrome
  channelMode: ChannelMode;
  redGain: number; // 0.0 .. 2.5 (default 1.0)
  greenGain: number; // 0.0 .. 2.5 (default 1.0)
  blueGain: number; // 0.0 .. 2.5 (default 1.0)
  monoTintColor: string; // hex color (default '#ffb347')

  // Pro Video Inspection Tools
  zebraEnabled: boolean;
  zebraThreshold: number; // 0.50 .. 1.00 (default 0.92)
  zebraAnimated: boolean;
  shadowCrushEnabled: boolean;
  shadowCrushThreshold: number; // 0.00 .. 0.30 (default 0.06)
  falseColorEnabled: boolean;
  focusPeakingEnabled: boolean;
  focusPeakingSensitivity: number; // 0.05 .. 1.00 (default 0.35)
  focusPeakingColor: string; // hex color (default '#22c55e')

  // Optical & Creative Effects
  sharpen: number; // 0.0 .. 2.0 (default 0)
  blur: number; // 0.0 .. 12.0 px (default 0)
  vignetteAmount: number; // 0.0 .. 1.0 (default 0)
  vignetteRadius: number; // 0.2 .. 1.2 (default 0.75)
  posterizeLevels: number; // 0 = off, 2 .. 32 (default 0)
  bwThresholdEnabled: boolean;
  bwThreshold: number; // 0.0 .. 1.0 (default 0.5)
  pixelateSize: number; // 0 = off, 2 .. 64 px (default 0)
  invert: boolean;
  scanlines: number; // 0.0 .. 1.0 (default 0)
  chromaticAberration: number; // 0.0 .. 20.0 px (default 0)
}

export interface SplitScreenState {
  enabled: boolean;
  orientation: SplitOrientation; // 'vertical' = Left|Right divider, 'horizontal' = Top/Bottom divider
  pos: number; // 0.05 .. 0.95 (default 0.5)
  compareTarget?: SplitCompareTarget; // 'color' = Original vs Color Adjusted; 'liquidflow' = Native FPS vs LiquidFlow
  splitSwapped?: boolean; // false = Before left/top | After right/bottom; true = swapped
}

export const DEFAULT_SPLIT_SCREEN_STATE: SplitScreenState = {
  enabled: false,
  orientation: "vertical",
  pos: 0.5,
  compareTarget: "color",
  splitSwapped: false,
};

export type BuiltInFactoryKey =
  | "default"
  | "optimized"
  | "movie"
  | "gaming"
  | "dark"
  | "bright"
  | "custom";

export interface PictureModePreset {
  id: string;
  name: string;
  isBuiltIn: boolean;
  factoryKey?: BuiltInFactoryKey;
  description?: string;
  settings: VideoShaderSettings;
}

export const NEUTRAL_SHADER_SETTINGS: VideoShaderSettings = {
  brightness: 0,
  contrast: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  gamma: 1.0,
  peakWhiteLimit: 1.0,
  peakWhiteSoftKnee: true,

  saturation: 0,
  vibrance: 0,
  hue: 0,
  temperature: 0,
  tint: 0,

  channelMode: "normal",
  redGain: 1.0,
  greenGain: 1.0,
  blueGain: 1.0,
  monoTintColor: "#ffb347",

  zebraEnabled: false,
  zebraThreshold: 0.92,
  zebraAnimated: true,
  shadowCrushEnabled: false,
  shadowCrushThreshold: 0.06,
  falseColorEnabled: false,
  focusPeakingEnabled: false,
  focusPeakingSensitivity: 0.35,
  focusPeakingColor: "#22c55e",

  sharpen: 0,
  blur: 0,
  vignetteAmount: 0,
  vignetteRadius: 0.75,
  posterizeLevels: 0,
  bwThresholdEnabled: false,
  bwThreshold: 0.5,
  pixelateSize: 0,
  invert: false,
  scanlines: 0,
  chromaticAberration: 0,
};

export function createFactoryBuiltInPresets(): PictureModePreset[] {
  return [
    {
      id: "builtin_default",
      name: "Default",
      isBuiltIn: true,
      factoryKey: "default",
      description: "Neutral reference output with zero processing",
      settings: { ...NEUTRAL_SHADER_SETTINGS },
    },
    {
      id: "builtin_optimized",
      name: "Optimized",
      isBuiltIn: true,
      factoryKey: "optimized",
      description:
        "Showroom OLED/LED calibration: rich depth, punchy contrast, luminous midtones & vivid non-clipped color",
      settings: {
        ...NEUTRAL_SHADER_SETTINGS,
        brightness: 3,
        contrast: 20,
        exposure: 0.14,
        highlights: -14,
        shadows: 14,
        whites: 10,
        blacks: -10,
        gamma: 1.08,
        peakWhiteLimit: 0.99,
        peakWhiteSoftKnee: true,
        saturation: 16,
        vibrance: 36,
        temperature: 4,
        sharpen: 0.34,
      },
    },
    {
      id: "builtin_movie",
      name: "Movie",
      isBuiltIn: true,
      factoryKey: "movie",
      description: "Cinematic contrast, gentle warmth & highlight roll-off",
      settings: {
        ...NEUTRAL_SHADER_SETTINGS,
        contrast: 12,
        highlights: -10,
        shadows: -6,
        gamma: 0.96,
        vibrance: 12,
        temperature: 14,
        vignetteAmount: 0.14,
        vignetteRadius: 0.82,
      },
    },
    {
      id: "builtin_gaming",
      name: "Gaming",
      isBuiltIn: true,
      factoryKey: "gaming",
      description: "Crisp detail, lifted shadows & vivid visibility",
      settings: {
        ...NEUTRAL_SHADER_SETTINGS,
        brightness: 6,
        contrast: 14,
        shadows: 24,
        gamma: 1.08,
        vibrance: 18,
        saturation: 6,
        sharpen: 0.42,
      },
    },
    {
      id: "builtin_dark",
      name: "Dark",
      isBuiltIn: true,
      factoryKey: "dark",
      description: "Pitch-black room / baby-safe: caps peak whites while keeping soft shadow clarity",
      settings: {
        ...NEUTRAL_SHADER_SETTINGS,
        brightness: -28,
        contrast: -8,
        exposure: -0.55,
        highlights: -38,
        whites: -44,
        shadows: 20,
        blacks: 6,
        gamma: 1.18,
        peakWhiteLimit: 0.34,
        peakWhiteSoftKnee: true,
        temperature: 18,
        saturation: -10,
      },
    },
    {
      id: "builtin_bright",
      name: "Bright",
      isBuiltIn: true,
      factoryKey: "bright",
      description: "Boosted midtones, gamma & contrast for sunlit rooms",
      settings: {
        ...NEUTRAL_SHADER_SETTINGS,
        brightness: 18,
        contrast: 18,
        exposure: 0.32,
        shadows: 26,
        whites: 12,
        gamma: 1.24,
        vibrance: 14,
        sharpen: 0.16,
      },
    },
    {
      id: "builtin_custom",
      name: "Custom",
      isBuiltIn: true,
      factoryKey: "custom",
      description: "Personal custom tuning slot",
      settings: { ...NEUTRAL_SHADER_SETTINGS },
    },
  ];
}

export function getFactorySettingsForKey(key?: BuiltInFactoryKey): VideoShaderSettings {
  const found = createFactoryBuiltInPresets().find((p) => p.factoryKey === key);
  return found ? { ...found.settings } : { ...NEUTRAL_SHADER_SETTINGS };
}

export function normalizeShaderSettings(
  raw?: Partial<VideoShaderSettings> & Record<string, unknown> | null,
): VideoShaderSettings {
  const result: VideoShaderSettings = { ...NEUTRAL_SHADER_SETTINGS };
  if (raw && typeof raw === "object") {
    const allowedKeys = Object.keys(NEUTRAL_SHADER_SETTINGS) as (keyof VideoShaderSettings)[];
    for (const k of allowedKeys) {
      if (raw[k] !== undefined) {
        (result as unknown as Record<string, unknown>)[k] = raw[k];
      }
    }
  }
  return result;
}

export function areSettingsEqual(a: VideoShaderSettings, b: VideoShaderSettings): boolean {
  const keys = Object.keys(NEUTRAL_SHADER_SETTINGS) as (keyof VideoShaderSettings)[];
  for (const k of keys) {
    const va = a[k];
    const vb = b[k];
    if (typeof va === "number" && typeof vb === "number") {
      if (Math.abs(va - vb) > 0.0005) return false;
    } else if (va !== vb) {
      return false;
    }
  }
  return true;
}

export function areSettingsNeutral(settings: VideoShaderSettings): boolean {
  return areSettingsEqual(settings, NEUTRAL_SHADER_SETTINGS);
}

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = (hex || "#ffffff").replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      return [r / 255, g / 255, b / 255];
    }
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      return [r / 255, g / 255, b / 255];
    }
  }
  return [1, 1, 1];
}

export function buildCssFilterFallback(s: VideoShaderSettings): string {
  const parts: string[] = [];
  const brightnessMul =
    Math.max(0.05, 1 + s.brightness / 100) *
    Math.pow(2, s.exposure * 0.65) *
    Math.min(1, Math.max(0.1, s.peakWhiteLimit));
  if (Math.abs(brightnessMul - 1) > 0.01) {
    parts.push(`brightness(${brightnessMul.toFixed(3)})`);
  }
  const contrastMul = Math.max(0.1, 1 + s.contrast / 100);
  if (Math.abs(contrastMul - 1) > 0.01) {
    parts.push(`contrast(${contrastMul.toFixed(3)})`);
  }
  let satMul = Math.max(0, 1 + (s.saturation + s.vibrance * 0.5) / 100);
  if (s.channelMode === "greyscale" || s.bwThresholdEnabled) {
    satMul = 0;
  }
  if (Math.abs(satMul - 1) > 0.01) {
    parts.push(`saturate(${satMul.toFixed(3)})`);
  }
  if (Math.abs(s.hue) > 0.5) {
    parts.push(`hue-rotate(${Math.round(s.hue)}deg)`);
  }
  if (s.temperature > 5) {
    parts.push(`sepia(${Math.min(0.6, s.temperature / 200).toFixed(2)})`);
  }
  if (s.invert) {
    parts.push("invert(1)");
  }
  if (s.blur > 0.05) {
    parts.push(`blur(${s.blur.toFixed(1)}px)`);
  }
  return parts.length > 0 ? parts.join(" ") : "none";
}

const MODES_STORAGE_KEY = "stitch_dvr_picture_modes_v1";
const ACTIVE_MODE_STORAGE_KEY = "stitch_dvr_active_picture_mode_v1";
const OPTIMIZED_MIGRATION_KEY = "stitch_dvr_picture_modes_migrated_optimized_v1";
const SPLIT_SCREEN_STORAGE_KEY = "stitch_dvr_split_screen_v1";

export function loadSplitScreenState(): SplitScreenState {
  try {
    const raw = safeLocalStorage.getItem(SPLIT_SCREEN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          enabled: Boolean(parsed.enabled),
          orientation: parsed.orientation === "horizontal" ? "horizontal" : "vertical",
          pos:
            typeof parsed.pos === "number" && !isNaN(parsed.pos)
              ? Math.max(0.05, Math.min(0.95, parsed.pos))
              : 0.5,
          compareTarget: parsed.compareTarget === "liquidflow" ? "liquidflow" : "color",
          splitSwapped: Boolean(parsed.splitSwapped),
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { ...DEFAULT_SPLIT_SCREEN_STATE };
}

export function saveSplitScreenState(state: SplitScreenState): void {
  try {
    safeLocalStorage.setItem(
      SPLIT_SCREEN_STORAGE_KEY,
      JSON.stringify({
        enabled: Boolean(state.enabled),
        orientation: state.orientation === "horizontal" ? "horizontal" : "vertical",
        pos: Math.max(0.05, Math.min(0.95, state.pos)),
        compareTarget: state.compareTarget === "liquidflow" ? "liquidflow" : "color",
        splitSwapped: Boolean(state.splitSwapped),
      }),
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export interface StoredPictureModesState {
  presets: PictureModePreset[];
  activeModeId: string;
}

export function loadPictureModesState(): StoredPictureModesState {
  const factoryPresets = createFactoryBuiltInPresets();
  try {
    const raw = safeLocalStorage.getItem(MODES_STORAGE_KEY);
    const savedActive = safeLocalStorage.getItem(ACTIVE_MODE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        let sanitized: PictureModePreset[] = parsed
          .filter((p) => p && typeof p.id === "string" && typeof p.name === "string")
          .map((p) => ({
            id: p.id,
            name: p.name,
            isBuiltIn: Boolean(p.isBuiltIn),
            factoryKey: p.factoryKey,
            description: p.description,
            settings: normalizeShaderSettings(p.settings),
          }));

        // Inject newly added "Optimized" preset once for users with older saved lists
        const alreadyMigrated = safeLocalStorage.getItem(OPTIMIZED_MIGRATION_KEY) === "1";
        if (!alreadyMigrated) {
          const hasOptimized = sanitized.some(
            (p) => p.id === "builtin_optimized" || p.factoryKey === "optimized",
          );
          if (!hasOptimized) {
            const optimizedPreset = factoryPresets.find((p) => p.factoryKey === "optimized");
            if (optimizedPreset) {
              const defaultIdx = sanitized.findIndex((p) => p.factoryKey === "default");
              const insertAt = defaultIdx >= 0 ? defaultIdx + 1 : 0;
              sanitized = [
                ...sanitized.slice(0, insertAt),
                optimizedPreset,
                ...sanitized.slice(insertAt),
              ];
              safeLocalStorage.setItem(MODES_STORAGE_KEY, JSON.stringify(sanitized));
            }
          }
          safeLocalStorage.setItem(OPTIMIZED_MIGRATION_KEY, "1");
        }

        if (sanitized.length > 0) {
          const activeExists = sanitized.some((p) => p.id === savedActive);
          const resolvedActive = activeExists && savedActive ? savedActive : sanitized[0].id;
          if (!savedActive || !activeExists) {
            safeLocalStorage.setItem(ACTIVE_MODE_STORAGE_KEY, resolvedActive);
          }
          return {
            presets: sanitized,
            activeModeId: resolvedActive,
          };
        }
      }
    }
  } catch {
    // Fallback to factory presets
  }
  const fallbackState: StoredPictureModesState = {
    presets: factoryPresets,
    activeModeId: "builtin_default",
  };
  try {
    safeLocalStorage.setItem(MODES_STORAGE_KEY, JSON.stringify(fallbackState.presets));
    safeLocalStorage.setItem(ACTIVE_MODE_STORAGE_KEY, fallbackState.activeModeId);
    safeLocalStorage.setItem(OPTIMIZED_MIGRATION_KEY, "1");
  } catch {
    // Ignore storage errors cleanly
  }
  return fallbackState;
}

export function savePictureModesState(presets: PictureModePreset[], activeModeId: string): void {
  try {
    safeLocalStorage.setItem(MODES_STORAGE_KEY, JSON.stringify(presets));
    safeLocalStorage.setItem(ACTIVE_MODE_STORAGE_KEY, activeModeId);
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function ensurePictureModesPersisted(): StoredPictureModesState {
  const state = loadPictureModesState();
  savePictureModesState(state.presets, state.activeModeId);
  return state;
}

export function exportVideoStudioJson(
  presets: PictureModePreset[],
  activeModeId: string,
): string {
  return JSON.stringify(
    {
      type: "stitch-dvr-video-studio",
      version: 1,
      exportedAt: new Date().toISOString(),
      activeModeId,
      presets,
    },
    null,
    2,
  );
}

export function parseAndNormalizeVideoStudioJson(rawText: string): StoredPictureModesState | null {
  try {
    const parsed = JSON.parse(rawText);
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.presets)
        ? parsed.presets
        : null;
    if (!rawList || rawList.length === 0) return null;

    const sanitized: PictureModePreset[] = rawList
      .filter((p: unknown): p is PictureModePreset => {
        if (!p || typeof p !== "object") return false;
        const candidate = p as Partial<PictureModePreset>;
        return typeof candidate.id === "string" && typeof candidate.name === "string";
      })
      .map((p) => ({
        id: p.id.trim() || `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: p.name.trim() || "Untitled Mode",
        isBuiltIn: Boolean(p.isBuiltIn),
        factoryKey: p.factoryKey,
        description: typeof p.description === "string" ? p.description : undefined,
        settings: normalizeShaderSettings(p.settings),
      }));

    if (sanitized.length === 0) return null;

    const candidateActive =
      !Array.isArray(parsed) && typeof parsed?.activeModeId === "string"
        ? parsed.activeModeId
        : sanitized[0].id;
    const activeExists = sanitized.some((p) => p.id === candidateActive);
    const resolvedActive = activeExists ? candidateActive : sanitized[0].id;

    savePictureModesState(sanitized, resolvedActive);
    try {
      safeLocalStorage.setItem(OPTIMIZED_MIGRATION_KEY, "1");
    } catch {
      // Ignore storage errors cleanly
    }

    return {
      presets: sanitized,
      activeModeId: resolvedActive,
    };
  } catch {
    return null;
  }
}
