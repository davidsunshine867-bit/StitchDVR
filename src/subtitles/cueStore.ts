import { trackLongJob } from "../services/longJobTracker";
import type React from "react";
import { safeLocalStorage } from "../utils";
import { isTauriEnvironment } from "../tauriWindowUtils";
import { invokeTauriCommand } from "../performanceSettings";
import {
  getMediaStem,
  guessSubtitleLanguage,
  parseSubtitleFile,
} from "./parsers";
import { CLEAN_LOOKS, COVER_LOOKS } from "./stylePresets";
import { decodeSubtitleBytes } from "./textDecoding";
import type {
  AudioTrackInfo,
  ChatLogCueRole,
  ChatLogLineEntry,
  DetachedCaptionsFullTrackPayload,
  DetachedCaptionsSyncPayload,
  EmbeddedSubtitleMeta,
  SubtitleCue,
  SubtitleHoldMode,
  SubtitlePositionOverride,
  SubtitleStyleConfig,
  SubtitleStylePreset,
  SubtitleTrack,
  SubtitleWorkstationSettings,
} from "./types";

const STORAGE_KEY = "stitch_dvr_subtitles_workstation_v1";
export const CAPTIONS_SYNC_CHANNEL = "stitchdvr-captions-sync";
export const GLOBAL_POSITION_OVERRIDE_KEY = "__global__";
export const SUBTITLE_SETTINGS_EVENT = "stitch-subtitle-settings-changed";

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleConfig = {
  fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
  fontSizePx: 28,
  fauxStrokePx: 0.25,
  textTransform: "none",
  shadowEnabled: true,
  shadowLayers: 3,
  shadowOffsetX: 0,
  shadowOffsetY: 2,
  shadowBlur: 6,
  shadowColor: "#000000",
  glowEnabled: false,
  glowRadius: 12,
  glowColor: "#38BDF8",
  glowIntensity: 0.65,
  strokeEnabled: true,
  strokeWidth: 1.4,
  strokeColor: "#000000",
  lineHeight: 1.32,
  maxWidthPct: 68,
  edgeFadeMs: 140,
  chatHistoryLines: 2,
  chatFutureLines: 1,
  chatBgEnabled: true,
  chatBgColor: "#09090B",
  chatBgOpacity: 0.62,
  chatBorderRadius: 12,
  chatPaddingX: 14,
  chatPaddingY: 8,
  chatLineGapPx: 6,
  chatBlurEnabled: true,
  chatFadeOlderHistory: false,
  chatHistoryColor: "#FB923C",
  chatHistorySizeScale: 0.86,
  chatHistoryOpacity: 0.88,
  chatHistoryFontWeight: 500,
  chatHistoryItalic: false,
  chatCurrentColor: "#FFFFFF",
  chatCurrentSizeScale: 1.0,
  chatCurrentOpacity: 1.0,
  chatCurrentFontWeight: 700,
  chatCurrentItalic: false,
  chatFutureColor: "#60A5FA",
  chatFutureSizeScale: 0.86,
  chatFutureOpacity: 0.85,
  chatFutureFontWeight: 500,
  chatFutureItalic: true,
  chatShowTimestamps: true,
  chatShowSpeakers: true,
  chatAlign: "center",
  chatFitWidth: false,
  chatAutoHide: false,
  chatSpeakerColor: "",
  coverEnabled: false,
  coverShape: "soft",
  coverColor: "#000000",
  coverOpacity: 0.3,
  coverBlurPx: 26,
  coverFeatherPx: 26,
  coverPadX: 40,
  coverPadY: 18,
  coverMinWidthPct: 50,
};

export const MIN_CAPTION_SCALE = 0.1;
export const MAX_CAPTION_SCALE = 100;
export const MIN_SUBTITLE_DELAY_MS = -3600000;
export const MAX_SUBTITLE_DELAY_MS = 3600000;
export const MIN_DURATION_BIAS = -50;
export const MAX_DURATION_BIAS = 100;

export function clampCaptionScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.round(Math.max(MIN_CAPTION_SCALE, Math.min(MAX_CAPTION_SCALE, scale)) * 100) / 100;
}

export function clampSubtitleDelayMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.round(Math.max(MIN_SUBTITLE_DELAY_MS, Math.min(MAX_SUBTITLE_DELAY_MS, ms)));
}

export function clampDurationBias(bias: number): number {
  if (!Number.isFinite(bias)) return 0;
  return Math.round(Math.max(MIN_DURATION_BIAS, Math.min(MAX_DURATION_BIAS, bias)) * 100) / 100;
}

/** Outlines, shadows and margins grow with the text, but slower, so huge captions stay crisp. */
function effectScale(scale: number): number {
  return scale > 1 ? Math.min(6, Math.sqrt(scale)) : 1;
}

/** Layer behind the caption box that hides captions which are part of the picture. */
export function buildCoverStyle(style: SubtitleStyleConfig, scale = 1): React.CSSProperties | null {
  if (!style.coverEnabled) return null;
  const k = effectScale(scale);
  const shape = style.coverShape ?? "soft";
  const blur = Math.max(0, Math.min(80, style.coverBlurPx ?? 26));
  const feather = Math.round(Math.max(0, style.coverFeatherPx ?? 26));
  const padX = Math.round((style.coverPadX ?? 40) * k);
  const padY = Math.round((style.coverPadY ?? 18) * k);
  const minWidth = Math.max(0, Math.min(100, style.coverMinWidthPct ?? 50));
  const filter = blur > 0 ? `blur(${blur}px)` : undefined;
  const down = `linear-gradient(to bottom, transparent, #000 ${feather}px, #000 calc(100% - ${feather}px), transparent)`;
  const across = `linear-gradient(to right, transparent, #000 ${feather * 2}px, #000 calc(100% - ${feather * 2}px), transparent)`;
  const mask = shape === "pill" || feather === 0 ? undefined : shape === "band" ? down : `${across}, ${down}`;
  // The faded edge must lie outside the text
  const edgeY = mask ? Math.max(padY, feather) : padY;
  const edgeX = mask && shape === "soft" ? Math.max(padX, feather * 2) : padX;
  return {
    position: "absolute",
    top: `-${edgeY}px`,
    bottom: `-${edgeY}px`,
    left: "50%",
    // cqw = 1% of the video area, see the container on the stage
    width: shape === "band" ? "250cqw" : `max(calc(100% + ${edgeX * 2}px), ${minWidth}cqw)`,
    transform: "translateX(-50%)",
    pointerEvents: "none",
    backgroundColor: hexToRgba(style.coverColor ?? "#000000", style.coverOpacity ?? 0.3),
    backdropFilter: filter,
    WebkitBackdropFilter: filter,
    borderRadius: shape === "pill" ? "999px" : undefined,
    maskImage: mask,
    WebkitMaskImage: mask,
    maskComposite: "intersect",
  };
}

