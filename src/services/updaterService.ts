import type { Update } from "@tauri-apps/plugin-updater";
import { safeLocalStorage } from "../utils";
import {
  PACKAGE_VERSION,
  formatDisplayVersion,
  getCurrentDisplayVersion,
  resolveRuntimeAppVersion,
} from "../config/version";

export const UPDATER_PREFS_STORAGE_KEY = "stitchdvr_updater_prefs";
export const UPDATER_LAST_CHECK_STORAGE_KEY = "stitchdvr_updater_last_check_at";
export const UPDATER_PREFS_EVENT = "stitchdvr-updater-prefs-changed";
export const OPEN_UPDATE_MODAL_EVENT = "stitchdvr-open-update-modal";

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const ALWAYS_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
export const AUTO_INSTALL_CHECK_INTERVAL_MS = 30 * 60 * 1000;

export interface UpdaterPrefs {
  alwaysCheck: boolean;
  snoozeWeeks: number;
  snoozedUntil: number | null;
  /** Install found updates and restart without a click, once the app is idle. Implies alwaysCheck. */
  autoInstall: boolean;
}

export interface AvailableUpdateInfo {
  currentVersion: string;
  currentSemver: string;
  newVersion: string;
  newSemver: string;
  releaseDate?: string;
  releaseNotes: string;
  handle: Update;
}

export type UpdateDownloadPhase = "downloading" | "installing" | "restarting";

export interface UpdateDownloadProgress {
  phase: UpdateDownloadPhase;
  downloadedBytes: number;
  contentLength: number | null;
  percent: number | null;
}

export type UpdateCheckResult =
  | { status: "snoozed"; currentVersion: string; snoozedUntil: number }
  | { status: "unsupported"; currentVersion: string; message: string }
  | { status: "up-to-date"; currentVersion: string }
  | { status: "update-available"; currentVersion: string; update: AvailableUpdateInfo }
  | { status: "error"; currentVersion: string; error: string };

