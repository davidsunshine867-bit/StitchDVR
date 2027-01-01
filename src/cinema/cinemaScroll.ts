import { useSyncExternalStore } from "react";
import { safeLocalStorage } from "../utils";

/** How the scroll arrows of Cinema move. Changed in Settings, "Cinema Scrolling Adjustments". */
export interface CinemaScrollSettings {
  /** Screens per second once it is up to speed. */
  topSpeed: number;
  /** Seconds from standing still to the top speed. */
  speedUpSec: number;
  /** 1 speeds up evenly; higher stays slow for longer. */
  softness: number;
  /** Seconds a click takes to turn the page. */
  pageSec: number;
  /** Seconds the new page stands still before it starts to move again. */
  restSec: number;
}

export const DEFAULT_CINEMA_SCROLL: CinemaScrollSettings = {
  topSpeed: 0.8,
  speedUpSec: 5,
  softness: 1.5,
  pageSec: 0.45,
  restSec: 0.8,
};

const KEY = "stitch_dvr_cinema_scrolling";
const read = (): CinemaScrollSettings => {
  try {
    return { ...DEFAULT_CINEMA_SCROLL, ...JSON.parse(safeLocalStorage.getItem(KEY) || "{}") };
  } catch {
    return DEFAULT_CINEMA_SCROLL;
  }
};

let settings = read();
const listeners = new Set<() => void>();

export const getCinemaScroll = () => settings;
export function changeCinemaScroll(change: Partial<CinemaScrollSettings>): void {
  settings = { ...settings, ...change };
  safeLocalStorage.setItem(KEY, JSON.stringify(settings));
  listeners.forEach((listener) => listener());
}
export const useCinemaScroll = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => settings,
  );
