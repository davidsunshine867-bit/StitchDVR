import React, { useEffect, useMemo, useState } from "react";
import {
  X,
  Sparkles,
  Activity,
  MapPin,
  History,
  Play,
  Pause,
  RotateCcw,
  Trash2,
  Download,
  CheckSquare,
  Square,
  MinusSquare,
  Folder,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  FileCode2,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { GpsSource, VideoFile } from "../types";
import {
  AI_GPS_CONFIG_UPDATED_EVENT,
  AiGpsAutoMode,
  getAiGpsConfig,
} from "../aiGpsConfig";
import {
  clearAiGpsEngineFeed,
  registerEngineVideos,
  resetAiGpsEngineAttempts,
  runPass1Now,
  runPass2Now,
  setAiGpsEngineAutoMode,
  stopAiGpsEngine,
  useAiGpsEngineSnapshot,
} from "../aiGpsEngine";
import {
  AI_GPS_UPDATED_EVENT,
  deleteAiGpsForItems,
  getAiGpsForVideo,
  promotePinsToExif,
} from "../aiGpsStore";
import {
  MANUAL_GPS_OVERRIDES_UPDATED_EVENT,
  getManualGpsOverride,
  revertManualGpsOverride,
} from "../gpsManualStore";
import {
  GPS_HISTORIAN_UPDATED_EVENT,
  GpsHistoryAction,
  GpsHistoryEntry,
  clearGpsHistory,
  exportGpsHistoryCsv,
  exportGpsHistoryJson,
  getAllGpsHistory,
  getGpsHistoryActionLabel,
} from "../gpsHistorianStore";
import { getItemFolderPath, normalizeGpsInput } from "../gpsUtils";
import {
  buildExifToolBashScript,
  buildExifToolCsv,
  buildExifToolPowerShellScript,
  downloadTextFile,
} from "../exiftoolBatchExport";
import { writeGpsMetadataBatch } from "../exiftoolService";
import { isTauriDesktop } from "../platformFs";
import { safeCopyToClipboard } from "../utils";
import { showAppToast } from "../toastUtils";
import { useLlmConnection } from "../aiGpsService";

export type AiGpsDashboardTab = "dashboard" | "pins" | "historian";

export interface ManagedPinCandidate {
  video: VideoFile;
  lat: number;
  lon: number;
  source: GpsSource;
  placeName?: string | null;
  confidence?: number;
  reasoning?: string | null;
  folderPath: string;
}

interface AiGpsDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  videos: VideoFile[];
  /** Optional pre-resolved inferred/plotted pin extras from WorldMapView */
  extraPins?: ManagedPinCandidate[];
  initialTab?: AiGpsDashboardTab;
}

const AUTO_MODE_OPTIONS: Array<{ id: AiGpsAutoMode; label: string; desc: string }> = [
  { id: "idle_global", label: "Idle Background", desc: "Default · runs when idle anywhere" },
  { id: "idle_map", label: "Idle in Map", desc: "Runs only when idle on Map view" },
  { id: "continuous", label: "Always On", desc: "Runs continuously while connected" },
  { id: "paused", label: "Paused", desc: "Manual runs only" },
];

function sourceBadgeClass(source: GpsSource): string {
  switch (source) {
    case "manual":
      return "bg-sky-950/70 border-sky-600/50 text-sky-300";
    case "exif":
      return "bg-emerald-950/70 border-emerald-600/50 text-emerald-300";
    case "ai_calculated":
      return "bg-cyan-950/70 border-cyan-600/50 text-cyan-300";
    case "inferred":
      return "bg-amber-950/70 border-amber-600/50 text-amber-300";
    default:
      return "bg-zinc-900 border-zinc-700 text-zinc-400";
  }
}

function sourceLabel(source: GpsSource): string {
  switch (source) {
    case "manual":
      return "Manual";
    case "exif":
      return "EXIF (Real)";
    case "ai_calculated":
      return "AI Calc";
    case "inferred":
      return "Inferred";
    default:
      return "None";
  }
}

function historyActionBadgeClass(action: GpsHistoryAction): string {
  switch (action) {
    case "saved_to_exif":
    case "exif_detected":
      return "bg-emerald-950/70 border-emerald-600/50 text-emerald-300";
    case "ai_pass1_anchor":
    case "ai_pass2_refined":
      return "bg-cyan-950/70 border-cyan-600/50 text-cyan-300";
    case "manual_placed":
      return "bg-sky-950/70 border-sky-600/50 text-sky-300";
    case "calculated_inferred":
      return "bg-amber-950/70 border-amber-600/50 text-amber-300";
    case "manual_reverted":
    case "ai_deleted":
      return "bg-red-950/70 border-red-700/50 text-red-300";
    default:
      return "bg-zinc-900 border-zinc-700 text-zinc-300";
  }
}