export function clampSnoozeWeeks(weeks: number): number {
  const num = Number(weeks);
  if (!Number.isFinite(num)) return 1;
  return Math.min(52, Math.max(1, Math.round(num)));
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function getLastUpdateCheckAt(): number {
  try {
    const raw = safeLocalStorage.getItem(UPDATER_LAST_CHECK_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function recordUpdateCheckAt(timestamp: number = Date.now()): void {
  try {
    if (Number.isFinite(timestamp) && timestamp > 0) {
      safeLocalStorage.setItem(UPDATER_LAST_CHECK_STORAGE_KEY, String(Math.round(timestamp)));
    }
  } catch {
    // Ignore storage errors
  }
}

function writeUpdaterPrefs(prefs: UpdaterPrefs): UpdaterPrefs {
  const alwaysCheck = Boolean(prefs.alwaysCheck);
  const autoInstall = alwaysCheck && Boolean(prefs.autoInstall);
  const normalized: UpdaterPrefs = {
    alwaysCheck,
    snoozeWeeks: clampSnoozeWeeks(prefs.snoozeWeeks),
    snoozedUntil:
      !alwaysCheck &&
      typeof prefs.snoozedUntil === "number" &&
      Number.isFinite(prefs.snoozedUntil) &&
      prefs.snoozedUntil > 0
        ? prefs.snoozedUntil
        : null,
    autoInstall,
  };
  safeLocalStorage.setItem(UPDATER_PREFS_STORAGE_KEY, JSON.stringify(normalized));
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(UPDATER_PREFS_EVENT, { detail: normalized }),
    );
  }
  return normalized;
}

export function getUpdaterPrefs(): UpdaterPrefs {
  const fallback: UpdaterPrefs = { alwaysCheck: false, snoozeWeeks: 1, snoozedUntil: null, autoInstall: false };
  try {
    const raw = safeLocalStorage.getItem(UPDATER_PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const alwaysCheck = Boolean(parsed.alwaysCheck);
    return {
      alwaysCheck,
      snoozeWeeks: clampSnoozeWeeks(parsed.snoozeWeeks ?? 1),
      snoozedUntil:
        !alwaysCheck &&
        typeof parsed.snoozedUntil === "number" &&
        Number.isFinite(parsed.snoozedUntil) &&
        parsed.snoozedUntil > 0
          ? parsed.snoozedUntil
          : null,
      autoInstall: alwaysCheck && Boolean(parsed.autoInstall),
    };
  } catch {
    return fallback;
  }
}

export function setAlwaysCheck(enabled: boolean): UpdaterPrefs {
  const current = getUpdaterPrefs();
  return writeUpdaterPrefs({
    ...current,
    alwaysCheck: Boolean(enabled),
    snoozedUntil: enabled ? null : current.snoozedUntil,
  });
}

export function setAutoInstall(enabled: boolean): UpdaterPrefs {
  const current = getUpdaterPrefs();
  return writeUpdaterPrefs({
    ...current,
    alwaysCheck: enabled ? true : current.alwaysCheck,
    snoozedUntil: enabled ? null : current.snoozedUntil,
    autoInstall: Boolean(enabled),
  });
}

export function getBackgroundCheckIntervalMs(prefs: UpdaterPrefs = getUpdaterPrefs()): number {
  return prefs.autoInstall ? AUTO_INSTALL_CHECK_INTERVAL_MS : ALWAYS_CHECK_INTERVAL_MS;
}

export function setSnoozeWeeks(
  weeks: number,
  options?: { disableAlwaysCheck?: boolean },
): UpdaterPrefs {
  const current = getUpdaterPrefs();
  return writeUpdaterPrefs({
    ...current,
    alwaysCheck: options?.disableAlwaysCheck ? false : current.alwaysCheck,
    snoozeWeeks: clampSnoozeWeeks(weeks),
  });
}

export function snoozeCurrentUpdate(weeks?: number): UpdaterPrefs {
  const current = getUpdaterPrefs();
  const clamped = clampSnoozeWeeks(weeks ?? current.snoozeWeeks);
  return writeUpdaterPrefs({
    ...current,
    alwaysCheck: false,
    snoozeWeeks: clamped,
    snoozedUntil: Date.now() + clamped * WEEK_MS,
  });
}

export function clearSnooze(): UpdaterPrefs {
  const current = getUpdaterPrefs();
  return writeUpdaterPrefs({
    ...current,
    snoozedUntil: null,
  });
}

export function isSnoozed(): boolean {
  const prefs = getUpdaterPrefs();
  if (prefs.alwaysCheck) return false;
  return prefs.snoozedUntil !== null && Date.now() < prefs.snoozedUntil;
}

export async function closePendingUpdateHandle(handle?: Update | null): Promise<void> {
  if (!handle) return;
  try {
    await handle.close();
  } catch {
    // Handle already closed or released
  }
}

/**
 * Checks for an application update via Tauri v2 plugin-updater.
 * Never clears or modifies user albums, flags, settings, cache, or IndexedDB.
 */
export async function checkForAppUpdate(options?: {
  ignoreSnooze?: boolean;
}): Promise<UpdateCheckResult> {
  const ignoreSnooze = options?.ignoreSnooze === true;
  const prefs = getUpdaterPrefs();
  const runtimeVersion = await resolveRuntimeAppVersion();
  const currentDisplay = runtimeVersion.displayVersion || getCurrentDisplayVersion();

  if (
    !ignoreSnooze &&
    !prefs.alwaysCheck &&
    prefs.snoozedUntil !== null &&
    Date.now() < prefs.snoozedUntil
  ) {
    return {
      status: "snoozed",
      currentVersion: currentDisplay,
      snoozedUntil: prefs.snoozedUntil,
    };
  }

  if (!isTauriRuntime()) {
    return {
      status: "unsupported",
      currentVersion: currentDisplay,
      message: "Auto-updates are only available inside the StitchDVR desktop app.",
    };
  }

  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    recordUpdateCheckAt();

    if (!update) {
      return {
        status: "up-to-date",
        currentVersion: currentDisplay,
      };
    }

    const newSemver = String(update.version || "").trim();
    const currentSemver = String(
      runtimeVersion.tauriSemver ||
        runtimeVersion.semver ||
        update.currentVersion ||
        PACKAGE_VERSION,
    ).trim();

    return {
      status: "update-available",
      currentVersion: currentDisplay,
      update: {
        currentVersion: formatDisplayVersion(currentSemver),
        currentSemver,
        newVersion: formatDisplayVersion(newSemver),
        newSemver,
        releaseDate: update.date,
        releaseNotes: update.body ? String(update.body) : "",
        handle: update,
      },
    };
  } catch (err: unknown) {
    const msg =
      err instanceof Error
        ? err.message
        : typeof err === "string"
        ? err
        : "Unable to check for updates right now.";
    return {
      status: "error",
      currentVersion: currentDisplay,
      error: msg,
    };
  }
}

/**
 * Downloads and installs the given update package, then relaunches Tauri.
 * Preserves all user storage (localStorage, IndexedDB, settings, albums, flags).
 */
export async function installUpdateAndRelaunch(
  update: AvailableUpdateInfo,
  onProgress?: (progress: UpdateDownloadProgress) => void,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("Update installation is only supported inside the desktop app.");
  }

  let downloadedBytes = 0;
  let contentLength: number | null = null;

  onProgress?.({
    phase: "downloading",
    downloadedBytes: 0,
    contentLength: null,
    percent: 0,
  });

  await update.handle.downloadAndInstall((event) => {
    if (event.event === "Started") {
      contentLength =
        typeof event.data.contentLength === "number" && event.data.contentLength > 0
          ? event.data.contentLength
          : null;
      downloadedBytes = 0;
      onProgress?.({
        phase: "downloading",
        downloadedBytes: 0,
        contentLength,
        percent: contentLength ? 0 : null,
      });
    } else if (event.event === "Progress") {
      downloadedBytes += event.data.chunkLength || 0;
      const percent =
        contentLength && contentLength > 0
          ? Math.min(100, Math.round((downloadedBytes / contentLength) * 100))
          : null;
      onProgress?.({
        phase: "downloading",
        downloadedBytes,
        contentLength,
        percent,
      });
    } else if (event.event === "Finished") {
      onProgress?.({
        phase: "installing",
        downloadedBytes,
        contentLength,
        percent: 100,
      });
    }
  });

  clearSnooze();

  onProgress?.({
    phase: "restarting",
    downloadedBytes,
    contentLength,
    percent: 100,
  });

  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}

export function triggerOpenUpdateModal(update: AvailableUpdateInfo): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(OPEN_UPDATE_MODAL_EVENT, { detail: update }),
  );
}
