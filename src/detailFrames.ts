import { useSyncExternalStore } from "react";
import { readFilmstripJpeg } from "./platformFs";
import { openMediaUrl } from "./scrubPreview";
import { getFileStoreKey, onStoreForgotten, readStoredBytes, storeBytes } from "./thumbDiskStore";
import {
  applyMediaCorsForUrl,
  filmstripMetaByUrl,
  getDetailFrameWorkers,
  getFileDedupeKey,
  getFilmstripSourcePath,
  isPhoto,
  noteDetailFrame,
  onClearMediaCaches,
  readStoredFilmstrip,
  ThumbnailPrioritization,
  revokePlayableMediaUrl,
} from "./utils";

/**
 * Extra pictures for the scrub bars, so that every place shows its own moment of the video. They are
 * kept per file and by time: after zooming or resizing, only what is missing is made. They are also
 * kept on the disk, with a list per file of the moments that are there.
 */

const FRAME_WIDTH = 280;
const MAX_FRAMES = 3000;
const FRAMES_AFTER_TRIM = 2600;
/** Closer together than this, two places may show the same picture. */
const MIN_SPAN_SEC = 1 / 30;
/** From this distance on, the nearest keyframe is close enough, which reads much faster. */
const KEYFRAME_SPAN_SEC = 12;
const SEEK_TIMEOUT_MS = 6000;
/** A file that gives no picture this many times in a row is left alone. */
const MAX_FAILURES_IN_A_ROW = 6;

/** The pictures of a filmstrip that exists already, spread evenly over `durationSec`. */
export interface BaseStrip {
  frames: number;
  startSec: number;
  durationSec: number;
}

/** One place on a bar that should show a picture from its own part of the video. */
export interface DetailTile {
  file: File;
  fromSec: number;
  toSec: number;
  /** Middle of the place, in the units of its bar. */
  pos: number;
  base: BaseStrip | null;
}

interface FileFrames {
  /** Sorted, `urls` in the same order. */
  secs: number[];
  urls: string[];
  /** Moments that give no picture. */
  failedSecs: number[];
  failuresInARow: number;
  cpuFailures: number;
  usedAt: number;
  version: number;
  /** Sorted moments of the pictures on the disk. Null until the list was read. */
  storedSecs: number[] | null;
  isReadingList: boolean;
  /** The filmstrip from the disk: an address, "" when there is none, null until it was looked for. */
  storedStrip: string | null;
  isReadingStrip: boolean;
}

const store = new Map<string, FileFrames>();
let frameTotal = 0;

const getEntry = (key: string): FileFrames => {
  let entry = store.get(key);
  if (!entry) {
    entry = {
      secs: [],
      urls: [],
      failedSecs: [],
      failuresInARow: 0,
      cpuFailures: 0,
      usedAt: 0,
      version: 0,
      storedSecs: null,
      isReadingList: false,
      storedStrip: null,
      isReadingStrip: false,
    };
    store.set(key, entry);
  }
  return entry;
};

/** True when pictures were made for this file already. */
export const hasDetailFrames = (file: File): boolean => (store.get(getFileDedupeKey(file))?.secs.length ?? 0) > 0;

