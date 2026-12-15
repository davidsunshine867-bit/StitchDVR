import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Film,
  FolderOpen,
  Gauge,
  Loader2,
  Save,
  X,
  AlertTriangle,
} from "lucide-react";
import { VideoFile } from "../types";
import { isTauriEnvironment } from "../tauriWindowUtils";
import { isPhoto } from "../utils";
import { reportDiagnostic } from "../diagnostics";
import {
  PERFORMANCE_SETTINGS_EVENT,
  RifeExportProgressEvent,
  RifeExportResult,
  VideoPerformanceSettings,
  clampCustomFps,
  clampGpuIndex,
  getEffectiveTargetFps,
  getPerformanceSettings,
  getStoredDetectedRefreshRateHz,
  invokeCancelRifeExportJob,
  invokeExportRifeVideo,
  listenTauriEvent,
  pickRifeSavePath,
  pickRifeSourceVideo,
  revealInFileExplorer,
  updateLiquidFlowDiagnosticState,
} from "../performanceSettings";

export interface RifeExportPanelProps {
  initialVideo?: VideoFile | null;
  availableVideos?: VideoFile[];
  compact?: boolean;
  onClose?: () => void;
}

function getNativePathFromVideo(video: VideoFile | null | undefined): string {
  if (!video) return "";
  return (
    video.absolutePath ||
    (video.file as any)?.nativePath ||
    (video.file as any)?.absolutePath ||
    (video.file as any)?.path ||
    ""
  );
}

function buildSuggestedExportPath(sourcePath: string, targetFps: number): string {
  const clean = (sourcePath || "").trim();
  if (!clean) return "";
  const sep = clean.includes("\\") ? "\\" : "/";
  const lastSep = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  const dir = lastSep >= 0 ? clean.slice(0, lastSep) : "";
  const file = lastSep >= 0 ? clean.slice(lastSep + 1) : clean;
  const dotIdx = file.lastIndexOf(".");
  const stem = dotIdx > 0 ? file.slice(0, dotIdx) : file || "clip";
  const outName = `${stem}_LiquidFlow_${targetFps}fps.mp4`;
  return dir ? `${dir}${sep}${outName}` : outName;
}

function getDirAndFilename(fullPath: string): { dir: string; name: string } {
  const clean = (fullPath || "").trim();
  const lastSep = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  if (lastSep < 0) return { dir: "", name: clean };
  return {
    dir: clean.slice(0, lastSep),
    name: clean.slice(lastSep + 1),
  };
}

