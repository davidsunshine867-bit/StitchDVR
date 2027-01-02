import { VideoFile } from "./types";
import {
  MediaFileDetailsInfo,
  getMediaFileDetails,
  isTauriDesktop,
  readNativeFileSlice,
} from "./platformFs";
import {
  ThumbnailPrioritization,
  isBackgroundProcessingPaused,
  isPhoto,
} from "./utils";
import {
  GpsCoordinates,
  extractRealMediaGps,
  formatGpsCoordinates,
  normalizeGpsInput,
  parseGpsString,
  reverseGeocodeCoords,
} from "./gpsUtils";
import { getManualGpsOverride } from "./gpsManualStore";

const MAX_DETAILS_CACHE_ENTRIES = 15_000;
const detailsCache = new Map<string, MediaFileDetailsInfo>();
function setDetailsCacheEntry(key: string, info: MediaFileDetailsInfo): void {
  if (!key) return;
  if (detailsCache.has(key)) {
    detailsCache.delete(key);
  } else if (detailsCache.size >= MAX_DETAILS_CACHE_ENTRIES) {
    const oldest = detailsCache.keys().next().value;
    if (oldest !== undefined) detailsCache.delete(oldest);
  }
  detailsCache.set(key, info);
}
const inFlightPromises = new Map<string, Promise<MediaFileDetailsInfo | null>>();

interface ProbeQueueItem {
  video: VideoFile;
  key: string;
  priority: boolean;
  resolve: (val: MediaFileDetailsInfo | null) => void;
}

const probeQueue: ProbeQueueItem[] = [];
const queuedKeys = new Set<string>();
let activeProbes = 0;
const MAX_CONCURRENT_PROBES = 2;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

export const MEDIA_DETAILS_UPDATED_EVENT = "media-details-updated";

export function getMediaDetailsCacheKey(v: VideoFile): string {
  const raw =
    v.absolutePath ||
    (v.file as any)?.__tauriPath ||
    (v.file as any)?.absolutePath ||
    "";
  return raw ? raw.replace(/\\/g, "/").toLowerCase() : v.id;
}

export function getCachedMediaDetails(v: VideoFile): MediaFileDetailsInfo | null {
  const key = getMediaDetailsCacheKey(v);
  return detailsCache.get(key) || detailsCache.get(v.id) || null;
}

export function formatGpsValue(
  gps?: { lat: number; lng: number } | string | null,
): string | null {
  const normalized = normalizeGpsInput(gps);
  return formatGpsCoordinates(normalized);
}

export function parseGpsLatLng(
  locText: string | null | undefined,
): GpsCoordinates | null {
  return parseGpsString(locText);
}

export function getEffectiveGpsCoords(
  v: VideoFile,
  details?: MediaFileDetailsInfo | null,
): GpsCoordinates | null {
  const manual = getManualGpsOverride(v);
  if (manual) {
    return { lat: manual.lat, lng: manual.lng };
  }
  const det = details ?? getCachedMediaDetails(v);
  if (det?.gpsCoordinates) {
    const parsed = parseGpsString(det.gpsCoordinates);
    if (parsed) return parsed;
  }
  return normalizeGpsInput(v.gps);
}

export function updateCachedMediaDetailsGps(
  v: VideoFile,
  coords: GpsCoordinates | null,
): void {
  const key = getMediaDetailsCacheKey(v);
  const existing = detailsCache.get(key) || detailsCache.get(v.id);
  const gpsCoordinates = coords ? formatGpsCoordinates(coords) : null;
  if (existing) {
    const next: MediaFileDetailsInfo = { ...existing, gpsCoordinates };
    setDetailsCacheEntry(key, next);
    setDetailsCacheEntry(v.id, next);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(MEDIA_DETAILS_UPDATED_EVENT, {
        detail: { key, videoId: v.id, details: existing ? { ...existing, gpsCoordinates } : null },
      }),
    );
  }
}

