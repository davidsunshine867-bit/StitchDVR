import { VideoFile } from "./types";
import { isTauriDesktop } from "./platformFs";
import {
  beginBackgroundQueueYield,
  endBackgroundQueueYield,
  safeLocalStorage,
} from "./utils";
import {
  markManualOverrideExifVerified,
} from "./gpsManualStore";
import { updateCachedMediaDetailsGps } from "./mediaDetailsCache";
import { reportAdvancedDiagnostic, reportDiagnostic } from "./diagnostics";

export const EXIFTOOL_BACKUP_SETTING_KEY = "stitch_dvr_exiftool_keep_backup_v1";
export const EXIFTOOL_BACKUP_SETTING_EVENT = "stitch-exiftool-backup-setting-changed";

export interface ExifToolSidecarStatus {
  available: boolean;
  source: "sidecar" | "path" | "missing" | string;
  binaryPath: string | null;
  version: string | null;
  expectedSidecarPath: string;
  installHint: string;
}

export interface WriteGpsMetadataTarget {
  video: VideoFile;
  lat: number;
  lng: number;
  alt?: number | null;
}

export interface WriteGpsFileResult {
  path: string;
  status: "written" | "skipped" | "failed" | string;
  containerKind: string;
  verified: boolean;
  verifiedLat: number | null;
  verifiedLng: number | null;
  verifiedAlt: number | null;
  backupKept: boolean;
  message: string;
}

export interface WriteGpsMetadataResponse {
  sidecarAvailable: boolean;
  binaryPath: string | null;
  total: number;
  written: number;
  verifiedCount: number;
  skipped: number;
  failed: number;
  results: WriteGpsFileResult[];
  message: string;
}

export function getKeepOriginalBackupSetting(): boolean {
  const raw = safeLocalStorage.getItem(EXIFTOOL_BACKUP_SETTING_KEY);
  return raw === null ? true : raw !== "false";
}

export function setKeepOriginalBackupSetting(keepBackup: boolean): void {
  safeLocalStorage.setItem(EXIFTOOL_BACKUP_SETTING_KEY, keepBackup ? "true" : "false");
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(EXIFTOOL_BACKUP_SETTING_EVENT, { detail: keepBackup }),
    );
  }
}

export function resolveVideoDiskPath(video: VideoFile): string {
  return (
    video.absolutePath ||
    (video.file as any)?.__tauriPath ||
    (video.file as any)?.absolutePath ||
    ""
  ).trim();
}

export async function checkExifToolSidecar(): Promise<ExifToolSidecarStatus> {
  if (!isTauriDesktop()) {
    return {
      available: false,
      source: "browser",
      binaryPath: null,
      version: null,
      expectedSidecarPath: "src-tauri/binaries/exiftool-x86_64-pc-windows-msvc.exe",
      installHint:
        "ExifTool metadata write-back requires the StitchDVR Desktop app.",
    };
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<ExifToolSidecarStatus>("check_exiftool_sidecar");
  } catch (err: any) {
    return {
      available: false,
      source: "error",
      binaryPath: null,
      version: null,
      expectedSidecarPath: "src-tauri/binaries/exiftool-x86_64-pc-windows-msvc.exe",
      installHint:
        err?.message ||
        "Unable to check ExifTool availability in this desktop build.",
    };
  }
}

