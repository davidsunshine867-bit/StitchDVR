import { useCallback, useSyncExternalStore } from "react";
import type { VideoFile } from "./types";
import { isPhoto, safeLocalStorage } from "./utils";

/**
 * Remembers where each video was left, so that opening it by hand carries on from there, and which
 * videos were watched to the end. Playback that reaches a video by itself still starts it at the
 * beginning.
 */

// The "stitch_dvr_" prefix also puts this in the settings backup.
const STORAGE_KEY = "stitch_dvr_resume_points";
const MAX_ENTRIES = 1000;
const WATCHED_KEY = "stitch_dvr_watched";
const MAX_WATCHED = 12000;
const SAVE_EVERY_MS = 5000;
/** Below this there is nothing worth resuming. */
const MIN_POSITION_SEC = 2;
/** How long an earlier position survives a video that played on by itself or was only glanced at. */
const KEEP_OLD_POSITION_SEC = 10;
/** Only looking at the end of a video doesn't count as watching it. */
const WATCHED_AFTER_SEC = 10;
/** How long a video opened by hand may take to reach its resume point. */
const ARRIVE_WITHIN_MS = 15000;

/** [seconds, last watched, duration in seconds] */
type ResumePoint = [number, number, number?];
/** [finished at, times finished, 1 when it is being watched again from the beginning] */
type WatchedEntry = [number, number, number];

let points: Map<string, ResumePoint> | null = null;
let watched: Map<string, WatchedEntry> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let openedByHand: { key: string; seconds: number; at: number } | null = null;
const samplers = new Set<() => void>();

function loadPoints(): Map<string, ResumePoint> {
  if (points) return points;
  points = new Map();
  try {
    const parsed = JSON.parse(safeLocalStorage.getItem(STORAGE_KEY) || "{}");
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1])) {
        points.set(key, Number.isFinite(value[2]) ? [value[0], value[1], value[2]] : [value[0], value[1]]);
      }
    }
  } catch {
    // A damaged list only costs the remembered positions.
  }
  return points;
}

function loadWatched(): Map<string, WatchedEntry> {
  if (watched) return watched;
  watched = new Map();
  try {
    const parsed = JSON.parse(safeLocalStorage.getItem(WATCHED_KEY) || "{}");
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value) && Number.isFinite(value[0])) {
        watched.set(key, [value[0], Number(value[1]) || 1, value[2] ? 1 : 0]);
      }
    }
  } catch {
    // A damaged list only costs the "Watched" marks.
  }
  return watched;
}

function dropOldest<T>(all: Map<string, T>, max: number, at: (entry: T) => number): void {
  if (all.size <= max) return;
  const oldestFirst = [...all].sort((a, b) => at(a[1]) - at(b[1]));
  for (const [key] of oldestFirst.slice(0, all.size - max)) all.delete(key);
}

let isWatchedDirty = false;

function savePoints(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const all = loadPoints();
  dropOldest(all, MAX_ENTRIES, (point) => point[1]);
  safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(all)));
  if (!isWatchedDirty) return;
  isWatchedDirty = false;
  const finished = loadWatched();
  dropOldest(finished, MAX_WATCHED, (entry) => entry[0]);
  safeLocalStorage.setItem(WATCHED_KEY, JSON.stringify(Object.fromEntries(finished)));
}

// A folder can show many thousands of videos, so only those of the changed video are told.
const listenersByKey = new Map<string, Set<() => void>>();
const allListeners = new Set<() => void>();

/** Calls back on every change of any video, about once a second during playback. */
export function subscribeWatchProgress(listener: () => void): () => void {
  allListeners.add(listener);
  return () => {
    allListeners.delete(listener);
  };
}

function useWatchValue<T extends string | number>(video: VideoFile, read: (video: VideoFile) => T): T {
  const key = watchedKey(video);
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!key) return () => {};
      const own = listenersByKey.get(key) ?? new Set();
      listenersByKey.set(key, own);
      own.add(listener);
      return () => {
        own.delete(listener);
        if (own.size === 0 && listenersByKey.get(key) === own) listenersByKey.delete(key);
      };
    },
    [key],
  );
  return useSyncExternalStore(subscribe, () => read(video));
}