const PLAIN_LINES: Partial<SubtitleStyleConfig> = {
  chatHistoryColor: "#E4E4E7",
  chatFutureColor: "#A1A1AA",
  chatFutureItalic: false,
  chatBgEnabled: false,
};

const ORIGINAL_PRESETS: SubtitleStylePreset[] = [
  { id: "cinema-clean", name: "Classic", builtIn: true, style: { ...DEFAULT_SUBTITLE_STYLE } },
  {
    id: "broadcast-box",
    name: "Broadcast Box",
    builtIn: true,
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      ...PLAIN_LINES,
      fontFamily: '"JetBrains Mono", "Consolas", ui-monospace, monospace',
      chatCurrentFontWeight: 600,
      chatBgEnabled: true,
      chatBgColor: "#000000",
      chatBgOpacity: 0.88,
      chatBorderRadius: 2,
      shadowEnabled: false,
    },
  },
  {
    id: "outline-only",
    name: "Transparent Outline",
    builtIn: true,
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      ...PLAIN_LINES,
      strokeWidth: 2.2,
      fauxStrokePx: 0.8,
      shadowLayers: 2,
      shadowBlur: 5,
    },
  },
  {
    id: "neon-glow",
    name: "Neon Cyan Glow",
    builtIn: true,
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      ...PLAIN_LINES,
      chatCurrentColor: "#E0F2FE",
      chatHistoryColor: "#7DD3FC",
      chatFutureColor: "#38BDF8",
      glowEnabled: true,
      glowRadius: 16,
      glowColor: "#0EA5E9",
      glowIntensity: 0.85,
      shadowLayers: 1,
      shadowBlur: 4,
    },
  },
  {
    id: "high-contrast-pill",
    name: "High-Contrast Amber",
    builtIn: true,
    style: {
      ...DEFAULT_SUBTITLE_STYLE,
      ...PLAIN_LINES,
      chatCurrentColor: "#FDE047",
      chatHistoryColor: "#EAB308",
      chatCurrentFontWeight: 800,
      chatBgEnabled: true,
      chatBgColor: "#000000",
      chatBgOpacity: 0.86,
      chatPaddingX: 22,
      chatPaddingY: 9,
      chatBorderRadius: 36,
      shadowLayers: 2,
      strokeWidth: 1,
    },
  },
];

/** All 99 looks: the five original ones, then the rest of the clean ones, then those that cover captions. */
export const BUILT_IN_STYLE_PRESETS: SubtitleStylePreset[] = [
  ...ORIGINAL_PRESETS.map((p) => ({ ...p, group: "clean" as const })),
  ...[...CLEAN_LOOKS, ...COVER_LOOKS].map(({ id, name, group, look }) => ({
    id,
    name,
    group,
    builtIn: true,
    style: { ...DEFAULT_SUBTITLE_STYLE, ...look },
  })),
];

const STYLE_KEYS = Object.keys(DEFAULT_SUBTITLE_STYLE) as Array<keyof SubtitleStyleConfig>;

export function findStylePreset(
  settings: Pick<SubtitleWorkstationSettings, "customPresets">,
  id: string | null,
): SubtitleStylePreset | null {
  if (!id) return null;
  return [...settings.customPresets, ...BUILT_IN_STYLE_PRESETS].find((p) => p.id === id) || null;
}

/** True when something was changed since this preset was chosen. */
export function isPresetAdjusted(
  current: SubtitleStyleConfig,
  scale: number,
  preset: SubtitleStylePreset,
): boolean {
  if (preset.scale !== undefined && Math.abs(preset.scale - scale) > 0.005) return true;
  const plain = applyStylePreset(current, preset);
  return STYLE_KEYS.some((key) => current[key] !== plain[key]);
}

/** A look changes colors, font and effects. How many lines there are, and where, stays as the user set it. */
export function applyStylePreset(
  current: SubtitleStyleConfig,
  preset: SubtitleStylePreset,
): SubtitleStyleConfig {
  if (!preset.builtIn) return { ...DEFAULT_SUBTITLE_STYLE, ...preset.style };
  const { chatHistoryLines, chatFutureLines, chatShowTimestamps, chatShowSpeakers } = current;
  const { chatFadeOlderHistory, chatAlign, chatFitWidth, chatAutoHide } = current;
  const { fontSizePx, maxWidthPct, lineHeight, edgeFadeMs, chatLineGapPx } = current;
  const { chatHistorySizeScale, chatCurrentSizeScale, chatFutureSizeScale } = current;
  return {
    ...preset.style,
    chatHistoryLines, chatFutureLines, chatShowTimestamps, chatShowSpeakers,
    chatFadeOlderHistory, chatAlign, chatFitWidth, chatAutoHide,
    fontSizePx, maxWidthPct, lineHeight, edgeFadeMs, chatLineGapPx,
    chatHistorySizeScale, chatCurrentSizeScale, chatFutureSizeScale,
  };
}

const CURRENT_DEFAULTS_REVISION = 3;

