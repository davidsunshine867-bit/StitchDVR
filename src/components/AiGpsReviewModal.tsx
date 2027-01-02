import React, { useMemo, useState, useEffect } from "react";
import {
  X,
  Sparkles,
  CheckCircle2,
  MapPin,
  Loader2,
  Trash2,
  AlertCircle,
  Check,
  Folder,
  RefreshCw,
} from "lucide-react";
import { VideoFile } from "../types";
import {
  AiGpsFolderSuggestion,
  calculateFolderTreeGpsWithAi,
  useLlmConnection,
} from "../aiGpsService";
import {
  applyAiCalculatedGpsBatch,
  deleteAiGpsForFolders,
  getAllAiGpsFolderRecords,
  normalizeFolderKey,
} from "../aiGpsStore";
import { getItemFolderPath } from "../gpsUtils";
import { showAppToast } from "../toastUtils";

interface AiGpsReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  videos: VideoFile[];
  albumId?: string;
  albumName?: string;
  /** Optional pre-computed suggestions from an immediate "Calculate GPS with AI" run */
  initialSuggestions?: AiGpsFolderSuggestion[];
  /** Auto-run batch calculation when opened if no initial suggestions were passed */
  autoRunOnOpen?: boolean;
  onApplied?: (count: number) => void;
}

