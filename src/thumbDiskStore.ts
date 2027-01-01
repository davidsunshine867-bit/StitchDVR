import type { VideoFile } from "./types";
import { isTauriDesktop } from "./platformFs";

/**
 * Finished thumbnails on disk (thumb_store.rs), so that they survive a restart and the memory only
 * has to hold the ones in use. Without the desktop program everything here answers "not stored".
 */

const WRITE_DELAY_MS = 250;
const MAX_KEYS_PER_CALL = 2000;

const getKey = (video: VideoFile, variant: string): string | null => {
  const path = video.absolutePath || (video.file as { __tauriPath?: string } | undefined)?.__tauriPath;
  // A changed file or another quality level is another thumbnail
  return path ? [path, video.size, video.lastModified, variant].join("|") : null;
};

/** What is known without asking the disk again, by quality level and video id. */
const knownByVariant = new Map<string, Map<string, boolean>>();
const getKnown = (variant: string): Map<string, boolean> => {
  let known = knownByVariant.get(variant);
  if (!known) {
    known = new Map();
    knownByVariant.set(variant, known);
  }
  return known;
};

let isDriveFull = false;

/** Call after the store was cleared or moved: each picture is looked up again. */
export const forgetStoredThumbs = (): void => {
  knownByVariant.clear();
  isDriveFull = false;
};

/** False without the desktop program, and while the drive has too little space left. */
export const canStoreThumbs = (): boolean => isTauriDesktop() && !isDriveFull;

export const isThumbStored = (video: VideoFile, variant: string): boolean =>
  knownByVariant.get(variant)?.get(video.id) === true;

/** True while the disk may still have it: the answer is not known yet, or it is yes. */
export const mayThumbBeStored = (video: VideoFile, variant: string): boolean =>
  isTauriDesktop() && getKey(video, variant) !== null && knownByVariant.get(variant)?.get(video.id) !== false;

const call = async <T>(command: string, args: Record<string, unknown> | Uint8Array): Promise<T> => {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
};

/** Finds out which of these are stored, so that `isThumbStored` can tell. */
export async function lookUpStoredThumbs(videos: VideoFile[], variant: string): Promise<void> {
  if (!isTauriDesktop()) return;
  const known = getKnown(variant);
  const unknown = videos.filter((v) => !known.has(v.id) && getKey(v, variant));
  for (let i = 0; i < unknown.length; i += MAX_KEYS_PER_CALL) {
    const part = unknown.slice(i, i + MAX_KEYS_PER_CALL);
    try {
      const found = await call<boolean[]>("thumb_store_has", { keys: part.map((v) => getKey(v, variant)!) });
      // One that was written in the meantime stays known
      part.forEach((v, n) => known.set(v.id, known.get(v.id) || found?.[n] === true));
    } catch (err) {
      console.warn("Thumbnail store lookup failed:", err);
      return;
    }
  }
}

/** Splits `[length, bytes]` pairs with little-endian 32-bit lengths. */
function unpack(buffer: ArrayBuffer): Uint8Array[] {
  const view = new DataView(buffer);
  const parts: Uint8Array[] = [];
  for (let at = 0; at + 4 <= buffer.byteLength; ) {
    const length = view.getUint32(at, true);
    parts.push(new Uint8Array(buffer, at + 4, length));
    at += 4 + length;
  }
  return parts;
}

function pack(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + 4 + p.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const part of parts) {
    view.setUint32(at, part.length, true);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return out;
}

const toDataUrl = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:image/jpeg;base64,${btoa(binary)}`;
};

interface PendingRead {
  video: VideoFile;
  key: string;
  variant: string;
  resolve: (url: string | null) => void;
}
let pendingReads: PendingRead[] = [];

/** Reads a stored thumbnail. Everything asked for in one go is read in one call. */
export function readStoredThumb(video: VideoFile, variant: string): Promise<string | null> {
  const key = getKey(video, variant);
  if (!key || !mayThumbBeStored(video, variant)) return Promise.resolve(null);
  return new Promise((resolve) => {
    pendingReads.push({ video, key, variant, resolve });
    if (pendingReads.length === 1) queueMicrotask(() => void flushReads());
  });
}

async function flushReads(): Promise<void> {
  const reads = pendingReads;
  pendingReads = [];
  try {
    const parts = unpack(await call<ArrayBuffer>("thumb_store_read", { keys: reads.map((r) => r.key) }));
    reads.forEach((read, i) => {
      const bytes = parts[i];
      const isThere = Boolean(bytes && bytes.length > 0);
      getKnown(read.variant).set(read.video.id, isThere);
      read.resolve(isThere ? toDataUrl(bytes) : null);
    });
  } catch (err) {
    console.warn("Could not read stored thumbnails:", err);
    reads.forEach((read) => read.resolve(null));
  }
}

let pendingWrites: Array<{ id: string; variant: string; key: string; bytes: Uint8Array }> = [];
let writeTimer: number | null = null;

/** Stores a finished thumbnail. Only JPEG data can be stored, not the address of an original file. */
export function storeThumb(video: VideoFile, variant: string, dataUrl: string): void {
  const key = isTauriDesktop() ? getKey(video, variant) : null;
  const base64 = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl)?.[1];
  if (!key || !base64) return;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  pendingWrites.push({ id: video.id, variant, key, bytes });
  // Known at once, so that nobody makes it a second time while it is being written
  getKnown(variant).set(video.id, true);
  if (writeTimer === null) writeTimer = window.setTimeout(() => void flushWrites(), WRITE_DELAY_MS);
}

async function flushWrites(): Promise<void> {
  const writes = pendingWrites;
  pendingWrites = [];
  writeTimer = null;
  let isStored = false;
  try {
    const encoder = new TextEncoder();
    const packed = pack(writes.flatMap((w) => [encoder.encode(w.key), w.bytes]));
    isStored = await call<boolean>("thumb_store_write", packed);
    isDriveFull = !isStored;
  } catch (err) {
    console.warn("Could not store thumbnails:", err);
  }
  if (!isStored) writes.forEach(({ id, variant }) => getKnown(variant).set(id, false));
}