export function updateCachedMediaDetailsDateTaken(
  v: VideoFile,
  timestampMs: number,
): void {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return;
  const d = new Date(timestampMs);
  if (isNaN(d.getTime())) return;
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const exifTag =
    `${d.getFullYear()}:${pad2(d.getMonth() + 1)}:${pad2(d.getDate())} ` +
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

  const key = getMediaDetailsCacheKey(v);
  const existing = detailsCache.get(key) || detailsCache.get(v.id);
  const nameStr = v.name || "media";
  const extMatch = nameStr.match(/\.([^.]+)$/);
  const next: MediaFileDetailsInfo = existing
    ? { ...existing, creationTimeTag: exifTag, createdMs: timestampMs }
    : {
        path: v.absolutePath || v.relativePath || nameStr,
        name: nameStr,
        extension: extMatch ? extMatch[1].toLowerCase() : "",
        isPhoto: isPhoto(v.file as any),
        sizeBytes: v.size || 0,
        modifiedMs: v.lastModified || timestampMs,
        createdMs: timestampMs,
        width: null,
        height: null,
        fps: null,
        codec: null,
        bitrateKbps: null,
        durationSec: v.duration || null,
        creationTimeTag: exifTag,
        gpsCoordinates: null,
        cameraModel: null,
      };
  setDetailsCacheEntry(key, next);
  setDetailsCacheEntry(v.id, next);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(MEDIA_DETAILS_UPDATED_EVENT, {
        detail: { key, videoId: v.id, details: next },
      }),
    );
  }
}

export function getEffectiveLocationLabel(
  v: VideoFile,
  details?: MediaFileDetailsInfo | null,
): string | null {
  const manual = getManualGpsOverride(v);
  if (manual?.locationName && manual.locationName.trim()) {
    return manual.locationName.trim();
  }
  const coords = getEffectiveGpsCoords(v, details);
  if (!coords) return null;
  if (v.locationName && v.locationName.trim()) return v.locationName.trim();
  return reverseGeocodeCoords(coords).label;
}

export function getEffectiveLocationText(
  v: VideoFile,
  details?: MediaFileDetailsInfo | null,
): string {
  const coords = getEffectiveGpsCoords(v, details);
  if (!coords) return "";
  const coordStr = formatGpsCoordinates(coords) || "";
  const label = getEffectiveLocationLabel(v, details);
  return label ? `${label} (${coordStr})` : coordStr;
}

