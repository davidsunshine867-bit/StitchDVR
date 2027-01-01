import type { CachedAlbumMediaEntry } from "./albumMediaCache";
import type { WindowLayoutPreset } from "./multiscreen/multiScreenTypes";
import { PlayerUiStateSnapshot } from "./types";
import { DaypartFilter, safeLocalStorage } from "./utils";

export const LAST_STATE_CONFIG_STORAGE_KEY = "stitch_dvr_last_state_config_v1";
export const LAST_STATE_SNAPSHOT_STORAGE_KEY = "stitch_dvr_last_state_snapshot_v1";
export const LAST_STATE_CONFIG_EVENT = "stitch-last-state-config-changed";
export const ALBUM_LAST_STATE_STORAGE_KEY = "stitch_dvr_album_last_states_v1";
const MAX_SAVED_ALBUM_STATES = 500;

/** What Cinema was playing: this item and the ones that follow it. */
export interface SavedCinemaPlay {
  items: { id: string; name: string; title: string; detail: string }[];
  hasEnded: boolean;
  wasWindowFullscreen: boolean;
}

/** The same, with files that are not in the open album, so they are kept whole. */
export interface SavedCinemaGroup {
  /** A vacation: all of its files are kept on their own, and `items` only has the ones around here. */
  tripItemId?: string | null;
  items: { file: CachedAlbumMediaEntry; title: string; detail: string }[];
  offsetSec: number;
  wasPlaying: boolean;
  hasEnded: boolean;
  wasWindowFullscreen: boolean;
}

export interface AlbumLastWatchedState {
  albumId: string;
  albumName?: string | null;
  timestampMs: number;
  activeVideoId: string | null;
  activeVideoName: string | null;
  offsetSec: number;
  savedAt: number;
  cinema?: SavedCinemaPlay | null;
}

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
  viewMode: "player" | "list" | "thumbnails" | "albums" | "settings" | "sessions" | "map" | "remix" | "cinema";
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
  isAppFullscreen?: boolean;
  /** The player covered the whole window. */
  isPlayerFullWindow?: boolean;
  /** The Cinema view covered the whole window. */
  isCinemaBig?: boolean;
  cinema?: SavedCinemaPlay | null;
  cinemaGroup?: SavedCinemaGroup | null;
  /** Where every window was. */
  windowLayout?: SavedWindowLayout | null;
}

export interface SavedWindowLayout {
  mainWindow: WindowLayoutPreset["mainWindow"] | null;
  panels: WindowLayoutPreset["panels"];
  /** The separate window with the captions, when it was open. */
  captions: { x: number; y: number; width: number; height: number; alwaysOnTop: boolean } | null;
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

export function getAllAlbumLastWatchedStates(): Record<string, AlbumLastWatchedState> {
  try {
    const raw = safeLocalStorage.getItem(ALBUM_LAST_STATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, AlbumLastWatchedState> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (!val || typeof val !== "object") continue;
      const entry = val as Partial<AlbumLastWatchedState>;
      const albumId = typeof entry.albumId === "string" && entry.albumId.trim() ? entry.albumId : key;
      const timestampMs =
        typeof entry.timestampMs === "number" && Number.isFinite(entry.timestampMs)
          ? entry.timestampMs
          : 0;
      const offsetSec =
        typeof entry.offsetSec === "number" && Number.isFinite(entry.offsetSec)
          ? Math.max(0, entry.offsetSec)
          : 0;
      result[albumId] = {
        albumId,
        albumName: typeof entry.albumName === "string" ? entry.albumName : null,
        timestampMs,
        activeVideoId: typeof entry.activeVideoId === "string" ? entry.activeVideoId : null,
        activeVideoName: typeof entry.activeVideoName === "string" ? entry.activeVideoName : null,
        offsetSec,
        savedAt:
          typeof entry.savedAt === "number" && Number.isFinite(entry.savedAt) ? entry.savedAt : 0,
        cinema: Array.isArray(entry.cinema?.items) ? entry.cinema : null,
      };
    }
    return result;
  } catch {
    return {};
  }
}

export function getAlbumLastWatchedState(albumId: string | null | undefined): AlbumLastWatchedState | null {
  if (!albumId) return null;
  const all = getAllAlbumLastWatchedStates();
  return all[albumId] || null;
}

export function saveAlbumLastWatchedState(state: AlbumLastWatchedState): void {
  if (!state || !state.albumId) return;
  try {
    const all = getAllAlbumLastWatchedStates();
    all[state.albumId] = {
      albumId: state.albumId,
      albumName: state.albumName ?? all[state.albumId]?.albumName ?? null,
      timestampMs: Number.isFinite(state.timestampMs) ? state.timestampMs : 0,
      activeVideoId: state.activeVideoId || null,
      activeVideoName: state.activeVideoName || null,
      offsetSec:
        typeof state.offsetSec === "number" && Number.isFinite(state.offsetSec)
          ? Math.max(0, state.offsetSec)
          : 0,
      savedAt: Number.isFinite(state.savedAt) ? state.savedAt : Date.now(),
      cinema: state.cinema ?? null,
    };

    const entries = Object.values(all);
    if (entries.length > MAX_SAVED_ALBUM_STATES) {
      entries.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
      const trimmed: Record<string, AlbumLastWatchedState> = {};
      for (const item of entries.slice(0, MAX_SAVED_ALBUM_STATES)) {
        trimmed[item.albumId] = item;
      }
      safeLocalStorage.setItem(ALBUM_LAST_STATE_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }

    safeLocalStorage.setItem(ALBUM_LAST_STATE_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota errors
  }
}

export function removeAlbumLastWatchedState(albumId: string | null | undefined): void {
  if (!albumId) return;
  try {
    const all = getAllAlbumLastWatchedStates();
    if (!(albumId in all)) return;
    delete all[albumId];
    safeLocalStorage.setItem(ALBUM_LAST_STATE_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore
  }
}
