import { safeLocalStorage } from "./utils";

export type ClockStylePreset =
  | "digital-clean"
  | "simple-glow-text" // Pure unboxed vibrant glowing text readout
  | "tube-clock" // Glowing Nixie vacuum tube filaments in glass cylinders
  | "digital-led" // Bold 7-segment LED 3D digital wall clock
  | "retro-lcd" // Classic 80s Indiglo digital watch style
  | "luxury-hand-watch" // Geneve / Oyster style luxury hand watch
  | "train-engineer-pocket" // Antique railroad engineer's pocket watch
  | "aviation-chrono" // Pilot cockpit chronograph instrument
  | "tactical-touch" // Multi-function tactical dual analog-digital watch
  | "scientific-lab" // High-visibility lab experiment banner
  | "modern-minimal" // Transparent subtle broadcast HUD
  | "cyber-neon" // Futuristic glowing neon HUD
  | "golden-classic"; // Warm vintage gold serif clock

export type DecimalPrecision = "none" | "tenths" | "centiseconds" | "milliseconds" | "frames";

export interface ClockTemplateToken {
  token: string;
  label: string;
  example: string;
  category: "date" | "time" | "precision" | "custom";
}

export const CLOCK_FORMULA_TOKENS: ClockTemplateToken[] = [
  // Date Tokens
  { token: "{YYYY}", label: "4-Digit Year", example: "2026", category: "date" },
  { token: "{YY}", label: "2-Digit Year", example: "26", category: "date" },
  { token: "{MONTH}", label: "Full Month Name", example: "August", category: "date" },
  { token: "{MON}", label: "3-Letter Month", example: "Aug", category: "date" },
  { token: "{MM}", label: "2-Digit Month (01-12)", example: "08", category: "date" },
  { token: "{M}", label: "1-Digit Month (1-12)", example: "8", category: "date" },
  { token: "{WEEKDAY}", label: "Full Day of Week", example: "Friday", category: "date" },
  { token: "{DAY}", label: "3-Letter Day of Week", example: "Fri", category: "date" },
  { token: "{DD}", label: "2-Digit Day (01-31)", example: "25", category: "date" },
  { token: "{D}", label: "1-Digit Day (1-31)", example: "25", category: "date" },

  // Time Tokens
  { token: "{HH}", label: "24-Hour (00-23)", example: "14", category: "time" },
  { token: "{H}", label: "24-Hour (0-23)", example: "14", category: "time" },
  { token: "{hh}", label: "12-Hour (01-12)", example: "02", category: "time" },
  { token: "{h}", label: "12-Hour (1-12)", example: "2", category: "time" },
  { token: "{mm}", label: "Minutes (00-59)", example: "05", category: "time" },
  { token: "{m}", label: "Minutes (0-59)", example: "5", category: "time" },
  { token: "{ss}", label: "Seconds (00-59)", example: "09", category: "time" },
  { token: "{s}", label: "Seconds (0-59)", example: "9", category: "time" },
  { token: "{AM/PM}", label: "Uppercase AM/PM", example: "PM", category: "time" },
  { token: "{am/pm}", label: "Lowercase am/pm", example: "pm", category: "time" },

  // Precision & Sub-seconds
  { token: "{cc}", label: "Centiseconds (00-99)", example: "45", category: "precision" },
  { token: "{ms}", label: "Milliseconds (000-999)", example: "450", category: "precision" },
  { token: "{t}", label: "Tenths of Second (0-9)", example: "4", category: "precision" },
  { token: "{FRAME}", label: "Video Frame Offset", example: "18", category: "precision" },
  { token: "{FPS}", label: "Framerate", example: "30fps", category: "precision" },
];

export const FORMULA_PRESETS = [
  {
    name: "Classic Date & Time (12H)",
    formula: "{WEEKDAY}, {MONTH} {D}, {YYYY}  •  {hh}:{mm}:{ss} {AM/PM}",
  },
  {
    name: "High Precision Centiseconds (1/100s)",
    formula: "{DAY} {MON} {DD}  •  {hh}:{mm}:{ss}.{cc} {AM/PM}",
  },
  {
    name: "ISO 8601 High-Precision",
    formula: "{YYYY}-{MM}-{DD} {HH}:{mm}:{ss}.{ms}",
  },
  {
    name: "Scientific Lab Timestamp",
    formula: "[LAB RUN] {YYYY}-{MM}-{DD} | T+{HH}:{mm}:{ss}.{cc} ({FPS})",
  },
  {
    name: "Aviation UTC Flight Log",
    formula: "ZULU {HH}{mm}:{ss}.{cc}Z / {YYYY}.{MM}.{DD}",
  },
  {
    name: "Broadcast Studio HUD",
    formula: "REC ● {HH}:{mm}:{ss}:{FRAME} [FPS:{FPS}]",
  },
  {
    name: "Clean Minimalist (Time Only)",
    formula: "{h}:{mm}:{ss}.{cc} {AM/PM}",
  },
];

