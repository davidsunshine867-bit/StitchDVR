// What each record in the app database (IndexedDB) is, and whether it can be made again. Also used
// in a worker, so it must not import anything that needs the page.

export type DbBucketId =
  | "idb_gps_cache"
  | "idb_album_media"
  | "idb_album_thumbs"
  | "idb_metadata"
  | "idb_diag_logs"
  | "idb_manual_gps"
  | "idb_remix"
  | "idb_handles"
  | "idb_other";

export const ALBUM_MEDIA_PREFIX = "stitch_album_media_cache_v1:";
const GPS_PREFIX = "stitch_album_gps_items_v1:";
const ALBUM_THUMB_PREFIX = "stitch_album_persist_v1:";

/**
 * Only keys that are known to be a cache are called one. Everything else, also what a later version
 * adds, is kept: a cleared cache comes back by itself, places set by hand and remixes do not.
 */
export function classifyDbKey(key: string): DbBucketId {
  if (key.startsWith(GPS_PREFIX)) return "idb_gps_cache";
  if (key.startsWith(ALBUM_MEDIA_PREFIX)) return "idb_album_media";
  if (key.startsWith(ALBUM_THUMB_PREFIX)) return "idb_album_thumbs";
  if (key.startsWith("stitch_dvr_metadata_cache")) return "idb_metadata";
  if (key === "stitch_diag_rolling_files_v1") return "idb_diag_logs";
  if (key === "stitch_manual_gps_overrides_idb_v1") return "idb_manual_gps";
  if (key.startsWith("stitch_dvr_remix")) return "idb_remix";
  if (/^(drive_|session_|abspath_)/.test(key) || key.includes("handle")) return "idb_handles";
  return "idb_other";
}

export const CLEARABLE_DB_BUCKETS: ReadonlySet<string> = new Set<DbBucketId>([
  "idb_gps_cache",
  "idb_album_media",
  "idb_album_thumbs",
  "idb_metadata",
  "idb_diag_logs",
]);

/** "E:" for a Windows path, "\\server\share" for a network folder, "" when it cannot be told. */
export function driveOf(path: string | undefined): string {
  if (!path) return "";
  const clean = path.replace(/^[\\/]{2}\?[\\/]/, "").replace(/\//g, "\\");
  const letter = /^([a-z]):/i.exec(clean);
  if (letter) return `${letter[1].toUpperCase()}:`;
  return /^\\\\[^\\]+\\[^\\]+/.exec(clean)?.[0] ?? "";
}
