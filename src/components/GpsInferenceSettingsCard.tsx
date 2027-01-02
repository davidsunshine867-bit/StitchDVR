import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  HardDrive,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Album, VideoFile } from "../types";
import {
  CalculatedGpsSettings,
  DEFAULT_CALCULATED_GPS_SETTINGS,
  computeCalculatedGpsLookupAsync,
  getActiveAlbumVideosForCalculatedGps,
} from "../gpsUtils";
import {
  invalidateCalculatedGpsRecords,
  requestRerunGpsInference,
  resolveRealGpsForVideoSync,
} from "../gpsIndexStore";
import { loadAlbumMediaCache, rehydrateCachedVideos } from "../albumMediaCache";
import { getAllManualGpsOverrides } from "../gpsManualStore";
import {
  ExifToolSidecarStatus,
  EXIFTOOL_BACKUP_SETTING_EVENT,
  checkExifToolSidecar,
  getKeepOriginalBackupSetting,
  setKeepOriginalBackupSetting,
} from "../exiftoolService";
import {
  beginBackgroundQueueYield,
  endBackgroundQueueYield,
  safeCopyToClipboard,
} from "../utils";
import { isTauriDesktop } from "../platformFs";
import { showAppToast } from "../toastUtils";
import { reportDiagnostic } from "../diagnostics";
import { useLlmConnection } from "../aiGpsService";
import { getAiGpsCount } from "../aiGpsStore";
import { AiGpsReviewModal } from "./AiGpsReviewModal";

interface GpsInferenceSettingsCardProps {
  calcGpsSettings: CalculatedGpsSettings;
  onUpdateCalcGps: (patch: Partial<CalculatedGpsSettings>) => void;
  albums?: Album[];
  activeAlbumName?: string;
  allVideos?: VideoFile[];
  isFocused?: boolean;
}