export function getFrameFromSubsecondMs(msInSecond: number, fps: number = 30): number {
  const safeFps = fps && fps > 0 && isFinite(fps) ? fps : 30;
  const maxFrame = Math.max(1, Math.round(safeFps) - 1);
  const safeMs = Math.max(0, isFinite(msInSecond) ? msInSecond : 0);
  const frameDurationMs = 1000 / safeFps;
  const eps = Math.min(0.05, frameDurationMs * 0.05);
  const frameNum = Math.floor((safeMs + eps) / frameDurationMs);
  return Math.min(maxFrame, Math.max(0, frameNum));
}

export function getFrameWithinSecond(timestampMs: number, fps: number = 30): number {
  if (!isFinite(timestampMs)) return 0;
  const secondStart = Math.floor(timestampMs / 1000) * 1000;
  const msInSecond = Math.max(0, timestampMs - secondStart);
  return getFrameFromSubsecondMs(msInSecond, fps);
}

/**
 * Formats a given timestamp with high-precision tokens and custom formulas.
 */
export function formatWithCustomFormula(
  timestamp: number,
  formula: string,
  fps: number = 30
): string {
  if (!timestamp || isNaN(timestamp) || !isFinite(timestamp) || timestamp <= 0) {
    return "";
  }

  const d = new Date(timestamp);
  const validFps = fps && fps > 0 ? fps : 30;

  const y4 = String(d.getFullYear());
  const y2 = y4.slice(-2);

  const fullMonth = d.toLocaleDateString("en-US", { month: "long" });
  const shortMonth = d.toLocaleDateString("en-US", { month: "short" });
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const m = String(d.getMonth() + 1);

  const fullWeekday = d.toLocaleDateString("en-US", { weekday: "long" });
  const shortWeekday = d.toLocaleDateString("en-US", { weekday: "short" });
  const dd = String(d.getDate()).padStart(2, "0");
  const dayNum = String(d.getDate());

  const h24 = d.getHours();
  const HH = String(h24).padStart(2, "0");
  const H = String(h24);

  const h12 = h24 % 12 || 12;
  const hh = String(h12).padStart(2, "0");
  const h = String(h12);

  const min = d.getMinutes();
  const minMin = String(min).padStart(2, "0");
  const mStr = String(min);

  const sec = d.getSeconds();
  const ss = String(sec).padStart(2, "0");
  const sStr = String(sec);

  const ampmUpper = h24 >= 12 ? "PM" : "AM";
  const ampmLower = h24 >= 12 ? "pm" : "am";

  const msExact = Math.max(0, timestamp - Math.floor(timestamp / 1000) * 1000);
  const msTotal = d.getMilliseconds();
  const msStr = String(msTotal).padStart(3, "0");
  const ccStr = String(Math.floor(msTotal / 10)).padStart(2, "0");
  const tStr = String(Math.floor(msTotal / 100));

  const frameNum = String(getFrameFromSubsecondMs(msExact, validFps));
  const fpsStr = `${Math.round(validFps * 100) / 100}fps`;

  let result = formula;

  // Replacements
  result = result.replace(/\{YYYY\}/g, y4);
  result = result.replace(/\{YY\}/g, y2);
  result = result.replace(/\{MONTH\}/g, fullMonth);
  result = result.replace(/\{MON\}/g, shortMonth);
  result = result.replace(/\{MM\}/g, mm);
  result = result.replace(/\{M\}/g, m);
  result = result.replace(/\{WEEKDAY\}/g, fullWeekday);
  result = result.replace(/\{DAY\}/g, shortWeekday);
  result = result.replace(/\{DD\}/g, dd);
  result = result.replace(/\{D\}/g, dayNum);

  result = result.replace(/\{HH\}/g, HH);
  result = result.replace(/\{H\}/g, H);
  result = result.replace(/\{hh\}/g, hh);
  result = result.replace(/\{h\}/g, h);
  result = result.replace(/\{mm\}/g, minMin);
  result = result.replace(/\{m\}/g, mStr);
  result = result.replace(/\{ss\}/g, ss);
  result = result.replace(/\{s\}/g, sStr);
  result = result.replace(/\{AM\/PM\}/g, ampmUpper);
  result = result.replace(/\{am\/pm\}/g, ampmLower);

  result = result.replace(/\{cc\}/g, ccStr);
  result = result.replace(/\{ms\}/g, msStr);
  result = result.replace(/\{t\}/g, tStr);
  result = result.replace(/\{FRAME\}/g, frameNum);
  result = result.replace(/\{FPS\}/g, fpsStr);

  return result;
}

