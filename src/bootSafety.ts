import { isTauriDesktop } from "./platformFs";
import { Album } from "./types";
import {
  exportMediaDatabaseLines,
  generateConfigExportFilename,
  getMediaRotations,
  safeLocalStorage,
} from "./utils";
import { ensurePictureModesPersisted } from "./videoAdjustments";

const BOOT_SAFETY_KEY = "stitch_dvr_boot_safety_v1";
const LOCKUP_THRESHOLD_MS = 12000;

let sKeyCurrentlyHeld = false;
let safeModeKeyLatch = false;
let safeModeCheckWindowOpen = true;

if (typeof window !== "undefined") {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("safeMode") === "1" || params.get("safemode") === "1") {
      safeModeKeyLatch = true;
    }
  } catch {
    // ignore URL errors
  }

  const isPlainSKey = (e: KeyboardEvent): boolean => {
    if (e.ctrlKey || e.altKey || e.metaKey) return false;
    return e.code === "KeyS" || (e.key && e.key.toLowerCase() === "s");
  };

  window.addEventListener(
    "keydown",
    (e) => {
      if (isPlainSKey(e)) {
        sKeyCurrentlyHeld = true;
        if (safeModeCheckWindowOpen) {
          safeModeKeyLatch = true;
        }
      }
    },
    true,
  );

  window.addEventListener(
    "keyup",
    (e) => {
      if (e.code === "KeyS" || (e.key && e.key.toLowerCase() === "s")) {
        sKeyCurrentlyHeld = false;
      }
    },
    true,
  );

  window.addEventListener("blur", () => {
    sKeyCurrentlyHeld = false;
  });
}

export function isSafeModeKeyHeldSync(): boolean {
  return safeModeKeyLatch || sKeyCurrentlyHeld;
}

export function wasSafeModeKeyTriggered(): boolean {
  return safeModeKeyLatch;
}

export function clearSafeModeKeyLatch(): void {
  safeModeKeyLatch = false;
  safeModeCheckWindowOpen = false;
}

export function closeSafeModeCheckWindow(): void {
  safeModeCheckWindowOpen = false;
}

/**
 * Checks as early as possible whether the user is holding the S key (or launched with --safe-mode / ?safeMode=1).
 * Queries native OS keyboard state on desktop so holding S before WebView focus still triggers Safe Mode.
 */
export async function detectSafeModeKeyAtStartup(): Promise<boolean> {
  if (safeModeKeyLatch || sKeyCurrentlyHeld) {
    safeModeKeyLatch = true;
    return true;
  }
  if (!isTauriDesktop()) {
    return safeModeKeyLatch || sKeyCurrentlyHeld;
  }
  try {
    const core = await import("@tauri-apps/api/core");
    const held = await core.invoke<boolean>("is_safe_mode_key_held");
    if (held) {
      safeModeKeyLatch = true;
      return true;
    }
  } catch {
    // Older native binary or non-Tauri environment — fall back to WebView state
  }
  return safeModeKeyLatch || sKeyCurrentlyHeld;
}

interface BootSafetyState {
  crashCount: number;
  inProgressBoot: boolean;
  bootStartedAt: number;
  lastHeartbeatAt: number;
  lastReason: string | null;
}

const DEFAULT_STATE: BootSafetyState = {
  crashCount: 0,
  inProgressBoot: false,
  bootStartedAt: 0,
  lastHeartbeatAt: 0,
  lastReason: null,
};

