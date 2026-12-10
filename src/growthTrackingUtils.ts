// CDC & WHO Child Growth Standard Percentile Reference Datasets & Extrapolation Engine

export interface GrowthDataPoint {
  id: string;
  date: string; // YYYY-MM-DD
  heightCm: number; // Length/Height in centimeters
  weightKg: number; // Weight in kilograms
  notes?: string;
}

export type HeightUnit = "in" | "cm";
export type WeightUnit = "lbs" | "kg";

export interface GrowthChartSettings {
  enabled: boolean;
  style: "modern-hud" | "cyber-neon" | "scientific-grid" | "playful-pastel" | "minimal-clean";
  heightCurveColor: string;
  weightCurveColor: string;
  ageAxisTextColor?: string; // Customizable color for Age (X-axis) text
  showHeight: boolean;
  showWeight: boolean;
  showPercentiles: boolean;
  showBackground: boolean;
  heightUnit: HeightUnit; // Independent height unit: inches (in) vs centimeters (cm)
  weightUnit: WeightUnit; // Independent weight unit: pounds (lbs) vs kilograms (kg)
  unitSystem?: "metric" | "imperial"; // Backwards compatibility fallback
  whoCurveSelection?: "female" | "male"; // WHO Curve Selection: Female (Girls) vs Male (Boys)
  fontSize?: "small" | "medium" | "large" | "xlarge" | "custom"; // Dynamic font size adjustment
  numericFontSize?: number; // Numerical font size in px (e.g. 10, range 6 to 32)
  dateRangeMode: "auto" | "custom";
  customStartDate?: string; // YYYY-MM-DD
  customEndDate?: string; // YYYY-MM-DD
}

// Backwards compatibility aliases for legacy references
export type GrowthGraphSettings = GrowthChartSettings;
export type GrowthUnitSystem = "metric" | "imperial";
export const calculateAgeMonths = getAgeMonths;
export const getMeasurementAtTimestamp = getInterpolatedMeasurementAtTimestamp;
export const parseBulkGrowthData = parseGrowthDataFromCsv;
export const buildExtrapolatedGrowthSeries = processAndExtrapolateGrowthData;

export const DEFAULT_GROWTH_SETTINGS: GrowthChartSettings = {
  enabled: false,
  style: "modern-hud",
  heightCurveColor: "#38bdf8", // Sky blue for Height
  weightCurveColor: "#ec4899", // Pink/Rose for Weight
  ageAxisTextColor: undefined, // Defaults to active theme text color; customizable by user
  showHeight: true,
  showWeight: true,
  showPercentiles: true,
  showBackground: true,
  heightUnit: "in",
  weightUnit: "lbs",
  unitSystem: "imperial",
  whoCurveSelection: "female",
  fontSize: "medium",
  numericFontSize: 10,
  dateRangeMode: "auto",
};


/**
 * Standard WHO Child Growth Standards (0-5y) & CDC (5-20y) percentile data points by age in months.
 * Separate tables for Boys (Male) and Girls (Female).
 * Table contains age (months), P5, P50 (median), P95 for height (cm) and weight (kg).
 */
export interface WHOCDCRow {
  ageMonths: number;
  heightP5: number;
  heightP50: number;
  heightP95: number;
  weightP5: number;
  weightP50: number;
  weightP95: number;
}

