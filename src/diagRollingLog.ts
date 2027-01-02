import { get, set } from "idb-keyval";
import { isTauriDesktop } from "./platformFs";
import {
  beginDiagPriorityYield,
  endDiagPriorityYield,
  safeLocalStorage,
  setDiagHighPriorityActive,
} from "./utils";

const ROLLING_CONFIG_KEY = "stitch_dvr_diag_rolling_config_v1";
const IDB_ROLLING_FILES_KEY = "stitch_diag_rolling_files_v1";
const MAX_QUEUE_CHARS = 160 * 1024;
const HIGH_PRIO_MAX_QUEUE_CHARS = 2 * 1024 * 1024;
const FLUSH_DEBOUNCE_MS = 200;

export const ROLLING_LOG_STATUS_EVENT = "stitch-diag-rolling-status";
export const HIGH_PRIORITY_DIAG_CHANGED_EVENT = "stitch-diag-high-priority-changed";

export const MIN_LOG_BYTES = 100 * 1024;
export const MAX_LOG_BYTES = 500 * 1024 * 1024;

/** The rotating temp logs and the single live log are independent: either can be on alone. */
export interface RollingDiagConfig {
  tempEnabled: boolean;
  tempDir: string;
  maxFiles: number;
  liveEnabled: boolean;
  /** Empty means the default live file in the default temp folder. */
  liveFilePath: string;
  liveMaxBytes: number;
  /** Flush immediately with zero debounce, yield background queues, and sync file buffers. */
  highPriority: boolean;
}

export interface BrowserTempDiagFile {
  name: string;
  createdAt: number;
  bytes: number;
  text: string;
}

export interface RollingDiagStatus {
  tempEnabled: boolean;
  liveEnabled: boolean;
  highPriority: boolean;
  isDesktop: boolean;
  tempDir: string;
  defaultTempDir: string;
  liveFilePath: string;
  /** Where the live log was last written, including the default location. */
  activeLiveFile: string | null;
  liveMaxBytes: number;
  maxFiles: number;
  maxFileBytes: number;
  totalBudgetBytes: number;
  activeTempFile: string | null;
  activeTempFileBytes: number;
  tempFileCount: number;
  totalTempBytes: number;
  liveFileBytes: number | null;
  liveFileError: string | null;
  lastFlushAt: number | null;
  lastError: string | null;
  files: string[];
  browserFiles?: Array<{ name: string; createdAt: number; bytes: number }>;
}

const DEFAULT_CONFIG: RollingDiagConfig = {
  tempEnabled: true,
  tempDir: "",
  maxFiles: 5,
  liveEnabled: false,
  liveFilePath: "",
  liveMaxBytes: 5 * 1024 * 1024,
  highPriority: false,
};

const clampBytes = (n: number): number =>
  Math.max(MIN_LOG_BYTES, Math.min(MAX_LOG_BYTES, Math.round(n)));
const clampFiles = (n: number): number => Math.max(1, Math.min(100, Math.round(n)));