export const RifeExportPanel: React.FC<RifeExportPanelProps> = ({
  initialVideo,
  availableVideos = [],
  compact = false,
}) => {
  const isTauri = isTauriEnvironment();
  const [perfSettings, setPerfSettings] = useState<VideoPerformanceSettings>(() =>
    getPerformanceSettings(),
  );
  const defaultTargetFps = useMemo(() => {
    const hz = getStoredDetectedRefreshRateHz();
    const eff = getEffectiveTargetFps(perfSettings, true, hz);
    return clampCustomFps(eff ?? hz ?? 120, 120);
  }, [perfSettings]);

  const initialSourcePath = getNativePathFromVideo(
    initialVideo && !isPhoto(initialVideo.file as unknown as File) ? initialVideo : null,
  );

  const selectableClips = useMemo(() => {
    const map = new Map<string, { id: string; label: string; path: string }>();
    if (initialVideo && !isPhoto(initialVideo.file as unknown as File)) {
      const p = getNativePathFromVideo(initialVideo);
      if (p) {
        map.set(p, {
          id: initialVideo.id,
          label: `${initialVideo.name} (Active Clip)`,
          path: p,
        });
      }
    }
    for (const v of availableVideos) {
      if (!v || isPhoto(v.file as unknown as File)) continue;
      const p = getNativePathFromVideo(v);
      if (!p || map.has(p)) continue;
      map.set(p, {
        id: v.id,
        label: v.name,
        path: p,
      });
      if (map.size >= 80) break;
    }
    return Array.from(map.values());
  }, [initialVideo, availableVideos]);

  const [sourcePath, setSourcePath] = useState<string>(initialSourcePath);
  const [targetFps, setTargetFps] = useState<number>(defaultTargetFps);
  const [gpuIndex, setGpuIndex] = useState<number>(
    clampGpuIndex(perfSettings.liquidFlowGpuIndex, 0),
  );
  const [outputPath, setOutputPath] = useState<string>(() =>
    initialSourcePath ? buildSuggestedExportPath(initialSourcePath, defaultTargetFps) : "",
  );
  const [hasCustomOutputPath, setHasCustomOutputPath] = useState<boolean>(false);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [progress, setProgress] = useState<{
    stage: string;
    percent: number;
    framesDone: number;
    framesTotal: number;
    genFps: number;
    message: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<RifeExportResult | null>(null);
  const activeRunRef = useRef<boolean>(false);
  const lastInitialSourceRef = useRef<string>(initialSourcePath);
  const hasEditedTargetRef = useRef<boolean>(false);

  useEffect(() => {
    const onPerfChanged = (e: Event) => {
      const detail = (e as CustomEvent<VideoPerformanceSettings>)?.detail;
      const next = detail || getPerformanceSettings();
      setPerfSettings(next);
      if (!activeRunRef.current) {
        setGpuIndex(clampGpuIndex(next.liquidFlowGpuIndex, 0));
        if (!hasEditedTargetRef.current) {
          const hz = getStoredDetectedRefreshRateHz();
          const eff = getEffectiveTargetFps(next, true, hz);
          setTargetFps(clampCustomFps(eff ?? hz ?? 120, 120));
        }
      }
    };
    window.addEventListener(PERFORMANCE_SETTINGS_EVENT, onPerfChanged);
    return () => window.removeEventListener(PERFORMANCE_SETTINGS_EVENT, onPerfChanged);
  }, []);

  useEffect(() => {
    if (
      initialSourcePath &&
      !isExporting &&
      (!sourcePath || initialSourcePath !== lastInitialSourceRef.current)
    ) {
      lastInitialSourceRef.current = initialSourcePath;
      setSourcePath(initialSourcePath);
      if (!hasCustomOutputPath) {
        setOutputPath(buildSuggestedExportPath(initialSourcePath, targetFps));
      }
      setExportError(null);
      setExportResult(null);
    }
  }, [initialSourcePath, sourcePath, hasCustomOutputPath, targetFps, isExporting]);

  useEffect(() => {
    if (!hasCustomOutputPath && sourcePath) {
      setOutputPath(buildSuggestedExportPath(sourcePath, targetFps));
    }
  }, [sourcePath, targetFps, hasCustomOutputPath]);

  const handlePickSource = async () => {
    const { dir } = getDirAndFilename(sourcePath);
    const picked = await pickRifeSourceVideo(dir || null);
    if (picked) {
      setSourcePath(picked);
      setHasCustomOutputPath(false);
      setOutputPath(buildSuggestedExportPath(picked, targetFps));
      setExportError(null);
      setExportResult(null);
    }
  };

  const handlePickSave = async () => {
    const suggested = outputPath || buildSuggestedExportPath(sourcePath, targetFps) || "LiquidFlow_Export.mp4";
    const { dir, name } = getDirAndFilename(suggested);
    const srcDir = getDirAndFilename(sourcePath).dir;
    const picked = await pickRifeSavePath({
      defaultDir: dir || srcDir || null,
      defaultName: name || `LiquidFlow_${targetFps}fps.mp4`,
    });
    if (picked) {
      setOutputPath(picked);
      setHasCustomOutputPath(true);
    }
  };

  const handleStartExport = async () => {
    if (!isTauri || !sourcePath.trim() || isExporting) return;

    const cleanSource = sourcePath.trim();
    const cleanOutput = outputPath.trim() || buildSuggestedExportPath(cleanSource, targetFps);

    setIsExporting(true);
    activeRunRef.current = true;
    setExportError(null);
    setExportResult(null);
    setProgress({
      stage: "extract",
      percent: 2,
      framesDone: 0,
      framesTotal: 0,
      genFps: 0,
      message: "Initializing RIFE Vulkan export pipeline...",
    });

    updateLiquidFlowDiagnosticState({
      exportStatus: `Running (${targetFps} FPS · GPU ${gpuIndex})`,
      lastExportPath: cleanOutput || null,
      lastExportError: null,
    });
    reportDiagnostic(
      "INFO",
      "LIQUIDFLOW",
      `[RIFE-EXPORT-START] source="${cleanSource}" output="${cleanOutput || "(auto)"}" target=${targetFps}fps gpu=${gpuIndex}`,
    );

    const normalizedSource = cleanSource.replace(/\\/g, "/").toLowerCase();
    let lastStage = "";
    const unlisten = await listenTauriEvent<RifeExportProgressEvent>(
      "rife-export-progress",
      (payload) => {
        if (!activeRunRef.current) return;
        const evtSrc = (payload?.sourcePath || "").replace(/\\/g, "/").toLowerCase();
        if (evtSrc && evtSrc !== normalizedSource) return;

        const stage = payload?.stage || "extract";
        const pct = Math.max(0, Math.min(100, Math.round(payload?.percent ?? 0)));
        const msg = payload?.message || "Rendering RIFE export...";

        if (stage !== lastStage) {
          lastStage = stage;
          reportDiagnostic(
            "INFO",
            "LIQUIDFLOW",
            `[RIFE-EXPORT-STAGE:${stage.toUpperCase()}] ${pct}% — ${msg}`,
          );
        }

        setProgress({
          stage,
          percent: pct,
          framesDone: payload?.framesDone ?? 0,
          framesTotal: payload?.framesTotal ?? 0,
          genFps: payload?.genFps ?? 0,
          message: msg,
        });
      },
    );

    try {
      const res = await invokeExportRifeVideo({
        sourcePath: cleanSource,
        outputPath: cleanOutput || null,
        targetFps,
        gpuIndex,
      });
      if (!activeRunRef.current) return;
      setExportResult(res);
      setOutputPath(res.outputPath);
      setProgress(null);
      updateLiquidFlowDiagnosticState({
        exportStatus: `Completed (${res.targetFps} FPS · ${res.encoderUsed})`,
        lastExportPath: res.outputPath,
        lastExportError: null,
      });
      reportDiagnostic(
        "SUCCESS",
        "LIQUIDFLOW",
        `[RIFE-EXPORT-DONE] saved="${res.outputPath}" encoder=${res.encoderUsed} frames=${res.framesGenerated} elapsedMs=${res.elapsedMs}`,
      );
    } catch (err: any) {
      if (!activeRunRef.current) return;
      const errMsg = err?.message || String(err) || "RIFE video export failed.";
      setExportError(errMsg);
      setProgress(null);
      updateLiquidFlowDiagnosticState({
        exportStatus: /cancel/i.test(errMsg) ? "Cancelled" : "Failed",
        lastExportError: errMsg,
      });
      reportDiagnostic("WARN", "LIQUIDFLOW", `[RIFE-EXPORT-ERROR] ${errMsg}`);
    } finally {
      activeRunRef.current = false;
      setIsExporting(false);
      unlisten();
    }
  };

  const handleCancelExport = () => {
    activeRunRef.current = false;
    void invokeCancelRifeExportJob();
    setIsExporting(false);
    setProgress(null);
    setExportError("RIFE video export cancelled by user.");
    updateLiquidFlowDiagnosticState({
      exportStatus: "Cancelled",
      lastExportError: "Cancelled by user",
    });
    reportDiagnostic("INFO", "LIQUIDFLOW", "[RIFE-EXPORT-CANCEL] Export cancelled by user.");
  };

  const stageLabel =
    progress?.stage === "extract"
      ? "Extracting Source Frames"
      : progress?.stage === "interpolate"
        ? "RIFE Vulkan Synthesis"
        : progress?.stage === "encode"
          ? "Encoding High-FPS MP4"
          : "Preparing RIFE Export";

  return (
    <div className={compact ? "space-y-3" : "space-y-3.5"}>
      {!isTauri && (
        <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-800/40 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            LiquidFlow requires the StitchDVR Desktop App for local Vulkan GPU acceleration.
          </span>
        </div>
      )}

      {/* Source Clip Selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-blue-400" />
            <span>Source Video Clip</span>
          </label>
          {selectableClips.length > 0 && (
            <span className="text-[11px] font-mono text-zinc-500">
              {selectableClips.length} loaded clip{selectableClips.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        {selectableClips.length > 0 && (
          <select
            value={selectableClips.some((c) => c.path === sourcePath) ? sourcePath : "__custom__"}
            disabled={isExporting}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "__custom__") return;
              setSourcePath(val);
              setHasCustomOutputPath(false);
              setOutputPath(buildSuggestedExportPath(val, targetFps));
              setExportError(null);
              setExportResult(null);
            }}
            aria-label="Select loaded clip for RIFE export"
            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none disabled:opacity-60"
          >
            {selectableClips.map((c) => (
              <option key={c.path} value={c.path}>
                {c.label}
              </option>
            ))}
            {!selectableClips.some((c) => c.path === sourcePath) && (
              <option value="__custom__">
                {sourcePath ? `Custom: ${getDirAndFilename(sourcePath).name}` : "Choose clip or browse file..."}
              </option>
            )}
          </select>
        )}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={sourcePath}
            disabled={isExporting}
            onChange={(e) => {
              setSourcePath(e.target.value);
              setExportError(null);
              setExportResult(null);
            }}
            placeholder="Select loaded clip or browse video file on disk..."
            className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none disabled:opacity-60"
          />
          <button
            type="button"
            disabled={!isTauri || isExporting}
            onClick={() => void handlePickSource()}
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
            <span>Browse Video</span>
          </button>
        </div>
      </div>

      {/* Target FPS + GPU Index */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-200 block">
            Export Target FPS (24&ndash;240)
          </label>
          <div className="flex items-center gap-1.5 flex-wrap">
            {[60, 120, 144, 240].map((fps) => (
              <button
                key={fps}
                type="button"
                disabled={isExporting}
                onClick={() => {
                  hasEditedTargetRef.current = true;
                  setTargetFps(fps);
                }}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                  targetFps === fps
                    ? "bg-blue-600/25 border-blue-500 text-white"
                    : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                {fps}Hz
              </button>
            ))}
            <input
              type="number"
              min={24}
              max={240}
              disabled={isExporting}
              value={targetFps}
              onChange={(e) => {
                hasEditedTargetRef.current = true;
                setTargetFps(clampCustomFps(e.target.value, targetFps));
              }}
              aria-label="Custom Export Target FPS"
              className="w-16 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs font-mono text-white text-right tabular-nums focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-200 block">
            Vulkan GPU Device Index
          </label>
          <select
            value={gpuIndex}
            disabled={isExporting}
            onChange={(e) => setGpuIndex(clampGpuIndex(e.target.value, 0))}
            aria-label="Export GPU Device Index"
            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:border-blue-500 focus:outline-none disabled:opacity-60"
          >
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <option key={idx} value={idx}>
                GPU {idx}{idx === 0 ? " (Primary)" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Destination Output File */}
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-zinc-200 block">
          Destination MP4 File Path
        </label>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={outputPath}
            disabled={isExporting}
            onChange={(e) => {
              setOutputPath(e.target.value);
              setHasCustomOutputPath(e.target.value.trim().length > 0);
            }}
            placeholder="Auto: <source_folder>/<clip>_LiquidFlow_<fps>fps.mp4"
            className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none disabled:opacity-60"
          />
          <button
            type="button"
            disabled={!isTauri || isExporting}
            onClick={() => void handlePickSave()}
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 text-zinc-400" />
            <span>Save As...</span>
          </button>
        </div>
      </div>

      {/* Active Export Progress */}
      {isExporting && progress && (
        <div className="p-3 rounded-xl bg-zinc-950 border border-blue-800/50 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-blue-300 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{stageLabel}</span>
            </span>
            <span className="font-mono text-blue-300 tabular-nums font-semibold">
              {progress.percent}%
            </span>
          </div>
          <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-[width] duration-200 rounded-full"
              style={{ width: `${Math.max(4, progress.percent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 tabular-nums">
            <span className="truncate" title={progress.message}>
              {progress.message}
            </span>
            {progress.framesDone > 0 && (
              <span className="shrink-0">
                {progress.framesDone.toLocaleString()}
                {progress.framesTotal > 0 ? ` / ${progress.framesTotal.toLocaleString()}` : ""} frames
                {progress.genFps > 0 ? ` · ${progress.genFps.toFixed(1)} fps` : ""}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Error */}
      {exportError && (
        <div className="p-3 rounded-xl bg-red-950/30 border border-red-800/50 text-xs text-red-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span className="leading-relaxed break-words">{exportError}</span>
        </div>
      )}

      {/* Completion Result */}
      {exportResult && (
        <div className="p-3 rounded-xl bg-emerald-950/25 border border-emerald-700/50 text-xs text-emerald-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5 text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                RIFE Export Complete ({exportResult.sourceFps.toFixed(1)} &rarr; {exportResult.targetFps} FPS)
              </span>
            </span>
            <span className="font-mono text-[11px] text-emerald-300/80 tabular-nums">
              {exportResult.encoderUsed} &middot; {(exportResult.elapsedMs / 1000).toFixed(1)}s
            </span>
          </div>
          <div className="text-[11px] font-mono text-zinc-300 break-all bg-black/40 px-2.5 py-1.5 rounded border border-white/10">
            {exportResult.outputPath}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void revealInFileExplorer(exportResult.outputPath)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-xs font-medium text-emerald-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Show in Folder</span>
            </button>
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {isExporting ? (
          <button
            type="button"
            onClick={handleCancelExport}
            className="px-3.5 py-2 rounded-lg bg-red-600/20 hover:bg-red-600/35 border border-red-500/50 text-xs font-semibold text-red-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel Export</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!isTauri || !sourcePath.trim()}
            onClick={() => void handleStartExport()}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>Export / Save RIFE Video ({targetFps} FPS)</span>
          </button>
        )}
      </div>
    </div>
  );
};

export interface RifeExportModalProps extends RifeExportPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RifeExportModal: React.FC<RifeExportModalProps> = ({
  isOpen,
  onClose,
  initialVideo,
  availableVideos = [],
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[220] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-label="Export RIFE Frame-Interpolated Video"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden text-zinc-100"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-zinc-900/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
              <Gauge className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                Export / Save RIFE Video
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                Render a standalone high-FPS MP4 file using RIFE v4.6 Vulkan synthesis
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close RIFE export dialog"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          <RifeExportPanel
            initialVideo={initialVideo}
            availableVideos={availableVideos}
            compact
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  );
};

export default RifeExportModal;