// WHO Child Growth Standards: BOYS (Male)
export const WHO_CDC_BOYS_REFERENCE_DATA: WHOCDCRow[] = [
  { ageMonths: 0, heightP5: 46.3, heightP50: 49.9, heightP95: 53.4, weightP5: 2.5, weightP50: 3.3, weightP95: 4.3 },
  { ageMonths: 1, heightP5: 51.1, heightP50: 54.7, heightP95: 58.4, weightP5: 3.4, weightP50: 4.5, weightP95: 5.7 },
  { ageMonths: 2, heightP5: 54.7, heightP50: 58.4, heightP95: 62.2, weightP5: 4.3, weightP50: 5.6, weightP95: 7.0 },
  { ageMonths: 3, heightP5: 57.6, heightP50: 61.4, heightP95: 65.3, weightP5: 5.0, weightP50: 6.4, weightP95: 7.9 },
  { ageMonths: 4, heightP5: 60.0, heightP50: 63.9, heightP95: 67.8, weightP5: 5.6, weightP50: 7.0, weightP95: 8.6 },
  { ageMonths: 6, heightP5: 63.6, heightP50: 67.6, heightP95: 71.6, weightP5: 6.4, weightP50: 7.9, weightP95: 9.7 },
  { ageMonths: 9, heightP5: 67.8, heightP50: 72.0, heightP95: 76.2, weightP5: 7.2, weightP50: 8.9, weightP95: 10.9 },
  { ageMonths: 12, heightP5: 71.3, heightP50: 75.7, heightP95: 80.2, weightP5: 7.8, weightP50: 9.6, weightP95: 11.8 },
  { ageMonths: 15, heightP5: 74.4, heightP50: 79.1, heightP95: 83.8, weightP5: 8.4, weightP50: 10.3, weightP95: 12.6 },
  { ageMonths: 18, heightP5: 77.2, heightP50: 82.3, heightP95: 87.3, weightP5: 8.9, weightP50: 10.9, weightP95: 13.5 },
  { ageMonths: 24, heightP5: 82.1, heightP50: 87.8, heightP95: 93.5, weightP5: 9.8, weightP50: 12.2, weightP95: 15.1 },
  { ageMonths: 36, heightP5: 90.0, heightP50: 96.1, heightP95: 102.2, weightP5: 11.4, weightP50: 14.3, weightP95: 18.0 },
  { ageMonths: 48, heightP5: 96.8, heightP50: 103.3, heightP95: 109.8, weightP5: 12.9, weightP50: 16.3, weightP95: 20.8 },
  { ageMonths: 60, heightP5: 102.8, heightP50: 110.0, heightP95: 117.2, weightP5: 14.4, weightP50: 18.3, weightP95: 23.8 },
  { ageMonths: 72, heightP5: 108.5, heightP50: 116.1, heightP95: 123.7, weightP5: 16.0, weightP50: 20.5, weightP95: 27.0 },
  { ageMonths: 84, heightP5: 113.9, heightP50: 122.0, heightP95: 130.1, weightP5: 17.8, weightP50: 23.0, weightP95: 31.0 },
  { ageMonths: 96, heightP5: 119.1, heightP50: 127.7, heightP95: 136.3, weightP5: 19.8, weightP50: 25.8, weightP95: 35.6 },
  { ageMonths: 108, heightP5: 124.2, heightP50: 133.3, heightP95: 142.4, weightP5: 22.0, weightP50: 29.0, weightP95: 40.8 },
  { ageMonths: 120, heightP5: 129.2, heightP50: 138.8, heightP95: 148.4, weightP5: 24.5, weightP50: 32.5, weightP95: 46.8 },
  { ageMonths: 132, heightP5: 134.3, heightP50: 144.3, heightP95: 154.3, weightP5: 27.2, weightP50: 36.5, weightP95: 53.0 },
  { ageMonths: 144, heightP5: 139.5, heightP50: 149.8, heightP95: 160.1, weightP5: 30.2, weightP50: 41.0, weightP95: 59.8 },
  { ageMonths: 156, heightP5: 144.8, heightP50: 155.4, heightP95: 166.0, weightP5: 33.6, weightP50: 46.0, weightP95: 66.5 },
  { ageMonths: 168, heightP5: 150.0, heightP50: 160.8, heightP95: 171.6, weightP5: 37.3, weightP50: 51.0, weightP95: 73.0 },
  { ageMonths: 180, heightP5: 154.8, heightP50: 165.7, heightP95: 176.6, weightP5: 41.2, weightP50: 56.0, weightP95: 79.2 },
  { ageMonths: 192, heightP5: 158.4, heightP50: 169.3, heightP95: 180.2, weightP5: 44.8, weightP50: 60.2, weightP95: 84.2 },
  { ageMonths: 204, heightP5: 160.8, heightP50: 171.6, heightP95: 182.4, weightP5: 47.8, weightP50: 63.5, weightP95: 88.0 },
  { ageMonths: 216, heightP5: 162.1, heightP50: 172.8, heightP95: 183.5, weightP5: 50.0, weightP50: 65.8, weightP95: 90.8 },
  { ageMonths: 240, heightP5: 163.1, heightP50: 173.8, heightP95: 184.5, weightP5: 52.0, weightP50: 68.0, weightP95: 93.2 },
];

