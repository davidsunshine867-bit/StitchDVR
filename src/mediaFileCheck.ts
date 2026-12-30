import { isTauriDesktop } from "./platformFs";
import type { VideoFile } from "./types";

export type MediaFileState =
  | { state: "ok" }
  | { state: "missing"; detail: string }
  | { state: "incomplete"; foundBytes: number; expectedBytes: number };

const readRange = (file: File, start: number, end: number): Promise<ArrayBuffer> =>
  // The desktop app's file objects only offer arrayBuffer(), so a FileReader can't read them.
  file.slice(start, end).arrayBuffer();

/**
 * Walks the top-level boxes of an MP4 or MOV. A recording whose copy was cut off has a box that runs
 * past the end of the file, and lacks the index (moov) that every player needs.
 */
const findCutOff = async (file: File): Promise<{ expectedBytes: number } | null> => {
  let pos = 0;
  let hasIndex = false;
  for (let i = 0; i < 64 && pos + 8 <= file.size; i++) {
    const view = new DataView(await readRange(file, pos, pos + 16));
    if (view.byteLength < 8) return null;
    const type = String.fromCharCode(...[4, 5, 6, 7].map((o) => view.getUint8(o)));
    if (i === 0 && !["ftyp", "wide", "mdat", "moov", "free", "skip"].includes(type)) return null;
    let size = view.getUint32(0);
    if (size === 1 && view.byteLength >= 16) size = Number(view.getBigUint64(8));
    if (type === "moov") hasIndex = true;
    if (size === 0) break;
    if (size < 8) return null;
    pos += size;
  }
  return !hasIndex && pos > file.size ? { expectedBytes: pos } : null;
};

/** Finds out why a file does not play: it is gone, its copy was cut off, or it is fine on disk. */
export const checkMediaFile = async (file: File): Promise<MediaFileState> => {
  try {
    const head = await readRange(file, 0, 32);
    if (head.byteLength === 0 && (file.size > 0 || isTauriDesktop())) {
      return { state: "missing", detail: "The file is empty." };
    }
  } catch (err: any) {
    return { state: "missing", detail: String(err?.message || err || "") };
  }
  if (/\.(mp4|mov|m4v|3gp)$/i.test(file.name)) {
    const cut = await findCutOff(file).catch(() => null);
    if (cut) return { state: "incomplete", foundBytes: file.size, expectedBytes: cut.expectedBytes };
  }
  return { state: "ok" };
};

const RETRY_AFTER_MS = 5 * 60 * 1000;
const failures = new Map<string, number>();

/**
 * Videos the player could not open. They are skipped when the player moves on by itself, and tried
 * again after a while because a drive may be back.
 */
export const markVideoUnplayable = (id: string): void => void failures.set(id, Date.now());
export const clearVideoUnplayable = (id: string): void => void failures.delete(id);
export const isVideoUnplayable = (id: string): boolean => {
  const at = failures.get(id);
  if (at === undefined) return false;
  if (Date.now() - at < RETRY_AFTER_MS) return true;
  failures.delete(id);
  return false;
};

export const getMediaPath = (v: VideoFile): string =>
  v.absolutePath || (v.file as any)?.__tauriPath || (v.file as any)?.absolutePath || v.relativePath || v.name;

const toMb = (bytes: number): string =>
  bytes < 1_000_000 ? "less than 1 MB" : `${Math.round(bytes / 1_000_000).toLocaleString()} MB`;

/** What is wrong with a file, and what the user can do about it. */
export interface MediaFileProblem {
  cause: string;
  advice: string;
}

const COPY_AGAIN = "Copy it again from the camera, phone or a backup, to the same folder with the same name.";

export const getMediaFileProblem = (result: MediaFileState): MediaFileProblem => {
  if (result.state === "incomplete") {
    return {
      cause: `The file is cut off: ${toMb(result.foundBytes)} of about ${toMb(result.expectedBytes)} is there. Copying it probably stopped halfway.`,
      advice: COPY_AGAIN,
    };
  }
  if (result.state === "ok") return { cause: "The file could not be played.", advice: COPY_AGAIN };
  if (/file is empty/i.test(result.detail)) return { cause: "The file is empty.", advice: COPY_AGAIN };
  if (/not find|no such file|os error [23]\b|404/i.test(result.detail)) {
    return {
      cause: "The file is not there. It was renamed, moved or deleted, or its drive is not connected.",
      advice: "Connect the drive, or put the file back. If it was renamed or moved, scan the album again.",
    };
  }
  return { cause: `The file can't be read. ${result.detail}`, advice: "Check that the drive is connected and that you are allowed to open the file." };
};

/** Null when the file itself is fine. */
export const checkVideoFile = async (file: File): Promise<MediaFileProblem | null> => {
  const result = await checkMediaFile(file);
  return result.state === "ok" ? null : getMediaFileProblem(result);
};

/** Null when the picture is fine, or is of a kind that can't be shown here at all, such as HEIC. */
export const checkPhotoFile = async (file: File): Promise<MediaFileProblem | null> => {
  const result = await checkMediaFile(file);
  if (result.state !== "ok") return getMediaFileProblem(result);
  if (!/\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name)) return null;
  try {
    const bytes = await readRange(file, 0, file.size);
    (await createImageBitmap(new Blob([bytes]))).close();
    return null;
  } catch {
    return { cause: "The picture is damaged, so it can't be read.", advice: COPY_AGAIN };
  }
};