export const AiGpsDashboardModal: React.FC<AiGpsDashboardModalProps> = ({
  isOpen,
  onClose,
  videos,
  extraPins = [],
  initialTab = "dashboard",
}) => {
  const { isConnected } = useLlmConnection();
  const snap = useAiGpsEngineSnapshot();
  const [tab, setTab] = useState<AiGpsDashboardTab>(initialTab);
  const [storeEpoch, setStoreEpoch] = useState(0);
  const [gpsConfig, setGpsConfig] = useState(() => getAiGpsConfig());

  // Pin Manager state
  const [pinSourceFilter, setPinSourceFilter] = useState<"all" | "ai_calculated" | "inferred" | "manual" | "exif">("all");
  const [pinSearch, setPinSearch] = useState("");
  const [selectedPinIds, setSelectedPinIds] = useState<Set<string>>(new Set());
  const [isWritingExif, setIsWritingExif] = useState(false);

  // Historian state
  const [historySearch, setHistorySearch] = useState("");
  const [historyActionFilter, setHistoryActionFilter] = useState<"all" | GpsHistoryAction>("all");
  const [historyGroupMode, setHistoryGroupMode] = useState<"timeline" | "by_file">("timeline");

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      if (videos.length > 0) registerEngineVideos(videos);
    }
  }, [isOpen, initialTab, videos]);

  useEffect(() => {
    const bump = () => setStoreEpoch((x) => x + 1);
    const onCfg = () => setGpsConfig(getAiGpsConfig());
    window.addEventListener(AI_GPS_UPDATED_EVENT, bump);
    window.addEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, bump);
    window.addEventListener(GPS_HISTORIAN_UPDATED_EVENT, bump);
    window.addEventListener(AI_GPS_CONFIG_UPDATED_EVENT, onCfg);
    return () => {
      window.removeEventListener(AI_GPS_UPDATED_EVENT, bump);
      window.removeEventListener(MANUAL_GPS_OVERRIDES_UPDATED_EVENT, bump);
      window.removeEventListener(GPS_HISTORIAN_UPDATED_EVENT, bump);
      window.removeEventListener(AI_GPS_CONFIG_UPDATED_EVENT, onCfg);
    };
  }, []);

  const allManagedPins = useMemo<ManagedPinCandidate[]>(() => {
    void storeEpoch;
    const byId = new Map<string, ManagedPinCandidate>();

    // Seed with extra plotted pins (e.g., inferred points from WorldMapView)
    for (const p of extraPins) {
      if (p?.video?.id) byId.set(p.video.id, p);
    }

    for (const v of videos) {
      if (!v?.id) continue;
      const folderPath = getItemFolderPath(v) || v.relativePath || "(Root)";
      const manual = getManualGpsOverride(v);
      if (manual) {
        byId.set(v.id, {
          video: v,
          lat: manual.lat,
          lon: manual.lng,
          source: "manual",
          placeName: manual.locationName || v.locationName,
          confidence: 1,
          reasoning: "Manually placed pin",
          folderPath,
        });
        continue;
      }
      const exifCoords = v.gpsSource === "exif" ? normalizeGpsInput(v.gps) : normalizeGpsInput(v.gps);
      if (v.gpsSource === "exif" && exifCoords) {
        byId.set(v.id, {
          video: v,
          lat: exifCoords.lat,
          lon: exifCoords.lng,
          source: "exif",
          placeName: v.locationName,
          confidence: 1,
          reasoning: "Native / saved EXIF metadata",
          folderPath,
        });
        continue;
      }
      const aiRec = getAiGpsForVideo(v);
      if (aiRec) {
        byId.set(v.id, {
          video: v,
          lat: aiRec.lat,
          lon: aiRec.lon,
          source: "ai_calculated",
          placeName: aiRec.placeName,
          confidence: aiRec.confidence,
          reasoning: aiRec.reasoning,
          folderPath,
        });
        continue;
      }
      if (exifCoords && !byId.has(v.id)) {
        byId.set(v.id, {
          video: v,
          lat: exifCoords.lat,
          lon: exifCoords.lng,
          source: "exif",
          placeName: v.locationName,
          confidence: 1,
          reasoning: "Native EXIF metadata",
          folderPath,
        });
      }
    }

    return Array.from(byId.values()).sort((a, b) => {
      const f = a.folderPath.localeCompare(b.folderPath, undefined, { numeric: true });
      if (f !== 0) return f;
      return a.video.name.localeCompare(b.video.name, undefined, { numeric: true });
    });
  }, [videos, extraPins, storeEpoch]);

  const pinCounts = useMemo(() => {
    const counts = { all: allManagedPins.length, ai_calculated: 0, inferred: 0, manual: 0, exif: 0 };
    for (const p of allManagedPins) {
      if (p.source === "ai_calculated") counts.ai_calculated++;
      else if (p.source === "inferred") counts.inferred++;
      else if (p.source === "manual") counts.manual++;
      else if (p.source === "exif") counts.exif++;
    }
    return counts;
  }, [allManagedPins]);

  const filteredPins = useMemo(() => {
    const q = pinSearch.trim().toLowerCase();
    return allManagedPins.filter((p) => {
      if (pinSourceFilter !== "all" && p.source !== pinSourceFilter) return false;
      if (!q) return true;
      return (
        p.video.name.toLowerCase().includes(q) ||
        p.folderPath.toLowerCase().includes(q) ||
        (p.placeName || "").toLowerCase().includes(q) ||
        (p.reasoning || "").toLowerCase().includes(q)
      );
    });
  }, [allManagedPins, pinSourceFilter, pinSearch]);

  const pinsByFolder = useMemo(() => {
    const map = new Map<string, ManagedPinCandidate[]>();
    for (const p of filteredPins) {
      const list = map.get(p.folderPath) || [];
      list.push(p);
      map.set(p.folderPath, list);
    }
    return Array.from(map.entries());
  }, [filteredPins]);

  const selectedPins = useMemo(
    () => filteredPins.filter((p) => selectedPinIds.has(p.video.id)),
    [filteredPins, selectedPinIds],
  );

  const historyEntries = useMemo<GpsHistoryEntry[]>(() => {
    void storeEpoch;
    const all = getAllGpsHistory();
    const q = historySearch.trim().toLowerCase();
    return all.filter((e) => {
      if (historyActionFilter !== "all" && e.action !== historyActionFilter) return false;
      if (!q) return true;
      return (
        e.fileName.toLowerCase().includes(q) ||
        e.folderPath.toLowerCase().includes(q) ||
        (e.placeName || "").toLowerCase().includes(q) ||
        (e.reasoning || "").toLowerCase().includes(q) ||
        getGpsHistoryActionLabel(e.action).toLowerCase().includes(q)
      );
    });
  }, [storeEpoch, historySearch, historyActionFilter]);

  const historyByFile = useMemo(() => {
    const map = new Map<string, { fileName: string; folderPath: string; events: GpsHistoryEntry[] }>();
    for (const e of historyEntries) {
      const key = e.fileKey || `${e.folderPath}/${e.fileName}`;
      const existing = map.get(key);
      if (existing) existing.events.push(e);
      else map.set(key, { fileName: e.fileName, folderPath: e.folderPath, events: [e] });
    }
    return Array.from(map.entries()).map(([key, val]) => ({
      key,
      ...val,
      events: val.events.sort((a, b) => a.timestamp - b.timestamp),
    }));
  }, [historyEntries]);

  if (!isOpen) return null;

  const toggleSelectAllFiltered = () => {
    if (selectedPins.length === filteredPins.length && filteredPins.length > 0) {
      setSelectedPinIds(new Set());
    } else {
      setSelectedPinIds(new Set(filteredPins.map((p) => p.video.id)));
    }
  };

  const toggleSelectFolder = (folderPins: ManagedPinCandidate[]) => {
    const next = new Set(selectedPinIds);
    const allSelected = folderPins.every((p) => next.has(p.video.id));
    for (const p of folderPins) {
      if (allSelected) next.delete(p.video.id);
      else next.add(p.video.id);
    }
    setSelectedPinIds(next);
  };

  const toggleSelectPin = (id: string) => {
    const next = new Set(selectedPinIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedPinIds(next);
  };

  const handleDirectExifToolWrite = async () => {
    if (!selectedPins.length) return;
    const writable = selectedPins.filter((p) => p.source !== "exif");
    if (!writable.length) {
      showAppToast({ variant: "info", title: "Already Real EXIF", message: "Selected items already have real EXIF GPS." });
      return;
    }

    if (isTauriDesktop()) {
      setIsWritingExif(true);
      try {
        const res = await writeGpsMetadataBatch(
          writable.map((p) => ({ video: p.video, lat: p.lat, lng: p.lon })),
        );
        const writtenPaths = new Set(res.results.filter((r) => r.status === "written").map((r) => r.path));
        const toPromote = writable.filter((p) => {
          const path = p.video.absolutePath || (p.video.file as any)?.__tauriPath || p.video.name;
          return writtenPaths.has(path) || res.written === writable.length;
        });
        if (toPromote.length > 0) {
          promotePinsToExif(
            toPromote.map((p) => ({
              video: p.video,
              lat: p.lat,
              lon: p.lon,
              placeName: p.placeName,
              previousSource: p.source,
              details: "Written directly via ExifTool sidecar",
            })),
          );
        }
        showAppToast({
          variant: res.failed > 0 ? "warning" : "success",
          title: "ExifTool Write Complete",
          message: res.message,
        });
      } catch (err: unknown) {
        showAppToast({
          variant: "error",
          title: "ExifTool Write Failed",
          message: err instanceof Error ? err.message : "Could not write metadata.",
        });
      } finally {
        setIsWritingExif(false);
      }
      return;
    }

    // Web preview fallback: download ready-to-run PowerShell script
    const script = buildExifToolPowerShellScript(
      writable.map((p) => ({ video: p.video, lat: p.lat, lon: p.lon, placeName: p.placeName })),
    );
    downloadTextFile(`stitchdvr_gps_write_${writable.length}.ps1`, script);
    showAppToast({
      variant: "info",
      title: "ExifTool Script Downloaded",
      message: `Saved PowerShell script for ${writable.length} file(s). After running ExifTool, click "Mark Saved as EXIF" to promote them.`,
    });
  };

  const handleMarkSelectedAsExif = () => {
    const candidates = selectedPins.filter((p) => p.source !== "exif");
    if (!candidates.length) return;
    const count = promotePinsToExif(
      candidates.map((p) => ({
        video: p.video,
        lat: p.lat,
        lon: p.lon,
        placeName: p.placeName,
        previousSource: p.source,
        details: "Confirmed saved to file metadata (Real GPS EXIF)",
      })),
    );
    setSelectedPinIds(new Set());
    showAppToast({
      variant: "success",
      title: "Promoted to Real GPS (EXIF)",
      message: `${count} pin${count === 1 ? "" : "s"} marked as Real GPS and logged to GPS Historian.`,
    });
  };

  const handleDeleteSelected = async () => {
    if (!selectedPins.length) return;
    const aiItems = selectedPins.filter((p) => p.source === "ai_calculated").map((p) => p.video);
    const manualItems = selectedPins.filter((p) => p.source === "manual").map((p) => p.video);
    if (aiItems.length > 0) deleteAiGpsForItems(aiItems);
    if (manualItems.length > 0) await revertManualGpsOverride(manualItems);
    setSelectedPinIds(new Set());
    showAppToast({
      variant: "info",
      title: "Pins Removed",
      message: `Removed ${aiItems.length} AI and ${manualItems.length} manual pin(s). Real EXIF GPS was preserved.`,
    });
  };

  const pass1Pct =
    snap.pass1TotalFolders > 0
      ? Math.min(100, Math.round((snap.pass1DoneFolders / snap.pass1TotalFolders) * 100))
      : 0;
  const pass2Pct =
    snap.pass2TotalItems > 0
      ? Math.min(100, Math.round((snap.pass2DoneItems / snap.pass2TotalItems) * 100))
      : 0;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl h-[90vh] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-zinc-100"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                AI GPS Dashboard, Pin Manager &amp; Historian
              </h2>
              <p className="text-[11px] font-mono text-zinc-400 truncate">
                {snap.currentTaskLabel} · Concurrency {snap.activeWorkers}/{gpsConfig.concurrentPredictions}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-xs font-mono">
              {isConnected && (
                <button
                  type="button"
                  onClick={() => setTab("dashboard")}
                  className={`px-2.5 py-1 rounded-md flex items-center gap-1.5 cursor-pointer transition-colors ${
                    tab === "dashboard" ? "bg-cyan-600 text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Dashboard</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab("pins")}
                className={`px-2.5 py-1 rounded-md flex items-center gap-1.5 cursor-pointer transition-colors ${
                  tab === "pins" ? "bg-cyan-600 text-white" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Pin Manager ({pinCounts.all})</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("historian")}
                className={`px-2.5 py-1 rounded-md flex items-center gap-1.5 cursor-pointer transition-colors ${
                  tab === "historian" ? "bg-cyan-600 text-white" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>GPS Historian</span>
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-hidden flex flex-col">
          {tab === "dashboard" && isConnected && (
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Auto Mode Control Bar */}
              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                      Auto GPS AI Calculations
                    </div>
                    <div className="text-[11px] font-mono text-zinc-400">
                      Choose how aggressively the background two-pass engine populates your map.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {snap.running ? (
                      <button
                        type="button"
                        onClick={() => stopAiGpsEngine("Paused from Dashboard")}
                        className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-red-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void runPass1Now(videos, { chainPass2: false })}
                          className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Run Pass 1 (Anchors)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void runPass2Now(videos)}
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-cyan-500/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Run Pass 2 (Detective)</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        resetAiGpsEngineAttempts();
                        showAppToast({ variant: "info", title: "Queue Reset", message: "Previously attempted folders & items can be analyzed again." });
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs font-mono flex items-center gap-1 cursor-pointer"
                      title="Allow previously skipped folders/items to be re-run"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Queue</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {AUTO_MODE_OPTIONS.map((opt) => {
                    const active = snap.autoMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAiGpsEngineAutoMode(opt.id)}
                        className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                          active
                            ? opt.id === "paused"
                              ? "bg-zinc-800 border-zinc-500 text-white"
                              : "bg-cyan-600/20 border-cyan-500 text-white"
                            : "bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[10.5px] font-mono text-zinc-400 mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pass Progress Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-zinc-900/40 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-cyan-300 font-semibold">Pass 1 · Folder Anchors</span>
                    <span className="text-zinc-400 tabular-nums">{pass1Pct}%</span>
                  </div>
                  <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div className="h-full bg-cyan-500 transition-all" style={{ width: `${pass1Pct}%` }} />
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400 tabular-nums">
                    {snap.pass1DoneFolders}/{snap.pass1TotalFolders} folders · {snap.pass1AppliedFolders} anchored
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-zinc-900/40 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-sky-300 font-semibold">Pass 2 · Deep Detective</span>
                    <span className="text-zinc-400 tabular-nums">{pass2Pct}%</span>
                  </div>
                  <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div className="h-full bg-sky-500 transition-all" style={{ width: `${pass2Pct}%` }} />
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400 tabular-nums">
                    {snap.pass2DoneItems}/{snap.pass2TotalItems} items · {snap.pass2AppliedItems} refined
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-zinc-900/40 border border-zinc-800 space-y-1.5">
                  <div className="text-xs font-mono text-zinc-300 font-semibold flex items-center gap-1.5">
                    {snap.running && <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />}
                    <span>Engine State</span>
                  </div>
                  <div className="text-xs text-white font-semibold capitalize">
                    {snap.phase.replace(/_/g, " ")}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400 tabular-nums">
                    {snap.registeredVideoCount.toLocaleString()} indexed · Workers {snap.activeWorkers}/{gpsConfig.concurrentPredictions}
                  </div>
                </div>
              </div>

              {snap.lastError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-950/50 border border-red-800/60 text-xs font-mono text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{snap.lastError}</span>
                </div>
              )}

              {/* Live Reasoning Feed */}
              <div className="rounded-xl bg-zinc-900/30 border border-zinc-800 flex flex-col overflow-hidden">
                <div className="px-4 py-2.5 border-b border-zinc-800 bg-zinc-900/60 flex items-center justify-between">
                  <span className="text-xs font-bold font-mono text-zinc-200 uppercase tracking-wider">
                    Live Activity &amp; Detective Reasoning Feed ({snap.feed.length})
                  </span>
                  {snap.feed.length > 0 && (
                    <button
                      type="button"
                      onClick={clearAiGpsEngineFeed}
                      className="text-[11px] font-mono text-zinc-400 hover:text-zinc-200 cursor-pointer"
                    >
                      Clear Feed
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-zinc-800/70">
                  {snap.feed.length === 0 ? (
                    <div className="p-6 text-center text-xs font-mono text-zinc-500">
                      No activity yet. Trigger Pass 1 or wait for your selected auto-mode to kick in.
                    </div>
                  ) : (
                    snap.feed.map((ev) => (
                      <div key={ev.id} className="px-4 py-2.5 text-xs flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-[9.5px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                                ev.level === "error"
                                  ? "bg-red-950/60 border-red-700/60 text-red-300"
                                  : ev.level === "warn"
                                    ? "bg-amber-950/60 border-amber-700/60 text-amber-300"
                                    : ev.pass === 1
                                      ? "bg-cyan-950/60 border-cyan-700/60 text-cyan-300"
                                      : ev.pass === 2
                                        ? "bg-sky-950/60 border-sky-700/60 text-sky-300"
                                        : "bg-zinc-900 border-zinc-700 text-zinc-400"
                              }`}
                            >
                              {ev.pass === 1 ? "Pass 1" : ev.pass === 2 ? "Pass 2" : "System"}
                            </span>
                            <span className="font-semibold text-zinc-100 truncate">{ev.title}</span>
                            {ev.placeName && (
                              <span className="text-cyan-300 font-mono text-[11px]">→ {ev.placeName}</span>
                            )}
                            {ev.confidence != null && (
                              <span className="text-[10px] font-mono text-emerald-300 tabular-nums">
                                {Math.round(ev.confidence * 100)}%
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400 leading-snug">{ev.reasoning}</div>
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 shrink-0 text-right tabular-nums">
                          <div>{new Date(ev.timestamp).toLocaleTimeString()}</div>
                          {ev.coords && <div className="text-zinc-400">{ev.coords}</div>}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "pins" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* Filter & Selection Toolbar */}
              <div className="p-4 border-b border-zinc-800 bg-zinc-900/40 space-y-3 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                    {(
                      [
                        { id: "all", label: `All (${pinCounts.all})` },
                        { id: "ai_calculated", label: `AI Calc (${pinCounts.ai_calculated})` },
                        { id: "inferred", label: `Inferred (${pinCounts.inferred})` },
                        { id: "manual", label: `Manual (${pinCounts.manual})` },
                        { id: "exif", label: `EXIF (${pinCounts.exif})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setPinSourceFilter(f.id)}
                        className={`px-2.5 py-1 rounded-md border cursor-pointer transition-colors ${
                          pinSourceFilter === f.id
                            ? "bg-cyan-600/25 border-cyan-500 text-cyan-100"
                            : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative min-w-[200px] flex-1 max-w-xs">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={pinSearch}
                      onChange={(e) => setPinSearch(e.target.value)}
                      placeholder="Filter file, folder, place..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                {/* Batch Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    className="inline-flex items-center gap-1.5 font-mono text-zinc-300 hover:text-white cursor-pointer"
                  >
                    {selectedPins.length === filteredPins.length && filteredPins.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-cyan-400" />
                    ) : selectedPins.length > 0 ? (
                      <MinusSquare className="w-4 h-4 text-cyan-400" />
                    ) : (
                      <Square className="w-4 h-4 text-zinc-500" />
                    )}
                    <span>
                      {selectedPins.length > 0
                        ? `${selectedPins.length} selected of ${filteredPins.length}`
                        : `Select all ${filteredPins.length}`}
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedPins.length === 0 || isWritingExif}
                      onClick={() => void handleDirectExifToolWrite()}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 disabled:opacity-40 border border-emerald-500/50 text-emerald-200 font-semibold flex items-center gap-1.5 cursor-pointer"
                      title={
                        isTauriDesktop()
                          ? "Write selected GPS coordinates permanently into file metadata with ExifTool"
                          : "Download PowerShell ExifTool batch script for selected files"
                      }
                    >
                      {isWritingExif ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileCode2 className="w-3.5 h-3.5" />
                      )}
                      <span>{isTauriDesktop() ? "ExifTool Save to File" : "ExifTool (.ps1)"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedPins.length === 0}
                      onClick={() => {
                        const sh = buildExifToolBashScript(
                          selectedPins.map((p) => ({ video: p.video, lat: p.lat, lon: p.lon, placeName: p.placeName })),
                        );
                        downloadTextFile(`stitchdvr_gps_write_${selectedPins.length}.sh`, sh);
                      }}
                      className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-700 text-zinc-200 font-mono text-[11px] flex items-center gap-1 cursor-pointer"
                      title="Download macOS/Linux Bash ExifTool script"
                    >
                      <Terminal className="w-3 h-3" />
                      <span>.sh</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedPins.length === 0}
                      onClick={() => {
                        const csv = buildExifToolCsv(
                          selectedPins.map((p) => ({ video: p.video, lat: p.lat, lon: p.lon, placeName: p.placeName })),
                        );
                        downloadTextFile(`stitchdvr_gps_${selectedPins.length}.csv`, csv, "text/csv;charset=utf-8");
                      }}
                      className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-700 text-zinc-200 font-mono text-[11px] flex items-center gap-1 cursor-pointer"
                      title="Download ExifTool CSV import file"
                    >
                      <Download className="w-3 h-3" />
                      <span>.csv</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedPins.length === 0}
                      onClick={() => {
                        const ps = buildExifToolPowerShellScript(
                          selectedPins.map((p) => ({ video: p.video, lat: p.lat, lon: p.lon, placeName: p.placeName })),
                        );
                        void safeCopyToClipboard(ps);
                        showAppToast({ variant: "info", title: "Copied", message: "ExifTool commands copied to clipboard." });
                      }}
                      className="px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-700 text-zinc-200 font-mono text-[11px] flex items-center gap-1 cursor-pointer"
                      title="Copy ExifTool commands"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedPins.filter((p) => p.source !== "exif").length === 0}
                      onClick={handleMarkSelectedAsExif}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                      title="Promote selected pins to Real GPS (EXIF) in StitchDVR after saving to file"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Mark Saved as EXIF</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedPins.filter((p) => p.source === "ai_calculated" || p.source === "manual").length === 0}
                      onClick={() => void handleDeleteSelected()}
                      className="px-2.5 py-1.5 rounded-lg bg-red-950/60 hover:bg-red-900/60 disabled:opacity-40 border border-red-700/50 text-red-200 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Grouped Folder Pin List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {pinsByFolder.length === 0 ? (
                  <div className="p-10 text-center text-xs font-mono text-zinc-500">
                    No matching GPS pins found.
                  </div>
                ) : (
                  pinsByFolder.map(([folderPath, folderPins]) => {
                    const selCount = folderPins.filter((p) => selectedPinIds.has(p.video.id)).length;
                    const allSel = selCount === folderPins.length && folderPins.length > 0;
                    return (
                      <div key={folderPath} className="rounded-xl border border-zinc-800 bg-zinc-900/30 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleSelectFolder(folderPins)}
                          className="w-full px-3.5 py-2 bg-zinc-900/70 border-b border-zinc-800/80 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-zinc-900"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {allSel ? (
                              <CheckSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                            ) : selCount > 0 ? (
                              <MinusSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-500 shrink-0" />
                            )}
                            <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="text-xs font-mono font-semibold text-zinc-200 truncate">
                              {folderPath}
                            </span>
                          </div>
                          <span className="text-[10.5px] font-mono text-zinc-400 shrink-0 tabular-nums">
                            {selCount > 0 ? `${selCount}/` : ""}
                            {folderPins.length} pin{folderPins.length === 1 ? "" : "s"}
                          </span>
                        </button>
                        <div className="divide-y divide-zinc-800/60">
                          {folderPins.map((p) => {
                            const checked = selectedPinIds.has(p.video.id);
                            return (
                              <label
                                key={p.video.id}
                                className={`px-3.5 py-2 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                                  checked ? "bg-cyan-950/25" : "hover:bg-zinc-900/50"
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleSelectPin(p.video.id)}
                                    className="accent-cyan-500 cursor-pointer shrink-0"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-semibold text-zinc-100 truncate">
                                        {p.video.name}
                                      </span>
                                      <span
                                        className={`text-[9.5px] font-mono px-1.5 py-0.5 rounded border ${sourceBadgeClass(
                                          p.source,
                                        )}`}
                                      >
                                        {sourceLabel(p.source)}
                                        {p.source === "ai_calculated" && p.confidence != null
                                          ? ` ${Math.round(p.confidence * 100)}%`
                                          : ""}
                                      </span>
                                    </div>
                                    <div className="text-[10.5px] text-zinc-400 truncate">
                                      {p.placeName ? `${p.placeName} · ` : ""}
                                      {p.reasoning || ""}
                                    </div>
                                  </div>
                                </div>
                                <div className="text-[10.5px] font-mono text-zinc-400 tabular-nums shrink-0">
                                  {p.lat.toFixed(5)}, {p.lon.toFixed(5)}
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === "historian" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="p-4 border-b border-zinc-800 bg-zinc-900/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                  <div className="relative flex-1 max-w-xs">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Search file, folder, reasoning..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <select
                    value={historyActionFilter}
                    onChange={(e) => setHistoryActionFilter(e.target.value as any)}
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-200"
                  >
                    <option value="all">All Actions</option>
                    <option value="ai_pass1_anchor">AI Pass 1 Anchors</option>
                    <option value="ai_pass2_refined">AI Pass 2 Detective</option>
                    <option value="calculated_inferred">Calculated (Inferred)</option>
                    <option value="manual_placed">Manual Placed</option>
                    <option value="manual_reverted">Manual Reverted</option>
                    <option value="saved_to_exif">Saved to Real GPS (EXIF)</option>
                    <option value="ai_deleted">AI Deleted</option>
                  </select>
                  <div className="flex bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-mono">
                    <button
                      type="button"
                      onClick={() => setHistoryGroupMode("timeline")}
                      className={`px-2 py-1 rounded cursor-pointer ${
                        historyGroupMode === "timeline" ? "bg-zinc-800 text-white" : "text-zinc-400"
                      }`}
                    >
                      Timeline
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryGroupMode("by_file")}
                      className={`px-2 py-1 rounded cursor-pointer ${
                        historyGroupMode === "by_file" ? "bg-zinc-800 text-white" : "text-zinc-400"
                      }`}
                    >
                      By File
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] font-mono">
                  <button
                    type="button"
                    onClick={() => downloadTextFile("stitchdvr_gps_history.csv", exportGpsHistoryCsv(), "text/csv;charset=utf-8")}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile("stitchdvr_gps_history.json", exportGpsHistoryJson(), "application/json")}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const n = clearGpsHistory();
                      showAppToast({ variant: "info", title: "GPS Historian Cleared", message: `Removed ${n} audit log entries.` });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-red-950/50 hover:bg-red-900/50 border border-red-800/50 text-red-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2">
                {historyEntries.length === 0 ? (
                  <div className="p-10 text-center text-xs font-mono text-zinc-500">
                    No GPS history recorded yet. Every AI calculation, manual pin, revert, and EXIF save is logged here.
                  </div>
                ) : historyGroupMode === "timeline" ? (
                  historyEntries.map((e) => (
                    <div
                      key={e.id}
                      className="px-3.5 py-2.5 rounded-xl bg-zinc-900/40 border border-zinc-800 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[9.5px] font-mono px-1.5 py-0.5 rounded border ${historyActionBadgeClass(e.action)}`}>
                            {getGpsHistoryActionLabel(e.action)}
                          </span>
                          <span className="font-semibold text-zinc-100">{e.fileName}</span>
                          {e.placeName && <span className="text-cyan-300 font-mono text-[11px]">{e.placeName}</span>}
                          {e.confidence != null && (
                            <span className="text-[10px] font-mono text-emerald-300 tabular-nums">
                              {Math.round(e.confidence * 100)}%
                            </span>
                          )}
                        </div>
                        {e.folderPath && (
                          <div className="text-[10.5px] font-mono text-zinc-500 truncate">{e.folderPath}</div>
                        )}
                        {(e.reasoning || e.details) && (
                          <div className="text-[11px] text-zinc-300">{e.reasoning || e.details}</div>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 text-right shrink-0 tabular-nums">
                        <div>{new Date(e.timestamp).toLocaleDateString()}</div>
                        <div className="text-zinc-500">{new Date(e.timestamp).toLocaleTimeString()}</div>
                        {e.lat != null && e.lon != null && (
                          <div className="text-zinc-300 mt-0.5">
                            {e.lat.toFixed(4)}, {e.lon.toFixed(4)}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  historyByFile.map((group) => (
                    <div key={group.key} className="rounded-xl border border-zinc-800 bg-zinc-900/35 overflow-hidden">
                      <div className="px-3.5 py-2 bg-zinc-900/70 border-b border-zinc-800/80 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{group.fileName}</div>
                          {group.folderPath && (
                            <div className="text-[10px] font-mono text-zinc-500 truncate">{group.folderPath}</div>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-zinc-400 shrink-0 tabular-nums">
                          {group.events.length} event{group.events.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="p-3 space-y-1.5">
                        {group.events.map((e, i) => (
                          <div key={e.id} className="flex items-start justify-between gap-2 text-[11px]">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="font-mono text-zinc-500 shrink-0">{i + 1}.</span>
                              <span className={`text-[9.5px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${historyActionBadgeClass(e.action)}`}>
                                {getGpsHistoryActionLabel(e.action)}
                              </span>
                              <span className="text-zinc-300 truncate">
                                {e.placeName || e.reasoning || e.details || ""}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-zinc-500 shrink-0 tabular-nums">
                              {new Date(e.timestamp).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
