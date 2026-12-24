import React, { useState, useEffect, useCallback } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  Trash2,
  X,
  Activity,
  Download,
  Zap,
  Sliders,
  FolderOpen,
  FileText,
  RotateCcw,
} from "lucide-react";
import { useAppVersion } from "../config/version";
import {
  DiagnosticEvent,
  AppInspectorContext,
  getDiagnostics,
  clearDiagnostics,
  copyDiagnosticReportToClipboard,
  isAdvancedDiagEnabled,
  setAdvancedDiagEnabled,
  getAdvancedDiagMaxBytes,
  setAdvancedDiagMaxBytes,
  getAdvancedDiagCurrentBytes,
  getAdvancedDiagnostics,
  clearAdvancedDiagnostics,
  downloadDiagnosticFile,
  getFullSystemPerfSnapshot,
} from "../diagnostics";
import {
  ROLLING_LOG_STATUS_EVENT,
  RollingDiagStatus,
  clearRollingTempFolder,
  downloadAllBrowserTempDiagFiles,
  downloadBrowserTempDiagFile,
  flushRollingLogQueueNow,
  getRollingDiagStatus,
  openRollingTempFolder,
  pickCustomLiveLogFile,
  pickRollingTempFolder,
  refreshRollingDiagTempStatus,
  updateRollingDiagConfig,
} from "../diagRollingLog";
import { refreshYouTubeBackendDiagnosticsSnapshot } from "../youtube/youtubeService";

interface DiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  appContext?: AppInspectorContext;
}