/** Style fields that only the former Overlay mode had. */
interface FormerOverlayStyle {
  textColor?: string;
  textOpacity?: number;
  overlayHistoryOpacity?: number;
  fontWeight?: number;
  italic?: boolean;
  bgEnabled?: boolean;
  bgColor?: string;
  bgOpacity?: number;
  bgPaddingX?: number;
  bgPaddingY?: number;
  bgBorderRadius?: number;
}

/** Until 1.1.56 there were two modes with separate settings. Whoever used Overlay keeps the look they had. */
function fromOverlayStyle(
  style: Partial<SubtitleStyleConfig> & FormerOverlayStyle,
  keepCount: number,
): SubtitleStyleConfig {
  const color = style.textColor ?? "#FFFFFF";
  const weight = style.fontWeight ?? 700;
  const italic = Boolean(style.italic);
  return {
    ...DEFAULT_SUBTITLE_STYLE,
    ...style,
    maxWidthPct: style.maxWidthPct ?? 82,
    chatHistoryLines: keepCount,
    chatFutureLines: 0,
    chatAutoHide: true,
    chatFitWidth: true,
    chatShowTimestamps: false,
    chatShowSpeakers: true,
    chatSpeakerColor: "#FCD34D",
    chatCurrentColor: color,
    chatCurrentOpacity: style.textOpacity ?? 1,
    chatCurrentSizeScale: 1,
    chatCurrentFontWeight: weight,
    chatCurrentItalic: italic,
    chatHistoryColor: color,
    chatHistoryOpacity: style.overlayHistoryOpacity ?? 0.8,
    chatHistorySizeScale: 0.88,
    chatHistoryFontWeight: weight,
    chatHistoryItalic: italic,
    chatBgEnabled: Boolean(style.bgEnabled),
    chatBgColor: style.bgColor ?? "#09090B",
    chatBgOpacity: style.bgOpacity ?? 0.68,
    chatPaddingX: style.bgPaddingX ?? 16,
    chatPaddingY: style.bgPaddingY ?? 7,
    chatBorderRadius: style.bgBorderRadius ?? 10,
  };
}

export const DEFAULT_WORKSTATION_SETTINGS: SubtitleWorkstationSettings = {
  enabled: true,
  displayMode: "chatlog",
  holdMode: "off",
  preferredLanguage: "en",
  autoDiscoverLocal: true,
  showSnapGuides: true,
  subtitleDelayMs: 0,
  audioDelayMs: 0,
  subtitleDurationScaleBias: 2,
  chatScrollDirection: "scroll-up",
  defaultsRevision: CURRENT_DEFAULTS_REVISION,
  activeStyle: { ...DEFAULT_SUBTITLE_STYLE },
  activePresetId: "cinema-clean",
  customPresets: [],
  recentPresetIds: [],
  positionOverrides: {},
};

export function loadSubtitleSettings(): SubtitleWorkstationSettings {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKSTATION_SETTINGS, activeStyle: { ...DEFAULT_SUBTITLE_STYLE } };
    const parsed = JSON.parse(raw);
    const revision = Number.isFinite(parsed.defaultsRevision) ? Number(parsed.defaultsRevision) : 0;
    const customPresets: SubtitleStylePreset[] = Array.isArray(parsed.customPresets) ? parsed.customPresets : [];
    let style = { ...DEFAULT_SUBTITLE_STYLE, ...(parsed.activeStyle || {}) } as SubtitleStyleConfig;
    let bias = Number.isFinite(parsed.subtitleDurationScaleBias)
      ? clampDurationBias(Number(parsed.subtitleDurationScaleBias))
      : 2;
    let direction = parsed.chatScrollDirection === "scroll-down" ? "scroll-down" : "scroll-up";
    let presets = customPresets;
    let activePresetId: string | null = parsed.activePresetId ?? null;

    if (revision < 3) {
      // Very old installs were put in Overlay without a background box
      const usedOverlay = revision < 2 || parsed.displayMode === "overlay" || !parsed.displayMode;
      const keep = Number.isFinite(parsed.overlayKeepCount)
        ? Math.max(0, Math.min(5, Math.round(Number(parsed.overlayKeepCount))))
        : 1;
      const convert = (old: Partial<SubtitleStyleConfig>): SubtitleStyleConfig =>
        usedOverlay
          ? fromOverlayStyle(old, keep)
          : // These lines were never wider than 68% whatever the setting said
            { ...DEFAULT_SUBTITLE_STYLE, ...old, maxWidthPct: Math.min(68, old.maxWidthPct ?? 68) };
      style = convert(
        revision < 2 ? { ...(parsed.activeStyle || {}), bgEnabled: false } : parsed.activeStyle || {},
      );
      presets = customPresets.map((p) => ({ ...p, style: convert(p.style || {}) })).reverse();
      if (usedOverlay) direction = parsed.overlayScrollDirection === "scroll-up" ? "scroll-up" : "scroll-down";
      if (usedOverlay) activePresetId = null;
      if (revision < 2) bias = 2;
      // "Hold" and "Display Time" did the same thing twice; one setting is left
      if (parsed.holdMode === "until-next") {
        style = { ...style, chatAutoHide: false };
      } else if (parsed.holdMode && parsed.holdMode !== "off") {
        const factor = parseFloat(parsed.holdMode) * durationBiasToMultiplier(bias);
        bias = Math.max(-3, Math.min(3, factor >= 1 ? (factor - 1) * 2 : (1 - 1 / factor) * 2));
      }
    }

    return {
      ...DEFAULT_WORKSTATION_SETTINGS,
      ...parsed,
      displayMode: parsed.displayMode === "detached" && revision >= 2 ? "detached" : "chatlog",
      holdMode: "off",
      subtitleDelayMs: Number.isFinite(parsed.subtitleDelayMs) ? Number(parsed.subtitleDelayMs) : 0,
      audioDelayMs: Number.isFinite(parsed.audioDelayMs) ? Number(parsed.audioDelayMs) : 0,
      subtitleDurationScaleBias: bias,
      chatScrollDirection: direction as SubtitleWorkstationSettings["chatScrollDirection"],
      defaultsRevision: CURRENT_DEFAULTS_REVISION,
      activeStyle: style,
      activePresetId,
      customPresets: presets,
      recentPresetIds: Array.isArray(parsed.recentPresetIds) ? parsed.recentPresetIds : [],
      positionOverrides:
        parsed.positionOverrides && typeof parsed.positionOverrides === "object"
          ? parsed.positionOverrides
          : {},
    };
  } catch {
    return { ...DEFAULT_WORKSTATION_SETTINGS, activeStyle: { ...DEFAULT_SUBTITLE_STYLE } };
  }
}