export async function writeGpsMetadataBatch(
  targets: WriteGpsMetadataTarget[],
  keepOriginalBackup: boolean = getKeepOriginalBackupSetting(),
): Promise<WriteGpsMetadataResponse> {
  if (!isTauriDesktop()) {
    return {
      sidecarAvailable: false,
      binaryPath: null,
      total: targets.length,
      written: 0,
      verifiedCount: 0,
      skipped: 0,
      failed: targets.length,
      results: targets.map((t) => ({
        path: resolveVideoDiskPath(t.video) || t.video.name,
        status: "failed",
        containerKind: "",
        verified: false,
        verifiedLat: null,
        verifiedLng: null,
        verifiedAlt: null,
        backupKept: keepOriginalBackup,
        message: "Metadata file write-back is only available in StitchDVR Desktop.",
      })),
      message: "ExifTool write-back requires the Desktop runtime.",
    };
  }

  const validItems: Array<{
    target: WriteGpsMetadataTarget;
    path: string;
    lat: number;
    lng: number;
    alt: number | null;
  }> = [];

  for (const t of targets) {
    const path = resolveVideoDiskPath(t.video);
    if (!path) continue;
    validItems.push({
      target: t,
      path,
      lat: t.lat,
      lng: t.lng,
      alt:
        t.alt !== null && t.alt !== undefined && Number.isFinite(t.alt)
          ? t.alt
          : null,
    });
  }

  if (validItems.length === 0) {
    return {
      sidecarAvailable: true,
      binaryPath: null,
      total: targets.length,
      written: 0,
      verifiedCount: 0,
      skipped: targets.length,
      failed: 0,
      results: targets.map((t) => ({
        path: t.video.name,
        status: "skipped",
        containerKind: "",
        verified: false,
        verifiedLat: null,
        verifiedLng: null,
        verifiedAlt: null,
        backupKept: keepOriginalBackup,
        message: "No local disk path available for this item.",
      })),
      message: "No local files with writable disk paths selected.",
    };
  }

  beginBackgroundQueueYield();
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const response = await invoke<WriteGpsMetadataResponse>("write_gps_metadata", {
      request: {
        items: validItems.map((it) => ({
          path: it.path,
          lat: it.lat,
          lng: it.lng,
          alt: it.alt,
        })),
        keepOriginalBackup,
      },
    });

    // Update StitchDVR caches and verify markers for written files
    for (let i = 0; i < response.results.length; i++) {
      const r = response.results[i];
      const match = validItems[i];
      if (!match) continue;
      const vid = match.target.video;

      if (r.status === "written") {
        const verifiedLat = r.verifiedLat ?? match.lat;
        const verifiedLng = r.verifiedLng ?? match.lng;
        const verifiedAlt = r.verifiedAlt ?? match.alt;
        updateCachedMediaDetailsGps(vid, { lat: verifiedLat, lng: verifiedLng });
        if (r.verified) {
          await markManualOverrideExifVerified([vid], {
            lat: verifiedLat,
            lng: verifiedLng,
            alt: verifiedAlt,
          });
        }
      } else if (r.status === "failed") {
        reportDiagnostic("WARN", "ENGINE", `ExifTool write failed for ${vid.name}: ${r.message}`, {
          path: r.path,
          container: r.containerKind,
        });
        reportAdvancedDiagnostic("WARN", "ENGINE", `ExifTool write failed for ${vid.name}`, {
          path: r.path,
          message: r.message,
        });
      } else if (r.status === "skipped") {
        reportAdvancedDiagnostic("INFO", "ENGINE", `ExifTool skipped ${vid.name}: ${r.message}`, {
          path: r.path,
          container: r.containerKind,
        });
      }
    }

    reportDiagnostic("INFO", "ENGINE", response.message, {
      total: response.total,
      written: response.written,
      verified: response.verifiedCount,
      skipped: response.skipped,
      failed: response.failed,
      keepOriginalBackup,
    });
    reportAdvancedDiagnostic("INFO", "ENGINE", response.message, {
      binaryPath: response.binaryPath,
      keepOriginalBackup,
      results: response.results.slice(0, 25),
    });

    return response;
  } catch (err: any) {
    const msg = err?.message || String(err);
    reportDiagnostic("ERROR", "ENGINE", `ExifTool batch write failed: ${msg}`);
    reportAdvancedDiagnostic("ERROR", "ENGINE", `ExifTool batch write failed: ${msg}`);
    throw err;
  } finally {
    endBackgroundQueueYield();
  }
}

export interface WriteDateMetadataTarget {
  video: VideoFile;
  timestampMs: number;
}

export interface WriteDateFileResult {
  path: string;
  status: "written" | "skipped" | "failed" | string;
  containerKind: string;
  verified: boolean;
  verifiedTimestamp: string | null;
  backupKept: boolean;
  message: string;
}

export interface WriteDateMetadataResponse {
  available: boolean;
  binaryPath: string | null;
  total: number;
  written: number;
  verifiedCount: number;
  skipped: number;
  failed: number;
  results: WriteDateFileResult[];
  message: string;
}