/** Where this video was left, in seconds; 0 when there is nothing to resume. */
export function getSavedPosition(video: VideoFile): number {
  const key = resumeKey(video);
  return (key && loadPoints().get(key)?.[0]) || 0;
}

export const useSavedPosition = (video: VideoFile) => useWatchValue(video, getSavedPosition);

/** "rerun" is a finished video that is being watched again. */
export type WatchStatus = "new" | "started" | "watched" | "rerun";

export function getWatchStatus(video: VideoFile): WatchStatus {
  const key = watchedKey(video);
  if (!key) return "new";
  const isStarted = (loadPoints().get(key)?.[0] ?? 0) > 0;
  const finished = loadWatched().get(key);
  if (finished) return isStarted || finished[2] ? "rerun" : "watched";
  return isStarted ? "started" : "new";
}

export const useWatchStatus = (video: VideoFile) => useWatchValue(video, getWatchStatus);

export interface WatchProgress {
  status: WatchStatus;
  seconds: number;
  /** Length in seconds as the player read it; 0 when it is not known. */
  duration: number;
  /** When it was last watched, in ms; 0 when it never was. */
  lastWatchedMs: number;
}

export function getWatchProgress(video: VideoFile): WatchProgress {
  const key = watchedKey(video);
  const point = key ? loadPoints().get(key) : undefined;
  const finished = key ? loadWatched().get(key) : undefined;
  return {
    status: getWatchStatus(video),
    seconds: point?.[0] ?? 0,
    duration: point?.[2] ?? 0,
    lastWatchedMs: Math.max(point?.[1] ?? 0, finished?.[0] ?? 0),
  };
}

/** The user marks videos as watched or not watched, without playing them. */
export function setWatchedByHand(videos: VideoFile[], isWatched: boolean): void {
  for (const video of videos) {
    const key = watchedKey(video);
    if (!key) continue;
    loadPoints().delete(key);
    if (isWatched) loadWatched().set(key, [Date.now(), Math.max(1, loadWatched().get(key)?.[1] ?? 0), 0]);
    else loadWatched().delete(key);
    isWatchedDirty = true;
    scheduleSave(key);
  }
}

function scheduleSave(changedKey: string): void {
  listenersByKey.get(changedKey)?.forEach((listener) => listener());
  allListeners.forEach((listener) => listener());
  saveTimer ??= setTimeout(savePoints, SAVE_EVERY_MS);
}

if (typeof window !== "undefined") {
  const saveNow = () => {
    samplers.forEach((sample) => sample());
    if (saveTimer) savePoints();
  };
  window.addEventListener("pagehide", saveNow);
  window.addEventListener("beforeunload", saveNow);
}

/** Name and size, so that a video keeps its position when its folder is moved or renamed. */
export function resumeKey(video: VideoFile): string | null {
  if ((video as any).flagId !== undefined || (video as any).flagStartOffsetSec !== undefined) return null;
  if (video.youtubeVideoId) return `yt:${video.youtubeVideoId}`;
  if (isPhoto(video.file as unknown as File)) return null;
  const size = video.size || video.file?.size || 0;
  if (size > 0) return `${video.name.toLowerCase()}|${size}`;
  const path = video.absolutePath || video.relativePath || video.file?.webkitRelativePath || "";
  return path ? path.replace(/\\/g, "/").toLowerCase() : null;
}

/** A photo has no place to resume at, but it can be marked as watched. */
function watchedKey(video: VideoFile): string | null {
  const key = resumeKey(video);
  if (key || (video as any).flagId !== undefined || !isPhoto(video.file as unknown as File)) return key;
  const size = video.size || video.file?.size || 0;
  if (size > 0) return `${video.name.toLowerCase()}|${size}`;
  const path = video.absolutePath || video.relativePath || "";
  return path ? path.replace(/\\/g, "/").toLowerCase() : null;
}

/** The last stretch, such as the credits of a film, counts as watched to the end. */
const endMarginSec = (duration: number) => Math.min(240, Math.max(2.5, duration * 0.04));