/**
 * Language tag and font stack for a caption line. Without them Windows may draw Traditional Chinese with a
 * Simplified Chinese (or Japanese) font, which has different shapes for many characters.
 */
export function getCaptionScriptProps(
  script: "zh-Hant" | "zh-Hans" | null | undefined,
  fontFamily: string,
): { lang?: string; fontFamily: string } {
  if (!script) return { fontFamily };
  const cjk =
    script === "zh-Hant"
      ? '"Microsoft JhengHei UI", "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", "Noto Sans CJK TC", PMingLiU, MingLiU-ExtB'
      : '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Noto Sans CJK SC", SimSun';
  // Keep the chosen font for Latin letters, and put the Chinese fonts ahead of the generic fallbacks
  const named = fontFamily
    .split(",")
    .map((f) => f.trim())
    .filter((f) => f && !/^(?:system-ui|ui-monospace|sans-serif|serif|monospace)$/.test(f));
  return { lang: script, fontFamily: [...named, cjk, "sans-serif"].join(", ") };
}

export function saveSubtitleSettings(next: SubtitleWorkstationSettings): void {
  try {
    safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota failures
  }
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(SUBTITLE_SETTINGS_EVENT, { detail: next }));
    }
  } catch {
    // ignore event dispatch failures
  }
}

export function getOverrideKey(albumName: string | null | undefined, trackId: string | null): string {
  const scope = (albumName || "global").toLowerCase().trim();
  const t = (trackId || "default").toLowerCase().trim();
  return `${scope}::${t}`;
}

export function hexToRgba(hex: string, opacity: number): string {
  const clean = hex.replace("#", "").trim();
  let r = 0;
  let g = 0;
  let b = 0;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 0;
    g = parseInt(clean[1] + clean[1], 16) || 0;
    b = parseInt(clean[2] + clean[2], 16) || 0;
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16) || 0;
    g = parseInt(clean.slice(2, 4), 16) || 0;
    b = parseInt(clean.slice(4, 6), 16) || 0;
  }
  const a = Math.max(0, Math.min(1, opacity));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

function buildCaptionTextShadow(style: SubtitleStyleConfig, color: string, k: number): string {
  const shadows: string[] = [];

  if (style.shadowEnabled) {
    const layers = Math.max(1, Math.min(3, Math.round(style.shadowLayers || 1)));
    for (let i = 1; i <= layers; i++) {
      const mult = i === 1 ? 1 : i === 2 ? 1.6 : 2.3;
      const ox = (style.shadowOffsetX * mult * k).toFixed(1);
      const oy = (style.shadowOffsetY * mult * k).toFixed(1);
      const bl = (style.shadowBlur * mult * k).toFixed(1);
      const op = i === 1 ? 0.92 : i === 2 ? 0.65 : 0.4;
      shadows.push(`${ox}px ${oy}px ${bl}px ${hexToRgba(style.shadowColor, op)}`);
    }
  }

  if (style.glowEnabled && style.glowRadius > 0 && style.glowIntensity > 0) {
    const r1 = Math.max(1, style.glowRadius * k * 0.5).toFixed(1);
    const r2 = Math.max(2, style.glowRadius * k).toFixed(1);
    const r3 = Math.max(3, style.glowRadius * k * 1.6).toFixed(1);
    const i1 = Math.min(1, style.glowIntensity);
    const i2 = Math.min(1, style.glowIntensity * 0.72);
    const i3 = Math.min(1, style.glowIntensity * 0.45);
    shadows.push(`0 0 ${r1}px ${hexToRgba(style.glowColor, i1)}`);
    shadows.push(`0 0 ${r2}px ${hexToRgba(style.glowColor, i2)}`);
    shadows.push(`0 0 ${r3}px ${hexToRgba(style.glowColor, i3)}`);
  }

  // Faux thickness micro-halo so users can thicken any font even without variable font weights
  if (style.fauxStrokePx > 0.05) {
    const f = (Math.min(3, style.fauxStrokePx * 0.38) * k).toFixed(2);
    const c = hexToRgba(color, 0.9);
    shadows.push(`${f}px 0 0 ${c}`, `-${f}px 0 0 ${c}`, `0 ${f}px 0 ${c}`, `0 -${f}px 0 ${c}`);
  }

  return shadows.length > 0 ? shadows.join(", ") : "none";
}

export function buildChatLogBoxStyle(
  style: SubtitleStyleConfig,
  scaleOverride = 1,
): React.CSSProperties {
  const scaleClamped = Math.min(1.5, Math.max(0.7, scaleOverride));
  const bgEnabled = style.chatBgEnabled;
  const bgColor = style.chatBgColor;
  const bgOpacity = Math.max(0, Math.min(1, style.chatBgOpacity));
  const radius = style.chatBorderRadius;
  const padX = Math.round(style.chatPaddingX * scaleClamped);
  const padY = Math.round(style.chatPaddingY * scaleClamped);
  const blur = style.chatBlurEnabled ?? true;

  return {
    backgroundColor: bgEnabled && bgOpacity > 0.005 ? hexToRgba(bgColor, bgOpacity) : "transparent",
    padding: bgEnabled ? `${padY}px ${padX}px` : "2px 4px",
    borderRadius: `${radius}px`,
    width: "100%",
    maxWidth: "100%",
    gap: `${Math.max(0, Math.round(style.chatLineGapPx ?? 6))}px`,
    transition:
      style.edgeFadeMs > 0
        ? `opacity ${style.edgeFadeMs}ms ease, transform ${style.edgeFadeMs}ms ease, background-color 140ms ease`
        : "none",
    backdropFilter:
      bgEnabled && blur && bgOpacity > 0.08 && bgOpacity < 0.94 ? "blur(6px)" : undefined,
  };
}

