/**
 * Works out from a file's path whether it is an episode of a TV series, a movie or something else,
 * such as a home video. Everything is read from the names and compared with the list of known movies
 * and shows that comes with the program; nothing is looked up online.
 */
import { findKnownWorks, hasKnownTitles } from "./knownTitles";

export type NamedMedia =
  | {
      kind: "episode";
      show: string;
      year: number | null;
      /** 0 holds the specials; null when no season is given. */
      season: number | null;
      episode: number | null;
      lastEpisode: number | null;
      title: string;
    }
  | {
      kind: "movie";
      title: string;
      year: number | null;
      /** False when only its length suggests a movie. */
      isSure: boolean;
    }
  | { kind: "other" };

export interface MediaNameFacts {
  sizeBytes: number;
  /** Length in seconds when it was read from the file; 0 when it is only a guess. */
  durationSec: number;
}

const MB = 1024 * 1024;

const TV_FOLDER =
  /^(?:tv|tv ?shows?|tv ?series|shows|series|television|anime|cartoons?|电视剧|電視劇|剧集|劇集|连续剧|連續劇|动漫|動漫|动画|動畫|综艺|綜藝)$/i;
const MOVIE_FOLDER = /^(?:(?:my|hd|4k|uhd|new|old|kids|family) )?(?:movies?|films?|cinema|电影|電影|影片)(?: (?:hd|4k|uhd|new|old|kids))?$/i;
const EXTRAS_FOLDER =
  /^(?:extras?|featurettes?|behind the scenes|deleted scenes|interviews|trailers?|samples?|bonus|花絮)$/i;
/** Never the name of a show. */
const GENERAL_FOLDER = /^(?:videos?|downloads?|desktop|documents|media|new folder(?: \(\d+\))?|complete|completed|torrents)$/i;
const SEASON_FOLDER = /^(?:season|series|staffel|saison|temporada|s)[ ]?0*(\d{1,3})(?:\b.*)?$/i;
const CHINESE_NUMBER = "[0-9零一二三四五六七八九十百两兩]+";
const CHINESE_SEASON = new RegExp(`第 ?(${CHINESE_NUMBER}) ?季`);
const CHINESE_EPISODE = new RegExp(`第 ?(${CHINESE_NUMBER}) ?[集话話回]`);

/** What release names put after the title. */
const RELEASE_TAG =
  /\b(?:480p|576p|720p|1080[pi]|1440p|2160p|4320p|4k|uhd|x ?26[45]|h ?26[45]|hevc|xvid|divx|blu-?ray|b[dr]-?rip|web-?dl|web-?rip|hd-?tv|hd-?rip|dvd-?rip|dvd-?scr|remux|hdr10?|10 ?bit|aac|ac3|ddp?5|dts|amzn|hmax|dsnp|yify|yts)\b/i;
/** Words that end a title only once a release tag follows somewhere. */
const TITLE_END =
  /\b(?:web|proper|repack|rerip|internal|multi|dual audio|extended|unrated|uncut|remastered|directors cut|theatrical|imax|complete)\b.*$/i;

/** Cameras, phones, dashcams and screen recorders. */
const CAMERA_NAME =
  /^(?:g[xhp]\d{4,}|gopr\d+|(?:img|vid|dsc|dscn|dscf|mvi|mov|dji|pxl|mah|p|cimg|sam|insta|lrv|video|clip|rec|trim)[ _-]?\d{3,}|c\d{4}\b|\d{8}[ _-]?\d{4,6}|whatsapp|screen ?record|screen ?capture|snapchat|signal-|telegram|bandicam|obs )/i;
const DATE_IN_NAME = /(?:19|20)\d{2}[ ._-](?:0?[1-9]|1[0-2])[ ._-](?:0?[1-9]|[12]\d|3[01])(?!\d)|\b(?:19|20)\d{6}\b/;

const spaced = (name: string) => name.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();