function loadConfig(): RollingDiagConfig {
  try {
    const raw = safeLocalStorage.getItem(ROLLING_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
    const maxFiles = clampFiles(Number(parsed?.maxFiles) || DEFAULT_CONFIG.maxFiles);
    // Before 1.1.46 one switch ran both logs, and the live file was capped at file size x file count.
    const oldEnabled = typeof parsed?.enabled === "boolean" ? parsed.enabled : true;
    const liveFilePath = text(parsed?.liveFilePath ?? parsed?.customFilePath);
    const oldFileBytes =
      Number(safeLocalStorage.getItem("stitch_dvr_advanced_diag_max_bytes")) || 1024 * 1024;
    return {
      tempEnabled: typeof parsed?.tempEnabled === "boolean" ? parsed.tempEnabled : oldEnabled,
      tempDir: text(parsed?.tempDir),
      maxFiles,
      liveEnabled:
        typeof parsed?.liveEnabled === "boolean"
          ? parsed.liveEnabled
          : oldEnabled && liveFilePath !== "",
      liveFilePath,
      liveMaxBytes: clampBytes(Number(parsed?.liveMaxBytes) || oldFileBytes * maxFiles),
      highPriority: Boolean(parsed?.highPriority),
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/** The live log needs a real file, so it only exists in the desktop app. */
const isAnyLogOn = (): boolean => config.tempEnabled || (config.liveEnabled && isTauriDesktop());

let config: RollingDiagConfig = loadConfig();
setDiagHighPriorityActive(config.highPriority);

export function isDiagnosticsHighPriority(): boolean {
  return config.highPriority;
}
let currentMaxFileBytesGetter: () => number = () => 1024 * 1024;
let pendingLines: string[] = [];
let pendingChars = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let sessionHeaderWritten = false;
let cachedDefaultTempDir = "";
let cachedStatus: RollingDiagStatus | null = null;
let lastFlushAt: number | null = null;
let lastError: string | null = null;
let liveFileBytes: number | null = null;
let liveFileError: string | null = null;
let activeLiveFile: string | null = null;
let activeTempFile: string | null = null;
let activeTempFileBytes = 0;
let tempFileCount = 0;
let totalTempBytes = 0;
let fileList: string[] = [];
let browserFileMeta: Array<{ name: string; createdAt: number; bytes: number }> = [];
let unloadHooksAttached = false;

function saveConfig(): void {
  try {
    safeLocalStorage.setItem(ROLLING_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

function getEffectiveMaxFileBytes(): number {
  return Math.max(102400, Math.floor(currentMaxFileBytesGetter() || 1024 * 1024));
}

let lastStatusEmitAt = 0;

function emitStatus(force: boolean = false): void {
  const now = Date.now();
  const maxFileBytes = getEffectiveMaxFileBytes();
  cachedStatus = {
    tempEnabled: config.tempEnabled,
    liveEnabled: config.liveEnabled,
    highPriority: config.highPriority,
    isDesktop: isTauriDesktop(),
    tempDir: config.tempDir || cachedDefaultTempDir,
    defaultTempDir: cachedDefaultTempDir,
    liveFilePath: config.liveFilePath,
    activeLiveFile,
    liveMaxBytes: config.liveMaxBytes,
    maxFiles: config.maxFiles,
    maxFileBytes,
    totalBudgetBytes: maxFileBytes * config.maxFiles,
    activeTempFile,
    activeTempFileBytes,
    tempFileCount,
    totalTempBytes,
    liveFileBytes,
    liveFileError,
    lastFlushAt,
    lastError,
    files: fileList,
    browserFiles: browserFileMeta,
  };
  if (typeof window !== "undefined" && (force || !config.highPriority || now - lastStatusEmitAt >= 180)) {
    lastStatusEmitAt = now;
    window.dispatchEvent(new CustomEvent(ROLLING_LOG_STATUS_EVENT, { detail: cachedStatus }));
  }
}

function formatStampForFilename(d: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`;
}

let cachedTauriInvoke: (<T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null = null;
async function getTauriInvoke() {
  if (!cachedTauriInvoke) {
    const mod = await import("@tauri-apps/api/core");
    cachedTauriInvoke = mod.invoke;
  }
  return cachedTauriInvoke;
}

function attachUnloadHooks(): void {
  if (unloadHooksAttached || typeof window === "undefined") return;
  unloadHooksAttached = true;
  const triggerFlush = () => {
    if (pendingLines.length > 0 && isAnyLogOn()) {
      void flushRollingLogQueueNow();
    }
  };
  window.addEventListener("beforeunload", triggerFlush);
  window.addEventListener("pagehide", triggerFlush);
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") triggerFlush();
  });
}

export function registerMaxFileBytesGetter(fn: () => number): void {
  currentMaxFileBytesGetter = fn;
  attachUnloadHooks();
}

let rollingStartupInitialized = false;
export function initRollingDiagnostics(): void {
  if (rollingStartupInitialized || typeof window === "undefined") return;
  rollingStartupInitialized = true;
  attachUnloadHooks();
  void refreshRollingDiagTempStatus();
  if (isAnyLogOn()) {
    enqueueRollingLogLine(
      `[${new Date().toISOString()}] [${new Date().toLocaleTimeString()}] [INFO   ] [SYSTEM    ] Stitch DVR diagnostics started (temp logs ${config.tempEnabled ? "on" : "off"}, live log ${config.liveEnabled ? "on" : "off"})`,
      true,
    );
  }
}

export function getRollingDiagConfig(): RollingDiagConfig {
  return { ...config };
}

export function getRollingDiagStatus(): RollingDiagStatus {
  if (!cachedStatus) emitStatus();
  return cachedStatus!;
}

export function updateRollingDiagConfig(partial: Partial<RollingDiagConfig>): RollingDiagConfig {
  const wasOn = isAnyLogOn();
  const prevHighPrio = config.highPriority;
  const nextHighPrio =
    typeof partial.highPriority === "boolean" ? partial.highPriority : config.highPriority;
  const autoEnableLive =
    nextHighPrio &&
    partial.highPriority === true &&
    partial.liveEnabled === undefined &&
    isTauriDesktop();

  config = {
    ...config,
    ...partial,
    highPriority: nextHighPrio,
    liveEnabled: autoEnableLive ? true : (partial.liveEnabled ?? config.liveEnabled),
    tempDir: (partial.tempDir ?? config.tempDir).trim(),
    liveFilePath: (partial.liveFilePath ?? config.liveFilePath).trim(),
    maxFiles: Number.isFinite(partial.maxFiles) ? clampFiles(partial.maxFiles!) : config.maxFiles,
    liveMaxBytes: Number.isFinite(partial.liveMaxBytes)
      ? clampBytes(partial.liveMaxBytes!)
      : config.liveMaxBytes,
  };
  setDiagHighPriorityActive(config.highPriority);
  if (partial.liveFilePath !== undefined || partial.liveEnabled !== undefined || autoEnableLive) {
    liveFileError = null;
    activeLiveFile = null;
    liveFileBytes = null;
  }
  if (partial.tempEnabled !== undefined) lastError = null;
  if (wasOn && !isAnyLogOn()) {
    pendingLines = [];
    pendingChars = 0;
  }
  saveConfig();
  emitStatus(true);
  if (prevHighPrio !== config.highPriority && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(HIGH_PRIORITY_DIAG_CHANGED_EVENT, {
        detail: { highPriority: config.highPriority },
      }),
    );
  }
  if (config.tempEnabled) {
    void refreshRollingDiagTempStatus();
  }
  // Create the live file right away, so it is there to see as soon as the switch goes on.
  if (config.liveEnabled && (partial.liveEnabled || partial.liveFilePath !== undefined || autoEnableLive)) {
    enqueueRollingLogLine(
      `[${new Date().toISOString()}] [INFO   ] [SYSTEM    ] STITCH DVR live diagnostics log on (max ${(config.liveMaxBytes / (1024 * 1024)).toFixed(1)} MB${config.highPriority ? ", HIGHEST PRIORITY" : ""})`,
      true,
    );
  } else if (prevHighPrio !== config.highPriority && isAnyLogOn()) {
    enqueueRollingLogLine(
      `[${new Date().toISOString()}] [INFO   ] [SYSTEM    ] Diagnostics Highest Priority Mode ${config.highPriority ? "ENABLED (0ms flush, disk sync, background queues yield)" : "DISABLED"}`,
      true,
    );
  }
  return { ...config };
}

export function notifyRollingLogLimitsChanged(): void {
  emitStatus();
}

function buildSessionHeader(): string {
  const now = new Date();
  return [
    `================================================================================`,
    `STITCH DVR ROLLING DIAGNOSTICS SESSION`,
    `Started At : ${now.toISOString()} (${now.toLocaleString()})`,
    `User Agent : ${typeof navigator !== "undefined" ? navigator.userAgent : "N/A"}`,
    `================================================================================`,
    ``,
  ].join("\n");
}

export function enqueueRollingLogLine(line: string, urgent: boolean = false): void {
  if (!isAnyLogOn()) return;
  attachUnloadHooks();

  if (!sessionHeaderWritten) {
    sessionHeaderWritten = true;
    const hdr = buildSessionHeader();
    pendingLines.push(hdr);
    pendingChars += hdr.length;
  }

  const normalized = line.endsWith("\n") ? line : `${line}\n`;
  pendingLines.push(normalized);
  pendingChars += normalized.length;

  // Prevent unbounded queue growth during extreme freezes
  const maxQueueChars = config.highPriority ? HIGH_PRIO_MAX_QUEUE_CHARS : MAX_QUEUE_CHARS;
  if (pendingChars > maxQueueChars) {
    let excess = pendingChars - maxQueueChars;
    while (excess > 0 && pendingLines.length > 1) {
      const removed = pendingLines.shift()!;
      excess -= removed.length;
      pendingChars -= removed.length;
    }
  }

  if (config.highPriority || urgent || pendingChars >= 16 * 1024) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    void flushRollingLogQueueNow();
    return;
  }

  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flushRollingLogQueueNow();
    }, FLUSH_DEBOUNCE_MS);
  }
}

async function appendToBrowserTempStore(
  chunk: string,
  maxFileBytes: number,
  maxFiles: number,
): Promise<void> {
  let files: BrowserTempDiagFile[] = [];
  try {
    const raw = await get<BrowserTempDiagFile[]>(IDB_ROLLING_FILES_KEY);
    if (Array.isArray(raw)) files = raw;
  } catch {
    files = [];
  }

  const chunkBytes = new Blob([chunk]).size;
  const now = Date.now();
  let current = files.length > 0 ? files[files.length - 1] : null;
  if (!current || current.bytes + chunkBytes > maxFileBytes) {
    current = {
      name: `stitch-dvr-diag-${formatStampForFilename(new Date(now))}.txt`,
      createdAt: now,
      bytes: 0,
      text: "",
    };
    files.push(current);
  }
  current.text += chunk;
  current.bytes += chunkBytes;

  // Delete oldest files when exceeding maxFiles
  while (files.length > maxFiles) {
    files.shift();
  }

  try {
    await set(IDB_ROLLING_FILES_KEY, files);
  } catch {
    // If IDB quota exceeded, aggressively keep only the latest file
    if (files.length > 1) {
      files = [files[files.length - 1]];
      await set(IDB_ROLLING_FILES_KEY, files).catch(() => {});
    }
  }

  activeTempFile = current.name;
  activeTempFileBytes = current.bytes;
  tempFileCount = files.length;
  totalTempBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  fileList = files.map((f) => f.name);
  browserFileMeta = files.map((f) => ({
    name: f.name,
    createdAt: f.createdAt,
    bytes: f.bytes,
  }));
}

interface NativeTempStatus {
  tempDir: string;
  fileCount: number;
  totalBytes: number;
  activeFile: string | null;
  activeFileBytes: number;
  files: string[];
}

function applyNativeTempStatus(st: NativeTempStatus): void {
  if (!config.tempDir && st.tempDir) cachedDefaultTempDir = st.tempDir;
  activeTempFile = st.activeFile;
  activeTempFileBytes = st.activeFileBytes;
  tempFileCount = st.fileCount;
  totalTempBytes = st.totalBytes;
  fileList = st.files || [];
}

export async function flushRollingLogQueueNow(): Promise<void> {
  if (flushing || pendingLines.length === 0 || !isAnyLogOn()) return;
  flushing = true;
  const highPrioFlush = config.highPriority;
  if (highPrioFlush) beginDiagPriorityYield();
  const chunk = pendingLines.join("");
  pendingLines = [];
  pendingChars = 0;

  const maxFileBytes = getEffectiveMaxFileBytes();
  const maxFiles = config.maxFiles;

  try {
    if (isTauriDesktop()) {
      const invoke = await getTauriInvoke();
      const res = await invoke<{
        tempStatus: NativeTempStatus | null;
        tempError: string | null;
        liveFile: string | null;
        liveFileBytes: number | null;
        liveFileError: string | null;
      }>("diag_append_rolling_log", {
        chunk,
        tempEnabled: config.tempEnabled,
        tempDir: config.tempDir || null,
        maxFileBytes,
        maxFiles,
        liveEnabled: config.liveEnabled,
        liveFilePath: config.liveFilePath || null,
        liveMaxBytes: config.liveMaxBytes,
        highPriority: highPrioFlush,
      });
      if (res.tempStatus) applyNativeTempStatus(res.tempStatus);
      if (config.liveEnabled) {
        activeLiveFile = res.liveFile;
        liveFileBytes = res.liveFileBytes;
        liveFileError = res.liveFileError;
      }
      lastFlushAt = Date.now();
      lastError = res.tempError;
    } else {
      await appendToBrowserTempStore(chunk, maxFileBytes, maxFiles);
      lastFlushAt = Date.now();
      lastError = null;
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
  } finally {
    if (highPrioFlush) endDiagPriorityYield();
    flushing = false;
    emitStatus(Boolean(lastError || liveFileError));
    if (pendingLines.length > 0 && isAnyLogOn()) {
      if (config.highPriority) {
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        queueMicrotask(() => {
          void flushRollingLogQueueNow();
        });
      } else if (!flushTimer) {
        flushTimer = setTimeout(() => {
          flushTimer = null;
          void flushRollingLogQueueNow();
        }, FLUSH_DEBOUNCE_MS);
      }
    }
  }
}

export async function refreshRollingDiagTempStatus(): Promise<RollingDiagStatus> {
  try {
    if (isTauriDesktop()) {
      const invoke = await getTauriInvoke();
      if (!cachedDefaultTempDir) {
        try {
          cachedDefaultTempDir = await invoke<string>("diag_get_default_temp_dir");
        } catch {
          // ignore
        }
      }
      applyNativeTempStatus(
        await invoke<NativeTempStatus>("diag_get_temp_status", { tempDir: config.tempDir || null }),
      );
      lastError = null;
    } else {
      const raw = await get<BrowserTempDiagFile[]>(IDB_ROLLING_FILES_KEY);
      const files = Array.isArray(raw) ? raw : [];
      const latest = files.length > 0 ? files[files.length - 1] : null;
      activeTempFile = latest ? latest.name : null;
      activeTempFileBytes = latest ? latest.bytes : 0;
      tempFileCount = files.length;
      totalTempBytes = files.reduce((sum, f) => sum + f.bytes, 0);
      fileList = files.map((f) => f.name);
      browserFileMeta = files.map((f) => ({
        name: f.name,
        createdAt: f.createdAt,
        bytes: f.bytes,
      }));
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
  }
  emitStatus();
  return getRollingDiagStatus();
}

export async function pickRollingTempFolder(): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  const invoke = await getTauriInvoke();
  const chosen = await invoke<string | null>("diag_pick_folder", {
    defaultDir: config.tempDir || cachedDefaultTempDir || null,
  });
  if (chosen) {
    updateRollingDiagConfig({ tempDir: chosen });
    await flushRollingLogQueueNow();
    await refreshRollingDiagTempStatus();
  }
  return chosen || null;
}

export async function pickCustomLiveLogFile(): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  const invoke = await getTauriInvoke();
  const chosen = await invoke<string | null>("diag_pick_log_file", {
    defaultPath: config.liveFilePath || null,
  });
  if (chosen) {
    updateRollingDiagConfig({ liveFilePath: chosen, liveEnabled: true });
  }
  return chosen || null;
}

export async function openRollingTempFolder(): Promise<{ openedNative: boolean; path?: string }> {
  if (isTauriDesktop()) {
    const invoke = await getTauriInvoke();
    const path = await invoke<string>("diag_open_temp_folder", {
      tempDir: config.tempDir || null,
    });
    return { openedNative: true, path };
  }
  await refreshRollingDiagTempStatus();
  return { openedNative: false };
}

export async function clearRollingTempFolder(): Promise<void> {
  if (isTauriDesktop()) {
    const invoke = await getTauriInvoke();
    await invoke("diag_clear_temp_folder", {
      tempDir: config.tempDir || null,
    });
  } else {
    await set(IDB_ROLLING_FILES_KEY, []);
  }
  activeTempFile = null;
  activeTempFileBytes = 0;
  tempFileCount = 0;
  totalTempBytes = 0;
  fileList = [];
  browserFileMeta = [];
  sessionHeaderWritten = false;
  emitStatus();
}

export async function downloadBrowserTempDiagFile(name: string): Promise<void> {
  const raw = await get<BrowserTempDiagFile[]>(IDB_ROLLING_FILES_KEY);
  const files = Array.isArray(raw) ? raw : [];
  const target = files.find((f) => f.name === name);
  if (!target) return;
  const blob = new Blob([target.text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = target.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function downloadAllBrowserTempDiagFiles(): Promise<void> {
  const raw = await get<BrowserTempDiagFile[]>(IDB_ROLLING_FILES_KEY);
  const files = Array.isArray(raw) ? raw : [];
  if (files.length === 0) return;
  const combined = files
    .map(
      (f) =>
        `==================== ${f.name} (${(f.bytes / 1024).toFixed(1)} KB) ====================\n${f.text}`,
    )
    .join("\n\n");
  const blob = new Blob([combined], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `stitch-dvr-rolling-diagnostics-${formatStampForFilename(new Date())}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