/** Where `sec` belongs in the sorted list. */
const insertionIndex = (secs: number[], sec: number): number => {
  let lo = 0;
  let hi = secs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (secs[mid] < sec) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

const nearestIndex = (secs: number[], sec: number): number => {
  const i = insertionIndex(secs, sec);
  if (i === 0) return secs.length > 0 ? 0 : -1;
  return i < secs.length && secs[i] - sec < sec - secs[i - 1] ? i : i - 1;
};

const baseFrameSec = (base: BaseStrip, index: number): number =>
  base.startSec + ((index + 0.5) / base.frames) * base.durationSec;

const middleOf = (tile: DetailTile): number => (tile.fromSec + tile.toSec) / 2;

/** The end belongs to the next place, or both would show a picture that lies right between them. */
const isOwnMoment = (tile: DetailTile, sec: number): boolean =>
  tile.toSec - tile.fromSec < MIN_SPAN_SEC
    ? Math.abs(sec - middleOf(tile)) < MIN_SPAN_SEC / 2
    : sec >= tile.fromSec && sec < tile.toSec;

export interface TilePicture {
  /** A picture made for the scrub bars, or else a picture of the base filmstrip. */
  url: string | null;
  baseIndex: number;
}

/** The picture closest to the middle of a place. Until its own is made that may be a neighbor's. */
export const pickTilePicture = (tile: DetailTile): TilePicture => {
  const sec = middleOf(tile);
  const entry = store.get(getFileDedupeKey(tile.file));
  const own = entry ? nearestIndex(entry.secs, sec) : -1;
  let baseIndex = -1;
  if (tile.base && tile.base.frames > 0 && tile.base.durationSec > 0) {
    const { base } = tile;
    baseIndex = Math.floor(((sec - base.startSec) / base.durationSec) * base.frames);
    baseIndex = Math.max(0, Math.min(base.frames - 1, baseIndex));
  }
  if (own < 0) return { url: null, baseIndex };
  if (baseIndex >= 0 && Math.abs(baseFrameSec(tile.base!, baseIndex) - sec) <= Math.abs(entry!.secs[own] - sec)) {
    return { url: null, baseIndex };
  }
  return { url: entry!.urls[own], baseIndex: -1 };
};

/** True while a place still shows a moment that belongs to another place. */
const isMissing = (tile: DetailTile): boolean => {
  const picture = pickTilePicture(tile);
  if (picture.baseIndex >= 0 && isOwnMoment(tile, baseFrameSec(tile.base!, picture.baseIndex))) return false;
  const entry = store.get(getFileDedupeKey(tile.file));
  if (!entry) return true;
  if (entry.failuresInARow >= MAX_FAILURES_IN_A_ROW) return false;
  const sec = middleOf(tile);
  const own = nearestIndex(entry.secs, sec);
  if (own >= 0 && isOwnMoment(tile, entry.secs[own])) return false;
  return !entry.failedSecs.some((failed) => isOwnMoment(tile, failed));
};

/** Extra pictures need a file that can be read at any moment. */
export const canHaveDetailFrames = (video: any, file: File | null | undefined): file is File => {
  if (!video || !file || isPhoto(file)) return false;
  if (video.isYouTube && !video.youtubeCachedPath) return false;
  const f = file as any;
  return !(f.__isSteamDash && !f.__steamDashCachedPath);
};

const bars = new Set<DetailBar>();

/** The places of one scrub bar, and what the mouse wants from it. */
export class DetailBar {
  private strips = new Map<string, DetailTile[]>();
  isShown = false;
  /** The mouse asked for the whole bar. */
  isFilling = false;
  /** The place under the mouse, wanted at once. */
  mousePos: number | null = null;
  /** Without the mouse, pictures are made outward from here. */
  getPlayheadPos: () => number = () => 0;
  /** Where the mouse was last: the fill goes outward from there. */
  lastMousePos = 0;

  register(): () => void {
    bars.add(this);
    return () => {
      bars.delete(this);
    };
  }

  setTiles(key: string, tiles: DetailTile[]) {
    if (tiles.length === 0) {
      this.strips.delete(key);
      return;
    }
    this.strips.set(key, tiles);
    const now = performance.now();
    for (const file of new Set(tiles.map((t) => t.file))) getEntry(getFileDedupeKey(file)).usedAt = now;
    wakeDetailFrames();
  }

  get tiles(): DetailTile[] {
    return [...this.strips.values()].flat();
  }

  count(): { total: number; missing: number } {
    const { tiles } = this;
    return { total: tiles.length, missing: tiles.filter(isMissing).length };
  }

  stopMouseWork() {
    this.isFilling = false;
    this.mousePos = null;
  }
}

// --- Telling the bars about new pictures, a few at a time ---

const listeners = new Set<() => void>();
const changedKeys = new Set<string>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

const notify = (key: string) => {
  changedKeys.add(key);
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    changedKeys.forEach((k) => {
      const entry = store.get(k);
      if (entry) entry.version += 1;
    });
    changedKeys.clear();
    listeners.forEach((listener) => listener());
  }, 120);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Renders again when there are new pictures of this file. */
