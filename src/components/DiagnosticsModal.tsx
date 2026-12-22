import React, { useState, useEffect } from "react";
import { 
  AlertTriangle, 
  CheckCircle2, 
  Copy, 
  Check, 
  Trash2, 
  X, 
  Terminal, 
  Activity,
  Layers,
  Clock,
  HardDrive,
  Info,
  Download,
  Zap,
  Sliders,
  PlayCircle,
  PauseCircle,
  ShieldAlert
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
  isAdvancedDiagAutoStopped,
  getAdvancedDiagnostics,
  clearAdvancedDiagnostics,
  downloadDiagnosticFile,
  getFullSystemPerfSnapshot,
} from "../diagnostics";
import { refreshYouTubeBackendDiagnosticsSnapshot } from "../youtube/youtubeService";

interface DiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  appContext?: AppInspectorContext;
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
  const [autoStopped, setAutoStopped] = useState<boolean>(() => isAdvancedDiagAutoStopped());
  const [copied, setCopied] = useState(false);
  const [filterLevel, setFilterLevel] = useState<"ALL" | "ERROR" | "WARN" | "PERF" | "JUMP" | "TRANSITION">("ALL");
  const [perfSnapshot, setPerfSnapshot] = useState<ReturnType<typeof getFullSystemPerfSnapshot> | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const refreshData = () => {
      if (isAdvanced) {
        setLogs(getAdvancedDiagnostics());
      } else {
        setLogs(getDiagnostics());
      }
      setCurrentBytes(getAdvancedDiagCurrentBytes());
      setAutoStopped(isAdvancedDiagAutoStopped());
      setPerfSnapshot(getFullSystemPerfSnapshot(appContext));
    };

    refreshData();
    void refreshYouTubeBackendDiagnosticsSnapshot().then(() => refreshData());

    const handleDiagEvent = () => refreshData();
    const handleAdvEvent = () => refreshData();
    const handleAutoStop = () => {
      setAutoStopped(true);
      refreshData();
    };
    const handleToggle = () => {
      setIsAdvanced(isAdvancedDiagEnabled());
      refreshData();
    };

    window.addEventListener("stitch-diagnostic-event", handleDiagEvent);
    window.addEventListener("stitch-advanced-diag-event", handleAdvEvent);
    window.addEventListener("stitch-advanced-diag-autostop", handleAutoStop);
    window.addEventListener("stitch-advanced-diag-toggle", handleToggle);

    const interval = setInterval(refreshData, 500);

    return () => {
      window.removeEventListener("stitch-diagnostic-event", handleDiagEvent);
      window.removeEventListener("stitch-advanced-diag-event", handleAdvEvent);
      window.removeEventListener("stitch-advanced-diag-autostop", handleAutoStop);
      window.removeEventListener("stitch-advanced-diag-toggle", handleToggle);
      clearInterval(interval);
    };
  }, [isOpen, isAdvanced, appContext]);

  if (!isOpen) return null;

  const errorCount = logs.filter((l) => l.level === "ERROR").length;
  const warnCount = logs.filter((l) => l.level === "WARN").length;
  const perfCount = logs.filter((l) => l.subsystem === "PERF" || l.subsystem === "UI" || l.subsystem === "CACHE").length;
  const jumpCount = logs.filter((l) => l.subsystem === "JUMP").length;
  const transitionCount = logs.filter((l) => l.subsystem === "TRANSITION" || l.subsystem === "PHOTO" || l.subsystem === "SEEK").length;

  const filteredLogs = logs.filter((l) => {
    if (filterLevel === "ERROR") return l.level === "ERROR";
    if (filterLevel === "WARN") return l.level === "WARN" || l.level === "ERROR";
    if (filterLevel === "PERF") return l.subsystem === "PERF" || l.subsystem === "UI" || l.subsystem === "CACHE";
    if (filterLevel === "JUMP") return l.subsystem === "JUMP";
    if (filterLevel === "TRANSITION") return l.subsystem === "TRANSITION" || l.subsystem === "PHOTO" || l.subsystem === "SEEK";
    return true;
  });

  const handleToggleAdvanced = () => {
    const nextState = !isAdvanced;
    setIsAdvanced(nextState);
    setAdvancedDiagEnabled(nextState);
    if (nextState) {
      setAutoStopped(false);
      setLogs(getAdvancedDiagnostics());
    } else {
      setLogs(getDiagnostics());
    }
  };

  const handleMaxBytesChange = (bytes: number) => {
    setMaxBytesState(bytes);
    setAdvancedDiagMaxBytes(bytes);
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
    setAutoStopped(false);
  };

  const usedPercent = Math.min(100, Math.round((currentBytes / Math.max(1, maxBytes)) * 100));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 animate-in fade-in duration-200 select-none">
      <div className={`bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden ${
        isAdvanced ? "ds-processing-modal" : ""
      }`}>
        {/* Header */}
        <div data-font-group="modal_headers" className="flex items-center justify-between px-6 py-3.5 border-b border-zinc-850 bg-zinc-900/80 font-group-hover-highlight">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl border ${
              errorCount > 0 
                ? "bg-red-500/10 border-red-500/30 text-red-400" 
                : warnCount > 0 
                ? "bg-yellow-500/10 border-yellow-500/30 text-yellow-400" 
                : isAdvanced
                ? "bg-amber-500/10 border-amber-500/30 text-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.2)]"
                : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
            }`}>
              {errorCount > 0 ? (
                <AlertTriangle className="w-5 h-5" />
              ) : isAdvanced ? (
                <Zap className="w-5 h-5 animate-pulse" />
              ) : (
                <Activity className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">System Diagnostics & Playback Telemetry</h2>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
                  {appContext?.version || appDisplayVersion}
                </span>
                {isAdvanced && (
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                    autoStopped
                      ? "bg-amber-950/80 text-amber-300 border-amber-600 animate-pulse"
                      : "bg-red-950/80 text-red-300 border-red-600 shadow-[0_0_8px_rgba(239,68,68,0.4)]"
                  }`}>
                    {autoStopped ? "LIMIT REACHED (AUTO-STOPPED)" : "ADVANCED DETAILS ACTIVE"}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Real-time error logs, transition traces, photo timeouts, and high-resolution playback diagnostics.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Advanced Details Toggle Button */}
            <button
              onClick={handleToggleAdvanced}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border shadow-sm ${
                isAdvanced
                  ? "bg-amber-500/20 border-amber-500/60 text-amber-300 hover:bg-amber-500/30 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
                  : "bg-zinc-900 hover:bg-zinc-800 border-zinc-750 text-zinc-300 hover:text-white"
              }`}
              title="Toggle high-frequency playback & transition telemetry (Records up to configured limit)"
            >
              <Zap className={`w-3.5 h-3.5 ${isAdvanced ? "text-amber-400 fill-amber-400/30" : "text-zinc-400"}`} />
              <span>Advanced Details: {isAdvanced ? "ON" : "OFF"}</span>
            </button>

            {/* Save TEXT File Button */}
            <button
              onClick={handleDownloadFile}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer active:scale-95 shadow-md shadow-emerald-950/40"
              title="Save diagnostics text file to disk"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save TXT File</span>
            </button>

            <button
              onClick={handleCopy}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all shadow-sm cursor-pointer ${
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

        {/* Advanced Details Configuration Banner (when active) */}
        {isAdvanced && (
          <div className="px-6 py-2.5 bg-amber-950/20 border-b border-amber-900/40 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
            <div className="flex items-center gap-3">
              <span className="text-amber-300 font-bold flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                Advanced Diag Buffer Limit:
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
                    className={`px-2 py-0.5 rounded text-[11px] border transition-all cursor-pointer ${
                      maxBytes === preset.bytes
                        ? "bg-amber-500 text-black font-bold border-amber-400 shadow-sm"
                        : "bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                <div className="flex items-center gap-1 ml-1 bg-zinc-900 border border-zinc-750 px-1.5 py-0.5 rounded">
                  <span className="text-[10px] text-zinc-400 font-mono">Custom:</span>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={Math.round((maxBytes / (1024 * 1024)) * 10) / 10}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!isNaN(val) && val > 0) {
                        handleMaxBytesChange(Math.round(val * 1024 * 1024));
                      }
                    }}
                    className="w-12 bg-zinc-800 text-amber-300 font-bold px-1 text-[11px] rounded border border-zinc-700 focus:outline-none focus:border-amber-400 text-center font-mono"
                  />
                  <span className="text-[10px] text-zinc-400 font-mono">MB</span>
                </div>
              </div>
            </div>

            {/* Live Size & Meter */}
            <div className="flex items-center gap-3 min-w-[220px]">
              <div className="text-right text-[11px]">
                <span className="text-zinc-400">Recorded: </span>
                <span className="text-amber-300 font-bold">{(currentBytes / 1024).toFixed(1)} KB</span>
                <span className="text-zinc-500"> / {(maxBytes / (1024 * 1024)).toFixed(1)} MB</span>
              </div>
              <div className="w-24 h-2 bg-zinc-800 rounded-full overflow-hidden border border-zinc-700">
                <div 
                  className={`h-full transition-all duration-300 ${
                    autoStopped ? "bg-amber-400" : usedPercent > 80 ? "bg-red-500" : "bg-emerald-500"
                  }`}
                  style={{ width: `${usedPercent}%` }}
                />
              </div>
              {autoStopped ? (
                <span className="text-amber-400 font-bold text-[10px] bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-700">
                  Stopped
                </span>
              ) : (
                <span className="text-emerald-400 font-bold text-[10px] bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-700 animate-pulse">
                  Streaming
                </span>
              )}
            </div>
          </div>
        )}

        {/* Status Metrics Bar & Content */}
        <div data-font-group="diagnostics_panel" className="flex flex-col flex-1 overflow-hidden font-group-hover-highlight">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 bg-zinc-900/30 border-b border-zinc-850 text-xs font-mono">
            <div className="bg-zinc-900/70 border border-zinc-800 p-2 rounded-xl">
              <span className="text-zinc-500 block text-[10px] uppercase tracking-wider">Active Album</span>
              <span className="text-zinc-200 font-medium truncate block mt-0.5">
                {appContext?.activeAlbum || "Loose Media"}
              </span>
            </div>
            <div className="bg-zinc-900/70 border border-zinc-800 p-2 rounded-xl">
              <span className="text-zinc-500 block text-[10px] uppercase tracking-wider">Total Media Items</span>
              <span className="text-zinc-200 font-medium block mt-0.5">
                {appContext?.totalVideos ?? 0} files
              </span>
            </div>
            <div className="bg-zinc-900/70 border border-zinc-800 p-2 rounded-xl">
              <span className="text-zinc-500 block text-[10px] uppercase tracking-wider">Errors / Warnings</span>
              <span className={`font-medium block mt-0.5 ${
                errorCount > 0 ? "text-red-400 font-bold" : warnCount > 0 ? "text-yellow-400" : "text-emerald-400"
              }`}>
                {errorCount} errors, {warnCount} warnings
              </span>
            </div>
            <div className="bg-zinc-900/70 border border-zinc-800 p-2 rounded-xl">
              <span className="text-zinc-500 block text-[10px] uppercase tracking-wider">Playback Events</span>
              <span className="text-blue-400 font-medium block mt-0.5">
                {logs.length} events ({perfCount} perf/clicks)
              </span>
            </div>
          </div>

          {perfSnapshot && (
            <div className="px-3 py-1.5 bg-zinc-950/80 border-b border-zinc-850 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-400">
              <span>
                DOM: <b className={perfSnapshot.domMem.domNodes > 4000 ? "text-amber-400" : "text-zinc-200"}>{perfSnapshot.domMem.domNodes}</b> nodes
                ({perfSnapshot.domMem.videoElements}v/{perfSnapshot.domMem.imgElements}i)
              </span>
              <span>
                Caches: <b className="text-zinc-200">{perfSnapshot.resources.thumbnailCacheSize}</b> thumbs /{" "}
                <b className="text-zinc-200">{perfSnapshot.resources.filmstripCacheSize}</b> strips
              </span>
              <span>
                Queues: <b className={(perfSnapshot.resources.videoThumbQueueLen + perfSnapshot.resources.photoThumbQueueLen + perfSnapshot.resources.filmstripQueueLen) > 0 ? "text-amber-300" : "text-emerald-400"}>
                  {perfSnapshot.resources.videoThumbQueueLen + perfSnapshot.resources.photoThumbQueueLen + perfSnapshot.resources.filmstripQueueLen}
                </b> queued /{" "}
                <b className="text-zinc-200">
                  {perfSnapshot.resources.activeVideoThumbDecoders + perfSnapshot.resources.activePhotoThumbDecoders + perfSnapshot.resources.activeFilmstripWorkers}
                </b> active
              </span>
              <span>
                Retained LRU: <b className={(perfSnapshot.app.albumVideosCacheTotalItems ?? 0) > 0 ? "text-cyan-300" : "text-zinc-300"}>
                  {perfSnapshot.app.albumVideosCacheCount ?? 0} albums ({perfSnapshot.app.albumVideosCacheTotalItems ?? 0} items)
                </b>
              </span>
              {perfSnapshot.domMem.jsHeapUsedMB !== null && (
                <span>
                  Heap: <b className="text-zinc-200">{perfSnapshot.domMem.jsHeapUsedMB} MB</b> / {perfSnapshot.domMem.jsHeapTotalMB} MB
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
                  filterLevel === "ALL" ? "bg-zinc-700 text-white font-bold" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                }`}
              >
                All ({logs.length})
              </button>
              <button
                onClick={() => setFilterLevel("PERF")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "PERF" ? "bg-cyan-900/60 text-cyan-200 border border-cyan-700/50 font-bold" : "text-zinc-400 hover:text-cyan-300 hover:bg-zinc-800"
                }`}
              >
                Perf & Clicks ({perfCount})
              </button>
              <button
                onClick={() => setFilterLevel("ERROR")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "ERROR" ? "bg-red-900/60 text-red-200 border border-red-700/50 font-bold" : "text-zinc-400 hover:text-red-300 hover:bg-zinc-800"
                }`}
              >
                Errors ({errorCount})
              </button>
              <button
                onClick={() => setFilterLevel("WARN")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "WARN" ? "bg-yellow-900/60 text-yellow-200 border border-yellow-700/50 font-bold" : "text-zinc-400 hover:text-yellow-300 hover:bg-zinc-800"
                }`}
              >
                Warnings & Errors ({errorCount + warnCount})
              </button>
              <button
                onClick={() => setFilterLevel("JUMP")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "JUMP" ? "bg-blue-900/60 text-blue-200 border border-blue-700/50 font-bold" : "text-zinc-400 hover:text-blue-300 hover:bg-zinc-800"
                }`}
              >
                Jumps ({jumpCount})
              </button>
              <button
                onClick={() => setFilterLevel("TRANSITION")}
                className={`px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                  filterLevel === "TRANSITION" ? "bg-purple-900/60 text-purple-200 border border-purple-700/50 font-bold" : "text-zinc-400 hover:text-purple-300 hover:bg-zinc-800"
                }`}
              >
                Transitions & Photos ({transitionCount})
              </button>
            </div>

            <button
              onClick={handleClear}
              className="flex items-center gap-1 text-zinc-500 hover:text-zinc-300 text-xs px-2.5 py-1 rounded hover:bg-zinc-800/60 transition-colors cursor-pointer"
              title="Clear all logged events"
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
                    ? "Advanced details is active. Playback ticks, clip boundary transitions, photo buffers, and seeks will appear here in real-time."
                    : "Turn on \"Advanced Details\" above to record high-resolution playback decisions and photo transitions."
                  }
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
                      : item.subsystem === "PERF" || item.subsystem === "UI" || item.subsystem === "CACHE"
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
                      <span className="text-[10px] text-zinc-500 font-mono">
                        {item.timeStr}
                      </span>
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
          <div className="flex items-center gap-2">
            <span className="text-zinc-500">Stitch DVR Diagnostic Engine</span>
            <span>•</span>
            <span className="text-amber-400/80">Max limit auto-stop protects against memory overflow</span>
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