/**
 * Formats subseconds according to selected precision.
 */
export function formatSecondsWithPrecision(
  seconds: number,
  ms: number,
  precision: DecimalPrecision,
  fps: number = 30
): { main: string; fraction: string } {
  const ss = String(seconds).padStart(2, "0");
  switch (precision) {
    case "none":
      return { main: ss, fraction: "" };
    case "tenths":
      return { main: ss, fraction: `.${Math.floor(ms / 100)}` };
    case "centiseconds":
      return { main: ss, fraction: `.${String(Math.floor(ms / 10)).padStart(2, "0")}` };
    case "milliseconds":
      return { main: ss, fraction: `.${String(Math.floor(ms)).padStart(3, "0")}` };
    case "frames": {
      const f = getFrameFromSubsecondMs(ms, fps || 30);
      return { main: ss, fraction: ` [f:${String(f).padStart(2, "0")}]` };
    }
    default:
      return { main: ss, fraction: "" };
  }
}

/* ============================================================
   Time Since Recorded (Deviance / Recording Age) Formatter & Presets
   ============================================================ */

export type DevianceFormatOption =
  | "compact-caps" // "1Y 5Mo 15D 3H"
  | "compact-lower" // "1y 5m 15d 3h"
  | "simple-words" // "1 Year, 5 Months, 15 Days, 3 Hours"
  | "simple-suffix" // "1yo, 5mo, 15do, 3ho"
  | "long-ticking" // "1 Year, 5 Months, 15 Days, 3 Hours, 24 Mins, 12 Secs"
  | "short-single" // "1y 5m 15d 3h 24m 12s"
  | "high-precision" // "1y 5m 15d 3h 24m 12s 450ms"
  | "total-days" // "533 Days"
  | "decimal-years" // "1.46 Years"
  | "custom-pattern"; // Custom token pattern

export interface DevianceBreakdown {
  isFuture: boolean;
  years: number;
  months: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
  totalYears: number;
  totalMonths: number;
  totalWeeks: number;
  totalDays: number;
  totalHours: number;
  totalMinutes: number;
  totalSeconds: number;
  absDiffMs: number;
}

export const DEVIANCE_FORMAT_PRESETS: {
  id: DevianceFormatOption;
  label: string;
  example: string;
  pattern?: string;
}[] = [
  {
    id: "compact-caps",
    label: "Compact Caps (1Y 5Mo 15D 3H)",
    example: "1Y 5Mo 15D 3H ago",
  },
  {
    id: "compact-lower",
    label: "Compact Lower (1y 5m 15d 3h)",
    example: "1y 5m 15d 3h ago",
  },
  {
    id: "simple-words",
    label: "Simple Words (1 Year, 5 Months...)",
    example: "1 Year, 5 Months, 15 Days, 3 Hours ago",
  },
  {
    id: "simple-suffix",
    label: "Age Suffix (1yo, 5mo, 15do)",
    example: "1yo, 5mo, 15do, 3ho ago",
  },
  {
    id: "long-ticking",
    label: "Long Form (Live Ticking)",
    example: "1 Year, 5 Months, 15 Days, 3 Hours, 24 Mins, 12s ago",
  },
  {
    id: "short-single",
    label: "Short Units (1y 5m 15d 3h 24m 12s)",
    example: "1y 5m 15d 3h 24m 12s ago",
  },
  {
    id: "high-precision",
    label: "High Precision (with Milliseconds)",
    example: "1y 5m 15d 3h 24m 12s 450ms ago",
  },
  {
    id: "total-days",
    label: "Total Days Elapsed",
    example: "533 Days ago",
  },
  {
    id: "decimal-years",
    label: "Decimal Years",
    example: "1.46 Years ago",
  },
  {
    id: "custom-pattern",
    label: "Custom Pattern Formula",
    example: "e.g. {years}Y {months}Mo {days}D {hours}H",
  },
];

