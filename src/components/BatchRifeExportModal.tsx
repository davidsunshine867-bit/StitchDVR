import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckSquare,
  FolderOpen,
  Gauge,
  ListChecks,
  Square,
  X,
} from "lucide-react";
import { VideoFile } from "../types";
import { isTauriEnvironment } from "../tauriWindowUtils";
import { formatInfoDuration, formatInfoSize, isPhoto } from "../utils";
import {
  clampCustomFps,
  clampGpuIndex,
  getEffectiveTargetFps,
  getPerformanceSettings,
  getStoredDetectedRefreshRateHz,
  pickRifeOutputFolder,
} from "../performanceSettings";
import { buildSuggestedRifeExportPath, rifeExportQueue } from "../rifeExportQueue";

export interface BatchRifeExportModalProps {
  isOpen: boolean;
  videos: VideoFile[];
  onClose: () => void;
}

function getNativePath(video: VideoFile): string {
  return (
    video.absolutePath ||
    (video.file as any)?.nativePath ||
    (video.file as any)?.absolutePath ||
    (video.file as any)?.path ||
    ""
  );
}

export const BatchRifeExportModal: React.FC<BatchRifeExportModalProps> = ({
  isOpen,
  videos,
  onClose,
}) => {
  const isTauri = isTauriEnvironment();
  const perfSettings = useMemo(() => getPerformanceSettings(), [isOpen]);
  const detectedHz = useMemo(() => getStoredDetectedRefreshRateHz(), [isOpen]);
  const settingsDefaultFps = useMemo(() => {
    const eff = getEffectiveTargetFps(perfSettings, true, detectedHz);
    return clampCustomFps(eff ?? detectedHz ?? 120, 120);
  }, [perfSettings, detectedHz]);

  const exportableVideos = useMemo(
    () =>
      videos.filter((v) => v && !isPhoto(v.file as unknown as File) && getNativePath(v).trim().length > 0),
    [videos],
  );
  const skippedPhotoCount = useMemo(
    () => videos.filter((v) => v && isPhoto(v.file as unknown as File)).length,
    [videos],
  );
  const missingNativePathCount = useMemo(
    () =>
      videos.filter((v) => v && !isPhoto(v.file as unknown as File) && !getNativePath(v).trim()).length,
    [videos],
  );

  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [targetFps, setTargetFps] = useState<number>(settingsDefaultFps);
  const [gpuIndex, setGpuIndex] = useState<number>(
    clampGpuIndex(perfSettings.liquidFlowGpuIndex, 0),
  );
  const [outputMode, setOutputMode] = useState<"same-folder" | "custom-folder">("same-folder");
  const [customOutputDir, setCustomOutputDir] = useState<string>("");

  useEffect(() => {
    if (!isOpen) return;
    setTargetFps(settingsDefaultFps);
    setGpuIndex(clampGpuIndex(perfSettings.liquidFlowGpuIndex, 0));
    setCheckedIds(new Set(exportableVideos.map((v) => v.id)));
  }, [isOpen, settingsDefaultFps, perfSettings.liquidFlowGpuIndex, exportableVideos]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const checkedVideos = exportableVideos.filter((v) => checkedIds.has(v.id));
  const totalDurationSec = checkedVideos.reduce(
    (sum, v) => sum + (v.duration && isFinite(v.duration) ? v.duration : 0),
    0,
  );
  const totalBytes = checkedVideos.reduce(
    (sum, v) => sum + (v.size || v.file?.size || 0),
    0,
  );

  const toggleAll = () => {
    if (checkedIds.size === exportableVideos.length) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(exportableVideos.map((v) => v.id)));
    }
  };

  const toggleOne = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBrowseFolder = async () => {
    const firstPath = exportableVideos[0] ? getNativePath(exportableVideos[0]) : "";
    const lastSep = Math.max(firstPath.lastIndexOf("\\"), firstPath.lastIndexOf("/"));
    const defaultDir =
      customOutputDir.trim() || (lastSep >= 0 ? firstPath.slice(0, lastSep) : "");
    const picked = await pickRifeOutputFolder(defaultDir || null);
    if (picked) {
      setCustomOutputDir(picked);
      setOutputMode("custom-folder");
    }
  };

  const handleQueueBatch = () => {
    if (!isTauri || checkedVideos.length === 0) return;
    const folderOverride =
      outputMode === "custom-folder" && customOutputDir.trim()
        ? customOutputDir.trim()
        : null;

    rifeExportQueue.enqueueItems(
      checkedVideos.map((v) => {
        const srcPath = getNativePath(v);
        return {
          name: v.name,
          sourcePath: srcPath,
          outputPath: buildSuggestedRifeExportPath(srcPath, targetFps, folderOverride),
          targetFps,
          gpuIndex,
          durationSec: v.duration && isFinite(v.duration) ? v.duration : null,
          fileSizeBytes: v.size || v.file?.size || null,
          sourceFps: v.fps && isFinite(v.fps) ? v.fps : null,
        };
      }),
      { openQueue: true },
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[225] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-label="Batch Export with RIFE"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-zinc-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-zinc-900/50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
              <ListChecks className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                Batch RIFE Export ({exportableVideos.length} video{exportableVideos.length === 1 ? "" : "s"})
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                Pre-loaded from your LiquidFlow Settings — adjust target FPS, GPU, or folder below before adding to the queue.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close batch RIFE export dialog"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 min-h-0">
          {!isTauri && (
            <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-800/40 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                LiquidFlow requires the StitchDVR Desktop App for local Vulkan GPU acceleration.
              </span>
            </div>
          )}

          {(skippedPhotoCount > 0 || missingNativePathCount > 0) && (
            <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-400">
              {skippedPhotoCount > 0 && (
                <span>
                  {skippedPhotoCount} selected photo{skippedPhotoCount === 1 ? "" : "s"} skipped (RIFE applies to video clips only).{" "}
                </span>
              )}
              {missingNativePathCount > 0 && (
                <span>
                  {missingNativePathCount} video{missingNativePathCount === 1 ? "" : "s"} unavailable (native disk path missing).
                </span>
              )}
            </div>
          )}

          {/* Export Settings Overrides (Defaulted from Settings Menu) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-zinc-200">
                  Target FPS (Settings default: {settingsDefaultFps})
                </label>
                {detectedHz && (
                  <button
                    type="button"
                    onClick={() => setTargetFps(clampCustomFps(detectedHz, 120))}
                    className="text-[11px] text-blue-300 hover:text-white cursor-pointer"
                  >
                    Match Monitor ({detectedHz}Hz)
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {[60, 120, 144, 240].map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    onClick={() => setTargetFps(fps)}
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
                  value={targetFps}
                  onChange={(e) => setTargetFps(clampCustomFps(e.target.value, targetFps))}
                  aria-label="Custom Batch Target FPS"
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
                onChange={(e) => setGpuIndex(clampGpuIndex(e.target.value, 0))}
                aria-label="Batch Export GPU Index"
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 focus:border-blue-500 focus:outline-none"
              >
                {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                  <option key={idx} value={idx}>
                    GPU {idx}{idx === 0 ? " (Primary)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Output Folder Strategy */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-zinc-200 block">
              Destination Folder
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOutputMode("same-folder")}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  outputMode === "same-folder"
                    ? "bg-blue-600/20 border-blue-500 text-white"
                    : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                Same folder as each source clip
              </button>
              <button
                type="button"
                onClick={() => setOutputMode("custom-folder")}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  outputMode === "custom-folder"
                    ? "bg-blue-600/20 border-blue-500 text-white"
                    : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                Custom destination folder
              </button>
            </div>

            {outputMode === "custom-folder" && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customOutputDir}
                  onChange={(e) => setCustomOutputDir(e.target.value)}
                  placeholder="Choose destination folder on disk..."
                  className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!isTauri}
                  onClick={() => void handleBrowseFolder()}
                  className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Browse Folder</span>
                </button>
              </div>
            )}
          </div>

          {/* Selected Videos Table */}
          <div className="border border-zinc-800 rounded-xl overflow-hidden bg-zinc-900/30">
            <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={toggleAll}
                className="flex items-center gap-2 text-zinc-200 hover:text-white cursor-pointer font-medium"
              >
                {checkedIds.size === exportableVideos.length && exportableVideos.length > 0 ? (
                  <CheckSquare className="w-4 h-4 text-blue-400" />
                ) : (
                  <Square className="w-4 h-4 text-zinc-500" />
                )}
                <span>
                  Selected Clips ({checkedVideos.length} / {exportableVideos.length})
                </span>
              </button>
              <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                Total: {formatInfoDuration(totalDurationSec)} · {formatInfoSize(totalBytes)}
              </span>
            </div>

            {exportableVideos.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-400">
                No exportable video files in your current selection.
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-zinc-800/70">
                {exportableVideos.map((v) => {
                  const checked = checkedIds.has(v.id);
                  const durLabel =
                    v.duration && isFinite(v.duration) && v.duration > 0
                      ? formatInfoDuration(v.duration)
                      : "--:--";
                  const sizeVal = v.size || v.file?.size || 0;
                  const sizeLabel = sizeVal > 0 ? formatInfoSize(sizeVal) : "--";

                  return (
                    <div
                      key={v.id}
                      onClick={() => toggleOne(v.id)}
                      className="px-3 py-2 flex items-center justify-between gap-3 hover:bg-zinc-900/60 cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? "bg-blue-600 border-blue-500 text-white"
                              : "bg-zinc-950 border-zinc-700 text-transparent"
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </span>
                        <span className="truncate text-zinc-100 font-medium" title={v.name}>
                          {v.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                        <span>{durLabel}</span>
                        <span className="w-16 text-right">{sizeLabel}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-zinc-900/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              rifeExportQueue.openQueue();
            }}
            className="text-xs text-zinc-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <ListChecks className="w-3.5 h-3.5 text-blue-400" />
            <span>View Export Queue</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!isTauri || checkedVideos.length === 0}
              onClick={handleQueueBatch}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Gauge className="w-3.5 h-3.5" />
              <span>
                Add {checkedVideos.length} Video{checkedVideos.length === 1 ? "" : "s"} to Export Queue
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BatchRifeExportModal;
