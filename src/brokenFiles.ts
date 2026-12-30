import { useSyncExternalStore } from "react";
import { getMediaPath } from "./mediaFileCheck";
import type { VideoFile } from "./types";

export interface BrokenFile {
  /** One card per file, however often it fails. */
  key: string;
  path: string;
  name: string;
  folder: string;
  isPhoto: boolean;
  cause: string;
  advice: string;
  /** Opened by the user. Only then can the card be dismissed. */
  isReviewed: boolean;
  /** The window it is shown in, so that it appears where the player is. */
  win: Window;
  onLocate?: () => void;
  onExclude?: () => void;
  onRetry?: () => void;
}

type BrokenFileReport = Pick<BrokenFile, "cause" | "advice" | "win" | "onLocate" | "onExclude" | "onRetry"> & {
  video: VideoFile;
  isPhoto?: boolean;
  /** Stands still on this file, so the user has to be told even if they closed its card before. */
  isOnScreen?: boolean;
};

const getCleanPath = (video: VideoFile): string =>
  getMediaPath(video).replace(/\//g, "\\").replace(/^\\\\\?\\(?!UNC\\)/i, "");

let files: BrokenFile[] = [];
const dismissed = new Set<string>();
const listeners = new Set<() => void>();

const update = (next: BrokenFile[]) => {
  files = next;
  listeners.forEach((listener) => listener());
};

export const reportBrokenFileCard = ({ video, isPhoto = false, isOnScreen = false, ...report }: BrokenFileReport): void => {
  const path = getCleanPath(video);
  const key = path.toLowerCase();
  // Already seen and closed: it does not ask for attention twice
  const wasSeen = dismissed.has(key);
  if (wasSeen && !isOnScreen) return;
  const slash = path.lastIndexOf("\\");
  const file = { ...report, key, path, isPhoto, name: path.slice(slash + 1) || video.name, folder: path.slice(0, Math.max(0, slash)) };
  const known = files.find((f) => f.key === key);
  update(
    known
      ? files.map((f) => (f === known ? { ...file, isReviewed: f.isReviewed } : f))
      : [...files, { ...file, isReviewed: wasSeen }],
  );
};

export const reviewBrokenFile = (key: string): void =>
  update(files.map((f) => (f.key === key ? { ...f, isReviewed: true } : f)));

export const dismissBrokenFile = (key: string): void => {
  dismissed.add(key);
  update(files.filter((f) => f.key !== key));
};

export const dismissAllBrokenFiles = (): void => {
  files.forEach((f) => dismissed.add(f.key));
  update([]);
};

/** The player was undocked or brought back, and its cards go with it. */
export const moveBrokenFiles = (from: Window, to: Window): void => {
  if (from !== to && files.some((f) => f.win === from)) {
    update(files.map((f) => (f.win === from ? { ...f, win: to } : f)));
  }
};

/** The file works again, for example after it was located. */
export const forgetBrokenFile = (video: VideoFile): void => {
  const key = getCleanPath(video).toLowerCase();
  dismissed.delete(key);
  if (files.some((f) => f.key === key)) update(files.filter((f) => f.key !== key));
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useBrokenFiles = (): BrokenFile[] => useSyncExternalStore(subscribe, () => files);
