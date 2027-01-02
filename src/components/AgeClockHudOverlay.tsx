import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import { useAppVersion } from "../config/version";
import { CakeCandleIcon } from "./CakeCandleIcon";
import {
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
  User,
  Baby,
  Heart,
  Battery,
  FlaskConical,
  Wine,
  Cpu,
  FolderHeart,
  Edit2,
  Trash2,
  Calendar,
  Layers,
  ChevronLeft,
  ChevronRight,
  Download,
  Upload,
  RefreshCw,
  Star,
  Tag,
  Award,
  Zap,
  Package,
  Shield,
  Bookmark,
  Gem,
  Gift,
  Sun,
  Trophy,
  Coffee,
  Flame,
  Compass,
  Camera,
  Anchor,
  Music,
  PlusCircle,
  HelpCircle,
  BookOpen,
  Code,
  Info,
  TrendingUp,
  Ruler,
  Scale,
  ChevronsDown,
  ChevronsUp,
  AlertCircle,
} from "lucide-react";
import { safeAlert } from "../utils";
import { usePlayerConfigStorage } from "../utils/playerConfigStore";
import { COLOR_PRESETS, ColorPreset, hexToRgba } from "./DateTimeHudOverlay";
import {
  GrowthDataPoint,
  GrowthChartSettings,
  DEFAULT_GROWTH_SETTINGS,
  HeightUnit,
  WeightUnit,
} from "../growthTrackingUtils";
import { GrowthDataModal } from "./GrowthDataModal";
import { GRAPH_STYLE_THEMES } from "./GrowthChartHudOverlay";

export interface CustomCategory {
  id: string;
  label: string;
  iconType: "emoji" | "premade";
  emoji?: string;
  iconName?: string;
  color: string;
}

export interface AgeClockSubject {
  id: string;
  name: string;
  birthDate: string; // YYYY-MM-DD
  birthTime?: string; // HH:MM:SS or HH:MM
  category: string;
  notes?: string;
  color?: string;
  included?: boolean;
  growthData?: GrowthDataPoint[];
  heightUnit?: HeightUnit;
  weightUnit?: WeightUnit;
  showGrowthChart?: boolean;
  whoGender?: "female" | "male";
}


export type AgeFormatOption =
  | "simple-compact"
  | "simple-words"
  | "simple-suffix"
  | "simple-years"
  | "custom-pattern"
  | "long-single"
  | "long-two-line"
  | "short-single"
  | "short-two-line"
  | "high-precision"
  | "digital-colon"
  | "decimal-unit"
  | "milestone-compact";

export type AgeUnitOption =
  | "years"
  | "months"
  | "weeks"
  | "days"
  | "hours"
  | "minutes"
  | "seconds";

export type AgeStylePreset =
  | "playful-cartoony"
  | "scientific-lab"
  | "modern-clean"
  | "cyber-neon"
  | "cinematic-gold";

export interface OverlayBounds {
  isOpen: boolean;
  top: number;
  bottom: number;
  left: number;
  right: number;
  isRightSide: boolean;
}

export interface AgeClockHudOverlayProps {
  timestamp: number; // Current video playback timestamp (ms)
  isOpen: boolean;
  onClose: () => void;
  isExpandedMode?: boolean;
  fps?: number;
  onBoundsChange?: (bounds: OverlayBounds | null) => void;
  onMenuOpenChange?: (isOpen: boolean) => void;
}

export const DEFAULT_SUBJECTS: AgeClockSubject[] = [
  {
    id: "subj_default_1",
    name: "John Smith",
    birthDate: "1980-05-12",
    birthTime: "14:30:00",
    category: "person",
    notes: "Family member age tracker",
    showGrowthChart: true,
  },
  {
    id: "subj_default_2",
    name: "Jane",
    birthDate: "2015-08-25",
    birthTime: "08:15:00",
    category: "child",
    notes: "Kids growth timeline",
    showGrowthChart: true,
    growthData: [
      { id: "gp_jane_1", date: "2016-08-25", heightCm: 75.8, weightKg: 9.6, notes: "1 Year checkup" },
      { id: "gp_jane_2", date: "2017-08-25", heightCm: 87.5, weightKg: 12.2, notes: "2 Year checkup" },
      { id: "gp_jane_3", date: "2018-08-25", heightCm: 96.0, weightKg: 14.4, notes: "3 Year checkup" },
      { id: "gp_jane_4", date: "2020-08-25", heightCm: 109.5, weightKg: 18.2, notes: "5 Year checkup" },
    ],
  },
  {
    id: "subj_default_3",
    name: "Cell #4 (Lithium)",
    birthDate: "2023-01-10",
    birthTime: "00:00:00",
    category: "battery",
    notes: "Battery cell aging cycle test",
  },
];

export const CATEGORY_ICONS: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  person: { label: "Person", icon: <User className="w-3 h-3" />, color: "text-blue-400" },
  child: { label: "Child / Baby", icon: <Baby className="w-3 h-3" />, color: "text-pink-400" },
  pet: { label: "Pet", icon: <Heart className="w-3 h-3" />, color: "text-rose-400" },
  battery: { label: "Battery", icon: <Battery className="w-3 h-3" />, color: "text-emerald-400" },
  chemical: { label: "Chemical / Lab", icon: <FlaskConical className="w-3 h-3" />, color: "text-purple-400" },
  wine: { label: "Wine / Vintage", icon: <Wine className="w-3 h-3" />, color: "text-amber-400" },
  hardware: { label: "Hardware / Specimen", icon: <Cpu className="w-3 h-3" />, color: "text-cyan-400" },
  project: { label: "Project", icon: <FolderHeart className="w-3 h-3" />, color: "text-indigo-400" },
  other: { label: "Custom Object", icon: <Sparkles className="w-3 h-3" />, color: "text-zinc-400" },
};

export const AVAILABLE_LUCIDE_ICONS: Record<string, React.ReactNode> = {
  user: <User className="w-3 h-3" />,
  baby: <Baby className="w-3 h-3" />,
  heart: <Heart className="w-3 h-3" />,
  battery: <Battery className="w-3 h-3" />,
  flask: <FlaskConical className="w-3 h-3" />,
  wine: <Wine className="w-3 h-3" />,
  cpu: <Cpu className="w-3 h-3" />,
  folder: <FolderHeart className="w-3 h-3" />,
  coffee: <Coffee className="w-3 h-3" />,
  flame: <Flame className="w-3 h-3" />,
  compass: <Compass className="w-3 h-3" />,
  camera: <Camera className="w-3 h-3" />,
  star: <Star className="w-3 h-3" />,
  tag: <Tag className="w-3 h-3" />,
  award: <Award className="w-3 h-3" />,
  zap: <Zap className="w-3 h-3" />,
  shield: <Shield className="w-3 h-3" />,
  gem: <Gem className="w-3 h-3" />,
  gift: <Gift className="w-3 h-3" />,
  sun: <Sun className="w-3 h-3" />,
  trophy: <Trophy className="w-3 h-3" />,
};

export function getCategoryInfo(
  categoryKey: string,
  customCategories: CustomCategory[] = []
): { label: string; icon: React.ReactNode; color: string } {
  if (CATEGORY_ICONS[categoryKey]) {
    return CATEGORY_ICONS[categoryKey];
  }

  const found = customCategories.find((cc) => cc.id === categoryKey);
  if (found) {
    let resolvedIcon: React.ReactNode = <Sparkles className="w-3 h-3" />;
    if (found.iconType === "emoji") {
      resolvedIcon = <span className="text-[11px] leading-none select-none">{found.emoji || "✨"}</span>;
    } else if (found.iconName && AVAILABLE_LUCIDE_ICONS[found.iconName]) {
      resolvedIcon = AVAILABLE_LUCIDE_ICONS[found.iconName];
    }

    return {
      label: found.label,
      icon: resolvedIcon,
      color: found.color || "text-zinc-400",
    };
  }

  return {
    label: categoryKey,
    icon: <Sparkles className="w-3 h-3" />,
    color: "text-zinc-400",
  };
}

