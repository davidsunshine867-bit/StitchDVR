import type { VideoFile } from "../types";
import { safeLocalStorage } from "../utils";
import { getWatchProgress, resumeKey } from "../resumePlayback";
import type { CinemaEpisode, CinemaLibrary, CinemaMovie, CinemaShow } from "./cinemaLibrary";

/**
 * Remembers which episodes and movies an album already had, to tell which ones are new. The first
 * time an album is opened in Cinema, everything in it counts as known.
 */

const PREFIX = "stitch_dvr_cinema_known_";
/** So many at once are an album that was read for the first time, not new arrivals. */
const MAX_AT_ONCE = 300;
const NEW_FOR_MS = 14 * 24 * 60 * 60 * 1000;

interface Known {
  /** Short marks of all known files. */
  all: Set<string>;
  /** When each new one was first seen. */
  arrived: Record<string, number>;
}

/** A short mark instead of the whole name, because an album can have thousands of episodes. */
function markOf(video: VideoFile): string {
  const text = resumeKey(video) ?? video.name;
  let a = 0x811c9dc5;
  let b = 0x1505;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = (Math.imul(b, 33) ^ code) | 0;
  }
  return (a >>> 0).toString(36) + (b & 0xffff).toString(36);
}

function load(albumId: string): Known | null {
  try {
    const saved = JSON.parse(safeLocalStorage.getItem(PREFIX + albumId) || "null");
    if (saved && typeof saved.all === "string") {
      return { all: new Set(saved.all.split(" ").filter(Boolean)), arrived: saved.arrived || {} };
    }
  } catch {
    // Damaged: start again with everything known.
  }
  return null;
}

const save = (albumId: string, known: Known) =>
  safeLocalStorage.setItem(
    PREFIX + albumId,
    JSON.stringify({ all: [...known.all].join(" "), arrived: known.arrived }),
  );

export interface NewArrivals {
  shows: { show: CinemaShow; episodes: CinemaEpisode[]; arrivedMs: number }[];
  movies: { movie: CinemaMovie; arrivedMs: number }[];
}

export const NO_ARRIVALS: NewArrivals = { shows: [], movies: [] };

/** `isComplete`: the library holds the whole album, not just the part that was loaded first. */
export function updateArrivals(
  albumId: string,
  library: CinemaLibrary,
  isComplete: boolean,
  now = Date.now(),
): NewArrivals {
  const known = load(albumId);
  if (!known && (!isComplete || library.total === 0)) return NO_ARRIVALS;
  const next: Known = known ?? { all: new Set(), arrived: {} };
  let hasChanged = !known;
  const all = [...library.shows.flatMap((show) => show.episodes), ...library.movies];
  const isBulk = all.reduce((n, { video }) => n + (next.all.has(markOf(video)) ? 0 : 1), 0) > MAX_AT_ONCE;
  const isNew = (video: VideoFile, isSure: boolean): number => {
    const mark = markOf(video);
    if (!next.all.has(mark)) {
      next.all.add(mark);
      hasChanged = true;
      // A film that is only recognized by its length was in the album before that was read.
      if (known && isSure && !isBulk) next.arrived[mark] = now;
    }
    const at = next.arrived[mark];
    if (!at) return 0;
    if (now - at < NEW_FOR_MS && getWatchProgress(video).lastWatchedMs === 0) return at;
    delete next.arrived[mark];
    hasChanged = true;
    return 0;
  };

  const arrivals: NewArrivals = { shows: [], movies: [] };
  for (const show of library.shows) {
    let arrivedMs = 0;
    const episodes = show.episodes.filter((e) => {
      const at = isNew(e.video, true);
      arrivedMs = Math.max(arrivedMs, at);
      return at > 0;
    });
    if (episodes.length > 0) arrivals.shows.push({ show, episodes, arrivedMs });
  }
  for (const movie of library.movies) {
    const arrivedMs = isNew(movie.video, movie.isSure);
    if (arrivedMs > 0) arrivals.movies.push({ movie, arrivedMs });
  }
  arrivals.shows.sort((a, b) => b.arrivedMs - a.arrivedMs);
  arrivals.movies.sort((a, b) => b.arrivedMs - a.arrivedMs);
  if (hasChanged) save(albumId, next);
  return arrivals;
}

/** The user has seen what is new. */
export function dismissArrivals(albumId: string, videos?: VideoFile[]): void {
  const known = load(albumId);
  if (!known) return;
  if (videos) videos.forEach((video) => delete known.arrived[markOf(video)]);
  else known.arrived = {};
  save(albumId, known);
}