export function parseFlexibleTimestampMs(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // EXIF format "YYYY:MM:DD HH:mm:ss"
  const exifMatch = trimmed.match(
    /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/,
  );
  if (exifMatch) {
    const ts = new Date(
      parseInt(exifMatch[1], 10),
      parseInt(exifMatch[2], 10) - 1,
      parseInt(exifMatch[3], 10),
      parseInt(exifMatch[4], 10),
      parseInt(exifMatch[5], 10),
      parseInt(exifMatch[6], 10),
    ).getTime();
    return isFinite(ts) && ts > 0 ? ts : null;
  }
  const parsed = Date.parse(trimmed);
  return isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function getEffectiveDateTakenMs(
  v: VideoFile,
  details?: MediaFileDetailsInfo | null,
): number {
  const det = details ?? getCachedMediaDetails(v);
  const tagMs = parseFlexibleTimestampMs(det?.creationTimeTag);
  if (tagMs) return tagMs;
  if (v.startTime && v.startTime > 0) return v.startTime;
  if (det?.createdMs && det.createdMs > 0) return det.createdMs;
  return v.lastModified || 0;
}

export function getEffectiveResolution(
  v: VideoFile,
  details?: MediaFileDetailsInfo | null,
): { width: number; height: number; pixels: number } | null {
  const det = details ?? getCachedMediaDetails(v);
  if (det?.width && det?.height && det.width > 0 && det.height > 0) {
    return {
      width: det.width,
      height: det.height,
      pixels: det.width * det.height,
    };
  }
  return null;
}

export function getEffectiveFps(
  v: VideoFile,
  details?: MediaFileDetailsInfo | null,
): number | null {
  const det = details ?? getCachedMediaDetails(v);
  if (det?.fps && det.fps > 0) return det.fps;
  if (v.fps && v.fps > 0) return v.fps;
  return null;
}

export function getEffectiveBitrateKbps(
  v: VideoFile,
  details?: MediaFileDetailsInfo | null,
): number | null {
  const det = details ?? getCachedMediaDetails(v);
  if (det?.bitrateKbps && det.bitrateKbps > 0) return det.bitrateKbps;
  if (!isPhoto(v.file as any) && v.size > 0 && v.duration > 0) {
    return Math.round((v.size * 8) / 1000 / v.duration);
  }
  return null;
}

export function getEffectiveCameraModel(
  v: VideoFile,
  details?: MediaFileDetailsInfo | null,
): string {
  const det = details ?? getCachedMediaDetails(v);
  return (det?.cameraModel || v.cameraModel || "").trim();
}

async function readSliceFast(
  file: File,
  start: number,
  end: number,
  timeoutMs = 1500,
): Promise<ArrayBuffer> {
  const safeStart = Math.max(0, start);
  const safeEnd = Math.min(file.size || end, Math.max(safeStart, end));
  if (safeEnd <= safeStart) return new ArrayBuffer(0);
  const tauriPath = (file as any)?.__tauriPath || (file as any)?.absolutePath;
  const p = tauriPath
    ? readNativeFileSlice(tauriPath, safeStart, safeEnd)
    : file.slice(safeStart, safeEnd).arrayBuffer();
  return await Promise.race([
    p,
    new Promise<ArrayBuffer>((_, rej) =>
      setTimeout(() => rej(new Error("read slice timeout")), timeoutMs),
    ),
  ]);
}

function readAsciiString(
  view: DataView,
  offset: number,
  maxBytes: number,
): string {
  let out = "";
  const limit = Math.min(view.byteLength, offset + maxBytes);
  for (let i = offset; i < limit; i++) {
    const c = view.getUint8(i);
    if (c === 0) break;
    if (c >= 32 && c < 127) out += String.fromCharCode(c);
  }
  return out.trim();
}

function readExifValueString(
  view: DataView,
  tiffOffset: number,
  entryOffset: number,
  littleEndian: boolean,
): string {
  const count = view.getUint32(entryOffset + 4, littleEndian);
  if (count === 0 || count > 256) return "";
  if (count <= 4) {
    return readAsciiString(view, entryOffset + 8, count);
  }
  const rel = view.getUint32(entryOffset + 8, littleEndian);
  const abs = tiffOffset + rel;
  if (abs < 0 || abs >= view.byteLength) return "";
  return readAsciiString(view, abs, count);
}

async function extractJpegExifDimensionsAndTime(file: File): Promise<{
  creationTimeTag: string | null;
  width: number | null;
  height: number | null;
}> {
  const res = {
    creationTimeTag: null as string | null,
    width: null as number | null,
    height: null as number | null,
  };
  try {
    const sizeLimit = file.size > 0 ? Math.min(file.size, 131072) : 131072;
    const buf = await readSliceFast(file, 0, sizeLimit, 1200);
    const view = new DataView(buf);
    if (view.byteLength < 16 || view.getUint16(0) !== 0xffd8) return res;

    let offset = 2;
    while (offset < view.byteLength - 4) {
      const marker = view.getUint16(offset);
      offset += 2;
      if (marker === 0xffda || marker === 0xffd9) break;
      if (offset + 2 > view.byteLength) break;
      const segLen = view.getUint16(offset);
      if (segLen < 2) break;

      if (
        (marker === 0xffc0 || marker === 0xffc2) &&
        offset + 7 <= view.byteLength
      ) {
        const h = view.getUint16(offset + 3);
        const w = view.getUint16(offset + 5);
        if (w > 0 && h > 0) {
          res.width = w;
          res.height = h;
        }
      }

      if (marker === 0xffe1 && offset + 8 <= view.byteLength) {
        const hdr = offset + 2;
        const exifSig = String.fromCharCode(
          view.getUint8(hdr),
          view.getUint8(hdr + 1),
          view.getUint8(hdr + 2),
          view.getUint8(hdr + 3),
        );
        if (exifSig === "Exif") {
          const tiffOffset = hdr + 6;
          if (tiffOffset + 8 <= view.byteLength) {
            const byteOrder = view.getUint16(tiffOffset);
            if (byteOrder === 0x4949 || byteOrder === 0x4d4d) {
              const le = byteOrder === 0x4949;
              const ifd0 = tiffOffset + view.getUint32(tiffOffset + 4, le);
              let exifIfd: number | null = null;

              if (ifd0 >= 0 && ifd0 + 2 <= view.byteLength) {
                const count = view.getUint16(ifd0, le);
                for (
                  let i = 0, p = ifd0 + 2;
                  i < count && p + 12 <= view.byteLength;
                  i++, p += 12
                ) {
                  const tag = view.getUint16(p, le);
                  if (tag === 0x0132 && !res.creationTimeTag) {
                    res.creationTimeTag =
                      readExifValueString(view, tiffOffset, p, le) || null;
                  } else if (tag === 0x8769) {
                    exifIfd = tiffOffset + view.getUint32(p + 8, le);
                  }
                }
              }

              if (exifIfd !== null && exifIfd + 2 <= view.byteLength) {
                const count = view.getUint16(exifIfd, le);
                for (
                  let i = 0, p = exifIfd + 2;
                  i < count && p + 12 <= view.byteLength;
                  i++, p += 12
                ) {
                  const tag = view.getUint16(p, le);
                  if (tag === 0x9003 || tag === 0x9004) {
                    const dt = readExifValueString(view, tiffOffset, p, le);
                    if (dt) res.creationTimeTag = dt;
                  } else if (tag === 0xa002 && !res.width) {
                    const valType = view.getUint16(p + 2, le);
                    res.width =
                      valType === 3
                        ? view.getUint16(p + 8, le)
                        : view.getUint32(p + 8, le);
                  } else if (tag === 0xa003 && !res.height) {
                    const valType = view.getUint16(p + 2, le);
                    res.height =
                      valType === 3
                        ? view.getUint16(p + 8, le)
                        : view.getUint32(p + 8, le);
                  }
                }
              }
            }
          }
        }
      }
      offset += segLen;
    }
  } catch {
    // Ignore EXIF dimension/date probe errors
  }
  return res;
}

async function probeBrowserVideoDimensions(file: File): Promise<{
  width: number | null;
  height: number | null;
  durationSec: number | null;
}> {
  if (typeof document === "undefined" || !file || (file as any).__tauriPath) {
    return { width: null, height: null, durationSec: null };
  }
  return await new Promise((resolve) => {
    let settled = false;
    const vid = document.createElement("video");
    let objUrl = "";
    const cleanup = () => {
      if (objUrl) {
        try {
          URL.revokeObjectURL(objUrl);
        } catch {}
      }
      vid.removeAttribute("src");
      vid.load();
    };
    const done = (
      width: number | null,
      height: number | null,
      durationSec: number | null,
    ) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve({ width, height, durationSec });
    };
    const timer = window.setTimeout(() => done(null, null, null), 2500);
    vid.preload = "metadata";
    vid.muted = true;
    vid.onloadedmetadata = () => {
      done(
        vid.videoWidth > 0 ? vid.videoWidth : null,
        vid.videoHeight > 0 ? vid.videoHeight : null,
        isFinite(vid.duration) && vid.duration > 0 ? vid.duration : null,
      );
    };
    vid.onerror = () => done(null, null, null);
    try {
      objUrl = URL.createObjectURL(file);
      vid.src = objUrl;
    } catch {
      done(null, null, null);
    }
  });
}

