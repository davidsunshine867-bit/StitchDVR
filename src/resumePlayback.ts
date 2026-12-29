import { useSyncExternalStore } from "react";
import type { VideoFile } from "./types";
import { isPhoto, safeLocalStorage } from "./utils";

/**
 * Remembers where each video was left, so that opening it by hand carries on from there.
 * Playback that reaches a video by itself still starts it at the beginning.
 */

// The "stitch_dvr_" prefix also puts this in the settings backup.
const STORAGE_KEY = "stitch_dvr_resume_points";
const MAX_ENTRIES = 1000;
const SAVE_EVERY_MS = 5000;
/** Below this there is nothing worth resuming. */
const MIN_POSITION_SEC = 2;
/** How long an earlier position survives a video that played on by itself or was only glanced at. */
const KEEP_OLD_POSITION_SEC = 10;
/** How long a video opened by hand may take to reach its resume point. */
const ARRIVE_WITHIN_MS = 15000;

/** [seconds, last watched] */
type ResumePoint = [number, number];

let points: Map<string, ResumePoint> | null = null;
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
        points.set(key, [value[0], value[1]]);
      }
    }
  } catch {
    // A damaged list only costs the remembered positions.
  }
  return points;
}

function savePoints(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const all = loadPoints();
  if (all.size > MAX_ENTRIES) {
    const oldestFirst = [...all].sort((a, b) => a[1][1] - b[1][1]);
    for (const [key] of oldestFirst.slice(0, all.size - MAX_ENTRIES)) all.delete(key);
  }
  safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(all)));
}

const pointListeners = new Set<() => void>();

const subscribePoints = (listener: () => void) => {
  pointListeners.add(listener);
  return () => {
    pointListeners.delete(listener);
  };
};

/** Where this video was left, in seconds; 0 when there is nothing to resume. */
export function getSavedPosition(video: VideoFile): number {
  const key = resumeKey(video);
  return (key && loadPoints().get(key)?.[0]) || 0;
}

export const useSavedPosition = (video: VideoFile) =>
  useSyncExternalStore(subscribePoints, () => getSavedPosition(video));

function scheduleSave(): void {
  pointListeners.forEach((listener) => listener());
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
function resumeKey(video: VideoFile): string | null {
  if ((video as any).flagId !== undefined || (video as any).flagStartOffsetSec !== undefined) return null;
  if (video.youtubeVideoId) return `yt:${video.youtubeVideoId}`;
  if (isPhoto(video.file as unknown as File)) return null;
  const size = video.size || video.file?.size || 0;
  if (size > 0) return `${video.name.toLowerCase()}|${size}`;
  const path = video.absolutePath || video.relativePath || video.file?.webkitRelativePath || "";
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

/** The user asked for the beginning of this video. */
export function startOverByHand(video: VideoFile): void {
  const key = resumeKey(video);
  if (!key) return;
  loadPoints().delete(key);
  openedByHand = { key, seconds: 0, at: Date.now() };
  scheduleSave();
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
      if (seconds < MIN_POSITION_SEC || isFinished) {
        if (!all.delete(nextKey)) return;
      } else {
        all.set(nextKey, [Math.round(seconds * 10) / 10, Date.now()]);
      }
      scheduleSave();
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