function chineseNumber(text: string): number {
  if (/^\d+$/.test(text)) return Number(text);
  const digits: Record<string, number> = {
    零: 0, 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  };
  let total = 0;
  let current = 0;
  for (const char of text) {
    if (char === "百") {
      total += (current || 1) * 100;
      current = 0;
    } else if (char === "十") {
      total += (current || 1) * 10;
      current = 0;
    } else {
      current = digits[char] ?? 0;
    }
  }
  return total + current;
}

function tidyTitle(raw: string): string {
  let text = spaced(raw)
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\((?:19|20)\d{2}\)/g, " ")
    .replace(/[[({][^\])}]*$/, " ");
  const tag = text.search(RELEASE_TAG);
  if (tag >= 0) text = text.slice(0, tag).replace(TITLE_END, "");
  text = text
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—_:,]+|[\s\-–—_:,([{]+$/g, "")
    .trim();
  // "the office" as a file name reads better as "The Office".
  if (text && text === text.toLowerCase()) {
    text = text.replace(/(^|\s)([a-z])/g, (_, gap, letter) => gap + letter.toUpperCase());
  }
  return text;
}

/** The last year in a name that has something before it, so "2012 (2009)" gives 2009. */
function splitYear(name: string): { title: string; year: number; isBracketed: boolean } | null {
  const match = name.match(/^(.*\S)[\s]*([\s([-])((?:19[2-9]|20[0-4])\d)(?=[\s)\]]|$)/);
  if (!match) return null;
  return {
    title: match[1],
    year: Number(match[3]),
    isBracketed: match[2] === "(" || match[2] === "[" || /[([]$/.test(match[1]),
  };
}

function showName(raw: string): { show: string; year: number | null } {
  const withYear = splitYear(spaced(raw).replace(/^\[[^\]]*\]\s*/, "").replace(/[\s\-–]+$/, ""));
  if (withYear) {
    const title = tidyTitle(withYear.title);
    if (title) return { show: title, year: withYear.year };
  }
  return { show: tidyTitle(raw), year: null };
}

interface EpisodeMatch {
  before: string;
  after: string;
  season: number | null;
  episode: number;
  lastEpisode: number | null;
}

function matchEpisode(name: string, isInSeries: boolean): EpisodeMatch | null {
  let m = name.match(
    /^(.*?)[\s\-[(]*\bS(\d{1,3})[\s-]*E(?:P)?(\d{1,4})(?:-?E(\d{1,4})|-(\d{1,3})(?=[\s\])]|$))?(?!\d)(.*)$/i,
  );
  if (m) return episodeFrom(m[1], m[6], m[2], m[3], m[4] ?? m[5]);
  m = name.match(/^(.*?)[\s\-[(]*\bseason\s*(\d{1,3})\W*(?:episode|ep)\s*(\d{1,4})(.*)$/i);
  if (m) return episodeFrom(m[1], m[4], m[2], m[3]);
  m = name.match(/^(.*?)[\s\-[(]*\b(\d{1,2})x(\d{2,3})\b(.*)$/i);
  if (m) return episodeFrom(m[1], m[4], m[2], m[3]);

  const chinese = name.match(CHINESE_EPISODE);
  if (chinese) {
    const season = name.match(CHINESE_SEASON);
    const start = Math.min(chinese.index ?? 0, season?.index ?? Infinity);
    return {
      before: name.slice(0, start),
      after: name.slice((chinese.index ?? 0) + chinese[0].length),
      season: season ? chineseNumber(season[1]) : null,
      episode: chineseNumber(chinese[1]),
      lastEpisode: null,
    };
  }

  m = name.match(/^(.*?)[\s\-[(]*\b(?:episode|ep)\s?(\d{1,4})\b(.*)$/i);
  if (m) return episodeFrom(m[1], m[3], null, m[2]);
  // [Group] Show - 05 [1080p]
  m = name.match(/^\[[^\]]+\]\s*(.+?)\s-\s(\d{1,4})(?:v\d)?(?=[\s[(]|$)(.*)$/);
  if (m) return episodeFrom(m[1], m[3], null, m[2]);
  if (!isInSeries) return null;
  m = name.match(/^(.*?)[\s\-[(]*\bE(\d{1,4})\b(.*)$/i);
  if (m) return episodeFrom(m[1], m[3], null, m[2]);
  m = name.match(/^(.+?)\s-\s(\d{1,4})(?:v\d)?(?=[\s[(]|$)(.*)$/);
  if (m) return episodeFrom(m[1], m[3], null, m[2]);
  m = name.match(/^(\d{1,3})(?=[\s\-)]|$)(.*)$/);
  if (m) return episodeFrom("", m[2], null, m[1]);
  m = name.match(/^(.*\D)\s(\d{1,3})$/);
  if (m) return episodeFrom(m[1], "", null, m[2]);
  return null;
}

const episodeFrom = (
  before: string,
  after: string,
  season: string | null,
  episode: string,
  lastEpisode?: string,
): EpisodeMatch => ({
  before,
  after,
  season: season === null ? null : Number(season),
  episode: Number(episode),
  lastEpisode: lastEpisode && Number(lastEpisode) > Number(episode) ? Number(lastEpisode) : null,
});

/** The season a folder holds and the show it names, if it names one. */
function readSeasonFolder(folder: string): { season: number; show: string } | null {
  if (/^specials?$/i.test(folder)) return { season: 0, show: "" };
  const plain = folder.match(SEASON_FOLDER);
  if (plain) return { season: Number(plain[1]), show: "" };
  const named = folder.match(/^(.+?)[\s\-[(]+(?:season\s*|S)0*(\d{1,3})\b(?!\s*-?\s*E\d)/i);
  if (named) return { season: Number(named[2]), show: named[1] };
  const chinese = folder.match(CHINESE_SEASON);
  if (chinese) return { season: chineseNumber(chinese[1]), show: folder.slice(0, chinese.index) };
  return null;
}

/** Whether a known movie of this name fits what is known about the file. */
function isKnownMovie(title: string, year: number | null, facts: MediaNameFacts): boolean {
  const minutes = facts.durationSec / 60;
  return findKnownWorks(title).some((work) => {
    if (work.isShow) return false;
    const fitsLength = !work.minutes || minutes <= 0 || Math.abs(minutes - work.minutes) <= Math.max(12, work.minutes * 0.15);
    // A movie can come out a year later elsewhere.
    if (year !== null) return fitsLength && (work.year === null || Math.abs(work.year - year) <= 1);
    // Without a year, a name such as "Home" or "Japan" says little: the length has to fit too.
    const isLongName = /\S\s+\S/.test(title);
    if (minutes > 0) return fitsLength && minutes >= 40 && work.fame >= (isLongName ? (work.minutes ? 2 : 5) : 15);
    return facts.sizeBytes >= 600 * MB && work.fame >= 10 && isLongName;
  });
}

export function readMediaName(path: string, facts: MediaNameFacts): NamedMedia {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  const file = parts.pop() ?? "";
  const rawName = file.replace(/\.[a-z0-9]{2,4}$/i, "");
  const name = spaced(rawName);
  const folders = parts.filter((p) => !/^[a-z]:$/i.test(p)).map(spaced);
  const parent = folders[folders.length - 1] ?? "";

  if (EXTRAS_FOLDER.test(parent) || /(?:^|[\s-])(?:sample|trailer)$/i.test(name)) return { kind: "other" };

  const seasonFolder = readSeasonFolder(parent);
  const tvFolder = folders.findIndex((f) => TV_FOLDER.test(f));
  const showFolder = tvFolder >= 0 ? folders[tvFolder + 1] ?? "" : "";
  const isInSeries = seasonFolder !== null || showFolder !== "";

  const found = matchEpisode(name, isInSeries);
  if (found || isInSeries) {
    const folderShow =
      showFolder && !readSeasonFolder(showFolder)
        ? showFolder
        : seasonFolder
          ? seasonFolder.show || folders[folders.length - 2] || ""
          : parent;
    // The name in the file can be missing, or be the episode's own title behind a number.
    const fromFile = found ? showName(found.before) : { show: "", year: null };
    const fromFolder = showName(folderShow);
    const isFolderUsable =
      fromFolder.show !== "" &&
      ![TV_FOLDER, MOVIE_FOLDER, GENERAL_FOLDER].some((general) => general.test(folderShow));
    const named = isInSeries && isFolderUsable ? fromFolder : fromFile.show || !isFolderUsable ? fromFile : fromFolder;
    // "Birthday episode 2" or "Beach - 04" can be anybody's video, unless it is a known show.
    const isPlainNumber =
      !isInSeries && !/\bS\d{1,3}[\s-]*E|\d{1,2}x\d{2}|\bseason\b/i.test(name) && !CHINESE_EPISODE.test(name) && !RELEASE_TAG.test(name);
    const isUnknown =
      isPlainNumber && hasKnownTitles() && !findKnownWorks(named.show).some((work) => work.isShow);
    if (named.show && !isUnknown) {
      return {
        kind: "episode",
        show: named.show,
        year: named.year ?? fromFile.year,
        season: found?.season ?? seasonFolder?.season ?? null,
        episode: found?.episode ?? null,
        lastEpisode: found?.lastEpisode ?? null,
        title: tidyTitle(found ? found.after : name),
      };
    }
  }

  if (CAMERA_NAME.test(name) || DATE_IN_NAME.test(name)) return { kind: "other" };

  const isInMovies = folders.some((f) => MOVIE_FOLDER.test(f));
  const hasTag = RELEASE_TAG.test(name);
  const isLong = facts.durationSec >= 3600;
  const isBig = facts.sizeBytes >= 300 * MB;
  const own = splitYear(name);
  const ofFolder = splitYear(parent);
  // "Film (2010)/film.mkv" and "Film.2010.1080p/abc-film.mkv": the folder says more than the file.
  const best = own ?? (ofFolder && (ofFolder.isBracketed || RELEASE_TAG.test(parent)) ? ofFolder : null);
  const hasMovieTag = hasTag || (best === ofFolder && best !== null);
  const isTooShort = facts.durationSec > 0 && facts.durationSec < 20 * 60;

  // A release tag or a folder called Movies says enough. Anything else has to be a known movie:
  // "Japan (2019)" and a long recording are more likely somebody's own videos.
  const isVouchedFor = (title: string, year: number | null) =>
    !hasKnownTitles() || hasMovieTag || isInMovies || isKnownMovie(title, year, facts);
  if (best && !isTooShort && (best.isBracketed || hasMovieTag || isLong || isInMovies)) {
    const title = tidyTitle(best.title);
    if (title && isVouchedFor(title, best.year)) return { kind: "movie", title, year: best.year, isSure: true };
  }
  if ((isInMovies || (hasTag && (isBig || isLong))) && !isTooShort) {
    return { kind: "movie", title: tidyTitle(rawName) || name, year: null, isSure: true };
  }
  if (hasKnownTitles()) {
    if (isTooShort) return { kind: "other" };
    const title = tidyTitle(own ? own.title : rawName);
    if (isKnownMovie(title, own?.year ?? null, facts)) return { kind: "movie", title, year: own?.year ?? null, isSure: true };
    return { kind: "other" };
  }
  if (isLong && isBig) return { kind: "movie", title: tidyTitle(rawName) || name, year: null, isSure: false };
  return { kind: "other" };
}

export function readQuality(name: string): string {
  if (/2160p|\b4k\b|\buhd\b/i.test(name)) return "4K";
  const lines = name.match(/\b(1440|1080|720|576|480)[pi]\b/i);
  return lines ? `${lines[1]}p` : "";
}