function formatExifLocalParts(timestampMs: number): {
  localTimestampExif: string;
  utcTimestampExif: string;
  utcOffset: string;
} {
  const d = new Date(timestampMs);
  const pad2 = (n: number) => String(n).padStart(2, "0");

  const localTimestampExif =
    `${d.getFullYear()}:${pad2(d.getMonth() + 1)}:${pad2(d.getDate())} ` +
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

  const utcTimestampExif =
    `${d.getUTCFullYear()}:${pad2(d.getUTCMonth() + 1)}:${pad2(d.getUTCDate())} ` +
    `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;

  // getTimezoneOffset() is minutes behind UTC (e.g., -300 for UTC+5, +300 for UTC-5)
  const totalMinEast = -d.getTimezoneOffset();
  const sign = totalMinEast >= 0 ? "+" : "-";
  const absMin = Math.abs(totalMinEast);
  const utcOffset = `${sign}${pad2(Math.floor(absMin / 60))}:${pad2(absMin % 60)}`;

  return { localTimestampExif, utcTimestampExif, utcOffset };
}

export async function writeDateMetadataBatch(
  targets: WriteDateMetadataTarget[],
  keepOriginalBackup: boolean = getKeepOriginalBackupSetting(),
  onProgress?: (filesDone: number) => void,
): Promise<WriteDateMetadataResponse> {
  if (!isTauriDesktop()) {
    return {
      available: false,
      binaryPath: null,
      total: targets.length,
      written: 0,
      verifiedCount: 0,
      skipped: 0,
      failed: targets.length,
      results: targets.map((t) => ({
        path: resolveVideoDiskPath(t.video) || t.video.name,
        status: "failed",
        containerKind: "",
        verified: false,
        verifiedTimestamp: null,
        backupKept: keepOriginalBackup,
        message: "Metadata file write-back is only available in StitchDVR Desktop.",
      })),
      message: "ExifTool write-back requires the Desktop runtime.",
    };
  }

  const validItems: Array<{
    target: WriteDateMetadataTarget;
    path: string;
    localTimestampExif: string;
    utcTimestampExif: string;
    utcOffset: string;
  }> = [];

  for (const t of targets) {
    const path = resolveVideoDiskPath(t.video);
    if (!path || !Number.isFinite(t.timestampMs) || t.timestampMs <= 0) continue;
    const parts = formatExifLocalParts(t.timestampMs);
    validItems.push({ target: t, path, ...parts });
  }

  if (validItems.length === 0) {
    return {
      available: true,
      binaryPath: null,
      total: targets.length,
      written: 0,
      verifiedCount: 0,
      skipped: targets.length,
      failed: 0,
      results: targets.map((t) => ({
        path: t.video.name,
        status: "skipped",
        containerKind: "",
        verified: false,
        verifiedTimestamp: null,
        backupKept: keepOriginalBackup,
        message: "No local disk path available for this item.",
      })),
      message: "No local files with writable disk paths selected.",
    };
  }

  beginBackgroundQueueYield();
  try {
    const { invoke, Channel } = await import("@tauri-apps/api/core");
    const progress = new Channel<number>();
    progress.onmessage = (done) => onProgress?.(done);
    const response = await invoke<WriteDateMetadataResponse>("write_date_metadata", {
      onProgress: progress,
      request: {
        items: validItems.map((it) => ({
          path: it.path,
          localTimestampExif: it.localTimestampExif,
          utcTimestampExif: it.utcTimestampExif,
          utcOffset: it.utcOffset,
        })),
        keepOriginalBackup,
      },
    });

    for (let i = 0; i < response.results.length; i++) {
      const r = response.results[i];
      const match = validItems[i];
      if (!match) continue;
      if (r.status === "failed") {
        reportDiagnostic("WARN", "ENGINE", `Date write failed for ${match.target.video.name}: ${r.message}`, {
          path: r.path,
          container: r.containerKind,
        });
      }
    }

    reportDiagnostic("INFO", "ENGINE", response.message, {
      total: response.total,
      written: response.written,
      verified: response.verifiedCount,
      skipped: response.skipped,
      failed: response.failed,
      keepOriginalBackup,
    });

    return response;
  } catch (err: any) {
    const msg = err?.message || String(err);
    reportDiagnostic("ERROR", "ENGINE", `ExifTool date batch write failed: ${msg}`);
    throw err;
  } finally {
    endBackgroundQueueYield();
  }
}