function formatSizeShort(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) {
    return `${Number.isInteger(mb) ? mb : mb.toFixed(mb >= 10 ? 1 : 2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export default function DiagnosticsModal({
  isOpen,
  onClose,
  appContext,
}: DiagnosticsModalProps) {
  const { displayVersion: appDisplayVersion } = useAppVersion();
  const [logs, setLogs] = useState<DiagnosticEvent[]>([]);
  const [isAdvanced, setIsAdvanced] = useState<boolean>(() => isAdvancedDiagEnabled());
  const [maxBytes, setMaxBytesState] = useState<number>(() => getAdvancedDiagMaxBytes());
  const [currentBytes, setCurrentBytes] = useState<number>(() => getAdvancedDiagCurrentBytes());
  const [rollingStatus, setRollingStatus] = useState<RollingDiagStatus>(() => getRollingDiagStatus());
  const [maxFilesInput, setMaxFilesInput] = useState<string>(() =>
    String(getRollingDiagStatus().maxFiles),
  );
  const [showBrowserFilesPanel, setShowBrowserFilesPanel] = useState(false);
  const [rollingFeedback, setRollingFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [filterLevel, setFilterLevel] = useState<
    "ALL" | "ERROR" | "WARN" | "PERF" | "JUMP" | "TRANSITION"
  >("ALL");
  const [perfSnapshot, setPerfSnapshot] = useState<
    ReturnType<typeof getFullSystemPerfSnapshot> | null
  >(null);

  const showTempFeedback = useCallback((msg: string) => {
    setRollingFeedback(msg);
    window.setTimeout(() => {
      setRollingFeedback((cur) => (cur === msg ? null : cur));
    }, 3200);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const refreshData = () => {
      if (isAdvanced) {
        setLogs(getAdvancedDiagnostics());
      } else {
        setLogs(getDiagnostics());
      }
      setCurrentBytes(getAdvancedDiagCurrentBytes());
      setPerfSnapshot(getFullSystemPerfSnapshot(appContext));
    };

    const handleRollingStatus = (e: Event) => {
      const detail = (e as CustomEvent<RollingDiagStatus>).detail;
      const next = detail || getRollingDiagStatus();
      setRollingStatus(next);
      setMaxFilesInput(String(next.maxFiles));
    };

    refreshData();
    void refreshRollingDiagTempStatus().then((st) => {
      setRollingStatus(st);
      setMaxFilesInput(String(st.maxFiles));
    });
    void refreshYouTubeBackendDiagnosticsSnapshot().then(() => refreshData());

    const handleDiagEvent = () => refreshData();
    const handleAdvEvent = () => refreshData();
    const handleToggle = () => {
      setIsAdvanced(isAdvancedDiagEnabled());
      refreshData();
    };

    window.addEventListener("stitch-diagnostic-event", handleDiagEvent);
    window.addEventListener("stitch-advanced-diag-event", handleAdvEvent);
    window.addEventListener("stitch-advanced-diag-toggle", handleToggle);
    window.addEventListener(ROLLING_LOG_STATUS_EVENT, handleRollingStatus);

    const interval = setInterval(refreshData, 500);

    return () => {
      window.removeEventListener("stitch-diagnostic-event", handleDiagEvent);
      window.removeEventListener("stitch-advanced-diag-event", handleAdvEvent);
      window.removeEventListener("stitch-advanced-diag-toggle", handleToggle);
      window.removeEventListener(ROLLING_LOG_STATUS_EVENT, handleRollingStatus);
      clearInterval(interval);
    };
  }, [isOpen, isAdvanced, appContext]);

  if (!isOpen) return null;

  const errorCount = logs.filter((l) => l.level === "ERROR").length;
  const warnCount = logs.filter((l) => l.level === "WARN").length;
  const perfCount = logs.filter(
    (l) => l.subsystem === "PERF" || l.subsystem === "UI" || l.subsystem === "CACHE",
  ).length;
  const jumpCount = logs.filter((l) => l.subsystem === "JUMP").length;
  const transitionCount = logs.filter(
    (l) => l.subsystem === "TRANSITION" || l.subsystem === "PHOTO" || l.subsystem === "SEEK",
  ).length;

  const filteredLogs = logs.filter((l) => {
    if (filterLevel === "ERROR") return l.level === "ERROR";
    if (filterLevel === "WARN") return l.level === "WARN" || l.level === "ERROR";
    if (filterLevel === "PERF")
      return l.subsystem === "PERF" || l.subsystem === "UI" || l.subsystem === "CACHE";
    if (filterLevel === "JUMP") return l.subsystem === "JUMP";
    if (filterLevel === "TRANSITION")
      return l.subsystem === "TRANSITION" || l.subsystem === "PHOTO" || l.subsystem === "SEEK";
    return true;
  });

  const handleToggleAdvanced = () => {
    const nextState = !isAdvanced;
    setIsAdvanced(nextState);
    setAdvancedDiagEnabled(nextState);
    if (nextState) {
      setLogs(getAdvancedDiagnostics());
    } else {
      setLogs(getDiagnostics());
    }
  };

  const handleToggleRollingLog = () => {
    const nextEnabled = !rollingStatus.enabled;
    updateRollingDiagConfig({ enabled: nextEnabled });
    if (nextEnabled) {
      void flushRollingLogQueueNow();
      showTempFeedback("Rolling live log enabled");
    } else {
      showTempFeedback("Rolling live log paused");
    }
  };

  const handleMaxBytesChange = (bytes: number) => {
    setMaxBytesState(bytes);
    setAdvancedDiagMaxBytes(bytes);
  };

  const handleMaxFilesChange = (raw: string) => {
    setMaxFilesInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 100) {
      updateRollingDiagConfig({ maxFiles: parsed });
    }
  };

  const handleSetTempFolder = async () => {
    try {
      if (!rollingStatus.isDesktop) {
        setShowBrowserFilesPanel(true);
        showTempFeedback("Temp logs are saved automatically in browser storage in web mode.");
        return;
      }
      const chosen = await pickRollingTempFolder();
      if (chosen) {
        showTempFeedback(`Temp diag folder set: ${chosen}`);
      }
    } catch (err) {
      showTempFeedback(`Failed to set temp folder: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleOpenTempFolder = async () => {
    try {
      await flushRollingLogQueueNow();
      const res = await openRollingTempFolder();
      if (!res.openedNative) {
        setShowBrowserFilesPanel((prev) => !prev);
      }
    } catch (err) {
      showTempFeedback(`Failed to open temp folder: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleResetTempFolder = async () => {
    updateRollingDiagConfig({ tempDir: "" });
    await refreshRollingDiagTempStatus();
    showTempFeedback("Reset Temp Diag Folder to default OS temp location");
  };

  const handleSetCustomLogFile = async () => {
    try {
      if (!rollingStatus.isDesktop) {
        showTempFeedback("Live TXT file path picker requires the desktop app. Use Open Temp Diag Folder to download rotating web logs.");
        return;
      }
      const chosen = await pickCustomLiveLogFile();
      if (chosen) {
        showTempFeedback(`Live log file attached: ${chosen}`);
      }
    } catch (err) {
      showTempFeedback(`Failed to pick log file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleClearCustomLogFile = () => {
    updateRollingDiagConfig({ customFilePath: "" });
    showTempFeedback("Detached custom live log file (temp diag folder remains active)");
  };

  const handleClearTempFiles = async () => {
    await clearRollingTempFolder();
    showTempFeedback("Cleared rotating temp diagnostic files");
  };

  const handleCopy = async () => {
    await refreshYouTubeBackendDiagnosticsSnapshot();
    const success = await copyDiagnosticReportToClipboard(appContext);
    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleDownloadFile = async () => {
    await refreshYouTubeBackendDiagnosticsSnapshot();
    downloadDiagnosticFile(appContext, isAdvanced);
  };

  const handleClear = () => {
    if (isAdvanced) {
      clearAdvancedDiagnostics();
    }
    clearDiagnostics();
    setLogs([]);
    setCurrentBytes(0);
  };

  const activeFileBytes = rollingStatus.activeTempFileBytes || currentBytes;
  const usedPercent = Math.min(100, Math.round((activeFileBytes / Math.max(1, maxBytes)) * 100));
  const totalBudgetBytes = maxBytes * rollingStatus.maxFiles;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 animate-in fade-in duration-200 select-none">
      <div
        className={`bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden ${
          isAdvanced ? "ds-processing-modal" : ""
        }`}
      >
        {/* Header */}
        <div
          data-font-group="modal_headers"
          className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-zinc-850 bg-zinc-900/80 font-group-hover-highlight"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`p-2 rounded-xl border shrink-0 ${
                errorCount > 0
                  ? "bg-red-500/10 border-red-500/30 text-red-400"
                  : warnCount > 0
                    ? "bg-yellow-500/10 border-yellow-500/30 text-yellow-400"
                    : isAdvanced
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.2)]"
                      : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
              }`}
            >
              {errorCount > 0 ? (
                <AlertTriangle className="w-5 h-5" />
              ) : isAdvanced ? (
                <Zap className="w-5 h-5 animate-pulse" />
              ) : (
                <Activity className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold text-white">
                  System Diagnostics &amp; Playback Telemetry
                </h2>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                  {appContext?.version || appDisplayVersion}
                </span>
                {isAdvanced && (
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded border bg-red-950/80 text-red-300 border-red-600 shadow-[0_0_8px_rgba(239,68,68,0.4)]">
                    ADVANCED ACTIVE
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                Crash-safe rolling log files, real-time error logs, transition traces, and telemetry.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Rolling Live Log Toggle Button */}
            <button
              onClick={handleToggleRollingLog}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border ${
                rollingStatus.enabled
                  ? "bg-emerald-950/70 border-emerald-500/60 text-emerald-300 hover:bg-emerald-900/70"
                  : "bg-zinc-900 hover:bg-zinc-800 border-zinc-750 text-zinc-400 hover:text-white"
              }`}
              title="Continuously flush diagnostics to rotating log files so data survives crashes or freezes"
            >
              <FileText className={`w-3.5 h-3.5 ${rollingStatus.enabled ? "text-emerald-400" : "text-zinc-500"}`} />
              <span>Rolling Log: {rollingStatus.enabled ? "ON" : "OFF"}</span>
            </button>

            {/* Advanced Details Toggle Button */}
            <button
              onClick={handleToggleAdvanced}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border shadow-sm ${
                isAdvanced
                  ? "bg-amber-500/20 border-amber-500/60 text-amber-300 hover:bg-amber-500/30 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
                  : "bg-zinc-900 hover:bg-zinc-800 border-zinc-750 text-zinc-300 hover:text-white"
              }`}
              title="Toggle high-frequency playback & transition telemetry"
            >
              <Zap className={`w-3.5 h-3.5 ${isAdvanced ? "text-amber-400 fill-amber-400/30" : "text-zinc-400"}`} />
              <span>Advanced Details: {isAdvanced ? "ON" : "OFF"}</span>
            </button>

            {/* Save TEXT File Button */}
            <button
              onClick={handleDownloadFile}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer active:scale-95 shadow-md shadow-emerald-950/40"
              title="Save a one-click snapshot TXT file of what is recorded so far"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save TXT File</span>
            </button>

            <button
              onClick={handleCopy}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all shadow-sm cursor-pointer ${
                copied
                  ? "bg-emerald-600 text-white"
                  : "bg-blue-600 hover:bg-blue-500 text-white active:scale-95"
              }`}
              title="Copy complete markdown error log to paste into chat"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copied!" : "Copy Log"}</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Rolling Log Rotation & Storage Location Bar */}
        <div className="px-5 py-2.5 bg-amber-950/15 border-b border-amber-900/35 space-y-2 text-xs font-mono">
          {/* Row 1: Per-file size, max files, Total Temp Diag File Size & meter */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-amber-300 font-bold flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                <span>Temp Diag File Size:</span>
              </span>
              <div className="flex items-center gap-1 flex-wrap">
                {[
                  { label: "512 KB", bytes: 512 * 1024 },
                  { label: "1 MB", bytes: 1024 * 1024 },
                  { label: "2 MB", bytes: 2 * 1024 * 1024 },
                  { label: "5 MB", bytes: 5 * 1024 * 1024 },
                  { label: "10 MB", bytes: 10 * 1024 * 1024 },
                  { label: "25 MB", bytes: 25 * 1024 * 1024 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    onClick={() => handleMaxBytesChange(preset.bytes)}
                    className={`px-2 py-0.5 rounded text-[10.5px] border transition-all cursor-pointer ${
                      maxBytes === preset.bytes
                        ? "bg-amber-500 text-black font-bold border-amber-400 shadow-sm"
                        : "bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                <div className="flex items-center gap-1 ml-0.5 bg-zinc-900 border border-zinc-750 px-1.5 py-0.5 rounded">
                  <input
                    type="number"
                    min="0.5"
                    max="500"
                    step="0.5"
                    value={Math.round((maxBytes / (1024 * 1024)) * 10) / 10}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val) && val > 0) {
                        handleMaxBytesChange(Math.round(val * 1024 * 1024));
                      }
                    }}
                    className="w-11 bg-zinc-800 text-amber-300 font-bold px-1 text-[10.5px] rounded border border-zinc-700 focus:outline-none focus:border-amber-400 text-center"
                    title="Custom max size per rotating log file (MB)"
                  />
                  <span className="text-[10px] text-zinc-400">MB</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 bg-zinc-900 border border-zinc-750 px-2 py-0.5 rounded">
                <span className="text-[10px] text-zinc-400">Max Files:</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={maxFilesInput}
                  onChange={(e) => handleMaxFilesChange(e.target.value)}
                  onBlur={() => setMaxFilesInput(String(rollingStatus.maxFiles))}
                  className="w-11 bg-zinc-800 text-amber-300 font-bold px-1 text-[10.5px] rounded border border-zinc-700 focus:outline-none focus:border-amber-400 text-center"
                  title="Maximum rotating log files to keep (oldest deleted automatically)"
                />
              </div>

              <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/50 text-emerald-300 text-[10.5px] font-bold">
                Total Temp Diag File Size: {formatSizeShort(totalBudgetBytes)}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="text-right text-[10.5px]">
                <span className="text-zinc-400">Active: </span>
                <span className="text-amber-300 font-bold">{formatSizeShort(activeFileBytes)}</span>
                <span className="text-zinc-500"> / {formatSizeShort(maxBytes)}</span>
                <span className="text-zinc-600 mx-1">·</span>
                <span className="text-zinc-300">
                  {rollingStatus.tempFileCount}/{rollingStatus.maxFiles} files
                </span>
              </div>
              <div className="w-16 h-2 bg-zinc-800 rounded-full overflow-hidden border border-zinc-700">
                <div
                  className={`h-full transition-all duration-300 ${
                    usedPercent > 85 ? "bg-amber-400" : "bg-emerald-500"
                  }`}
                  style={{ width: `${usedPercent}%` }}
                />
              </div>
              <span
                className={`font-bold text-[10px] px-1.5 py-0.5 rounded border ${
                  rollingStatus.enabled
                    ? "text-emerald-400 bg-emerald-950/60 border-emerald-700"
                    : "text-zinc-400 bg-zinc-900 border-zinc-700"
                }`}
              >
                {rollingStatus.enabled ? "Rotating" : "Paused"}
              </span>
            </div>
          </div>

          {/* Row 2: Temp Diag Folder & Custom Live Log TXT File */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-800/60 text-[10.5px]">
            {/* Temp Diag Folder */}
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className="text-zinc-500 shrink-0">Temp Diag Folder:</span>
              <span
                className="text-zinc-200 bg-zinc-900/90 border border-zinc-800 rounded px-2 py-0.5 truncate max-w-[300px]"
                title={
                  rollingStatus.isDesktop
                    ? rollingStatus.tempDir || "Default OS Temp Folder"
                    : "Automatic rotating browser temp storage (IndexedDB)"
                }
              >
                {rollingStatus.isDesktop
                  ? rollingStatus.tempDir || "Default OS Temp"
                  : "Browser Temp Storage (IndexedDB)"}
              </span>
              <button
                type="button"
                onClick={() => void handleOpenTempFolder()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 cursor-pointer shrink-0 transition-colors"
                title={
                  rollingStatus.isDesktop
                    ? "Open the temp diagnostics folder in Windows Explorer"
                    : "View & download rotating temp diagnostic files"
                }
              >
                <FolderOpen className="w-3 h-3 text-amber-400" />
                <span>Open Temp Diag Folder</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSetTempFolder()}
                className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer shrink-0 transition-colors"
                title="Choose a custom folder for ongoing rolling temp diagnostic files"
              >
                Set Folder
              </button>
              {rollingStatus.isDesktop && rollingStatus.tempDir && rollingStatus.tempDir !== rollingStatus.defaultTempDir && (
                <button
                  type="button"
                  onClick={() => void handleResetTempFolder()}
                  className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                  title="Reset Temp Diag Folder to default"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Optional Custom Live Log TXT File */}
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-zinc-500 shrink-0">Live Log File:</span>
              <span
                className={`rounded px-2 py-0.5 border truncate max-w-[220px] ${
                  rollingStatus.customFilePath
                    ? "bg-emerald-950/35 border-emerald-700/50 text-emerald-200"
                    : "bg-zinc-900/70 border-zinc-800 text-zinc-500 italic"
                }`}
                title={rollingStatus.customFilePath || "Optional: choose a TXT file to mirror diagnostics in real time"}
              >
                {rollingStatus.customFilePath || "Not set (temp folder active)"}
              </span>
              <button
                type="button"
                onClick={() => void handleSetCustomLogFile()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-950/60 hover:bg-blue-900/70 border border-blue-700/60 text-blue-200 cursor-pointer shrink-0 transition-colors"
                title="Choose a TXT file location to continuously write live diagnostics to"
              >
                <FileText className="w-3 h-3" />
                <span>{rollingStatus.customFilePath ? "Change File" : "Set Live Log File"}</span>
              </button>
              {rollingStatus.customFilePath && (
                <button
                  type="button"
                  onClick={handleClearCustomLogFile}
                  className="p-1 rounded bg-zinc-900 hover:bg-red-950/60 border border-zinc-700 hover:border-red-700/60 text-zinc-400 hover:text-red-300 cursor-pointer shrink-0"
                  title="Clear custom live log file path"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {(rollingFeedback || rollingStatus.customFileError || rollingStatus.lastError) && (
            <div className="flex items-center justify-between gap-2 text-[10.5px] pt-0.5">
              {rollingFeedback && <span className="text-emerald-300">{rollingFeedback}</span>}
              {(rollingStatus.customFileError || rollingStatus.lastError) && (
                <span className="text-rose-400 ml-auto">
                  {rollingStatus.customFileError || rollingStatus.lastError}
                </span>
              )}
            </div>
          )}

          {/* Browser / Web Rotating Temp Diag Files Viewer */}
          {showBrowserFilesPanel && (
            <div className="mt-1 p-2.5 rounded-xl bg-zinc-950/90 border border-zinc-800 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-bold text-amber-300">
                  Saved Temp Diagnostic Files ({rollingStatus.browserFiles?.length || 0}/{rollingStatus.maxFiles} · Total {formatSizeShort(rollingStatus.totalTempBytes)})
                </span>
                <div className="flex items-center gap-1.5">
                  {(rollingStatus.browserFiles?.length || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => void downloadAllBrowserTempDiagFiles()}
                      className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] cursor-pointer"
                    >
                      Download All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleClearTempFiles()}
                    className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-red-900/70 text-zinc-300 hover:text-red-200 text-[10px] cursor-pointer"
                  >
                    Clear Temp
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBrowserFilesPanel(false)}
                    className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {(!rollingStatus.browserFiles || rollingStatus.browserFiles.length === 0) ? (
                <div className="text-[10.5px] text-zinc-500 italic py-2">
                  No temp diagnostic files written yet. Keep Rolling Log ON to capture events automatically.
                </div>
              ) : (
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {[...rollingStatus.browserFiles].reverse().map((f) => (
                    <div
                      key={f.name}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-zinc-900/80 border border-zinc-800 text-[10.5px]"
                    >
                      <span className="truncate text-zinc-200">{f.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-zinc-500">{formatSizeShort(f.bytes)}</span>
                        <span className="text-zinc-600">{new Date(f.createdAt).toLocaleTimeString()}</span>
                        <button
                          type="button"
                          onClick={() => void downloadBrowserTempDiagFile(f.name)}
                          className="text-emerald-400 hover:text-emerald-300 cursor-pointer flex items-center gap-0.5"
                        >
                          <Download className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Status Metrics Bar & Content */}
        <div
          data-font-group="diagnostics_panel"
          className="flex flex-col flex-1 overflow-hidden font-group-hover-highlight"
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 bg-zinc-900/30 border-b border-zinc-850 text-xs font-mono">
            <div className="bg-zinc-900/70 border border-zinc-800 p-2 rounded-xl">
              <span className="text-zinc-500 block text-[10px] uppercase tracking-wider">
                Active Album
              </span>
              <span className="text-zinc-200 font-medium truncate block mt-0.5">
                {appContext?.activeAlbum || "Loose Media"}
              </span>
            </div>
            <div className="bg-zinc-900/70 border border-zinc-800 p-2 rounded-xl">
              <span className="text-zinc-500 block text-[10px] uppercase tracking-wider">
                Total Media Items
              </span>
              <span className="text-zinc-200 font-medium block mt-0.5">
                {appContext?.totalVideos ?? 0} files
              </span>
            </div>
            <div className="bg-zinc-900/70 border border-zinc-800 p-2 rounded-xl">
              <span className="text-zinc-500 block text-[10px] uppercase tracking-wider">
                Errors / Warnings
              </span>
              <span
                className={`font-medium block mt-0.5 ${
                  errorCount > 0
                    ? "text-red-400 font-bold"
                    : warnCount > 0
                      ? "text-yellow-400"
                      : "text-emerald-400"
                }`}
              >
                {errorCount} errors, {warnCount} warnings
              </span>
            </div>
            <div className="bg-zinc-900/70 border border-zinc-800 p-2 rounded-xl">
              <span className="text-zinc-500 block text-[10px] uppercase tracking-wider">
                Playback Events
              </span>
              <span className="text-blue-400 font-medium block mt-0.5">
                {logs.length} events ({perfCount} perf/clicks)
              </span>
            </div>
          </div>

          {perfSnapshot && (
            <div className="px-3 py-1.5 bg-zinc-950/80 border-b border-zinc-850 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-400">
              <span>
                DOM:{" "}
                <b className={perfSnapshot.domMem.domNodes > 4000 ? "text-amber-400" : "text-zinc-200"}>
                  {perfSnapshot.domMem.domNodes}
                </b>{" "}
                nodes ({perfSnapshot.domMem.videoElements}v/{perfSnapshot.domMem.imgElements}i)
              </span>
              <span>
                Caches: <b className="text-zinc-200">{perfSnapshot.resources.thumbnailCacheSize}</b>{" "}
                thumbs / <b className="text-zinc-200">{perfSnapshot.resources.filmstripCacheSize}</b>{" "}
                strips
              </span>
              <span>
                Queues:{" "}
                <b
                  className={
                    perfSnapshot.resources.videoThumbQueueLen +
                      perfSnapshot.resources.photoThumbQueueLen +
                      perfSnapshot.resources.filmstripQueueLen >
                    0
                      ? "text-amber-300"
                      : "text-emerald-400"
                  }
                >
                  {perfSnapshot.resources.videoThumbQueueLen +
                    perfSnapshot.resources.photoThumbQueueLen +
                    perfSnapshot.resources.filmstripQueueLen}
                </b>{" "}
                queued /{" "}
                <b className="text-zinc-200">
                  {perfSnapshot.resources.activeVideoThumbDecoders +
                    perfSnapshot.resources.activePhotoThumbDecoders +
                    perfSnapshot.resources.activeFilmstripWorkers}
                </b>{" "}
                active
              </span>
              <span>
                Retained LRU:{" "}
                <b
                  className={
                    (perfSnapshot.app.albumVideosCacheTotalItems ?? 0) > 0
                      ? "text-cyan-300"
                      : "text-zinc-300"
                  }
                >
                  {perfSnapshot.app.albumVideosCacheCount ?? 0} albums (
                  {perfSnapshot.app.albumVideosCacheTotalItems ?? 0} items)
                </b>
              </span>
              {perfSnapshot.domMem.jsHeapUsedMB !== null && (
                <span>
                  Heap: <b className="text-zinc-200">{perfSnapshot.domMem.jsHeapUsedMB} MB</b> /{" "}
                  {perfSnapshot.domMem.jsHeapTotalMB} MB
                </span>
              )}
            </div>
          )}

          {/* Log Filter and Actions Bar */}
          <div className="flex items-center justify-between px-4 py-2 bg-zinc-900/40 border-b border-zinc-850 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-zinc-500 text-[11px] mr-1">Filter:</span>
              <button
                onClick={() => setFilterLevel("ALL")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "ALL"
                    ? "bg-zinc-700 text-white font-bold"
                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                }`}
              >
                All ({logs.length})
              </button>
              <button
                onClick={() => setFilterLevel("PERF")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "PERF"
                    ? "bg-cyan-900/60 text-cyan-200 border border-cyan-700/50 font-bold"
                    : "text-zinc-400 hover:text-cyan-300 hover:bg-zinc-800"
                }`}
              >
                Perf &amp; Clicks ({perfCount})
              </button>
              <button
                onClick={() => setFilterLevel("ERROR")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "ERROR"
                    ? "bg-red-900/60 text-red-200 border border-red-700/50 font-bold"
                    : "text-zinc-400 hover:text-red-300 hover:bg-zinc-800"
                }`}
              >
                Errors ({errorCount})
              </button>
              <button
                onClick={() => setFilterLevel("WARN")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "WARN"
                    ? "bg-yellow-900/60 text-yellow-200 border border-yellow-700/50 font-bold"
                    : "text-zinc-400 hover:text-yellow-300 hover:bg-zinc-800"
                }`}
              >
                Warnings &amp; Errors ({errorCount + warnCount})
              </button>
              <button
                onClick={() => setFilterLevel("JUMP")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "JUMP"
                    ? "bg-blue-900/60 text-blue-200 border border-blue-700/50 font-bold"
                    : "text-zinc-400 hover:text-blue-300 hover:bg-zinc-800"
                }`}
              >
                Jumps ({jumpCount})
              </button>
              <button
                onClick={() => setFilterLevel("TRANSITION")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "TRANSITION"
                    ? "bg-purple-900/60 text-purple-200 border border-purple-700/50 font-bold"
                    : "text-zinc-400 hover:text-purple-300 hover:bg-zinc-800"
                }`}
              >
                Transitions &amp; Photos ({transitionCount})
              </button>
            </div>

            <button
              onClick={handleClear}
              className="flex items-center gap-1 text-zinc-500 hover:text-zinc-300 text-xs px-2.5 py-1 rounded hover:bg-zinc-800/60 transition-colors cursor-pointer"
              title="Clear all in-memory logged events"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Logs</span>
            </button>
          </div>

          {/* Log Entries Stream */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2 font-mono text-xs select-text">
            {filteredLogs.length === 0 ? (
              <div className="text-center py-16 text-zinc-500 flex flex-col items-center justify-center">
                <CheckCircle2 className="w-8 h-8 text-zinc-700 mb-2" />
                <p className="text-zinc-400">No events found matching current filter.</p>
                <p className="text-zinc-600 text-[11px] mt-1">
                  {isAdvanced
                    ? "Advanced details is active. Playback ticks, clip boundary transitions, photo buffers, and seeks will appear here and flush to rolling logs in real time."
                    : 'Turn on "Advanced Details" above to record high-resolution playback decisions and photo transitions.'}
                </p>
              </div>
            ) : (
              filteredLogs.map((item) => (
                <div
                  key={item.id}
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    item.level === "ERROR"
                      ? "bg-red-950/20 border-red-900/40 text-red-200"
                      : item.level === "WARN"
                        ? "bg-yellow-950/20 border-yellow-900/40 text-yellow-200"
                        : item.subsystem === "JUMP"
                          ? "bg-blue-950/20 border-blue-900/40 text-blue-200"
                          : item.subsystem === "PERF" ||
                              item.subsystem === "UI" ||
                              item.subsystem === "CACHE"
                            ? "bg-cyan-950/20 border-cyan-900/40 text-cyan-200"
                            : item.subsystem === "TRANSITION" || item.subsystem === "PHOTO"
                              ? "bg-purple-950/25 border-purple-800/40 text-purple-200"
                              : item.subsystem === "ADVANCED"
                                ? "bg-amber-950/15 border-amber-900/30 text-amber-200"
                                : "bg-zinc-900/40 border-zinc-850 text-zinc-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] text-zinc-500 font-mono">{item.timeStr}</span>
                      <span
                        className={`text-[9.5px] font-bold px-1.5 py-0.2 rounded uppercase ${
                          item.level === "ERROR"
                            ? "bg-red-900/70 text-red-200 border border-red-700"
                            : item.level === "WARN"
                              ? "bg-yellow-900/70 text-yellow-200 border border-yellow-700"
                              : item.level === "SUCCESS"
                                ? "bg-emerald-900/70 text-emerald-200 border border-emerald-700"
                                : "bg-zinc-800 text-zinc-300"
                        }`}
                      >
                        {item.level}
                      </span>
                      <span className="text-[9.5px] bg-zinc-800 text-zinc-400 px-1.5 py-0.2 rounded uppercase border border-zinc-750">
                        {item.subsystem}
                      </span>
                    </div>
                  </div>

                  <div className="mt-1 text-zinc-200 leading-relaxed font-mono text-[11.5px] break-words">
                    {item.message}
                  </div>

                  {item.data && (
                    <pre className="mt-1.5 p-2 bg-black/60 border border-zinc-800/80 rounded text-[10.5px] text-zinc-400 overflow-x-auto whitespace-pre-wrap font-mono">
                      {JSON.stringify(item.data, null, 2)}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-zinc-850 bg-zinc-900/70 flex items-center justify-between text-xs text-zinc-400">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-zinc-500">Stitch DVR Diagnostic Engine</span>
            <span>•</span>
            <span className="text-emerald-400/90">
              Rolling log rotates oldest files automatically so crash diagnostics stay saved
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleDownloadFile}
              className="text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer flex items-center gap-1 font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save TXT File</span>
            </button>
            <button
              onClick={onClose}
              className="px-3.5 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg cursor-pointer transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
