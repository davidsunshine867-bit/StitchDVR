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

const MB = 1024 * 1024;

function LogSwitch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
      className="inline-flex items-center gap-1.5 cursor-pointer shrink-0"
    >
      <span
        className={`relative w-8 h-4 rounded-full border transition-colors ${
          on ? "bg-emerald-600 border-emerald-500" : "bg-zinc-800 border-zinc-600"
        }`}
      >
        <span
          className={`absolute top-[1px] w-3 h-3 rounded-full bg-white transition-all ${on ? "left-[17px]" : "left-[1px]"}`}
        />
      </span>
      <span className={`w-6 text-left font-bold ${on ? "text-emerald-300" : "text-zinc-400"}`}>
        {on ? "ON" : "OFF"}
      </span>
    </button>
  );
}

function LogSizePicker({
  label,
  bytes,
  presetsMb,
  onChange,
}: {
  label: string;
  bytes: number;
  presetsMb: number[];
  onChange: (bytes: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Applied on Enter or on leaving the box: a half-typed size must not trim the log.
  const commit = () => {
    const mb = parseFloat(draft ?? "");
    if (mb > 0) onChange(Math.round(Math.max(0.1, Math.min(500, mb)) * MB));
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-1 flex-wrap">
      <span className="text-zinc-400 mr-0.5">{label}</span>
      {presetsMb.map((mb) => (
        <button
          key={mb}
          type="button"
          onClick={() => onChange(mb * MB)}
          className={`px-2 py-0.5 rounded text-[10.5px] border transition-all cursor-pointer ${
            bytes === mb * MB
              ? "bg-amber-500 text-black font-bold border-amber-400 shadow-sm"
              : "bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700"
          }`}
        >
          {mb} MB
        </button>
      ))}
      <input
        type="number"
        min="0.1"
        max="500"
        step="0.5"
        aria-label={`${label} custom size in MB`}
        title="Custom size in MB"
        value={draft ?? String(Math.round((bytes / MB) * 10) / 10)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== null && commit()}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className="w-14 bg-zinc-800 text-amber-300 font-bold px-1 py-0.5 text-[10.5px] rounded border border-zinc-700 focus:outline-none focus:border-amber-400 text-center"
      />
      <span className="text-[10px] text-zinc-400">MB</span>
    </div>
  );
}

function LogUsage({ used, max }: { used: number; max: number }) {
  const percent = Math.min(100, Math.round((used / Math.max(1, max)) * 100));
  return (
    <div className="flex items-center gap-2 text-[10.5px]">
      <span className="text-amber-300 font-bold">{formatSizeShort(used)}</span>
      <span className="text-zinc-500">of {formatSizeShort(max)}</span>
      <div className="w-16 h-2 bg-zinc-800 rounded-full overflow-hidden border border-zinc-700">
        <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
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

  const handleToggleTempLogs = () => {
    const tempEnabled = !rollingStatus.tempEnabled;
    updateRollingDiagConfig({ tempEnabled });
    showTempFeedback(tempEnabled ? "Temp log files on" : "Temp log files off. Existing files are kept.");
  };

  const handleToggleLiveLog = () => {
    if (!rollingStatus.isDesktop) {
      showTempFeedback("The live log file needs the desktop app.");
      return;
    }
    const liveEnabled = !rollingStatus.liveEnabled;
    updateRollingDiagConfig({ liveEnabled });
    showTempFeedback(liveEnabled ? "Live log file on" : "Live log file off. The existing file is kept.");
  };

  const handleToggleHighPriority = () => {
    const nextHighPrio = !rollingStatus.highPriority;
    updateRollingDiagConfig({
      highPriority: nextHighPrio,
      ...(nextHighPrio && rollingStatus.isDesktop && !rollingStatus.liveEnabled
        ? { liveEnabled: true }
        : {}),
    });
    showTempFeedback(
      nextHighPrio
        ? "Highest Priority Diagnostics ON — live log flushes immediately with disk sync above all background work"
        : "Highest Priority Diagnostics OFF",
    );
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
        showTempFeedback("The live log file needs the desktop app.");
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
    updateRollingDiagConfig({ liveFilePath: "" });
    showTempFeedback("Live log file reset to the default location");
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

  const liveLogOn = rollingStatus.liveEnabled && rollingStatus.isDesktop;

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
                {rollingStatus.highPriority && (
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded border bg-rose-950/90 text-rose-200 border-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.45)]">
                    HIGHEST PRIORITY
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                Log files, errors, transition traces, and telemetry.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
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

        {/* Log files: the live log and the temp logs are set up separately */}
        <div className="px-5 py-2.5 bg-amber-950/15 border-b border-amber-900/35 space-y-2 text-[10.5px] font-mono">
          <div className="grid md:grid-cols-2 gap-2">
            <section
              aria-label="Live log file"
              className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-2.5 space-y-2 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-amber-300 font-bold flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-amber-400" />
                  Live Log File
                </span>
                <LogSwitch on={liveLogOn} label="Live log file" onToggle={handleToggleLiveLog} />
              </div>
              <p className="text-zinc-400">
                One file, always up to date, so it survives a crash. When full, the oldest entries are removed.
              </p>
              <LogSizePicker
                label="Max size:"
                bytes={rollingStatus.liveMaxBytes}
                presetsMb={[1, 5, 10, 25, 50]}
                onChange={(liveMaxBytes) => updateRollingDiagConfig({ liveMaxBytes })}
              />
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="flex-1 min-w-0 text-zinc-200 bg-zinc-900/90 border border-zinc-800 rounded px-2 py-0.5 truncate"
                  title={rollingStatus.liveFilePath || rollingStatus.activeLiveFile || undefined}
                >
                  {!rollingStatus.isDesktop
                    ? "Desktop app only"
                    : rollingStatus.liveFilePath || rollingStatus.activeLiveFile || "Default location"}
                </span>
                <button
                  type="button"
                  onClick={() => void handleSetCustomLogFile()}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 cursor-pointer shrink-0 transition-colors"
                  title="Choose where the live log file is saved"
                >
                  Choose File
                </button>
                {rollingStatus.liveFilePath && (
                  <button
                    type="button"
                    onClick={handleClearCustomLogFile}
                    className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                    title="Reset to the default location"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
              {liveLogOn && (
                <LogUsage used={rollingStatus.liveFileBytes ?? 0} max={rollingStatus.liveMaxBytes} />
              )}
              <div
                className={`rounded-lg border px-2 py-1.5 flex items-start justify-between gap-2 transition-colors ${
                  rollingStatus.highPriority
                    ? "border-rose-500/60 bg-rose-950/35"
                    : "border-zinc-800/90 bg-zinc-900/50"
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11px] font-bold text-rose-300 flex items-center gap-1.5">
                    <Zap className="w-3 h-3 text-rose-400 shrink-0" />
                    <span>Highest Priority Mode (Above All Else)</span>
                  </div>
                  <p className="text-[10px] text-zinc-400 leading-snug">
                    Flushes every event to disk immediately with OS sync, detects render loops &amp; stalls, and yields background queues while writing.
                  </p>
                </div>
                <LogSwitch
                  on={rollingStatus.highPriority}
                  label="Highest Priority Diagnostics"
                  onToggle={handleToggleHighPriority}
                />
              </div>
            </section>

            <section
              aria-label="Temp log files"
              className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-2.5 space-y-2 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-amber-300 font-bold flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-amber-400" />
                  Temp Log Files
                </span>
                <LogSwitch
                  on={rollingStatus.tempEnabled}
                  label="Temp log files"
                  onToggle={handleToggleTempLogs}
                />
              </div>
              <p className="text-zinc-400">
                A set of smaller files. When the last one is full, the oldest file is deleted. Same entries as the live log.
              </p>
              <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap">
                <LogSizePicker
                  label="Size per file:"
                  bytes={maxBytes}
                  presetsMb={[1, 2, 5, 10]}
                  onChange={handleMaxBytesChange}
                />
                <label className="flex items-center gap-1.5">
                  <span className="text-zinc-400">Files:</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={maxFilesInput}
                    onChange={(e) => handleMaxFilesChange(e.target.value)}
                    onBlur={() => setMaxFilesInput(String(rollingStatus.maxFiles))}
                    className="w-11 bg-zinc-800 text-amber-300 font-bold px-1 py-0.5 rounded border border-zinc-700 focus:outline-none focus:border-amber-400 text-center"
                    title="How many files to keep"
                  />
                </label>
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="flex-1 min-w-0 text-zinc-200 bg-zinc-900/90 border border-zinc-800 rounded px-2 py-0.5 truncate"
                  title={rollingStatus.isDesktop ? rollingStatus.tempDir : "Saved in the browser"}
                >
                  {rollingStatus.isDesktop ? rollingStatus.tempDir || "Default location" : "Saved in the browser"}
                </span>
                <button
                  type="button"
                  onClick={() => void handleOpenTempFolder()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 cursor-pointer shrink-0 transition-colors"
                  title={
                    rollingStatus.isDesktop
                      ? "Open the temp diagnostics folder in Windows Explorer"
                      : "View and download the temp log files"
                  }
                >
                  <FolderOpen className="w-3 h-3 text-amber-400" />
                  <span>Open Folder</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSetTempFolder()}
                  className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer shrink-0 transition-colors"
                  title="Choose where the temp log files are saved"
                >
                  Set Folder
                </button>
                {rollingStatus.isDesktop &&
                  rollingStatus.tempDir &&
                  rollingStatus.tempDir !== rollingStatus.defaultTempDir && (
                    <button
                      type="button"
                      onClick={() => void handleResetTempFolder()}
                      className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                      title="Reset to the default location"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
              </div>
              {rollingStatus.tempEnabled && (
                <LogUsage used={rollingStatus.totalTempBytes} max={rollingStatus.totalBudgetBytes} />
              )}
            </section>
          </div>

          {(rollingFeedback || rollingStatus.liveFileError || rollingStatus.lastError) && (
            <div className="flex items-center justify-between gap-2 text-[10.5px] pt-0.5">
              {rollingFeedback && <span className="text-emerald-300">{rollingFeedback}</span>}
              {(rollingStatus.liveFileError || rollingStatus.lastError) && (
                <span className="text-rose-400 ml-auto">
                  {rollingStatus.liveFileError || rollingStatus.lastError}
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
                  No temp diagnostic files written yet. Turn Temp Log Files on to record them.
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
                    ? "Advanced details is active. Playback ticks, clip boundary transitions, photo buffers, and seeks will appear here and be saved to any log file that is on."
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
              {liveLogOn || rollingStatus.tempEnabled
                ? "Recording to disk. Oldest entries are removed automatically."
                : "Nothing is being saved to disk. Turn on a log file to record crashes."}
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
