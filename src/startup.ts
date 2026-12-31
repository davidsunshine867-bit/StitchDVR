import { LAST_STATE_SNAPSHOT_STORAGE_KEY, type LastStateSnapshot } from "./lastStateUtils";
import { checkPathsExist, isTauriDesktop } from "./platformFs";
import { safeLocalStorage } from "./utils";

/**
 * Coming back to exactly the same place after the program was closed, or the computer was shut down.
 * The browser engine writes localStorage to disk late, up to a minute when much is written. So the
 * last state is also kept in a file of its own, which is used when it is the newer one.
 */

/** Saved along with the last state, because they belong together. */
const LIVE_KEYS = [
  "stitch_dvr_resume_points",
  "stitch_dvr_watched",
  "stitch_dvr_album_last_states_v1",
  "stitch_dvr_cinema_places",
  "stitch_dvr_cinema_hidden",
];
const SAVE_EVERY_MS = 5000;
const START_WITH_WINDOWS_KEY = "stitch_dvr_start_with_windows";

interface ResumeFile {
  savedAt: number;
  snapshot: LastStateSnapshot;
  entries: Record<string, string>;
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(command, args);
}

let isSecondInstance = false;

/** Runs before the app is drawn, so that everything reads the newest state from the start. */
export async function adoptNewerResumeFile(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    isSecondInstance = await invoke<boolean>("is_isolated_webview_session");
    const raw = await invoke<string | null>("load_resume_state");
    if (!raw) return;
    const file = JSON.parse(raw) as ResumeFile;
    const own = JSON.parse(safeLocalStorage.getItem(LAST_STATE_SNAPSHOT_STORAGE_KEY) || "null");
    if (!file?.snapshot || !(file.savedAt > (own?.savedAt ?? 0))) return;
    for (const key of LIVE_KEYS) {
      if (typeof file.entries?.[key] === "string") safeLocalStorage.setItem(key, file.entries[key]);
    }
    safeLocalStorage.setItem(LAST_STATE_SNAPSHOT_STORAGE_KEY, JSON.stringify(file.snapshot));
  } catch (err) {
    console.warn("[Startup] Could not read the saved state:", err);
  }
}

let lastSaveMs = 0;
let lastSaved = "";

/** What is worth saving at once: anything but the running position. */
const situation = (s: LastStateSnapshot) =>
  JSON.stringify([s.viewMode, s.albumId, s.activeVideoId, s.wasPlaying, s.isAppFullscreen, s.cinema?.hasEnded]);

export function saveResumeFile(snapshot: LastStateSnapshot, isClosing = false): void {
  if (!isTauriDesktop() || isSecondInstance) return;
  const now = Date.now();
  const current = situation(snapshot);
  if (!isClosing && current === lastSaved && now - lastSaveMs < SAVE_EVERY_MS) return;
  lastSaved = current;
  lastSaveMs = now;
  const entries: Record<string, string> = {};
  for (const key of LIVE_KEYS) {
    const value = safeLocalStorage.getItem(key);
    if (value !== null) entries[key] = value;
  }
  const file: ResumeFile = { savedAt: snapshot.savedAt, snapshot, entries };
  void invoke("save_resume_state", { json: JSON.stringify(file) }).catch(() => {});
}

// ----- Starting with Windows -----

export interface StartupInfo {
  /** null where it can't be done, such as in the browser. */
  startsWithWindows: boolean | null;
  wasStartedByWindows: boolean;
}

let infoPromise: Promise<StartupInfo> | null = null;

/** The first time, this also turns on starting with Windows. After that the user's choice stays. */
export function getStartupInfo(): Promise<StartupInfo> {
  infoPromise ??= (async () => {
    if (!isTauriDesktop()) return { startsWithWindows: null, wasStartedByWindows: false };
    const info = await invoke<StartupInfo>("get_startup_info");
    if (info.startsWithWindows === null || safeLocalStorage.getItem(START_WITH_WINDOWS_KEY) !== null) return info;
    const isOn = await setStartsWithWindows(true).then(() => true, () => false);
    return { ...info, startsWithWindows: isOn };
  })().catch(() => ({ startsWithWindows: null, wasStartedByWindows: false }));
  return infoPromise;
}

export async function setStartsWithWindows(isOn: boolean): Promise<void> {
  await invoke("set_starts_with_windows", { isOn });
  safeLocalStorage.setItem(START_WITH_WINDOWS_KEY, isOn ? "on" : "off");
  if (infoPromise) infoPromise = infoPromise.then((info) => ({ ...info, startsWithWindows: isOn }));
}

const DRIVES_WAIT_MS = 30000;

/** Right after Windows starts, external and network drives can take a while to appear. */
export async function waitForDrivesAfterBoot(folders: string[]): Promise<void> {
  if (!(await getStartupInfo()).wasStartedByWindows) return;
  const until = Date.now() + DRIVES_WAIT_MS;
  while (Date.now() < until && (await checkPathsExist(folders)).includes(false)) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