// WHO Child Growth Standards: GIRLS (Female)
export const WHO_CDC_GIRLS_REFERENCE_DATA: WHOCDCRow[] = [
  { ageMonths: 0, heightP5: 45.4, heightP50: 49.1, heightP95: 52.8, weightP5: 2.4, weightP50: 3.2, weightP95: 4.2 },
  { ageMonths: 1, heightP5: 49.8, heightP50: 53.7, heightP95: 57.6, weightP5: 3.2, weightP50: 4.2, weightP95: 5.5 },
  { ageMonths: 2, heightP5: 53.0, heightP50: 57.1, heightP95: 61.1, weightP5: 3.9, weightP50: 5.1, weightP95: 6.6 },
  { ageMonths: 3, heightP5: 55.6, heightP50: 59.8, heightP95: 64.0, weightP5: 4.5, weightP50: 5.8, weightP95: 7.5 },
  { ageMonths: 4, heightP5: 57.8, heightP50: 62.1, heightP95: 66.4, weightP5: 5.0, weightP50: 6.4, weightP95: 8.2 },
  { ageMonths: 6, heightP5: 61.2, heightP50: 65.7, heightP95: 70.2, weightP5: 5.7, weightP50: 7.3, weightP95: 9.3 },
  { ageMonths: 9, heightP5: 65.3, heightP50: 70.1, heightP95: 74.8, weightP5: 6.5, weightP50: 8.2, weightP95: 10.5 },
  { ageMonths: 12, heightP5: 68.9, heightP50: 74.0, heightP95: 79.1, weightP5: 7.0, weightP50: 8.9, weightP95: 11.5 },
  { ageMonths: 15, heightP5: 72.0, heightP50: 77.5, heightP95: 83.0, weightP5: 7.6, weightP50: 9.6, weightP95: 12.4 },
  { ageMonths: 18, heightP5: 74.9, heightP50: 80.7, heightP95: 86.5, weightP5: 8.1, weightP50: 10.2, weightP95: 13.2 },
  { ageMonths: 24, heightP5: 80.0, heightP50: 86.4, heightP95: 92.8, weightP5: 9.0, weightP50: 11.5, weightP95: 14.8 },
  { ageMonths: 36, heightP5: 88.2, heightP50: 95.1, heightP95: 102.0, weightP5: 10.8, weightP50: 13.9, weightP95: 18.0 },
  { ageMonths: 48, heightP5: 95.0, heightP50: 102.7, heightP95: 110.4, weightP5: 12.3, weightP50: 16.1, weightP95: 21.2 },
  { ageMonths: 60, heightP5: 101.0, heightP50: 109.4, heightP95: 117.8, weightP5: 13.7, weightP50: 18.2, weightP95: 24.5 },
  { ageMonths: 72, heightP5: 106.8, heightP50: 115.1, heightP95: 123.4, weightP5: 15.3, weightP50: 20.2, weightP95: 28.0 },
  { ageMonths: 84, heightP5: 112.1, heightP50: 120.8, heightP95: 129.5, weightP5: 17.0, weightP50: 22.4, weightP95: 32.2 },
  { ageMonths: 96, heightP5: 117.5, heightP50: 126.6, heightP95: 135.7, weightP5: 18.8, weightP50: 25.0, weightP95: 37.0 },
  { ageMonths: 108, heightP5: 122.8, heightP50: 132.5, heightP95: 142.2, weightP5: 21.0, weightP50: 28.2, weightP95: 42.5 },
  { ageMonths: 120, heightP5: 128.0, heightP50: 138.6, heightP95: 149.2, weightP5: 23.5, weightP50: 31.9, weightP95: 48.6 },
  { ageMonths: 132, heightP5: 133.5, heightP50: 145.0, heightP95: 156.5, weightP5: 26.5, weightP50: 36.2, weightP95: 55.2 },
  { ageMonths: 144, heightP5: 139.2, heightP50: 151.2, heightP95: 163.2, weightP5: 30.0, weightP50: 41.5, weightP95: 62.0 },
  { ageMonths: 156, heightP5: 144.2, heightP50: 156.4, heightP95: 168.6, weightP5: 33.8, weightP50: 46.2, weightP95: 68.2 },
  { ageMonths: 168, heightP5: 148.0, heightP50: 160.4, heightP95: 172.8, weightP5: 37.2, weightP50: 49.2, weightP95: 72.8 },
  { ageMonths: 180, heightP5: 150.5, heightP50: 162.8, heightP95: 175.1, weightP5: 40.0, weightP50: 53.5, weightP95: 76.5 },
  { ageMonths: 192, heightP5: 151.2, heightP50: 163.2, heightP95: 175.2, weightP5: 42.0, weightP50: 55.4, weightP95: 78.5 },
  { ageMonths: 204, heightP5: 151.5, heightP50: 163.5, heightP95: 175.5, weightP5: 43.5, weightP50: 56.5, weightP95: 79.8 },
  { ageMonths: 216, heightP5: 151.8, heightP50: 163.8, heightP95: 175.8, weightP5: 44.5, weightP50: 57.2, weightP95: 80.5 },
  { ageMonths: 240, heightP5: 152.0, heightP50: 164.0, heightP95: 176.0, weightP5: 45.0, weightP50: 57.8, weightP95: 81.2 },
];

export const WHO_CDC_REFERENCE_DATA = WHO_CDC_GIRLS_REFERENCE_DATA; // Fallback alias

/**
 * Conversions
 */
export const cmToInches = (cm: number): number => cm / 2.54;
export const inchesToCm = (inches: number): number => inches * 2.54;
export const kgToLbs = (kg: number): number => kg * 2.20462;
export const lbsToKg = (lbs: number): number => lbs / 2.20462;

/**
 * Formats height in inches according to standard US healthcare/pediatric conventions:
 * - Under 24 inches (2 feet / infant & toddler): measured and formatted in total inches (e.g. 18", 22.5")
 * - 24 inches (2 feet) and above: standard feet and inches format (e.g. 2'0", 2'8", 5'8")
 */
