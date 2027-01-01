import type { VideoFile } from "../types";
import { isPhoto, safeLocalStorage } from "../utils";
import { getWatchProgress, resumeKey, type WatchProgress } from "../resumePlayback";
import { getTripProgress, type CinemaTrip, type TripItem } from "./vacations";
import { loadKnownTitles } from "./knownTitles";
import { readMediaName, readQuality, type NamedMedia } from "./mediaNames";

/** The TV shows and movies of an album, as the Cinema view lists them. */

export interface CinemaEpisode {
  video: VideoFile;
  show: CinemaShow;
  season: number;
  episode: number | null;
  lastEpisode: number | null;
  title: string;
}

export interface CinemaShow {
  id: string;
  title: string;
  year: number | null;
  /** In watching order, with the specials last. */
  episodes: CinemaEpisode[];
  seasons: number[];
  addedMs: number;
  /** Folders that can hold a poster of the whole show. */
  folders: string[];
}

export interface CinemaMovie {
  id: string;
  title: string;
  year: number | null;
  quality: string;
  video: VideoFile;
  addedMs: number;
  isSure: boolean;
  folders: string[];
}

export interface CinemaLibrary {
  /** All files that were looked at, also those that are not listed. */
  total: number;
  shows: CinemaShow[];
  movies: CinemaMovie[];
  others: VideoFile[];
  photos: VideoFile[];
}

export const EMPTY_LIBRARY: CinemaLibrary = { total: 0, shows: [], movies: [], others: [], photos: [] };
export const SPECIALS = 0;

export const videoPath = (video: VideoFile): string =>
  video.absolutePath ||
  (video.file as any)?.__tauriPath ||
  video.relativePath ||
  video.file?.webkitRelativePath ||
  video.name;

const folderOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"), 0));

/** The length as read from the file, by the player or the album; 0 while it is only a guess. */
export const knownDuration = (video: VideoFile, progress?: WatchProgress): number =>
  progress?.duration || (video.refined ? video.duration || 0 : 0);

// ----- What the user said a video is, when the names say something else -----

export type CinemaKind = "movie" | "other";
const KINDS_KEY = "stitch_dvr_cinema_kinds";
let kinds: Record<string, CinemaKind> | null = null;

function loadKinds(): Record<string, CinemaKind> {
  if (kinds) return kinds;
  try {
    kinds = JSON.parse(safeLocalStorage.getItem(KINDS_KEY) || "{}") || {};
  } catch {
    kinds = {};
  }
  return kinds!;
}

export function setCinemaKind(videos: VideoFile[], kind: CinemaKind): void {
  const all = loadKinds();
  for (const video of videos) {
    const key = resumeKey(video);
    if (key) all[key] = kind;
  }
  safeLocalStorage.setItem(KINDS_KEY, JSON.stringify(all));
  read.clear();
}

// ----- Building the library -----

/** What the name of each file said, so that a change in the album only costs the changed files. */
let read = new Map<string, NamedMedia>();

function readVideo(video: VideoFile, kept: Map<string, NamedMedia>): NamedMedia {
  const path = videoPath(video);
  const durationSec = knownDuration(video);
  const key = `${path}|${Math.round(durationSec / 60)}`;
  let media = read.get(key);
  if (!media) {
    media = readMediaName(path, { sizeBytes: video.size || 0, durationSec });
    const chosen = loadKinds()[resumeKey(video) ?? ""];
    if (chosen === "other") media = { kind: "other" };
    else if (chosen === "movie" && media.kind !== "movie") {
      media = {
        kind: "movie",
        title: video.name.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[._]+/g, " ").trim(),
        year: null,
        isSure: true,
      };
    }
  }
  kept.set(key, media);
  return media;
}

const titleKey = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** "The Office" is listed under O. */
export const compareTitles = (a: string, b: string) =>
  byName.compare(a.replace(/^(?:the|a|an) /i, ""), b.replace(/^(?:the|a|an) /i, ""));

const seasonOrder = (season: number) => (season === SPECIALS ? Infinity : season);

type FoundEpisode = Extract<NamedMedia, { kind: "episode" }> & { video: VideoFile };

