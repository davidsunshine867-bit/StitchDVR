import { get, set } from "idb-keyval";
import { isTauriDesktop } from "./platformFs";
import { safeLocalStorage } from "./utils";

const ROLLING_CONFIG_KEY = "stitch_dvr_diag_rolling_config_v1";
const IDB_ROLLING_FILES_KEY = "stitch_diag_rolling_files_v1";
const MAX_QUEUE_CHARS = 160 * 1024;
const FLUSH_DEBOUNCE_MS = 200;

export const ROLLING_LOG_STATUS_EVENT = "stitch-diag-rolling-status";

export interface RollingDiagConfig {
  enabled: boolean;
  tempDir: string;
  customFilePath: string;
  maxFiles: number;
}

export interface BrowserTempDiagFile {
  name: string;
  createdAt: number;
  bytes: number;
  text: string;
}

export interface RollingDiagStatus {
  enabled: boolean;
  isDesktop: boolean;
  tempDir: string;
  defaultTempDir: string;
  customFilePath: string;
  maxFiles: number;
  maxFileBytes: number;
  totalBudgetBytes: number;
  activeTempFile: string | null;
  activeTempFileBytes: number;
  tempFileCount: number;
  totalTempBytes: number;
  customFileBytes: number | null;
  customFileError: string | null;
  lastFlushAt: number | null;
  lastError: string | null;
  files: string[];
  browserFiles?: Array<{ name: string; createdAt: number; bytes: number }>;
}

const DEFAULT_CONFIG: RollingDiagConfig = {
  enabled: true,
  tempDir: "",
  customFilePath: "",
  maxFiles: 5,
};

