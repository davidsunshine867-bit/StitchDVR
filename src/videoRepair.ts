import { useSyncExternalStore } from "react";
import { convertNativeFileSrc, isTauriDesktop } from "./platformFs";
import { reportDiagnostic } from "./diagnostics";

/**
 * Damaged videos. The built-in player stops at the first piece of sound or picture it can't decode, so
 * FFmpeg makes a playable copy in the cache and that plays instead. The original is never changed.
 */

/** "sound" keeps the picture as it is and takes seconds. "full" makes the picture again too. */
export type RepairMode = "sound" | "full";

interface RepairedCopy {
  url: string;
  mode: RepairMode;
}

const CANCELLED = "Cancelled";
const copies = new Map<string, RepairedCopy>();
/** Videos that FFmpeg can't make playable either. */
const failed = new Set<string>();
const running = new Map<string, { mode: RepairMode; promise: Promise<string> }>();
const progress = new Map<string, number>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/** The file on disk, or "" when it can't be repaired: in a browser, on YouTube, or a Steam recording. */
export const getRepairablePath = (file?: File | null): string => {
  const f = file as any;
  if (!f || !isTauriDesktop() || f.initSegment || f.__isSteamDash || f.__isYouTube || f.__youtubeProxyUrl) return "";
  return f.__tauriPath || f.absolutePath || "";
};

export const getRepairedUrl = (path: string): string | null => copies.get(path)?.url ?? null;

export const isRepairing = (path: string): boolean => running.has(path);

/** Lets a video that could not be repaired be tried again. */
export const forgetFailedRepair = (path: string): void => void failed.delete(path);

const isThere = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(url, { headers: { Range: "bytes=0-0" } })).ok;
  } catch {
    return false;
  }
};

/** What to try after this error, or null when nothing is left to try. */
const getNextMode = async (path: string, reason: string): Promise<RepairMode | null> => {
  const copy = copies.get(path);
  if (copy) {
    // The cache was cleared, or full: the same copy can simply be made again
    if (!(await isThere(copy.url))) return copy.mode;
    return copy.mode === "sound" ? "full" : null;
  }
  return /video (packet|decod|frame|stream)|videoWidth=0/i.test(reason) ? "full" : "sound";
};

let isListening = false;
const listenForProgress = async () => {
  if (isListening) return;
  isListening = true;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    await listen<{ sourcePath: string; percent: number }>("video-repair-progress", ({ payload }) => {
      if (!running.has(payload.sourcePath)) return;
      progress.set(payload.sourcePath, Math.floor(payload.percent));
      notify();
    });
  } catch {
    // The badge then shows no percentage.
  }
};

const makeCopy = async (path: string, mode: RepairMode): Promise<string> => {
  await listenForProgress();
  const { invoke } = await import("@tauri-apps/api/core");
  const startedAt = performance.now();
  const result = await invoke<{ cachedPath: string; pictureReencoded: boolean }>("repair_video", {
    sourcePath: path,
    reencode: mode === "full",
  });
  const url = convertNativeFileSrc(result.cachedPath);
  copies.set(path, { url, mode: result.pictureReencoded ? "full" : "sound" });
  reportDiagnostic(
    "INFO",
    "STREAM",
    `[VIDEO-REPAIR] Playable copy ready in ${((performance.now() - startedAt) / 1000).toFixed(1)}s (${result.pictureReencoded ? "sound and picture" : "sound only"}).`,
  );
  return url;
};

export const canRepair = (file: File | null | undefined): boolean => {
  const path = getRepairablePath(file);
  return Boolean(path) && !failed.has(path);
};

/**
 * Makes a playable copy after the player failed with this reason, and returns its address. From then on
 * createPlayableMediaUrl gives that copy too. Null when there is nothing (more) to try.
 */
export const repairVideo = async (
  file: File,
  reason: string,
  { soundOnly = false }: { soundOnly?: boolean } = {},
): Promise<string | null> => {
  const path = getRepairablePath(file);
  if (!path || failed.has(path)) return null;
  const current = running.get(path);
  if (current) return current.promise.catch(() => null);

  const promise = (async () => {
    const mode = await getNextMode(path, reason);
    if (mode === "full" && soundOnly) throw new Error(CANCELLED);
    if (!mode) throw new Error("The repaired copy does not play either");
    const entry = running.get(path);
    if (entry) entry.mode = mode;
    return await makeCopy(path, mode);
  })();
  running.set(path, { mode: "sound", promise });
  notify();
  try {
    return await promise;
  } catch (err: any) {
    const message = String(err?.message || err);
    if (message !== CANCELLED) {
      // A drive that is not connected may be back later
      if (!/not found/i.test(message)) failed.add(path);
      reportDiagnostic("WARN", "STREAM", `[VIDEO-REPAIR] No playable copy could be made: ${message}`);
    }
    return null;
  } finally {
    running.delete(path);
    progress.delete(path);
    notify();
  }
};

/**
 * For the small preview players: goes on from the repaired copy after an error. Only quick repairs, because
 * the mouse can pass over many clips; the main player does the long ones. False when it still can't play.
 */
export const repairPreview = async (el: HTMLVideoElement, file: File | null | undefined): Promise<boolean> => {
  if (!file || !el.error || !canRepair(file)) return false;
  const src = el.src;
  const time = el.currentTime;
  const url = await repairVideo(file, el.error.message, { soundOnly: true });
  if (!url) return false;
  // It shows something else by now
  if (el.src !== src) return true;
  el.src = url;
  if (time > 0) el.currentTime = time;
  void el.play().catch(() => {});
  return true;
};

/** Stops remaking a picture that nobody waits for any more. Sound takes seconds, so that is finished. */
export const cancelLongRepair = (path: string): void => {
  if (running.get(path)?.mode !== "full") return;
  void import("@tauri-apps/api/core").then(({ invoke }) => invoke("cancel_video_repair", { sourcePath: path })).catch(() => {});
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Null when this file is not being repaired, otherwise how far it is in percent. */
export const useRepairProgress = (path: string): number | null =>
  useSyncExternalStore(subscribe, () => (path && running.has(path) ? progress.get(path) ?? 0 : null));
