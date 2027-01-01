import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Clock,
  Plus,
  Minus,
  X,
  Palette,
  ChevronDown,
  Check,
  Sliders,
  Move,
  Sparkles,
  RotateCcw,
  Code,
  Watch,
  Compass,
  Info,
  Layers,
  HelpCircle,
  Clapperboard,
  Film,
} from "lucide-react";
import { usePlayerConfigStorage } from "../utils/playerConfigStore";
import { formatLocation, LOCATION_FORMATS, LOCATION_TOKENS, type LocationFormat, type LocationParts } from "../locationText";
import {
  ClockStylePreset,
  DecimalPrecision,
  formatWithCustomFormula,
  formatSecondsWithPrecision,
  DevianceFormatOption,
  DEVIANCE_FORMAT_PRESETS,
  DEVIANCE_CUSTOM_TOKENS,
  calculateDevianceBreakdown,
  formatDevianceString,
  getFrameFromSubsecondMs,
} from "../clockUtils";
import { ClockFormulaGuideModal } from "./ClockFormulaGuideModal";

export interface OverlayBounds {
  isOpen: boolean;
  top: number;
  bottom: number;
  left: number;
  right: number;
  isRightSide: boolean;
}

export interface DateTimeHudOverlayProps {
  timestamp: number;
  isOpen: boolean;
  onClose: () => void;
  isExpandedMode?: boolean;
  fps?: number;
  onBoundsChange?: (bounds: OverlayBounds | null) => void;
  onMenuOpenChange?: (isOpen: boolean) => void;
  hasActiveVideo?: boolean;
  videoElapsedSec?: number;
  videoDurationSec?: number;
  videoName?: string;
  viewElapsedSec?: number;
  viewDurationSec?: number;
  timelineSpanElapsedSec?: number;
  timelineSpanDurationSec?: number;
  /** Shows this place instead of a time, with settings of its own. */
  location?: LocationParts;
}

const CLOCK_PREFIX = "stitch_dvr_hud_";
const LOCATION_PREFIX = "stitch_dvr_hud_loc_";

/** The place text keeps the same settings as the clock under its own names. */
function useHudStorage(isLocation: boolean) {
  const storage = usePlayerConfigStorage();
  return useMemo(() => {
    const own = (key: string) => (isLocation ? key.replace(CLOCK_PREFIX, LOCATION_PREFIX) : key);
    const other = (key: string) => (isLocation ? key : key.replace(CLOCK_PREFIX, LOCATION_PREFIX));
    return {
      getItem: (key: string) => storage.getItem(own(key)),
      setItem: (key: string, value: string) => storage.setItem(own(key), value),
      /** What the clock has set, for the place text, and the other way round. */
      getOtherItem: (key: string) => storage.getItem(other(key)),
    };
  }, [storage, isLocation]);
}

export type DurationClockFormat =
  | "words"
  | "colon"
  | "words-pct"
  | "remaining"
  | "elapsed-only";

export type ViewDurationBasis = "footage" | "span";