export const useDetailFrames = (file: File): void => {
  const key = getFileDedupeKey(file);
  useSyncExternalStore(subscribe, () => store.get(key)?.version ?? -1);
};

// --- Keeping ---

const trim = () => {
  if (frameTotal <= MAX_FRAMES) return;
  const onScreen = new Map<string, DetailTile[]>();
  for (const bar of bars) {
    for (const tile of bar.tiles) {
      const key = getFileDedupeKey(tile.file);
      onScreen.set(key, [...(onScreen.get(key) ?? []), tile]);
    }
  }
  const oldestFirst = [...store.entries()].sort((a, b) => a[1].usedAt - b[1].usedAt);
  for (const [key, entry] of oldestFirst) {
    const tiles = onScreen.get(key) ?? [];
    for (let i = entry.secs.length - 1; i >= 0 && frameTotal > FRAMES_AFTER_TRIM; i--) {
      if (tiles.some((tile) => isOwnMoment(tile, entry.secs[i]))) continue;
      URL.revokeObjectURL(entry.urls[i]);
      entry.secs.splice(i, 1);
      entry.urls.splice(i, 1);
      frameTotal--;
    }
    notify(key);
    if (frameTotal <= FRAMES_AFTER_TRIM) return;
  }
};

const addFrame = (key: string, sec: number, jpeg: Blob) => {
  const entry = getEntry(key);
  const at = insertionIndex(entry.secs, sec);
  entry.secs.splice(at, 0, sec);
  entry.urls.splice(at, 0, URL.createObjectURL(jpeg));
  entry.failuresInARow = 0;
  frameTotal++;
  trim();
  notify(key);
};

// --- Keeping on the disk ---

const getListKey = (file: File): string | null => getFileStoreKey(file, `detail-list|${FRAME_WIDTH}`);
const getFrameKey = (file: File, sec: number): string | null =>
  getFileStoreKey(file, `detail|${FRAME_WIDTH}|${sec.toFixed(3)}`);

const LIST_WRITE_DELAY_MS = 1500;
const MAX_READS = 24;
const MAX_READS_WHILE_PLAYING = 6;
const unwrittenLists = new Map<string, File>();
let listTimer: ReturnType<typeof setTimeout> | null = null;

const writeListSoon = (key: string, file: File) => {
  unwrittenLists.set(key, file);
  listTimer ??= setTimeout(() => {
    listTimer = null;
    unwrittenLists.forEach((f, k) => {
      const listKey = getListKey(f);
      const secs = store.get(k)?.storedSecs;
      if (listKey && secs) storeBytes(listKey, new TextEncoder().encode(JSON.stringify(secs)));
    });
    unwrittenLists.clear();
  }, LIST_WRITE_DELAY_MS);
};

const storeFrame = async (key: string, file: File, sec: number, jpeg: Blob) => {
  const frameKey = getFrameKey(file, sec);
  if (!frameKey) return;
  const bytes = new Uint8Array(await jpeg.arrayBuffer());
  const { storedSecs } = getEntry(key);
  // Without the list nobody would find the picture again
  if (!storedSecs) return;
  const rounded = Number(sec.toFixed(3));
  storeBytes(frameKey, bytes);
  const at = insertionIndex(storedSecs, rounded);
  if (storedSecs[at] === rounded) return;
  storedSecs.splice(at, 0, rounded);
  writeListSoon(key, file);
};