export const DEVIANCE_CUSTOM_TOKENS = [
  { token: "{years}", label: "Years count", example: "1" },
  { token: "{months}", label: "Months count", example: "5" },
  { token: "{days}", label: "Days count", example: "15" },
  { token: "{hours}", label: "Hours count", example: "3" },
  { token: "{minutes}", label: "Minutes count", example: "24" },
  { token: "{seconds}", label: "Seconds count", example: "12" },
  { token: "{ms}", label: "Milliseconds", example: "450" },
  { token: "{years_words}", label: "Pluralized Years", example: "1 Year" },
  { token: "{months_words}", label: "Pluralized Months", example: "5 Months" },
  { token: "{days_words}", label: "Pluralized Days", example: "15 Days" },
  { token: "{hours_words}", label: "Pluralized Hours", example: "3 Hours" },
  { token: "{total_days}", label: "Total Days", example: "533" },
  { token: "{total_hours}", label: "Total Hours", example: "12,792" },
  { token: "{total_years}", label: "Total Years (Decimal)", example: "1.46" },
];

/**
 * Calculates calendar duration breakdown between recorded playback time and current time.
 */
export function calculateDevianceBreakdown(
  recordedTimestamp: number,
  currentTimestamp: number = Date.now()
): DevianceBreakdown | null {
  if (!recordedTimestamp || isNaN(recordedTimestamp) || recordedTimestamp <= 0) {
    return null;
  }
  const isFuture = recordedTimestamp > currentTimestamp;
  const absDiffMs = Math.abs(currentTimestamp - recordedTimestamp);

  const dStart = new Date(isFuture ? currentTimestamp : recordedTimestamp);
  const dEnd = new Date(isFuture ? recordedTimestamp : currentTimestamp);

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

  const totalSeconds = absDiffMs / 1000;
  const totalMinutes = absDiffMs / (60 * 1000);
  const totalHours = absDiffMs / (3600 * 1000);
  const totalDays = absDiffMs / (86400 * 1000);
  const totalWeeks = absDiffMs / (7 * 86400 * 1000);
  const totalMonths = absDiffMs / (30.4375 * 86400 * 1000);
  const totalYears = absDiffMs / (365.2425 * 86400 * 1000);

  return {
    isFuture,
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

/**
 * Formats deviance / time-since-recorded string according to selected preset or custom formula pattern.
 */
export function formatDevianceString(
  breakdown: DevianceBreakdown | null,
  format: DevianceFormatOption = "compact-caps",
  customPattern?: string,
  includeSuffix: boolean = true
): string {
  if (!breakdown) return "";
  const {
    isFuture,
    years,
    months,
    days,
    hours,
    minutes,
    seconds,
    milliseconds,
    totalDays,
    totalHours,
    totalYears,
  } = breakdown;

  const prefix = isFuture ? "(Future) in " : "";
  const suffix = includeSuffix ? (isFuture ? "" : " ago") : "";

  const getPlural = (num: number, singular: string, plural: string) =>
    num === 1 ? `${num} ${singular}` : `${num} ${plural}`;

  switch (format) {
    case "compact-caps": {
      // Compact uppercase format: "1Y 5Mo 15D 3H"
      const parts: string[] = [];
      if (years > 0) parts.push(`${years}Y`);
      if (months > 0 || years > 0) parts.push(`${months}Mo`);
      if (days > 0 || months > 0 || years > 0) parts.push(`${days}D`);
      parts.push(`${hours}H`);
      return `${prefix}${parts.join(" ")}${suffix}`;
    }
    case "compact-lower": {
      const parts: string[] = [];
      if (years > 0) parts.push(`${years}y`);
      if (months > 0 || years > 0) parts.push(`${months}m`);
      if (days > 0 || months > 0 || years > 0) parts.push(`${days}d`);
      parts.push(`${hours}h`);
      return `${prefix}${parts.join(" ")}${suffix}`;
    }
    case "simple-words": {
      const parts: string[] = [];
      if (years > 0) parts.push(getPlural(years, "Year", "Years"));
      if (months > 0 || years > 0) parts.push(getPlural(months, "Month", "Months"));
      if (days > 0 || months > 0 || years > 0) parts.push(getPlural(days, "Day", "Days"));
      parts.push(getPlural(hours, "Hour", "Hours"));
      return `${prefix}${parts.join(", ")}${suffix}`;
    }
    case "simple-suffix": {
      const parts: string[] = [];
      if (years > 0) parts.push(`${years}yo`);
      if (months > 0 || years > 0) parts.push(`${months}mo`);
      if (days > 0 || months > 0 || years > 0) parts.push(`${days}do`);
      parts.push(`${hours}ho`);
      return `${prefix}${parts.join(", ")}${suffix}`;
    }
    case "long-ticking": {
      const parts: string[] = [];
      if (years > 0) parts.push(getPlural(years, "Year", "Years"));
      if (months > 0 || years > 0) parts.push(getPlural(months, "Month", "Months"));
      if (days > 0 || months > 0 || years > 0) parts.push(getPlural(days, "Day", "Days"));
      parts.push(getPlural(hours, "Hour", "Hours"));
      parts.push(getPlural(minutes, "Minute", "Minutes"));
      parts.push(getPlural(seconds, "Second", "Seconds"));
      return `${prefix}${parts.join(", ")}${suffix}`;
    }
    case "short-single": {
      const parts: string[] = [];
      if (years > 0) parts.push(`${years}y`);
      if (months > 0 || years > 0) parts.push(`${months}m`);
      if (days > 0 || months > 0 || years > 0) parts.push(`${days}d`);
      parts.push(`${hours}h ${minutes}m ${seconds}s`);
      return `${prefix}${parts.join(" ")}${suffix}`;
    }
    case "high-precision": {
      const msPad = String(milliseconds).padStart(3, "0");
      const parts: string[] = [];
      if (years > 0) parts.push(`${years}y`);
      if (months > 0 || years > 0) parts.push(`${months}m`);
      if (days > 0 || months > 0 || years > 0) parts.push(`${days}d`);
      parts.push(`${hours}h ${minutes}m ${seconds}s ${msPad}ms`);
      return `${prefix}${parts.join(" ")}${suffix}`;
    }
    case "total-days": {
      return `${prefix}${Math.floor(totalDays).toLocaleString()} Days${suffix}`;
    }
    case "decimal-years": {
      return `${prefix}${totalYears.toFixed(2)} Years${suffix}`;
    }
    case "custom-pattern": {
      let pat = customPattern || "{years}Y {months}Mo {days}D {hours}H";
      pat = pat.replace(/\{years\}/gi, String(years));
      pat = pat.replace(/\{months\}/gi, String(months));
      pat = pat.replace(/\{days\}/gi, String(days));
      pat = pat.replace(/\{hours\}/gi, String(hours));
      pat = pat.replace(/\{minutes\}/gi, String(minutes));
      pat = pat.replace(/\{seconds\}/gi, String(seconds));
      pat = pat.replace(/\{ms\}/gi, String(milliseconds).padStart(3, "0"));
      pat = pat.replace(/\{years_words\}/gi, getPlural(years, "Year", "Years"));
      pat = pat.replace(/\{months_words\}/gi, getPlural(months, "Month", "Months"));
      pat = pat.replace(/\{days_words\}/gi, getPlural(days, "Day", "Days"));
      pat = pat.replace(/\{hours_words\}/gi, getPlural(hours, "Hour", "Hours"));
      pat = pat.replace(/\{minutes_words\}/gi, getPlural(minutes, "Minute", "Minutes"));
      pat = pat.replace(/\{seconds_words\}/gi, getPlural(seconds, "Second", "Seconds"));
      pat = pat.replace(/\{total_days\}/gi, Math.floor(totalDays).toLocaleString());
      pat = pat.replace(/\{total_hours\}/gi, Math.floor(totalHours).toLocaleString());
      pat = pat.replace(/\{total_years\}/gi, totalYears.toFixed(2));
      return `${prefix}${pat}${suffix}`;
    }
    default:
      return `${prefix}${years}Y ${months}Mo ${days}D ${hours}H${suffix}`;
  }
}