function readState(): BootSafetyState {
  try {
    const raw = safeLocalStorage.getItem(BOOT_SAFETY_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<BootSafetyState>;
    return {
      crashCount: typeof parsed.crashCount === "number" && Number.isFinite(parsed.crashCount) ? Math.max(0, parsed.crashCount) : 0,
      inProgressBoot: Boolean(parsed.inProgressBoot),
      bootStartedAt: typeof parsed.bootStartedAt === "number" ? parsed.bootStartedAt : 0,
      lastHeartbeatAt: typeof parsed.lastHeartbeatAt === "number" ? parsed.lastHeartbeatAt : 0,
      lastReason: typeof parsed.lastReason === "string" ? parsed.lastReason : null,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function writeState(next: BootSafetyState): void {
  try {
    safeLocalStorage.setItem(BOOT_SAFETY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export interface BootInspectionResult {
  shouldPromptSafeMode: boolean;
  crashCount: number;
  lastReason: string | null;
}

/**
 * Inspect previous launch state and mark the current boot as in-progress.
 * If the app crashed or locked up twice in a row (crashCount >= 2), returns
 * `shouldPromptSafeMode: true` so nothing auto-loads until the user chooses.
 */
export function inspectAndRecordBootStart(): BootInspectionResult {
  const prev = readState();
  const now = Date.now();
  let crashCount = prev.crashCount;
  let lastReason = prev.lastReason;

  if (prev.inProgressBoot) {
    crashCount = prev.crashCount + 1;
    if (!lastReason) {
      lastReason = "previous launch crashed or froze before finishing";
    }
  } else if (prev.lastReason && prev.crashCount > 0) {
    crashCount = prev.crashCount;
  }

  writeState({
    crashCount,
    inProgressBoot: true,
    bootStartedAt: now,
    lastHeartbeatAt: now,
    lastReason,
  });

  return {
    shouldPromptSafeMode: crashCount >= 2,
    crashCount,
    lastReason,
  };
}

/**
 * Mark the current launch as healthy once the UI has settled or cleanly unloaded.
 */
export function markBootHealthy(): void {
  const now = Date.now();
  writeState({
    crashCount: 0,
    inProgressBoot: false,
    bootStartedAt: 0,
    lastHeartbeatAt: now,
    lastReason: null,
  });
}

/**
 * Record an explicit lock-up or fatal error reason for the next launch check.
 */
export function recordBootCrashReason(reason: string): void {
  const prev = readState();
  writeState({
    ...prev,
    inProgressBoot: true,
    lastReason: reason,
    lastHeartbeatAt: Date.now(),
  });
}

/**
 * Reset crash tracking so a normal retry starts cleanly.
 */
export function clearCrashStateAndResumeNormal(): void {
  const now = Date.now();
  writeState({
    crashCount: 0,
    inProgressBoot: true,
    bootStartedAt: now,
    lastHeartbeatAt: now,
    lastReason: null,
  });
}

/**
 * Start a lightweight watchdog that detects severe main-thread lock-ups
 * (stalls > 12s) and records them in boot safety state without harming playback.
 */
export function startBootLockupWatchdog(): () => void {
  let lastBeat = Date.now();
  const intervalId = window.setInterval(() => {
    const now = Date.now();
    const gap = now - lastBeat;
    lastBeat = now;
    if (gap > LOCKUP_THRESHOLD_MS) {
      const prev = readState();
      writeState({
        ...prev,
        lastHeartbeatAt: now,
        lastReason: `UI lock-up detected (${Math.round(gap / 1000)}s stall)`,
      });
    }
  }, 3000);

  const onError = (ev: ErrorEvent) => {
    if (ev?.message) {
      const prev = readState();
      if (prev.inProgressBoot) {
        writeState({
          ...prev,
          lastReason: ev.message.slice(0, 90),
        });
      }
    }
  };
  window.addEventListener("error", onError);

  return () => {
    window.clearInterval(intervalId);
    window.removeEventListener("error", onError);
  };
}

/**
 * Standalone TXT config export usable inside Safe Mode without mounting SettingsManager.
 */
export function exportSafeModeConfigTxt(albums: Album[], displayVersion: string): void {
  ensurePictureModesPersisted();

  let text = `==================================================\n`;
  text += `   STITCHDVR CONFIG FILE (${displayVersion})\n`;
  text += `   Version: StitchDVR ${displayVersion}\n`;
  text += `   Saved At: ${new Date().toLocaleString()}\n`;
  text += `==================================================\n\n`;

  text += `[Settings]\n`;
  const settingsKeys = safeLocalStorage.getKeys().filter(
    (key) =>
      (key.startsWith("stitch_dvr_") ||
        key.startsWith("stitch_player_") ||
        key.startsWith("stitch_list_") ||
        key.startsWith("stitch_thumb_") ||
        key.startsWith("engine_task_") ||
        key === "stitch_album_view_mode" ||
        key === "stitch_album_groups" ||
        key === "pictureDuration") &&
      !key.startsWith("stitch_album_thumb_"),
  );

  settingsKeys.sort().forEach((key) => {
    const val = safeLocalStorage.getItem(key);
    if (val !== null) {
      text += `${key}=${val}\n`;
    }
  });
  text += `\n`;

  const mediaRotations = getMediaRotations();
  if (Object.keys(mediaRotations).length > 0) {
    text += `[MediaRotations]\n`;
    Object.entries(mediaRotations).forEach(([fileKey, rot]) => {
      if (rot) text += `${fileKey}=${rot}\n`;
    });
    text += `\n`;
  }

  const mediaLines = exportMediaDatabaseLines();
  if (mediaLines.length > 0) {
    text += `[MediaDatabase]\n`;
    mediaLines.forEach((line) => {
      text += `${line}\n`;
    });
    text += `\n`;
  }

  albums.forEach((album) => {
    text += `[Album: ${album.name}]\n`;
    if (album.includePhotos !== undefined) text += `IncludePhotos=${album.includePhotos}\n`;
    if (album.includeVideos !== undefined) text += `IncludeVideos=${album.includeVideos}\n`;
    if (album.scanStats) {
      if (album.scanStats.totalFiles !== undefined) text += `ScanStats_TotalFiles=${album.scanStats.totalFiles}\n`;
      if (album.scanStats.totalVideos !== undefined) text += `ScanStats_TotalVideos=${album.scanStats.totalVideos}\n`;
      if (album.scanStats.totalPhotos !== undefined) text += `ScanStats_TotalPhotos=${album.scanStats.totalPhotos}\n`;
      if (album.scanStats.totalFolders !== undefined) text += `ScanStats_TotalFolders=${album.scanStats.totalFolders}\n`;
      if (album.scanStats.scanDurationMs !== undefined) text += `ScanStats_ScanDurationMs=${album.scanStats.scanDurationMs}\n`;
      if (album.scanStats.lastScannedTimestamp !== undefined) text += `ScanStats_LastScanned=${album.scanStats.lastScannedTimestamp}\n`;
    }
    album.directories.forEach((dir) => {
      text += `${dir}\n`;
    });
    text += `\n`;
  });

  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = generateConfigExportFilename(albums, displayVersion);
  link.click();
  URL.revokeObjectURL(url);
}