export const formatInchesToUSStandard = (totalInches: number): string => {
  if (totalInches < 24) {
    const rounded = Number(totalInches.toFixed(1));
    return Number.isInteger(rounded) ? `${rounded}"` : `${rounded.toFixed(1)}"`;
  }
  const feet = Math.floor(totalInches / 12);
  const remInches = Number((totalInches % 12).toFixed(1));
  if (remInches >= 11.95) {
    return `${feet + 1}'0"`;
  }
  const formattedInches = Number.isInteger(remInches) ? `${remInches}` : `${remInches.toFixed(1)}`;
  return `${feet}'${formattedInches}"`;
};

export const formatHeight = (
  cm: number,
  unitOrSystem?: HeightUnit | "metric" | "imperial" | string
): string => {
  const isImperial = unitOrSystem === "imperial" || unitOrSystem === "in";
  if (isImperial) {
    const totalInches = cmToInches(cm);
    return formatInchesToUSStandard(totalInches);
  }
  return `${cm.toFixed(1)} cm`;
};

export const formatWeight = (
  kg: number,
  unitOrSystem?: WeightUnit | "metric" | "imperial" | string
): string => {
  const isImperial = unitOrSystem === "imperial" || unitOrSystem === "lbs";
  if (isImperial) {
    return `${kgToLbs(kg).toFixed(1)} lbs`;
  }
  return `${kg.toFixed(1)} kg`;
};


/**
 * Linear interpolation across WHO/CDC percentile table for an exact age in months.
 */
export function getWHOReferenceAtAge(
  ageMonths: number,
  gender: "female" | "male" | string = "female"
): WHOCDCRow {
  const isMale = gender === "male" || gender === "boy";
  const table = isMale ? WHO_CDC_BOYS_REFERENCE_DATA : WHO_CDC_GIRLS_REFERENCE_DATA;
  const clampedAge = Math.max(0, Math.min(240, ageMonths));
  if (clampedAge <= table[0].ageMonths) {
    return table[0];
  }
  const last = table[table.length - 1];
  if (clampedAge >= last.ageMonths) {
    return last;
  }

  for (let i = 0; i < table.length - 1; i++) {
    const cur = table[i];
    const nxt = table[i + 1];
    if (clampedAge >= cur.ageMonths && clampedAge <= nxt.ageMonths) {
      const span = nxt.ageMonths - cur.ageMonths;
      const t = span > 0 ? (clampedAge - cur.ageMonths) / span : 0;
      return {
        ageMonths: clampedAge,
        heightP5: cur.heightP5 + t * (nxt.heightP5 - cur.heightP5),
        heightP50: cur.heightP50 + t * (nxt.heightP50 - cur.heightP50),
        heightP95: cur.heightP95 + t * (nxt.heightP95 - cur.heightP95),
        weightP5: cur.weightP5 + t * (nxt.weightP5 - cur.weightP5),
        weightP50: cur.weightP50 + t * (nxt.weightP50 - cur.weightP50),
        weightP95: cur.weightP95 + t * (nxt.weightP95 - cur.weightP95),
      };
    }
  }

  return last;
}

/**
 * Calculates exact age in decimal months between a birth date and target date/timestamp.
 */
export function getAgeMonths(birthDateStr: string, targetTimestampOrDate: number | string): number {
  const birthTs = new Date(birthDateStr.includes("T") ? birthDateStr : `${birthDateStr}T00:00:00`).getTime();
  const targetTs = typeof targetTimestampOrDate === "number"
    ? targetTimestampOrDate
    : new Date(targetTimestampOrDate.includes("T") ? targetTimestampOrDate : `${targetTimestampOrDate}T00:00:00`).getTime();

  if (isNaN(birthTs) || isNaN(targetTs)) return 0;
  const diffMs = targetTs - birthTs;
// Average month is 30.4375 days = 2629800000 ms
  return diffMs / (30.4375 * 86400 * 1000);
}

/**
 * Calculates exact age in years, months, and days between birth date and target timestamp.
 * Returns formatted string such as "1y 3m 15d", "1m 15d", "3m", or "15d".
 */
export function getDetailedAge(
  birthDateStr: string,
  targetTimestampOrDate: number | string
): {
  years: number;
  months: number;
  days: number;
  formatted: string;
} {
  const birth = new Date(birthDateStr.includes("T") ? birthDateStr : `${birthDateStr}T00:00:00`);
  const targetTs = typeof targetTimestampOrDate === "number"
    ? targetTimestampOrDate
    : new Date(targetTimestampOrDate.includes("T") ? targetTimestampOrDate : `${targetTimestampOrDate}T00:00:00`).getTime();
  const target = new Date(targetTs);

  if (isNaN(birth.getTime()) || isNaN(target.getTime()) || target < birth) {
    return { years: 0, months: 0, days: 0, formatted: "0d" };
  }

  let y = target.getFullYear() - birth.getFullYear();
  let m = target.getMonth() - birth.getMonth();
  let d = target.getDate() - birth.getDate();

  if (d < 0) {
    const prevMonthDays = new Date(target.getFullYear(), target.getMonth(), 0).getDate();
    d += prevMonthDays;
    m -= 1;
  }
  if (m < 0) {
    m += 12;
    y -= 1;
  }

  const parts: string[] = [];
  if (y > 0) parts.push(`${y}y`);
  if (m > 0) parts.push(`${m}m`);
  if (d > 0 || parts.length === 0) parts.push(`${d}d`);

  return {
    years: y,
    months: m,
    days: d,
    formatted: parts.join(" "),
  };
}