function formatClockElapsedUnit(
  seconds: number,
  isTotal: boolean,
  colonStyle: boolean,
  includePrecision: boolean,
  precision: DecimalPrecision,
  fps: number,
): string {
  const safe = Math.max(0, isFinite(seconds) ? seconds : 0);
  const whole = Math.floor(safe);
  const msExact = (safe - whole) * 1000;
  const ms = Math.floor(msExact);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;

  let frac = "";
  let frameTag = "";
  if (!isTotal && includePrecision && precision !== "none") {
    if (precision === "tenths") frac = `.${Math.floor(ms / 100)}`;
    else if (precision === "centiseconds") frac = `.${String(Math.floor(ms / 10)).padStart(2, "0")}`;
    else if (precision === "milliseconds") frac = `.${String(ms).padStart(3, "0")}`;
    else if (precision === "frames") {
      const f = getFrameFromSubsecondMs(msExact, fps || 30);
      frameTag = ` [f:${String(f).padStart(2, "0")}]`;
    }
  }

  if (colonStyle) {
    const ssStr = String(s).padStart(2, "0");
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${ssStr}${frac}${frameTag}`;
    }
    return `${String(m).padStart(2, "0")}:${ssStr}${frac}${frameTag}`;
  }

  const sWithFrac = `${s}${frac}s${frameTag}`;
  if (h > 0) return `${h}h ${m}m ${sWithFrac}`;
  if (m > 0) return `${m}m ${sWithFrac}`;
  return sWithFrac;
}

export type ColorPreset =
  | "classic-white"
  | "amber-gold"
  | "cyber-emerald"
  | "retro-cyan"
  | "sunset-coral"
  | "lavender-neon"
  | "hot-pink"
  | "electric-lime"
  | "neon-yellow"
  | "sky-blue"
  | "crimson-red"
  | "vivid-violet"
  | "mint-turquoise"
  | "sunset-fuchsia"
  | "tangerine"
  | "ice-blue"
  | "gold-amber"
  | "minimal-silver"
  | "custom";

export type FontPreset =
  | "sans"
  | "mono"
  | "serif"
  | "condensed"
  | "retro-lcd"
  | "classic-roman"
  | "pilot-stencil";

export type DateFormatOption =
  | "long"
  | "short"
  | "weekday-long"
  | "weekday-short"
  | "iso"
  | "eu"
  | "us-numeric"
  | "eu-numeric";

export type TimeFormatOption =
  | "12h-sec"
  | "12h-nosec"
  | "24h-sec"
  | "24h-nosec"
  | "12h-ms"
  | "24h-ms";

export interface ColorPresetConfig {
  id: ColorPreset;
  label: string;
  hex: string;
  swatch: string;
  glowColor: string;
}

export const COLOR_PRESETS: ColorPresetConfig[] = [
  {
    id: "classic-white",
    label: "Classic White",
    hex: "#FFFFFF",
    swatch: "bg-white text-zinc-900",
    glowColor: "rgba(255, 255, 255, 0.45)",
  },
  {
    id: "amber-gold",
    label: "Amber Gold",
    hex: "#FBBF24",
    swatch: "bg-amber-400 text-black",
    glowColor: "rgba(251, 191, 36, 0.6)",
  },
  {
    id: "cyber-emerald",
    label: "Cyber Emerald",
    hex: "#34D399",
    swatch: "bg-emerald-400 text-black",
    glowColor: "rgba(52, 211, 153, 0.65)",
  },
  {
    id: "retro-cyan",
    label: "Retro Cyan (Indiglo)",
    hex: "#22D3EE",
    swatch: "bg-cyan-400 text-black",
    glowColor: "rgba(34, 211, 238, 0.65)",
  },
  {
    id: "sunset-coral",
    label: "Sunset Coral",
    hex: "#FB923C",
    swatch: "bg-orange-400 text-black",
    glowColor: "rgba(251, 146, 60, 0.6)",
  },
  {
    id: "lavender-neon",
    label: "Lavender Neon",
    hex: "#C084FC",
    swatch: "bg-purple-400 text-black",
    glowColor: "rgba(192, 132, 252, 0.6)",
  },
  {
    id: "hot-pink",
    label: "Hot Pink",
    hex: "#F43F5E",
    swatch: "bg-rose-500 text-white",
    glowColor: "rgba(244, 63, 94, 0.65)",
  },
  {
    id: "electric-lime",
    label: "Electric Lime",
    hex: "#A3E635",
    swatch: "bg-lime-400 text-black",
    glowColor: "rgba(163, 230, 53, 0.65)",
  },
  {
    id: "neon-yellow",
    label: "Neon Yellow",
    hex: "#FACC15",
    swatch: "bg-yellow-400 text-black",
    glowColor: "rgba(250, 204, 21, 0.65)",
  },
  {
    id: "sky-blue",
    label: "Sky Blue",
    hex: "#38BDF8",
    swatch: "bg-sky-400 text-black",
    glowColor: "rgba(56, 189, 248, 0.65)",
  },
  {
    id: "crimson-red",
    label: "Crimson Red",
    hex: "#EF4444",
    swatch: "bg-red-500 text-white",
    glowColor: "rgba(239, 68, 68, 0.65)",
  },
  {
    id: "vivid-violet",
    label: "Vivid Violet",
    hex: "#8B5CF6",
    swatch: "bg-violet-500 text-white",
    glowColor: "rgba(139, 92, 246, 0.65)",
  },
  {
    id: "mint-turquoise",
    label: "Mint Turquoise",
    hex: "#2DD4BF",
    swatch: "bg-teal-400 text-black",
    glowColor: "rgba(45, 212, 191, 0.65)",
  },
  {
    id: "sunset-fuchsia",
    label: "Sunset Fuchsia",
    hex: "#E879F9",
    swatch: "bg-fuchsia-400 text-black",
    glowColor: "rgba(232, 121, 249, 0.6)",
  },
  {
    id: "tangerine",
    label: "Tangerine",
    hex: "#EA580C",
    swatch: "bg-orange-600 text-white",
    glowColor: "rgba(234, 88, 12, 0.6)",
  },
  {
    id: "ice-blue",
    label: "Ice Blue",
    hex: "#BAE6FD",
    swatch: "bg-sky-200 text-zinc-900",
    glowColor: "rgba(186, 230, 253, 0.6)",
  },
  {
    id: "gold-amber",
    label: "Gold Amber",
    hex: "#D97706",
    swatch: "bg-amber-600 text-white",
    glowColor: "rgba(217, 119, 6, 0.6)",
  },
  {
    id: "minimal-silver",
    label: "Minimal Silver",
    hex: "#E4E4E7",
    swatch: "bg-zinc-300 text-zinc-900",
    glowColor: "rgba(228, 228, 231, 0.4)",
  },
];

export function hexToRgba(hex: string, alpha: number = 0.6): string {
  let c = hex.replace("#", "").trim();
  if (c.length === 3) {
    c = c.split("").map((x) => x + x).join("");
  }
  if (c.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = parseInt(c.substring(0, 2), 16);
  const g = parseInt(c.substring(2, 4), 16);
  const b = parseInt(c.substring(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return `rgba(255, 255, 255, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const FONT_PRESETS: { id: FontPreset; label: string; className: string }[] = [
  { id: "sans", label: "Clean Sans", className: "font-sans font-semibold tracking-normal" },
  { id: "mono", label: "Digital Mono", className: "font-mono font-bold tracking-wider" },
  { id: "retro-lcd", label: "Retro LCD", className: "font-mono font-black tracking-tight" },
  { id: "classic-roman", label: "Classic Roman", className: "font-serif italic font-medium tracking-wide" },
  { id: "pilot-stencil", label: "Pilot Stencil", className: "font-sans uppercase tracking-tight font-extrabold" },
];

export interface ClockStylePresetItem {
  id: ClockStylePreset;
  label: string;
  badge: string;
  category: "digital" | "analog" | "hybrid";
  previewSample: string;
  fontClass: string;
  previewStyle?: React.CSSProperties;
  styleDesc: string;
}

export const CLOCK_STYLE_PRESETS: ClockStylePresetItem[] = [
  {
    id: "digital-clean",
    label: "Digital Clean",
    badge: "Clean",
    category: "digital",
    previewSample: "12:45:00 PM",
    fontClass: "font-sans font-semibold tracking-normal text-white",
    styleDesc: "Modern minimalist crisp sans-serif",
  },
  {
    id: "simple-glow-text",
    label: "Simple Glow Text",
    badge: "Glow",
    category: "digital",
    previewSample: "12:45:00",
    fontClass: "font-mono font-black tracking-tight text-cyan-300",
    previewStyle: { textShadow: "0 0 8px rgba(6, 182, 212, 0.95), 0 0 16px rgba(6, 182, 212, 0.55)" },
    styleDesc: "Border-free glowing luminescent typography",
  },
  {
    id: "tube-clock",
    label: "Nixie Tube Glass Clock",
    badge: "Nixie",
    category: "digital",
    previewSample: "12:45:00",
    fontClass: "font-mono font-bold tracking-wider text-amber-500",
    previewStyle: { textShadow: "0 0 8px #ff8800, 0 0 18px #ff4400" },
    styleDesc: "Vintage warm glowing vacuum filament tubes",
  },
  {
    id: "digital-led",
    label: "3D Digital LED Clock",
    badge: "LED",
    category: "digital",
    previewSample: "12:45:00",
    fontClass: "font-mono font-black tracking-widest text-emerald-400 uppercase",
    previewStyle: { fontFamily: "Courier New, monospace", textShadow: "0 0 8px #10b981" },
    styleDesc: "Bold 7-segment illuminated wall clock",
  },
  {
    id: "retro-lcd",
    label: "Classic Indiglo LCD",
    badge: "LCD",
    category: "digital",
    previewSample: "12:45:00",
    fontClass: "font-mono font-black tracking-tight text-teal-300",
    previewStyle: { textShadow: "0 0 5px rgba(45, 212, 191, 0.7)" },
    styleDesc: "80s retro digital watch with teal backlight",
  },
  {
    id: "luxury-hand-watch",
    label: "Luxury Hand Watch",
    badge: "Luxury",
    category: "analog",
    previewSample: "XII • VI • 12:45",
    fontClass: "font-serif italic font-semibold text-amber-300",
    previewStyle: { textShadow: "0 0 6px rgba(251, 191, 36, 0.5)" },
    styleDesc: "Refined gold analog dial with serif accents",
  },
  {
    id: "train-engineer-pocket",
    label: "Engineer Pocket Watch",
    badge: "Pocket",
    category: "analog",
    previewSample: "POCKET • 12:45",
    fontClass: "font-serif font-bold text-amber-200",
    styleDesc: "Heritage locomotive pocket watch dial",
  },
  {
    id: "aviation-chrono",
    label: "Aviation Chrono",
    badge: "Chrono",
    category: "analog",
    previewSample: "AV-NAV 12:45",
    fontClass: "font-sans uppercase font-black text-zinc-100 tracking-wider",
    styleDesc: "High-contrast tactical cockpit flight gauge",
  },
  {
    id: "tactical-touch",
    label: "Tactical Dual Watch",
    badge: "Dual",
    category: "hybrid",
    previewSample: "SEC-OPS 12:45",
    fontClass: "font-mono uppercase font-bold text-cyan-400 tracking-wider",
    previewStyle: { textShadow: "0 0 6px rgba(34, 211, 238, 0.6)" },
    styleDesc: "Military hybrid dial with cyan digital HUD",
  },
  {
    id: "scientific-lab",
    label: "Scientific Lab Banner",
    badge: "Lab",
    category: "digital",
    previewSample: "[T:12:45:00]",
    fontClass: "font-mono font-bold uppercase text-amber-400 tracking-widest",
    previewStyle: { textShadow: "0 0 5px rgba(251, 191, 36, 0.5)" },
    styleDesc: "Telemetry experiment timestamp banner",
  },
  {
    id: "cyber-neon",
    label: "Cyber Neon Matrix",
    badge: "Neon",
    category: "digital",
    previewSample: "NEON 12:45:00",
    fontClass: "font-mono font-black uppercase text-cyan-300 tracking-widest",
    previewStyle: { textShadow: "0 0 8px rgba(34, 211, 238, 0.9), 0 0 18px rgba(34, 211, 238, 0.5)" },
    styleDesc: "Futuristic neon glowing cyber matrix",
  },
  {
    id: "golden-classic",
    label: "Golden Vintage Serif",
    badge: "Vintage",
    category: "digital",
    previewSample: "12:45:00 PM",
    fontClass: "font-serif italic font-semibold text-amber-300 tracking-wide",
    previewStyle: { textShadow: "0 0 6px rgba(251, 191, 36, 0.4)" },
    styleDesc: "Warm antique gold serif numerals",
  },
];

/** Watch dials only tell the time. */
const LOCATION_STYLES = CLOCK_STYLE_PRESETS.filter((style) => style.category === "digital").map((style) => ({
  ...style,
  label: style.label.replace(/ Clock$/, ""),
  previewSample: "Kyoto, Japan",
}));

export const DateTimeHudOverlay: React.FC<DateTimeHudOverlayProps> = ({
  timestamp,
  isOpen,
  onClose,
  isExpandedMode = false,
  fps = 30,
  onBoundsChange,
  onMenuOpenChange,
  hasActiveVideo,
  videoElapsedSec = 0,
  videoDurationSec = 0,
  videoName,
  viewElapsedSec = 0,
  viewDurationSec = 0,
  timelineSpanElapsedSec = 0,
  timelineSpanDurationSec = 0,
  location,
}) => {
  const isLocation = location !== undefined;
  const cfgStorage = useHudStorage(isLocation);
  const stylePresets = isLocation ? LOCATION_STYLES : CLOCK_STYLE_PRESETS;
  const [locationFormat, setLocationFormat] = useState<LocationFormat>(
    () => (cfgStorage.getItem("stitch_dvr_hud_place_format") as LocationFormat) || "city-country",
  );
  const [locationPattern, setLocationPattern] = useState(
    () => cfgStorage.getItem("stitch_dvr_hud_place_pattern") || "{CITY}, {COUNTRY}",
  );
  const [hideUnknown, setHideUnknown] = useState(() => cfgStorage.getItem("stitch_dvr_hud_place_hide_unknown") === "true");
  const didMountPersistRef = useRef(false);

  // Sizing state
  const [dateSize, setDateSize] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_hud_date_size");
    return saved ? Math.max(10, Math.min(60, Number(saved))) : 18;
  });

  const [timeSize, setTimeSize] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_hud_time_size");
    return saved ? Math.max(12, Math.min(84, Number(saved))) : 30;
  });

  const [watchDialScale, setWatchDialScale] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_hud_dial_scale");
    return saved ? Math.max(0.6, Math.min(3.0, Number(saved))) : 1.0;
  });

  // Clock Visual Theme / Watch Style Preset
  const [stylePreset, setStylePreset] = useState<ClockStylePreset>(() => {
    return (
      (cfgStorage.getItem("stitch_dvr_hud_style_preset") as ClockStylePreset) ||
      "digital-clean"
    );
  });
  const [isStyleDropdownOpen, setIsStyleDropdownOpen] = useState(false);
  const [isStyleCycleActive, setIsStyleCycleActive] = useState(false);
  const styleDropdownWrapperRef = useRef<HTMLDivElement | null>(null);
  const styleOptionRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const wheelDeltaAccumRef = useRef<number>(0);
  const lastWheelStepTimeRef = useRef<number>(0);
  const activeStylePreset = stylePreset;

  // Display Mode: "both", "dial_only", "digital_only"
  const [displayMode, setDisplayMode] = useState<"both" | "dial_only" | "digital_only">(() => {
    return (cfgStorage.getItem("stitch_dvr_hud_display_mode") as any) || "both";
  });

  // Decimal precision: none, tenths, centiseconds, milliseconds, frames
  const [decimalPrecision, setDecimalPrecision] = useState<DecimalPrecision>(() => {
    return (
      (cfgStorage.getItem("stitch_dvr_hud_decimal_precision") as DecimalPrecision) ||
      "centiseconds"
    );
  });

  // Custom Formula / Pattern mode
  const [useCustomFormula, setUseCustomFormula] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_use_custom_formula") === "true";
  });

  const [customFormula, setCustomFormula] = useState<string>(() => {
    return (
      cfgStorage.getItem("stitch_dvr_hud_custom_formula") ||
      "{WEEKDAY}, {MONTH} {D}, {YYYY}  •  {hh}:{mm}:{ss}.{cc} {AM/PM}"
    );
  });

  // Styling state
  const [colorPreset, setColorPreset] = useState<ColorPreset>(() => {
    return (cfgStorage.getItem("stitch_dvr_hud_color_preset") as ColorPreset) || "classic-white";
  });

  const [customColor, setCustomColor] = useState<string>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_custom_color") || "#00E5FF";
  });

  const [fontPreset, setFontPreset] = useState<FontPreset>(() => {
    return (cfgStorage.getItem("stitch_dvr_hud_font_preset") as FontPreset) || "sans";
  });

  const [dateFormat, setDateFormat] = useState<DateFormatOption>(() => {
    return (cfgStorage.getItem("stitch_dvr_hud_date_format") as DateFormatOption) || "long";
  });

  const [timeFormat, setTimeFormat] = useState<TimeFormatOption>(() => {
    return (cfgStorage.getItem("stitch_dvr_hud_time_format") as TimeFormatOption) || "12h-sec";
  });

  const [showDate, setShowDate] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_date") !== "false";
  });

  const [showTime, setShowTime] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_time") !== "false";
  });

  const [opacity, setOpacity] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_hud_opacity");
    return saved ? Number(saved) : 95;
  });

  const [showBackground, setShowBackground] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_background") !== "false";
  });

  // Time Display Sources: Video Playback Time, Current Time, Current Video Duration, Full View Duration
  const [showPlaybackTime, setShowPlaybackTime] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_playback_time") !== "false";
  });

  const [showCurrentTime, setShowCurrentTime] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_current_time") === "true";
  });

  const [showVideoDuration, setShowVideoDuration] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_video_duration") === "true";
  });

  const [showViewDuration, setShowViewDuration] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_view_duration") === "true";
  });

  const [durationFormat, setDurationFormat] = useState<DurationClockFormat>(() => {
    return (
      (cfgStorage.getItem("stitch_dvr_hud_duration_format") as DurationClockFormat) ||
      "words"
    );
  });

  const [viewDurationBasis, setViewDurationBasis] = useState<ViewDurationBasis>(() => {
    return (
      (cfgStorage.getItem("stitch_dvr_hud_view_duration_basis") as ViewDurationBasis) ||
      "footage"
    );
  });

  const [durationIncludePrecision, setDurationIncludePrecision] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_duration_precision") === "true";
  });

  const [showDurationBar, setShowDurationBar] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_duration_bar") === "true";
  });

  // Time Since Recorded (Deviance / Recording Age)
  const [showDeviance, setShowDeviance] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_show_deviance") === "true";
  });

  const [devianceFormat, setDevianceFormat] = useState<DevianceFormatOption>(() => {
    return (
      (cfgStorage.getItem("stitch_dvr_hud_deviance_format") as DevianceFormatOption) ||
      "compact-caps"
    );
  });

  const [devianceCustomPattern, setDevianceCustomPattern] = useState<string>(() => {
    return (
      cfgStorage.getItem("stitch_dvr_hud_deviance_custom_pattern") ||
      "{years}Y {months}Mo {days}D {hours}H"
    );
  });

  const [devianceLabel, setDevianceLabel] = useState<string>(() => {
    return cfgStorage.getItem("stitch_dvr_hud_deviance_label") || "Time Since Recorded";
  });

  // Live ticking current time for fallback and live clocks
  const [liveNow, setLiveNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (isLocation) return;
    const updateFreq =
      decimalPrecision === "centiseconds" || decimalPrecision === "milliseconds" || decimalPrecision === "tenths"
        ? 45
        : 500;
    const interval = setInterval(() => {
      setLiveNow(Date.now());
    }, updateFreq);
    return () => clearInterval(interval);
  }, [decimalPrecision, isLocation]);

  // Popovers & Modals
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const [isFormulaGuideOpen, setIsFormulaGuideOpen] = useState(false);

  useEffect(() => {
    onMenuOpenChange?.(isMenuOpen || isColorPickerOpen || isFormulaGuideOpen);
  }, [isMenuOpen, isColorPickerOpen, isFormulaGuideOpen, onMenuOpenChange]);

  // Positioning
  const [position, setPosition] = useState<{ xPercent: number; yPercent: number }>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_hud_position");
    try {
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.xPercent !== undefined && parsed.yPercent !== undefined) return parsed;
      }
    } catch {}
    return isLocation ? { xPercent: 2, yPercent: 22 } : { xPercent: 2, yPercent: 6 };
  });

  // Mouse hover & idle
  const [isMousedOver, setIsMousedOver] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const mouseLeaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isDraggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Auto-dismiss clock settings menu 1.5 seconds after mouse leaves window/overlay
  useEffect(() => {
    if (!isMenuOpen) {
      if (mouseLeaveTimerRef.current) {
        clearTimeout(mouseLeaveTimerRef.current);
        mouseLeaveTimerRef.current = null;
      }
      return;
    }

    const handleWindowMouseLeave = () => {
      if (mouseLeaveTimerRef.current) clearTimeout(mouseLeaveTimerRef.current);
      if (!isFormulaGuideOpen && !isStyleCycleActive && !isStyleDropdownOpen) {
        mouseLeaveTimerRef.current = setTimeout(() => {
          setIsMenuOpen(false);
        }, 1500);
      }
    };

    document.addEventListener("mouseleave", handleWindowMouseLeave);
    return () => {
      document.removeEventListener("mouseleave", handleWindowMouseLeave);
      if (mouseLeaveTimerRef.current) {
        clearTimeout(mouseLeaveTimerRef.current);
        mouseLeaveTimerRef.current = null;
      }
    };
  }, [isMenuOpen, isFormulaGuideOpen, isStyleCycleActive, isStyleDropdownOpen]);

  useEffect(() => {
    if (!isMenuOpen) {
      setIsStyleDropdownOpen(false);
      setIsStyleCycleActive(false);
    }
  }, [isMenuOpen]);

  const stepStylePreset = useCallback((delta: 1 | -1) => {
    setStylePreset((prev) => {
      const currentIndex = stylePresets.findIndex((p) => p.id === prev);
      const safeIndex = currentIndex === -1 ? 0 : currentIndex;
      const nextIndex = (safeIndex + delta + stylePresets.length) % stylePresets.length;
      return stylePresets[nextIndex].id;
    });
  }, [stylePresets]);

  // Scroll the selected watch style button into view inside the dropdown list
  useEffect(() => {
    if (!isStyleDropdownOpen) return;
    const btn = styleOptionRefs.current[stylePreset];
    if (btn) {
      btn.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [stylePreset, isStyleDropdownOpen]);

  // Keyboard ArrowUp/ArrowDown, Mouse Wheel cycling, and Click-Outside deactivation
  useEffect(() => {
    if (!isMenuOpen || (!isStyleCycleActive && !isStyleDropdownOpen)) return;

    const handleOutsideMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (styleDropdownWrapperRef.current && target && !styleDropdownWrapperRef.current.contains(target)) {
        setIsStyleCycleActive(false);
        setIsStyleDropdownOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        stepStylePreset(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        stepStylePreset(-1);
      } else if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        setIsStyleCycleActive(false);
        setIsStyleDropdownOpen(false);
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (!isStyleCycleActive) return;
      if (Math.abs(e.deltaY) < 1) return;
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - lastWheelStepTimeRef.current < 45) return;
      wheelDeltaAccumRef.current += e.deltaY;
      if (Math.abs(wheelDeltaAccumRef.current) >= 25) {
        const dir: 1 | -1 = wheelDeltaAccumRef.current > 0 ? 1 : -1;
        wheelDeltaAccumRef.current = 0;
        lastWheelStepTimeRef.current = now;
        stepStylePreset(dir);
      }
    };

    window.addEventListener("mousedown", handleOutsideMouseDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("wheel", handleWheel, { passive: false, capture: true });

    return () => {
      window.removeEventListener("mousedown", handleOutsideMouseDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("wheel", handleWheel, { capture: true } as EventListenerOptions);
    };
  }, [isMenuOpen, isStyleCycleActive, isStyleDropdownOpen, stepStylePreset]);

  // Save changes to localStorage
  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_date_size", String(dateSize));
  }, [dateSize, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_time_size", String(timeSize));
  }, [timeSize, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_dial_scale", String(watchDialScale));
  }, [watchDialScale, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_style_preset", stylePreset);
    const isAnalog =
      stylePreset === "luxury-hand-watch" ||
      stylePreset === "train-engineer-pocket" ||
      stylePreset === "aviation-chrono" ||
      stylePreset === "tactical-touch";
    if (!isAnalog && displayMode === "dial_only") {
      setDisplayMode("digital_only");
    }
  }, [stylePreset, displayMode, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_display_mode", displayMode);
  }, [displayMode, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_decimal_precision", decimalPrecision);
  }, [decimalPrecision, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_use_custom_formula", String(useCustomFormula));
  }, [useCustomFormula, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_custom_formula", customFormula);
  }, [customFormula, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_color_preset", colorPreset);
  }, [colorPreset, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_custom_color", customColor);
  }, [customColor, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_background", String(showBackground));
  }, [showBackground, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_font_preset", fontPreset);
  }, [fontPreset, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_date_format", dateFormat);
  }, [dateFormat, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_time_format", timeFormat);
  }, [timeFormat, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_date", String(showDate));
  }, [showDate, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_time", String(showTime));
  }, [showTime, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_opacity", String(opacity));
  }, [opacity, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_position", JSON.stringify(position));
  }, [position, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_playback_time", String(showPlaybackTime));
  }, [showPlaybackTime, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_current_time", String(showCurrentTime));
  }, [showCurrentTime, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_video_duration", String(showVideoDuration));
  }, [showVideoDuration, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_view_duration", String(showViewDuration));
  }, [showViewDuration, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_duration_format", durationFormat);
  }, [durationFormat, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_view_duration_basis", viewDurationBasis);
  }, [viewDurationBasis, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_duration_precision", String(durationIncludePrecision));
  }, [durationIncludePrecision, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_duration_bar", String(showDurationBar));
  }, [showDurationBar, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_show_deviance", String(showDeviance));
  }, [showDeviance, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_deviance_format", devianceFormat);
  }, [devianceFormat, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_deviance_custom_pattern", devianceCustomPattern);
  }, [devianceCustomPattern, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_hud_deviance_label", devianceLabel);
  }, [devianceLabel, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current || !isLocation) return;
    cfgStorage.setItem("stitch_dvr_hud_place_format", locationFormat);
    cfgStorage.setItem("stitch_dvr_hud_place_pattern", locationPattern);
    cfgStorage.setItem("stitch_dvr_hud_place_hide_unknown", String(hideUnknown));
  }, [locationFormat, locationPattern, hideUnknown, isLocation, cfgStorage]);

  useEffect(() => {
    didMountPersistRef.current = true;
  }, []);

  /** Takes over the looks of the clock, or the clock those of the place text. */
  const matchOther = () => {
    const get = (key: string) => cfgStorage.getOtherItem(`${CLOCK_PREFIX}${key}`);
    const style = (get("style_preset") as ClockStylePreset) || "digital-clean";
    setStylePreset(stylePresets.some((p) => p.id === style) ? style : "digital-clean");
    setDateSize(Number(get("date_size")) || 18);
    setTimeSize(Number(get("time_size")) || 30);
    setColorPreset((get("color_preset") as ColorPreset) || "classic-white");
    setCustomColor(get("custom_color") || "#00E5FF");
    setFontPreset((get("font_preset") as FontPreset) || "sans");
    setShowBackground(get("show_background") !== "false");
    setOpacity(Number(get("opacity")) || 95);
  };

  const place = useMemo(() => {
    if (!location) return null;
    const pattern = locationFormat === "custom" ? locationPattern : LOCATION_FORMATS.find((f) => f.id === locationFormat)?.pattern;
    return formatLocation(location, pattern || "{CITY}, {COUNTRY}");
  }, [location, locationFormat, locationPattern]);

  // Listen for external HUD settings change events
  useEffect(() => {
    const handleSettingsChanged = () => {
      const savedPb = cfgStorage.getItem("stitch_dvr_hud_show_playback_time");
      if (savedPb !== null) setShowPlaybackTime(savedPb !== "false");
      const savedCur = cfgStorage.getItem("stitch_dvr_hud_show_current_time");
      if (savedCur !== null) setShowCurrentTime(savedCur === "true");
      const savedVidDur = cfgStorage.getItem("stitch_dvr_hud_show_video_duration");
      if (savedVidDur !== null) setShowVideoDuration(savedVidDur === "true");
      const savedViewDur = cfgStorage.getItem("stitch_dvr_hud_show_view_duration");
      if (savedViewDur !== null) setShowViewDuration(savedViewDur === "true");
      const savedDurFmt = cfgStorage.getItem("stitch_dvr_hud_duration_format");
      if (savedDurFmt) setDurationFormat(savedDurFmt as DurationClockFormat);
      const savedViewBasis = cfgStorage.getItem("stitch_dvr_hud_view_duration_basis");
      if (savedViewBasis) setViewDurationBasis(savedViewBasis as ViewDurationBasis);
      const savedDev = cfgStorage.getItem("stitch_dvr_hud_show_deviance");
      if (savedDev !== null) setShowDeviance(savedDev === "true");
      const savedDevFmt = cfgStorage.getItem("stitch_dvr_hud_deviance_format");
      if (savedDevFmt) setDevianceFormat(savedDevFmt as DevianceFormatOption);
      const savedDevPat = cfgStorage.getItem("stitch_dvr_hud_deviance_custom_pattern");
      if (savedDevPat) setDevianceCustomPattern(savedDevPat);
      const savedDevLb = cfgStorage.getItem("stitch_dvr_hud_deviance_label");
      if (savedDevLb) setDevianceLabel(savedDevLb);
    };
    window.addEventListener("stitch-hud-settings-changed", handleSettingsChanged);
    return () => window.removeEventListener("stitch-hud-settings-changed", handleSettingsChanged);
  }, [cfgStorage]);

  // Color helper
  const activeColorHex = useMemo(() => {
    if (colorPreset === "custom") return customColor;
    const p = COLOR_PRESETS.find((c) => c.id === colorPreset);
    return p ? p.hex : "#FFFFFF";
  }, [colorPreset, customColor]);

  // Is video actively playing or loaded?
  const isVideoPresent = useMemo(() => {
    if (hasActiveVideo !== undefined) return hasActiveVideo;
    return Boolean(timestamp && !isNaN(timestamp) && timestamp > 0);
  }, [hasActiveVideo, timestamp]);

  // Effective timestamp for playback clock:
  // Fallback to live ticking current time if no video is playing so the clock is never blank!
  const effectivePlaybackTimestamp = useMemo(() => {
    return isVideoPresent ? timestamp : liveNow;
  }, [isVideoPresent, timestamp, liveNow]);

  // Helper to format any timestamp with user's settings
  const formatDataForTimestamp = useCallback(
    (targetTs: number) => {
      if (!targetTs || isNaN(targetTs) || targetTs <= 0) {
        return { dateStr: "", timeMain: "", timePeriod: "", timeSub: "", customStr: "" };
      }

      if (useCustomFormula && customFormula) {
        const customStr = formatWithCustomFormula(targetTs, customFormula, fps);
        return { dateStr: "", timeMain: customStr, timePeriod: "", timeSub: "", customStr };
      }

      const d = new Date(targetTs);

      // Standard Date String
      let dateStr = "";
      switch (dateFormat) {
        case "long":
          dateStr = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
          break;
        case "short":
          dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
          break;
        case "weekday-long":
          dateStr = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
          break;
        case "weekday-short":
          dateStr = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
          break;
        case "iso": {
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, "0");
          const day = String(d.getDate()).padStart(2, "0");
          dateStr = `${y}-${m}-${day}`;
          break;
        }
        case "eu": {
          const day = d.getDate();
          const m = d.toLocaleDateString("en-US", { month: "long" });
          const y = d.getFullYear();
          dateStr = `${day} ${m} ${y}`;
          break;
        }
        case "us-numeric": {
          const m = String(d.getMonth() + 1).padStart(2, "0");
          const day = String(d.getDate()).padStart(2, "0");
          const y = d.getFullYear();
          dateStr = `${m}/${day}/${y}`;
          break;
        }
        case "eu-numeric": {
          const day = String(d.getDate()).padStart(2, "0");
          const m = String(d.getMonth() + 1).padStart(2, "0");
          const y = d.getFullYear();
          dateStr = `${day}/${m}/${y}`;
          break;
        }
        default:
          dateStr = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
      }

      // Standard Time String
      const is12H = timeFormat.startsWith("12h");
      const h24 = d.getHours();
      const h12 = h24 % 12 || 12;
      const mm = String(d.getMinutes()).padStart(2, "0");
      const ss = d.getSeconds();
      const ms = Math.max(0, targetTs - Math.floor(targetTs / 1000) * 1000);
      const ampm = h24 >= 12 ? "PM" : "AM";

      const { main: secStr, fraction: subStr } = formatSecondsWithPrecision(
        ss,
        ms,
        decimalPrecision,
        fps
      );

      let timeMain = "";
      let timePeriod = "";
      if (is12H) {
        if (timeFormat === "12h-nosec") {
          timeMain = `${h12}:${mm} ${ampm}`;
          timePeriod = ampm;
        } else {
          timeMain = `${h12}:${mm}:${secStr}${subStr} ${ampm}`;
          timePeriod = ampm;
        }
      } else {
        const hStr = String(h24).padStart(2, "0");
        if (timeFormat === "24h-nosec") {
          timeMain = `${hStr}:${mm}`;
        } else {
          timeMain = `${hStr}:${mm}:${secStr}${subStr}`;
        }
      }

      return {
        dateStr,
        timeMain,
        timePeriod,
        timeSub: "",
        customStr: "",
      };
    },
    [useCustomFormula, customFormula, fps, dateFormat, timeFormat, decimalPrecision]
  );

  // Formatted data for Video Playback
  const playbackData = useMemo(() => {
    return formatDataForTimestamp(effectivePlaybackTimestamp);
  }, [formatDataForTimestamp, effectivePlaybackTimestamp]);

  // Formatted data for Current Time
  const currentData = useMemo(() => {
    return formatDataForTimestamp(liveNow);
  }, [formatDataForTimestamp, liveNow]);

  // Analog Hand Angles & Computations (using effective timestamp so watch is never blank)
  const analogAngles = useMemo(() => {
    const targetTs = effectivePlaybackTimestamp;
    if (!targetTs || isNaN(targetTs) || targetTs <= 0) {
      return { hourDeg: 0, minuteDeg: 0, secondDeg: 0, subDeg: 0, dayOfMonth: 1, monthShort: "", dayOfWeekShort: "" };
    }
    const d = new Date(targetTs);
    const ms = d.getMilliseconds();
    const sec = d.getSeconds() + ms / 1000;
    const min = d.getMinutes() + sec / 60;
    const hr = (d.getHours() % 12) + min / 60;

    return {
      hourDeg: hr * 30, // 360 / 12 = 30 deg/hr
      minuteDeg: min * 6, // 360 / 60 = 6 deg/min
      secondDeg: sec * 6, // 360 / 60 = 6 deg/sec
      subDeg: (ms / 1000) * 360, // Rapid centisecond sub-dial
      dayOfMonth: d.getDate(),
      monthShort: d.toLocaleDateString("en-US", { month: "short" }).toUpperCase(),
      dayOfWeekShort: d.toLocaleDateString("en-US", { weekday: "short" }).toUpperCase(),
    };
  }, [effectivePlaybackTimestamp]);

  // Deviance calculation & formatting: elapsed time since footage was recorded to present
  const devianceBreakdown = useMemo(() => {
    if (!showDeviance) return null;
    return calculateDevianceBreakdown(isVideoPresent ? timestamp : liveNow, liveNow);
  }, [showDeviance, isVideoPresent, timestamp, liveNow]);

  const formattedDeviance = useMemo(() => {
    if (!devianceBreakdown) return "";
    return formatDevianceString(devianceBreakdown, devianceFormat, devianceCustomPattern);
  }, [devianceBreakdown, devianceFormat, devianceCustomPattern]);

  // Duration formatter for Current Video & Full View clocks
  const buildDurationClockData = useCallback(
    (elapsed: number, total: number) => {
      const safeTotal = Math.max(0, isFinite(total) ? total : 0);
      const safeElapsed = Math.max(0, Math.min(safeTotal > 0 ? safeTotal : elapsed, isFinite(elapsed) ? elapsed : 0));
      const colonStyle = durationFormat === "colon";
      const elapsedStr = formatClockElapsedUnit(
        safeElapsed,
        false,
        colonStyle,
        durationIncludePrecision,
        decimalPrecision,
        fps,
      );
      const totalStr = formatClockElapsedUnit(
        safeTotal,
        true,
        colonStyle,
        false,
        decimalPrecision,
        fps,
      );
      const pct = safeTotal > 0 ? Math.min(100, Math.max(0, (safeElapsed / safeTotal) * 100)) : 0;
      const remStr = formatClockElapsedUnit(
        Math.max(0, safeTotal - safeElapsed),
        true,
        colonStyle,
        false,
        decimalPrecision,
        fps,
      );

      let timeMain = `${elapsedStr} / ${totalStr}`;
      if (durationFormat === "words-pct") {
        timeMain = `${elapsedStr} / ${totalStr} (${Math.round(pct)}%)`;
      } else if (durationFormat === "remaining") {
        timeMain = `${elapsedStr} / ${totalStr} (-${remStr})`;
      } else if (durationFormat === "elapsed-only") {
        timeMain = elapsedStr;
      }

      return {
        dateStr: "",
        timeMain,
        timePeriod: "",
        timeSub: "",
        customStr: "",
        pct,
      };
    },
    [durationFormat, durationIncludePrecision, decimalPrecision, fps],
  );

  const videoDurationData = useMemo(() => {
    return buildDurationClockData(videoElapsedSec, videoDurationSec);
  }, [buildDurationClockData, videoElapsedSec, videoDurationSec]);

  const activeViewElapsed = viewDurationBasis === "span" ? timelineSpanElapsedSec : viewElapsedSec;
  const activeViewTotal = viewDurationBasis === "span" ? timelineSpanDurationSec : viewDurationSec;
  const viewDurationData = useMemo(() => {
    return buildDurationClockData(activeViewElapsed, activeViewTotal);
  }, [buildDurationClockData, activeViewElapsed, activeViewTotal]);

  // Multi-source stacked mode when more than 1 source is active
  const enabledSourcesCount =
    (showPlaybackTime ? 1 : 0) +
    (showCurrentTime ? 1 : 0) +
    (showVideoDuration ? 1 : 0) +
    (showViewDuration ? 1 : 0);
  const isBothSelected = enabledSourcesCount > 1;


  // Bounds reporting
  const reportBounds = useCallback(() => {
    if (!isOpen || !containerRef.current) {
      onBoundsChange?.(null);
      return;
    }
    const parentEl = containerRef.current.parentElement || document.body;
    const parentRect = parentEl.getBoundingClientRect();
    const elemRect = containerRef.current.getBoundingClientRect();
    const leftPx = elemRect.left - parentRect.left;
    const topPx = elemRect.top - parentRect.top;
    const elemWidth = elemRect.width;
    const elemHeight = elemRect.height;
    const isRightSide = leftPx + elemWidth / 2 > parentRect.width / 2;

    onBoundsChange?.({
      isOpen: true,
      top: Math.max(0, topPx),
      bottom: Math.max(0, topPx + elemHeight),
      left: Math.max(0, leftPx),
      right: Math.max(0, parentRect.width - (leftPx + elemWidth)),
      isRightSide,
    });
  }, [isOpen, onBoundsChange]);

  useEffect(() => {
    reportBounds();
    const interval = setInterval(reportBounds, 1000);
    window.addEventListener("resize", reportBounds);
    return () => {
      clearInterval(interval);
      window.removeEventListener("resize", reportBounds);
    };
  }, [reportBounds, position, dateSize, timeSize, activeStylePreset, watchDialScale, displayMode, isOpen]);

  // Dragging logic
  const handleMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".no-drag-clock")) return;
    e.preventDefault();
    isDraggingRef.current = true;

    const parent = containerRef.current?.parentElement;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();

    const startX = e.clientX;
    const startY = e.clientY;
    const startXPercent = position.xPercent;
    const startYPercent = position.yPercent;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      const newXPercent = Math.max(0.5, Math.min(99.5, startXPercent + (dx / parentRect.width) * 100));
      const newYPercent = Math.max(0.5, Math.min(99.5, startYPercent + (dy / parentRect.height) * 100));

      setPosition({ xPercent: newXPercent, yPercent: newYPercent });
    };

    const onMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      reportBounds();
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  // The corner makes the text larger or smaller
  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return;
    const view = e.view as unknown as Window;
    const start = { width: box.width, x: e.clientX, y: e.clientY, date: dateSize, time: timeSize, dial: watchDialScale };
    const onMove = (move: MouseEvent) => {
      const moved = Math.max(move.clientX - start.x, move.clientY - start.y);
      const scale = Math.max(0.2, (start.width + moved) / start.width);
      setDateSize(Math.max(10, Math.min(60, Math.round(start.date * scale))));
      setTimeSize(Math.max(12, Math.min(84, Math.round(start.time * scale))));
      if (!isLocation) setWatchDialScale(Math.max(0.6, Math.min(2.5, start.dial * scale)));
    };
    const onUp = () => {
      view.removeEventListener("mousemove", onMove);
      view.removeEventListener("mouseup", onUp);
    };
    view.addEventListener("mousemove", onMove);
    view.addEventListener("mouseup", onUp);
  };

  if (!isOpen) return null;
  const isPlaceHidden = isLocation && !place && hideUnknown && !isMenuOpen;

  const isAnalogStyle =
    activeStylePreset === "luxury-hand-watch" ||
    activeStylePreset === "train-engineer-pocket" ||
    activeStylePreset === "aviation-chrono" ||
    activeStylePreset === "tactical-touch";

  const activePresetItem =
    stylePresets.find((p) => p.id === activeStylePreset) ||
    stylePresets.find((p) => p.id === stylePreset) ||
    stylePresets[0];

  return (
    <>
      <div
        ref={containerRef}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => {
          setIsMousedOver(true);
          setIsIdle(false);
          if (mouseLeaveTimerRef.current) {
            clearTimeout(mouseLeaveTimerRef.current);
            mouseLeaveTimerRef.current = null;
          }
        }}
        onMouseMove={() => {
          setIsMousedOver(true);
          setIsIdle(false);
          if (mouseLeaveTimerRef.current) {
            clearTimeout(mouseLeaveTimerRef.current);
            mouseLeaveTimerRef.current = null;
          }
        }}
        onMouseLeave={() => {
          setIsMousedOver(false);
          setIsIdle(false);
          if (mouseLeaveTimerRef.current) {
            clearTimeout(mouseLeaveTimerRef.current);
          }
          if (isMenuOpen && !isFormulaGuideOpen && !isStyleCycleActive && !isStyleDropdownOpen) {
            mouseLeaveTimerRef.current = setTimeout(() => {
              setIsMenuOpen(false);
            }, 1500);
          }
        }}
        onMouseDown={(e) => {
          e.stopPropagation();
          handleMouseDown(e);
        }}
        style={{
          left: `${position.xPercent}%`,
          top: `${position.yPercent}%`,
          opacity: isPlaceHidden && !isMousedOver ? 0 : isExpandedMode && !isMousedOver ? 0.8 : opacity / 100,
        }}
        className={`absolute ${
          isMenuOpen || isMousedOver ? "z-[1000000]" : "z-[150] hover:z-[1000000]"
        } select-none cursor-move transition-all duration-150 animate-in fade-in zoom-in-95 group/clock overflow-visible`}
      >
        <div
          style={{
            boxShadow: showBackground && activeStylePreset !== "simple-glow-text"
              ? `0 8px 32px rgba(0, 0, 0, 0.65), 0 0 20px ${hexToRgba(activeColorHex, 0.2)}`
              : "none",
          }}
          className={`relative flex ${
            isAnalogStyle && displayMode !== "dial_only" ? "flex-row items-center gap-4" : "flex-col"
          } rounded-2xl transition-all overflow-visible z-20 ${
            !showBackground || activeStylePreset === "simple-glow-text"
              ? "bg-transparent border-transparent p-1 shadow-none"
              : activeStylePreset === "tube-clock"
              ? "bg-black/90 border-zinc-800/80 p-3 shadow-2xl border"
              : activeStylePreset === "digital-led"
              ? "bg-black/90 border-zinc-800/80 p-3 shadow-2xl border"
              : activeStylePreset === "retro-lcd"
              ? "bg-[#0b1f1f]/95 border-teal-500/70 ring-2 ring-teal-400/30 p-3 shadow-[inset_0_0_15px_rgba(34,211,238,0.2)] border"
              : activeStylePreset === "luxury-hand-watch"
              ? "bg-gradient-to-b from-zinc-900 to-black border-amber-500/50 ring-1 ring-amber-400/30 p-3 shadow-2xl border"
              : activeStylePreset === "train-engineer-pocket"
              ? "bg-stone-900/95 border-amber-700/80 ring-2 ring-amber-600/40 p-3.5 shadow-2xl border"
              : activeStylePreset === "aviation-chrono"
              ? "bg-zinc-950/95 border-zinc-700/80 p-3 ring-1 ring-white/20 shadow-2xl border"
              : activeStylePreset === "tactical-touch"
              ? "bg-zinc-900/95 border-cyan-500/60 p-3 ring-2 ring-cyan-500/30 shadow-2xl border"
              : activeStylePreset === "scientific-lab"
              ? "bg-zinc-950/95 border-amber-500/70 p-3 border"
              : activeStylePreset === "cyber-neon"
              ? "bg-black/90 border-cyan-400/80 shadow-[0_0_25px_rgba(34,211,238,0.3)] p-3 border"
              : activeStylePreset === "golden-classic"
              ? "bg-zinc-950/90 border-amber-500/60 p-3 text-amber-200 font-serif border"
              : "bg-black/80 backdrop-blur-md border-zinc-800 p-3 border"
          }`}
        >
          {/* ========================================================= */}
          {/* WATCH DIAL RENDERING (FOR ANALOG & HYBRID WATCH PRESETS)   */}
          {/* ========================================================= */}
          {isAnalogStyle && displayMode !== "digital_only" && (
            <div
              style={{
                width: `${120 * watchDialScale}px`,
                height: `${120 * watchDialScale}px`,
              }}
              className="relative shrink-0 flex items-center justify-center select-none"
            >
              {/* SVG Watch Face */}
              <svg viewBox="0 0 200 200" className="w-full h-full drop-shadow-xl overflow-visible">
                <defs>
                  {/* Luxury Sunburst Gradient */}
                  <radialGradient id="luxury-face-grad" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#1f242d" />
                    <stop offset="70%" stopColor="#111418" />
                    <stop offset="100%" stopColor="#080a0c" />
                  </radialGradient>
                  {/* Railway Enamel Face */}
                  <radialGradient id="pocket-face-grad" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#fffaed" />
                    <stop offset="85%" stopColor="#f3ebd7" />
                    <stop offset="100%" stopColor="#d9cdb4" />
                  </radialGradient>
                  {/* Bezel Ring Metallic Gradient */}
                  <linearGradient id="bezel-metallic" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#f59e0b" />
                    <stop offset="30%" stopColor="#fbbf24" />
                    <stop offset="70%" stopColor="#b45309" />
                    <stop offset="100%" stopColor="#78350f" />
                  </linearGradient>
                  {/* Steel Bezel Gradient */}
                  <linearGradient id="steel-bezel" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#e4e4e7" />
                    <stop offset="50%" stopColor="#71717a" />
                    <stop offset="100%" stopColor="#27272a" />
                  </linearGradient>
                </defs>

                {/* Pocket Watch Top Winding Ring & Crown (if train-engineer-pocket) */}
                {activeStylePreset === "train-engineer-pocket" && (
                  <>
                    <circle
                      cx="100"
                      cy="-12"
                      r="16"
                      fill="none"
                      stroke="url(#bezel-metallic)"
                      strokeWidth="5"
                    />
                    <rect
                      x="92"
                      y="-4"
                      width="16"
                      height="10"
                      rx="2"
                      fill="url(#bezel-metallic)"
                    />
                  </>
                )}

                {/* Watch Outer Casing / Bezel */}
                <circle
                  cx="100"
                  cy="100"
                  r="96"
                  fill="none"
                  stroke={
                    activeStylePreset === "train-engineer-pocket"
                      ? "url(#bezel-metallic)"
                      : activeStylePreset === "aviation-chrono"
                      ? "#3f3f46"
                      : activeStylePreset === "tactical-touch"
                      ? "#06b6d4"
                      : "url(#steel-bezel)"
                  }
                  strokeWidth="8"
                />

                {/* Inner Dial Face */}
                <circle
                  cx="100"
                  cy="100"
                  r="90"
                  fill={
                    activeStylePreset === "train-engineer-pocket"
                      ? "url(#pocket-face-grad)"
                      : activeStylePreset === "aviation-chrono"
                      ? "#09090b"
                      : activeStylePreset === "tactical-touch"
                      ? "#111827"
                      : "url(#luxury-face-grad)"
                  }
                />

                {/* Hour Ticks & Numerals */}
                {Array.from({ length: 12 }).map((_, i) => {
                  const hour = i === 0 ? 12 : i;
                  const angle = (i * 30 * Math.PI) / 180;
                  const xTick1 = 100 + Math.sin(angle) * 82;
                  const yTick1 = 100 - Math.cos(angle) * 82;
                  const xTick2 = 100 + Math.sin(angle) * 72;
                  const yTick2 = 100 - Math.cos(angle) * 72;
                  const xNum = 100 + Math.sin(angle) * 65;
                  const yNum = 100 - Math.cos(angle) * 65 + 4;

                  return (
                    <g key={i}>
                      <line
                        x1={xTick1}
                        y1={yTick1}
                        x2={xTick2}
                        y2={yTick2}
                        stroke={
                          activeStylePreset === "train-engineer-pocket"
                            ? "#1c1917"
                            : activeStylePreset === "aviation-chrono"
                            ? "#ffffff"
                            : activeColorHex
                        }
                        strokeWidth={i % 3 === 0 ? "3.5" : "1.5"}
                        strokeLinecap="round"
                      />
                      {/* Numerals for Pocket Watch & Aviation Watch */}
                      {(activeStylePreset === "train-engineer-pocket" ||
                        activeStylePreset === "aviation-chrono") && (
                        <text
                          x={xNum}
                          y={yNum}
                          textAnchor="middle"
                          fontSize="13"
                          fontWeight="bold"
                          fontFamily={
                            activeStylePreset === "train-engineer-pocket" ? "serif" : "monospace"
                          }
                          fill={activeStylePreset === "train-engineer-pocket" ? "#1c1917" : "#ffffff"}
                        >
                          {hour}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Aviation Watch 12 o'clock Pilot Orientation Triangle */}
                {activeStylePreset === "aviation-chrono" && (
                  <g transform="translate(100, 32)">
                    <polygon points="0,-10 8,5 -8,5" fill="#facc15" />
                    <circle cx="-12" cy="0" r="2.5" fill="#facc15" />
                    <circle cx="12" cy="0" r="2.5" fill="#facc15" />
                  </g>
                )}

                {/* Luxury Date Cyclops Window (at 3 o'clock) */}
                <g transform="translate(142, 92)">
                  <rect
                    x="0"
                    y="0"
                    width="24"
                    height="16"
                    rx="3"
                    fill="#ffffff"
                    stroke="#a1a1aa"
                    strokeWidth="1"
                  />
                  <text
                    x="12"
                    y="12"
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="bold"
                    fontFamily="monospace"
                    fill="#000000"
                  >
                    {analogAngles.dayOfMonth}
                  </text>
                </g>

                {/* Sub-seconds Dial (for Pocket Watch & Aviation Chrono) */}
                {(activeStylePreset === "train-engineer-pocket" ||
                  activeStylePreset === "aviation-chrono") && (
                  <g transform="translate(100, 140)">
                    <circle
                      cx="0"
                      cy="0"
                      r="22"
                      fill="none"
                      stroke={activeStylePreset === "train-engineer-pocket" ? "#a8a29e" : "#52525b"}
                      strokeWidth="1"
                    />
                    {/* Sub-seconds hand */}
                    <line
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="-18"
                      stroke="#ef4444"
                      strokeWidth="1.5"
                      transform={`rotate(${analogAngles.subDeg})`}
                    />
                    <circle cx="0" cy="0" r="2" fill="#ef4444" />
                  </g>
                )}

                {/* Tactical Touch Lower Digital Arc Display */}
                {activeStylePreset === "tactical-touch" && (
                  <g transform="translate(100, 145)">
                    <rect
                      x="-38"
                      y="-12"
                      width="76"
                      height="24"
                      rx="5"
                      fill="#042f2e"
                      stroke="#0d9488"
                      strokeWidth="1"
                    />
                    <text
                      x="0"
                      y="4"
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="bold"
                      fontFamily="monospace"
                      fill="#2dd4bf"
                    >
                      {(
                        (showPlaybackTime
                          ? playbackData.timeMain
                          : showVideoDuration
                          ? videoDurationData.timeMain
                          : showViewDuration
                          ? viewDurationData.timeMain
                          : currentData.timeMain) || ""
                      ).split(" ")[0]}
                    </text>
                  </g>
                )}

                {/* Hour Hand */}
                <line
                  x1="100"
                  y1="100"
                  x2="100"
                  y2="52"
                  stroke={
                    activeStylePreset === "train-engineer-pocket"
                      ? "#1e3a8a" // Blued steel filigree
                      : "#ffffff"
                  }
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  transform={`rotate(${analogAngles.hourDeg}, 100, 100)`}
                  filter="drop-shadow(0 2px 4px rgba(0,0,0,0.5))"
                />

                {/* Minute Hand */}
                <line
                  x1="100"
                  y1="100"
                  x2="100"
                  y2="30"
                  stroke={
                    activeStylePreset === "train-engineer-pocket"
                      ? "#1e3a8a" // Blued steel filigree
                      : "#ffffff"
                  }
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  transform={`rotate(${analogAngles.minuteDeg}, 100, 100)`}
                  filter="drop-shadow(0 2px 4px rgba(0,0,0,0.5))"
                />

                {/* Sweep Second Hand */}
                <line
                  x1="100"
                  y1="115"
                  x2="100"
                  y2="22"
                  stroke="#ef4444"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  transform={`rotate(${analogAngles.secondDeg}, 100, 100)`}
                  filter="drop-shadow(0 2px 3px rgba(239,68,68,0.4))"
                />

                {/* Center Pin Jewel */}
                <circle cx="100" cy="100" r="4.5" fill="#facc15" stroke="#78350f" strokeWidth="1" />
              </svg>
            </div>
          )}

          {/* ========================================================= */}
          {/* DIGITAL READOUT & DATE TEXT CONTAINER                     */}
          {/* ========================================================= */}
          {displayMode !== "dial_only" && (
            <div className="flex flex-col select-text min-w-0">
              {/* Retro LCD Classic Header Ribbon */}
              {activeStylePreset === "retro-lcd" && !isLocation && (
                <div className="flex items-center justify-between text-[10px] font-mono text-teal-300/90 font-bold border-b border-teal-800/60 pb-1 mb-1 tracking-wider uppercase select-none">
                  <span>CLASSIC INDIGLO</span>
                  <div className="flex items-center gap-2">
                    <span className="bg-teal-900/60 px-1.5 py-0.2 rounded text-[9px] text-teal-200">
                      {analogAngles.dayOfWeekShort} {analogAngles.dayOfMonth}
                    </span>
                    <span className="text-teal-400 font-bold">CHR • 100M</span>
                  </div>
                </div>
              )}

              {(() => {
                const renderClockDigits = (
                  clockData: { dateStr: string; timeMain: string; timeSub: string; timePeriod?: string; customStr?: string },
                  label?: string,
                  labelColorClass: string = "text-blue-400",
                  labelIcon?: React.ReactNode,
                  statusNote?: string
                ) => {
                  return (
                    <div className="flex flex-col select-text min-w-0">
                      {label && (
                        <div className={`flex items-center gap-1.5 text-[9.5px] font-mono font-bold uppercase tracking-wider ${labelColorClass} mb-1 select-none`}>
                          {labelIcon}
                          <span>{label}</span>
                          {statusNote && (
                            <span className="text-[8px] font-normal text-zinc-400 font-sans lowercase">
                              ({statusNote})
                            </span>
                          )}
                        </div>
                      )}

                      {activeStylePreset === "simple-glow-text" ? (
                        <>
                          {showDate && clockData.dateStr && (
                            <div
                              style={{
                                fontSize: `${isBothSelected ? Math.max(10, Math.round(dateSize * 0.9)) : dateSize}px`,
                                color: activeColorHex,
                                textShadow: `0 0 10px ${hexToRgba(activeColorHex, 0.9)}, 0 0 25px ${hexToRgba(activeColorHex, 0.6)}`,
                              }}
                              className="font-sans font-semibold tracking-wide leading-tight mb-1"
                            >
                              {clockData.dateStr}
                            </div>
                          )}
                          {showTime && (
                            <div
                              style={{
                                fontSize: `${isBothSelected ? Math.max(12, Math.round(timeSize * 0.9)) : timeSize}px`,
                                color: activeColorHex,
                                textShadow: `0 0 12px ${hexToRgba(activeColorHex, 0.95)}, 0 0 28px ${hexToRgba(activeColorHex, 0.75)}, 0 0 50px ${hexToRgba(activeColorHex, 0.45)}`,
                              }}
                              className="font-mono font-black tracking-tight leading-none"
                            >
                              {clockData.timeMain}
                            </div>
                          )}
                        </>
                      ) : activeStylePreset === "tube-clock" ? (
                        <div className="flex flex-col select-text min-w-0 items-center">
                          {showDate && clockData.dateStr && (
                            <div
                              style={{
                                fontSize: `${isBothSelected ? Math.max(10, Math.round(dateSize * 0.9)) : dateSize}px`,
                                color: activeColorHex === "#FFFFFF" ? "#FF8800" : activeColorHex,
                                textShadow: `0 0 10px ${activeColorHex === "#FFFFFF" ? "#FF8800" : activeColorHex}`,
                              }}
                              className="font-mono font-bold tracking-wider uppercase text-center mb-1.5"
                            >
                              {clockData.dateStr}
                            </div>
                          )}
                          {showTime && (
                            <div className="flex items-center gap-1.5 flex-wrap justify-center p-2 bg-zinc-950/90 rounded-2xl border border-zinc-800 shadow-2xl">
                              {clockData.timeMain.split("").map((char, i) => {
                                if (char === " ") {
                                  return <div key={i} className="w-1.5 shrink-0" />;
                                }
                                if (char === ":") {
                                  return (
                                    <div key={i} className="flex flex-col items-center justify-center gap-1.5 px-0.5">
                                      <div
                                        style={{
                                          backgroundColor: activeColorHex === "#FFFFFF" ? "#FF8800" : activeColorHex,
                                          boxShadow: `0 0 8px ${activeColorHex === "#FFFFFF" ? "#FF8800" : activeColorHex}`,
                                        }}
                                        className="w-1.5 h-1.5 rounded-full animate-pulse"
                                      />
                                      <div
                                        style={{
                                          backgroundColor: activeColorHex === "#FFFFFF" ? "#FF8800" : activeColorHex,
                                          boxShadow: `0 0 8px ${activeColorHex === "#FFFFFF" ? "#FF8800" : activeColorHex}`,
                                        }}
                                        className="w-1.5 h-1.5 rounded-full animate-pulse"
                                      />
                                    </div>
                                  );
                                }
                                return (
                                  <div
                                    key={i}
                                    className="relative flex flex-col items-center justify-center px-1.5 py-1.5 bg-gradient-to-b from-white/20 via-black/90 to-zinc-950/95 border border-white/30 rounded-t-2xl rounded-b-sm shadow-[0_4px_15px_rgba(0,0,0,0.8),inset_0_1px_3px_rgba(255,255,255,0.3)] overflow-hidden min-w-[1.4em]"
                                  >
                                    <div className="absolute top-1 left-1 w-1 h-5 bg-gradient-to-b from-white/50 to-transparent rounded-full blur-[0.5px] pointer-events-none" />
                                    <div className="absolute inset-0 bg-[radial-gradient(#ffffff0a_1px,transparent_1px)] [background-size:3px_3px] opacity-25 pointer-events-none" />
                                    <span
                                      style={{
                                        fontSize: `${isBothSelected ? Math.max(12, Math.round(timeSize * 0.88)) : timeSize}px`,
                                        color: activeColorHex === "#FFFFFF" ? "#FF8800" : activeColorHex,
                                        textShadow: `0 0 10px ${activeColorHex === "#FFFFFF" ? "#FF7700" : activeColorHex}, 0 0 22px ${activeColorHex === "#FFFFFF" ? "#FF4400" : activeColorHex}, 0 0 35px ${activeColorHex === "#FFFFFF" ? "#FF1100" : activeColorHex}`,
                                      }}
                                      className="font-mono font-bold tracking-tight leading-none z-10"
                                    >
                                      {char}
                                    </span>
                                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-zinc-800 via-zinc-600 to-zinc-800 border-t border-zinc-500/80" />
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : activeStylePreset === "digital-led" ? (
                        <div className="flex flex-col select-text min-w-0">
                          {showDate && clockData.dateStr && (
                            <div
                              style={{
                                fontSize: `${isBothSelected ? Math.max(10, Math.round(dateSize * 0.9)) : dateSize}px`,
                                color: activeColorHex === "#FFFFFF" ? "#10B981" : activeColorHex,
                                textShadow: `0 0 8px ${activeColorHex === "#FFFFFF" ? "#10B981" : activeColorHex}`,
                              }}
                              className="font-mono font-bold uppercase tracking-wider mb-1"
                            >
                              {clockData.dateStr}
                            </div>
                          )}
                          {showTime && (
                            <div className="relative inline-flex items-center">
                              <span
                                style={{
                                  fontSize: `${isBothSelected ? Math.max(12, Math.round(timeSize * 0.9)) : timeSize}px`,
                                  color: activeColorHex === "#FFFFFF" ? "#10B981" : activeColorHex,
                                  textShadow: `0 0 10px ${activeColorHex === "#FFFFFF" ? "#10B981" : activeColorHex}, 0 0 22px ${hexToRgba(activeColorHex, 0.7)}`,
                                  fontFamily: "Courier New, monospace",
                                }}
                                className="font-mono font-black tracking-widest leading-none uppercase"
                              >
                                {clockData.timeMain}
                              </span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          {showDate && clockData.dateStr && (
                            <div
                              style={{
                                fontSize: `${isBothSelected ? Math.max(10, Math.round(dateSize * 0.9)) : dateSize}px`,
                                color: activeColorHex,
                                opacity: 0.85,
                              }}
                              className={`${
                                FONT_PRESETS.find((f) => f.id === fontPreset)?.className || "font-sans"
                              } truncate font-medium`}
                            >
                              {clockData.dateStr}
                            </div>
                          )}
                          {showTime && (
                            <div className="flex items-baseline gap-1 min-w-0 flex-wrap">
                              <span
                                style={{
                                  fontSize: `${isBothSelected ? Math.max(12, Math.round(timeSize * 0.9)) : timeSize}px`,
                                  color: activeColorHex,
                                  textShadow: `0 0 15px ${hexToRgba(activeColorHex, 0.45)}`,
                                }}
                                className={`${
                                  FONT_PRESETS.find((f) => f.id === fontPreset)?.className || "font-mono font-bold"
                                } tracking-tight leading-none`}
                              >
                                {clockData.timeMain}
                              </span>
                              {clockData.timeSub && (
                                <span
                                  style={{
                                    fontSize: `${Math.max(10, Math.round((isBothSelected ? timeSize * 0.9 : timeSize) * 0.55))}px`,
                                    color: activeColorHex,
                                    opacity: 0.8,
                                  }}
                                  className="font-mono font-bold tracking-tighter leading-none"
                                >
                                  {clockData.timeSub}
                                </span>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                };

                const renderSourceBlock = (
                  clockData: { dateStr: string; timeMain: string; timeSub: string; timePeriod?: string; customStr?: string; pct?: number },
                  label?: string,
                  labelColorClass: string = "text-blue-400",
                  labelIcon?: React.ReactNode,
                  statusNote?: string,
                  barColorClass?: string,
                ) => (
                  <div className="flex flex-col min-w-0">
                    {renderClockDigits(clockData, label, labelColorClass, labelIcon, statusNote)}
                    {showDurationBar && typeof clockData.pct === "number" && (
                      <div className="w-full h-1 bg-zinc-800/90 rounded-full overflow-hidden mt-1.5 border border-white/10">
                        <div
                          className={`h-full transition-all duration-100 ${barColorClass || "bg-cyan-400"}`}
                          style={{ width: `${Math.min(100, Math.max(0, clockData.pct))}%` }}
                        />
                      </div>
                    )}
                  </div>
                );

                if (isLocation) {
                  return renderClockDigits({
                    dateStr: place?.small ?? "",
                    timeMain: place?.large ?? "Location unknown",
                    timeSub: "",
                  });
                }

                return (
                  <>
                    {isBothSelected ? (
                      <div className="flex flex-col gap-2 min-w-0">
                        {showPlaybackTime && renderSourceBlock(
                          playbackData,
                          "Video Playback",
                          "text-blue-400",
                          <Clapperboard className="w-3 h-3 text-blue-400" />,
                          !isVideoPresent ? "no media - showing live" : undefined
                        )}

                        {showPlaybackTime && (showCurrentTime || showVideoDuration || showViewDuration) && (
                          <div className="w-full border-t border-zinc-800/80 my-0.5" />
                        )}

                        {showCurrentTime && renderSourceBlock(
                          currentData,
                          "Current",
                          "text-emerald-400",
                          <Clock className="w-3 h-3 text-emerald-400" />
                        )}

                        {showCurrentTime && (showVideoDuration || showViewDuration) && (
                          <div className="w-full border-t border-zinc-800/80 my-0.5" />
                        )}

                        {showVideoDuration && renderSourceBlock(
                          videoDurationData,
                          "Current Video",
                          "text-cyan-400",
                          <Film className="w-3 h-3 text-cyan-400" />,
                          !isVideoPresent ? "no active clip" : videoName ? undefined : undefined,
                          "bg-cyan-400"
                        )}

                        {showVideoDuration && showViewDuration && (
                          <div className="w-full border-t border-zinc-800/80 my-0.5" />
                        )}

                        {showViewDuration && renderSourceBlock(
                          viewDurationData,
                          viewDurationBasis === "span" ? "Full Timeline Span" : "Full View Duration",
                          "text-amber-400",
                          <Layers className="w-3 h-3 text-amber-400" />,
                          !isVideoPresent ? "no loaded media" : undefined,
                          "bg-amber-400"
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col min-w-0">
                        {showVideoDuration
                          ? renderSourceBlock(
                              videoDurationData,
                              undefined,
                              "text-cyan-400",
                              undefined,
                              !isVideoPresent ? "no clip" : undefined,
                              "bg-cyan-400",
                            )
                          : showViewDuration
                          ? renderSourceBlock(
                              viewDurationData,
                              undefined,
                              "text-amber-400",
                              undefined,
                              !isVideoPresent ? "no view" : undefined,
                              "bg-amber-400",
                            )
                          : showCurrentTime
                          ? renderSourceBlock(currentData, undefined, "text-emerald-400")
                          : renderSourceBlock(
                              playbackData,
                              undefined,
                              "text-blue-400",
                              undefined,
                              !isVideoPresent ? "live clock" : undefined,
                            )}
                      </div>
                    )}

                    {/* Time Since Recorded (Deviance / Recording Age) display */}
                    {showDeviance && (
                      <div
                        style={{
                          borderColor: showBackground ? "rgba(255, 255, 255, 0.12)" : "rgba(255, 255, 255, 0.08)",
                        }}
                        className="mt-2.5 pt-2 border-t flex items-center gap-1.5 flex-wrap min-w-0 select-text"
                      >
                        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/35 text-amber-300 text-[9.5px] font-mono font-bold shrink-0 select-none">
                          <Clock className="w-2.5 h-2.5 text-amber-400" />
                          <span>{devianceLabel}:</span>
                        </div>
                        <span
                          style={{
                            fontSize: `${Math.max(11, Math.round(dateSize * 0.85))}px`,
                            color: activeColorHex,
                            textShadow: activeStylePreset === "simple-glow-text" ? `0 0 10px ${hexToRgba(activeColorHex, 0.8)}` : "none",
                          }}
                          className="font-mono font-bold tracking-tight text-zinc-100 truncate"
                        >
                          {isVideoPresent ? formattedDeviance : "Present (Live)"}
                        </span>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          {/* Quick Floating Mini Toolbar on Hover - Always On Top When Mouse Over */}
          <div
            className={`absolute ${
              position.yPercent < 4 ? "top-1.5" : "-top-3.5"
            } right-2 flex items-center gap-1.5 opacity-0 group-hover/clock:opacity-100 ${
              isMousedOver ? "!opacity-100" : ""
            } transition-all duration-150 no-drag-clock z-[1000000] pointer-events-auto bg-zinc-950/95 border border-zinc-700/90 p-0.5 rounded-lg shadow-[0_4px_16px_rgba(0,0,0,0.85),0_0_10px_rgba(255,255,255,0.15)]`}
          >
            <button
              type="button"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className="p-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/80 shadow-md transition-colors cursor-pointer active:scale-95"
              title={isLocation ? "Customize the Location Text" : "Customize Clock Styles & Watches"}
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md bg-zinc-900 hover:bg-red-950/90 text-zinc-300 hover:text-red-300 border border-zinc-700/80 shadow-md transition-colors cursor-pointer active:scale-95"
              title={isLocation ? "Close the Location Text" : "Close Clock Overlay"}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div
            onMouseDown={handleResizeStart}
            title="Drag to resize"
            className={`no-drag-clock absolute -bottom-1 -right-1 w-4 h-4 cursor-nwse-resize rounded-br-lg border-b-2 border-r-2 border-white/80 transition-opacity ${
              isMousedOver && !isMenuOpen ? "opacity-100" : "opacity-0"
            }`}
          />

          {/* ========================================================= */}
          {/* SETTINGS POP-OUT DRAWER                                    */}
          {/* ========================================================= */}
          {isMenuOpen && (
            <div
              className="mt-3 pt-3 border-t border-zinc-800/80 text-xs font-mono space-y-3 no-drag-clock w-full"
              onWheel={(e) => e.stopPropagation()}
            >
              {/* Scrollable Container for short monitors */}
              <div className="space-y-3 max-h-[min(480px,58vh)] overflow-y-auto pr-1.5 clock-menu-scrollbar">
                {/* Watch & Clock Design Style Dropdown */}
                <div ref={styleDropdownWrapperRef} data-takes-keys={isStyleCycleActive || undefined} className="relative">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-zinc-400 text-[10px] font-bold uppercase tracking-wider">
                      {isLocation ? "Text Design Style:" : "Watch & Clock Design Style:"}
                    </span>
                    {isStyleCycleActive && (
                      <span className="text-[9px] font-semibold text-blue-400">
                        ↑/↓ or Wheel to cycle • Click outside to set
                      </span>
                    )}
                  </div>

                  {/* Dropdown Toggle Button */}
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpen = !isStyleDropdownOpen;
                      setIsStyleDropdownOpen(nextOpen);
                      setIsStyleCycleActive(nextOpen);
                    }}
                    className={`w-full flex items-center justify-between p-2 rounded-xl bg-zinc-900 hover:bg-zinc-850 border transition-colors cursor-pointer group shadow-sm text-left ${
                      isStyleCycleActive
                        ? "border-blue-400 ring-2 ring-blue-500/40"
                        : "border-zinc-700/80 hover:border-zinc-500"
                    }`}
                    title="Click to select clock visual design style (supports Arrow Up/Down & Mouse Wheel)"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-6 h-6 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0">
                        <Watch className="w-3.5 h-3.5 text-blue-400" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-white text-[11px] truncate">
                            {activePresetItem.label}
                          </span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-blue-600/30 border border-blue-500/40 text-blue-300 font-sans font-semibold shrink-0">
                            {activePresetItem.badge}
                          </span>
                        </div>
                        <div className="text-[9px] text-zinc-400 truncate">
                          {activePresetItem.styleDesc}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-2">
                      <span
                        style={activePresetItem.previewStyle}
                        className={`text-[10.5px] px-2 py-0.5 rounded bg-black/60 border border-white/10 ${activePresetItem.fontClass} truncate max-w-[120px]`}
                      >
                        {activePresetItem.previewSample}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
                          isStyleDropdownOpen ? "rotate-180 text-blue-400" : ""
                        }`}
                      />
                    </div>
                  </button>

                  {/* Dropdown Options List */}
                  {isStyleDropdownOpen && (
                    <div className="mt-1.5 w-full bg-zinc-950/98 border border-blue-500/50 rounded-xl p-1.5 shadow-2xl space-y-1 max-h-64 overflow-y-auto clock-menu-scrollbar z-30">
                      <div className="px-2 py-1 text-[9px] text-zinc-400 border-b border-zinc-800/80 font-mono flex items-center justify-between">
                        <span>Click a style, then ↑/↓ keys or Wheel to step</span>
                        <span>{stylePresets.length} Styles</span>
                      </div>
                      {stylePresets.map((st) => {
                        const isSelected = stylePreset === st.id;
                        return (
                          <button
                            key={st.id}
                            ref={(el) => {
                              styleOptionRefs.current[st.id] = el;
                            }}
                            type="button"
                            onClick={() => {
                              setStylePreset(st.id);
                              setIsStyleCycleActive(true);
                            }}
                            className={`w-full flex items-center justify-between p-2 rounded-lg text-left transition-all cursor-pointer border ${
                              isSelected
                                ? "bg-blue-600/25 border-blue-400 ring-1 ring-blue-400/50 text-blue-100 shadow-sm"
                                : "bg-zinc-900/70 border-zinc-800/80 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-300"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 pr-2">
                              <div
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? "bg-blue-500 border-blue-400 text-black"
                                    : "border-zinc-600 bg-zinc-800"
                                }`}
                              >
                                {isSelected && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className={`text-[11px] font-bold truncate ${isSelected ? "text-blue-300" : "text-zinc-200"}`}>
                                    {st.label}
                                  </span>
                                  <span className="text-[8.5px] px-1.5 py-0.2 rounded bg-zinc-800 border border-zinc-700 text-zinc-400 font-sans">
                                    {st.badge}
                                  </span>
                                </div>
                                <div className="text-[9px] text-zinc-400 truncate">
                                  {st.styleDesc}
                                </div>
                              </div>
                            </div>

                            {/* Representative Sample Text with specific fonts, glows, and colors */}
                            <div className="shrink-0 pl-1">
                              <div
                                style={st.previewStyle}
                                className={`px-2 py-0.5 rounded bg-black/80 border border-white/10 text-[10.5px] ${st.fontClass}`}
                              >
                                {st.previewSample}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

              {/* Background Card Toggle */}
              <div className="flex items-center justify-between p-2 rounded-xl bg-zinc-950 border border-zinc-800">
                <span className="text-[11px] text-zinc-300 font-medium">{isLocation ? "Card Background:" : "Clock Card Background:"}</span>
                <button
                  type="button"
                  onClick={() => setShowBackground((prev) => !prev)}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer border ${
                    showBackground
                      ? "bg-blue-600/30 border-blue-400 text-blue-300"
                      : "bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-white"
                  }`}
                >
                  {showBackground ? "Background: ON" : "Transparent / OFF"}
                </button>
              </div>

              <button
                type="button"
                onClick={matchOther}
                className="w-full px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-200 text-[11px] font-bold cursor-pointer transition-colors"
                title="Takes over the style, font, sizes, color and background, so that both look the same side by side"
              >
                {isLocation ? "Match Format to Clock" : "Match Format of Location Text"}
              </button>

              {isLocation && (
                <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                  <span className="text-zinc-400 text-[10px] font-bold block uppercase tracking-wider">Text to Show:</span>
                  <select
                    value={locationFormat}
                    onChange={(e) => setLocationFormat(e.target.value as LocationFormat)}
                    className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-blue-400"
                  >
                    {LOCATION_FORMATS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                  {locationFormat === "custom" && (
                    <>
                      <input
                        type="text"
                        value={locationPattern}
                        onChange={(e) => setLocationPattern(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        placeholder="{CITY}, {COUNTRY}"
                        className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-amber-200 font-mono focus:outline-none focus:border-amber-400"
                      />
                      <div className="flex items-center gap-1 flex-wrap">
                        {LOCATION_TOKENS.map((token) => (
                          <button
                            key={token}
                            type="button"
                            onClick={() => setLocationPattern((prev) => `${prev} ${token}`.trim())}
                            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] font-mono text-zinc-300 border border-zinc-700 cursor-pointer"
                          >
                            {token}
                          </button>
                        ))}
                      </div>
                      <p className="text-[9.5px] text-zinc-500 leading-tight">
                        Write any text around the tokens. A | puts what comes before it on a smaller line above.
                      </p>
                    </>
                  )}
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={hideUnknown}
                      onChange={(e) => setHideUnknown(e.target.checked)}
                      className="accent-blue-500 w-3.5 h-3.5 rounded"
                    />
                    Hide it when the location is unknown
                  </label>
                </div>
              )}

              {!isLocation && (
                <>
              {/* Clock Display Sources: Recorded Time, Live Time, Current Video, Full View */}
              <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400 text-[10px] font-bold block uppercase tracking-wider">
                    Clock Display Sources:
                  </span>
                  {enabledSourcesCount > 1 && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-600/30 border border-blue-500/40 text-blue-300">
                      {enabledSourcesCount} Stacked Active
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  {/* Video Playback Time toggle */}
                  <label
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all ${
                      showPlaybackTime
                        ? "bg-blue-600/25 border-blue-400 text-blue-200 font-bold shadow-sm"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={showPlaybackTime}
                      onChange={(e) => {
                        const nextVal = e.target.checked;
                        if (!nextVal && !showCurrentTime && !showVideoDuration && !showViewDuration) {
                          setShowVideoDuration(true);
                        }
                        setShowPlaybackTime(nextVal);
                      }}
                      className="accent-blue-500 w-3.5 h-3.5 rounded"
                    />
                    <div className="min-w-0">
                      <span className="block truncate">Video Playback</span>
                      <span className="block text-[8.5px] font-normal text-zinc-400">Recorded media time</span>
                    </div>
                  </label>

                  {/* Current Time toggle */}
                  <label
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all ${
                      showCurrentTime
                        ? "bg-emerald-600/25 border-emerald-400 text-emerald-200 font-bold shadow-sm"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={showCurrentTime}
                      onChange={(e) => {
                        const nextVal = e.target.checked;
                        if (!nextVal && !showPlaybackTime && !showVideoDuration && !showViewDuration) {
                          setShowPlaybackTime(true);
                        }
                        setShowCurrentTime(nextVal);
                      }}
                      className="accent-emerald-500 w-3.5 h-3.5 rounded"
                    />
                    <div className="min-w-0">
                      <span className="block truncate">Current Time</span>
                      <span className="block text-[8.5px] font-normal text-zinc-400">Live ticking clock</span>
                    </div>
                  </label>

                  {/* Current Video Progress toggle */}
                  <label
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all ${
                      showVideoDuration
                        ? "bg-cyan-600/25 border-cyan-400 text-cyan-200 font-bold shadow-sm"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={showVideoDuration}
                      onChange={(e) => {
                        const nextVal = e.target.checked;
                        if (!nextVal && !showPlaybackTime && !showCurrentTime && !showViewDuration) {
                          setShowPlaybackTime(true);
                        }
                        setShowVideoDuration(nextVal);
                      }}
                      className="accent-cyan-400 w-3.5 h-3.5 rounded"
                    />
                    <div className="min-w-0">
                      <span className="block truncate">Current Video</span>
                      <span className="block text-[8.5px] font-normal text-zinc-400">e.g. 1m 32s / 5m 50s</span>
                    </div>
                  </label>

                  {/* Full Current View Duration toggle */}
                  <label
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-all ${
                      showViewDuration
                        ? "bg-amber-600/25 border-amber-400 text-amber-200 font-bold shadow-sm"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={showViewDuration}
                      onChange={(e) => {
                        const nextVal = e.target.checked;
                        if (!nextVal && !showPlaybackTime && !showCurrentTime && !showVideoDuration) {
                          setShowPlaybackTime(true);
                        }
                        setShowViewDuration(nextVal);
                      }}
                      className="accent-amber-400 w-3.5 h-3.5 rounded"
                    />
                    <div className="min-w-0">
                      <span className="block truncate">Full View</span>
                      <span className="block text-[8.5px] font-normal text-zinc-400">Active view duration</span>
                    </div>
                  </label>
                </div>

                {/* Quick single-mode switch & duration customization */}
                {(showVideoDuration || showViewDuration) && (
                  <div className="pt-2 mt-1 border-t border-zinc-800/80 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider">
                        Video & View Timer Style:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlaybackTime(false);
                          setShowCurrentTime(false);
                          if (!showVideoDuration && !showViewDuration) {
                            setShowVideoDuration(true);
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-500/40 text-cyan-300 text-[9px] font-bold cursor-pointer transition-colors"
                        title="Hide wall/recorded clocks and show only video/view timer"
                      >
                        Timer Only Mode
                      </button>
                    </div>
                    <select
                      value={durationFormat}
                      onChange={(e) => setDurationFormat(e.target.value as DurationClockFormat)}
                      className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-cyan-400 cursor-pointer"
                    >
                      <option value="words">Words: 1m 32s / 5m 50s</option>
                      <option value="colon">Clock: 01:32 / 05:50</option>
                      <option value="words-pct">With Percent: 1m 32s / 5m 50s (26%)</option>
                      <option value="remaining">With Remaining: 1m 32s / 5m 50s (-4m 18s)</option>
                      <option value="elapsed-only">Elapsed Only: 1m 32s</option>
                    </select>

                    {showViewDuration && (
                      <div>
                        <span className="text-[10px] text-zinc-400 font-bold block mb-1 uppercase tracking-wider">
                          Full View Basis:
                        </span>
                        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setViewDurationBasis("footage")}
                            className={`px-2 py-1 rounded border text-center transition-colors cursor-pointer ${
                              viewDurationBasis === "footage"
                                ? "bg-amber-500/25 border-amber-400 text-amber-300 font-bold"
                                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                            }`}
                          >
                            Footage (Gaps Removed)
                          </button>
                          <button
                            type="button"
                            onClick={() => setViewDurationBasis("span")}
                            className={`px-2 py-1 rounded border text-center transition-colors cursor-pointer ${
                              viewDurationBasis === "span"
                                ? "bg-amber-500/25 border-amber-400 text-amber-300 font-bold"
                                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                            }`}
                          >
                            Full Time Span
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px]">
                      <label className="flex items-center gap-1.5 cursor-pointer text-zinc-300">
                        <input
                          type="checkbox"
                          checked={durationIncludePrecision}
                          onChange={(e) => setDurationIncludePrecision(e.target.checked)}
                          className="accent-cyan-400 w-3.5 h-3.5 rounded"
                        />
                        <span>Sub-seconds / Frames</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer text-zinc-300">
                        <input
                          type="checkbox"
                          checked={showDurationBar}
                          onChange={(e) => setShowDurationBar(e.target.checked)}
                          className="accent-cyan-400 w-3.5 h-3.5 rounded"
                        />
                        <span>Progress Bar</span>
                      </label>
                    </div>
                  </div>
                )}

                <p className="text-[9.5px] text-zinc-500 leading-tight">
                  Combine any sources to stack them, or check only Current Video / Full View to switch cleanly.
                </p>
              </div>

              {/* Time Since Recorded (Deviance / Recording Age) Option */}
              <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="clock-deviance-toggle" className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      id="clock-deviance-toggle"
                      checked={showDeviance}
                      onChange={(e) => setShowDeviance(e.target.checked)}
                      className="accent-amber-500 w-3.5 h-3.5 rounded"
                    />
                    <span className="text-[11px] text-zinc-200 font-bold">
                      Time Since Recorded (Deviance)
                    </span>
                  </label>
                  <span className={`text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                    showDeviance ? "bg-amber-500/20 text-amber-300 border-amber-500/40" : "bg-zinc-900 text-zinc-500 border-zinc-800"
                  }`}>
                    {showDeviance ? "ENABLED" : "DISABLED"}
                  </span>
                </div>
                <p className="text-[9.5px] text-zinc-400 leading-tight">
                  Shows how long ago this video was recorded from the present (e.g. 1Y 5Mo 15D 3H ago).
                </p>

                {showDeviance && (
                  <div className="space-y-2.5 pt-2 border-t border-zinc-850">
                    {/* Live Sample Preview */}
                    <div className="p-2 rounded-lg bg-zinc-900/90 border border-amber-500/30 flex items-center justify-between gap-2">
                      <span className="text-[9.5px] font-bold text-amber-400 uppercase tracking-wider shrink-0">
                        Live Preview:
                      </span>
                      <span className="text-xs font-mono font-bold text-white truncate">
                        {isVideoPresent ? formattedDeviance : "1Y 5Mo 15D 3H ago (sample)"}
                      </span>
                    </div>

                    {/* Format Adjuster Dropdown */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider">
                          Deviance Format Adjuster:
                        </span>
                        <span className="text-[9px] text-amber-400 font-mono">
                          {DEVIANCE_FORMAT_PRESETS.find(p => p.id === devianceFormat)?.id}
                        </span>
                      </div>
                      <select
                        value={devianceFormat}
                        onChange={(e) => setDevianceFormat(e.target.value as DevianceFormatOption)}
                        className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-amber-500 cursor-pointer"
                      >
                        {DEVIANCE_FORMAT_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Custom Pattern formula adjuster when custom-pattern is active */}
                    {devianceFormat === "custom-pattern" && (
                      <div className="space-y-1.5 p-2 bg-zinc-900/80 rounded-lg border border-zinc-800">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] text-zinc-300 font-bold">Custom Formula Pattern:</span>
                          <span className="text-[8.5px] text-zinc-500">Click tokens to insert</span>
                        </div>
                        <input
                          type="text"
                          value={devianceCustomPattern}
                          onChange={(e) => setDevianceCustomPattern(e.target.value)}
                          className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs text-amber-200 font-mono focus:outline-none focus:border-amber-400"
                          placeholder="{years}Y {months}Mo {days}D {hours}H"
                        />
                        {/* Token insertion chips */}
                        <div className="flex items-center gap-1 flex-wrap pt-1">
                          {DEVIANCE_CUSTOM_TOKENS.map((tk) => (
                            <button
                              key={tk.token}
                              type="button"
                              onClick={() => setDevianceCustomPattern((prev) => `${prev} ${tk.token}`.trim())}
                              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] font-mono text-zinc-300 border border-zinc-700 transition-colors cursor-pointer"
                              title={`${tk.label} (e.g. ${tk.example})`}
                            >
                              {tk.token}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Label Descriptor Selector */}
                    <div>
                      <span className="text-[10px] text-zinc-400 font-bold block mb-1 uppercase tracking-wider">
                        Label Descriptor:
                      </span>
                      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                        {[
                          { id: "Time Since Recorded", label: "Time Since" },
                          { id: "Recorded", label: "Recorded" },
                          { id: "Deviance", label: "Deviance" },
                        ].map((lb) => (
                          <button
                            key={lb.id}
                            type="button"
                            onClick={() => setDevianceLabel(lb.id)}
                            className={`px-2 py-1 rounded border text-center transition-colors cursor-pointer ${
                              devianceLabel === lb.id
                                ? "bg-amber-500/25 border-amber-400 text-amber-300 font-bold"
                                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                            }`}
                          >
                            {lb.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Analog / Digital Display Mode (for watch styles) */}
              {isAnalogStyle && (
                <div>
                  <span className="text-zinc-400 text-[10px] font-bold block mb-1 uppercase">
                    Display Components:
                  </span>
                  <div className="grid grid-cols-3 gap-1 text-[10px]">
                    {(
                      [
                        { id: "both", label: "Dial + Text" },
                        { id: "dial_only", label: "Dial Only" },
                        { id: "digital_only", label: "Text Only" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        onClick={() => setDisplayMode(m.id)}
                        className={`px-1.5 py-1 rounded border text-center transition-colors cursor-pointer ${
                          displayMode === m.id
                            ? "bg-amber-500/25 border-amber-400 text-amber-300 font-bold"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Decimal Precision Options */}
              <div>
                <span className="text-zinc-400 text-[10px] font-bold block mb-1 uppercase">
                  Decimal Accuracy & Centiseconds:
                </span>
                <div className="grid grid-cols-5 gap-1 text-[10px]">
                  {(
                    [
                      { id: "none", label: "00s" },
                      { id: "tenths", label: ".t" },
                      { id: "centiseconds", label: ".cc (1/100s)" },
                      { id: "milliseconds", label: ".ms" },
                      { id: "frames", label: "Frames" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setDecimalPrecision(p.id)}
                      className={`px-1 py-1 rounded border text-center truncate transition-colors cursor-pointer ${
                        decimalPrecision === p.id
                          ? "bg-emerald-600/30 border-emerald-400 text-emerald-300 font-bold"
                          : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Formula Switch & Guide Button */}
              <div className="p-2 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="clock-custom-formula-toggle"
                    checked={useCustomFormula}
                    onChange={(e) => setUseCustomFormula(e.target.checked)}
                    className="accent-blue-500 w-3.5 h-3.5"
                  />
                  <label htmlFor="clock-custom-formula-toggle" className="text-[11px] text-zinc-300 cursor-pointer">
                    Enable Custom Formula
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setIsFormulaGuideOpen(true)}
                  className="px-2.5 py-1 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <HelpCircle className="w-3 h-3" />
                  <span>Custom Formula Configuration</span>
                </button>
              </div>

                </>
              )}

              {/* Sizing Controls */}
              <div className="space-y-2">
                {isAnalogStyle && displayMode !== "digital_only" && (
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-0.5">
                      <span>Watch Dial Scale:</span>
                      <span className="text-white font-bold">{Math.round(watchDialScale * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0.6"
                      max="2.5"
                      step="0.05"
                      value={watchDialScale}
                      onChange={(e) => setWatchDialScale(parseFloat(e.target.value))}
                      className="w-full accent-amber-400 bg-zinc-800 rounded h-1.5"
                    />
                  </div>
                )}
                {displayMode !== "dial_only" && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-0.5">
                        <span>{isLocation ? "Text Size:" : "Time Font Size:"}</span>
                        <span className="text-white font-bold">{timeSize}px</span>
                      </div>
                      <input
                        type="range"
                        min="12"
                        max="72"
                        step="1"
                        value={timeSize}
                        onChange={(e) => setTimeSize(parseInt(e.target.value, 10))}
                        className="w-full accent-blue-500 bg-zinc-800 rounded h-1.5 cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-0.5">
                        <span>{isLocation ? "Small Line Size:" : "Date Font Size:"}</span>
                        <span className="text-white font-bold">{dateSize}px</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="48"
                        step="1"
                        value={dateSize}
                        onChange={(e) => setDateSize(parseInt(e.target.value, 10))}
                        className="w-full accent-blue-500 bg-zinc-800 rounded h-1.5 cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Color Preset Palette */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-zinc-400 text-[10px] font-bold uppercase">
                    Color Preset:
                  </span>
                  {colorPreset === "custom" && (
                    <span className="text-[10px] text-amber-300 font-mono font-bold">
                      Custom: {customColor}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {/* Selection Color (S in Circle) option button */}
                  <button
                    type="button"
                    onClick={() => setColorPreset("custom")}
                    className={`w-5 h-5 rounded-full border flex items-center justify-center font-black text-[10px] transition-transform cursor-pointer shadow-md ${
                      colorPreset === "custom"
                        ? "scale-125 ring-2 ring-amber-400 border-white bg-amber-500 text-black font-extrabold"
                        : "bg-zinc-800 border-zinc-600 text-amber-300 hover:scale-110 hover:border-amber-400"
                    }`}
                    title="Selection Color (S in Circle, Custom Color Picker)"
                  >
                    S
                  </button>
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        setColorPreset(c.id);
                        setCustomColor(c.hex);
                      }}
                      style={{ backgroundColor: c.hex }}
                      className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                        colorPreset === c.id ? "scale-125 ring-2 ring-white border-white" : "border-zinc-800 hover:scale-110"
                      }`}
                      title={c.label}
                    />
                  ))}
                </div>
                {/* Native Custom Selection Color Picker */}
                {colorPreset === "custom" && (
                  <div className="mt-2 flex items-center gap-2 p-1.5 bg-zinc-950 border border-zinc-800 rounded-lg">
                    <input
                      type="color"
                      value={customColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      className="w-7 h-7 rounded border border-zinc-700 bg-transparent cursor-pointer p-0"
                    />
                    <input
                      type="text"
                      value={customColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded text-xs px-2 py-1 text-white font-mono uppercase"
                      placeholder="#00E5FF"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Bar with Close Button (pinned outside scroll container) */}
            <div className="pt-2 mt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2">
              <span className="text-[10px] text-zinc-500 font-mono italic">
                Dismisses 3s after mouse leaves
              </span>
              <button
                type="button"
                onClick={() => setIsMenuOpen(false)}
                className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-900 text-zinc-200 hover:text-white rounded-lg text-xs font-mono font-medium border border-zinc-700 shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>
          )}
        </div>
      </div>

      {/* Clock Formula Guide Modal */}
      <ClockFormulaGuideModal
        isOpen={isFormulaGuideOpen}
        onClose={() => setIsFormulaGuideOpen(false)}
        currentFormula={customFormula}
        onApplyFormula={(f) => {
          setCustomFormula(f);
          setUseCustomFormula(true);
        }}
        fps={fps}
      />
    </>
  );
};

export default DateTimeHudOverlay;