export const GpsInferenceSettingsCard: React.FC<GpsInferenceSettingsCardProps> = ({
  calcGpsSettings,
  onUpdateCalcGps,
  albums = [],
  activeAlbumName = "None",
  allVideos = [],
  isFocused = false,
}) => {
  const localAlbums = useMemo(
    () => albums.filter((a) => !a.kind || a.kind === "local"),
    [albums],
  );
  const activeAlbum = useMemo(
    () => localAlbums.find((a) => a.name === activeAlbumName) || null,
    [localAlbums, activeAlbumName],
  );

  const [rerunScope, setRerunScope] = useState<"current" | "all">(() =>
    activeAlbum || allVideos.length > 0 ? "current" : "all",
  );
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>(
    () => activeAlbum?.id || localAlbums[0]?.id || "",
  );
  useEffect(() => {
    if (activeAlbum?.id) {
      setSelectedAlbumId(activeAlbum.id);
    } else if (!selectedAlbumId && localAlbums[0]?.id) {
      setSelectedAlbumId(localAlbums[0].id);
    }
  }, [activeAlbum?.id, localAlbums, selectedAlbumId]);

  const [rerunning, setRerunning] = useState(false);
  const [rerunProgress, setRerunProgress] = useState<{
    processed: number;
    total: number;
    matched: number;
    label: string;
  } | null>(null);
  const cancelledRef = useRef(false);

  const isDesktop = isTauriDesktop();
  const [exifStatus, setExifStatus] = useState<ExifToolSidecarStatus | null>(null);
  const [checkingExif, setCheckingExif] = useState(false);
  const [keepBackup, setKeepBackup] = useState<boolean>(() =>
    getKeepOriginalBackupSetting(),
  );
  const [copiedHint, setCopiedHint] = useState(false);
  const { isConnected: isLlmConnected } = useLlmConnection();
  const [aiReviewOpen, setAiReviewOpen] = useState(false);
  const [aiReviewAutoRun, setAiReviewAutoRun] = useState(false);
  const [aiSavedCount, setAiSavedCount] = useState<number>(() => getAiGpsCount());

  const manualCount = useMemo(() => {
    void rerunProgress;
    return getAllManualGpsOverrides().length;
  }, [rerunProgress]);

  useEffect(() => {
    const onBackupEvt = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      setKeepBackup(typeof detail === "boolean" ? detail : getKeepOriginalBackupSetting());
    };
    window.addEventListener(EXIFTOOL_BACKUP_SETTING_EVENT, onBackupEvt);
    return () => window.removeEventListener(EXIFTOOL_BACKUP_SETTING_EVENT, onBackupEvt);
  }, []);

  const refreshExifStatus = () => {
    setCheckingExif(true);
    void checkExifToolSidecar()
      .then((st) => setExifStatus(st))
      .finally(() => setCheckingExif(false));
  };

  useEffect(() => {
    if (!isDesktop) return;
    refreshExifStatus();
  }, [isDesktop]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const recommendations = useMemo(() => {
    const notes: Array<{ level: "warn" | "tip"; text: string }> = [];
    const postFwd = calcGpsSettings.postArrivalForwardHours ?? 8;
    const preBack = calcGpsSettings.preDepartureBackHours ?? 8;
    const speed = calcGpsSettings.maxSpeedKmh ?? 900;
    const symMin = calcGpsSettings.normalSymmetricMinutes ?? 60;

    if (symMin > 240) {
      notes.push({
        level: "warn",
        text: `Symmetric window (±${symMin} min) is wide and may bridge unrelated stops on travel days. Keeping ±60m with asymmetric post-arrival/pre-departure windows gives higher precision.`,
      });
    }
    if (speed === 0) {
      notes.push({
        level: "warn",
        text: "Max Speed Gate is disabled (0 km/h). Flight or highway transitions between geotagged clips could attach distant coordinates across jumps.",
      });
    } else if (speed < 120) {
      notes.push({
        level: "tip",
        text: `Speed Gate at ${speed} km/h suits walking/city driving; flights or high-speed rail will be blocked unless raised toward 900 km/h.`,
      });
    }
    if (calcGpsSettings.maxFolderSteps >= 3) {
      notes.push({
        level: "warn",
        text: `Folder Steps = ${calcGpsSettings.maxFolderSteps} reaches across distant sibling trees. Level 1–2 is recommended for clean trip boundaries.`,
      });
    }
    if (calcGpsSettings.interpolateOnlyWhenClose && (calcGpsSettings.closeMaxDistanceKm ?? 15) < 1) {
      notes.push({
        level: "tip",
        text: "Close-only distance gate under 1 km requires donor photos right beside the movement; 5–25 km works well for city excursions.",
      });
    }
    if (notes.length === 0) {
      notes.push({
        level: "tip",
        text: `Recommended balance active: ±${symMin}m normal window, +${postFwd}h arrival / -${preBack}h departure asymmetric bridges, ${speed > 0 ? `${speed} km/h speed gate` : "no speed cap"}.`,
      });
    }
    return notes;
  }, [calcGpsSettings]);

  const handleRerunInference = async () => {
    if (rerunning) {
      cancelledRef.current = true;
      return;
    }

    cancelledRef.current = false;
    setRerunning(true);
    beginBackgroundQueueYield();

    try {
      const targetAlbumIds =
        rerunScope === "current"
          ? selectedAlbumId
            ? [selectedAlbumId]
            : activeAlbum
              ? [activeAlbum.id]
              : []
          : localAlbums.map((a) => a.id);

      setRerunProgress({
        processed: 0,
        total: 0,
        matched: 0,
        label: "Clearing previous calculated GPS records...",
      });

      await invalidateCalculatedGpsRecords(
        targetAlbumIds.length > 0 ? targetAlbumIds : undefined,
      );

      // Gather pool of videos off the main render path
      const pool: VideoFile[] = [];
      const seenIds = new Set<string>();
      const pushList = (list: VideoFile[]) => {
        for (const v of list) {
          if (!v || seenIds.has(v.id)) continue;
          seenIds.add(v.id);
          pool.push(v);
        }
      };

      if (rerunScope === "current") {
        if (allVideos.length > 0) {
          pushList(allVideos);
        } else {
          pushList(getActiveAlbumVideosForCalculatedGps() as VideoFile[]);
        }
        if (pool.length === 0 && targetAlbumIds[0]) {
          const rec = await loadAlbumMediaCache(targetAlbumIds[0]);
          if (rec?.entries?.length) {
            pushList(rehydrateCachedVideos(rec.entries));
          }
        }
      } else {
        for (let i = 0; i < localAlbums.length; i++) {
          if (cancelledRef.current) break;
          const alb = localAlbums[i];
          setRerunProgress({
            processed: i + 1,
            total: localAlbums.length,
            matched: 0,
            label: `Loading album ${i + 1} of ${localAlbums.length}: ${alb.name}`,
          });
          const rec = await loadAlbumMediaCache(alb.id);
          if (rec?.entries?.length) {
            pushList(rehydrateCachedVideos(rec.entries));
          }
        }
        if (allVideos.length > 0) pushList(allVideos);
      }

      if (cancelledRef.current) return;

      const lookup = await computeCalculatedGpsLookupAsync(
        pool,
        calcGpsSettings,
        (item) => resolveRealGpsForVideoSync(item as VideoFile),
        {
          chunkSize: 1500,
          isCancelled: () => cancelledRef.current,
          onProgress: (processed, total, matched) => {
            setRerunProgress({
              processed,
              total,
              matched,
              label: `Running GPS inference (${processed.toLocaleString()} / ${total.toLocaleString()})...`,
            });
          },
        },
      );

      if (cancelledRef.current) return;

      const msg = `GPS inference complete: matched ${lookup.size.toLocaleString()} item${lookup.size === 1 ? "" : "s"} across ${pool.length.toLocaleString()} media files (manual pins preserved).`;
      setRerunProgress({
        processed: pool.length,
        total: pool.length,
        matched: lookup.size,
        label: msg,
      });

      reportDiagnostic("INFO", "ENGINE", msg, {
        scope: rerunScope,
        targetAlbums: targetAlbumIds.length,
        matched: lookup.size,
        poolSize: pool.length,
      });

      requestRerunGpsInference(
        rerunScope,
        rerunScope === "current" ? selectedAlbumId || activeAlbum?.id : undefined,
      );

      showAppToast({
        variant: "success",
        title: "GPS Inference Updated",
        message: msg,
      });
    } catch (err: any) {
      const msg = err?.message || "Failed re-running GPS inference.";
      showAppToast({
        variant: "error",
        title: "GPS Inference Failed",
        message: msg,
      });
      setRerunProgress(null);
    } finally {
      endBackgroundQueueYield();
      setRerunning(false);
    }
  };

  return (
    <div
      id="settings-section-eng_calculated_gps"
      className={`bg-zinc-900/40 p-5 rounded-2xl border space-y-4 transition-all duration-300 ${
        isFocused
          ? "border-amber-400/90 ring-2 ring-amber-400/60 shadow-[0_0_24px_rgba(251,191,36,0.25)]"
          : "border-zinc-800/80"
      }`}
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2 flex-wrap">
            <MapPin className="w-4 h-4 text-amber-400" />
            <span>Map &amp; GPS Inference Rules</span>
            <span
              className={`text-[10px] font-mono uppercase font-bold px-1.5 py-0.5 rounded border ${
                calcGpsSettings.enabled
                  ? "bg-amber-950/60 text-amber-300 border-amber-700/50"
                  : "bg-zinc-900 text-zinc-500 border-zinc-700"
              }`}
            >
              {calcGpsSettings.enabled ? "ON" : "OFF"}
            </span>
            {manualCount > 0 && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-sky-950/60 text-sky-300 border-sky-700/50">
                {manualCount} Manual Pin{manualCount === 1 ? "" : "s"} Locked (1.0)
              </span>
            )}
          </h3>
          <p className="text-xs text-zinc-400 mt-1 max-w-3xl leading-relaxed">
            Configure how StitchDVR infers coordinates for untagged clips from nearby geotagged media,
            controls speed and proximity gates, and writes verified tags with ExifTool. Manual pins set
            on the Map always override inferred coordinates.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onUpdateCalcGps({ ...DEFAULT_CALCULATED_GPS_SETTINGS })}
            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-medium cursor-pointer transition-colors"
            title="Reset all GPS inference timing, speed, and folder rules to defaults"
          >
            Reset Defaults
          </button>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={calcGpsSettings.enabled}
              onChange={(e) => onUpdateCalcGps({ enabled: e.target.checked })}
              className="sr-only peer"
            />
            <div className="w-10 h-5 bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:bg-amber-500 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
          </label>
        </div>
      </div>

      {/* Main Tunable Windows Grid */}
      <div
        className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pt-1 transition-opacity ${
          calcGpsSettings.enabled ? "opacity-100" : "opacity-50 pointer-events-none"
        }`}
      >
        {/* 1. Normal Symmetric Window (±60m default) */}
        <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold font-mono text-zinc-200">
              Normal Symmetric Window
            </label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={5}
                max={1440}
                step={5}
                value={calcGpsSettings.normalSymmetricMinutes ?? 60}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    const sym = Math.max(5, Math.min(1440, v));
                    onUpdateCalcGps({
                      normalSymmetricMinutes: sym,
                      maxHours: Math.max(calcGpsSettings.maxHours, Math.round((sym / 60) * 10) / 10),
                    });
                  }
                }}
                className="w-16 bg-zinc-900 border border-zinc-700 rounded px-2 py-0.5 text-xs font-mono text-amber-300 text-right focus:outline-none focus:border-amber-500"
              />
              <span className="text-[11px] font-mono text-zinc-400">min</span>
            </div>
          </div>
          <input
            type="range"
            min={5}
            max={360}
            step={5}
            value={Math.min(360, calcGpsSettings.normalSymmetricMinutes ?? 60)}
            onChange={(e) =>
              onUpdateCalcGps({ normalSymmetricMinutes: parseInt(e.target.value, 10) || 60 })
            }
            className="w-full accent-amber-500 cursor-pointer"
          />
          <p className="text-[10.5px] text-zinc-400 leading-relaxed">
            Default <span className="font-mono text-zinc-200">±60 min</span>. Used when donors exist
            closely before &amp; after or inside normal stationary scenes.
          </p>
        </div>

        {/* 2. Post-Arrival / Transit Asymmetric (default 2h back / 8h forward) */}
        <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-3.5 space-y-2">
          <div className="text-xs font-bold font-mono text-zinc-200">
            Post-Arrival / Transit Window
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div>
              <span className="text-[10px] text-zinc-500 block mb-0.5">Look Back (hrs)</span>
              <input
                type="number"
                min={0.5}
                max={48}
                step={0.5}
                value={calcGpsSettings.postArrivalBackHours ?? 2}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onUpdateCalcGps({
                      postArrivalBackHours: Math.max(0.5, Math.min(48, v)),
                    });
                  }
                }}
                className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-amber-300 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <span className="text-[10px] text-zinc-500 block mb-0.5">Look Forward (hrs)</span>
              <input
                type="number"
                min={0.5}
                max={72}
                step={0.5}
                value={calcGpsSettings.postArrivalForwardHours ?? 8}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onUpdateCalcGps({
                      postArrivalForwardHours: Math.max(0.5, Math.min(72, v)),
                    });
                  }
                }}
                className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-amber-300 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>
          <p className="text-[10.5px] text-zinc-400 leading-relaxed">
            Default <span className="font-mono text-zinc-200">2h back / 8h forward</span>. Anchors
            clips filmed shortly after arriving at a destination before GPS locks.
          </p>
        </div>

        {/* 3. Pre-Departure / End-of-Trip Asymmetric (default 8h back / 2h forward) */}
        <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-3.5 space-y-2">
          <div className="text-xs font-bold font-mono text-zinc-200">
            Pre-Departure / End-of-Trip
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div>
              <span className="text-[10px] text-zinc-500 block mb-0.5">Look Back (hrs)</span>
              <input
                type="number"
                min={0.5}
                max={72}
                step={0.5}
                value={calcGpsSettings.preDepartureBackHours ?? 8}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onUpdateCalcGps({
                      preDepartureBackHours: Math.max(0.5, Math.min(72, v)),
                    });
                  }
                }}
                className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-amber-300 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <span className="text-[10px] text-zinc-500 block mb-0.5">Look Forward (hrs)</span>
              <input
                type="number"
                min={0.5}
                max={48}
                step={0.5}
                value={calcGpsSettings.preDepartureForwardHours ?? 2}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onUpdateCalcGps({
                      preDepartureForwardHours: Math.max(0.5, Math.min(48, v)),
                    });
                  }
                }}
                className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-amber-300 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>
          <p className="text-[10.5px] text-zinc-400 leading-relaxed">
            Default <span className="font-mono text-zinc-200">8h back / 2h forward</span>. Reaches back
            to the stay's last geotagged point near trip end without spilling forward.
          </p>
        </div>

        {/* 4. Max Speed Gate & Close-Only Interpolation */}
        <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold font-mono text-zinc-200">
              Max Speed Gate
            </label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                max={5000}
                step={50}
                value={calcGpsSettings.maxSpeedKmh ?? 900}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    onUpdateCalcGps({ maxSpeedKmh: Math.max(0, Math.min(5000, v)) });
                  }
                }}
                className="w-16 bg-zinc-900 border border-zinc-700 rounded px-2 py-0.5 text-xs font-mono text-amber-300 text-right focus:outline-none focus:border-amber-500"
              />
              <span className="text-[10.5px] font-mono text-zinc-400">km/h</span>
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/80 text-[11px] text-zinc-200 cursor-pointer">
            <span>Interpolate only when close</span>
            <input
              type="checkbox"
              checked={Boolean(calcGpsSettings.interpolateOnlyWhenClose)}
              onChange={(e) =>
                onUpdateCalcGps({ interpolateOnlyWhenClose: e.target.checked })
              }
              className="accent-amber-500 cursor-pointer"
            />
          </label>

          {calcGpsSettings.interpolateOnlyWhenClose && (
            <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
              <span className="text-zinc-400">Max donor separation:</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0.1}
                  max={500}
                  step={1}
                  value={calcGpsSettings.closeMaxDistanceKm ?? 15}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) {
                      onUpdateCalcGps({
                        closeMaxDistanceKm: Math.max(0.1, Math.min(500, v)),
                      });
                    }
                  }}
                  className="w-16 bg-zinc-900 border border-zinc-700 rounded px-2 py-0.5 text-amber-300 text-right outline-none"
                />
                <span className="text-zinc-400">km</span>
              </div>
            </div>
          )}

          <p className="text-[10.5px] text-zinc-400 leading-relaxed">
            Blocks implausible jumps between geotagged clips (`0` disables speed gating).
          </p>
        </div>

        {/* 5. Global Fallback Time Cap */}
        <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold font-mono text-zinc-200">
              Fallback Horizon Cap
            </label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0.25}
                max={168}
                step={0.5}
                value={calcGpsSettings.maxHours}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    onUpdateCalcGps({ maxHours: Math.max(0.25, Math.min(168, v)) });
                  }
                }}
                className="w-16 bg-zinc-900 border border-zinc-700 rounded px-2 py-0.5 text-xs font-mono text-amber-300 text-right focus:outline-none focus:border-amber-500"
              />
              <span className="text-[11px] font-mono text-zinc-400">hrs</span>
            </div>
          </div>
          <input
            type="range"
            min={0.5}
            max={48}
            step={0.5}
            value={Math.min(48, calcGpsSettings.maxHours)}
            onChange={(e) =>
              onUpdateCalcGps({ maxHours: parseFloat(e.target.value) || 6 })
            }
            className="w-full accent-amber-500 cursor-pointer"
          />
          <p className="text-[10.5px] text-zinc-400 leading-relaxed">
            Hard search ceiling of ±<span className="font-mono text-zinc-200">{calcGpsSettings.maxHours}h</span>{" "}
            when no narrower symmetric/asymmetric donor matches first.
          </p>
        </div>

        {/* 6. Max Folder Steps Away */}
        <div className="bg-zinc-950/50 border border-zinc-800 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold font-mono text-zinc-200">
              Max Folder Steps
            </label>
            <span className="text-xs font-mono text-amber-300 font-bold">
              {calcGpsSettings.maxFolderSteps}{" "}
              {calcGpsSettings.maxFolderSteps === 1 ? "Step" : "Steps"}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {[0, 1, 2, 3, 4, 5].map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => onUpdateCalcGps({ maxFolderSteps: step })}
                className={`flex-1 py-1 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                  calcGpsSettings.maxFolderSteps === step
                    ? "bg-amber-600/30 border-amber-500 text-amber-200"
                    : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                }`}
              >
                {step}
              </button>
            ))}
          </div>
          <div className="text-[10px] text-zinc-400 leading-snug space-y-0.5 font-mono">
            <div><strong className="text-zinc-200">0:</strong> Same folder only</div>
            <div><strong className="text-zinc-200">1:</strong> c:\Hawaii\iphone3gs ↔ c:\Hawaii\</div>
            <div><strong className="text-zinc-200">2:</strong> c:\Hawaii\iphone3gs ↔ c:\Hawaii\iphone6s</div>
          </div>
        </div>
      </div>

      {/* Hints / Warnings / Recommendations */}
      <div className="space-y-1.5">
        {recommendations.map((rec, idx) => (
          <div
            key={idx}
            className={`flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] border ${
              rec.level === "warn"
                ? "bg-amber-950/35 border-amber-700/50 text-amber-200"
                : "bg-zinc-950/60 border-zinc-800 text-zinc-300"
            }`}
          >
            {rec.level === "warn" ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
            )}
            <span className="leading-snug">{rec.text}</span>
          </div>
        ))}
      </div>

      {/* Re-run GPS Inference + ExifTool Write-Back Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 pt-1">
        {/* Off-Main-Thread Batch Re-Run Inference */}
        <div className="bg-zinc-950/55 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold font-mono text-zinc-200 flex items-center gap-1.5">
              <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${rerunning ? "animate-spin" : ""}`} />
              <span>Re-run GPS Inference</span>
            </div>
            <span className="text-[10px] font-mono text-zinc-400">
              Runs off main thread · Pauses thumb queues
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={rerunScope}
              onChange={(e) => setRerunScope(e.target.value as "current" | "all")}
              disabled={rerunning}
              className="bg-zinc-900 border border-zinc-700 text-zinc-100 rounded-lg px-2.5 py-1.5 text-xs outline-none cursor-pointer"
            >
              <option value="current">
                Current Album / Selection ({activeAlbum?.name || (allVideos.length > 0 ? `${allVideos.length.toLocaleString()} items` : "Active")})
              </option>
              <option value="all">
                All Albums ({localAlbums.length})
              </option>
            </select>

            {rerunScope === "current" && localAlbums.length > 1 && (
              <select
                value={selectedAlbumId}
                onChange={(e) => setSelectedAlbumId(e.target.value)}
                disabled={rerunning}
                className="flex-1 min-w-[140px] bg-zinc-900 border border-zinc-700 text-zinc-200 rounded-lg px-2.5 py-1.5 text-xs outline-none cursor-pointer truncate"
              >
                {localAlbums.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => void handleRerunInference()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                rerunning
                  ? "bg-rose-600 hover:bg-rose-500 text-white"
                  : "bg-sky-600 hover:bg-sky-500 text-white"
              }`}
            >
              {rerunning ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Cancel Pass</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-run Inference</span>
                </>
              )}
            </button>
            {isLlmConnected && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setAiReviewAutoRun(true);
                    setAiReviewOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors bg-cyan-600 hover:bg-cyan-500 text-white"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Calculate GPS with AI</span>
                </button>
                {aiSavedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAiReviewAutoRun(false);
                      setAiReviewOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono cursor-pointer transition-colors bg-zinc-900 hover:bg-zinc-800 border border-cyan-600/50 text-cyan-200"
                  >
                    <span>Review Calculated GPS ({aiSavedCount})</span>
                  </button>
                )}
              </>
            )}
          </div>

          {rerunProgress && (
            <div className="text-[11px] font-mono text-sky-300 bg-sky-950/35 border border-sky-800/50 rounded-lg px-2.5 py-1.5">
              {rerunProgress.label}
            </div>
          )}
        </div>

        {/* ExifTool Opt-In Write-Back Settings */}
        <div className="bg-zinc-950/55 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold font-mono text-zinc-200 flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-indigo-400" />
              <span>ExifTool Metadata Write-Back</span>
            </div>
            {isDesktop ? (
              <div className="flex items-center gap-1.5">
                {exifStatus && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                      exifStatus.available
                        ? "bg-emerald-950/60 border-emerald-700/50 text-emerald-300"
                        : "bg-amber-950/60 border-amber-700/50 text-amber-300"
                    }`}
                  >
                    {exifStatus.available
                      ? `Ready (v${exifStatus.version || "detected"})`
                      : "ExifTool missing"}
                  </span>
                )}
                <button
                  type="button"
                  onClick={refreshExifStatus}
                  disabled={checkingExif}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10.5px] font-mono cursor-pointer disabled:opacity-50"
                >
                  {checkingExif ? "..." : "Re-check"}
                </button>
              </div>
            ) : (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-zinc-900 border-zinc-700 text-zinc-400">
                Desktop App Only
              </span>
            )}
          </div>

          <label className="flex items-center justify-between gap-2 text-xs text-zinc-200 cursor-pointer">
            <span>Keep <code className="text-indigo-300 font-mono">_original</code> backup files on write</span>
            <input
              type="checkbox"
              checked={keepBackup}
              onChange={(e) => {
                const next = e.target.checked;
                setKeepBackup(next);
                setKeepOriginalBackupSetting(next);
              }}
              className="accent-indigo-500 cursor-pointer"
            />
          </label>

          {exifStatus && !exifStatus.available && (
            <div className="flex items-center justify-between gap-2 bg-amber-950/30 border border-amber-800/50 rounded-lg px-2.5 py-1.5 text-[10.5px] font-mono text-amber-200">
              <span className="truncate" title={exifStatus.installHint}>
                Expected binary: {exifStatus.expectedSidecarPath}
              </span>
              <button
                type="button"
                onClick={() => {
                  void safeCopyToClipboard(exifStatus.expectedSidecarPath);
                  setCopiedHint(true);
                  window.setTimeout(() => setCopiedHint(false), 1500);
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-900/60 hover:bg-amber-800/80 text-amber-100 shrink-0 cursor-pointer"
              >
                {copiedHint ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedHint ? "Copied" : "Copy Path"}</span>
              </button>
            </div>
          )}

          <p className="text-[10.5px] text-zinc-400 leading-relaxed">
            Writes verified GPS tags to <span className="font-mono text-zinc-200">.mp4/.mov</span>{" "}
            (QuickTime/Keys) and <span className="font-mono text-zinc-200">.jpg/.heic/.png/.dng</span>{" "}
            (EXIF/XMP). Safely skips read-only containers (
            <span className="font-mono text-zinc-300">.mkv/.webm/.avi</span>).
          </p>
        </div>
      </div>
      <AiGpsReviewModal
        isOpen={aiReviewOpen}
        onClose={() => setAiReviewOpen(false)}
        videos={allVideos}
        albumId={selectedAlbumId || activeAlbum?.id}
        albumName={activeAlbum?.name || (activeAlbumName !== "None" ? activeAlbumName : undefined)}
        autoRunOnOpen={aiReviewAutoRun}
        onApplied={() => setAiSavedCount(getAiGpsCount())}
      />
    </div>
  );
};
