import { isTauriDesktop } from "../platformFs";
import { Album } from "../types";
import { safeLocalStorage } from "../utils";

const BACKUP_SCHEMA_VERSION = 1;
const MAX_SINGLE_VALUE_BYTES = 2 * 1024 * 1024; // Skip unusually large log blobs (>2MB)
const EXCLUDED_KEYS = new Set<string>([
  "stitch_dvr_version",
  "stitch_dvr_historian_logs",
]);

export interface PersistedUserStatePayload {
  schemaVersion: number;
  updatedAt: string;
  entries: Record<string, string>;
}

export interface HydrateUserStateResult {
  restoredAlbums: Album[] | null;
  restoredKeyCount: number;
  isIsolatedSession: boolean;
}

export const isPersistentUserStateKey = (key: string): boolean => {
  if (!key || EXCLUDED_KEYS.has(key)) return false;
  if (key === "pictureDuration") return true;
  return (
    key.startsWith("stitch_dvr_") ||
    key.startsWith("stitch_album_") ||
    key.startsWith("stitch_map_") ||
    key.startsWith("engine_task_")
  );
};

export const parseAlbumsArray = (raw: string | null | undefined): Album[] | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.map((a: any) => ({
      ...a,
      directories: Array.isArray(a?.directories)
        ? a.directories
        : Array.isArray(a?.folders)
          ? a.folders
          : [],
    }));
  } catch {
    return null;
  }
};

export const isDefaultExampleAlbumsOnly = (raw: string | null | undefined): boolean => {
  const parsed = parseAlbumsArray(raw);
  if (!parsed || parsed.length === 0) return true;
  if (parsed.length === 1) {
    const only = parsed[0] as any;
    const dirs = Array.isArray(only?.directories) ? only.directories : [];
    const hasCustomName = typeof only?.name === "string" && only.name !== "Example Album";
    if (only?.id === "album_default_1" && dirs.length === 0 && !hasCustomName) {
      return true;
    }
  }
  return false;
};

let hydrated = false;
let isIsolatedSessionFlag = false;
let lastSavedJson = "";
let lastKnownBackupHasRealAlbums = false;
let lastKnownBackupAlbumsRaw: string | null = null;
let saveInFlight = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function collectLocalUserStateEntries(): Record<string, string> {
  const entries: Record<string, string> = {};
  const keys = safeLocalStorage.getKeys();
  for (const key of keys) {
    if (!isPersistentUserStateKey(key)) continue;
    const val = safeLocalStorage.getItem(key);
    if (val === null) continue;
    if (val.length > MAX_SINGLE_VALUE_BYTES) continue;
    entries[key] = val;
  }
  return entries;
}

async function getTauriInvoke() {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke;
}

