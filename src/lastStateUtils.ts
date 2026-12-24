import { PlayerUiStateSnapshot } from "./types";
import { DaypartFilter, safeLocalStorage } from "./utils";

export const LAST_STATE_CONFIG_STORAGE_KEY = "stitch_dvr_last_state_config_v1";
export const LAST_STATE_SNAPSHOT_STORAGE_KEY = "stitch_dvr_last_state_snapshot_v1";
export const LAST_STATE_CONFIG_EVENT = "stitch-last-state-config-changed";

export interface LastStateConfig {
  /** Reload the album that was open when the program closed */
  reloadLastAlbum: boolean;
  /** Automatically start playing again if the player was playing when closed */
  autoResumePlaying: boolean;
  /** When auto-play is disabled (or unavailable), jump paused back to the previous timeline/video spot */
  jumpToLastLocation: boolean;
  /** Restore full workspace view, panels, zoom/pan/crop, scrub bar layout, filters & volume */
  restoreFullWorkspaceState: boolean;
}

export const DEFAULT_LAST_STATE_CONFIG: LastStateConfig = {
  reloadLastAlbum: true,
  autoResumePlaying: true,
  jumpToLastLocation: true,
  restoreFullWorkspaceState: true,
};

export interface LastStateSnapshot {
  version: number;
  savedAt: number;
  viewMode: "player" | "list" | "thumbnails" | "albums" | "settings" | "sessions" | "map" | "remix";
  isFlagsOpen: boolean;
  isSessionsOpen: boolean;
  isBookmarksOpen?: boolean;
  albumId: string | null;
  albumName?: string | null;
  timeRange: { start: number; end: number } | null;
  timestampMs: number | null;
  activeVideoId: string | null;
  activeVideoName: string | null;
  offsetSec: number;
  wasPlaying: boolean;
  volume: number;
  daypartFilter: DaypartFilter;
  isTimelineFiltered: boolean;
  folderFilterContext: string | null;
  playerUi: PlayerUiStateSnapshot;
}

export function getLastStateConfig(): LastStateConfig {
  try {
    const raw = safeLocalStorage.getItem(LAST_STATE_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LAST_STATE_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      reloadLastAlbum:
        typeof parsed.reloadLastAlbum === "boolean"
          ? parsed.reloadLastAlbum
          : DEFAULT_LAST_STATE_CONFIG.reloadLastAlbum,
      autoResumePlaying:
        typeof parsed.autoResumePlaying === "boolean"
          ? parsed.autoResumePlaying
          : DEFAULT_LAST_STATE_CONFIG.autoResumePlaying,
      jumpToLastLocation:
        typeof parsed.jumpToLastLocation === "boolean"
          ? parsed.jumpToLastLocation
          : DEFAULT_LAST_STATE_CONFIG.jumpToLastLocation,
      restoreFullWorkspaceState:
        typeof parsed.restoreFullWorkspaceState === "boolean"
          ? parsed.restoreFullWorkspaceState
          : DEFAULT_LAST_STATE_CONFIG.restoreFullWorkspaceState,
    };
  } catch {
    return { ...DEFAULT_LAST_STATE_CONFIG };
  }
}

export function saveLastStateConfig(next: LastStateConfig): LastStateConfig {
  const sanitized: LastStateConfig = {
    reloadLastAlbum: Boolean(next.reloadLastAlbum),
    autoResumePlaying: Boolean(next.autoResumePlaying),
    jumpToLastLocation: Boolean(next.jumpToLastLocation),
    restoreFullWorkspaceState: Boolean(next.restoreFullWorkspaceState),
  };
  try {
    safeLocalStorage.setItem(LAST_STATE_CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
    window.dispatchEvent(new CustomEvent(LAST_STATE_CONFIG_EVENT, { detail: sanitized }));
  } catch {
    // Ignore quota errors
  }
  return sanitized;
}

export function isAnyLastStateOptionEnabled(cfg: LastStateConfig): boolean {
  return Boolean(
    cfg.reloadLastAlbum ||
      cfg.autoResumePlaying ||
      cfg.jumpToLastLocation ||
      cfg.restoreFullWorkspaceState
  );
}

export function getLastStateSnapshot(): LastStateSnapshot | null {
  try {
    const raw = safeLocalStorage.getItem(LAST_STATE_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as LastStateSnapshot;
  } catch {
    return null;
  }
}

export function saveLastStateSnapshot(snapshot: LastStateSnapshot): void {
  try {
    safeLocalStorage.setItem(LAST_STATE_SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore quota errors
  }
}

export function clearLastStateSnapshot(): void {
  try {
    safeLocalStorage.removeItem(LAST_STATE_SNAPSHOT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
