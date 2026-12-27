import { useSyncExternalStore } from "react";
import { safeLocalStorage } from "../utils";

/**
 * Shared size multiplier for the thumbnail cards on the World Map (2D map + 3D globe).
 * Kept outside React state so wheel/drag resizing only redraws the map canvas
 * instead of re-rendering the whole World Map view on every tick.
 */
const STORAGE_KEY = "stitch_dvr_map_thumb_scale_v1";
export const MIN_MAP_THUMB_SCALE = 0.6;
export const MAX_MAP_THUMB_SCALE = 4;
const LOG_RANGE = Math.log(MAX_MAP_THUMB_SCALE / MIN_MAP_THUMB_SCALE);

/** Consecutive wheel ticks closer together than this belong to one gesture. */
export const WHEEL_GESTURE_IDLE_MS = 350;

const clampScale = (v: number) => Math.max(MIN_MAP_THUMB_SCALE, Math.min(MAX_MAP_THUMB_SCALE, v));

function loadScale(): number {
  const raw = Number(safeLocalStorage.getItem(STORAGE_KEY));
  return Number.isFinite(raw) && raw > 0 ? clampScale(raw) : 1;
}

let currentScale = loadScale();
let saveTimer: number | null = null;
const listeners = new Set<() => void>();

export function getMapThumbScale(): number {
  return currentScale;
}

export function setMapThumbScale(next: number): void {
  if (!Number.isFinite(next)) return;
  const clamped = clampScale(next);
  if (clamped === currentScale) return;
  currentScale = clamped;
  listeners.forEach((fn) => fn());
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    safeLocalStorage.setItem(STORAGE_KEY, currentScale.toFixed(3));
  }, 200);
}

export function subscribeMapThumbScale(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useMapThumbScale(): number {
  return useSyncExternalStore(subscribeMapThumbScale, getMapThumbScale);
}

/** Slider position (0 = smallest, 1 = largest); logarithmic so each step feels equally big. */
export function mapThumbScaleToFraction(scale: number): number {
  return Math.log(clampScale(scale) / MIN_MAP_THUMB_SCALE) / LOG_RANGE;
}

export function mapThumbFractionToScale(fraction: number): number {
  return MIN_MAP_THUMB_SCALE * Math.exp(Math.max(0, Math.min(1, fraction)) * LOG_RANGE);
}

/** Wheel up = bigger thumbnails, wheel down = smaller. */
export function nudgeMapThumbScaleByWheel(e: { deltaY: number; deltaMode: number }): void {
  const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY;
  const delta = Math.max(-240, Math.min(240, px));
  setMapThumbScale(currentScale * Math.exp(-delta * 0.0012));
}
