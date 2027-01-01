import { useEffect, useState } from "react";
import { safeLocalStorage } from "./utils";

const STORAGE_KEY = "stitch_dvr_scrub_picture_quality";
const CHANGED_EVENT = "stitch-scrub-picture-quality-changed";

/** 0 shows a picture as early as possible, 100 only sharp ones. */
export const DEFAULT_SCRUB_QUALITY = 0;

let cached: number | null = null;

export const getScrubQuality = (): number => {
  if (cached === null) {
    const saved = Number(safeLocalStorage.getItem(STORAGE_KEY) ?? DEFAULT_SCRUB_QUALITY);
    cached = Number.isFinite(saved) ? Math.min(100, Math.max(0, saved)) : DEFAULT_SCRUB_QUALITY;
  }
  return cached;
};

export const saveScrubQuality = (quality: number): void => {
  cached = Math.min(100, Math.max(0, Math.round(quality)));
  safeLocalStorage.setItem(STORAGE_KEY, String(cached));
  window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
};

export const useScrubQuality = (): number => {
  const [quality, setQuality] = useState(getScrubQuality);
  useEffect(() => {
    const sync = () => setQuality(getScrubQuality());
    window.addEventListener(CHANGED_EVENT, sync);
    return () => window.removeEventListener(CHANGED_EVENT, sync);
  }, []);
  return quality;
};

export interface ScrubTiming {
  /** How long the last picture stays before a small stand-in of the new clip replaces it. */
  standInDelayMs: number;
  /** A sharp picture further behind the pointer than this is given up for the newest place. */
  maxLagMs: number;
  /** The picture after that gets this long, or on a slow drive no picture would ever appear. */
  maxJumpLagMs: number;
}

export const getScrubTiming = (quality: number): ScrubTiming => ({
  standInDelayMs: quality >= 100 ? Infinity : quality * 10,
  maxLagMs: 500 + quality * 10,
  maxJumpLagMs: 1500 + quality * 15,
});
