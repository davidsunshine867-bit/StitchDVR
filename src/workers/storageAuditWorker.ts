// Measures the app database and adds up the albums away from the page: with 200,000 files, reading
// the stored lists would hold the window up for seconds.
import { get, keys } from 'idb-keyval';
import { ALBUM_MEDIA_PREFIX, classifyDbKey, driveOf } from '../services/storageKeys';

export interface AlbumDiskUse {
  files: number;
  videos: number;
  photos: number;
  bytes: number;
  durationSec: number;
  byDrive: Record<string, number>;
}

export interface DriveUse {
  files: number;
  bytes: number;
}

export interface StorageAuditResult {
  entries: Array<{ key: string; bytes: number }>;
  albums: Record<string, AlbumDiskUse>;
  /** Every file once, also when it is in several albums. */
  drives: Record<string, DriveUse>;
}

const PHOTO_RE = /\.(jpe?g|png|heic|heif|gif|webp|bmp|tiff?|avif|svg)$/i;

/** About what it takes up when stored. Nothing is copied, so a big list costs no extra memory. */
const estimateBytes = (value: unknown): number => {
  if (typeof value === 'string') return value.length + 2;
  if (value === null || typeof value !== 'object') return typeof value === 'number' ? 8 : 1;
  if (value instanceof Blob) return value.size;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength;
  let bytes = 4;
  if (Array.isArray(value)) {
    for (const item of value) bytes += estimateBytes(item);
  } else if (value instanceof Map || value instanceof Set) {
    for (const item of value) bytes += estimateBytes(item);
  } else {
    for (const key in value) bytes += key.length + 2 + estimateBytes((value as Record<string, unknown>)[key]);
  }
  return bytes;
};

interface StoredEntry {
  name?: string;
  size?: number;
  duration?: number;
  absolutePath?: string;
}

const audit = async (): Promise<StorageAuditResult> => {
  const result: StorageAuditResult = { entries: [], albums: {}, drives: {} };
  const seen = new Set<string>();
  for (const rawKey of await keys()) {
    const key = String(rawKey);
    // The saved folder permissions cannot be measured, and are tiny
    if (classifyDbKey(key) === 'idb_handles') {
      result.entries.push({ key, bytes: 512 });
      continue;
    }
    let value: unknown;
    try {
      value = await get(rawKey);
    } catch {
      result.entries.push({ key, bytes: key.length });
      continue;
    }
    result.entries.push({ key, bytes: key.length + estimateBytes(value) });

    const files = key.startsWith(ALBUM_MEDIA_PREFIX) ? (value as { entries?: StoredEntry[] } | null)?.entries : null;
    if (!Array.isArray(files)) continue;
    const album: AlbumDiskUse = { files: 0, videos: 0, photos: 0, bytes: 0, durationSec: 0, byDrive: {} };
    for (const file of files) {
      const size = Number(file?.size) || 0;
      const drive = driveOf(file?.absolutePath);
      album.files += 1;
      if (PHOTO_RE.test(file?.name || '')) album.photos += 1;
      else {
        album.videos += 1;
        album.durationSec += Number(file?.duration) || 0;
      }
      album.bytes += size;
      album.byDrive[drive] = (album.byDrive[drive] || 0) + size;
      const path = file?.absolutePath?.toLowerCase().replace(/\//g, '\\');
      if (path) {
        if (seen.has(path)) continue;
        seen.add(path);
      }
      const total = (result.drives[drive] ||= { files: 0, bytes: 0 });
      total.files += 1;
      total.bytes += size;
    }
    result.albums[key.slice(ALBUM_MEDIA_PREFIX.length)] = album;
  }
  return result;
};

self.onmessage = () => {
  audit().then(
    (result) => self.postMessage({ result }),
    (err) => self.postMessage({ error: String(err) }),
  );
};