function loadConfig(): RollingDiagConfig {
  try {
    const raw = safeLocalStorage.getItem(ROLLING_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    const maxFiles = Math.max(
      1,
      Math.min(100, Math.round(Number(parsed?.maxFiles) || DEFAULT_CONFIG.maxFiles)),
    );
    return {
      enabled: typeof parsed?.enabled === "boolean" ? parsed.enabled : true,
      tempDir: typeof parsed?.tempDir === "string" ? parsed.tempDir.trim() : "",
      customFilePath:
        typeof parsed?.customFilePath === "string" ? parsed.customFilePath.trim() : "",
      maxFiles,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

let config: RollingDiagConfig = loadConfig();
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
let customFileBytes: number | null = null;
let customFileError: string | null = null;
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

function emitStatus(): void {
  const maxFileBytes = getEffectiveMaxFileBytes();
  cachedStatus = {
    enabled: config.enabled,
    isDesktop: isTauriDesktop(),
    tempDir: config.tempDir || cachedDefaultTempDir,
    defaultTempDir: cachedDefaultTempDir,
    customFilePath: config.customFilePath,
    maxFiles: config.maxFiles,
    maxFileBytes,
    totalBudgetBytes: maxFileBytes * config.maxFiles,
    activeTempFile,
    activeTempFileBytes,
    tempFileCount,
    totalTempBytes,
    customFileBytes,
    customFileError,
    lastFlushAt,
    lastError,
    files: fileList,
    browserFiles: browserFileMeta,
  };
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ROLLING_LOG_STATUS_EVENT, { detail: cachedStatus }));
  }
}

function formatStampForFilename(d: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`;
}

async function getTauriInvoke() {
  const mod = await import("@tauri-apps/api/core");
  return mod.invoke;
}

function attachUnloadHooks(): void {
  if (unloadHooksAttached || typeof window === "undefined") return;
  unloadHooksAttached = true;
  const triggerFlush = () => {
    if (pendingLines.length > 0 && config.enabled) {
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
  if (config.enabled) {
    enqueueRollingLogLine(
      `[${new Date().toISOString()}] [${new Date().toLocaleTimeString()}] [INFO   ] [SYSTEM    ] Stitch DVR Rolling Diagnostics initialized (persistent temp rolling log active)`,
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
  config = {
    enabled: typeof partial.enabled === "boolean" ? partial.enabled : config.enabled,
    tempDir: typeof partial.tempDir === "string" ? partial.tempDir.trim() : config.tempDir,
    customFilePath:
      typeof partial.customFilePath === "string"
        ? partial.customFilePath.trim()
        : config.customFilePath,
    maxFiles:
      typeof partial.maxFiles === "number" && Number.isFinite(partial.maxFiles)
        ? Math.max(1, Math.min(100, Math.round(partial.maxFiles)))
        : config.maxFiles,
  };
  if (typeof partial.customFilePath === "string") {
    customFileError = null;
  }
  saveConfig();
  emitStatus();
  if (config.enabled) {
    void refreshRollingDiagTempStatus();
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
  if (!config.enabled) return;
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
  if (pendingChars > MAX_QUEUE_CHARS) {
    let excess = pendingChars - MAX_QUEUE_CHARS;
    while (excess > 0 && pendingLines.length > 1) {
      const removed = pendingLines.shift()!;
      excess -= removed.length;
      pendingChars -= removed.length;
    }
  }

  if (urgent || pendingChars >= 16 * 1024) {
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

export async function flushRollingLogQueueNow(): Promise<void> {
  if (flushing || pendingLines.length === 0 || !config.enabled) return;
  flushing = true;
  const chunk = pendingLines.join("");
  pendingLines = [];
  pendingChars = 0;

  const maxFileBytes = getEffectiveMaxFileBytes();
  const maxFiles = config.maxFiles;

  try {
    if (isTauriDesktop()) {
      const invoke = await getTauriInvoke();
      const res = await invoke<{
        tempDir: string;
        activeTempFile: string;
        tempFileCount: number;
        activeTempFileBytes: number;
        totalTempBytes: number;
        customFileBytes: number | null;
        customFileError: string | null;
        files: string[];
      }>("diag_append_rolling_log", {
        chunk,
        tempDir: config.tempDir || null,
        customFilePath: config.customFilePath || null,
        maxFileBytes,
        maxFiles,
      });
      if (!config.tempDir && res.tempDir) {
        cachedDefaultTempDir = res.tempDir;
      }
      activeTempFile = res.activeTempFile;
      activeTempFileBytes = res.activeTempFileBytes;
      tempFileCount = res.tempFileCount;
      totalTempBytes = res.totalTempBytes;
      customFileBytes = res.customFileBytes;
      customFileError = res.customFileError;
      fileList = res.files || [];
      lastFlushAt = Date.now();
      lastError = null;
    } else {
      await appendToBrowserTempStore(chunk, maxFileBytes, maxFiles);
      lastFlushAt = Date.now();
      lastError = null;
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
  } finally {
    flushing = false;
    emitStatus();
    if (pendingLines.length > 0 && config.enabled) {
      if (!flushTimer) {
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
      const res = await invoke<{
        tempDir: string;
        fileCount: number;
        totalBytes: number;
        activeFile: string | null;
        activeFileBytes: number;
        files: string[];
      }>("diag_get_temp_status", {
        tempDir: config.tempDir || null,
      });
      if (!config.tempDir && res.tempDir) {
        cachedDefaultTempDir = res.tempDir;
      }
      activeTempFile = res.activeFile;
      activeTempFileBytes = res.activeFileBytes;
      tempFileCount = res.fileCount;
      totalTempBytes = res.totalBytes;
      fileList = res.files || [];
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
    defaultPath: config.customFilePath || null,
  });
  if (chosen) {
    updateRollingDiagConfig({ customFilePath: chosen, enabled: true });
    // Immediately write a marker so the user sees the file created on disk right away
    enqueueRollingLogLine(
      `[${new Date().toLocaleTimeString()}] [INFO] [SYSTEM] Live rolling log file attached: ${chosen}`,
      true,
    );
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