const readList = async (key: string, file: File) => {
  const entry = getEntry(key);
  if (entry.isReadingList) return;
  entry.isReadingList = true;
  const listKey = getListKey(file);
  let secs: number[] = [];
  try {
    const bytes = listKey && (await readStoredBytes(listKey));
    const list: unknown = bytes ? JSON.parse(new TextDecoder().decode(bytes)) : [];
    if (Array.isArray(list)) secs = list.filter((sec) => Number.isFinite(sec)).sort((a, b) => a - b);
  } catch {
    // A broken list is written anew
  }
  entry.storedSecs = secs;
  entry.isReadingList = false;
  wakeDetailFrames(0);
};

const readStrip = async (key: string, file: File) => {
  const entry = getEntry(key);
  if (entry.isReadingStrip) return;
  entry.isReadingStrip = true;
  const startedGeneration = generation;
  const url = await readStoredFilmstrip(file).catch(() => "");
  entry.isReadingStrip = false;
  if (generation === startedGeneration) {
    // One with a single picture is no help here
    entry.storedStrip = (filmstripMetaByUrl.get(url)?.frames ?? 0) > 1 ? url : "";
    if (entry.storedStrip) notify(key);
  }
  wakeDetailFrames(0);
};

/** The filmstrip that was found on the disk, for clips whose own one is not loaded. */
export const getStoredStrip = (file: File): string | null => store.get(getFileDedupeKey(file))?.storedStrip || null;

const findStoredSec = (entry: FileFrames, tile: DetailTile): number | null => {
  const at = entry.storedSecs ? nearestIndex(entry.storedSecs, middleOf(tile)) : -1;
  return at >= 0 && isOwnMoment(tile, entry.storedSecs![at]) ? entry.storedSecs![at] : null;
};

/** True while the disk may have a picture for this place, so that it isn't made a second time. */
const mayComeFromDisk = (tile: DetailTile): boolean => {
  const entry = getEntry(getFileDedupeKey(tile.file));
  if (!entry.storedSecs || findStoredSec(entry, tile) !== null) return true;
  // Also until the bar shows the filmstrip that was found
  return !tile.base && (entry.storedStrip === null || filmstripMetaByUrl.has(entry.storedStrip));
};

let isReadingFrames = false;

/** Gets what the bars on screen need from the disk: a few pictures at a time, nearest first. */
const readFromDisk = (shown: DetailBar[]) => {
  const wanted = new Map<string, { key: string; file: File; sec: number }>();
  const limit = ThumbnailPrioritization.isPlaying ? MAX_READS_WHILE_PLAYING : MAX_READS;
  for (const bar of shown) {
    const missing = bar.tiles.filter(isMissing);
    for (const tile of byDistance(missing, bar.mousePos ?? bar.getPlayheadPos())) {
      const key = getFileDedupeKey(tile.file);
      const entry = getEntry(key);
      if (!entry.storedSecs) {
        void readList(key, tile.file);
        continue;
      }
      const sec = findStoredSec(entry, tile);
      if (sec !== null) {
        if (wanted.size < limit) wanted.set(`${key}|${sec}`, { key, file: tile.file, sec });
      } else if (!tile.base && entry.storedStrip === null) {
        void readStrip(key, tile.file);
      }
    }
  }
  if (isReadingFrames || wanted.size === 0) return;
  isReadingFrames = true;
  const startedGeneration = generation;
  const reads = [...wanted.values()].map(async ({ key, file, sec }) => {
    const frameKey = getFrameKey(file, sec);
    const bytes = frameKey && (await readStoredBytes(frameKey));
    if (bytes) {
      if (generation === startedGeneration) addFrame(key, sec, new Blob([bytes.slice()], { type: "image/jpeg" }));
      return;
    }
    // Removed to make room for others: it is made again
    const { storedSecs } = getEntry(key);
    const at = storedSecs?.indexOf(sec) ?? -1;
    if (at < 0) return;
    storedSecs!.splice(at, 1);
    writeListSoon(key, file);
  });
  void Promise.allSettled(reads).then(() => {
    isReadingFrames = false;
    wakeDetailFrames(ThumbnailPrioritization.isPlaying ? 100 : 0);
  });
};

