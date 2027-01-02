import type { VideoFile } from "./types";
import { isTauriDesktop } from "./platformFs";

/**
 * Finished thumbnails, filmstrips and scrub bar pictures on disk (thumb_store.rs), so that they survive
 * closing an album or the program, and the memory only has to hold the ones in use. Without the desktop program everything here answers "not stored".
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
  forgetListeners.forEach((listener) => listener());
};

const forgetListeners = new Set<() => void>();
/** For lists of stored pictures that are kept elsewhere. */
export const onStoreForgotten = (listener: () => void): void => {
  forgetListeners.add(listener);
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

/** For a file instead of a library entry. Null when it has no place on the disk. */
export const getFileStoreKey = (file: File, variant: string): string | null => {
  const f = file as { __steamDashCachedPath?: string; __tauriPath?: string; absolutePath?: string; __modifiedMs?: number };
  const path = f.__steamDashCachedPath || f.__tauriPath || f.absolutePath;
  if (!path || !isTauriDesktop()) return null;
  return [path, file.size, f.__modifiedMs ?? file.lastModified, variant].join("|");
};

let pendingReads: Array<{ key: string; resolve: (bytes: Uint8Array | null) => void }> = [];

/** Reads what is stored under a key, or null. Everything asked for in one go is read in one call. */
export function readStoredBytes(key: string): Promise<Uint8Array | null> {
  const unwritten = pendingWrites.get(key);
  if (unwritten) return Promise.resolve(unwritten.bytes);
  return new Promise((resolve) => {
    pendingReads.push({ key, resolve });
    if (pendingReads.length === 1) queueMicrotask(() => void flushReads());
  });
}

async function flushReads(): Promise<void> {
  const reads = pendingReads;
  pendingReads = [];
  try {
    const parts = unpack(await call<ArrayBuffer>("thumb_store_read", { keys: reads.map((r) => r.key) }));
    reads.forEach((read, i) => read.resolve(parts[i]?.length > 0 ? parts[i] : null));
  } catch (err) {
    console.warn("Could not read stored thumbnails:", err);
    reads.forEach((read) => read.resolve(null));
  }
}

/** Reads a stored thumbnail. */
export async function readStoredThumb(video: VideoFile, variant: string): Promise<string | null> {
  const key = getKey(video, variant);
  if (!key || !mayThumbBeStored(video, variant)) return null;
  const bytes = await readStoredBytes(key);
  getKnown(variant).set(video.id, bytes !== null);
  return bytes && toDataUrl(bytes);
}

const MAX_PENDING_WRITES = 1000;
const WRITE_BATCH_SIZE = 64;
const pendingWrites = new Map<string, { bytes: Uint8Array; onFailed?: () => void }>();
let writeTimer: number | null = null;
let isFlushingWrites = false;

/** Stores something that can be made again at any time. */
export function storeBytes(key: string, bytes: Uint8Array, onFailed?: () => void): void {
  if (!pendingWrites.has(key) && pendingWrites.size >= MAX_PENDING_WRITES) {
    const oldestKey = pendingWrites.keys().next().value;
    if (oldestKey !== undefined) {
      const evicted = pendingWrites.get(oldestKey);
      pendingWrites.delete(oldestKey);
      evicted?.onFailed?.();
    }
  }
  pendingWrites.set(key, { bytes, onFailed });
  if (writeTimer === null && !isFlushingWrites) {
    writeTimer = window.setTimeout(() => void flushWrites(), WRITE_DELAY_MS);
  }
}

const jpegFromDataUrl = (dataUrl: string): Uint8Array | null => {
  const base64 = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl)?.[1];
  if (!base64) return null;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

/** Stores a finished thumbnail. Only JPEG data can be stored, not the address of an original file. */
export function storeThumb(video: VideoFile, variant: string, dataUrl: string): void {
  const key = isTauriDesktop() ? getKey(video, variant) : null;
  const bytes = key && jpegFromDataUrl(dataUrl);
  if (!key || !bytes) return;
  storeBytes(key, bytes, () => getKnown(variant).set(video.id, false));
  // Known at once, so that nobody makes it a second time while it is being written
  getKnown(variant).set(video.id, true);
}

async function flushWrites(): Promise<void> {
  if (writeTimer !== null) {
    window.clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (isFlushingWrites || pendingWrites.size === 0) return;
  const writes: Array<[string, { bytes: Uint8Array; onFailed?: () => void }]> = [];
  for (const entry of pendingWrites) {
    writes.push(entry);
    pendingWrites.delete(entry[0]);
    if (writes.length >= WRITE_BATCH_SIZE) break;
  }
  if (writes.length === 0) return;
  isFlushingWrites = true;
  let isStored = false;
  try {
    const encoder = new TextEncoder();
    const packed = pack(writes.flatMap(([key, { bytes }]) => [encoder.encode(key), bytes]));
    isStored = await call<boolean>("thumb_store_write", packed);
    isDriveFull = !isStored;
  } catch (err) {
    console.warn("Could not store thumbnails:", err);
  } finally {
    isFlushingWrites = false;
  }
  if (!isStored) writes.forEach(([, { onFailed }]) => onFailed?.());
  if (pendingWrites.size > 0 && writeTimer === null) {
    writeTimer = window.setTimeout(() => void flushWrites(), WRITE_DELAY_MS);
  }
}

// ---- Pictures with a note, such as how many frames a filmstrip has ----

/** The note comes in front of the picture as length and JSON. */
export function storePicture(key: string, dataUrl: string, note: object): void {
  const jpeg = jpegFromDataUrl(dataUrl);
  if (jpeg) storeBytes(key, pack([new TextEncoder().encode(JSON.stringify(note)), jpeg]));
}

export async function readPicture<T>(key: string): Promise<{ url: string; note: T } | null> {
  const bytes = await readStoredBytes(key);
  if (!bytes) return null;
  try {
    const [note, jpeg] = unpack(bytes.slice().buffer);
    return { url: toDataUrl(jpeg), note: JSON.parse(new TextDecoder().decode(note)) as T };
  } catch {
    return null;
  }
}