/**
 * Parses user age string such as "1m15d", "1m 15d", "3m", "1y 3m", "2y", "45d"
 * into a target timestamp calculated relative to birth date.
 */
export function parseAgeStringToTimestamp(birthDateStr: string, ageStr: string): number | null {
  if (!birthDateStr || !ageStr) return null;
  const birth = new Date(birthDateStr.includes("T") ? birthDateStr : `${birthDateStr}T00:00:00`);
  if (isNaN(birth.getTime())) return null;

  const normalized = ageStr.trim().toLowerCase();
  const yMatch = normalized.match(/(\d+(?:\.\d+)?)\s*y(?:ears?)?/);
  const mMatch = normalized.match(/(\d+(?:\.\d+)?)\s*m(?:onths?|o)?/);
  const dMatch = normalized.match(/(\d+(?:\.\d+)?)\s*d(?:ays?)?/);

  if (!yMatch && !mMatch && !dMatch) {
    const num = parseFloat(normalized);
    if (!isNaN(num) && num >= 0) {
      const target = new Date(birth);
      target.setMonth(target.getMonth() + Math.floor(num));
      target.setDate(target.getDate() + Math.round((num % 1) * 30.4375));
      return target.getTime();
    }
    return null;
  }

  const years = yMatch ? parseFloat(yMatch[1]) : 0;
  const months = mMatch ? parseFloat(mMatch[1]) : 0;
  const days = dMatch ? parseFloat(dMatch[1]) : 0;

  const target = new Date(birth);
  if (years > 0) {
    target.setFullYear(target.getFullYear() + Math.floor(years));
    const extraMonths = (years % 1) * 12;
    target.setMonth(target.getMonth() + Math.floor(extraMonths));
  }
  if (months > 0) {
    target.setMonth(target.getMonth() + Math.floor(months));
    const extraDays = (months % 1) * 30.4375;
    target.setDate(target.getDate() + Math.round(extraDays));
  }
  if (days > 0) {
    target.setDate(target.getDate() + Math.round(days));
  }

  return target.getTime();
}

/**
 * Analyzes the user's provided historical data points, fits them against WHO/CDC growth curves,
 * determines the child's tracking ratio (or percentile), and extrapolates through current date.
 */
export interface ProcessedGrowthTimeline {
  historicalPoints: {
    timestamp: number;
    date: string;
    ageMonths: number;
    detailedAge: string;
    heightCm: number;
    weightKg: number;
    isProjected: boolean;
  }[];
  curvePoints: {
    timestamp: number;
    date: string;
    ageMonths: number;
    detailedAge: string;
    heightCm: number;
    weightKg: number;
    heightP5: number;
    heightP50: number;
    heightP95: number;
    weightP5: number;
    weightP50: number;
    weightP95: number;
    isProjected: boolean;
  }[];
  trackingRatioHeight: number;
  trackingRatioWeight: number;
  minTimestamp: number;
  maxTimestamp: number;
}