function buildShow(id: string, found: FoundEpisode[]): CinemaShow {
  // The spelling most of the files use.
  const spellings = new Map<string, number>();
  for (const { show } of found) spellings.set(show, (spellings.get(show) ?? 0) + 1);
  const title = [...spellings].sort((a, b) => b[1] - a[1])[0][0];
  const show: CinemaShow = {
    id,
    title,
    year: found.find((e) => e.year)?.year ?? null,
    episodes: [],
    seasons: [],
    addedMs: 0,
    folders: [],
  };

  const byNumber = new Map<string, CinemaEpisode>();
  for (const e of found) {
    const season = e.season ?? 1;
    const number = e.episode === null ? `f:${e.video.name}` : String(e.episode);
    const same = byNumber.get(`${season}|${number}`);
    // Two copies of an episode count as one: the better picture, or the larger file.
    if (same && (same.video.size || 0) >= (e.video.size || 0)) continue;
    byNumber.set(`${season}|${number}`, {
      video: e.video,
      show,
      season,
      episode: e.episode,
      lastEpisode: e.lastEpisode,
      title: e.title || (e.episode === null ? e.video.name.replace(/\.[a-z0-9]{2,4}$/i, "") : ""),
    });
  }
  show.episodes = [...byNumber.values()].sort(
    (a, b) =>
      seasonOrder(a.season) - seasonOrder(b.season) ||
      (a.episode ?? Infinity) - (b.episode ?? Infinity) ||
      byName.compare(a.video.name, b.video.name),
  );
  show.seasons = [...new Set(show.episodes.map((e) => e.season))];
  show.addedMs = show.episodes.reduce((max, e) => Math.max(max, e.video.lastModified || 0), 0);
  const folders = new Set<string>();
  const seasonFolder = folderOf(videoPath(show.episodes[0].video));
  folders.add(folderOf(seasonFolder));
  folders.add(seasonFolder);
  show.folders = [...folders].filter((folder) => titleKey(folder.replace(/.*[\\/]/, "")).includes(titleKey(title)) || folder === seasonFolder);
  return show;
}

const READ_AT_ONCE = 4000;
const letOthersRun = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Sorts an album into shows, movies and other videos; null when it was called off. */
export async function buildCinemaLibrary(
  videos: VideoFile[],
  isStale: () => boolean,
): Promise<CinemaLibrary | null> {
  await loadKnownTitles();
  if (isStale()) return null;
  const kept = new Map<string, NamedMedia>();
  const shows = new Map<string, FoundEpisode[]>();
  const movies = new Map<string, CinemaMovie>();
  const others: VideoFile[] = [];
  const photos: VideoFile[] = [];
  const inFolder = new Map<string, number>();

  for (let i = 0; i < videos.length; i++) {
    if (i > 0 && i % READ_AT_ONCE === 0) {
      await letOthersRun();
      if (isStale()) return null;
    }
    const video = videos[i];
    if (video.excluded) continue;
    if (isPhoto(video.file as any) || isPhoto(video.name)) {
      photos.push(video);
      continue;
    }
    const folder = folderOf(videoPath(video));
    inFolder.set(folder, (inFolder.get(folder) ?? 0) + 1);
    const media: NamedMedia = video.isYouTube ? { kind: "other" } : readVideo(video, kept);
    if (media.kind === "episode") {
      const id = `${titleKey(media.show)}|${media.year ?? ""}`;
      const list = shows.get(id);
      if (list) list.push({ ...media, video });
      else shows.set(id, [{ ...media, video }]);
    } else if (media.kind === "movie") {
      const id = `${titleKey(media.title)}|${media.year ?? ""}`;
      const same = movies.get(id);
      if (same && (same.video.size || 0) >= (video.size || 0)) continue;
      movies.set(id, {
        id,
        title: media.title,
        year: media.year,
        quality: readQuality(video.name),
        video,
        addedMs: video.lastModified || 0,
        isSure: media.isSure,
        folders: [folder],
      });
    } else {
      others.push(video);
    }
  }
  if (isStale()) return null;
  read = kept;

  // Files without the year belong to the show with it, unless two shows share the name.
  const yearsOf = new Map<string, string[]>();
  for (const id of shows.keys()) {
    const [title, year] = id.split("|");
    if (year) yearsOf.set(title, [...(yearsOf.get(title) ?? []), id]);
  }
  for (const [title, ids] of yearsOf) {
    const plain = shows.get(`${title}|`);
    if (!plain || ids.length !== 1) continue;
    shows.get(ids[0])!.push(...plain);
    shows.delete(`${title}|`);
  }

  // A picture such as folder.jpg only belongs to a movie that has the folder to itself.
  for (const movie of movies.values()) {
    if ((inFolder.get(movie.folders[0]) ?? 0) > 2) movie.folders = [];
  }

  return {
    total: videos.length,
    shows: [...shows].map(([id, found]) => buildShow(id, found)).sort((a, b) => compareTitles(a.title, b.title)),
    movies: [...movies.values()].sort((a, b) => compareTitles(a.title, b.title) || (a.year ?? 0) - (b.year ?? 0)),
    others: others.sort((a, b) => (b.startTime || 0) - (a.startTime || 0)),
    photos,
  };
}

