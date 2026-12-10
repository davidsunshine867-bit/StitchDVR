import { safeLocalStorage } from "./utils";
import { AgeClockSubject, calculateAgeBreakdown, formatCustomAgePattern } from "./components/AgeClockHudOverlay";

export interface AgeRangeCriteria {
  id: string;
  fromYears: number;
  fromMonths: number;
  fromDays: number;
  toYears: number;
  toMonths: number;
  toDays: number;
  unitMode: "years_months" | "days" | "months" | "exact";
  label?: string;
}

export interface AgeSearchConfig {
  enabled: boolean;
  includedSubjectIds: string[];
  activeCategories: string[];
  ranges: AgeRangeCriteria[];
}

export const DEFAULT_AGE_RANGE: AgeRangeCriteria = {
  id: "range_default_1",
  fromYears: 5,
  fromMonths: 0,
  fromDays: 0,
  toYears: 6,
  toMonths: 0,
  toDays: 0,
  unitMode: "years_months",
  label: "5 Years Old (5y 0m - 6y 0m)",
};

export const DEFAULT_AGE_SEARCH_CONFIG: AgeSearchConfig = {
  enabled: false,
  includedSubjectIds: [],
  activeCategories: [],
  ranges: [DEFAULT_AGE_RANGE],
};

export const QUICK_AGE_PRESETS: { label: string; range: Omit<AgeRangeCriteria, "id"> }[] = [
  {
    label: "Newborn (0 - 30 Days)",
    range: {
      fromYears: 0,
      fromMonths: 0,
      fromDays: 0,
      toYears: 0,
      toMonths: 0,
      toDays: 30,
      unitMode: "days",
      label: "Newborn (0 - 30 Days)",
    },
  },
  {
    label: "Infant (1 - 12 Months)",
    range: {
      fromYears: 0,
      fromMonths: 1,
      fromDays: 0,
      toYears: 1,
      toMonths: 0,
      toDays: 0,
      unitMode: "months",
      label: "Infant (1 - 12 Months)",
    },
  },
  {
    label: "Toddler (1 - 3 Years)",
    range: {
      fromYears: 1,
      fromMonths: 0,
      fromDays: 0,
      toYears: 3,
      toMonths: 0,
      toDays: 0,
      unitMode: "years_months",
      label: "Toddler (1 - 3 Years)",
    },
  },
  {
    label: "Preschool (3 - 5 Years)",
    range: {
      fromYears: 3,
      fromMonths: 0,
      fromDays: 0,
      toYears: 5,
      toMonths: 0,
      toDays: 0,
      unitMode: "years_months",
      label: "Preschool (3 - 5 Years)",
    },
  },
  {
    label: "5 Years Old",
    range: {
      fromYears: 5,
      fromMonths: 0,
      fromDays: 0,
      toYears: 6,
      toMonths: 0,
      toDays: 0,
      unitMode: "years_months",
      label: "5 Years Old (5y 0m - 6y 0m)",
    },
  },
  {
    label: "Elementary (5 - 10 Years)",
    range: {
      fromYears: 5,
      fromMonths: 0,
      fromDays: 0,
      toYears: 10,
      toMonths: 0,
      toDays: 0,
      unitMode: "years_months",
      label: "Elementary (5 - 10 Years)",
    },
  },
  {
    label: "Teens (13 - 19 Years)",
    range: {
      fromYears: 13,
      fromMonths: 0,
      fromDays: 0,
      toYears: 20,
      toMonths: 0,
      toDays: 0,
      unitMode: "years_months",
      label: "Teens (13 - 19 Years)",
    },
  },
  {
    label: "Young Adult (20 - 25 Years)",
    range: {
      fromYears: 20,
      fromMonths: 0,
      fromDays: 0,
      toYears: 26,
      toMonths: 0,
      toDays: 0,
      unitMode: "years_months",
      label: "Young Adult (20 - 25 Years)",
    },
  },
  {
    label: "Thirties (30 - 39 Years)",
    range: {
      fromYears: 30,
      fromMonths: 0,
      fromDays: 0,
      toYears: 40,
      toMonths: 0,
      toDays: 0,
      unitMode: "years_months",
      label: "Thirties (30 - 39 Years)",
    },
  },
];

/**
 * Loads Age Clock subjects stored by the user.
 */