onStoreForgotten(() => {
  for (const entry of store.values()) Object.assign(entry, { storedSecs: null, storedStrip: null });
  unwrittenLists.clear();
  wakeDetailFrames();
});

let generation = 0;

onClearMediaCaches(() => {
  generation++;
  for (const [key, entry] of store) {
    entry.urls.forEach((url) => URL.revokeObjectURL(url));
    Object.assign(entry, {
      secs: [],
      urls: [],
      failedSecs: [],
      failuresInARow: 0,
      cpuFailures: 0,
      storedStrip: null,
    });
    notify(key);
  }
  frameTotal = 0;
});

// --- Making ---

/** One file stays open in the built-in player, because the next picture is usually from the same one. */
class FrameGrabber {
  private el: HTMLVideoElement | null = null;
  private url = "";
  private key = "";
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  async grab(file: File, sec: number): Promise<Blob> {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    try {
      const el = await this.open(file);
      const end = Number.isFinite(el.duration) ? Math.max(0, el.duration - 0.05) : sec;
      await this.waitFor(el, "seeked", () => {
        el.currentTime = Math.min(end, sec);
      });
      if (!el.videoWidth) throw new Error("no picture");
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(FRAME_WIDTH, el.videoWidth);
      canvas.height = Math.max(1, Math.round((el.videoHeight / el.videoWidth) * canvas.width));
      canvas.getContext("2d")?.drawImage(el, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
      if (!blob) throw new Error("no picture");
      return blob;
    } catch (err) {
      this.close();
      throw err;
    } finally {
      this.closeTimer = setTimeout(() => this.close(), 1500);
    }
  }

  close() {
    if (!this.el) return;
    this.el.removeAttribute("src");
    this.el.load();
    revokePlayableMediaUrl(this.url);
    this.el = null;
    this.key = "";
  }

  private async open(file: File): Promise<HTMLVideoElement> {
    const key = getFileDedupeKey(file);
    if (this.el && this.key === key) return this.el;
    this.close();
    const url = openMediaUrl(file);
    if (!url) throw new Error("file cannot be opened");
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.preload = "auto";
    applyMediaCorsForUrl(el, url);
    this.el = el;
    this.url = url;
    this.key = key;
    await this.waitFor(el, "loadeddata", () => {
      el.src = url;
    });
    return el;
  }

  private waitFor(el: HTMLVideoElement, event: string, start: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = (err?: Error) => {
        clearTimeout(timer);
        el.removeEventListener(event, onEvent);
        el.removeEventListener("error", onError);
        if (err) reject(err);
        else resolve();
      };
      const onEvent = () => done();
      const onError = () => done(new Error("file cannot be read"));
      const timer = setTimeout(() => done(new Error("reading took too long")), SEEK_TIMEOUT_MS);
      el.addEventListener(event, onEvent);
      el.addEventListener("error", onError);
      start();
    });
  }
}

type Engine = "cpu" | "gpu";
interface Job {
  tile: DetailTile;
  key: string;
  engine: Engine;
}

const grabber = new FrameGrabber();
const jobs = new Set<Job>();
let restUntil = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

const canUseCpu = (tile: DetailTile): boolean =>
  Boolean(getFilmstripSourcePath(tile.file)) && (store.get(getFileDedupeKey(tile.file))?.cpuFailures ?? 0) < 2;

const isInWork = (tile: DetailTile): boolean => {
  const key = getFileDedupeKey(tile.file);
  for (const job of jobs) if (job.key === key && isOwnMoment(tile, middleOf(job.tile))) return true;
  return false;
};

const byDistance = (tiles: DetailTile[], pos: number): DetailTile[] =>
  tiles
    .map((tile) => ({ tile, distance: Math.abs(tile.pos - pos) }))
    .sort((a, b) => a.distance - b.distance)
    .map(({ tile }) => tile);