// ----- What to watch next -----

export interface NextUp {
  episode: CinemaEpisode;
  /** True when it was left in the middle. */
  isStarted: boolean;
  lastWatchedMs: number;
}

const isInProgress = (p: WatchProgress) => p.seconds > 0;

/** The episode to go on with: the one left in the middle, or the first unwatched one after the last. */
export function nextUp(show: CinemaShow): NextUp | null {
  let last = -1;
  let lastWatchedMs = 0;
  const progress = show.episodes.map((e) => getWatchProgress(e.video));
  progress.forEach((p, i) => {
    // Episodes marked as watched together get the same time; the last of them counts.
    if (p.lastWatchedMs > 0 && p.lastWatchedMs >= lastWatchedMs) {
      lastWatchedMs = p.lastWatchedMs;
      last = i;
    }
  });
  if (last < 0) return null;
  if (isInProgress(progress[last])) return { episode: show.episodes[last], isStarted: true, lastWatchedMs };
  for (let i = last + 1; i < show.episodes.length; i++) {
    if (progress[i].status !== "watched") {
      return { episode: show.episodes[i], isStarted: isInProgress(progress[i]), lastWatchedMs };
    }
  }
  return null;
}

/** Where the Play button of a show starts. */
export function episodeToPlay(show: CinemaShow): CinemaEpisode {
  return (
    nextUp(show)?.episode ??
    show.episodes.find((e) => getWatchProgress(e.video).status !== "watched") ??
    show.episodes[0]
  );
}

export type ContinueItem =
  | { kind: "show"; id: string; next: NextUp; lastWatchedMs: number }
  | { kind: "movie"; id: string; movie: CinemaMovie; lastWatchedMs: number }
  | { kind: "trip"; id: string; trip: CinemaTrip; next: TripItem; lastWatchedMs: number };

const HIDDEN_KEY = "stitch_dvr_cinema_hidden";
let hidden: Record<string, number> | null = null;

function loadHidden(): Record<string, number> {
  if (hidden) return hidden;
  try {
    hidden = JSON.parse(safeLocalStorage.getItem(HIDDEN_KEY) || "{}") || {};
  } catch {
    hidden = {};
  }
  return hidden!;
}

/** Takes an item off Continue Watching until it is watched again. */
export function hideFromContinue(item: ContinueItem): void {
  loadHidden()[`${item.kind}:${item.id}`] = Date.now();
  safeLocalStorage.setItem(HIDDEN_KEY, JSON.stringify(loadHidden()));
}

export function continueWatching(library: CinemaLibrary, trips: CinemaTrip[]): ContinueItem[] {
  const items: ContinueItem[] = [];
  for (const show of library.shows) {
    const next = nextUp(show);
    if (next) items.push({ kind: "show", id: show.id, next, lastWatchedMs: next.lastWatchedMs });
  }
  for (const movie of library.movies) {
    const progress = getWatchProgress(movie.video);
    if (isInProgress(progress)) {
      items.push({ kind: "movie", id: movie.id, movie, lastWatchedMs: progress.lastWatchedMs });
    }
  }
  for (const trip of trips) {
    const { next, lastWatchedMs } = getTripProgress(trip);
    if (next) items.push({ kind: "trip", id: trip.id, trip, next, lastWatchedMs });
  }
  return items
    .filter((item) => (loadHidden()[`${item.kind}:${item.id}`] ?? 0) < item.lastWatchedMs)
    .sort((a, b) => b.lastWatchedMs - a.lastWatchedMs);
}

export const episodeLabel = (e: CinemaEpisode): string => {
  const season = e.season === SPECIALS ? "Special" : `S${e.season}`;
  if (e.episode === null) return season === "Special" ? season : `${season} Extra`;
  return `${season} E${e.episode}${e.lastEpisode ? `-${e.lastEpisode}` : ""}`;
};

export const seasonLabel = (season: number) => (season === SPECIALS ? "Specials" : `Season ${season}`);