export const AiGpsReviewModal: React.FC<AiGpsReviewModalProps> = ({
  isOpen,
  onClose,
  videos,
  albumId,
  albumName,
  initialSuggestions,
  autoRunOnOpen = false,
  onApplied,
}) => {
  const { config, isConnected } = useLlmConnection();
  const [mode, setMode] = useState<"suggestions" | "saved">("suggestions");
  const [isCalculating, setIsCalculating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<AiGpsFolderSuggestion[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [modelUsed, setModelUsed] = useState<string>("");
  const [totalAnalyzed, setTotalAnalyzed] = useState<number>(0);
  const [totalAvailable, setTotalAvailable] = useState<number>(0);
  const [wasTruncated, setWasTruncated] = useState<boolean>(false);
  const [savedTick, setSavedTick] = useState(0);

  const albumFolderKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const v of videos) {
      const p = getItemFolderPath(v) || v.relativePath || "";
      const cleaned = p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/+$/, "").replace(/^[a-zA-Z]:\/?/, "");
      if (cleaned) keys.add(normalizeFolderKey(cleaned));
    }
    return keys;
  }, [videos]);

  const savedRecords = useMemo(() => {
    void savedTick;
    const all = getAllAiGpsFolderRecords();
    if (!albumId && albumFolderKeys.size === 0) return all;
    return all.filter(
      (r) =>
        (albumId && r.albumId === albumId) ||
        albumFolderKeys.has(r.normalizedPath),
    );
  }, [albumId, albumFolderKeys, savedTick]);

  const runCalculation = async () => {
    if (!isConnected) {
      setError("Connect and enable an LLM in Settings -> AI & LLM first.");
      return;
    }
    setIsCalculating(true);
    setError(null);
    setMode("suggestions");
    try {
      const res = await calculateFolderTreeGpsWithAi({
        videos,
        albumName,
        config,
      });
      setSuggestions(res.suggestions);
      setTotalAnalyzed(res.totalFoldersAnalyzed);
      setTotalAvailable(res.totalFoldersAvailable || res.totalFoldersAnalyzed);
      setWasTruncated(Boolean(res.truncated));
      setModelUsed(res.model);
      // Pre-select high/medium confidence suggestions (>= 0.5)
      const preSelected = new Set(
        res.suggestions
          .filter((s) => s.confidence >= 0.5)
          .map((s) => s.folderPath),
      );
      setSelectedPaths(preSelected.size > 0 ? preSelected : new Set(res.suggestions.map((s) => s.folderPath)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to calculate folder GPS.");
    } finally {
      setIsCalculating(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialSuggestions && initialSuggestions.length > 0) {
      setSuggestions(initialSuggestions);
      setSelectedPaths(new Set(initialSuggestions.map((s) => s.folderPath)));
      setModelUsed(initialSuggestions[0]?.model || "");
      setMode("suggestions");
    } else if (autoRunOnOpen && isConnected) {
      void runCalculation();
    } else if (savedRecords.length > 0) {
      setMode("saved");
    } else {
      setMode("suggestions");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const togglePath = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleApplySelected = () => {
    const chosen = suggestions.filter((s) => selectedPaths.has(s.folderPath));
    if (chosen.length === 0) return;
    const result = applyAiCalculatedGpsBatch(
      chosen.map((s) => ({
        folderPath: s.folderPath,
        placeName: s.placeName,
        lat: s.lat,
        lon: s.lon,
        confidence: s.confidence,
        reasoning: s.reasoning,
        model: s.model || modelUsed,
        albumId,
      })),
      videos,
      { albumId, overwriteHigherPriority: false },
    );
    setSavedTick((t) => t + 1);
    onApplied?.(result.appliedFolders);
    showAppToast({
      variant: "success",
      title: "AI Calculated GPS Applied",
      message: `Saved ${result.appliedFolders} folder${result.appliedFolders === 1 ? "" : "s"} (${result.appliedItems} media item${result.appliedItems === 1 ? "" : "s"})${
        result.skippedHigherPriority > 0
          ? `. Preserved ${result.skippedHigherPriority} manual/EXIF item${result.skippedHigherPriority === 1 ? "" : "s"}.`
          : "."
      }`,
    });
    onClose();
  };

  const handleRemoveSaved = (folderPath: string) => {
    deleteAiGpsForFolders([folderPath]);
    setSavedTick((t) => t + 1);
  };

  const confidenceTone = (c: number) => {
    if (c >= 0.85) return "text-emerald-300 border-emerald-700/60 bg-emerald-950/60";
    if (c >= 0.6) return "text-sky-300 border-sky-700/60 bg-sky-950/60";
    return "text-amber-300 border-amber-700/60 bg-amber-950/60";
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[140] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-zinc-950 border border-zinc-800 rounded-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl text-zinc-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-zinc-900/70 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                AI Calculated GPS {albumName ? `· ${albumName}` : ""}
              </h2>
              <p className="text-[11px] font-mono text-zinc-400 truncate">
                Folder-tree batch analysis · Never overwrites Manual or EXIF coordinates
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center justify-between gap-2 px-5 py-2.5 border-b border-zinc-800/80 bg-zinc-950 shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-mono">
            <button
              type="button"
              onClick={() => setMode("suggestions")}
              className={`px-3 py-1 rounded-lg border cursor-pointer transition-colors ${
                mode === "suggestions"
                  ? "bg-cyan-600/20 border-cyan-500/60 text-cyan-200 font-semibold"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Batch Review ({suggestions.length})
            </button>
            <button
              type="button"
              onClick={() => setMode("saved")}
              className={`px-3 py-1 rounded-lg border cursor-pointer transition-colors ${
                mode === "saved"
                  ? "bg-cyan-600/20 border-cyan-500/60 text-cyan-200 font-semibold"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Saved AI Folders ({savedRecords.length})
            </button>
          </div>

          {isConnected && (
            <button
              type="button"
              onClick={() => void runCalculation()}
              disabled={isCalculating}
              className="px-3 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {isCalculating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{isCalculating ? "Analyzing..." : "Re-run Folder Pass"}</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {error && (
            <div className="flex items-start gap-2 rounded-xl px-3.5 py-2.5 bg-red-950/50 border border-red-800/60 text-xs font-mono text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {isCalculating ? (
            <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-7 h-7 text-cyan-400 animate-spin" />
              <div className="text-sm font-semibold text-zinc-100">
                Sending folder hierarchy in one batch prompt...
              </div>
              <p className="text-xs font-mono text-zinc-400 max-w-md">
                Analyzing parent trip folders, sibling chronology, and historical landmarks across {videos.length.toLocaleString()} item{videos.length === 1 ? "" : "s"}.
              </p>
            </div>
          ) : mode === "suggestions" ? (
            suggestions.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <MapPin className="w-7 h-7 text-zinc-600 mx-auto" />
                <p className="text-xs font-mono text-zinc-400">
                  No folder suggestions yet. Click &ldquo;Re-run Folder Pass&rdquo; to analyze this album&apos;s folder tree.
                </p>
              </div>
            ) : (
              <>
                {(wasTruncated || totalAvailable > totalAnalyzed) && (
                  <div className="px-3 py-2 rounded-lg bg-amber-950/40 border border-amber-700/50 text-[11px] font-mono text-amber-200 flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                    <span>
                      {wasTruncated
                        ? `Recovered ${suggestions.length} complete folder entries before the model hit max_tokens. Increase Max Response Tokens (e.g. 4096–8192) or lower Folders per Batch in Settings -> AI & LLM for full output.`
                        : `Analyzed the first ${totalAnalyzed} of ${totalAvailable} folders in this batch. Use AI Dashboard for automatic multi-batch processing of the rest.`}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
                  <span>
                    Matched <strong className="text-cyan-300">{suggestions.length}</strong> of{" "}
                    <strong className="text-zinc-200">{totalAnalyzed || suggestions.length}</strong> folders
                    {totalAvailable > totalAnalyzed ? ` (${totalAvailable} total)` : ""}
                    {modelUsed ? ` · Model: ${modelUsed}` : ""}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPaths(new Set(suggestions.map((s) => s.folderPath)))}
                      className="hover:text-white cursor-pointer"
                    >
                      Select All
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedPaths(new Set())}
                      className="hover:text-white cursor-pointer"
                    >
                      Select None
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {suggestions.map((s) => {
                    const checked = selectedPaths.has(s.folderPath);
                    const pct = Math.round(s.confidence * 100);
                    return (
                      <button
                        key={s.folderPath}
                        type="button"
                        onClick={() => togglePath(s.folderPath)}
                        className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer flex items-start gap-3 ${
                          checked
                            ? "bg-cyan-950/25 border-cyan-500/50"
                            : "bg-zinc-900/50 border-zinc-800 hover:border-zinc-700"
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? "bg-cyan-500 border-cyan-400 text-black"
                              : "bg-zinc-950 border-zinc-700"
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Folder className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                              <span className="text-xs font-mono text-zinc-300 truncate">
                                {s.folderPath}
                              </span>
                            </div>
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border tabular-nums shrink-0 ${confidenceTone(
                                s.confidence,
                              )}`}
                            >
                              {pct}% confidence
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-white flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              {s.placeName}
                            </span>
                            <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                              {s.lat.toFixed(4)}, {s.lon.toFixed(4)}
                            </span>
                            <span className="text-[10.5px] font-mono text-zinc-500">
                              {s.itemCount} item{s.itemCount === 1 ? "" : "s"}
                              {s.manualCount + s.exifCount > 0
                                ? ` · ${s.manualCount + s.exifCount} locked (manual/EXIF)`
                                : ""}
                            </span>
                          </div>

                          <p className="text-[11px] text-zinc-400 leading-snug">
                            {s.reasoning}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )
          ) : savedRecords.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-zinc-600 mx-auto" />
              <p className="text-xs font-mono text-zinc-400">
                No saved AI Calculated folder locations for this selection yet.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {savedRecords.map((rec) => (
                <div
                  key={rec.normalizedPath}
                  className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-mono text-zinc-300 truncate">
                      <Folder className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span className="truncate">{rec.folderPath}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-cyan-200">{rec.placeName}</span>
                      <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                        {rec.lat.toFixed(4)}, {rec.lon.toFixed(4)}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded border tabular-nums ${confidenceTone(
                          rec.confidence,
                        )}`}
                      >
                        {Math.round(rec.confidence * 100)}%
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-snug">{rec.reasoning}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveSaved(rec.folderPath)}
                    className="p-1.5 rounded-lg bg-zinc-950 hover:bg-red-950/60 border border-zinc-800 hover:border-red-700/60 text-zinc-400 hover:text-red-300 cursor-pointer shrink-0"
                    title="Remove saved AI Calculated GPS for this folder"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-zinc-800 bg-zinc-900/70 shrink-0">
          <div className="text-[11px] font-mono text-zinc-400">
            Hierarchy: <span className="text-zinc-200">Manual &gt; EXIF &gt; AI Calculated &gt; Inferred</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-mono cursor-pointer"
            >
              Close
            </button>
            {mode === "suggestions" && suggestions.length > 0 && (
              <button
                type="button"
                onClick={handleApplySelected}
                disabled={selectedPaths.size === 0}
                className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Apply Selected ({selectedPaths.size})</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