export function buildChatLogLineStyle(
  style: SubtitleStyleConfig,
  role: ChatLogCueRole,
  scaleOverride = 1,
  distance = 0,
): React.CSSProperties {
  const color =
    role === "history"
      ? style.chatHistoryColor ?? "#FB923C"
      : role === "future"
        ? style.chatFutureColor ?? "#60A5FA"
        : style.chatCurrentColor ?? "#FFFFFF";
  const sizeScale =
    role === "history"
      ? style.chatHistorySizeScale ?? 0.86
      : role === "future"
        ? style.chatFutureSizeScale ?? 0.86
        : style.chatCurrentSizeScale ?? 1.0;
  const baseOpacity =
    role === "history"
      ? style.chatHistoryOpacity ?? 0.88
      : role === "future"
        ? style.chatFutureOpacity ?? 0.85
        : style.chatCurrentOpacity ?? 1.0;
  const fontWeight =
    role === "history"
      ? style.chatHistoryFontWeight ?? 500
      : role === "future"
        ? style.chatFutureFontWeight ?? 500
        : style.chatCurrentFontWeight ?? 700;
  const italic =
    role === "history"
      ? Boolean(style.chatHistoryItalic)
      : role === "future"
        ? Boolean(style.chatFutureItalic)
        : Boolean(style.chatCurrentItalic);

  const fadeFactor =
    role === "history" && style.chatFadeOlderHistory && distance > 0
      ? Math.max(0.35, 1 - distance * 0.16)
      : 1;
  const finalOpacity = Math.max(0, Math.min(1, baseOpacity * fadeFactor));
  const strokeWidth = style.strokeEnabled ? style.strokeWidth * effectScale(scaleOverride) : 0;
  const fontPx = Math.max(4, style.fontSizePx * scaleOverride * sizeScale);

  return {
    fontFamily: style.fontFamily,
    fontSize: `${fontPx.toFixed(1)}px`,
    fontWeight,
    fontStyle: italic ? "italic" : "normal",
    textTransform: style.textTransform,
    color,
    // On the whole line, so its outline and shadow fade together with the letters
    opacity: finalOpacity,
    lineHeight: style.lineHeight,
    textShadow: buildCaptionTextShadow(style, color, effectScale(scaleOverride)),
    WebkitTextStroke:
      strokeWidth > 0 ? `${strokeWidth.toFixed(2)}px ${style.strokeColor}` : undefined,
    paintOrder: strokeWidth > 0 ? ("stroke fill" as any) : undefined,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    transition:
      style.edgeFadeMs > 0
        ? `opacity ${style.edgeFadeMs}ms ease, color ${style.edgeFadeMs}ms ease, font-size ${style.edgeFadeMs}ms ease`
        : "none",
  };
}

/**
 * Converts a user-facing bias into a cue duration multiplier:
 *   -3 -> 0.40x duration (2.5x faster)
 *   -2 -> 0.50x duration (2.0x faster)
 *    0 -> 1.00x duration (normal)
 *   +2 -> 2.00x duration (stays 2.0x longer)
 *   +3 -> 2.50x duration (stays 2.5x longer)
 *   +10 -> 6.00x duration (stays 6.0x longer)
 */
export function durationBiasToMultiplier(bias: number): number {
  const clamped = clampDurationBias(bias);
  if (clamped === 0) return 1;
  if (clamped > 0) return 1 + clamped * 0.5;
  return 1 / (1 + Math.abs(clamped) * 0.5);
}

export function formatDurationBiasLabel(bias: number): string {
  const clamped = clampDurationBias(bias);
  if (Math.abs(clamped) < 0.01) return "Normal (1.0x)";
  const mult = durationBiasToMultiplier(clamped);
  const formatted = Number.isInteger(clamped) ? String(clamped) : clamped.toFixed(Math.abs(clamped * 10 % 1) > 0.01 ? 2 : 1);
  const sign = clamped > 0 ? `+${formatted}x` : `${formatted}x`;
  return `${sign} (${mult.toFixed(2)}x time)`;
}

export function getEffectiveCueEndSec(
  cues: SubtitleCue[],
  cueIndex: number,
  holdMode: SubtitleHoldMode,
  durationSpeedBias = 0,
): number {
  const cue = cues[cueIndex];
  if (!cue) return 0;
  const dur = Math.max(0.15, cue.endSec - cue.startSec);
  if (holdMode === "until-next") {
    // "until-next" holds cue on screen until the next cue starts (capped at +60s)
    const next = cues[cueIndex + 1];
    return next ? Math.max(cue.endSec, next.startSec) : cue.endSec + 60;
  }
  const holdMult =
    holdMode === "1.5x" ? 1.5 : holdMode === "2.0x" ? 2.0 : holdMode === "3.0x" ? 3.0 : 1.0;
  const biasMult = durationBiasToMultiplier(durationSpeedBias);
  return cue.startSec + Math.max(0.12, dur * holdMult * biasMult);
}