export function processAndExtrapolateGrowthData(
  birthDateStr: string,
  userPoints: GrowthDataPoint[],
  currentDateTs: number = Date.now(),
  customRange?: { startTs?: number; endTs?: number },
  gender: "female" | "male" | string = "female"
): ProcessedGrowthTimeline | null {
  const birthTs = new Date(birthDateStr.includes("T") ? birthDateStr : `${birthDateStr}T00:00:00`).getTime();
  if (isNaN(birthTs)) return null;

  // Filter & sort user points by date
  const validPoints = (userPoints || [])
    .filter((p) => p.date && p.heightCm > 0 && p.weightKg > 0)
    .map((p) => {
      const ts = new Date(`${p.date}T00:00:00`).getTime();
      const ageMo = getAgeMonths(birthDateStr, ts);
      return {
        ...p,
        timestamp: ts,
        ageMonths: Math.max(0, ageMo),
      };
    })
    .sort((a, b) => a.timestamp - b.timestamp);

  // Determine child's percentile tracking ratio relative to median WHO/CDC (P50)
  let trackingRatioHeight = 1.0;
  let trackingRatioWeight = 1.0;

  if (validPoints.length > 0) {
    let totalWeightFactor = 0;
    let sumHeightRatio = 0;
    let sumWeightRatio = 0;

    validPoints.forEach((p, idx) => {
      const ref = getWHOReferenceAtAge(p.ageMonths, gender);
      const hRatio = ref.heightP50 > 0 ? p.heightCm / ref.heightP50 : 1.0;
      const wRatio = ref.weightP50 > 0 ? p.weightKg / ref.weightP50 : 1.0;

      // Higher weight for more recent measurements
      const recencyWeight = idx + 1;
      sumHeightRatio += hRatio * recencyWeight;
      sumWeightRatio += wRatio * recencyWeight;
      totalWeightFactor += recencyWeight;
    });

    if (totalWeightFactor > 0) {
      trackingRatioHeight = sumHeightRatio / totalWeightFactor;
      trackingRatioWeight = sumWeightRatio / totalWeightFactor;
    }
  }

  // Determine start & end time of the graph
  let startTs = birthTs;
  let endTs = Math.max(currentDateTs, birthTs + 30 * 86400 * 1000);

  if (customRange?.startTs && !isNaN(customRange.startTs)) {
    startTs = customRange.startTs;
  }
  if (customRange?.endTs && !isNaN(customRange.endTs)) {
    endTs = customRange.endTs;
  }

  // Generate dense curve points for smooth charting across the timeframe
  const curvePoints: ProcessedGrowthTimeline["curvePoints"] = [];
  const totalSpanMs = Math.max(86400000, endTs - startTs);
  const numSteps = Math.min(120, Math.max(30, Math.round(totalSpanMs / (14 * 86400 * 1000)))); // sample every 2-3 weeks
  const stepMs = totalSpanMs / (numSteps - 1);

  const lastUserPoint = validPoints.length > 0 ? validPoints[validPoints.length - 1] : null;

  for (let i = 0; i < numSteps; i++) {
    const ts = startTs + i * stepMs;
    const ageMo = Math.max(0, getAgeMonths(birthDateStr, ts));
    const ref = getWHOReferenceAtAge(ageMo, gender);
    const dStr = new Date(ts).toISOString().slice(0, 10);
    const isProjected = lastUserPoint ? ts > lastUserPoint.timestamp : true;

    let heightVal: number;
    let weightVal: number;

    // If we have actual user points and this timestamp is within their range, interpolate between points
    if (validPoints.length > 0 && ts <= (lastUserPoint?.timestamp || 0)) {
      if (validPoints.length === 1 || ts <= validPoints[0].timestamp) {
        // Before or at first point: scale along WHO percentile matching first point
        const firstP = validPoints[0];
        const firstRef = getWHOReferenceAtAge(firstP.ageMonths, gender);
        const hR = firstRef.heightP50 > 0 ? firstP.heightCm / firstRef.heightP50 : 1;
        const wR = firstRef.weightP50 > 0 ? firstP.weightKg / firstRef.weightP50 : 1;
        heightVal = ref.heightP50 * hR;
        weightVal = ref.weightP50 * wR;
      } else {
        // Interpolate between two surrounding user points
        let pPrev = validPoints[0];
        let pNext = validPoints[validPoints.length - 1];
        for (let j = 0; j < validPoints.length - 1; j++) {
          if (ts >= validPoints[j].timestamp && ts <= validPoints[j + 1].timestamp) {
            pPrev = validPoints[j];
            pNext = validPoints[j + 1];
            break;
          }
        }
        const span = Math.max(1, pNext.timestamp - pPrev.timestamp);
        const frac = (ts - pPrev.timestamp) / span;
        heightVal = pPrev.heightCm + frac * (pNext.heightCm - pPrev.heightCm);
        weightVal = pPrev.weightKg + frac * (pNext.weightKg - pPrev.weightKg);
      }
    } else {
      // Extrapolate forward using the calculated percentile tracking curve!
      heightVal = ref.heightP50 * trackingRatioHeight;
      weightVal = ref.weightP50 * trackingRatioWeight;
    }

    curvePoints.push({
      timestamp: ts,
      date: dStr,
      ageMonths: ageMo,
      detailedAge: getDetailedAge(birthDateStr, ts).formatted,
      heightCm: Number(heightVal.toFixed(1)),
      weightKg: Number(weightVal.toFixed(1)),
      heightP5: ref.heightP5,
      heightP50: ref.heightP50,
      heightP95: ref.heightP95,
      weightP5: ref.weightP5,
      weightP50: ref.weightP50,
      weightP95: ref.weightP95,
      isProjected,
    });
  }

  const historicalPoints = validPoints.map((p) => ({
    timestamp: p.timestamp,
    date: p.date,
    ageMonths: p.ageMonths,
    detailedAge: getDetailedAge(birthDateStr, p.timestamp).formatted,
    heightCm: p.heightCm,
    weightKg: p.weightKg,
    isProjected: false,
  }));

  return {
    historicalPoints,
    curvePoints,
    trackingRatioHeight,
    trackingRatioWeight,
    minTimestamp: startTs,
    maxTimestamp: endTs,
  };
}

/**
 * Given a specific video timestamp, interpolate the exact height and weight for that moment.
 */
