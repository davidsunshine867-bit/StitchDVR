import { safeLocalStorage } from "./utils";

export const FS_MOUSE_SETTINGS_STORAGE_KEY = "stitch_dvr_fs_mouse_buffer_v1";
export const FS_MOUSE_SETTINGS_EVENT = "stitch-fs-mouse-buffer-changed";

export interface FullscreenMouseBufferSettings {
  /** Minimum pointer travel in pixels required to unhide controls and cursor in full screen mode */
  unhideDistancePx: number;
  /** Minimum continuous pointer movement duration (ms) required to unhide controls and cursor */
  unhideDurationMs: number;
  /** Pointer travel inside this radius (px) is ignored so vibrations do not prevent auto-hiding */
  hideDistancePx: number;
  /** Delay (ms) without exceeding hideDistancePx before hiding controls and cursor */
  hideDurationMs: number;
}

export const DEFAULT_FS_MOUSE_BUFFER_SETTINGS: FullscreenMouseBufferSettings = {
  unhideDistancePx: 150,
  unhideDurationMs: 750,
  hideDistancePx: 150,
  hideDurationMs: 750,
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function sanitizeFullscreenMouseBufferSettings(
  input: Partial<FullscreenMouseBufferSettings> | null | undefined,
): FullscreenMouseBufferSettings {
  const d = DEFAULT_FS_MOUSE_BUFFER_SETTINGS;
  if (!input || typeof input !== "object") return { ...d };
  return {
    unhideDistancePx: clampInt(input.unhideDistancePx, d.unhideDistancePx, 0, 1200),
    unhideDurationMs: clampInt(input.unhideDurationMs, d.unhideDurationMs, 0, 5000),
    hideDistancePx: clampInt(input.hideDistancePx, d.hideDistancePx, 0, 1200),
    hideDurationMs: clampInt(input.hideDurationMs, d.hideDurationMs, 0, 15000),
  };
}

export function getFullscreenMouseBufferSettings(): FullscreenMouseBufferSettings {
  try {
    const raw = safeLocalStorage.getItem(FS_MOUSE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FS_MOUSE_BUFFER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<FullscreenMouseBufferSettings>;
    return sanitizeFullscreenMouseBufferSettings(parsed);
  } catch {
    return { ...DEFAULT_FS_MOUSE_BUFFER_SETTINGS };
  }
}

export function saveFullscreenMouseBufferSettings(
  next: Partial<FullscreenMouseBufferSettings>,
): FullscreenMouseBufferSettings {
  const current = getFullscreenMouseBufferSettings();
  const sanitized = sanitizeFullscreenMouseBufferSettings({ ...current, ...next });
  try {
    safeLocalStorage.setItem(FS_MOUSE_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(FS_MOUSE_SETTINGS_EVENT, { detail: sanitized }));
    }
  } catch {
    // Ignore event errors
  }
  return sanitized;
}

export function resetFullscreenMouseBufferSettings(): FullscreenMouseBufferSettings {
  return saveFullscreenMouseBufferSettings({ ...DEFAULT_FS_MOUSE_BUFFER_SETTINGS });
}

export type FullscreenMouseMoveAction = "unhide" | "keep-visible" | "ignore";

interface Point2D {
  x: number;
  y: number;
}

/**
 * Stateful buffer tracker shared across all full screen modes (player and map).
 * Rejects small vibrations within the configured pixel radius and requires
 * sustained movement past the unhide pixel and duration thresholds to reveal UI.
 */
export class FullscreenMouseBufferTracker {
  private unhideAnchor: Point2D | null = null;
  private unhideStartMs = 0;
  private unhideLastMoveMs = 0;
  private unhideMaxDist = 0;
  private hideAnchor: Point2D | null = null;

  public reset(): void {
    this.unhideAnchor = null;
    this.unhideStartMs = 0;
    this.unhideLastMoveMs = 0;
    this.unhideMaxDist = 0;
    this.hideAnchor = null;
  }

  public syncAnchorWhenVisible(x: number, y: number): void {
    this.unhideAnchor = null;
    this.unhideMaxDist = 0;
    this.hideAnchor = { x, y };
  }

  public onPointerMove(
    x: number,
    y: number,
    isCurrentlyVisible: boolean,
    settings: FullscreenMouseBufferSettings,
    nowMs: number = typeof performance !== "undefined" ? performance.now() : Date.now(),
  ): FullscreenMouseMoveAction {
    if (isCurrentlyVisible) {
      this.unhideAnchor = null;
      this.unhideMaxDist = 0;

      if (!this.hideAnchor) {
        this.hideAnchor = { x, y };
        return "ignore";
      }

      const dist = Math.hypot(x - this.hideAnchor.x, y - this.hideAnchor.y);
      if (dist > settings.hideDistancePx) {
        this.hideAnchor = { x, y };
        return "keep-visible";
      }
      return "ignore";
    }

    // Currently hidden: require BOTH travel > unhideDistancePx AND duration >= unhideDurationMs
    this.hideAnchor = null;

    if (settings.unhideDistancePx <= 0 && settings.unhideDurationMs <= 0) {
      this.hideAnchor = { x, y };
      return "unhide";
    }

    const gapResetMs = 450;
    if (!this.unhideAnchor || nowMs - this.unhideLastMoveMs > gapResetMs) {
      this.unhideAnchor = { x, y };
      this.unhideStartMs = nowMs;
      this.unhideLastMoveMs = nowMs;
      this.unhideMaxDist = 0;
      return "ignore";
    }

    this.unhideLastMoveMs = nowMs;
    const dist = Math.hypot(x - this.unhideAnchor.x, y - this.unhideAnchor.y);
    if (dist > this.unhideMaxDist) {
      this.unhideMaxDist = dist;
    }

    const elapsedMs = nowMs - this.unhideStartMs;
    const passedDist = this.unhideMaxDist > settings.unhideDistancePx;
    const passedTime = elapsedMs >= settings.unhideDurationMs;

    if (passedDist && passedTime) {
      this.unhideAnchor = null;
      this.unhideMaxDist = 0;
      this.hideAnchor = { x, y };
      return "unhide";
    }

    return "ignore";
  }
}