export function getStoredAgeClockSubjects(): AgeClockSubject[] {
  try {
    const saved = safeLocalStorage.getItem("stitch_dvr_age_clock_members");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return [];
}

/**
 * Loads the stored age search configuration.
 */
export function getAgeSearchConfig(): AgeSearchConfig {
  try {
    const saved = safeLocalStorage.getItem("stitch_dvr_age_search_config");
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        ...DEFAULT_AGE_SEARCH_CONFIG,
        ...parsed,
        ranges: Array.isArray(parsed.ranges) && parsed.ranges.length > 0 ? parsed.ranges : [DEFAULT_AGE_RANGE],
      };
    }
  } catch {}
  return { ...DEFAULT_AGE_SEARCH_CONFIG };
}

/**
 * Saves age search configuration.
 */
export function saveAgeSearchConfig(config: AgeSearchConfig): void {
  try {
    safeLocalStorage.setItem("stitch_dvr_age_search_config", JSON.stringify(config));
    window.dispatchEvent(new CustomEvent("stitch-age-search-config-changed", { detail: config }));
  } catch {}
}

export function formatAgePointStr(years: number = 0, months: number = 0, days: number = 0): string {
  const parts: string[] = [];
  parts.push(`${years || 0}y`);
  parts.push(`${months || 0}m`);
  if (days && days > 0) {
    parts.push(`${days}d`);
  }
  return parts.join(" ");
}

export function formatAgeRangeCriteriaStr(range: AgeRangeCriteria): string {
  const fromStr = formatAgePointStr(range.fromYears, range.fromMonths, range.fromDays);
  const toStr = formatAgePointStr(range.toYears, range.toMonths, range.toDays);
  return `${fromStr} to ${toStr}`;
}

/**
 * Computes exact start and end Date boundaries for a subject and age range.
 */
export function calculateTimeWindowForSubjectAndRange(
  subject: AgeClockSubject,
  range: AgeRangeCriteria
): { startMs: number; endMs: number; subjectName: string; label: string } | null {
  if (!subject.birthDate) return null;

  const timePart = subject.birthTime ? (subject.birthTime.length === 5 ? `${subject.birthTime}:00` : subject.birthTime) : "00:00:00";
  // Parse birth date safely in local time
  const dateParts = subject.birthDate.split("-");
  if (dateParts.length < 3) return null;
  const year = parseInt(dateParts[0], 10);
  const month = parseInt(dateParts[1], 10) - 1;
  const day = parseInt(dateParts[2], 10);

  const timeParts = timePart.split(":");
  const hour = parseInt(timeParts[0] || "0", 10);
  const min = parseInt(timeParts[1] || "0", 10);
  const sec = parseInt(timeParts[2] || "0", 10);

  const birthDate = new Date(year, month, day, hour, min, sec);
  const birthMs = birthDate.getTime();
  if (isNaN(birthMs)) return null;

  // Calculate start timestamp by combining years, months, and days
  const startDate = new Date(birthDate);
  startDate.setFullYear(startDate.getFullYear() + (range.fromYears || 0));
  startDate.setMonth(startDate.getMonth() + (range.fromMonths || 0));
  startDate.setDate(startDate.getDate() + (range.fromDays || 0));

  // Calculate end timestamp by combining years, months, and days
  const endDate = new Date(birthDate);
  endDate.setFullYear(endDate.getFullYear() + (range.toYears || 0));
  endDate.setMonth(endDate.getMonth() + (range.toMonths || 0));
  endDate.setDate(endDate.getDate() + (range.toDays || 0));
  endDate.setHours(23, 59, 59, 999);

  const startMs = startDate.getTime();
  const endMs = endDate.getTime();

  const formattedRangeLabel = formatAgeRangeCriteriaStr(range);

  return {
    startMs: Math.min(startMs, endMs),
    endMs: Math.max(startMs, endMs),
    subjectName: subject.name,
    label: `${subject.name} (${range.label || formattedRangeLabel})`,
  };
}

export interface SubjectAgeMatch {
  subject: AgeClockSubject;
  ageFormatted: string;
  ageBreakdown: any;
  color: string;
  isInRange: boolean;
}

/**
 * Checks if a video timestamp matches the Age Search configuration.
 * Also returns computed formatted ages for all relevant subjects.
 */