export function getInterpolatedMeasurementAtTimestamp(
  birthDateStr: string,
  userPoints: GrowthDataPoint[],
  targetTimestamp: number,
  gender: "female" | "male" | string = "female"
): {
  status: "valid" | "pre-birth" | "out-of-range";
  ageMonths: number;
  heightCm: number;
  weightKg: number;
  percentileHeight: number;
  percentileWeight: number;
} {
  const birthTs = new Date(birthDateStr.includes("T") ? birthDateStr : `${birthDateStr}T00:00:00`).getTime();
  if (isNaN(birthTs) || targetTimestamp < birthTs) {
    return {
      status: "pre-birth",
      ageMonths: 0,
      heightCm: 0,
      weightKg: 0,
      percentileHeight: 50,
      percentileWeight: 50,
    };
  }

  const ageMonths = getAgeMonths(birthDateStr, targetTimestamp);
  const ref = getWHOReferenceAtAge(ageMonths, gender);

  const timeline = processAndExtrapolateGrowthData(birthDateStr, userPoints, targetTimestamp, undefined, gender);
  if (!timeline) {
    return {
      status: "valid",
      ageMonths,
      heightCm: ref.heightP50,
      weightKg: ref.weightP50,
      percentileHeight: 50,
      percentileWeight: 50,
    };
  }

  // Find exact value from timeline curve or user points
  let heightCm = ref.heightP50 * timeline.trackingRatioHeight;
  let weightKg = ref.weightP50 * timeline.trackingRatioWeight;

  const validPoints = (userPoints || [])
    .filter((p) => p.heightCm > 0 && p.weightKg > 0)
    .map((p) => ({ ...p, ts: new Date(`${p.date}T00:00:00`).getTime() }))
    .sort((a, b) => a.ts - b.ts);

  if (validPoints.length > 0 && targetTimestamp <= validPoints[validPoints.length - 1].ts) {
    if (targetTimestamp <= validPoints[0].ts) {
      heightCm = validPoints[0].heightCm;
      weightKg = validPoints[0].weightKg;
    } else {
      for (let i = 0; i < validPoints.length - 1; i++) {
        if (targetTimestamp >= validPoints[i].ts && targetTimestamp <= validPoints[i + 1].ts) {
          const span = validPoints[i + 1].ts - validPoints[i].ts;
          const t = span > 0 ? (targetTimestamp - validPoints[i].ts) / span : 0;
          heightCm = validPoints[i].heightCm + t * (validPoints[i + 1].heightCm - validPoints[i].heightCm);
          weightKg = validPoints[i].weightKg + t * (validPoints[i + 1].weightKg - validPoints[i].weightKg);
          break;
        }
      }
    }
  }

  // Approximate percentile
  const pHeight = Math.round(
    Math.max(1, Math.min(99, 50 + ((heightCm - ref.heightP50) / Math.max(1, (ref.heightP95 - ref.heightP5) / 3.29)) * 34))
  );
  const pWeight = Math.round(
    Math.max(1, Math.min(99, 50 + ((weightKg - ref.weightP50) / Math.max(1, (ref.weightP95 - ref.weightP5) / 3.29)) * 34))
  );

  return {
    status: "valid",
    ageMonths,
    heightCm: Number(heightCm.toFixed(1)),
    weightKg: Number(weightKg.toFixed(1)),
    percentileHeight: pHeight,
    percentileWeight: pWeight,
  };
}

/**
 * CSV / JSON Import & Export functions
 */

export function exportGrowthDataToCsv(
  points: GrowthDataPoint[],
  isTemplate: boolean = false,
  heightUnit: HeightUnit = "in",
  weightUnit: WeightUnit = "lbs"
): void {
  let csvContent: string;
  let filename: string;

  if (isTemplate || !points || points.length === 0) {
    // Generate clean template CSV with clear headers and example data
    csvContent = [
      "# Stitch DVR Growth Tracking Import Template",
      "# Instructions: Fill in Date (YYYY-MM-DD), Height, and Weight.",
      `# Current units: Height in ${heightUnit === "in" ? "inches" : "cm"}, Weight in ${weightUnit === "lbs" ? "lbs" : "kg"}.`,
      "# Heights can be entered in inches or cm (e.g. 30in or 75.5cm). Weights can be in lbs or kg (e.g. 21lbs or 9.5kg).",
      "Date,Height,Weight,Notes",
      heightUnit === "in" && weightUnit === "lbs"
        ? "2022-01-15,29.7,21.6,1 Year checkup\n2022-07-15,32.3,24.7,18 Month pediatrician\n2023-01-15,34.4,27.6,2 Year checkup"
        : "2022-01-15,75.5,9.8,1 Year checkup\n2022-07-15,82.0,11.2,18 Month pediatrician\n2023-01-15,87.5,12.5,2 Year checkup",
    ].join("\n");
    filename = "stitch-growth-tracking-template.csv";
  } else {
    // Export real data points with both canonical metric and converted values for clarity
    const isHeightInches = heightUnit === "in";
    const isWeightLbs = weightUnit === "lbs";
    const header = `Date,Height_${heightUnit},Weight_${weightUnit},Height_cm,Weight_kg,Notes`;
    const rows = points.map((p) => {
      const hDisp = isHeightInches ? cmToInches(p.heightCm).toFixed(1) : p.heightCm.toFixed(1);
      const wDisp = isWeightLbs ? kgToLbs(p.weightKg).toFixed(1) : p.weightKg.toFixed(1);
      return `${p.date},${hDisp},${wDisp},${p.heightCm},${p.weightKg},"${(p.notes || "").replace(/"/g, '""')}"`;
    });
    csvContent = [header, ...rows].join("\n");
    filename = `stitch-growth-tracking-export-${Date.now()}.csv`;
  }

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}