async function probeBrowserPhotoDimensions(file: File): Promise<{
  width: number | null;
  height: number | null;
}> {
  if (typeof Image === "undefined" || !file || (file as any).__tauriPath) {
    return { width: null, height: null };
  }
  return await new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    let objUrl = "";
    const done = (width: number | null, height: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (objUrl) {
        try {
          URL.revokeObjectURL(objUrl);
        } catch {}
      }
      resolve({ width, height });
    };
    const timer = window.setTimeout(() => done(null, null), 2500);
    img.onload = () =>
      done(
        img.naturalWidth > 0 ? img.naturalWidth : null,
        img.naturalHeight > 0 ? img.naturalHeight : null,
      );
    img.onerror = () => done(null, null);
    try {
      objUrl = URL.createObjectURL(file);
      img.src = objUrl;
    } catch {
      done(null, null);
    }
  });
}

async function probeSingleMediaDetails(
  v: VideoFile,
): Promise<MediaFileDetailsInfo | null> {
  const isPic = isPhoto(v.file as any) || isPhoto(v.name);
  const absPath =
    v.absolutePath ||
    (v.file as any)?.__tauriPath ||
    (v.file as any)?.absolutePath ||
    "";

  let info: MediaFileDetailsInfo | null = null;

  if (isTauriDesktop() && absPath) {
    try {
      info = await getMediaFileDetails(absPath);
    } catch {
      info = null;
    }
  }

  if (!info) {
    const dotIdx = v.name.lastIndexOf(".");
    info = {
      path: absPath || v.relativePath || v.name,
      name: v.name,
      extension: dotIdx >= 0 ? v.name.slice(dotIdx + 1).toLowerCase() : "",
      isPhoto: isPic,
      sizeBytes: v.size || v.file?.size || 0,
      modifiedMs: v.lastModified || v.file?.lastModified || 0,
      createdMs: v.startTime || v.lastModified || 0,
      width: null,
      height: null,
      fps: v.fps || null,
      codec: null,
      bitrateKbps:
        !isPic && v.size > 0 && v.duration > 0
          ? Math.round((v.size * 8) / 1000 / v.duration)
          : null,
      durationSec: isPic ? null : v.duration || null,
      creationTimeTag: null,
      gpsCoordinates: formatGpsValue(v.gps),
      cameraModel: v.cameraModel || null,
    };
  }

  // Validate any GPS string returned from backend; reject invalid/Null Island
  const parsedBackendGps = info.gpsCoordinates
    ? parseGpsString(info.gpsCoordinates)
    : null;
  let validatedGpsStr = parsedBackendGps
    ? formatGpsCoordinates(parsedBackendGps)
    : formatGpsValue(v.gps);

  // Extract real embedded GPS & camera metadata across all photo/video containers if missing
  if ((!validatedGpsStr || !info.cameraModel) && v.file) {
    const realGpsRes = await extractRealMediaGps(v.file, absPath);
    if (!validatedGpsStr && realGpsRes.gps) {
      validatedGpsStr = formatGpsCoordinates(realGpsRes.gps);
    }
    if (!info.cameraModel && realGpsRes.cameraModel) {
      info = { ...info, cameraModel: realGpsRes.cameraModel };
    }
  }

  // Enrich photo with EXIF Dimensions / CreationTime if needed
  if (
    isPic &&
    v.file &&
    (/\.(jpe?g)$/i.test(v.name) || v.file.type === "image/jpeg") &&
    (!info.width || !info.creationTimeTag)
  ) {
    const exif = await extractJpegExifDimensionsAndTime(v.file);
    info = {
      ...info,
      creationTimeTag: info.creationTimeTag || exif.creationTimeTag,
      width: info.width || exif.width,
      height: info.height || exif.height,
    };
  }

  if (isPic && (!info.width || !info.height) && v.file) {
    const dims = await probeBrowserPhotoDimensions(v.file);
    if (dims.width && dims.height) {
      info = { ...info, width: dims.width, height: dims.height };
    }
  } else if (
    !isPic &&
    (!info.width || !info.height) &&
    v.file &&
    !isTauriDesktop()
  ) {
    const dims = await probeBrowserVideoDimensions(v.file);
    if (dims.width && dims.height) {
      info = {
        ...info,
        width: dims.width,
        height: dims.height,
        durationSec: info.durationSec || dims.durationSec,
      };
    }
  }

  info = {
    ...info,
    fps: info.fps || v.fps || null,
    gpsCoordinates: validatedGpsStr || null,
    cameraModel: info.cameraModel || v.cameraModel || null,
  };

  return info;
}