export async function hydrateUserStateFromNativeBackup(): Promise<HydrateUserStateResult> {
  if (!isTauriDesktop()) {
    hydrated = true;
    return { restoredAlbums: null, restoredKeyCount: 0, isIsolatedSession: false };
  }

  let restoredAlbums: Album[] | null = null;
  let restoredKeyCount = 0;

  try {
    const invoke = await getTauriInvoke();
    try {
      isIsolatedSessionFlag = Boolean(await invoke<boolean>("is_isolated_webview_session"));
    } catch {
      isIsolatedSessionFlag = false;
    }

    const rawBackup = await invoke<string | null>("load_persisted_user_state");
    let backup: PersistedUserStatePayload | null = null;
    if (rawBackup) {
      try {
        const parsed = JSON.parse(rawBackup);
        if (parsed && typeof parsed === "object" && parsed.entries && typeof parsed.entries === "object") {
          backup = parsed as PersistedUserStatePayload;
        }
      } catch {
        backup = null;
      }
    }

    if (backup) {
      const backupAlbumsRaw = backup.entries["stitch_dvr_albums"] ?? null;
      const backupHasRealAlbums = !isDefaultExampleAlbumsOnly(backupAlbumsRaw);
      lastKnownBackupHasRealAlbums = backupHasRealAlbums;
      lastKnownBackupAlbumsRaw = backupAlbumsRaw;

      const localAlbumsRaw = safeLocalStorage.getItem("stitch_dvr_albums");
      const localIsDefaultOnly = isDefaultExampleAlbumsOnly(localAlbumsRaw);

      // Protect real saved albums from ever being hidden behind a fresh/empty WebView2 profile
      if (backupHasRealAlbums && localIsDefaultOnly && backupAlbumsRaw) {
        const parsedAlbums = parseAlbumsArray(backupAlbumsRaw);
        if (parsedAlbums && parsedAlbums.length > 0) {
          safeLocalStorage.setItem("stitch_dvr_albums", backupAlbumsRaw);
          restoredAlbums = parsedAlbums;
          restoredKeyCount += 1;
        }
      }

      // Restore any other missing user settings from the native backup
      for (const [key, value] of Object.entries(backup.entries)) {
        if (key === "stitch_dvr_albums") continue;
        if (!isPersistentUserStateKey(key) || typeof value !== "string") continue;
        if (safeLocalStorage.getItem(key) === null) {
          safeLocalStorage.setItem(key, value);
          restoredKeyCount += 1;
        }
      }

      lastSavedJson = JSON.stringify(backup.entries);
    }

    hydrated = true;

    // Immediately snapshot real local state to native backup on first upgrade or when running on primary profile
    if (!isIsolatedSessionFlag || !lastKnownBackupHasRealAlbums) {
      await flushUserStateBackupSave();
    }
  } catch (err) {
    console.warn("[UserStateBackup] Failed to hydrate native backup:", err);
    hydrated = true;
  }

  return {
    restoredAlbums,
    restoredKeyCount,
    isIsolatedSession: isIsolatedSessionFlag,
  };
}

export async function flushUserStateBackupSave(options?: {
  allowEmptyAlbumsOverwrite?: boolean;
  force?: boolean;
}): Promise<void> {
  if (!isTauriDesktop()) return;
  if (!hydrated && !options?.force) return;
  // Don't queue saves behind a slow disk. The 15 s timer picks up whatever changed meanwhile.
  if (saveInFlight && !options?.force) return;

  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  const entries = collectLocalUserStateEntries();
  const localAlbumsRaw = entries["stitch_dvr_albums"] ?? null;
  const localHasRealAlbums = !isDefaultExampleAlbumsOnly(localAlbumsRaw);

  // Guard: never clobber real saved albums with an untouched default [Example Album]
  if (!options?.allowEmptyAlbumsOverwrite && lastKnownBackupHasRealAlbums && !localHasRealAlbums) {
    if (lastKnownBackupAlbumsRaw) {
      entries["stitch_dvr_albums"] = lastKnownBackupAlbumsRaw;
    }
  }

  // If this instance fell back to a temporary dual-instance session AND has no real albums, do not write over primary backup
  if (isIsolatedSessionFlag && !options?.force && !localHasRealAlbums && lastKnownBackupHasRealAlbums) {
    return;
  }

  const entriesJson = JSON.stringify(entries);
  if (!options?.force && entriesJson === lastSavedJson) {
    return;
  }

  const payload: PersistedUserStatePayload = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    entries,
  };

  saveInFlight = true;
  try {
    const invoke = await getTauriInvoke();
    await invoke("save_persisted_user_state", { json: JSON.stringify(payload) });
    lastSavedJson = entriesJson;
    if (localHasRealAlbums) {
      lastKnownBackupHasRealAlbums = true;
      lastKnownBackupAlbumsRaw = localAlbumsRaw;
    } else if (options?.allowEmptyAlbumsOverwrite) {
      lastKnownBackupHasRealAlbums = false;
      lastKnownBackupAlbumsRaw = localAlbumsRaw;
    }
  } catch (err) {
    console.warn("[UserStateBackup] Failed to persist native backup:", err);
  } finally {
    saveInFlight = false;
  }
}

export function scheduleUserStateBackupSave(delayMs = 450): void {
  if (!isTauriDesktop() || !hydrated) return;
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void flushUserStateBackupSave();
  }, delayMs);
}