export interface StyleCustomization {
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

export const DEFAULT_STYLE_CUSTOMIZATIONS: Record<AgeStylePreset, StyleCustomization> = {
  "modern-clean": {
    fontFamily: "Inter, system-ui, -apple-system, sans-serif",
    bold: true,
    italic: false,
    underline: false,
  },
  "playful-cartoony": {
    fontFamily: '"Comic Sans MS", "Comic Sans", cursive, sans-serif',
    bold: true,
    italic: false,
    underline: false,
  },
  "scientific-lab": {
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    bold: true,
    italic: false,
    underline: false,
  },
  "cyber-neon": {
    fontFamily: '"Orbitron", ui-monospace, monospace',
    bold: true,
    italic: false,
    underline: false,
  },
  "cinematic-gold": {
    fontFamily: 'Georgia, "Times New Roman", serif',
    bold: false,
    italic: true,
    underline: false,
  },
};

export const AVAILABLE_FONT_FAMILIES = [
  { label: "Comic Sans (Playful)", value: '"Comic Sans MS", "Comic Sans", cursive, sans-serif' },
  { label: "Inter / Sans-Serif (Modern)", value: 'Inter, system-ui, -apple-system, sans-serif' },
  { label: "Monospace / Terminal (Digital)", value: 'ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace' },
  { label: "Georgia / Serif (Cinematic)", value: 'Georgia, "Times New Roman", Cambria, serif' },
  { label: "Impact / Heavy Bold", value: 'Impact, "Arial Black", sans-serif' },
  { label: "Cursive / Handwriting", value: '"Brush Script MT", "Segoe Script", cursive' },
  { label: "Trebuchet / Geometric", value: '"Trebuchet MS", "Lucida Sans", sans-serif' },
  { label: "Courier / Retro Typewriter", value: '"Courier New", Courier, monospace' },
];

export const AGE_STYLE_THEMES: {
  id: AgeStylePreset;
  label: string;
  badge: string;
  desc: string;
  fontClass: string;
}[] = [
  {
    id: "modern-clean",
    label: "Modern Minimalist",
    badge: "Clean",
    desc: "Clean sans-serif font",
    fontClass: "font-sans font-semibold tracking-normal",
  },
  {
    id: "playful-cartoony",
    label: "Playful",
    badge: "Bubbly",
    desc: "Bubbly Comic Sans font",
    fontClass: "font-sans font-black tracking-tight",
  },
  {
    id: "scientific-lab",
    label: "Laboratory",
    badge: "Formal",
    desc: "Digital monospace font",
    fontClass: "font-mono font-bold tracking-wider",
  },
  {
    id: "cyber-neon",
    label: "Cyber Neon",
    badge: "Neon",
    desc: "Futuristic glow font",
    fontClass: "font-mono font-black tracking-widest uppercase",
  },
  {
    id: "cinematic-gold",
    label: "Cinematic Serif",
    badge: "Serif",
    desc: "Roman serif font",
    fontClass: "font-serif italic font-semibold tracking-wide",
  },
];

export const AGE_FORMATS: { id: AgeFormatOption; label: string; example: string }[] = [
  {
    id: "simple-compact",
    label: "Simple Static (2y 5m)",
    example: "John Smith: 2y 5m",
  },
  {
    id: "simple-words",
    label: "Simple Words (2 Years 5 Months)",
    example: "John Smith: 2 Years 5 Months",
  },
  {
    id: "simple-suffix",
    label: "Simple Suffix (2yo, 5mo)",
    example: "John Smith: 2yo, 5mo",
  },
  {
    id: "simple-years",
    label: "Simple Years Only (2 Years / 2yo)",
    example: "John Smith: 2 Years Old",
  },
  {
    id: "custom-pattern",
    label: "Custom Formula ({y}y {m}m ...)",
    example: "Custom user formula pattern string e.g. {y}y {m}m",
  },
  {
    id: "long-single",
    label: "Long Form (Live Ticking)",
    example: "John Smith: 45 Years, 5 Months, 4 Days, 3 Hours, 32 Mins, 34s",
  },
  {
    id: "long-two-line",
    label: "Two Lines (Name + Full Age)",
    example: "John Smith \n45 Years, 5 Months, 4 Days, 3h 32m 34s",
  },
  {
    id: "short-single",
    label: "Short Form (Live Ticking)",
    example: "John Smith: 45y, 5m, 4d, 3h32m34s",
  },
  {
    id: "short-two-line",
    label: "Two Lines (Short & Compact)",
    example: "John Smith \n45y 5m 4d 3h32m34s",
  },
  {
    id: "high-precision",
    label: "High Precision (with Milliseconds)",
    example: "John Smith: 45y, 5m, 4d, 3h32m34s734ms",
  },
  {
    id: "digital-colon",
    label: "Digital Colon Stopwatch",
    example: "8d:39m:52h:32m24s:953ms or 45y:05m:04d:03h:32m:34s",
  },
  {
    id: "decimal-unit",
    label: "Decimal Live Ticker (0 to 15 Decimals)",
    example: "45.349233018274 Years (or Months, Days, Hours, Seconds)",
  },
  {
    id: "milestone-compact",
    label: "Milestone & Total Days",
    example: "🎂 45 yrs, 5 mos (Day 16,589)",
  },
];

export const AGE_UNITS: { id: AgeUnitOption; label: string; singular: string }[] = [
  { id: "years", label: "Years", singular: "Year" },
  { id: "months", label: "Months", singular: "Month" },
  { id: "weeks", label: "Weeks", singular: "Week" },
  { id: "days", label: "Days", singular: "Day" },
  { id: "hours", label: "Hours", singular: "Hour" },
  { id: "minutes", label: "Minutes", singular: "Minute" },
  { id: "seconds", label: "Seconds", singular: "Second" },
];

export const getPluralizedValue = (num: number, unitSingular: string, unitPlural: string): string => {
  if (num === 0 || num === 1) {
    return `${num} ${unitSingular}`;
  }
  return `${num} ${unitPlural}`;
};

/**
 * Custom formula pattern formatter for age strings
 */
export function formatCustomAgePattern(
  pattern: string,
  breakdown: any,
  subj: AgeClockSubject
): string {
  if (!pattern || !breakdown) return "";
  const {
    isBeforeBirth,
    years = 0,
    months = 0,
    days = 0,
    hours = 0,
    minutes = 0,
    seconds = 0,
    milliseconds = 0,
    totalYears = 0,
    totalMonths = 0,
    totalWeeks = 0,
    totalDays = 0,
    totalHours = 0,
    totalMinutes = 0,
    totalSeconds = 0,
  } = breakdown;

  const sign = isBeforeBirth ? "-" : "";
  let result = pattern;

  // Words pluralization helpers
  const getPlural = (num: number, singular: string, plural: string) =>
    num === 1 ? `${num} ${singular}` : `${num} ${plural}`;

  // Member meta tokens
  result = result.replace(/\{sign\}/gi, sign);
  result = result.replace(/\{name\}/gi, subj?.name || "");
  result = result.replace(/\{category\}/gi, subj?.category || "");
  result = result.replace(/\{birth_date\}/gi, subj?.birthDate || "");
  result = result.replace(/\{birth_time\}/gi, subj?.birthTime || "");

  // Word pluralized tokens
  result = result.replace(/\{years_words\}/gi, getPlural(years, "Year", "Years"));
  result = result.replace(/\{months_words\}/gi, getPlural(months, "Month", "Months"));
  result = result.replace(/\{days_words\}/gi, getPlural(days, "Day", "Days"));
  result = result.replace(/\{hours_words\}/gi, getPlural(hours, "Hour", "Hours"));
  result = result.replace(/\{minutes_words\}/gi, getPlural(minutes, "Minute", "Minutes"));
  result = result.replace(/\{seconds_words\}/gi, getPlural(seconds, "Second", "Seconds"));

  // Short suffix tokens
  result = result.replace(/\{yo\}/gi, `${years}yo`);
  result = result.replace(/\{mo\}/gi, `${months}mo`);
  result = result.replace(/\{do\}/gi, `${days}do`);
  result = result.replace(/\{ho\}/gi, `${hours}ho`);

  // Total continuous tokens
  const computedTotalHours = totalHours || totalDays * 24;
  const computedTotalMinutes = totalMinutes || totalDays * 1440;
  const computedTotalSeconds = totalSeconds || totalDays * 86400;
  const computedTotalMs = computedTotalSeconds * 1000;

  result = result.replace(/\{total_years\}/gi, totalYears ? totalYears.toFixed(2) : "0.00");
  result = result.replace(/\{total_months\}/gi, Math.floor(totalMonths || 0).toLocaleString());
  result = result.replace(/\{total_weeks\}/gi, Math.floor(totalWeeks || 0).toLocaleString());
  result = result.replace(/\{total_days\}/gi, Math.floor(totalDays || 0).toLocaleString());
  result = result.replace(/\{total_hours\}/gi, Math.floor(computedTotalHours || 0).toLocaleString());
  result = result.replace(/\{total_minutes\}/gi, Math.floor(computedTotalMinutes || 0).toLocaleString());
  result = result.replace(/\{total_seconds\}/gi, Math.floor(computedTotalSeconds || 0).toLocaleString());
  result = result.replace(/\{total_ms\}/gi, Math.floor(computedTotalMs || 0).toLocaleString());

  // Individual component tokens
  result = result.replace(/\{y\}/gi, String(years));
  result = result.replace(/\{m\}/gi, String(months));
  result = result.replace(/\{d\}/gi, String(days));
  result = result.replace(/\{w\}/gi, String(Math.floor(days / 7)));
  result = result.replace(/\{h\}/gi, String(hours).padStart(2, "0"));
  result = result.replace(/\{min\}|\{i\}/gi, String(minutes).padStart(2, "0"));
  result = result.replace(/\{s\}/gi, String(seconds).padStart(2, "0"));
  result = result.replace(/\{ms\}/gi, String(milliseconds).padStart(3, "0"));

  if (isBeforeBirth && !pattern.includes("{sign}")) {
    result = sign + result;
  }

  return result;
}

/**
 * Calculates detailed calendar age breakdown and continuous decimal values
 */
export function calculateAgeBreakdown(
  birthDateStr: string,
  birthTimeStr: string | undefined,
  targetTimestamp: number
) {
  if (!birthDateStr || !targetTimestamp || isNaN(targetTimestamp)) {
    return null;
  }

  // Parse birth timestamp
  const timePart = birthTimeStr ? (birthTimeStr.length === 5 ? `${birthTimeStr}:00` : birthTimeStr) : "00:00:00";
  const birthDate = new Date(`${birthDateStr}T${timePart}`);
  const birthTimestamp = birthDate.getTime();

  if (isNaN(birthTimestamp)) return null;

  const isBeforeBirth = targetTimestamp < birthTimestamp;
  const absDiffMs = Math.abs(targetTimestamp - birthTimestamp);

  // Exact calendar differences
  const dStart = new Date(isBeforeBirth ? targetTimestamp : birthTimestamp);
  const dEnd = new Date(isBeforeBirth ? birthTimestamp : targetTimestamp);

  let years = dEnd.getFullYear() - dStart.getFullYear();
  let months = dEnd.getMonth() - dStart.getMonth();
  let days = dEnd.getDate() - dStart.getDate();
  let hours = dEnd.getHours() - dStart.getHours();
  let minutes = dEnd.getMinutes() - dStart.getMinutes();
  let seconds = dEnd.getSeconds() - dStart.getSeconds();
  let milliseconds = dEnd.getMilliseconds() - dStart.getMilliseconds();

  if (milliseconds < 0) {
    milliseconds += 1000;
    seconds -= 1;
  }
  if (seconds < 0) {
    seconds += 60;
    minutes -= 1;
  }
  if (minutes < 0) {
    minutes += 60;
    hours -= 1;
  }
  if (hours < 0) {
    hours += 24;
    days -= 1;
  }
  if (days < 0) {
    const prevMonthDays = new Date(dEnd.getFullYear(), dEnd.getMonth(), 0).getDate();
    days += prevMonthDays;
    months -= 1;
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }

  // Decimal calculations
  const totalSeconds = absDiffMs / 1000;
  const totalMinutes = absDiffMs / (60 * 1000);
  const totalHours = absDiffMs / (3600 * 1000);
  const totalDays = absDiffMs / (86400 * 1000);
  const totalWeeks = absDiffMs / (7 * 86400 * 1000);
  const totalMonths = absDiffMs / (30.4375 * 86400 * 1000);
  const totalYears = absDiffMs / (365.2425 * 86400 * 1000);

  return {
    isBeforeBirth,
    years: Math.max(0, years),
    months: Math.max(0, months),
    days: Math.max(0, days),
    hours: Math.max(0, hours),
    minutes: Math.max(0, minutes),
    seconds: Math.max(0, seconds),
    milliseconds: Math.max(0, milliseconds),
    totalYears,
    totalMonths,
    totalWeeks,
    totalDays,
    totalHours,
    totalMinutes,
    totalSeconds,
    absDiffMs,
  };
}

export const AgeClockHudOverlay: React.FC<AgeClockHudOverlayProps> = ({
  timestamp,
  isOpen,
  onClose,
  isExpandedMode = false,
  fps = 30,
  onBoundsChange,
  onMenuOpenChange,
}) => {
  const surfaceWin = useSurfaceWindow();
  const { displayVersion: appDisplayVersion } = useAppVersion();
  const cfgStorage = usePlayerConfigStorage();
  const didMountPersistRef = useRef(false);

  // Members & Subjects State
  const [subjects, setSubjects] = useState<AgeClockSubject[]>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_age_clock_members");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const hasAnyGrowthExplicit = parsed.some((s: any) => s.showGrowthChart !== undefined);
          if (!hasAnyGrowthExplicit) {
            return parsed.map((s: any) => ({
              ...s,
              showGrowthChart: s.id === "subj_default_2" || (s.growthData && s.growthData.length > 0) ? true : false,
            }));
          }
          return parsed;
        }
      }
    } catch {}
    return DEFAULT_SUBJECTS;
  });

  const [customCategories, setCustomCategories] = useState<CustomCategory[]>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_age_clock_custom_categories");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_custom_categories", JSON.stringify(customCategories));
  }, [customCategories, cfgStorage]);

  // Dynamic Custom Category Form States
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newCatIconType, setNewCatIconType] = useState<"premade" | "emoji">("premade");
  const [newCatEmoji, setNewCatEmoji] = useState("🚀");
  const [newCatIconName, setNewCatIconName] = useState("coffee");
  const [newCatColor, setNewCatColor] = useState("text-amber-400");

  const [activeSubjectId, setActiveSubjectId] = useState<string>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_age_clock_active_subject");
    return saved || (DEFAULT_SUBJECTS[0]?.id || "subj_default_1");
  });

  // Display configuration state
  const [nameSize, setNameSize] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_age_clock_name_size");
    return saved ? Math.max(10, Math.min(60, Number(saved))) : 16;
  });

  const [ageSize, setAgeSize] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_age_clock_age_size");
    return saved ? Math.max(12, Math.min(84, Number(saved))) : 26;
  });

  const [colorPreset, setColorPreset] = useState<ColorPreset>(() => {
    return (cfgStorage.getItem("stitch_dvr_age_clock_color_preset") as ColorPreset) || "cyber-emerald";
  });

  const [customColor, setCustomColor] = useState<string>(() => {
    return cfgStorage.getItem("stitch_dvr_age_clock_custom_color") || "#10B981";
  });

  const [customHistory, setCustomHistory] = useState<string[]>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_age_clock_custom_history");
      return saved ? JSON.parse(saved) : ["#10B981", "#06B6D4", "#F59E0B", "#EC4899", "#8B5CF6", "#3B82F6"];
    } catch {
      return ["#10B981", "#06B6D4", "#F59E0B", "#EC4899", "#8B5CF6", "#3B82F6"];
    }
  });

  const [stylePreset, setStylePreset] = useState<AgeStylePreset>(() => {
    return (cfgStorage.getItem("stitch_dvr_age_clock_style_preset") as AgeStylePreset) || "playful-cartoony";
  });

  const [ageFormat, setAgeFormat] = useState<AgeFormatOption>(() => {
    return (cfgStorage.getItem("stitch_dvr_age_clock_age_format") as AgeFormatOption) || "long-single";
  });

  const [decimalUnit, setDecimalUnit] = useState<AgeUnitOption>(() => {
    return (cfgStorage.getItem("stitch_dvr_age_clock_decimal_unit") as AgeUnitOption) || "years";
  });

  const [decimalPrecision, setDecimalPrecision] = useState<number>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_age_clock_decimal_precision");
    return saved !== null ? Math.max(0, Math.min(15, Number(saved))) : 6;
  });

  const [showSubjectName, setShowSubjectName] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_age_clock_show_name") !== "false";
  });

  const [showCategoryBadge, setShowCategoryBadge] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_age_clock_show_badge") !== "false";
  });

  const [showAllStacked, setShowAllStacked] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_age_clock_show_all_stacked") === "true";
  });

  const [isFormulaHelpOpen, setIsFormulaHelpOpen] = useState<boolean>(false);

  const [selectedCategories, setSelectedCategories] = useState<string[]>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_age_clock_selected_categories");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
      const legacy = cfgStorage.getItem("stitch_dvr_age_clock_category_filter");
      if (legacy) {
        return legacy === "all" ? ["all"] : [legacy];
      }
    } catch {}
    return ["all"];
  });

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_age_clock_selected_categories",
      JSON.stringify(selectedCategories),
    );
  }, [selectedCategories, cfgStorage]);

  const [styleCustomizations, setStyleCustomizations] = useState<Record<AgeStylePreset, StyleCustomization>>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_age_clock_style_customizations");
      if (saved) {
        return { ...DEFAULT_STYLE_CUSTOMIZATIONS, ...JSON.parse(saved) };
      }
    } catch {}
    return { ...DEFAULT_STYLE_CUSTOMIZATIONS };
  });

  const [customFormatPattern, setCustomFormatPattern] = useState<string>(() => {
    return cfgStorage.getItem("stitch_dvr_age_clock_custom_format") || "{y}y {m}m";
  });

  // UI Popover States
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const [isMemberManagerOpen, setIsMemberManagerOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<AgeClockSubject | null>(null);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [hexInputValue, setHexInputValue] = useState(customColor);
  const [memberFormError, setMemberFormError] = useState<string | null>(null);

  // Member Manager / Edit Menu Scrollbar & Viewport Clamping
  const memberAnchorRef = useRef<HTMLDivElement>(null);
  const memberScrollRef = useRef<HTMLDivElement>(null);
  const memberContentRef = useRef<HTMLDivElement>(null);
  const [memberPanelLayout, setMemberPanelLayout] = useState<{ maxHeight: number; shiftY: number }>({
    maxHeight: 580,
    shiftY: 0,
  });
  const [canScrollDown, setCanScrollDown] = useState(false);
  const [canScrollUp, setCanScrollUp] = useState(false);

  const updateMemberScrollIndicators = useCallback(() => {
    const el = memberScrollRef.current;
    if (!el) {
      setCanScrollDown(false);
      setCanScrollUp(false);
      return;
    }
    const remainingBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setCanScrollDown(remainingBottom > 12);
    setCanScrollUp(el.scrollTop > 12);
  }, []);

  const scrollMemberMenuToBottom = useCallback(() => {
    const el = memberScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, []);

  const scrollMemberMenuToTop = useCallback(() => {
    const el = memberScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  // Growth Tracking & Background Display Settings
  const [isGrowthGraphsOpen, setIsGrowthGraphsOpen] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_growth_chart_overlay_open") === "true";
  });

  useEffect(() => {
    const handleSyncGrowth = (e: any) => {
      if (e?.detail?.open !== undefined) {
        const srcNs = e.detail.sourceNamespace;
        const myNs = cfgStorage.namespace || "main";
        if (srcNs && srcNs !== myNs && !(cfgStorage.isMapPlayer && cfgStorage.syncWithMain && srcNs === "main")) {
          return;
        }
        setIsGrowthGraphsOpen(Boolean(e.detail.open));
      }
    };
    window.addEventListener("stitch-growth-overlay-toggled", handleSyncGrowth);
    return () => window.removeEventListener("stitch-growth-overlay-toggled", handleSyncGrowth);
  }, [cfgStorage]);

  const [showAgeClockBackground, setShowAgeClockBackground] = useState<boolean>(() => {
    return cfgStorage.getItem("stitch_dvr_age_clock_show_background") !== "false";
  });

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_show_background", String(showAgeClockBackground));
  }, [showAgeClockBackground, cfgStorage]);

  const [growthSettings, setGrowthSettings] = useState<GrowthChartSettings>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_growth_chart_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_GROWTH_SETTINGS,
          ...parsed,
          heightUnit: parsed.heightUnit || (parsed.unitSystem === "metric" ? "cm" : "in"),
          weightUnit: parsed.weightUnit || (parsed.unitSystem === "metric" ? "kg" : "lbs"),
        };
      }
    } catch {}
    return DEFAULT_GROWTH_SETTINGS;
  });

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(growthSettings));
    window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: { ...growthSettings, sourceNamespace: cfgStorage.namespace || "main" } }));
  }, [growthSettings, cfgStorage]);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail) {
        setGrowthSettings((prev) => ({ ...prev, ...e.detail }));
      }
    };
    window.addEventListener("stitch-growth-settings-updated", handler);
    return () => window.removeEventListener("stitch-growth-settings-updated", handler);
  }, []);

  const [isGrowthModalOpen, setIsGrowthModalOpen] = useState(false);

  const handleSetHeightUnit = (unit: HeightUnit) => {
    setGrowthSettings((s) => ({ ...s, heightUnit: unit }));
    if (editingMember) {
      setEditingMember((m) => (m ? { ...m, heightUnit: unit } : null));
    }
  };

  const handleSetWeightUnit = (unit: WeightUnit) => {
    setGrowthSettings((s) => ({ ...s, weightUnit: unit }));
    if (editingMember) {
      setEditingMember((m) => (m ? { ...m, weightUnit: unit } : null));
    }
  };

  useEffect(() => {
    const handleOpenEdit = (e: any) => {
      const memberId = e.detail?.memberId;
      if (memberId) {
        const found = subjects.find((s) => s.id === memberId);
        if (found) {
          setEditingMember({ ...found });
          setMemberFormError(null);
          setIsMemberManagerOpen(true);
          setIsAddingNew(false);
          setIsMenuOpen(false);
        }
      }
    };
    window.addEventListener("stitch-open-member-edit", handleOpenEdit);
    return () => window.removeEventListener("stitch-open-member-edit", handleOpenEdit);
  }, [subjects]);

  useEffect(() => {
    onMenuOpenChange?.(isMenuOpen || isColorPickerOpen || isMemberManagerOpen);
  }, [isMenuOpen, isColorPickerOpen, isMemberManagerOpen, onMenuOpenChange]);

  // Percentage-based Positioning (0 to 100%)
  // Default: Left: 2%, Top: 18% (just below the clock if open)
  const [position, setPosition] = useState<{ xPercent: number; yPercent: number }>(() => {
    const saved = cfgStorage.getItem("stitch_dvr_age_clock_position");
    try {
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.xPercent !== undefined && parsed.yPercent !== undefined) {
          return parsed;
        }
        // Migrate legacy x/y pixels
        if (parsed.x !== undefined && parsed.y !== undefined) {
          return {
            xPercent: Math.max(1, Math.min(99, (parsed.x / 1200) * 100)),
            yPercent: Math.max(1, Math.min(99, (parsed.y / 700) * 100)),
          };
        }
      }
    } catch {}
    return { xPercent: 2, yPercent: 18 };
  });

  // Hover & Idle Autohide
  const [isMousedOver, setIsMousedOver] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const leaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isDraggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);


  // Reset scroll to top when switching between List / Add / Edit views
  useEffect(() => {
    setMemberFormError(null);
    if (memberScrollRef.current) {
      memberScrollRef.current.scrollTop = 0;
    }
    const raf = requestAnimationFrame(() => updateMemberScrollIndicators());
    return () => cancelAnimationFrame(raf);
  }, [isMemberManagerOpen, isAddingNew, editingMember?.id, updateMemberScrollIndicators]);

  // Keep Member Manager / Edit Menu within browser viewport and detect overflow scrollability
  useEffect(() => {
    if (!isMemberManagerOpen) return;

    const recomputeLayoutAndScroll = () => {
      const anchor = memberAnchorRef.current;
      if (anchor) {
        const rect = anchor.getBoundingClientRect();
        const anchorTop = rect.top;
        const viewportH = surfaceWin.innerHeight || 720;
        const viewportBudget = Math.max(240, viewportH - 28);
        const spaceBelow = viewportH - anchorTop - 16;

        let shiftY = 0;
        let maxHeight = Math.min(720, Math.max(220, spaceBelow));

        if (spaceBelow < 360 && viewportBudget > spaceBelow) {
          const desiredHeight = Math.min(680, viewportBudget);
          shiftY = Math.max(-(anchorTop - 14), spaceBelow - desiredHeight);
          const effectiveTop = Math.max(14, anchorTop + shiftY);
          maxHeight = Math.min(720, Math.max(220, viewportH - effectiveTop - 16));
        }

        setMemberPanelLayout((prev) =>
          prev.maxHeight === Math.round(maxHeight) && prev.shiftY === Math.round(shiftY)
            ? prev
            : { maxHeight: Math.round(maxHeight), shiftY: Math.round(shiftY) }
        );
      }

      requestAnimationFrame(() => updateMemberScrollIndicators());
    };

    recomputeLayoutAndScroll();
    const t = setTimeout(recomputeLayoutAndScroll, 60);

    window.addEventListener("resize", recomputeLayoutAndScroll);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        updateMemberScrollIndicators();
      });
      if (memberScrollRef.current) ro.observe(memberScrollRef.current);
      if (memberContentRef.current) ro.observe(memberContentRef.current);
    }

    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", recomputeLayoutAndScroll);
      ro?.disconnect();
    };
  }, [
    isMemberManagerOpen,
    isAddingNew,
    editingMember?.id,
    editingMember?.category,
    isCreatingCategory,
    subjects.length,
    position.xPercent,
    position.yPercent,
    updateMemberScrollIndicators,
  ]);

  const resetIdleTimer = () => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (isMenuOpen || isColorPickerOpen || isMemberManagerOpen || isDraggingRef.current) {
      return;
    }
    idleTimerRef.current = setTimeout(() => {
      setIsIdle(true);
    }, 2500);
  };

  const handleMouseEnter = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setIsMousedOver(true);
    setIsIdle(false);
    resetIdleTimer();
  };

  const handleMouseMove = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setIsMousedOver(true);
    setIsIdle(false);
    resetIdleTimer();
  };

  const handleMouseLeave = () => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
    }
    leaveTimerRef.current = setTimeout(() => {
      setIsMousedOver(false);
      setIsIdle(false);
      setIsMenuOpen(false);
      setIsColorPickerOpen(false);
      setIsMemberManagerOpen(false);
    }, 1500);
  };

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, []);

  // Save changes to localStorage for persistent configuration & export
  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_members", JSON.stringify(subjects));
    window.dispatchEvent(new CustomEvent("stitch-dvr-age-clock-updated"));
  }, [subjects, cfgStorage]);

  // Keep subjects in sync if modified by external overlays (e.g. closing a growth chart or editing data)
  useEffect(() => {
    const handleSyncFromExternal = () => {
      try {
        const saved = cfgStorage.getItem("stitch_dvr_age_clock_members");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setSubjects((prev) => {
              if (JSON.stringify(prev) !== JSON.stringify(parsed)) {
                return parsed;
              }
              return prev;
            });
          }
        }
      } catch {}
    };
    window.addEventListener("stitch-dvr-age-clock-updated", handleSyncFromExternal);
    return () => window.removeEventListener("stitch-dvr-age-clock-updated", handleSyncFromExternal);
  }, [cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_active_subject", activeSubjectId);
  }, [activeSubjectId, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_name_size", String(nameSize));
  }, [nameSize, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_age_size", String(ageSize));
  }, [ageSize, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_color_preset", colorPreset);
  }, [colorPreset, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_style_preset", stylePreset);
  }, [stylePreset, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_age_format", ageFormat);
  }, [ageFormat, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_custom_format", customFormatPattern);
  }, [customFormatPattern, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_decimal_unit", decimalUnit);
  }, [decimalUnit, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_decimal_precision", String(decimalPrecision));
  }, [decimalPrecision, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_show_name", String(showSubjectName));
  }, [showSubjectName, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_show_badge", String(showCategoryBadge));
  }, [showCategoryBadge, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_show_all_stacked", String(showAllStacked));
  }, [showAllStacked, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem(
      "stitch_dvr_age_clock_style_customizations",
      JSON.stringify(styleCustomizations)
    );
  }, [styleCustomizations, cfgStorage]);

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_age_clock_position", JSON.stringify(position));
  }, [position, cfgStorage]);

  useEffect(() => {
    didMountPersistRef.current = true;
  }, []);

  // Color selection helpers
  const handleSelectPreset = (presetId: ColorPreset) => {
    setColorPreset(presetId);
    cfgStorage.setItem("stitch_dvr_age_clock_color_preset", presetId);
    const p = COLOR_PRESETS.find((c) => c.id === presetId);
    if (p) {
      setCustomColor(p.hex);
      setHexInputValue(p.hex);
    }
  };

  const handleSelectCustomColor = (hex: string, addToHistory = false) => {
    const formattedHex = hex.startsWith("#") ? hex : `#${hex}`;
    setCustomColor(formattedHex);
    setHexInputValue(formattedHex);
    setColorPreset("custom");
    cfgStorage.setItem("stitch_dvr_age_clock_custom_color", formattedHex);
    cfgStorage.setItem("stitch_dvr_age_clock_color_preset", "custom");

    if (addToHistory) {
      setCustomHistory((prev) => {
        const filtered = prev.filter((c) => c.toLowerCase() !== formattedHex.toLowerCase());
        const updated = [formattedHex, ...filtered].slice(0, 8);
        cfgStorage.setItem("stitch_dvr_age_clock_custom_history", JSON.stringify(updated));
        return updated;
      });
    }
  };

  // Dragging support with Percentage preservation and Right/Left Flipping
  const hasMovedRef = useRef(false);
  const startMouseRef = useRef({ x: 0, y: 0 });
  const lastReportedBoundsRef = useRef<OverlayBounds | null>(null);

  const reportBounds = useCallback(() => {
    if (!isOpen || !containerRef.current) {
      if (lastReportedBoundsRef.current !== null) {
        lastReportedBoundsRef.current = null;
        onBoundsChange?.(null);
      }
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

    const newBounds: OverlayBounds = {
      isOpen: true,
      top: Math.max(0, topPx),
      bottom: Math.max(0, topPx + elemHeight),
      left: Math.max(0, leftPx),
      right: Math.max(0, parentRect.width - (leftPx + elemWidth)),
      isRightSide,
    };

    const prev = lastReportedBoundsRef.current;
    if (
      !prev ||
      prev.isOpen !== newBounds.isOpen ||
      Math.abs(prev.top - newBounds.top) > 1 ||
      Math.abs(prev.bottom - newBounds.bottom) > 1 ||
      Math.abs(prev.left - newBounds.left) > 1 ||
      Math.abs(prev.right - newBounds.right) > 1 ||
      prev.isRightSide !== newBounds.isRightSide
    ) {
      lastReportedBoundsRef.current = newBounds;
      onBoundsChange?.(newBounds);
    }
  }, [isOpen, onBoundsChange]);

  const handleDragStart = (e: React.MouseEvent) => {
    // Exclude interactive elements
    const target = e.target as HTMLElement;
    if (
      target.closest("button") ||
      target.closest("input") ||
      target.closest("select") ||
      target.closest("textarea") ||
      target.closest(".interactive-part") ||
      target.closest("a")
    ) {
      return;
    }
    const elem = containerRef.current;
    if (!elem) return;
    const parentEl = elem.parentElement || document.body;
    const parentRect = parentEl.getBoundingClientRect();
    const elemRect = elem.getBoundingClientRect();

    e.preventDefault();
    e.stopPropagation();
    isDraggingRef.current = true;
    hasMovedRef.current = false;

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startElemLeftPx = elemRect.left - parentRect.left;
    const startElemTopPx = elemRect.top - parentRect.top;
    const elemWidth = elemRect.width;
    const elemHeight = elemRect.height;

    const handleWindowMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const dx = moveEvent.clientX - startMouseX;
      const dy = moveEvent.clientY - startMouseY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        hasMovedRef.current = true;
      }

      // Anchor cursor: The window moves by exactly dx, dy so cursor stays anchored at clicked point
      const newLeftPx = Math.max(0, Math.min(parentRect.width - 40, startElemLeftPx + dx));
      const newTopPx = Math.max(0, Math.min(parentRect.height - 20, startElemTopPx + dy));
      const newYPercent = Math.max(0.5, Math.min(98, Number(((newTopPx / parentRect.height) * 100).toFixed(2))));

      const isRightSide = (newLeftPx + elemWidth / 2) > (parentRect.width / 2);
      let newXPercent: number;
      if (isRightSide) {
        const rightPx = parentRect.width - (newLeftPx + elemWidth);
        newXPercent = Math.max(0.5, Math.min(99.5, Number((((parentRect.width - rightPx) / parentRect.width) * 100).toFixed(2))));
      } else {
        newXPercent = Math.max(0.5, Math.min(99.5, Number(((newLeftPx / parentRect.width) * 100).toFixed(2))));
      }

      setPosition({
        xPercent: newXPercent,
        yPercent: newYPercent,
      });
      resetIdleTimer();

      if (onBoundsChange) {
        onBoundsChange({
          isOpen: true,
          top: newTopPx,
          bottom: newTopPx + elemHeight,
          left: newLeftPx,
          right: parentRect.width - (newLeftPx + elemWidth),
          isRightSide,
        });
      }
    };

    const handleWindowMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", handleWindowMouseMove);
      window.removeEventListener("mouseup", handleWindowMouseUp);
      resetIdleTimer();
      reportBounds();
    };

    window.addEventListener("mousemove", handleWindowMouseMove);
    window.addEventListener("mouseup", handleWindowMouseUp);
  };

  const activeSubject = subjects.find((s) => s.id === activeSubjectId) || null;

  const displayedSubjects = useMemo(() => {
    // 1. Filter subjects by active selected categories
    let categoryFiltered: AgeClockSubject[];
    if (selectedCategories.includes("all")) {
      categoryFiltered = subjects;
    } else if (selectedCategories.length === 0) {
      categoryFiltered = [];
    } else {
      categoryFiltered = subjects.filter((s) => selectedCategories.includes(s.category));
    }

    if (showAllStacked) {
      // Stacked Mode: Show all checked/included subjects within the selected categories
      return categoryFiltered.filter((s) => s.included !== false);
    }

    // Single Item Mode:
    // If activeSubject exists, matches the category filter, and is checked/included -> show it
    if (
      activeSubject &&
      (selectedCategories.includes("all") || selectedCategories.includes(activeSubject.category)) &&
      activeSubject.included !== false
    ) {
      return [activeSubject];
    }

    // Otherwise find the first included subject in selected categories
    const firstIncluded = categoryFiltered.find((s) => s.included !== false);
    if (firstIncluded) {
      return [firstIncluded];
    }

    // If nothing is selected / included in these categories, return empty array to show blank!
    return [];
  }, [showAllStacked, subjects, activeSubject, selectedCategories]);

  const currentStyleCustomization: StyleCustomization =
    styleCustomizations[stylePreset] || DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset] || {
      fontFamily: '"Comic Sans MS", "Comic Sans", cursive, sans-serif',
      bold: true,
      italic: false,
      underline: false,
    };

  useEffect(() => {
    reportBounds();
  }, [reportBounds, position, displayedSubjects, stylePreset, currentStyleCustomization]);

  // Continuously check and report bounds every second so icons & overlays stay properly positioned
  useEffect(() => {
    if (!isOpen) return;
    reportBounds();
    const interval = setInterval(reportBounds, 1000);
    return () => clearInterval(interval);
  }, [isOpen, reportBounds]);

  useEffect(() => {
    window.addEventListener("resize", reportBounds);
    return () => window.removeEventListener("resize", reportBounds);
  }, [reportBounds]);

  // Compute active colors and glowing drop-shadows
  const isCustom = colorPreset === "custom";
  const selectedPreset = COLOR_PRESETS.find((c) => c.id === colorPreset);
  const activeHex = isCustom ? customColor : (selectedPreset?.hex || "#10B981");
  const activeGlow = isCustom ? hexToRgba(customColor, 0.65) : (selectedPreset?.glowColor || "rgba(16, 185, 129, 0.65)");

  const computedTextShadow =
    activeHex.toLowerCase() === "#ffffff"
      ? "0 2px 4px rgba(0,0,0,0.95), 0 0 10px rgba(255,255,255,0.45)"
      : `0 2px 4px rgba(0,0,0,0.95), 0 0 12px ${activeGlow}`;

  const activeTheme = AGE_STYLE_THEMES.find((t) => t.id === stylePreset) || AGE_STYLE_THEMES[0];

  // Right-side justification: When dragged to right half (xPercent > 50), justify right!
  const isRightAligned = position.xPercent > 50;

  const isInteractingWithMenu = isMenuOpen || isColorPickerOpen || isMemberManagerOpen || isDraggingRef.current;
  const showControls = isDraggingRef.current || (isMousedOver && (!isIdle || isInteractingWithMenu));

  const textInnerRef = useRef<HTMLDivElement>(null);
  const [rollingAvgWidth, setRollingAvgWidth] = useState<number>(0);

  useEffect(() => {
    if (!textInnerRef.current || showControls || isMenuOpen || isColorPickerOpen || isMemberManagerOpen) return;

    const updateWidth = () => {
      if (!textInnerRef.current) return;
      const rect = textInnerRef.current.getBoundingClientRect();
      const currentWidth = rect.width;
      if (currentWidth <= 0) return;

      const now = Date.now();
      const storedSamples = (textInnerRef.current as any).__widthSamples || [];
      const recent = storedSamples.filter((s) => now - s.time <= 10000);
      const updated = [...recent, { time: now, width: currentWidth }];
      (textInnerRef.current as any).__widthSamples = updated;

      const sum = updated.reduce((acc, s) => acc + s.width, 0);
      const avg = sum / updated.length;
      setRollingAvgWidth(avg);
    };

    updateWidth();
    const interval = setInterval(updateWidth, 250);
    return () => clearInterval(interval);
  }, [displayedSubjects, ageSize, nameSize, stylePreset, ageFormat, showControls, isMenuOpen, isColorPickerOpen, isMemberManagerOpen, timestamp]);

  if (!isOpen) return null;

  // Formatting helper for an individual subject age
  const renderSubjectAgeString = (subj: AgeClockSubject) => {
    const breakdown = calculateAgeBreakdown(subj.birthDate, subj.birthTime, timestamp);
    if (!breakdown) {
      return {
        prefixText: subj.name,
        ageText: "Invalid birth date",
        secondaryText: "",
        isPrenatal: false,
      };
    }

    const {
      isBeforeBirth,
      years,
      months,
      days,
      hours,
      minutes,
      seconds,
      milliseconds,
      totalYears,
      totalMonths,
      totalWeeks,
      totalDays,
      totalHours,
      totalMinutes,
      totalSeconds,
    } = breakdown;

    const sign = isBeforeBirth ? "-" : "";
    const isLivingCategory = subj.category === "person" || subj.category === "child" || subj.category === "pet";
    const prenatalNote = isBeforeBirth ? (isLivingCategory ? " (Pre-birth)" : " (Pre-made)") : "";

    switch (ageFormat) {
      case "simple-compact": {
        const text = `${sign}${years}y ${months}m${prenatalNote}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "simple-words": {
        const text = `${sign}${getPluralizedValue(years, "Year", "Years")} ${getPluralizedValue(months, "Month", "Months")}${prenatalNote}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "simple-suffix": {
        const text = `${sign}${years}yo, ${months}mo${prenatalNote}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "simple-years": {
        const text = `${sign}${getPluralizedValue(years, "Year", "Years")} Old${prenatalNote}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "custom-pattern": {
        const text = formatCustomAgePattern(customFormatPattern, breakdown, subj) + prenatalNote;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "long-single": {
        const text = `${sign}${getPluralizedValue(years, "Year", "Years")}, ${getPluralizedValue(months, "Month", "Months")}, ${getPluralizedValue(days, "Day", "Days")}, ${getPluralizedValue(hours, "Hour", "Hours")}, ${getPluralizedValue(minutes, "Minute", "Minutes")}, ${getPluralizedValue(seconds, "Second", "Seconds")}${prenatalNote}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "long-two-line": {
        const text = `${sign}${getPluralizedValue(years, "Year", "Years")}, ${getPluralizedValue(months, "Month", "Months")}, ${getPluralizedValue(days, "Day", "Days")}, ${getPluralizedValue(hours, "Hour", "Hours")}, ${getPluralizedValue(minutes, "Minute", "Minutes")}, ${getPluralizedValue(seconds, "Second", "Seconds")}${prenatalNote}`;
        return {
          prefixText: subj.name,
          ageText: text,
          secondaryText: `Born: ${subj.birthDate} ${subj.birthTime || ""}`,
          isPrenatal: isBeforeBirth,
        };
      }
      case "short-single": {
        const text = `${sign}${years}y, ${months}m, ${days}d, ${hours}h${minutes}m${seconds}s${prenatalNote}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "short-two-line": {
        const text = `${sign}${years}y ${months}m ${days}d ${hours}h${minutes}m${seconds}s${prenatalNote}`;
        return {
          prefixText: subj.name,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "high-precision": {
        const msPadded = String(milliseconds).padStart(3, "0");
        const text = `${sign}${years}y, ${months}m, ${days}d, ${hours}h${minutes}m${seconds}s${msPadded}ms${prenatalNote}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "digital-colon": {
        const mPad = String(months).padStart(2, "0");
        const dPad = String(days).padStart(2, "0");
        const hPad = String(hours).padStart(2, "0");
        const minPad = String(minutes).padStart(2, "0");
        const secPad = String(seconds).padStart(2, "0");
        const msPad = String(milliseconds).padStart(3, "0");
        const text = `${sign}[${years}y] ${mPad}m:${dPad}d:${hPad}h:${minPad}m:${secPad}s.${msPad}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      case "decimal-unit": {
        let val = totalYears;
        let unitName = "Years";
        let unitSingular = "Year";
        if (decimalUnit === "months") {
          val = totalMonths;
          unitName = "Months";
          unitSingular = "Month";
        } else if (decimalUnit === "weeks") {
          val = totalWeeks;
          unitName = "Weeks";
          unitSingular = "Week";
        } else if (decimalUnit === "days") {
          val = totalDays;
          unitName = "Days";
          unitSingular = "Day";
        } else if (decimalUnit === "hours") {
          val = totalHours;
          unitName = "Hours";
          unitSingular = "Hour";
        } else if (decimalUnit === "minutes") {
          val = totalMinutes;
          unitName = "Minutes";
          unitSingular = "Minute";
        } else if (decimalUnit === "seconds") {
          val = totalSeconds;
          unitName = "Seconds";
          unitSingular = "Second";
        }

        const isSing = Math.floor(val) === 0 || Math.floor(val) === 1;
        const formattedDecimal = `${sign}${val.toFixed(decimalPrecision)} ${isSing ? unitSingular : unitName}${prenatalNote}`;
        return {
          prefixText: `${subj.name}: `,
          ageText: formattedDecimal,
          secondaryText: `${years}y ${months}m ${days}d elapsed`,
          isPrenatal: isBeforeBirth,
        };
      }
      case "milestone-compact": {
        const icon = isBeforeBirth ? "⏳" : subj.category === "child" ? "🍼" : subj.category === "battery" ? "⚡" : "🎂";
        const text = `${icon} ${sign}${years} yrs, ${months} mos (${Math.floor(totalDays).toLocaleString()} days)${prenatalNote}`;
        return {
          prefixText: `${subj.name} `,
          ageText: text,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
      }
      default:
        return {
          prefixText: `${subj.name}: `,
          ageText: `${sign}${years}y ${months}m ${days}d`,
          secondaryText: "",
          isPrenatal: isBeforeBirth,
        };
    }
  };

  const activeIndex = subjects.findIndex((s) => s.id === activeSubjectId);

  const handleNextSubject = () => {
    if (subjects.length <= 1) return;
    const nextIdx = (activeIndex + 1) % subjects.length;
    setActiveSubjectId(subjects[nextIdx].id);
  };

  const handlePrevSubject = () => {
    if (subjects.length <= 1) return;
    const prevIdx = (activeIndex - 1 + subjects.length) % subjects.length;
    setActiveSubjectId(subjects[prevIdx].id);
  };

  return (
    <div
      ref={containerRef}
      className={`absolute select-none pointer-events-auto transition-all duration-300 ${
        isMenuOpen || isColorPickerOpen || isMemberManagerOpen || isMousedOver || showControls || isInteractingWithMenu
          ? "z-[1000000]"
          : "z-[140] hover:z-[1000000]"
      } ${
        isRightAligned ? "text-right" : "text-left"
      }`}
      style={{
        ...(isRightAligned
          ? { right: `${Math.max(0.5, 100 - position.xPercent)}%`, left: "auto" }
          : { left: `${position.xPercent}%`, right: "auto" }),
        top: `${position.yPercent}%`,
      }}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={(e) => {
        if (hasMovedRef.current) {
          e.stopPropagation();
          e.preventDefault();
          hasMovedRef.current = false;
        } else {
          e.stopPropagation();
        }
      }}
    >
      <div
        data-font-group="hud_ageclock"
        onMouseDown={handleDragStart}
        className={`group relative rounded-xl transition-all duration-300 flex flex-col font-group-hover-highlight ${
          showControls ? "cursor-grab active:cursor-grabbing" : ""
        } ${
          isRightAligned ? "items-end" : "items-start"
        } ${
          showControls
            ? "bg-black/65 backdrop-blur-md border border-white/15 p-2.5 shadow-2xl"
            : showAgeClockBackground
            ? "bg-black/50 backdrop-blur-md border border-white/10 p-2 shadow-xl"
            : "bg-transparent border-transparent p-1"
        } ${
          stylePreset === "playful-cartoony" && showControls
            ? "border-pink-500/30 ring-1 ring-pink-500/20"
            : stylePreset === "scientific-lab" && showControls
            ? "border-cyan-500/30 ring-1 ring-cyan-500/20"
            : ""
        }`}
        style={{
          ...(!(showControls || isMenuOpen || isColorPickerOpen || isMemberManagerOpen) && rollingAvgWidth > 0
            ? { width: `${rollingAvgWidth + (showAgeClockBackground ? 16 : 8)}px` }
            : {}),
        }}
      >
        {/* Top Control Bar (Autohides when idle, Mirrored on Right Side) */}
        <div
          className={`flex items-center gap-1.5 mb-1.5 w-full transition-all duration-300 ${
            isRightAligned ? "flex-row-reverse" : "flex-row"
          } ${
            showControls
              ? "opacity-100 pointer-events-auto max-h-8"
              : "opacity-0 pointer-events-none max-h-0 mb-0 overflow-hidden"
          }`}
        >
          {/* Move Drag Gripper Handle */}
          <div
            className="cursor-move p-1 text-zinc-400 hover:text-white rounded hover:bg-white/10 transition-colors shrink-0"
            title="Drag to reposition Age Clock anywhere on video"
            onMouseDown={handleDragStart}
          >
            <Move className="w-3.5 h-3.5" />
          </div>

          <span className="text-[10px] font-mono font-medium text-zinc-400 uppercase tracking-wider flex items-center gap-1 truncate">
            <CakeCandleIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            Age Clock {isRightAligned ? "(Right)" : "(Left)"}
          </span>

          {/* Quick Subject Cycle Buttons */}
          {subjects.length > 1 && !showAllStacked && (
            <div className="flex items-center gap-0.5 bg-zinc-900/80 rounded px-1 py-0.5 border border-zinc-800">
              <button
                onClick={handlePrevSubject}
                className="p-0.5 text-zinc-400 hover:text-white rounded hover:bg-white/10"
                title="Previous Subject"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <span className="text-[9px] font-mono text-zinc-300 px-1 max-w-[80px] truncate">
                {activeIndex + 1}/{subjects.length}
              </span>
              <button
                onClick={handleNextSubject}
                className="p-0.5 text-zinc-400 hover:text-white rounded hover:bg-white/10"
                title="Next Subject"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          )}

          <div
            className={`flex items-center gap-1 shrink-0 ${
              isRightAligned ? "mr-auto" : "ml-auto"
            }`}
          >
            {/* Subject Members Config Button */}
            <button
              onClick={() => {
                setIsMemberManagerOpen((prev) => !prev);
                setIsMenuOpen(false);
                setIsColorPickerOpen(false);
              }}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition-colors ${
                isMemberManagerOpen
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white hover:bg-white/10"
              }`}
              title="Add & manage family birthdays, battery models, specimens & dates"
            >
              <User className="w-3 h-3 text-emerald-400" />
              <span className="text-[9.5px] font-sans font-medium">Members</span>
              <ChevronDown className={`w-2.5 h-2.5 transition-transform ${isMemberManagerOpen ? "rotate-180" : ""}`} />
            </button>

            {/* Color Palette Popover Button */}
            <button
              onClick={() => {
                setIsColorPickerOpen((prev) => !prev);
                setIsMenuOpen(false);
                setIsMemberManagerOpen(false);
              }}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition-colors ${
                isColorPickerOpen
                  ? "bg-fuchsia-600 text-white shadow-sm"
                  : "text-zinc-400 hover:text-white hover:bg-white/10"
              }`}
              title="Custom Colors & Spectrum Palette"
            >
              <Palette className="w-3 h-3 text-fuchsia-400" />
              <span className="text-[9.5px] font-sans font-medium">Color</span>
              <ChevronDown className={`w-2.5 h-2.5 transition-transform ${isColorPickerOpen ? "rotate-180" : ""}`} />
            </button>

            {/* Style & Formats Popover Button */}
            <button
              onClick={() => {
                setIsMenuOpen((prev) => !prev);
                setIsColorPickerOpen(false);
                setIsMemberManagerOpen(false);
              }}
              className={`p-1 rounded text-[11px] flex items-center gap-1 transition-colors ${
                isMenuOpen ? "bg-blue-600 text-white" : "text-zinc-400 hover:text-white hover:bg-white/10"
              }`}
              title="Customize styles, decimal places (0-15), units & formats"
            >
              <Sliders className="w-3 h-3" />
              <span className="text-[9.5px] font-sans font-medium">Style</span>
              <ChevronDown className={`w-2.5 h-2.5 transition-transform ${isMenuOpen ? "rotate-180" : ""}`} />
            </button>

            <button
              onClick={onClose}
              className="p-1 text-zinc-400 hover:text-white rounded hover:bg-white/10 transition-colors"
              title="Close Age Clock Overlay"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Displayed Subjects List / Cards - Completely hidden during menu configuration so the settings menu sits directly under the header without being pushed down */}
        {!(isMenuOpen || isColorPickerOpen || isMemberManagerOpen) && (
          <div ref={textInnerRef} className="space-y-2 w-max">
          {displayedSubjects.length === 0 && showControls && (
            <div className="text-zinc-500 text-xs italic py-1 px-1">
              (No member selected in category)
            </div>
          )}
          {displayedSubjects.map((subj) => {
            const { prefixText, ageText, secondaryText, isPrenatal } = renderSubjectAgeString(subj);
            const catInfo = getCategoryInfo(subj.category, customCategories);
            const isTwoLine = ageFormat === "long-two-line" || ageFormat === "short-two-line";

            // Per-item color override or fallback to global color
            const itemHex = subj.color && subj.color.trim() ? subj.color : activeHex;
            const itemGlow = hexToRgba(itemHex, 0.65);
            const itemShadow =
              itemHex.toLowerCase() === "#ffffff"
                ? "0 2px 4px rgba(0,0,0,0.95), 0 0 10px rgba(255,255,255,0.45)"
                : `0 2px 4px rgba(0,0,0,0.95), 0 0 12px ${itemGlow}`;

            return (
              <div
                key={subj.id}
                className={`flex flex-col ${isRightAligned ? "items-end text-right" : "items-start text-left"}`}
              >
                {/* Two-line format: Line 1 Name / Category */}
                {isTwoLine && showSubjectName && (
                  <div
                    className={`flex items-center gap-1.5 mb-0.5 ${
                      isRightAligned ? "flex-row-reverse" : "flex-row"
                    }`}
                  >
                    {showCategoryBadge && (
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-zinc-900/80 border border-zinc-700/60 ${catInfo.color}`}>
                        {catInfo.icon}
                        <span>{catInfo.label}</span>
                      </span>
                    )}
                    <span
                      className={`leading-tight tracking-wide ${activeTheme.fontClass}`}
                      style={{
                        fontSize: `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${nameSize}px * var(--stitch-font-scale, 1)))`,
                        color: itemHex,
                        textShadow: itemShadow,
                        fontFamily: currentStyleCustomization.fontFamily,
                        fontWeight: currentStyleCustomization.bold ? "bold" : "normal",
                        fontStyle: currentStyleCustomization.italic ? "italic" : "normal",
                        textDecoration: currentStyleCustomization.underline ? "underline" : "none",
                      }}
                    >
                      {subj.name}
                    </span>
                  </div>
                )}

                {/* Primary Age Row with +/- sizing controls */}
                <div
                  className={`flex items-center gap-2 group/age w-full ${
                    isRightAligned ? "flex-row-reverse justify-start" : "flex-row justify-start"
                  }`}
                >
                  <div
                    className={`flex items-baseline gap-1.5 flex-wrap ${
                      isRightAligned ? "justify-end text-right" : "justify-start text-left"
                    }`}
                  >
                    {/* Single-line format Name prefix & Category Badge */}
                    {!isTwoLine && (
                      <>
                        {showCategoryBadge && (
                          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-zinc-900/80 border border-zinc-700/60 ${catInfo.color}`}>
                            {catInfo.icon}
                            <span>{catInfo.label}</span>
                          </span>
                        )}
                        {showSubjectName && (
                          <span
                            className={`leading-none select-text ${activeTheme.fontClass}`}
                            style={{
                              fontSize: `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${nameSize}px * var(--stitch-font-scale, 1)))`,
                              color: itemHex,
                              textShadow: itemShadow,
                              fontFamily: currentStyleCustomization.fontFamily,
                              fontWeight: currentStyleCustomization.bold ? "bold" : "normal",
                              fontStyle: currentStyleCustomization.italic ? "italic" : "normal",
                              textDecoration: currentStyleCustomization.underline ? "underline" : "none",
                            }}
                          >
                            {prefixText}
                          </span>
                        )}
                      </>
                    )}

                    {/* Age Text */}
                    <span
                      className={`leading-tight select-text transition-colors duration-150 tabular-nums ${activeTheme.fontClass} ${
                        isPrenatal ? "opacity-80 italic" : ""
                      }`}
                      style={{
                        fontSize: `max(calc(var(--stitch-min-font-px, 16px) * var(--stitch-font-scale, 1)), calc(${ageSize}px * var(--stitch-font-scale, 1)))`,
                        color: itemHex,
                        textShadow: itemShadow,
                        fontFamily: currentStyleCustomization.fontFamily,
                        fontWeight: currentStyleCustomization.bold ? "bold" : "normal",
                        fontStyle: isPrenatal ? "italic" : (currentStyleCustomization.italic ? "italic" : "normal"),
                        textDecoration: currentStyleCustomization.underline ? "underline" : "none",
                      }}
                    >
                      {ageText}
                    </span>

                    {/* Scientific Specimen Tag */}
                    {stylePreset === "scientific-lab" && (
                      <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-mono uppercase bg-cyan-950/60 text-cyan-300 border border-cyan-800/80">
                        [TEL:{decimalUnit.toUpperCase()}]
                      </span>
                    )}
                  </div>

                  {/* Sizing Controls for Age (+/- buttons) */}
                  <div
                    className={`flex items-center gap-1 transition-all duration-300 shrink-0 ${
                      isRightAligned ? "flex-row-reverse mr-auto pr-2" : "flex-row ml-auto pl-2"
                    } ${
                      showControls
                        ? "opacity-100 pointer-events-auto max-w-[120px]"
                        : "opacity-0 pointer-events-none max-w-0 overflow-hidden"
                    }`}
                  >
                    <button
                      onClick={() => setAgeSize((s) => Math.max(12, s - 2))}
                      className="w-5 h-5 rounded bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center text-xs shadow transition-transform active:scale-90"
                      title="Decrease Age font size"
                    >
                      <Minus className="w-2.5 h-2.5" />
                    </button>
                    <span className="text-[9px] font-mono text-zinc-400 min-w-[24px] text-center">
                      {ageSize}px
                    </span>
                    <button
                      onClick={() => setAgeSize((s) => Math.min(84, s + 2))}
                      className="w-5 h-5 rounded bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center text-xs shadow transition-transform active:scale-90"
                      title="Increase Age font size"
                    >
                      <Plus className="w-2.5 h-2.5" />
                    </button>
                  </div>
                </div>

                {/* Optional secondary info line */}
                {secondaryText && (
                  <div className="text-[10px] font-mono text-zinc-400/80 mt-0.5">
                    {secondaryText}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

        {/* Quick Style Color Swatches (Autohides when idle, Mirrored on Right Side, hidden during config) */}
        {!(isMenuOpen || isColorPickerOpen || isMemberManagerOpen) && (
          <div
            className={`flex items-center gap-1.5 mt-2 pt-1.5 border-t border-white/10 w-full transition-all duration-300 ${
              isRightAligned ? "flex-row-reverse" : "flex-row"
            } ${
              showControls
                ? "opacity-100 pointer-events-auto max-h-10"
                : "opacity-0 pointer-events-none max-h-0 mt-0 pt-0 overflow-hidden border-none"
            }`}
          >
          <span className="text-[9px] font-mono text-zinc-400 shrink-0">Age Colors:</span>

          <div
            className={`flex items-center gap-1.5 flex-wrap ${
              isRightAligned ? "flex-row-reverse" : "flex-row"
            }`}
          >
            {COLOR_PRESETS.slice(0, 8).map((preset) => (
              <button
                key={preset.id}
                onClick={() => handleSelectPreset(preset.id)}
                className={`w-3.5 h-3.5 rounded-full ${preset.swatch} border transition-all ${
                  colorPreset === preset.id
                    ? "ring-2 ring-emerald-500 scale-125 border-white shadow-md"
                    : "border-zinc-700 hover:scale-110 opacity-70 hover:opacity-100"
                }`}
                title={preset.label}
              />
            ))}

            {/* Custom Rainbow Color Picker */}
            {/* Custom Rainbow Color Picker */}
            <div className="relative inline-flex items-center ml-0.5" title="Select Color Tool (Pick custom color)">
              <label
                className={`relative w-4.5 h-4.5 rounded-full border cursor-pointer flex items-center justify-center transition-all ${
                  colorPreset === "custom"
                    ? "ring-2 ring-emerald-500 scale-125 border-white shadow-lg"
                    : "border-zinc-500 hover:scale-110 opacity-90 hover:opacity-100"
                } bg-[conic-gradient(at_center,_var(--tw-gradient-stops))] from-red-500 via-amber-400 via-emerald-400 via-cyan-400 via-blue-500 to-fuchsia-500`}
              >
                <span className="font-mono text-[9px] font-black text-white drop-shadow select-none leading-none">S</span>
                <input
                  type="color"
                  value={customColor}
                  onChange={(e) => handleSelectCustomColor(e.target.value)}
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
            </div>

            <button
              onClick={() => {
                setIsColorPickerOpen((prev) => !prev);
                setIsMenuOpen(false);
                setIsMemberManagerOpen(false);
              }}
              className="p-0.5 rounded text-[10px] text-zinc-400 hover:text-emerald-300 hover:bg-white/10 transition-colors"
              title="Open Full Color Palette"
            >
              <Palette className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        )}

        {/* Dedicated Members Manager & Edit Menu Modal / Popover */}
        {isMemberManagerOpen && (
          <div ref={memberAnchorRef} className="w-full relative z-[1000000]">
            <div
              className={`interactive-part mt-2.5 w-[500px] sm:w-[620px] max-w-[96vw] bg-zinc-950/98 border border-zinc-700/80 rounded-2xl shadow-2xl text-xs text-zinc-200 flex flex-col overflow-hidden animate-in fade-in duration-150 ${
                isRightAligned ? "ml-auto text-left" : "mr-auto text-left"
              }`}
              style={{
                maxHeight: `${memberPanelLayout.maxHeight}px`,
                transform: memberPanelLayout.shiftY ? `translateY(${memberPanelLayout.shiftY}px)` : undefined,
              }}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
            >
              {/* Fixed Top Header Bar */}
              <div className="flex items-center justify-between px-5 pt-4 pb-2.5 border-b border-zinc-800 shrink-0 bg-zinc-950/95">
                <div className="flex items-center gap-1.5 font-semibold text-white min-w-0">
                  <User className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    {isAddingNew
                      ? "Add New Member / Subject"
                      : editingMember
                      ? `Edit Member: ${editingMember.name || "Untitled"}`
                      : "Tracked Members & Birthdays"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {canScrollUp && (
                    <button
                      type="button"
                      onClick={scrollMemberMenuToTop}
                      className="px-2 py-0.5 rounded-full bg-zinc-800/90 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-mono text-emerald-300 flex items-center gap-1 cursor-pointer transition-colors"
                      title="Scroll back to top"
                    >
                      <ChevronsUp className="w-3 h-3" />
                      <span>Top</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setIsMemberManagerOpen(false);
                      setEditingMember(null);
                      setIsAddingNew(false);
                      setMemberFormError(null);
                    }}
                    className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                    title="Close"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Body + Bottom Scroll-Down Prompt */}
              <div className="relative flex-1 min-h-0 flex flex-col">
                <div
                  ref={memberScrollRef}
                  onScroll={updateMemberScrollIndicators}
                  className="flex-1 min-h-0 overflow-y-auto px-5 py-3.5 pb-12 member-menu-scrollbar"
                >
                  <div ref={memberContentRef} className="space-y-4">

            {/* List of tracked subjects */}
            {!isAddingNew && !editingMember && (
              <div className="space-y-2">
                {/* Category Filter Bar */}
                <div className="flex items-center gap-1 overflow-x-auto pb-1 custom-scrollbar scrollbar-thin">
                  <button
                    onClick={() => {
                      if (selectedCategories.includes("all")) {
                        setSelectedCategories([]);
                      } else {
                        setSelectedCategories(["all"]);
                      }
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono shrink-0 border transition-all ${
                      selectedCategories.includes("all")
                        ? "bg-emerald-600 text-white border-emerald-400 font-bold shadow-[0_0_8px_rgba(16,185,129,0.3)]"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    }`}
                    title="Click to toggle All categories on/off"
                  >
                    All
                  </button>
                  {[
                    ...Object.entries(CATEGORY_ICONS).map(([k, v]) => ({ id: k, ...v })),
                    ...customCategories.map((cc) => {
                      const info = getCategoryInfo(cc.id, customCategories);
                      return { id: cc.id, ...info };
                    })
                  ].map((cat) => {
                    const isSelected = selectedCategories.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        onClick={() => {
                          if (selectedCategories.includes("all")) {
                            setSelectedCategories([cat.id]);
                          } else if (selectedCategories.includes(cat.id)) {
                            setSelectedCategories(selectedCategories.filter((c) => c !== cat.id));
                          } else {
                            setSelectedCategories([...selectedCategories, cat.id]);
                          }
                        }}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 border flex items-center gap-1 transition-all ${
                          isSelected
                            ? "bg-emerald-600 text-white border-emerald-400 font-bold shadow-[0_0_8px_rgba(16,185,129,0.3)]"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                        title={`Click to toggle ${cat.label} filter (Multi-select enabled)`}
                      >
                        <span className={cat.color}>{cat.icon}</span>
                        <span>{cat.label.split(" ")[0]}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                      Tracked Profiles ({subjects.length})
                    </span>
                    <div className="flex items-center gap-1 text-[9px] font-mono text-zinc-400">
                      <button
                        onClick={() => setSubjects(subjects.map((s) => ({ ...s, included: true })))}
                        className="text-emerald-400 hover:underline"
                      >
                        Include All
                      </button>
                      <span>•</span>
                      <button
                        onClick={() => setSubjects(subjects.map((s) => ({ ...s, included: false })))}
                        className="text-zinc-500 hover:underline"
                      >
                        Exclude All
                      </button>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setIsAddingNew(true);
                      setEditingMember({
                        id: `subj_${Date.now()}`,
                        name: "",
                        birthDate: new Date().toISOString().split("T")[0],
                        birthTime: "12:00:00",
                        category: "person",
                        notes: "",
                        included: true,
                      });
                    }}
                    className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-medium flex items-center gap-1 transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Member / Object</span>
                  </button>
                </div>

                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                  {subjects
                    .filter((s) => {
                      if (selectedCategories.includes("all")) return true;
                      if (selectedCategories.length === 0) return false;
                      return selectedCategories.includes(s.category);
                    })
                    .map((subj) => {
                      const isActive = subj.id === activeSubjectId;
                      const isIncluded = subj.included !== false;
                      const catInfo = getCategoryInfo(subj.category, customCategories);
                      const b = calculateAgeBreakdown(subj.birthDate, subj.birthTime, timestamp);

                      return (
                        <div
                          key={subj.id}
                          onClick={() => setActiveSubjectId(subj.id)}
                          className={`p-2 rounded-lg border transition-all cursor-pointer flex items-center justify-between ${
                            isActive
                              ? "bg-emerald-950/40 border-emerald-500 text-white shadow-sm"
                              : "bg-zinc-900/60 border-zinc-800 hover:border-zinc-700 text-zinc-300"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {/* Include checkbox */}
                            <input
                              type="checkbox"
                              checked={isIncluded}
                              onChange={(e) => {
                                e.stopPropagation();
                                const updated = subjects.map((s) =>
                                  s.id === subj.id ? { ...s, included: e.target.checked } : s
                                );
                                setSubjects(updated);
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="rounded border-zinc-700 text-emerald-600 focus:ring-0 cursor-pointer shrink-0"
                              title="Include in HUD Overlay"
                            />

                            <div className={`p-1.5 rounded-md bg-zinc-800/80 ${catInfo.color}`}>
                              {catInfo.icon}
                            </div>
                             <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-xs truncate">{subj.name}</span>
                                {subj.color && (
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border border-black/50 shadow-sm shrink-0"
                                    style={{ backgroundColor: subj.color }}
                                    title={`Custom Item Color: ${subj.color}`}
                                  />
                                )}
                                {isActive && (
                                  <span className="px-1.5 py-0.2 rounded text-[9px] bg-emerald-500/20 text-emerald-300 font-mono">
                                    Active
                                  </span>
                                )}
                                {!isIncluded && (
                                  <span className="px-1.5 py-0.2 rounded text-[9px] bg-zinc-800 text-zinc-500 font-mono">
                                    Excluded
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-zinc-400 truncate">
                                Born: {subj.birthDate} {subj.birthTime || "00:00"} {b ? `• ${b.isBeforeBirth ? "-" : ""}${b.years}y ${b.months}m` : ""}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 ml-2" onClick={(e) => e.stopPropagation()}>
                            {/* Growth Chart Toggle Button for Persons / Children */}
                            {(subj.category === "person" || subj.category === "child") && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const willBeChecked = !Boolean(subj.showGrowthChart);
                                  const updated = subjects.map((s) =>
                                    s.id === subj.id ? { ...s, showGrowthChart: willBeChecked } : s
                                  );
                                  setSubjects(updated);
                                  cfgStorage.setItem("stitch_dvr_age_clock_members", JSON.stringify(updated));
                                  window.dispatchEvent(new CustomEvent("stitch-dvr-age-clock-updated"));
                                  if (willBeChecked) {
                                    setIsGrowthGraphsOpen(true);
                                    cfgStorage.setItem("stitch_dvr_growth_chart_overlay_open", "true");
                                    // Pop up the graph for this user and ensure overlay is open
                                    window.dispatchEvent(
                                      new CustomEvent("stitch-growth-overlay-toggled", { detail: { open: true, memberId: subj.id } })
                                    );
                                  } else {
                                    // Remove it. If no remaining enabled members, close the overlay
                                    const anyRemaining = updated.some(
                                      (s) => (s.category === "person" || s.category === "child") && s.showGrowthChart
                                    );
                                    if (!anyRemaining) {
                                      setIsGrowthGraphsOpen(false);
                                      cfgStorage.setItem("stitch_dvr_growth_chart_overlay_open", "false");
                                      window.dispatchEvent(
                                        new CustomEvent("stitch-growth-overlay-toggled", { detail: { open: false } })
                                      );
                                    } else {
                                      window.dispatchEvent(
                                        new CustomEvent("stitch-growth-overlay-toggled", { detail: { open: true, removedMemberId: subj.id } })
                                      );
                                    }
                                  }
                                }}
                                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-mono cursor-pointer border transition-all select-none active:scale-95 ${
                                  subj.showGrowthChart
                                    ? "bg-pink-950/80 border-pink-500 text-pink-300 font-bold shadow-xs ring-1 ring-pink-500/30"
                                    : "bg-zinc-800/80 border-zinc-700/60 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500"
                                }`}
                                title={`Click to ${subj.showGrowthChart ? "Disable" : "Enable"} Growth Graph for ${subj.name}${!subj.growthData?.length ? " (No Data yet, note will show on graph)" : ""}`}
                              >
                                <span className={`w-3.5 h-3.5 rounded flex items-center justify-center border text-[9px] shrink-0 ${
                                  subj.showGrowthChart ? "bg-pink-600 border-pink-400 text-white font-bold" : "border-zinc-600 bg-zinc-900"
                                }`}>
                                  {subj.showGrowthChart ? "✓" : ""}
                                </span>
                                <TrendingUp className={`w-3 h-3 shrink-0 ${subj.showGrowthChart ? "text-pink-400" : "text-zinc-400"}`} />
                                <span className="text-[10px] whitespace-nowrap">
                                  {subj.showGrowthChart ? "Growth Graph: Enabled" : "Growth Graph: Disabled"}
                                </span>
                              </button>
                            )}

                            <button
                              onClick={() => {
                                setEditingMember({ ...subj });
                                setIsAddingNew(false);
                              }}
                              className="p-1 text-zinc-400 hover:text-white rounded hover:bg-zinc-800"
                              title="Edit Subject Details"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            {subjects.length > 1 && (
                              <button
                                onClick={() => {
                                  if (confirm(`Remove ${subj.name} from age tracking?`)) {
                                    const updated = subjects.filter((s) => s.id !== subj.id);
                                    setSubjects(updated);
                                    if (activeSubjectId === subj.id && updated[0]) {
                                      setActiveSubjectId(updated[0].id);
                                    }
                                  }
                                }}
                                className="p-1 text-zinc-500 hover:text-rose-400 rounded hover:bg-zinc-800"
                                title="Delete Subject"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>

                {/* Stacked View Toggle */}
                <div className="pt-2 border-t border-zinc-800 flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={showAllStacked}
                      onChange={(e) => setShowAllStacked(e.target.checked)}
                      className="rounded border-zinc-700 text-emerald-600 focus:ring-0"
                    />
                    <span>Show All Tracked Members (Stacked Overlay)</span>
                  </label>

                  <button
                    onClick={() => setIsMemberManagerOpen(false)}
                    className="px-3 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg text-xs"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {/* Member Form (Add / Edit) */}
            {(isAddingNew || editingMember) && (
              <div className="space-y-3 animate-in fade-in duration-100">
                <div className="text-xs font-semibold text-emerald-400">
                  {isAddingNew ? "✨ Add New Tracked Subject / Member" : `✏️ Edit ${editingMember?.name}`}
                </div>

                {/* Name */}
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block">
                    Subject / Member Name
                  </label>
                  <input
                    type="text"
                    value={editingMember?.name || ""}
                    onChange={(e) =>
                      setEditingMember((prev) => (prev ? { ...prev, name: e.target.value } : null))
                    }
                    placeholder="e.g. Jane, John Smith, Battery Cell #4, Cabernet 2018"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                    autoFocus
                  />
                </div>

                {/* Per-Item Custom Color Override */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                    <span>Item Color Override</span>
                    {editingMember?.color && (
                      <button
                        type="button"
                        onClick={() => setEditingMember((prev) => (prev ? { ...prev, color: undefined } : null))}
                        className="text-zinc-500 hover:text-zinc-300 underline lowercase text-[9px]"
                      >
                        Reset to Global Theme
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap bg-zinc-900 border border-zinc-700/80 rounded-lg p-2">
                    <button
                      type="button"
                      onClick={() => setEditingMember((prev) => (prev ? { ...prev, color: undefined } : null))}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-all ${
                        !editingMember?.color
                          ? "bg-emerald-600 text-white border-emerald-400 font-bold"
                          : "bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-white"
                      }`}
                    >
                      Global Color
                    </button>
                    {["#ec4899", "#ef4444", "#f59e0b", "#10b981", "#06b6d4", "#3b82f6", "#8b5cf6", "#d946ef", "#ffffff"].map((cHex) => (
                      <button
                        key={cHex}
                        type="button"
                        onClick={() => setEditingMember((prev) => (prev ? { ...prev, color: cHex } : null))}
                        className={`w-4 h-4 rounded-full border transition-all ${
                          editingMember?.color?.toLowerCase() === cHex.toLowerCase()
                            ? "ring-2 ring-white scale-110 border-black"
                            : "border-zinc-700 opacity-80 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: cHex }}
                        title={cHex}
                      />
                    ))}
                    <label
                      className={`relative w-4.5 h-4.5 rounded-full border cursor-pointer flex items-center justify-center transition-all ${
                        editingMember?.color
                          ? "ring-2 ring-emerald-500 scale-110 border-white shadow-md"
                          : "border-zinc-500 hover:scale-110 opacity-90 hover:opacity-100"
                      } bg-[conic-gradient(at_center,_var(--tw-gradient-stops))] from-red-500 via-amber-400 via-emerald-400 via-cyan-400 via-blue-500 to-fuchsia-500 shrink-0`}
                      title="Pick custom member color override"
                    >
                      <span className="font-mono text-[9px] font-black text-white drop-shadow select-none leading-none">S</span>
                      <input
                        type="color"
                        value={editingMember?.color || activeHex}
                        onChange={(e) => setEditingMember((prev) => (prev ? { ...prev, color: e.target.value } : null))}
                        className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                      />
                    </label>
                  </div>
                </div>

                {/* Category */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block">
                      Category / Entity Type
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCreatingCategory((prev) => !prev)}
                      className="text-[10px] text-emerald-400 hover:text-emerald-300 font-mono hover:underline flex items-center gap-0.5"
                    >
                      {isCreatingCategory ? "✕ Close Form" : "✚ Create Custom Category"}
                    </button>
                  </div>

                  {isCreatingCategory ? (
                    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3 space-y-2.5 animate-in fade-in duration-100">
                      <div className="text-[10px] font-mono text-zinc-300 font-bold uppercase tracking-wider border-b border-zinc-800 pb-1">
                        Create Custom Category
                      </div>
                      <div className="space-y-1">
                        <span className="text-[9px] font-mono text-zinc-400 block">Category Name:</span>
                        <input
                          type="text"
                          value={newCatLabel}
                          onChange={(e) => setNewCatLabel(e.target.value)}
                          placeholder="e.g. Server, Car, Plant"
                          className="w-full bg-zinc-955 border border-zinc-700 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div className="space-y-1">
                        <span className="text-[9px] font-mono text-zinc-400 block">Icon Style Type:</span>
                        <div className="flex items-center gap-1.5 p-1 bg-zinc-950 rounded border border-zinc-800">
                          <button
                            type="button"
                            onClick={() => setNewCatIconType("premade")}
                            className={`flex-1 py-0.5 rounded text-[10px] font-medium transition-all ${
                              newCatIconType === "premade"
                                ? "bg-emerald-600 text-white font-bold"
                                : "text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            Lucide Icon
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewCatIconType("emoji")}
                            className={`flex-1 py-0.5 rounded text-[10px] font-medium transition-all ${
                              newCatIconType === "emoji"
                                ? "bg-emerald-600 text-white font-bold"
                                : "text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            Custom Emoji
                          </button>
                        </div>
                      </div>

                      {newCatIconType === "premade" ? (
                        <div className="space-y-1">
                          <span className="text-[9px] font-mono text-zinc-400 block">Select Icon:</span>
                          <div className="grid grid-cols-6 gap-1 max-h-24 overflow-y-auto bg-zinc-950 border border-zinc-800 p-1.5 rounded">
                            {Object.keys(AVAILABLE_LUCIDE_ICONS).map((iconName) => (
                              <button
                                key={iconName}
                                type="button"
                                onClick={() => setNewCatIconName(iconName)}
                                className={`p-1.5 rounded border transition-all flex items-center justify-center ${
                                  newCatIconName === iconName
                                    ? "bg-emerald-950 border-emerald-500 text-emerald-400"
                                    : "border-zinc-850 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                                }`}
                                title={iconName}
                              >
                                {AVAILABLE_LUCIDE_ICONS[iconName]}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <span className="text-[9px] font-mono text-zinc-400 block">Type Unicode Emoji / Symbol:</span>
                          <input
                            type="text"
                            maxLength={4}
                            value={newCatEmoji}
                            onChange={(e) => setNewCatEmoji(e.target.value)}
                            placeholder="🚀, 🚗, 💻, 🛸"
                            className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs text-center font-mono text-white focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        <span className="text-[9px] font-mono text-zinc-400 block">Icon Color Accent:</span>
                        <div className="flex items-center gap-1.5 flex-wrap bg-zinc-950 border border-zinc-800 rounded p-1.5">
                          {[
                            { color: "text-blue-400", hex: "#60A5FA" },
                            { color: "text-pink-400", hex: "#F472B6" },
                            { color: "text-rose-400", hex: "#FB7185" },
                            { color: "text-emerald-400", hex: "#34D399" },
                            { color: "text-purple-400", hex: "#C084FC" },
                            { color: "text-amber-400", hex: "#FBBF24" },
                            { color: "text-cyan-400", hex: "#22D3EE" },
                            { color: "text-indigo-400", hex: "#818CF8" },
                            { color: "text-red-400", hex: "#F87171" },
                          ].map((item) => (
                            <button
                              key={item.color}
                              type="button"
                              onClick={() => setNewCatColor(item.color)}
                              className={`w-3.5 h-3.5 rounded-full border transition-all ${
                                newCatColor === item.color
                                  ? "ring-2 ring-white scale-110 border-black"
                                  : "border-zinc-800 opacity-80 hover:opacity-100"
                              }`}
                              style={{ backgroundColor: item.hex }}
                              title={item.color}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1 border-t border-zinc-800">
                        <button
                          type="button"
                          onClick={() => {
                            setIsCreatingCategory(false);
                            setNewCatLabel("");
                          }}
                          className="flex-1 py-1 bg-zinc-850 hover:bg-zinc-800 text-zinc-400 rounded text-[10px] font-mono"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!newCatLabel.trim()) {
                              safeAlert("Please enter a category name");
                              return;
                            }
                            const newId = `cat_${Date.now()}`;
                            const newCat: CustomCategory = {
                              id: newId,
                              label: newCatLabel.trim(),
                              iconType: newCatIconType,
                              emoji: newCatEmoji,
                              iconName: newCatIconName,
                              color: newCatColor,
                            };
                            setCustomCategories((prev) => [...prev, newCat]);
                            setEditingMember((prev) => prev ? { ...prev, category: newId } : null);
                            setNewCatLabel("");
                            setIsCreatingCategory(false);
                          }}
                          className="flex-1 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-bold text-[10px] font-mono shadow"
                        >
                          Save Category
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                      {[
                        ...Object.entries(CATEGORY_ICONS).map(([k, v]) => ({ id: k, ...v })),
                        ...customCategories.map((cc) => {
                          const info = getCategoryInfo(cc.id, customCategories);
                          return { id: cc.id, ...info };
                        })
                      ].map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            setEditingMember((prev) =>
                              prev ? { ...prev, category: cat.id } : null
                            )
                          }
                          className={`p-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 transition-all ${
                            editingMember?.category === cat.id
                              ? "bg-emerald-900/40 border-emerald-500 text-emerald-300 font-semibold"
                              : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          <span className={cat.color}>{cat.icon}</span>
                          <span className="truncate">{cat.label.split(" ")[0]}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Birth Date & Time */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block">
                      Birth / Creation Date
                    </label>
                    <input
                      type="date"
                      value={editingMember?.birthDate || ""}
                      onChange={(e) =>
                        setEditingMember((prev) => (prev ? { ...prev, birthDate: e.target.value } : null))
                      }
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block">
                      Birth / Start Time
                    </label>
                    <input
                      type="time"
                      step="1"
                      value={editingMember?.birthTime || "00:00:00"}
                      onChange={(e) =>
                        setEditingMember((prev) => (prev ? { ...prev, birthTime: e.target.value } : null))
                      }
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {/* Growth Tracking Checkpoints Section - Appears only if category is 'person' or 'child' */}
                {(editingMember?.category === "person" || editingMember?.category === "child") && (
                  <div className="bg-pink-950/30 border border-pink-900/60 rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-bold text-pink-300 text-xs">
                        <TrendingUp className="w-3.5 h-3.5 text-pink-400" />
                        <span>Growth Tracking (Height & Weight)</span>
                      </div>
                      <span className="text-[10px] font-mono text-pink-400 bg-pink-950/80 px-2 py-0.5 rounded border border-pink-800/60 font-semibold">
                        {editingMember?.growthData?.length || 0} Records
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed font-sans">
                      Record child height & weight checkpoints. Syncs with video playback dates to display real-time growth curves.
                    </p>

                    {/* Independent Unit Selection for Height and Weight */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                      {/* Height Unit Selection */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-sky-400 font-bold flex items-center gap-1">
                            <Ruler className="w-3 h-3 text-sky-400" />
                            <span>Height Unit:</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded border border-zinc-800">
                          <button
                            type="button"
                            onClick={() => handleSetHeightUnit("in")}
                            className={`flex-1 py-1 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                              (editingMember?.heightUnit || growthSettings.heightUnit || "in") === "in"
                                ? "bg-sky-600 text-white shadow-xs"
                                : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            Inches (in)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetHeightUnit("cm")}
                            className={`flex-1 py-1 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                              (editingMember?.heightUnit || growthSettings.heightUnit || "in") === "cm"
                                ? "bg-sky-600 text-white shadow-xs"
                                : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            Centimeters (cm)
                          </button>
                        </div>
                      </div>

                      {/* Weight Unit Selection */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-pink-400 font-bold flex items-center gap-1">
                            <Scale className="w-3 h-3 text-pink-400" />
                            <span>Weight Unit:</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded border border-zinc-800">
                          <button
                            type="button"
                            onClick={() => handleSetWeightUnit("lbs")}
                            className={`flex-1 py-1 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                              (editingMember?.weightUnit || growthSettings.weightUnit || "lbs") === "lbs"
                                ? "bg-pink-600 text-white shadow-xs"
                                : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            Pounds (lbs)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetWeightUnit("kg")}
                            className={`flex-1 py-1 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                              (editingMember?.weightUnit || growthSettings.weightUnit || "lbs") === "kg"
                                ? "bg-pink-600 text-white shadow-xs"
                                : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            Kilograms (kg)
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* WHO Curve Selection: Female / Male */}
                    <div className="bg-zinc-950/80 p-2 rounded-lg border border-zinc-800 space-y-1">
                      <span className="text-[10px] font-mono text-emerald-400 font-bold block">
                        WHO Curve Selection:
                      </span>
                      <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded border border-zinc-800">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMember((m) => (m ? { ...m, whoGender: "female" } : null));
                            setGrowthSettings((s) => ({ ...s, whoCurveSelection: "female" }));
                          }}
                          className={`flex-1 py-1 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                            (editingMember?.whoGender || growthSettings.whoCurveSelection || "female") === "female"
                              ? "bg-pink-600 text-white shadow-xs"
                              : "text-zinc-400 hover:text-white"
                          }`}
                        >
                          Female (Girls)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMember((m) => (m ? { ...m, whoGender: "male" } : null));
                            setGrowthSettings((s) => ({ ...s, whoCurveSelection: "male" }));
                          }}
                          className={`flex-1 py-1 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                            (editingMember?.whoGender || growthSettings.whoCurveSelection || "female") === "male"
                              ? "bg-sky-600 text-white shadow-xs"
                              : "text-zinc-400 hover:text-white"
                          }`}
                        >
                          Male (Boys)
                        </button>
                      </div>
                    </div>

                    {/* Toggle Growth Chart HUD Button */}
                    <button
                      type="button"
                      onClick={() => {
                        const nextVal = !Boolean(editingMember?.showGrowthChart);
                        setEditingMember((prev) => (prev ? { ...prev, showGrowthChart: nextVal } : null));
                        if (editingMember) {
                          const updated = subjects.map((s) =>
                            s.id === editingMember.id ? { ...s, showGrowthChart: nextVal } : s
                          );
                          setSubjects(updated);
                          cfgStorage.setItem("stitch_dvr_age_clock_members", JSON.stringify(updated));
                          window.dispatchEvent(new CustomEvent("stitch-dvr-age-clock-updated"));
                          if (nextVal) {
                            setIsGrowthGraphsOpen(true);
                            cfgStorage.setItem("stitch_dvr_growth_chart_overlay_open", "true");
                            window.dispatchEvent(
                              new CustomEvent("stitch-growth-overlay-toggled", { detail: { open: true, memberId: editingMember.id } })
                            );
                          } else {
                            const anyRemaining = updated.some(
                              (s) => (s.category === "person" || s.category === "child") && s.showGrowthChart
                            );
                            if (!anyRemaining) {
                              setIsGrowthGraphsOpen(false);
                              cfgStorage.setItem("stitch_dvr_growth_chart_overlay_open", "false");
                              window.dispatchEvent(
                                new CustomEvent("stitch-growth-overlay-toggled", { detail: { open: false } })
                              );
                            } else {
                              setIsGrowthGraphsOpen(true);
                              cfgStorage.setItem("stitch_dvr_growth_chart_overlay_open", "true");
                              window.dispatchEvent(
                                new CustomEvent("stitch-growth-overlay-toggled", { detail: { open: true, removedMemberId: editingMember.id } })
                              );
                            }
                          }
                        }
                      }}
                      className={`w-full flex items-center justify-between p-2.5 rounded-lg border text-xs font-mono transition-all cursor-pointer select-none active:scale-95 ${
                        editingMember?.showGrowthChart
                          ? "bg-pink-950/80 border-pink-500 text-pink-300 font-bold shadow-xs ring-1 ring-pink-500/30"
                          : "bg-zinc-950/80 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <TrendingUp className={`w-3.5 h-3.5 ${editingMember?.showGrowthChart ? "text-pink-400" : "text-zinc-400"}`} />
                        <span>Enable Growth Chart on Video HUD</span>
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        editingMember?.showGrowthChart ? "bg-pink-600 text-white" : "bg-zinc-800 text-zinc-400"
                      }`}>
                        {editingMember?.showGrowthChart ? "Enabled" : "Disabled"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsGrowthModalOpen(true)}
                      className="w-full py-2 px-3 bg-pink-600 hover:bg-pink-500 active:scale-95 text-white font-bold font-mono text-xs rounded-lg transition-all shadow-md shadow-pink-600/25 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Ruler className="w-3.5 h-3.5" />
                      <Scale className="w-3.5 h-3.5" />
                      <span>Height / Weight</span>
                    </button>
                  </div>
                )}


                {/* Notes */}
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block">
                    Notes / Description (Optional)
                  </label>
                  <input
                    type="text"
                    value={editingMember?.notes || ""}
                    onChange={(e) =>
                      setEditingMember((prev) => (prev ? { ...prev, notes: e.target.value } : null))
                    }
                    placeholder="e.g. Birth weight 7 lbs 4 oz, Serial #9281, Cell Lot A"
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs text-zinc-300 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {/* Inline Form Validation Error */}
                {memberFormError && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-950/80 border border-rose-500/60 text-rose-200 text-[11px] font-medium">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{memberFormError}</span>
                  </div>
                )}

                {/* Actions */}
                <div className="pt-2 border-t border-zinc-800 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMember(null);
                      setIsAddingNew(false);
                      setMemberFormError(null);
                    }}
                    className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!editingMember || !editingMember.name.trim() || !editingMember.birthDate) {
                        setMemberFormError("Please enter a name and birth/creation date before saving.");
                        scrollMemberMenuToTop();
                        return;
                      }
                      setMemberFormError(null);

                      if (isAddingNew) {
                        const newSubj: AgeClockSubject = {
                          ...editingMember,
                          id: `subj_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                        };
                        const updated = [...subjects, newSubj];
                        setSubjects(updated);
                        setActiveSubjectId(newSubj.id);
                      } else {
                        const updated = subjects.map((s) => (s.id === editingMember.id ? editingMember : s));
                        setSubjects(updated);
                      }

                      setEditingMember(null);
                      setIsAddingNew(false);
                    }}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold shadow transition-colors cursor-pointer"
                  >
                    Save Subject
                  </button>
                </div>
              </div>
            )}
                  </div>
                </div>

                {/* Clickable "More Below" Arrow Indicator when content extends beyond scroll viewport */}
                {canScrollDown && (
                  <div className="absolute bottom-0 left-0 right-2.5 pointer-events-none bg-gradient-to-t from-zinc-950 via-zinc-950/95 to-transparent pt-6 pb-2.5 px-4 flex justify-center z-20">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        scrollMemberMenuToBottom();
                      }}
                      className="pointer-events-auto flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-[11px] font-bold shadow-[0_0_18px_rgba(16,185,129,0.65)] border border-emerald-300/70 transition-all cursor-pointer active:scale-95"
                      title="There are more fields and buttons below, click to jump to bottom"
                    >
                      <ChevronsDown className="w-4 h-4 animate-bounce shrink-0" />
                      <span>
                        {isAddingNew || editingMember
                          ? "More below (Save button), click to scroll down"
                          : "More below, click to scroll down"}
                      </span>
                      <ChevronsDown className="w-4 h-4 animate-bounce shrink-0" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Dedicated Custom Color Palette Popover */}
        {isColorPickerOpen && (
          <div
            className={`mt-2.5 w-[450px] sm:w-[540px] max-w-[96vw] bg-zinc-950/98 border border-zinc-700/80 rounded-2xl p-5 shadow-2xl text-xs space-y-4 z-[1000000] text-zinc-200 animate-in fade-in zoom-in-95 duration-150 ${
              isRightAligned ? "right-0 origin-top-right text-left" : "left-0 origin-top-left text-left"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Palette className="w-4 h-4 text-emerald-400" />
                <span>Age Clock Colors & Custom Spectrum</span>
              </div>
              <button
                onClick={() => setIsColorPickerOpen(false)}
                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-2.5 space-y-2">
              <div className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                <span>Color Spectrum Wheel</span>
                <span className="text-emerald-400 font-bold">{activeHex.toUpperCase()}</span>
              </div>

              <div className="flex items-center gap-2">
                <label
                  className="relative w-8 h-8 rounded-lg border-2 border-white/40 shadow-inner flex items-center justify-center cursor-pointer shrink-0 transition-transform hover:scale-105"
                  style={{ backgroundColor: activeHex }}
                  title="Click to open system color spectrum wheel"
                >
                  <input
                    type="color"
                    value={activeHex}
                    onChange={(e) => handleSelectCustomColor(e.target.value)}
                    className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                  />
                  <Sparkles className="w-3.5 h-3.5 text-black/50 drop-shadow" />
                </label>

                 <div className="flex items-center gap-1.5 flex-1">
                  <input
                    type="text"
                    value={hexInputValue}
                    onChange={(e) => setHexInputValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        handleSelectCustomColor(hexInputValue, true);
                      }
                    }}
                    placeholder="#10B981"
                    className="w-full bg-zinc-955 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-zinc-200 focus:outline-none focus:border-emerald-500 uppercase"
                  />
                  <button
                    onClick={() => handleSelectCustomColor(hexInputValue, true)}
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-medium transition-colors shrink-0"
                  >
                    Apply
                  </button>
                </div>
              </div>

              {customHistory.length > 0 && (
                <div className="pt-1.5 border-t border-zinc-800/80">
                  <span className="text-[9px] font-mono text-zinc-400 block mb-1">Recent Custom Colors:</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {customHistory.map((hex, idx) => (
                      <button
                        key={`${hex}-${idx}`}
                        onClick={() => handleSelectCustomColor(hex, true)}
                        className={`w-4 h-4 rounded-full border transition-all ${
                          colorPreset === "custom" && customColor.toLowerCase() === hex.toLowerCase()
                            ? "ring-2 ring-emerald-500 scale-125 border-white"
                            : "border-zinc-700 hover:scale-110 opacity-80 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: hex }}
                        title={hex}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* All 18 Vibrant Presets */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block">
                Preset Palette ({COLOR_PRESETS.length} Colors)
              </span>
              <div className="grid grid-cols-6 gap-1.5 max-h-36 overflow-y-auto pr-1">
                {COLOR_PRESETS.map((preset) => {
                  const isSelected = colorPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`flex flex-col items-center justify-center p-1.5 rounded-lg border transition-all ${
                        isSelected
                          ? "bg-zinc-800 border-white ring-1 ring-white"
                          : "bg-zinc-900/60 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800"
                      }`}
                      title={`${preset.label} (${preset.hex})`}
                    >
                      <div
                        className="w-4 h-4 rounded-full border border-black/30 shadow-sm"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span className="text-[8px] font-mono text-zinc-400 truncate max-w-full mt-1">
                        {preset.label.split(" ")[0]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-zinc-800 flex items-center justify-between">
              <button
                onClick={() => handleSelectPreset("cyber-emerald")}
                className="text-[10px] text-zinc-400 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Emerald
              </button>
              <button
                onClick={() => setIsColorPickerOpen(false)}
                className="px-3 py-1 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg text-xs font-medium"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Style & Precision Customization Popover */}
        {isMenuOpen && (
          <div
            className={`mt-2.5 w-[1160px] lg:w-[1280px] xl:w-[1380px] max-w-[98vw] bg-zinc-950/98 border border-zinc-700/80 rounded-2xl p-6 shadow-2xl text-xs space-y-5 z-[1000000] text-zinc-200 animate-in fade-in zoom-in-95 duration-150 max-h-[88vh] overflow-y-auto ${
              isRightAligned ? "right-0 origin-top-right text-left" : "left-0 origin-top-left text-left"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header / Title */}
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2 font-bold text-white text-sm sm:text-base">
                <Sliders className="w-4 h-4 text-blue-400" />
                <span>Age Clock Style, Format & Precision Settings</span>
              </div>
              <button
                onClick={() => setIsMenuOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 divide-y md:divide-y-0 md:divide-x divide-zinc-800">
              {/* Column 1: Visual Style (formerly Visual Style Flavor) */}
              <div className="flex-1 space-y-4 pb-3 md:pb-0 min-w-[320px] lg:min-w-[360px]">
                <label className="text-[11px] font-mono text-zinc-300 uppercase tracking-wider block font-bold">
                  Visual Style
                </label>
                <div className="flex flex-col gap-2 max-h-[35vh] overflow-y-auto pr-1.5">
                  {AGE_STYLE_THEMES.map((theme) => {
                    const isSelected = stylePreset === theme.id;
                    return (
                      <button
                        key={theme.id}
                        onClick={() => setStylePreset(theme.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between shrink-0 ${
                          isSelected
                            ? "bg-emerald-950/40 border-emerald-500 text-white shadow-sm"
                            : "bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                        }`}
                      >
                        <div className="min-w-0 truncate">
                          <div className="flex items-center gap-1 font-semibold text-xs text-white truncate">
                            <span className="truncate">{theme.label}</span>
                          </div>
                          <span className="text-[9px] text-emerald-400 bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-800/40 inline-block mt-0.5 font-mono">
                            {theme.badge}
                          </span>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0 ml-1.5" />}
                      </button>
                    );
                  })}
                </div>

                {/* Active Style Font & Typography Customizer */}
                <div className="mt-3 pt-3 border-t border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider font-bold">
                      Typography: {AGE_STYLE_THEMES.find((t) => t.id === stylePreset)?.label || "Active Style"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setStyleCustomizations((prev) => ({
                          ...prev,
                          [stylePreset]: { ...DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset] },
                        }));
                      }}
                      className="text-[9px] font-mono text-zinc-500 hover:text-emerald-400 transition-colors"
                      title="Reset font and formatting for this style to default"
                    >
                      Reset Default
                    </button>
                  </div>

                  {/* Font family selector */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono text-zinc-400 block">Font Family:</label>
                    <select
                      value={currentStyleCustomization.fontFamily}
                      onChange={(e) => {
                        const newFont = e.target.value;
                        setStyleCustomizations((prev) => ({
                          ...prev,
                          [stylePreset]: {
                            ...(prev[stylePreset] || DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset]),
                            fontFamily: newFont,
                          },
                        }));
                      }}
                      className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500 font-mono"
                    >
                      {AVAILABLE_FONT_FAMILIES.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Bold, Italic, Underline toggles */}
                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setStyleCustomizations((prev) => ({
                            ...prev,
                            [stylePreset]: {
                              ...(prev[stylePreset] || DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset]),
                              bold: !(prev[stylePreset] || DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset]).bold,
                            },
                          }));
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                          currentStyleCustomization.bold
                            ? "bg-emerald-600 text-white border-emerald-400 shadow-sm"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                        title="Toggle Bold"
                      >
                        B
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setStyleCustomizations((prev) => ({
                            ...prev,
                            [stylePreset]: {
                              ...(prev[stylePreset] || DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset]),
                              italic: !(prev[stylePreset] || DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset]).italic,
                            },
                          }));
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs italic font-serif border transition-all ${
                          currentStyleCustomization.italic
                            ? "bg-emerald-600 text-white border-emerald-400 shadow-sm"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                        title="Toggle Italic"
                      >
                        I
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setStyleCustomizations((prev) => ({
                            ...prev,
                            [stylePreset]: {
                              ...(prev[stylePreset] || DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset]),
                              underline: !(prev[stylePreset] || DEFAULT_STYLE_CUSTOMIZATIONS[stylePreset]).underline,
                            },
                          }));
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs underline border transition-all ${
                          currentStyleCustomization.underline
                            ? "bg-emerald-600 text-white border-emerald-400 shadow-sm"
                            : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                        }`}
                        title="Toggle Underline"
                      >
                        U
                      </button>
                    </div>

                    {/* Preview sample without artificial truncation */}
                    <div
                      className="ml-auto min-w-[150px] text-center text-xs px-3.5 py-1.5 rounded-lg bg-zinc-900/90 border border-zinc-700 shadow-sm shrink-0 font-medium"
                      style={{
                        fontFamily: currentStyleCustomization.fontFamily,
                        fontWeight: currentStyleCustomization.bold ? "bold" : "normal",
                        fontStyle: currentStyleCustomization.italic ? "italic" : "normal",
                        textDecoration: currentStyleCustomization.underline ? "underline" : "none",
                        color: activeHex,
                      }}
                      title="Live Typography Preview"
                    >
                      Sample 2y 5m 14d
                    </div>
                  </div>
                </div>
              </div>

              {/* Column 2: Age Format & Custom Formula */}
              <div className="flex-1 space-y-4 pt-3 md:pt-0 md:pl-6 min-w-[340px] lg:min-w-[380px]">
                <label className="text-[11px] font-mono text-zinc-300 uppercase tracking-wider block font-bold">
                  Age Display Format
                </label>
                <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1.5">
                  <div className="space-y-1">
                    <select
                      value={ageFormat}
                      onChange={(e) => setAgeFormat(e.target.value as AgeFormatOption)}
                      className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500 font-mono"
                    >
                      {AGE_FORMATS.map((fmt) => (
                        <option key={fmt.id} value={fmt.id}>
                          {fmt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-1.5">
                      <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider font-semibold">
                        Custom Formula Adjustment
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsFormulaHelpOpen(true)}
                        className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono font-bold transition-all cursor-pointer active:scale-95 shadow-xs"
                        title="Click to view complete Custom Formula Syntax & Tokens Guide"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Syntax Guide</span>
                      </button>
                    </div>

                    <div className="space-y-1">
                      <input
                        type="text"
                        value={customFormatPattern}
                        onChange={(e) => {
                          setCustomFormatPattern(e.target.value);
                          if (ageFormat !== "custom-pattern") {
                            setAgeFormat("custom-pattern");
                          }
                        }}
                        placeholder="{y}y {m}m or {y} Years {m} Months"
                        className="w-full bg-zinc-955 border border-zinc-700 rounded-lg px-3 py-2 text-xs font-mono text-emerald-300 focus:outline-none focus:border-emerald-500"
                      />
                      <div className="flex items-center justify-between gap-1 text-[10px] text-zinc-400 font-mono">
                        <span>
                          Tokens: <code className="text-emerald-400 font-bold">{`{y}`}</code>, <code className="text-emerald-400 font-bold">{`{m}`}</code>, <code className="text-emerald-400 font-bold">{`{d}`}</code>, <code className="text-emerald-400 font-bold">{`{h}`}</code>, <code className="text-emerald-400 font-bold">{`{min}`}</code>, <code className="text-emerald-400 font-bold">{`{s}`}</code>, <code className="text-emerald-400 font-bold">{`{ms}`}</code>
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsFormulaHelpOpen(true)}
                          className="text-emerald-400 hover:text-emerald-300 underline font-bold cursor-pointer"
                        >
                          More tokens &rarr;
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono text-zinc-400 font-semibold">Click Formula Preset:</span>
                        <button
                          type="button"
                          onClick={() => setIsFormulaHelpOpen(true)}
                          className="text-[10px] font-mono text-emerald-400 hover:underline flex items-center gap-1"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>Mimic All Styles</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {[
                          { label: "2y 5m", pattern: "{y}y {m}m" },
                          { label: "2 Years 5 Months", pattern: "{years_words} {months_words}" },
                          { label: "2yo, 5mo", pattern: "{y}yo, {m}mo" },
                          { label: "2 Years Old", pattern: "{years_words} Old" },
                          { label: "2y 5m 14d 08:05:42", pattern: "{y}y {m}m {d}d {h}:{min}:{s}" },
                          { label: "894 Total Days", pattern: "{total_days} Total Days" },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setCustomFormatPattern(preset.pattern);
                              setAgeFormat("custom-pattern");
                            }}
                            className={`px-2 py-1 rounded-md text-[10px] font-mono border transition-all ${
                              customFormatPattern === preset.pattern && ageFormat === "custom-pattern"
                                ? "bg-emerald-600 text-white border-emerald-400 font-bold"
                                : "bg-zinc-955 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Column 3: Precision, Font Sizing, & Toggles */}
              <div className="flex-1 space-y-4 pt-3 md:pt-0 md:pl-6 min-w-[340px] lg:min-w-[380px]">
                <label className="text-[11px] font-mono text-zinc-300 uppercase tracking-wider block font-bold">
                  Precision & Sizes
                </label>
                <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1.5">
                  <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider font-semibold">
                        Decimal Accuracy & Unit
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[10px] font-mono text-zinc-400 block font-semibold">Calculation Unit:</span>
                      <div className="grid grid-cols-4 gap-1.5">
                        {AGE_UNITS.slice(0, 4).map((u) => (
                          <button
                            key={u.id}
                            onClick={() => setDecimalUnit(u.id)}
                            className={`px-2 py-1 rounded-md text-[10px] font-mono border transition-all ${
                              decimalUnit === u.id
                                ? "bg-emerald-600 text-white border-emerald-400 font-bold"
                                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white"
                            }`}
                          >
                            {u.singular}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 mt-1">
                        {AGE_UNITS.slice(4).map((u) => (
                          <button
                            key={u.id}
                            onClick={() => setDecimalUnit(u.id)}
                            className={`px-2 py-1 rounded-md text-[10px] font-mono border transition-all ${
                              decimalUnit === u.id
                                ? "bg-emerald-600 text-white border-emerald-400 font-bold"
                                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white"
                            }`}
                          >
                            {u.singular}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                        <span>Digits:</span>
                        <span className="text-emerald-300 font-bold">{decimalPrecision}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="15"
                        step="1"
                        value={decimalPrecision}
                        onChange={(e) => setDecimalPrecision(Number(e.target.value))}
                        className="w-full accent-emerald-500 cursor-pointer h-1.5 bg-zinc-800 rounded-lg appearance-none"
                      />
                    </div>
                  </div>

                  <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-mono text-zinc-300">
                      <span className="font-semibold">Font Sizes:</span>
                      <span className="text-emerald-300 font-bold">N: {nameSize}px • A: {ageSize}px</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex items-center justify-between bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] text-zinc-400 font-mono">Name:</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setNameSize((s) => Math.max(10, s - 1))}
                            className="p-1 rounded bg-zinc-800 text-zinc-300 hover:text-white"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="text-xs font-mono text-zinc-200 font-bold">{nameSize}</span>
                          <button
                            onClick={() => setNameSize((s) => Math.min(60, s + 1))}
                            className="p-1 rounded bg-zinc-800 text-zinc-300 hover:text-white"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] text-zinc-400 font-mono">Age:</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setAgeSize((s) => Math.max(12, s - 2))}
                            className="p-1 rounded bg-zinc-800 text-zinc-300 hover:text-white"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="text-xs font-mono text-zinc-200 font-bold">{ageSize}</span>
                          <button
                            onClick={() => setAgeSize((s) => Math.min(84, s + 2))}
                            className="p-1 rounded bg-zinc-800 text-zinc-300 hover:text-white"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Display Settings Section */}
                  <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 space-y-2.5">
                    <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider font-semibold block">
                      Display Settings
                    </span>
                    <div className="grid grid-cols-2 gap-2 text-xs text-zinc-300">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showSubjectName}
                          onChange={(e) => setShowSubjectName(e.target.checked)}
                          className="rounded border-zinc-700 text-emerald-600 focus:ring-0 w-3.5 h-3.5 cursor-pointer"
                        />
                        <span>Show Name</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showCategoryBadge}
                          onChange={(e) => setShowCategoryBadge(e.target.checked)}
                          className="rounded border-zinc-700 text-emerald-600 focus:ring-0 w-3.5 h-3.5 cursor-pointer"
                        />
                        <span>Category Badge</span>
                      </label>


                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showAgeClockBackground}
                          onChange={(e) => setShowAgeClockBackground(e.target.checked)}
                          className="rounded border-zinc-700 text-emerald-600 focus:ring-0 w-3.5 h-3.5 cursor-pointer"
                        />
                        <span>Age Clock BG</span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Backup & Profile Export/Import */}
            <div className="pt-3 border-t border-zinc-800 flex items-center justify-between gap-2">
              <button
                onClick={() => {
                  const backupData = {
                    app: "StitchDVR Age Clock",
                    version: appDisplayVersion,
                    timestamp: Date.now(),
                    subjects,
                    activeSubjectId,
                    selectedCategories,
                    styleCustomizations,
                    settings: {
                      nameSize,
                      ageSize,
                      colorPreset,
                      customColor,
                      stylePreset,
                      ageFormat,
                      customFormatPattern,
                      decimalUnit,
                      decimalPrecision,
                      position,
                    },
                  };
                  const blob = new Blob([JSON.stringify(backupData, null, 2)], {
                    type: "application/json",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `stitch-dvr-age-clock-profiles-${Date.now()}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-400 rounded text-[10px] font-mono flex items-center gap-1"
                title="Export Birthdays & Age Clock Profiles to JSON"
              >
                <Upload className="w-3 h-3" />
                <span>Export Profiles</span>
              </button>

              <label className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-blue-400 rounded text-[10px] font-mono flex items-center gap-1 cursor-pointer">
                <Download className="w-3 h-3" />
                <span>Import</span>
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = (event) => {
                      try {
                        const data = JSON.parse(event.target?.result as string);
                        if (data.subjects && Array.isArray(data.subjects)) {
                          setSubjects(data.subjects);
                          if (data.activeSubjectId) setActiveSubjectId(data.activeSubjectId);
                          if (data.selectedCategories && Array.isArray(data.selectedCategories)) {
                            setSelectedCategories(data.selectedCategories);
                          } else if (data.selectedCategoryFilter) {
                            setSelectedCategories(data.selectedCategoryFilter === "all" ? ["all"] : [data.selectedCategoryFilter]);
                          }
                          if (data.styleCustomizations) setStyleCustomizations((prev) => ({ ...prev, ...data.styleCustomizations }));
                          if (data.settings) {
                            if (data.settings.nameSize) setNameSize(data.settings.nameSize);
                            if (data.settings.ageSize) setAgeSize(data.settings.ageSize);
                            if (data.settings.colorPreset) setColorPreset(data.settings.colorPreset);
                            if (data.settings.stylePreset) setStylePreset(data.settings.stylePreset);
                            if (data.settings.ageFormat) setAgeFormat(data.settings.ageFormat);
                            if (data.settings.decimalUnit) setDecimalUnit(data.settings.decimalUnit);
                            if (data.settings.decimalPrecision !== undefined) setDecimalPrecision(data.settings.decimalPrecision);
                          }
                          safeAlert("✅ Age Clock birthdays and styles imported successfully!");
                        }
                      } catch (err) {
                        safeAlert("Invalid profile JSON file format.");
                      }
                    };
                    reader.readAsText(file);
                  }}
                />
              </label>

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

      {/* Custom Formula Syntax & Tokens Guide Modal */}
      {isFormulaHelpOpen && (
        <div
          className="fixed inset-0 z-[350] bg-black/80 flex items-center justify-center p-3 sm:p-4 select-none animate-in fade-in duration-150 font-mono"
          onClick={() => setIsFormulaHelpOpen(false)}
        >
          <div
            className="bg-zinc-950 border border-zinc-750 rounded-2xl w-full max-w-3xl max-h-[88vh] shadow-2xl flex flex-col overflow-hidden text-zinc-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shadow-sm">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-white">Custom Formula Syntax & Token Guide</h3>
                    <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-mono font-bold px-2 py-0.5 rounded-full border border-emerald-500/30">
                      {appDisplayVersion}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 font-sans">
                    Use tags enclosed in <code className="text-emerald-300 font-bold">{`{...}`}</code> to build custom age readouts or mimic built-in styles.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFormulaHelpOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 flex-1 overflow-y-auto space-y-5 text-xs">
              {/* SECTION 1: How to Mimic Built-in Styles */}
              <div className="bg-zinc-900/60 p-4 rounded-xl border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-300 uppercase tracking-wider">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>Mimic System Styles (Click Any to Apply)</span>
                  </div>
                  <span className="text-[10px] text-zinc-500">10 Presets</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      name: "Simple Compact",
                      pattern: "{y}y {m}m {d}d",
                      sample: "5y 6m 14d",
                    },
                    {
                      name: "Simple Words",
                      pattern: "{years_words} {months_words}",
                      sample: "5 Years 6 Months",
                    },
                    {
                      name: "Simple Suffix",
                      pattern: "{y}yo, {m}mo, {d}do",
                      sample: "5yo, 6mo, 14do",
                    },
                    {
                      name: "Simple Years",
                      pattern: "{years_words} Old",
                      sample: "5 Years Old",
                    },
                    {
                      name: "Long Detailed",
                      pattern: "{years_words}, {months_words}, {days_words}, {hours_words}, {minutes_words}, {seconds_words}",
                      sample: "5 Years, 6 Months, 14 Days, 8 Hours, 5 Minutes, 42 Seconds",
                    },
                    {
                      name: "Short Clock",
                      pattern: "{y}y {m}m {d}d {h}:{min}:{s}",
                      sample: "5y 6m 14d 08:05:42",
                    },
                    {
                      name: "High Precision (ms)",
                      pattern: "{y}y {m}m {d}d {h}:{min}:{s}.{ms}",
                      sample: "5y 6m 14d 08:05:42.045",
                    },
                    {
                      name: "Total Days Counter",
                      pattern: "{total_days} Total Days ({total_hours} Hours)",
                      sample: "2,018 Total Days (48,432 Hours)",
                    },
                    {
                      name: "Continuous Years",
                      pattern: "{total_years} Continuous Years",
                      sample: "5.52 Continuous Years",
                    },
                    {
                      name: "Name & Category Meta",
                      pattern: "{name} ({category}): {y}y {m}m",
                      sample: "Ethan (Family): 5y 6m",
                    },
                  ].map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        setCustomFormatPattern(preset.pattern);
                        setAgeFormat("custom-pattern");
                        setIsFormulaHelpOpen(false);
                      }}
                      className="p-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 hover:border-emerald-500/60 text-left transition-all cursor-pointer group shadow-xs"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-emerald-400 group-hover:text-emerald-300">{preset.name}</span>
                        <span className="text-[10px] text-zinc-500 font-bold group-hover:text-emerald-400 transition-colors">Apply &rarr;</span>
                      </div>
                      <div className="text-[11px] text-zinc-300 mt-1 truncate font-mono">
                        <code className="text-amber-300/90">{preset.pattern}</code>
                      </div>
                      <div className="text-[10px] text-zinc-400 mt-0.5 truncate">
                        Output: <span className="text-zinc-200">{preset.sample}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* SECTION 2: Categorized Token Reference Table */}
              <div className="space-y-3">
                <div className="text-xs font-bold text-white uppercase tracking-wider flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Code className="w-4 h-4 text-emerald-400" />
                    <span>Available Syntax Tokens Reference</span>
                  </div>
                  <span className="text-[10px] text-zinc-400 font-normal">Click any token to append to formula</span>
                </div>

                {[
                  {
                    category: "Individual Component Time Units",
                    tokens: [
                      { tag: "{y}", desc: "Years count", example: "5" },
                      { tag: "{m}", desc: "Months count", example: "6" },
                      { tag: "{w}", desc: "Weeks in current month", example: "2" },
                      { tag: "{d}", desc: "Days count", example: "14" },
                      { tag: "{h}", desc: "Hours count (2-digit)", example: "08" },
                      { tag: "{min}", desc: "Minutes count (2-digit)", example: "05" },
                      { tag: "{s}", desc: "Seconds count (2-digit)", example: "42" },
                      { tag: "{ms}", desc: "Milliseconds (3-digit)", example: "045" },
                    ],
                  },
                  {
                    category: "Pluralized Words (Automatic Singular/Plural)",
                    tokens: [
                      { tag: "{years_words}", desc: "1 Year / 5 Years", example: "5 Years" },
                      { tag: "{months_words}", desc: "1 Month / 6 Months", example: "6 Months" },
                      { tag: "{days_words}", desc: "1 Day / 14 Days", example: "14 Days" },
                      { tag: "{hours_words}", desc: "1 Hour / 8 Hours", example: "8 Hours" },
                      { tag: "{minutes_words}", desc: "1 Minute / 5 Minutes", example: "5 Minutes" },
                      { tag: "{seconds_words}", desc: "1 Second / 42 Seconds", example: "42 Seconds" },
                    ],
                  },
                  {
                    category: "Short Age Suffixes",
                    tokens: [
                      { tag: "{yo}", desc: "Years old suffix", example: "5yo" },
                      { tag: "{mo}", desc: "Months old suffix", example: "6mo" },
                      { tag: "{do}", desc: "Days old suffix", example: "14do" },
                      { tag: "{ho}", desc: "Hours old suffix", example: "8ho" },
                    ],
                  },
                  {
                    category: "Total Elapsed Time (Continuous Counter)",
                    tokens: [
                      { tag: "{total_years}", desc: "Continuous decimal years", example: "5.52" },
                      { tag: "{total_months}", desc: "Total continuous months", example: "66" },
                      { tag: "{total_weeks}", desc: "Total continuous weeks", example: "288" },
                      { tag: "{total_days}", desc: "Total continuous days", example: "2,018" },
                      { tag: "{total_hours}", desc: "Total continuous hours", example: "48,432" },
                      { tag: "{total_minutes}", desc: "Total continuous minutes", example: "2,905,920" },
                      { tag: "{total_seconds}", desc: "Total continuous seconds", example: "174,355,200" },
                      { tag: "{total_ms}", desc: "Total continuous ms", example: "174,355,200,000" },
                    ],
                  },
                  {
                    category: "Member Metadata & Special Signs",
                    tokens: [
                      { tag: "{name}", desc: "Member / subject name", example: "Ethan" },
                      { tag: "{category}", desc: "Category name", example: "Family" },
                      { tag: "{sign}", desc: "Minus sign for pre-birth", example: "-" },
                      { tag: "{birth_date}", desc: "Member birth date", example: "2020-05-15" },
                      { tag: "{birth_time}", desc: "Member birth time", example: "14:30" },
                    ],
                  },
                ].map((catGroup) => (
                  <div key={catGroup.category} className="space-y-1.5 bg-zinc-900/40 p-3 rounded-xl border border-zinc-850">
                    <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider block">
                      {catGroup.category}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {catGroup.tokens.map((t) => (
                        <button
                          key={t.tag}
                          type="button"
                          onClick={() => {
                            setCustomFormatPattern((prev) => (prev ? `${prev} ${t.tag}` : t.tag));
                            setAgeFormat("custom-pattern");
                          }}
                          className="flex items-center justify-between p-2 bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 hover:border-emerald-500/50 rounded-lg text-left transition-all cursor-pointer group"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <code className="text-emerald-300 font-bold bg-emerald-950/80 px-1.5 py-0.5 rounded border border-emerald-800/70 text-[11px]">
                              {t.tag}
                            </code>
                            <span className="text-[10px] text-zinc-400 truncate">{t.desc}</span>
                          </div>
                          <span className="text-[10px] font-bold text-amber-300 shrink-0 ml-1">
                            e.g. {t.example}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between gap-3 shrink-0 font-sans">
              <span className="text-[11px] text-zinc-500">
                Tip: Combine any tags freely with words, spaces, colons, or punctuation.
              </span>
              <button
                type="button"
                onClick={() => setIsFormulaHelpOpen(false)}
                className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors cursor-pointer"
              >
                Close Guide
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Growth Data & Height/Weight Checkpoints Modal */}
      {isGrowthModalOpen && (
        <GrowthDataModal
          isOpen={isGrowthModalOpen}
          onClose={() => setIsGrowthModalOpen(false)}
          memberName={editingMember?.name || activeSubject?.name || "Child"}
          birthDate={editingMember?.birthDate || activeSubject?.birthDate || ""}
          growthData={editingMember?.growthData || (editingMember ? [] : (activeSubject?.growthData || []))}
          initialHeightUnit={editingMember?.heightUnit || growthSettings.heightUnit || "in"}
          initialWeightUnit={editingMember?.weightUnit || growthSettings.weightUnit || "lbs"}
          onHeightUnitChange={handleSetHeightUnit}
          onWeightUnitChange={handleSetWeightUnit}
          onSaveGrowthData={(updatedPoints) => {
            if (editingMember) {
              setEditingMember((prev) => (prev ? { ...prev, growthData: updatedPoints } : null));
              setSubjects((prev) =>
                prev.map((s) => (s.id === editingMember.id ? { ...s, growthData: updatedPoints } : s))
              );
            } else if (activeSubject) {
              setSubjects((prev) =>
                prev.map((s) => (s.id === activeSubject.id ? { ...s, growthData: updatedPoints } : s))
              );
            }
            try {
              const cur = cfgStorage.getItem("stitch_dvr_age_clock_members");
              if (cur) {
                const list = JSON.parse(cur);
                const targetId = editingMember?.id || activeSubject?.id;
                const updatedList = list.map((s: any) =>
                  s.id === targetId ? { ...s, growthData: updatedPoints } : s
                );
                cfgStorage.setItem("stitch_dvr_age_clock_members", JSON.stringify(updatedList));
              }
            } catch {}
            window.dispatchEvent(new CustomEvent("stitch-dvr-age-clock-updated"));
          }}
        />
      )}

    </div>
  );
};
