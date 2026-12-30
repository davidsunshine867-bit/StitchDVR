import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Film,
  FolderOpen,
  Gauge,
  HardDrive,
  ListChecks,
  Loader2,
  Save,
  X,
} from "lucide-react";
import { VideoFile } from "../types";
import { isTauriEnvironment } from "../tauriWindowUtils";
import { formatBytes, formatInfoDuration, formatInfoSize, isPhoto } from "../utils";
import {
  LiquidFlowCacheStats,
  PERFORMANCE_SETTINGS_EVENT,
  VideoPerformanceSettings,
  clampCustomFps,
  clampGpuIndex,
  getEffectiveTargetFps,
  getLiquidFlowCacheStats,
  getPerformanceSettings,
  getStoredDetectedRefreshRateHz,
  pickRifeSavePath,
  pickRifeSourceVideo,
} from "../performanceSettings";
import { showInExplorer } from "../showInExplorer";
import {
  buildSuggestedRifeExportPath,
  formatEstimatedCompletionText,
  rifeExportQueue,
  useRifeExportQueue,
} from "../rifeExportQueue";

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

function getDirAndFilename(fullPath: string): { dir: string; name: string } {
  const clean = (fullPath || "").trim();
  const lastSep = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  if (lastSep < 0) return { dir: "", name: clean };
  return {
    dir: clean.slice(0, lastSep),
    name: clean.slice(lastSep + 1),
  };
}

function normalizePathCompare(p: string): string {
  return (p || "").trim().replace(/\\/g, "/").toLowerCase();
}