/** O(log N) binary search for latest cue whose startSec <= mediaTimeSec */
function findLastCueAtOrBefore(cues: SubtitleCue[], mediaTimeSec: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startSec <= mediaTimeSec) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export function getActiveCuesForTime(
  cues: SubtitleCue[],
  mediaTimeSec: number,
  holdMode: SubtitleHoldMode,
  durationSpeedBias = 0,
): SubtitleCue[] {
  if (!cues || cues.length === 0) return [];
  const lastIdx = findLastCueAtOrBefore(cues, mediaTimeSec);
  if (lastIdx < 0) return [];

  const active: SubtitleCue[] = [];
  // Scan backward up to 8 cues to capture overlapping/held cues cleanly in O(1)
  const minIdx = Math.max(0, lastIdx - 8);
  for (let i = minIdx; i <= lastIdx; i++) {
    const effEnd = getEffectiveCueEndSec(cues, i, holdMode, durationSpeedBias);
    if (mediaTimeSec >= cues[i].startSec && mediaTimeSec <= effEnd) {
      active.push(cues[i]);
    }
  }

  return active;
}

export function getChatLogCuesForTime(
  cues: SubtitleCue[],
  mediaTimeSec: number,
  maxLines: number,
): SubtitleCue[] {
  if (!cues || cues.length === 0) return [];
  const lastIdx = findLastCueAtOrBefore(cues, mediaTimeSec);
  if (lastIdx < 0) return [];
  const count = Math.max(1, Math.min(20, Math.round(maxLines || 6)));
  const startIdx = Math.max(0, lastIdx - count + 1);
  return cues.slice(startIdx, lastIdx + 1);
}

/**
 * Returns structured Chat Log lines grouped into:
 *   - historyLines (past cues above current)
 *   - 1 current line (cue at or most recently before mediaTimeSec)
 *   - futureLines (upcoming cues below current)
 */
export function getChatLogEntriesForTime(
  cues: SubtitleCue[],
  mediaTimeSec: number,
  historyLines: number,
  futureLines: number,
): ChatLogLineEntry[] {
  if (!cues || cues.length === 0) return [];
  const histCount = Math.max(0, Math.min(12, Math.round(historyLines ?? 2)));
  const futCount = Math.max(0, Math.min(12, Math.round(futureLines ?? 1)));
  const lastIdx = findLastCueAtOrBefore(cues, mediaTimeSec);
  const out: ChatLogLineEntry[] = [];

  if (lastIdx < 0) {
    // Before the first subtitle cue: preview upcoming future lines
    const end = Math.min(cues.length, futCount);
    for (let i = 0; i < end; i++) {
      out.push({ cue: cues[i], role: "future", distance: i });
    }
    return out;
  }

  // History lines (oldest first, top to bottom)
  const histStart = Math.max(0, lastIdx - histCount);
  for (let i = histStart; i < lastIdx; i++) {
    out.push({ cue: cues[i], role: "history", distance: lastIdx - 1 - i });
  }

  // Always 1 current line slot
  out.push({ cue: cues[lastIdx], role: "current", distance: 0 });

  // Future lines (closest upcoming first)
  const futEnd = Math.min(cues.length, lastIdx + 1 + futCount);
  for (let i = lastIdx + 1; i < futEnd; i++) {
    out.push({ cue: cues[i], role: "future", distance: i - (lastIdx + 1) });
  }

  return out;
}

/** Chat Log lines that are still within their display time, plus the upcoming ones while something is said. */
export function hideExpiredChatEntries(
  entries: ChatLogLineEntry[],
  cues: SubtitleCue[],
  mediaTimeSec: number,
  holdMode: SubtitleHoldMode,
  durationSpeedBias: number,
): ChatLogLineEntry[] {
  const onScreen = new Set(
    getActiveCuesForTime(cues, mediaTimeSec, holdMode, durationSpeedBias).map((c) => c.id),
  );
  if (onScreen.size === 0) return [];
  return entries.filter((e) => e.role === "future" || onScreen.has(e.cue.id));
}

const SAMPLE_LINES = [
  "These are the earlier lines.",
  "先前的字幕會顯示在這裡。",
  "This is the current line. 這是目前的字幕。",
  "And this line comes next.",
  "接下來的字幕會顯示在這裡。",
];

/** Lines shown on the video for a moment while styling, when there is no real caption to look at. */
export function buildSampleEntries(historyLines: number, futureLines: number): ChatLogLineEntry[] {
  const entry = (role: ChatLogCueRole, distance: number, step: number): ChatLogLineEntry => {
    const text = SAMPLE_LINES[(((2 + step) % 5) + 5) % 5];
    const startSec = Math.max(0, 60 + step * 4);
    return {
      role,
      distance,
      cue: { id: `sample-${step}`, rawIndex: step, startSec, endSec: startSec + 3, text, lines: [text], speaker: "Anna" },
    };
  };
  const out: ChatLogLineEntry[] = [];
  for (let i = Math.min(12, Math.round(historyLines)); i > 0; i--) out.push(entry("history", i - 1, -i));
  out.push(entry("current", 0, 0));
  for (let i = 1; i <= Math.min(12, Math.round(futureLines)); i++) out.push(entry("future", i - 1, i));
  return out;
}

/** Returns a lightweight slice of cues around the current playhead for BroadcastChannel ticks. */
export function getNearbyCuesWindow(
  cues: SubtitleCue[],
  mediaTimeSec: number,
  before = 15,
  after = 15,
): SubtitleCue[] {
  if (!cues || cues.length === 0) return [];
  const lastIdx = findLastCueAtOrBefore(cues, mediaTimeSec);
  const pivot = lastIdx < 0 ? 0 : lastIdx;
  const start = Math.max(0, pivot - before);
  const end = Math.min(cues.length, pivot + 1 + after);
  return cues.slice(start, end);
}

// ---------- Local-Only Tauri Desktop Discovery & Extraction ----------

interface DiscoveredSubtitleDto {
  path: string;
  fileName: string;
  content: string;
  /** Set instead of content when the file is not UTF-8 (Big5, GBK, UTF-16...) */
  rawBytes?: number[] | null;
  source: "sidecar";
}

interface ExtractedSubtitleDto {
  streamIndex: number;
  language: string;
  title: string;
  content: string;
}