/** Where to start a video that the user opens by hand, in seconds; 0 is the beginning. */
export function openByHand(video: VideoFile): number {
  samplers.forEach((sample) => sample());
  const key = resumeKey(video);
  if (!key) return 0;
  const seconds = loadPoints().get(key)?.[0] ?? 0;
  openedByHand = { key, seconds, at: Date.now() };
  return seconds;
}

/** The program carries on with this video at a place it kept itself, as after a restart. */
export function carryOnByHand(video: VideoFile, seconds: number): void {
  const key = resumeKey(video);
  if (key) openedByHand = { key, seconds, at: Date.now() };
}

/** The user asked for the beginning of this video. */
export function startOverByHand(video: VideoFile): void {
  const key = resumeKey(video);
  if (!key) return;
  loadPoints().delete(key);
  const finished = loadWatched().get(key);
  if (finished) {
    loadWatched().set(key, [finished[0], finished[1], 1]);
    isWatchedDirty = true;
  }
  openedByHand = { key, seconds: 0, at: Date.now() };
  scheduleSave(key);
}

export interface ResumeRecorder {
  record: (video: VideoFile, seconds: number, duration: number) => void;
}

/** Each player has its own recorder, because it has to notice when its video changes. */
export function createResumeRecorder(): ResumeRecorder {
  let key: string | null = null;
  let last = -1;
  let movedSec = 0;
  let mayReplace = false;
  let opened: typeof openedByHand = null;
  let isArriving = false;
  let isMarkedWatched = false;

  return {
    record(video, seconds, duration) {
      const nextKey = resumeKey(video);
      if (!nextKey || !Number.isFinite(seconds)) return;
      const all = loadPoints();
      const isNewlyOpened = openedByHand?.key === nextKey && openedByHand !== opened;
      if (nextKey !== key || isNewlyOpened) {
        key = nextKey;
        last = seconds;
        movedSec = 0;
        isMarkedWatched = false;
        opened = openedByHand?.key === nextKey ? openedByHand : null;
        isArriving = isNewlyOpened;
        mayReplace = isNewlyOpened || !all.has(nextKey);
      }
      if (isArriving && opened) {
        // The element may still be at 0 or at its old place for a moment.
        const hasArrived = Math.abs(seconds - opened.seconds) < 5;
        if (!hasArrived && Date.now() - opened.at < ARRIVE_WITHIN_MS) return;
        isArriving = false;
        last = seconds;
      }
      if (seconds === last) return;
      movedSec += Math.min(2, Math.abs(seconds - last));
      last = seconds;
      if (!mayReplace && movedSec < KEEP_OLD_POSITION_SEC) return;
      mayReplace = true;

      const isFinished = duration > 0 && duration - seconds <= endMarginSec(duration);
      let hasChanged = true;
      if (seconds < MIN_POSITION_SEC || isFinished) {
        hasChanged = all.delete(nextKey);
      } else {
        // Played in a loop, or wound back: the next time at the end counts again.
        isMarkedWatched = false;
        all.set(nextKey, [Math.round(seconds * 10) / 10, Date.now(), Math.round(duration) || 0]);
      }
      if (isFinished && !isMarkedWatched && movedSec >= Math.min(WATCHED_AFTER_SEC, duration / 2)) {
        isMarkedWatched = true;
        isWatchedDirty = true;
        hasChanged = true;
        loadWatched().set(nextKey, [Date.now(), (loadWatched().get(nextKey)?.[1] ?? 0) + 1, 0]);
      }
      if (hasChanged) scheduleSave(nextKey);
    },
  };
}

/** Asks this player for its position whenever an up-to-date one is needed. */
export function registerResumeSampler(sample: () => void): () => void {
  samplers.add(sample);
  return () => {
    samplers.delete(sample);
  };
}

export interface ResumeNoticeState {
  video: VideoFile;
  seconds: number;
}

let notice: ResumeNoticeState | null = null;
const noticeListeners = new Set<() => void>();

export function setResumeNotice(next: ResumeNoticeState | null): void {
  notice = next;
  noticeListeners.forEach((listener) => listener());
}

const subscribeNotice = (listener: () => void) => {
  noticeListeners.add(listener);
  return () => {
    noticeListeners.delete(listener);
  };
};

export const useResumeNotice = () => useSyncExternalStore(subscribeNotice, () => notice);