export const RifeExportPanel: React.FC<RifeExportPanelProps> = ({
  initialVideo,
  availableVideos = [],
  compact = false,
  onClose,
}) => {
  const isTauri = isTauriEnvironment();
  const queueSnapshot = useRifeExportQueue();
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
    const map = new Map<
      string,
      {
        id: string;
        label: string;
        name: string;
        path: string;
        durationSec: number | null;
        fileSizeBytes: number | null;
        sourceFps: number | null;
      }
    >();
    const addClip = (v: VideoFile, labelSuffix = "") => {
      if (!v || isPhoto(v.file as unknown as File)) return;
      const p = getNativePathFromVideo(v);
      if (!p || map.has(p)) return;
      map.set(p, {
        id: v.id,
        label: `${v.name}${labelSuffix}`,
        name: v.name,
        path: p,
        durationSec: v.duration && isFinite(v.duration) && v.duration > 0 ? v.duration : null,
        fileSizeBytes: v.size || v.file?.size || null,
        sourceFps: v.fps && isFinite(v.fps) && v.fps > 0 ? v.fps : null,
      });
    };

    if (initialVideo) addClip(initialVideo, " (Active Clip)");
    for (const v of availableVideos) {
      addClip(v);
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
    initialSourcePath ? buildSuggestedRifeExportPath(initialSourcePath, defaultTargetFps) : "",
  );
  const [hasCustomOutputPath, setHasCustomOutputPath] = useState<boolean>(false);
  const [attachedJobId, setAttachedJobId] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<LiquidFlowCacheStats | null>(null);

  const lastInitialSourceRef = useRef<string>(initialSourcePath);
  const hasEditedTargetRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isTauri) return;
    let active = true;
    const poll = () => {
      void getLiquidFlowCacheStats().then((s) => {
        if (active && s) setCacheStats(s);
      });
    };
    poll();
    const timer = window.setInterval(poll, 5000);
    window.addEventListener("stitch-liquidflow-cache-changed", poll);
    window.addEventListener("stitch-liquidflow-cache-cleared", poll);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("stitch-liquidflow-cache-changed", poll);
      window.removeEventListener("stitch-liquidflow-cache-cleared", poll);
    };
  }, [isTauri]);

  // Locate matching job in global queue if attached or if sourcePath has an active/latest job
  const trackedJob = useMemo(() => {
    if (attachedJobId) {
      const byId = queueSnapshot.items.find((it) => it.id === attachedJobId);
      if (byId) return byId;
    }
    const cleanNorm = normalizePathCompare(sourcePath);
    if (!cleanNorm) return null;
    const runningOrQueued = queueSnapshot.items.find(
      (it) =>
        (it.status === "running" || it.status === "queued") &&
        normalizePathCompare(it.sourcePath) === cleanNorm,
    );
    if (runningOrQueued) return runningOrQueued;
    // Otherwise return latest matching job for same output/source if none active
    for (let i = queueSnapshot.items.length - 1; i >= 0; i--) {
      const it = queueSnapshot.items[i];
      if (normalizePathCompare(it.sourcePath) === cleanNorm) {
        return it;
      }
    }
    return null;
  }, [attachedJobId, queueSnapshot.items, sourcePath]);

  const isTrackedActive =
    trackedJob?.status === "running" || trackedJob?.status === "queued";

  useEffect(() => {
    const onPerfChanged = (e: Event) => {
      const detail = (e as CustomEvent<VideoPerformanceSettings>)?.detail;
      const next = detail || getPerformanceSettings();
      setPerfSettings(next);
      if (!isTrackedActive) {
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
  }, [isTrackedActive]);

  useEffect(() => {
    if (
      initialSourcePath &&
      !isTrackedActive &&
      (!sourcePath || initialSourcePath !== lastInitialSourceRef.current)
    ) {
      lastInitialSourceRef.current = initialSourcePath;
      setSourcePath(initialSourcePath);
      setAttachedJobId(null);
      if (!hasCustomOutputPath) {
        setOutputPath(buildSuggestedRifeExportPath(initialSourcePath, targetFps));
      }
    }
  }, [initialSourcePath, sourcePath, hasCustomOutputPath, targetFps, isTrackedActive]);

  useEffect(() => {
    if (!hasCustomOutputPath && sourcePath) {
      setOutputPath(buildSuggestedRifeExportPath(sourcePath, targetFps));
    }
  }, [sourcePath, targetFps, hasCustomOutputPath]);

  const selectedClipMeta = useMemo(() => {
    const norm = normalizePathCompare(sourcePath);
    return selectableClips.find((c) => normalizePathCompare(c.path) === norm) || null;
  }, [selectableClips, sourcePath]);

  const handlePickSource = async () => {
    const { dir } = getDirAndFilename(sourcePath);
    const picked = await pickRifeSourceVideo(dir || null);
    if (picked) {
      setSourcePath(picked);
      setAttachedJobId(null);
      setHasCustomOutputPath(false);
      setOutputPath(buildSuggestedRifeExportPath(picked, targetFps));
    }
  };

  const handlePickSave = async () => {
    const suggested =
      outputPath ||
      buildSuggestedRifeExportPath(sourcePath, targetFps) ||
      "LiquidFlow_Export.mp4";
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

  const handleStartExport = () => {
    if (!isTauri || !sourcePath.trim()) return;
    const cleanSource = sourcePath.trim();
    const cleanOutput =
      outputPath.trim() || buildSuggestedRifeExportPath(cleanSource, targetFps);

    const added = rifeExportQueue.enqueueItems([
      {
        name: selectedClipMeta?.name || getDirAndFilename(cleanSource).name,
        sourcePath: cleanSource,
        outputPath: cleanOutput,
        targetFps,
        gpuIndex,
        durationSec: selectedClipMeta?.durationSec ?? null,
        fileSizeBytes: selectedClipMeta?.fileSizeBytes ?? null,
        sourceFps: selectedClipMeta?.sourceFps ?? null,
      },
    ]);
    if (added[0]) {
      setAttachedJobId(added[0].id);
    }
  };

  const stageLabel =
    trackedJob?.status === "queued"
      ? "Queued in LiquidFlow Export Queue"
      : trackedJob?.stage === "extract"
        ? "Extracting Source Frames"
        : trackedJob?.stage === "interpolate"
          ? "RIFE Vulkan Synthesis"
          : trackedJob?.stage === "encode"
            ? "Encoding High-FPS MP4"
            : "Preparing RIFE Export";

  const queuePendingCount = queueSnapshot.activeCount + queueSnapshot.queuedCount;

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
          <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400 tabular-nums">
            {selectedClipMeta?.durationSec ? (
              <span>{formatInfoDuration(selectedClipMeta.durationSec)}</span>
            ) : null}
            {selectedClipMeta?.fileSizeBytes ? (
              <>
                {selectedClipMeta?.durationSec ? <span aria-hidden="true">·</span> : null}
                <span>{formatInfoSize(selectedClipMeta.fileSizeBytes)}</span>
              </>
            ) : null}
            {selectableClips.length > 0 && (
              <>
                {(selectedClipMeta?.durationSec || selectedClipMeta?.fileSizeBytes) ? (
                  <span aria-hidden="true">·</span>
                ) : null}
                <span>
                  {selectableClips.length} loaded clip{selectableClips.length === 1 ? "" : "s"}
                </span>
              </>
            )}
          </div>
        </div>

        {selectableClips.length > 0 && (
          <select
            value={
              selectableClips.some((c) => c.path === sourcePath) ? sourcePath : "__custom__"
            }
            onChange={(e) => {
              const val = e.target.value;
              if (val === "__custom__") return;
              setSourcePath(val);
              setAttachedJobId(null);
              setHasCustomOutputPath(false);
              setOutputPath(buildSuggestedRifeExportPath(val, targetFps));
            }}
            aria-label="Select loaded clip for RIFE export"
            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
          >
            {selectableClips.map((c) => (
              <option key={c.path} value={c.path}>
                {c.label}
              </option>
            ))}
            {!selectableClips.some((c) => c.path === sourcePath) && (
              <option value="__custom__">
                {sourcePath
                  ? `Custom: ${getDirAndFilename(sourcePath).name}`
                  : "Choose clip or browse file..."}
              </option>
            )}
          </select>
        )}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={sourcePath}
            onChange={(e) => {
              setSourcePath(e.target.value);
              setAttachedJobId(null);
            }}
            placeholder="Select loaded clip or browse video file on disk..."
            className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={!isTauri}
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
            onChange={(e) => setGpuIndex(clampGpuIndex(e.target.value, 0))}
            aria-label="Export GPU Device Index"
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

      {/* Destination Output File */}
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-zinc-200 block">
          Destination MP4 File Path
        </label>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={outputPath}
            onChange={(e) => {
              setOutputPath(e.target.value);
              setHasCustomOutputPath(e.target.value.trim().length > 0);
            }}
            placeholder="Auto: <source_folder>/<clip>_LiquidFlow_<fps>fps.mp4"
            className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={!isTauri}
            onClick={() => void handlePickSave()}
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 text-zinc-400" />
            <span>Save As...</span>
          </button>
        </div>
      </div>

      {/* Active / Queued Progress + Estimated Completion */}
      {trackedJob && (trackedJob.status === "running" || trackedJob.status === "queued") && (
        <div className="p-3 rounded-xl bg-zinc-950 border border-blue-800/50 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-blue-300 flex items-center gap-1.5">
              {trackedJob.status === "running" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Clock className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{stageLabel}</span>
            </span>
            <span className="font-mono text-blue-300 tabular-nums font-semibold">
              {trackedJob.status === "running" ? `${trackedJob.percent}%` : "Queued"}
            </span>
          </div>
          <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-[width] duration-200 rounded-full"
              style={{
                width:
                  trackedJob.status === "running"
                    ? `${Math.max(4, trackedJob.percent)}%`
                    : "0%",
              }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-300 tabular-nums">
            <span>
              Estimated Completion:{" "}
              <strong className="text-white">
                {formatEstimatedCompletionText(trackedJob.etaSeconds)}
              </strong>
            </span>
            {trackedJob.framesDone > 0 && (
              <span className="text-zinc-400">
                {trackedJob.framesDone.toLocaleString()}
                {trackedJob.framesTotal > 0
                  ? ` / ${trackedJob.framesTotal.toLocaleString()}`
                  : ""}{" "}
                frames
                {trackedJob.genFps > 0 ? ` · ${trackedJob.genFps.toFixed(1)} fps` : ""}
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono text-zinc-400 truncate" title={trackedJob.message}>
            {trackedJob.message}
          </div>
        </div>
      )}

      {/* Error */}
      {trackedJob?.status === "failed" && trackedJob.error && (
        <div className="p-3 rounded-xl bg-red-950/30 border border-red-800/50 text-xs text-red-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span className="leading-relaxed break-words">{trackedJob.error}</span>
        </div>
      )}

      {trackedJob?.status === "cancelled" && (
        <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-300">
          Export cancelled for this clip.
        </div>
      )}

      {/* Completion Result */}
      {trackedJob?.status === "completed" && (
        <div className="p-3 rounded-xl bg-emerald-950/25 border border-emerald-700/50 text-xs text-emerald-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5 text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                RIFE Export Complete (
                {trackedJob.sourceFps ? `${trackedJob.sourceFps.toFixed(1)} → ` : ""}
                {trackedJob.targetFps} FPS)
              </span>
            </span>
            <span className="font-mono text-[11px] text-emerald-300/80 tabular-nums">
              {trackedJob.encoderUsed || "MP4"}
              {trackedJob.elapsedMs ? ` · ${(trackedJob.elapsedMs / 1000).toFixed(1)}s` : ""}
            </span>
          </div>
          <div className="text-[11px] font-mono text-zinc-300 break-all bg-black/40 px-2.5 py-1.5 rounded border border-white/10">
            {trackedJob.outputPath}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void showInExplorer(trackedJob.outputPath, true)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-xs font-medium text-emerald-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Open Folder</span>
            </button>
          </div>
        </div>
      )}

      {/* Scratch Cache Location & Free Disk Space */}
      {isTauri && cacheStats && (
        <div
          className={`px-3 py-2 rounded-lg border text-[11px] font-mono flex flex-wrap items-center justify-between gap-2 ${
            cacheStats.freeBytes !== null && cacheStats.freeBytes < 25 * 1024 * 1024 * 1024
              ? "bg-amber-950/25 border-amber-700/50 text-amber-200"
              : "bg-zinc-950/80 border-zinc-800 text-zinc-400"
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate" title={cacheStats.cacheDir}>
            <HardDrive className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="truncate">RIFE Cache: {cacheStats.cacheDir}</span>
          </span>
          <span className="tabular-nums shrink-0 text-zinc-200">
            {cacheStats.freeBytes !== null ? `${formatBytes(cacheStats.freeBytes, 1)} free` : ""}
            {cacheStats.usedBytes > 0 ? ` · ${formatBytes(cacheStats.usedBytes, 1)} used` : ""}
          </span>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            onClose?.();
            rifeExportQueue.openQueue(trackedJob?.id ?? null);
          }}
          className="px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ListChecks className="w-3.5 h-3.5 text-blue-400" />
          <span>
            Export Queue
            {queueSnapshot.items.length > 0
              ? queuePendingCount > 0
                ? ` (${queuePendingCount} active)`
                : ` (${queueSnapshot.items.length})`
              : ""}
          </span>
        </button>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {trackedJob && isTrackedActive && (
            <button
              type="button"
              onClick={() => rifeExportQueue.cancelItem(trackedJob.id)}
              className="px-3.5 py-2 rounded-lg bg-red-600/20 hover:bg-red-600/35 border border-red-500/50 text-xs font-semibold text-red-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel Export</span>
            </button>
          )}
          <button
            type="button"
            disabled={!isTauri || !sourcePath.trim() || Boolean(trackedJob && isTrackedActive)}
            onClick={handleStartExport}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>
              {queuePendingCount > 0 && !(trackedJob && isTrackedActive)
                ? `Add to Export Queue (${targetFps} FPS)`
                : `Export / Save RIFE Video (${targetFps} FPS)`}
            </span>
          </button>
        </div>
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
  const queueSnapshot = useRifeExportQueue();
  const hasRunning = queueSnapshot.activeCount > 0 || queueSnapshot.queuedCount > 0;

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
                {hasRunning
                  ? "Closing this dialog keeps exports running safely in the LiquidFlow Export Queue."
                  : "Render a standalone high-FPS MP4 file using RIFE v4.6 Vulkan synthesis"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close RIFE export dialog"
            title={
              hasRunning
                ? "Close dialog (exports continue running in Export Queue)"
                : "Close"
            }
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
