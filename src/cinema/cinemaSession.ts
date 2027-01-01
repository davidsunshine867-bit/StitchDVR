import type { VideoFile } from "../types";
import { safeLocalStorage } from "../utils";

export interface CinemaPlayItem {
  video: VideoFile;
  /** The movie or show. */
  title: string;
  /** Such as "S1 E2 · Pilot"; empty for a movie. */
  detail: string;
}

export interface CinemaPlayRequest {
  /** The one to play, followed by the rest of the show. */
  items: CinemaPlayItem[];
  fromStart?: boolean;
}

export interface CinemaPrefs {
  size: "s" | "m" | "l";
  playFullScreen: boolean;
  playNextEpisode: boolean;
  hideWatched: boolean;
  /** Reads the places and dates of the whole album when Cinema opens, for the vacations. */
  loadEntireAlbum: boolean;
  loadVideos: boolean;
  loadPhotos: boolean;
  showSort: CinemaSort;
  movieSort: CinemaSort;
}

export type CinemaSort = "title" | "added" | "watched" | "year";

const PREFS_KEY = "stitch_dvr_cinema_prefs";
const DEFAULT_PREFS: CinemaPrefs = {
  size: "m",
  playFullScreen: true,
  playNextEpisode: true,
  hideWatched: false,
  loadEntireAlbum: false,
  loadVideos: true,
  loadPhotos: false,
  showSort: "title",
  movieSort: "title",
};

export function loadCinemaPrefs(): CinemaPrefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(safeLocalStorage.getItem(PREFS_KEY) || "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}

export const saveCinemaPrefs = (prefs: CinemaPrefs) =>
  safeLocalStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

export const RESTORE_BIG_EVENT = "stitch-cinema-restore-big";

let isBig = false;
let shouldRestoreBig = false;

/** Whether the Cinema view covers the whole window. */
export const isCinemaBig = () => isBig;
export const setCinemaBig = (next: boolean) => {
  isBig = next;
};

/** After a restart: the Cinema view covers the window again as soon as it is shown. */
export const restoreCinemaBig = () => {
  shouldRestoreBig = true;
  // It may be on screen already.
  window.dispatchEvent(new Event(RESTORE_BIG_EVENT));
};
export const takeRestoreCinemaBig = () => {
  const should = shouldRestoreBig;
  shouldRestoreBig = false;
  return should;
};

/** Asks the player to leave full screen; the window itself stays full screen when asked to. */
export const LEAVE_FULLSCREEN_EVENT = "stitch-leave-player-fullscreen";