const canBeMade = (tile: DetailTile): boolean => isMissing(tile) && !isInWork(tile) && !mayComeFromDisk(tile);

const findMissing = (bar: DetailBar): DetailTile[] => bar.tiles.filter(canBeMade);

/** What the mouse asked for: first the place under it, then the rest of a bar that is being filled. */
const getMouseTiles = (shown: DetailBar[]): DetailTile[] => {
  const wanted: DetailTile[] = [];
  for (const bar of shown) {
    if (!bar.isFilling && bar.mousePos === null) continue;
    const underMouse = bar.mousePos === null ? [] : byDistance(bar.tiles, bar.mousePos).slice(0, 1);
    wanted.push(...underMouse.filter(canBeMade));
    if (bar.isFilling) wanted.push(...byDistance(findMissing(bar), bar.lastMousePos));
  }
  return wanted;
};

const run = async (job: Job, isForMouse: boolean) => {
  const { tile, key, engine } = job;
  const startedGeneration = generation;
  const startedAt = performance.now();
  const sec = Math.max(0, middleOf(tile));
  jobs.add(job);
  try {
    const jpeg =
      engine === "cpu"
        ? await readFilmstripJpeg(
            getFilmstripSourcePath(tile.file),
            sec,
            FRAME_WIDTH,
            isForMouse ? 2 : 1,
            tile.toSec - tile.fromSec >= KEYFRAME_SPAN_SEC,
          )
        : await grabber.grab(tile.file, sec);
    if (generation === startedGeneration) addFrame(key, sec, jpeg);
    void storeFrame(key, tile.file, sec, jpeg).catch(() => {});
    if (engine === "cpu") getEntry(key).cpuFailures = 0;
  } catch {
    const entry = getEntry(key);
    // The built-in player gets a try at files FFmpeg cannot read
    if (engine === "cpu" && entry.cpuFailures < 2) entry.cpuFailures++;
    else {
      entry.failedSecs.push(sec);
      entry.failuresInARow++;
    }
  }
  jobs.delete(job);
  if (!isForMouse) restUntil = performance.now() + noteDetailFrame(performance.now() - startedAt);
  wakeDetailFrames(0);
};

const work = () => {
  const shown = [...bars].filter((bar) => bar.isShown);
  readFromDisk(shown);
  const mouseTiles = getMouseTiles(shown);
  const isForMouse = mouseTiles.length > 0;
  const tiles = isForMouse ? mouseTiles : shown.flatMap((bar) => byDistance(findMissing(bar), bar.getPlayheadPos()));
  if (tiles.length === 0) return;

  const workers = getDetailFrameWorkers(isForMouse);
  if (!isForMouse && performance.now() < restUntil) return wakeDetailFrames(Math.max(20, restUntil - performance.now()));
  // The mouse goes before smooth playback, also for files that only the built-in player can read
  if (isForMouse && workers.cpu > 0 && !canUseCpu(tiles[0])) workers.gpu = Math.max(1, workers.gpu);

  const startJobs = (engine: Engine, limit: number) => {
    let running = [...jobs].filter((job) => job.engine === engine).length;
    for (const tile of tiles) {
      if (running >= limit) return;
      if (isInWork(tile) || (engine === "cpu" && !canUseCpu(tile))) continue;
      running++;
      void run({ tile, key: getFileDedupeKey(tile.file), engine }, isForMouse);
    }
  };
  startJobs("cpu", workers.cpu);
  startJobs("gpu", Math.min(1, workers.gpu));
  wakeDetailFrames(250);
};

/** Looks for missing pictures soon. Without any, it stops until a bar changes. */
export function wakeDetailFrames(delayMs = 60) {
  if (timer) {
    if (delayMs > 0) return;
    clearTimeout(timer);
  }
  timer = setTimeout(() => {
    timer = null;
    work();
  }, delayMs);
}