function scheduleQueueDrain(delayMs: number) {
  if (retryTimer !== null) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    processProbeQueue();
  }, delayMs);
}

function processProbeQueue() {
  if (activeProbes >= MAX_CONCURRENT_PROBES || probeQueue.length === 0) return;

  if (isBackgroundProcessingPaused()) {
    scheduleQueueDrain(500);
    return;
  }

  const next = probeQueue[0];
  if (
    !next.priority &&
    (ThumbnailPrioritization.isPlaying ||
      ThumbnailPrioritization.isFullscreenPriorityActive)
  ) {
    scheduleQueueDrain(750);
    return;
  }

  probeQueue.shift();
  queuedKeys.delete(next.key);
  activeProbes++;

  probeSingleMediaDetails(next.video)
    .then((result) => {
      if (result) {
        setDetailsCacheEntry(next.key, result);
        setDetailsCacheEntry(next.video.id, result);
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(MEDIA_DETAILS_UPDATED_EVENT, {
              detail: { key: next.key, videoId: next.video.id, details: result },
            }),
          );
        }
      }
      inFlightPromises.delete(next.key);
      next.resolve(result);
    })
    .catch(() => {
      inFlightPromises.delete(next.key);
      next.resolve(null);
    })
    .finally(() => {
      activeProbes = Math.max(0, activeProbes - 1);
      processProbeQueue();
    });

  if (activeProbes < MAX_CONCURRENT_PROBES && probeQueue.length > 0) {
    processProbeQueue();
  }
}

export function requestMediaFileDetails(
  v: VideoFile,
  priority: boolean = false,
  /** Reads the file even when its details are known. */
  isForced: boolean = false,
): Promise<MediaFileDetailsInfo | null> {
  const key = getMediaDetailsCacheKey(v);
  const existing = detailsCache.get(key) || detailsCache.get(v.id);
  if (existing && !isForced) return Promise.resolve(existing);

  const inFlight = inFlightPromises.get(key);
  if (inFlight) return inFlight;

  const promise = new Promise<MediaFileDetailsInfo | null>((resolve) => {
    const item: ProbeQueueItem = { video: v, key, priority, resolve };
    if (!queuedKeys.has(key)) {
      queuedKeys.add(key);
      if (priority) probeQueue.unshift(item);
      else probeQueue.push(item);
    } else {
      resolve(null);
      return;
    }
    processProbeQueue();
  });

  inFlightPromises.set(key, promise);
  return promise;
}