export async function discoverLocalSubtitlesForMedia(
  mediaPath: string | null | undefined,
): Promise<SubtitleTrack[]> {
  if (!mediaPath || !isTauriEnvironment()) return [];
  try {
    const items = await invokeTauriCommand<DiscoveredSubtitleDto[]>(
      "discover_local_subtitles",
      { mediaPath },
    );
    if (!Array.isArray(items)) return [];
    const stem = getMediaStem(mediaPath);
    const tracks: SubtitleTrack[] = [];
    for (const item of items) {
      const { format, cues } = parseSubtitleFile(
        item.fileName,
        item.rawBytes ? decodeSubtitleBytes(item.rawBytes) : item.content,
      );
      if (cues.length === 0) continue;
      const lang = guessSubtitleLanguage(item.fileName, cues);
      tracks.push({
        id: `sidecar:${item.path}`,
        label: item.fileName,
        language: lang.label,
        format,
        source: "sidecar",
        mediaStem: stem,
        filePath: item.path,
        cues,
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

export async function probeEmbeddedSubtitlesForMedia(
  mediaPath: string | null | undefined,
): Promise<SubtitleTrack[]> {
  if (!mediaPath || !isTauriEnvironment()) return [];
  try {
    const items = await invokeTauriCommand<ExtractedSubtitleDto[]>(
      "probe_and_extract_embedded_subtitles",
      { mediaPath },
    );
    if (!Array.isArray(items)) return [];
    const stem = getMediaStem(mediaPath);
    const tracks: SubtitleTrack[] = [];
    for (const item of items) {
      const { format, cues } = parseSubtitleFile("embedded.vtt", item.content);
      if (cues.length === 0) continue;
      tracks.push({
        id: `embedded:${mediaPath}#${item.streamIndex}`,
        label: item.title || `Embedded Track #${item.streamIndex}`,
        language: item.language || "Unknown",
        format,
        source: "embedded",
        mediaStem: stem,
        filePath: mediaPath,
        streamIndex: item.streamIndex,
        cues,
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

interface EmbeddedAudioTrackDto {
  streamIndex: number;
  audioOrdinal: number;
  codec: string;
  language: string;
  title: string;
  channels: number;
  channelLayout: string;
  sampleRateHz?: number | null;
  bitRateKbps?: number | null;
  isDefault: boolean;
  isForced: boolean;
  isCommentary: boolean;
}

interface MediaTracksProbeDto {
  audioTracks: EmbeddedAudioTrackDto[];
  subtitleTracks: EmbeddedSubtitleMeta[];
  ffprobeAvailable: boolean;
  ffmpegAvailable: boolean;
}

export interface MediaTracksProbeOutput {
  audioTracks: AudioTrackInfo[];
  subtitleMetas: EmbeddedSubtitleMeta[];
  ffprobeAvailable: boolean;
  ffmpegAvailable: boolean;
}

export function formatMpcAudioLabel(track: AudioTrackInfo): string {
  const parts: string[] = [];
  if (track.codec && track.codec !== "unknown") parts.push(track.codec.toLowerCase());
  if (track.channelLayout) parts.push(track.channelLayout);
  if (track.bitRateKbps && track.bitRateKbps > 0) parts.push(`${track.bitRateKbps} kb/s`);
  const langTag = track.language && track.language !== "und" ? ` [${track.language}]` : "";
  const techTag = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  return `A: ${track.title}${langTag}${techTag}`;
}

export function formatMpcSubtitleLabel(label: string, language?: string, codecOrFormat?: string): string {
  const langTag = language && language !== "und" && language !== "Unknown" ? ` [${language}]` : "";
  const fmtTag = codecOrFormat ? ` (${codecOrFormat.toLowerCase()})` : "";
  return `S: ${label}${langTag}${fmtTag}`;
}

export function readNativeAudioTracks(videoEl: HTMLVideoElement | null | undefined): AudioTrackInfo[] {
  if (!videoEl) return [];
  const nativeList = (videoEl as any).audioTracks;
  if (!nativeList || typeof nativeList.length !== "number" || nativeList.length === 0) {
    return [];
  }
  const out: AudioTrackInfo[] = [];
  for (let i = 0; i < nativeList.length; i++) {
    const t = nativeList[i];
    if (!t) continue;
    out.push({
      id: `native:${i}`,
      source: "native",
      audioOrdinal: i,
      nativeTrackIndex: i,
      codec: "native",
      language: String(t.language || "und"),
      title: String(t.label || `Audio Track #${i + 1}`),
      channels: 0,
      channelLayout: "",
      isDefault: i === 0,
      isActiveNative: Boolean(t.enabled),
    });
  }
  return out;
}

export async function probeMediaTracks(
  mediaPath: string | null | undefined,
): Promise<MediaTracksProbeOutput> {
  if (!mediaPath || !isTauriEnvironment()) {
    return {
      audioTracks: [],
      subtitleMetas: [],
      ffprobeAvailable: false,
      ffmpegAvailable: false,
    };
  }
  try {
    const res = await invokeTauriCommand<MediaTracksProbeDto>("probe_media_tracks", {
      mediaPath,
    });
    const audioTracks: AudioTrackInfo[] = Array.isArray(res?.audioTracks)
      ? res.audioTracks.map((t) => ({
          id: `embedded-audio:${mediaPath}#${t.streamIndex}`,
          source: "embedded",
          streamIndex: t.streamIndex,
          audioOrdinal: t.audioOrdinal,
          codec: t.codec,
          language: t.language,
          title: t.title,
          channels: t.channels,
          channelLayout: t.channelLayout,
          sampleRateHz: t.sampleRateHz ?? undefined,
          bitRateKbps: t.bitRateKbps ?? undefined,
          isDefault: t.isDefault,
          isForced: t.isForced,
          isCommentary: t.isCommentary,
        }))
      : [];
    const subtitleMetas: EmbeddedSubtitleMeta[] = Array.isArray(res?.subtitleTracks)
      ? res.subtitleTracks
      : [];
    return {
      audioTracks,
      subtitleMetas,
      ffprobeAvailable: Boolean(res?.ffprobeAvailable),
      ffmpegAvailable: Boolean(res?.ffmpegAvailable),
    };
  } catch {
    return {
      audioTracks: [],
      subtitleMetas: [],
      ffprobeAvailable: false,
      ffmpegAvailable: false,
    };
  }
}

export async function extractSingleEmbeddedSubtitle(
  mediaPath: string,
  meta: EmbeddedSubtitleMeta,
): Promise<SubtitleTrack | null> {
  if (!mediaPath || !isTauriEnvironment()) return null;
  try {
    const item = await invokeTauriCommand<ExtractedSubtitleDto>(
      "extract_single_embedded_subtitle",
      { mediaPath, streamIndex: meta.streamIndex },
    );
    const { format, cues } = parseSubtitleFile("embedded.vtt", item.content);
    if (cues.length === 0) return null;
    return {
      id: `embedded:${mediaPath}#${meta.streamIndex}`,
      label: meta.title || `Subtitle #${meta.streamIndex}`,
      language: meta.language || "und",
      format,
      source: "embedded",
      mediaStem: getMediaStem(mediaPath),
      filePath: mediaPath,
      streamIndex: meta.streamIndex,
      isDefault: meta.isDefault,
      cues,
    };
  } catch {
    return null;
  }
}

export async function extractEmbeddedAudioTrack(
  mediaPath: string,
  streamIndex: number,
): Promise<{ ok: boolean; path?: string; cached?: boolean; error?: string }> {
  if (!mediaPath) return { ok: false, error: "No active local media file path available." };
  if (!isTauriEnvironment()) {
    return {
      ok: false,
      error: "Switching embedded MKV audio tracks requires the StitchDVR desktop app with FFmpeg.",
    };
  }
  try {
    const res = await invokeTauriCommand<{ path: string; streamIndex: number; cached: boolean }>(
      "extract_embedded_audio_track",
      { mediaPath, streamIndex },
    );
    return { ok: true, path: res.path, cached: res.cached };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || String(err) || "Failed to extract embedded audio track.",
    };
  }
}

export async function generateLocalWhisperTrack(
  mediaPath: string | null | undefined,
  language?: string,
): Promise<{ ok: boolean; track?: SubtitleTrack; error?: string }> {
  if (!mediaPath) {
    return { ok: false, error: "No active local media file path available." };
  }
  if (!isTauriEnvironment()) {
    return {
      ok: false,
      error: "Offline Whisper transcription requires the StitchDVR desktop app with a local whisper.cpp binary.",
    };
  }
  try {
    const item = await trackLongJob(invokeTauriCommand<ExtractedSubtitleDto>(
      "generate_whisper_subtitles",
      { mediaPath, language: language || null },
    ));
    const { format, cues } = parseSubtitleFile("whisper.srt", item.content);
    if (cues.length === 0) {
      return { ok: false, error: "Whisper completed but produced no subtitle cues." };
    }
    return {
      ok: true,
      track: {
        id: `whisper:${mediaPath}:${Date.now()}`,
        label: item.title || "Offline Whisper Captions",
        language: item.language || language || "Auto",
        format,
        source: "whisper",
        mediaStem: getMediaStem(mediaPath),
        filePath: mediaPath,
        cues,
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || String(err) || "Local Whisper is not installed.",
    };
  }
}

export async function openTauriDetachedCaptionsWindow(): Promise<{ ok: boolean; error?: string }> {
  if (!isTauriEnvironment()) return { ok: false, error: "Not running in desktop app." };
  try {
    await invokeTauriCommand("open_detached_captions_window");
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) || "Failed to open captions window." };
  }
}

export async function setTauriDetachedCaptionsAlwaysOnTop(alwaysOnTop: boolean): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    await invokeTauriCommand("set_detached_captions_always_on_top", { alwaysOnTop });
    return true;
  } catch {
    return false;
  }
}

/** Boosts all active & upcoming caption FFmpeg/ffprobe processes to HIGH_PRIORITY_CLASS on Windows. */
export async function setCaptionPriorityBoost(boost: boolean): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invokeTauriCommand("set_caption_priority_boost", { boost });
  } catch {
    // ignore on older runtimes
  }
}

// ---------- Cross-Window BroadcastChannel Sync ----------

let sharedSyncChannel: BroadcastChannel | null = null;

function getSyncChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  if (!sharedSyncChannel) {
    sharedSyncChannel = new BroadcastChannel(CAPTIONS_SYNC_CHANNEL);
  }
  return sharedSyncChannel;
}

export function broadcastCaptionsSync(payload: DetachedCaptionsSyncPayload): void {
  try {
    getSyncChannel()?.postMessage(payload);
  } catch {
    // ignore clone/channel errors
  }
}

export function broadcastCaptionsFullTrack(payload: DetachedCaptionsFullTrackPayload): void {
  try {
    getSyncChannel()?.postMessage(payload);
  } catch {
    // ignore clone/channel errors
  }
}

export function requestCaptionsSync(): void {
  try {
    getSyncChannel()?.postMessage({ type: "captions-request-sync" });
  } catch {
    // ignore
  }
}

export function subscribeCaptionsSync(
  handler: (payload: DetachedCaptionsSyncPayload) => void,
  onFullTrack?: (payload: DetachedCaptionsFullTrackPayload) => void,
  onRequestSync?: () => void,
): () => void {
  const ch = getSyncChannel();
  if (!ch) return () => {};
  const onMsg = (ev: MessageEvent) => {
    const data = ev.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "captions-sync") {
      handler(data as DetachedCaptionsSyncPayload);
    } else if (data.type === "captions-full-track" && onFullTrack) {
      onFullTrack(data as DetachedCaptionsFullTrackPayload);
    } else if (data.type === "captions-request-sync" && onRequestSync) {
      onRequestSync();
    }
  };
  ch.addEventListener("message", onMsg);
  return () => ch.removeEventListener("message", onMsg);
}