export function evaluateAgeSearchForTimestamp(
  timestamp: number,
  subjects: AgeClockSubject[],
  config: AgeSearchConfig,
  durationSec: number = 0
): {
  isMatch: boolean;
  matchedRangesCount: number;
  subjectAges: SubjectAgeMatch[];
} {
  const activeSubjects = (subjects && subjects.length > 0 ? subjects : getStoredAgeClockSubjects());
  if (!activeSubjects || activeSubjects.length === 0) {
    return { isMatch: false, matchedRangesCount: 0, subjectAges: [] };
  }

  // Filter subjects based on config (or include all active subjects if none explicitly filtered)
  const targetSubjects = activeSubjects.filter((s) => {
    if (config.includedSubjectIds && config.includedSubjectIds.length > 0) {
      if (config.includedSubjectIds.includes("__none__")) return false;
      if (!config.includedSubjectIds.includes(s.id)) return false;
    }
    if (config.activeCategories && config.activeCategories.length > 0) {
      if (!config.activeCategories.includes(s.category)) return false;
    }
    return true;
  });

  const subjectAges: SubjectAgeMatch[] = [];
  let isMatch = false;
  let matchedRangesCount = 0;

  const videoStart = timestamp;
  const videoEnd = timestamp + (durationSec ? durationSec * 1000 : 0);

  for (const subj of targetSubjects) {
    const breakdown = calculateAgeBreakdown(subj.birthDate, subj.birthTime, timestamp);
    if (!breakdown) continue;

    let subjectMatchedAnyRange = false;

    if (config.enabled && config.ranges && config.ranges.length > 0) {
      for (const range of config.ranges) {
        const window = calculateTimeWindowForSubjectAndRange(subj, range);
        if (window) {
          // Check if video interval overlaps age range window
          if (videoEnd >= window.startMs && videoStart <= window.endMs) {
            subjectMatchedAnyRange = true;
            matchedRangesCount++;
          }
        }
      }
    }

    if (subjectMatchedAnyRange) {
      isMatch = true;
    }

    // Read active Age Clock display preferences from storage to match HUD format
    let ageFormatSetting = "simple-compact";
    let customPattern = "{y}y {m}m";
    try {
      const storedFormat = safeLocalStorage.getItem("stitch_dvr_age_clock_format");
      if (storedFormat) ageFormatSetting = storedFormat;
      const storedPattern = safeLocalStorage.getItem("stitch_dvr_age_clock_custom_format_pattern");
      if (storedPattern) customPattern = storedPattern;
    } catch {}

    // Format readable age matching Age Clock configuration (pure age string without duplicate subject name)
    let ageFormatted = "";
    const { isBeforeBirth, years, months, days } = breakdown;
    const sign = isBeforeBirth ? "-" : "";
    const prenatalNote = isBeforeBirth ? " (Pre-birth)" : "";

    if (ageFormatSetting === "simple-words") {
      ageFormatted = `${sign}${years} ${years === 1 ? "Year" : "Years"} ${months} ${months === 1 ? "Month" : "Months"}${prenatalNote}`;
    } else if (ageFormatSetting === "simple-suffix") {
      ageFormatted = `${sign}${years}yo, ${months}mo${prenatalNote}`;
    } else if (ageFormatSetting === "simple-years") {
      ageFormatted = `${sign}${years} ${years === 1 ? "Year" : "Years"} Old${prenatalNote}`;
    } else if (ageFormatSetting === "custom-pattern") {
      ageFormatted = formatCustomAgePattern(customPattern, breakdown, subj) + prenatalNote;
    } else if (years === 0 && months === 0) {
      ageFormatted = `${sign}${days}d old${prenatalNote}`;
    } else if (years === 0) {
      ageFormatted = `${sign}${months}m ${days}d${prenatalNote}`;
    } else {
      ageFormatted = `${sign}${years}y ${months}m ${days}d${prenatalNote}`;
    }

    subjectAges.push({
      subject: subj,
      ageFormatted,
      ageBreakdown: breakdown,
      color: subj.color || "#10B981",
      isInRange: subjectMatchedAnyRange,
    });
  }

  return {
    isMatch: config.enabled && config.ranges && config.ranges.length > 0 ? isMatch : false,
    matchedRangesCount,
    subjectAges,
  };
}
