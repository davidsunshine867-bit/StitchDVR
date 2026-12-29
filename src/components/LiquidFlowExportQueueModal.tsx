import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FolderOpen,
  Gauge,
  HardDrive,
  ListChecks,
  Loader2,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { formatInfoDuration, formatInfoSize } from "../utils";
import { revealInFileExplorer } from "../performanceSettings";
import {
  RifeExportQueueItem,
  formatEstimatedCompletionText,
  rifeExportQueue,
  useRifeExportQueue,
} from "../rifeExportQueue";

function getStageDisplayLabel(stage: string, status: RifeExportQueueItem["status"]): string {
  if (status === "completed") return "Complete";
  if (status === "cancelled") return "Cancelled";
  if (status === "failed") return "Failed";
  if (status === "queued") return "Queued";
  switch (stage) {
    case "extract":
      return "Extracting Source Frames";
    case "interpolate":
      return "RIFE Vulkan Frame Synthesis";
    case "encode":
      return "Encoding High-FPS MP4";
    case "done":
      return "Complete";
    default:
      return "Preparing RIFE Export";
  }
}

export const LiquidFlowExportQueueModal: React.FC = () => {
  const snapshot = useRifeExportQueue();
  const { items, isQueueOpen, selectedItemId, activeCount, queuedCount, completedCount, allJobsEtaSeconds } =
    snapshot;

  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const selectedItem =
    items.find((it) => it.id === selectedItemId) ||
    items.find((it) => it.status === "running") ||
    items[0] ||
    null;

  useEffect(() => {
    if (!isQueueOpen) {
      setMobileDetailOpen(false);
    }
  }, [isQueueOpen]);

  useEffect(() => {
    if (!isQueueOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        rifeExportQueue.closeQueue();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isQueueOpen]);

  if (!isQueueOpen) return null;

  const totalPending = activeCount + queuedCount;
  const finishedCount = items.filter(
    (i) => i.status === "completed" || i.status === "cancelled" || i.status === "failed",
  ).length;

  const handleSelectRow = (id: string) => {
    rifeExportQueue.selectItem(id);
    setMobileDetailOpen(true);
  };

  return (
    <div
      className="fixed inset-0 z-[230] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 select-none"
      onClick={() => rifeExportQueue.closeQueue()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-label="LiquidFlow Export Queue"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl h-[min(86vh,760px)] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-zinc-100"
      >
        {/* Top Queue Header */}
        <div className="px-5 py-4 border-b border-zinc-800 bg-zinc-900/50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
              <ListChecks className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                LiquidFlow Export Queue
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400 tabular-nums mt-0.5">
                <span>
                  {items.length} job{items.length === 1 ? "" : "s"}
                </span>
                {activeCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-blue-300">{activeCount} running</span>
                  </>
                )}
                {queuedCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-zinc-300">{queuedCount} queued</span>
                  </>
                )}
                {completedCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-300">{completedCount} complete</span>
                  </>
                )}
                {totalPending > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-blue-200 font-mono font-medium">
                      Estimated Completion of All Jobs:{" "}
                      {formatEstimatedCompletionText(allJobsEtaSeconds)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {finishedCount > 0 && (
              <button
                type="button"
                onClick={() => rifeExportQueue.clearCompleted()}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 text-zinc-400" />
                <span>Clear Finished</span>
              </button>
            )}
            {totalPending > 0 && (
              <button
                type="button"
                onClick={() => rifeExportQueue.cancelAllActive()}
                className="px-3 py-1.5 rounded-lg bg-red-600/15 hover:bg-red-600/30 border border-red-500/40 text-xs font-medium text-red-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Cancel All</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => rifeExportQueue.closeQueue()}
              aria-label="Close LiquidFlow Export Queue"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Close queue window (active exports continue running in background)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* All-Jobs ETA Banner when running/queued */}
        {totalPending > 0 && (
          <div className="px-5 py-2.5 border-b border-zinc-800 bg-zinc-900/25 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <span className="text-zinc-300 flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span>
                Estimated Completion of All Jobs:{" "}
                <strong className="font-mono text-white tabular-nums">
                  {formatEstimatedCompletionText(allJobsEtaSeconds)}
                </strong>
              </span>
            </span>
            <span className="text-[11px] text-zinc-400">
              Click any item for full details · Closing this window keeps exports running in the background
            </span>
          </div>
        )}

        {/* Main Split Content */}
        {items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-400">
              <Gauge className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-200">
              No RIFE exports in the queue yet
            </h3>
            <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
              Export a single clip from the Player or Settings, or select multiple videos in Folders View and choose{" "}
              <strong className="text-zinc-200">Export with RIFE</strong> to queue a batch.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Queue List Pane */}
            <div
              className={`lg:w-[54%] border-b lg:border-b-0 lg:border-r border-zinc-800 overflow-y-auto divide-y divide-zinc-800/80 ${
                mobileDetailOpen ? "hidden lg:block" : "block flex-1"
              }`}
            >
              {items.map((item) => {
                const isSelected = selectedItem?.id === item.id;
                const stageLabel = getStageDisplayLabel(item.stage, item.status);
                const durationLabel =
                  item.durationSec && item.durationSec > 0
                    ? formatInfoDuration(item.durationSec)
                    : "--:--";
                const sizeLabel =
                  item.fileSizeBytes && item.fileSizeBytes > 0
                    ? formatInfoSize(item.fileSizeBytes)
                    : "--";

                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectRow(item.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelectRow(item.id);
                      }
                    }}
                    className={`p-4 transition-colors cursor-pointer space-y-2.5 ${
                      isSelected ? "bg-zinc-900/90" : "hover:bg-zinc-900/45"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {item.status === "running" && (
                            <Loader2 className="w-4 h-4 text-blue-400 animate-spin shrink-0" />
                          )}
                          {item.status === "queued" && (
                            <Clock className="w-4 h-4 text-zinc-400 shrink-0" />
                          )}
                          {item.status === "completed" && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                          {item.status === "cancelled" && (
                            <XCircle className="w-4 h-4 text-zinc-400 shrink-0" />
                          )}
                          {item.status === "failed" && (
                            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                          )}
                          <span
                            className="text-xs font-semibold text-zinc-100 truncate"
                            title={item.name}
                          >
                            {item.name}
                          </span>
                        </div>

                        {/* Unboxed Metadata: Duration, File Size, Target FPS */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-zinc-400 mt-1">
                          <span>Duration: {durationLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>Size: {sizeLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {item.targetFps} FPS · GPU {item.gpuIndex}
                          </span>
                        </div>
                      </div>

                      {/* Row Quick Actions */}
                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(item.status === "running" || item.status === "queued") && (
                          <button
                            type="button"
                            onClick={() => rifeExportQueue.cancelItem(item.id)}
                            className="px-2.5 py-1 rounded-md bg-red-600/15 hover:bg-red-600/30 border border-red-500/40 text-[11px] font-medium text-red-200 cursor-pointer whitespace-nowrap"
                          >
                            Cancel Export
                          </button>
                        )}
                        {item.status === "completed" && (
                          <button
                            type="button"
                            onClick={() =>
                              void revealInFileExplorer(item.outputPath || item.sourcePath)
                            }
                            className="px-2.5 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-[11px] font-medium text-emerald-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <FolderOpen className="w-3 h-3" />
                            <span>Open Folder</span>
                          </button>
                        )}
                        {(item.status === "failed" || item.status === "cancelled") && (
                          <>
                            <button
                              type="button"
                              onClick={() => rifeExportQueue.retryItem(item.id)}
                              className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-medium text-zinc-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => rifeExportQueue.removeItem(item.id)}
                              title="Remove from queue list"
                              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar + ETA */}
                    {(item.status === "running" || item.status === "queued") && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                          <span className="text-blue-300 truncate">{stageLabel}</span>
                          <span className="text-zinc-200 font-semibold shrink-0">
                            {item.status === "running" ? `${item.percent}%` : "Queued"}
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-[width] duration-200 ${
                              item.status === "running" ? "bg-blue-500" : "bg-zinc-600"
                            }`}
                            style={{
                              width:
                                item.status === "running"
                                  ? `${Math.max(4, item.percent)}%`
                                  : "0%",
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 font-mono tabular-nums">
                          <span>
                            Estimated Completion:{" "}
                            <span className="text-zinc-200">
                              {formatEstimatedCompletionText(item.etaSeconds)}
                            </span>
                          </span>
                          {item.status === "running" && item.framesDone > 0 && (
                            <span>
                              {item.framesDone.toLocaleString()}
                              {item.framesTotal > 0
                                ? ` / ${item.framesTotal.toLocaleString()}`
                                : ""}{" "}
                              frames{item.genFps > 0 ? ` · ${item.genFps.toFixed(1)} fps` : ""}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Completed / Failed / Cancelled Footer */}
                    {item.status === "completed" && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-300">
                        <span className="font-medium">
                          Status: Complete
                          {item.encoderUsed ? ` · ${item.encoderUsed}` : ""}
                          {item.elapsedMs ? ` · ${(item.elapsedMs / 1000).toFixed(1)}s` : ""}
                        </span>
                        <span className="text-zinc-400 font-mono text-[10px]">
                          Click for details
                        </span>
                      </div>
                    )}

                    {item.status === "failed" && (
                      <div className="text-[11px] text-red-300 truncate" title={item.error || item.message}>
                        Failed: {item.error || item.message}
                      </div>
                    )}

                    {item.status === "cancelled" && (
                      <div className="text-[11px] text-zinc-400">
                        Status: Cancelled
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right Pane: Selected Item Detail Window */}
            <div
              className={`lg:w-[46%] bg-zinc-950 overflow-y-auto p-5 space-y-4 ${
                mobileDetailOpen ? "block flex-1" : "hidden lg:block"
              }`}
            >
              {selectedItem ? (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => setMobileDetailOpen(false)}
                        className="lg:hidden inline-flex items-center gap-1 text-xs text-blue-300 hover:text-white mb-1 cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back to Queue List</span>
                      </button>
                      <h3 className="text-sm font-semibold text-white break-words">
                        {selectedItem.name}
                      </h3>
                      <div className="text-xs text-zinc-400 flex items-center gap-2">
                        <span>
                          Status:{" "}
                          <strong className="text-zinc-100">
                            {getStageDisplayLabel(selectedItem.stage, selectedItem.status)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Specs Summary Grid */}
                  <div className="grid grid-cols-2 gap-3 text-xs bg-zinc-900/50 border border-zinc-800 rounded-xl p-3.5 font-mono tabular-nums">
                    <div>
                      <span className="text-[11px] text-zinc-400 font-sans block">Duration</span>
                      <span className="text-zinc-100 font-semibold">
                        {selectedItem.durationSec && selectedItem.durationSec > 0
                          ? formatInfoDuration(selectedItem.durationSec)
                          : "Probing..."}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-zinc-400 font-sans block">File Size</span>
                      <span className="text-zinc-100 font-semibold">
                        {selectedItem.fileSizeBytes && selectedItem.fileSizeBytes > 0
                          ? formatInfoSize(selectedItem.fileSizeBytes)
                          : "Probing..."}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-zinc-400 font-sans block">Target FPS</span>
                      <span className="text-zinc-100 font-semibold">
                        {selectedItem.sourceFps && selectedItem.sourceFps > 0
                          ? `${selectedItem.sourceFps.toFixed(1)} → ${selectedItem.targetFps} FPS`
                          : `${selectedItem.targetFps} FPS`}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-zinc-400 font-sans block">GPU / Encoder</span>
                      <span className="text-zinc-100 font-semibold">
                        GPU {selectedItem.gpuIndex}
                        {selectedItem.encoderUsed ? ` · ${selectedItem.encoderUsed}` : ""}
                      </span>
                    </div>
                  </div>

                  {/* Live Stage Progress & ETA */}
                  {(selectedItem.status === "running" || selectedItem.status === "queued") && (
                    <div className="p-3.5 rounded-xl bg-zinc-900/70 border border-blue-800/45 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-blue-300">
                          {getStageDisplayLabel(selectedItem.stage, selectedItem.status)}
                        </span>
                        <span className="font-mono font-semibold text-white tabular-nums">
                          {selectedItem.status === "running" ? `${selectedItem.percent}%` : "Queued"}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-500 transition-[width] duration-200 rounded-full"
                          style={{
                            width:
                              selectedItem.status === "running"
                                ? `${Math.max(4, selectedItem.percent)}%`
                                : "0%",
                          }}
                        />
                      </div>
                      <div className="text-xs font-mono tabular-nums text-zinc-200">
                        Estimated Completion:{" "}
                        <strong className="text-white">
                          {formatEstimatedCompletionText(selectedItem.etaSeconds)}
                        </strong>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 tabular-nums">
                        <span>{selectedItem.message}</span>
                        {selectedItem.framesDone > 0 && (
                          <span>
                            {selectedItem.framesDone.toLocaleString()}
                            {selectedItem.framesTotal > 0
                              ? ` / ${selectedItem.framesTotal.toLocaleString()}`
                              : ""}{" "}
                            frames
                            {selectedItem.genFps > 0
                              ? ` · ${selectedItem.genFps.toFixed(1)} fps`
                              : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {selectedItem.status === "completed" && (
                    <div className="p-3.5 rounded-xl bg-emerald-950/25 border border-emerald-700/45 text-xs text-emerald-200 space-y-1.5">
                      <div className="flex items-center gap-2 font-semibold text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Export Complete</span>
                      </div>
                      <div className="text-[11px] font-mono text-emerald-200/90 tabular-nums">
                        {selectedItem.framesDone > 0
                          ? `${selectedItem.framesDone.toLocaleString()} frames · `
                          : ""}
                        {selectedItem.encoderUsed || "MP4"}
                        {selectedItem.elapsedMs
                          ? ` · ${(selectedItem.elapsedMs / 1000).toFixed(1)}s`
                          : ""}
                      </div>
                    </div>
                  )}

                  {selectedItem.status === "failed" && (
                    <div className="p-3.5 rounded-xl bg-red-950/25 border border-red-800/50 text-xs text-red-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <span className="break-words leading-relaxed">
                        {selectedItem.error || selectedItem.message}
                      </span>
                    </div>
                  )}

                  {/* File Paths */}
                  <div className="space-y-2.5 text-xs">
                    <div>
                      <span className="text-[11px] text-zinc-400 block mb-1">Source Video Path</span>
                      <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 font-mono text-[11px] text-zinc-300 break-all">
                        {selectedItem.sourcePath}
                      </div>
                    </div>
                    <div>
                      <span className="text-[11px] text-zinc-400 block mb-1">
                        Destination MP4 Path
                      </span>
                      <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 font-mono text-[11px] text-zinc-200 break-all">
                        {selectedItem.outputPath}
                      </div>
                    </div>
                  </div>

                  {/* Detail Window Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800">
                    {(selectedItem.status === "running" || selectedItem.status === "queued") && (
                      <button
                        type="button"
                        onClick={() => rifeExportQueue.cancelItem(selectedItem.id)}
                        className="px-3.5 py-2 rounded-lg bg-red-600/20 hover:bg-red-600/35 border border-red-500/50 text-xs font-semibold text-red-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Cancel Export</span>
                      </button>
                    )}

                    {selectedItem.status === "completed" && (
                      <button
                        type="button"
                        onClick={() =>
                          void revealInFileExplorer(
                            selectedItem.outputPath || selectedItem.sourcePath,
                          )
                        }
                        className="px-3.5 py-2 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/45 text-xs font-semibold text-emerald-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Open Folder</span>
                      </button>
                    )}

                    {(selectedItem.status === "failed" || selectedItem.status === "cancelled") && (
                      <button
                        type="button"
                        onClick={() => rifeExportQueue.retryItem(selectedItem.id)}
                        className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Retry Export</span>
                      </button>
                    )}

                    {selectedItem.status !== "running" && (
                      <button
                        type="button"
                        onClick={() => rifeExportQueue.removeItem(selectedItem.id)}
                        className="px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-zinc-400 gap-2">
                  <HardDrive className="w-6 h-6 text-zinc-600" />
                  <span>Select an export item on the left to inspect its details.</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default LiquidFlowExportQueueModal;