export function parseGrowthDataFromCsv(csvText: string): GrowthDataPoint[] {
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
  if (lines.length < 2) return [];

  const headerLine = lines[0].toLowerCase();
  const headers = headerLine.split(",").map((h) => h.trim().replace(/["']/g, ""));

  let dateIdx = headers.findIndex((h) => h.includes("date"));
  let heightIdx = headers.findIndex((h) => h.includes("height") || h.includes("length") || h.includes("tall"));
  let weightIdx = headers.findIndex((h) => h.includes("weight") || h.includes("mass") || h.includes("wt"));
  let notesIdx = headers.findIndex((h) => h.includes("note") || h.includes("desc"));

  if (dateIdx === -1) dateIdx = 0;
  if (heightIdx === -1) heightIdx = 1;
  if (weightIdx === -1) weightIdx = 2;

  const results: GrowthDataPoint[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    // Simple CSV row parser handling quotes
    const parts: string[] = [];
    let insideQuotes = false;
    let currentPart = "";

    for (let c = 0; c < line.length; c++) {
      const char = line[c];
      if (char === '"') {
        insideQuotes = !insideQuotes;
      } else if (char === "," && !insideQuotes) {
        parts.push(currentPart.trim());
        currentPart = "";
      } else {
        currentPart += char;
      }
    }
    parts.push(currentPart.trim());

    const dateVal = parts[dateIdx]?.replace(/["']/g, "") || "";
    const rawHeight = parts[heightIdx]?.replace(/["']/g, "") || "";
    const rawWeight = parts[weightIdx]?.replace(/["']/g, "") || "";
    const notesVal = notesIdx !== -1 && parts[notesIdx] ? parts[notesIdx].replace(/["']/g, "") : "";

    // Validate date format YYYY-MM-DD
    const dateMatch = dateVal.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (!dateMatch) continue;

    const formattedDate = `${dateMatch[1]}-${String(dateMatch[2]).padStart(2, "0")}-${String(dateMatch[3]).padStart(2, "0")}`;

    // Parse height (support inches vs cm)
    let parsedHeight = parseFloat(rawHeight.replace(/[^0-9.]/g, ""));
    if (rawHeight.toLowerCase().includes("in") || rawHeight.includes('"') || (parsedHeight > 0 && parsedHeight < 40)) {
      // In inches! Convert to cm
      parsedHeight = inchesToCm(parsedHeight);
    }

    // Parse weight (support lbs vs kg)
    let parsedWeight = parseFloat(rawWeight.replace(/[^0-9.]/g, ""));
    if (rawWeight.toLowerCase().includes("lb") || (parsedWeight > 0 && parsedWeight > 70 && parsedHeight < 150)) {
      // In lbs! Convert to kg
      parsedWeight = lbsToKg(parsedWeight);
    }

    if (!isNaN(parsedHeight) && parsedHeight > 0 && !isNaN(parsedWeight) && parsedWeight > 0) {
      results.push({
        id: `gp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        date: formattedDate,
        heightCm: Number(parsedHeight.toFixed(1)),
        weightKg: Number(parsedWeight.toFixed(1)),
        notes: notesVal || undefined,
      });
    }
  }

  return results.sort((a, b) => a.date.localeCompare(b.date));
}

export function parseGrowthDataFromJson(jsonText: string): GrowthDataPoint[] {
  try {
    const parsed = JSON.parse(jsonText);
    const list = Array.isArray(parsed) ? parsed : parsed.data || parsed.points || [];
    if (!Array.isArray(list)) return [];

    return list
      .map((item: any) => {
        const date = item.date || item.Date;
        let height = Number(item.heightCm || item.height || item.Height || 0);
        let weight = Number(item.weightKg || item.weight || item.Weight || 0);

        if (item.unitSystem === "imperial" || item.inInches) {
          height = inchesToCm(height);
          weight = lbsToKg(weight);
        }

        if (date && height > 0 && weight > 0) {
          return {
            id: item.id || `gp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            date: String(date).slice(0, 10),
            heightCm: Number(height.toFixed(1)),
            weightKg: Number(weight.toFixed(1)),
            notes: item.notes || item.note || undefined,
          };
        }
        return null;
      })
      .filter(Boolean) as GrowthDataPoint[];
  } catch {
    return [];
  }
}
