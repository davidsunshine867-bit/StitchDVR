import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Crosshair,
  HardDrive,
  Loader2,
  MapPin,
  RotateCcw,
  Save,
  Search,
  X,
} from "lucide-react";
import { VideoFile } from "../types";
import { GpsCoordinates, reverseGeocodeCoords } from "../gpsUtils";
import {
  CachedCityRegionMatch,
  getManualGpsOverride,
  revertManualGpsOverride,
  saveManualGpsOverride,
  searchCityRegionCached,
} from "../gpsManualStore";
import {
  ExifToolSidecarStatus,
  checkExifToolSidecar,
  getKeepOriginalBackupSetting,
  setKeepOriginalBackupSetting,
  writeGpsMetadataBatch,
} from "../exiftoolService";
import { isTauriDesktop } from "../platformFs";
import { showAppToast } from "../toastUtils";

interface MapLocationPickerPanelProps {
  targets: VideoFile[];
  clusterTargets?: VideoFile[];
  applyToCluster: boolean;
  onApplyToClusterChange: (val: boolean) => void;
  coords: GpsCoordinates;
  altInput: string;
  onCoordsChange: (coords: GpsCoordinates) => void;
  onAltInputChange: (alt: string) => void;
  onFlyToCoords: (coords: GpsCoordinates, zoom?: number) => void;
  onSaved: () => void;
  onClose: () => void;
}

export const MapLocationPickerPanel: React.FC<MapLocationPickerPanelProps> = ({
  targets,
  clusterTargets = [],
  applyToCluster,
  onApplyToClusterChange,
  coords,
  altInput,
  onCoordsChange,
  onAltInputChange,
  onFlyToCoords,
  onSaved,
  onClose,
}) => {
  const effectiveTargets =
    applyToCluster && clusterTargets.length > 1 ? clusterTargets : targets;
  const primaryVideo = effectiveTargets[0] || targets[0] || null;
  const existingManual = primaryVideo ? getManualGpsOverride(primaryVideo) : null;
  const hasSavedPin = effectiveTargets.some((v) => getManualGpsOverride(v));

  const [latText, setLatText] = useState<string>(() => coords.lat.toFixed(6));
  const [lngText, setLngText] = useState<string>(() => coords.lng.toFixed(6));
  const [citySearch, setCitySearch] = useState("");
  const [cityResults, setCityResults] = useState<CachedCityRegionMatch[]>([]);
  const [searchingCities, setSearchingCities] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [writingExif, setWritingExif] = useState(false);
  const [keepBackup, setKeepBackup] = useState<boolean>(() =>
    getKeepOriginalBackupSetting(),
  );
  const [exifStatus, setExifStatus] = useState<ExifToolSidecarStatus | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    kind: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const isSaved = statusBanner?.kind === "success";

  const searchTimerRef = useRef<number | null>(null);
  const isDesktop = isTauriDesktop();

  // Keep numeric text fields in sync when user clicks or drags on canvas
  useEffect(() => {
    setLatText(coords.lat.toFixed(6));
    setLngText(coords.lng.toFixed(6));
    setStatusBanner(null);
  }, [coords.lat, coords.lng]);

  // Check ExifTool sidecar availability cleanly once on desktop
  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void checkExifToolSidecar().then((st) => {
      if (active) setExifStatus(st);
    });
    return () => {
      active = false;
    };
  }, [isDesktop]);

  // Debounced, cached City / Province / Region search (zero API quota usage)
  useEffect(() => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    const q = citySearch.trim();
    if (!q) {
      setCityResults([]);
      setSearchingCities(false);
      return;
    }
    setSearchingCities(true);
    searchTimerRef.current = window.setTimeout(() => {
      searchTimerRef.current = null;
      void searchCityRegionCached(q, 10)
        .then((hits) => {
          setCityResults(hits);
        })
        .catch(() => setCityResults([]))
        .finally(() => setSearchingCities(false));
    }, 180);
    return () => {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
    };
  }, [citySearch]);

  const previewGeo = useMemo(() => reverseGeocodeCoords(coords), [coords.lat, coords.lng]);

  const commitNumericInputs = () => {
    const parsedLat = parseFloat(latText);
    const parsedLng = parseFloat(lngText);
    if (
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng) &&
      parsedLat >= -90 &&
      parsedLat <= 90 &&
      parsedLng >= -180 &&
      parsedLng <= 180
    ) {
      const next = { lat: parsedLat, lng: parsedLng };
      onCoordsChange(next);
      onFlyToCoords(next);
    }
  };

  const parsedAlt = useMemo(() => {
    const trimmed = altInput.trim();
    if (!trimmed) return null;
    const n = parseFloat(trimmed);
    return Number.isFinite(n) && n >= -1000 && n <= 100000 ? n : null;
  }, [altInput]);

  const handleSaveOverride = async (): Promise<boolean> => {
    if (effectiveTargets.length === 0 || saving) return false;
    setSaving(true);
    setStatusBanner(null);
    try {
      const label = previewGeo.label || null;
      await saveManualGpsOverride(
        effectiveTargets,
        { lat: coords.lat, lng: coords.lng, alt: parsedAlt },
        label,
      );
      setStatusBanner({
        kind: "success",
        text: `Saved manual pin (${effectiveTargets.length} item${effectiveTargets.length === 1 ? "" : "s"}, confidence 1.0)`,
      });
      showAppToast({
        variant: "success",
        title: "Manual GPS Saved",
        message: `${effectiveTargets.length} file${effectiveTargets.length === 1 ? "" : "s"} pinned to ${label || `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`}`,
      });
      onSaved();
      return true;
    } catch (err: any) {
      setStatusBanner({
        kind: "error",
        text: err?.message || "Failed saving manual GPS override",
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleRevert = async () => {
    if (effectiveTargets.length === 0 || reverting) return;
    setReverting(true);
    setStatusBanner(null);
    try {
      await revertManualGpsOverride(effectiveTargets);
      setStatusBanner({
        kind: "info",
        text: `Reverted manual GPS for ${effectiveTargets.length} item${effectiveTargets.length === 1 ? "" : "s"}. Re-inference / original coordinates restored.`,
      });
      showAppToast({
        variant: "info",
        title: "Manual GPS Reverted",
        message: `Restored auto-inferred or original coordinates for ${effectiveTargets.length} item${effectiveTargets.length === 1 ? "" : "s"}.`,
      });
      onSaved();
    } catch (err: any) {
      setStatusBanner({
        kind: "error",
        text: err?.message || "Failed reverting GPS override",
      });
    } finally {
      setReverting(false);
    }
  };

  const handleWriteToFiles = async () => {
    if (effectiveTargets.length === 0 || writingExif) return;
    setWritingExif(true);
    setStatusBanner(null);
    try {
      await saveManualGpsOverride(
        effectiveTargets,
        { lat: coords.lat, lng: coords.lng, alt: parsedAlt },
        previewGeo.label || null,
      );
      const res = await writeGpsMetadataBatch(
        effectiveTargets.map((video) => ({
          video,
          lat: coords.lat,
          lng: coords.lng,
          alt: parsedAlt,
        })),
        keepBackup,
      );
      const kind =
        res.failed > 0 && res.written === 0
          ? "error"
          : res.verifiedCount > 0
            ? "success"
            : "info";
      setStatusBanner({
        kind,
        text: res.message,
      });
      showAppToast({
        variant: kind,
        title: "ExifTool Write-Back",
        message: res.message,
      });
      onSaved();
    } catch (err: any) {
      const msg = err?.message || String(err);
      setStatusBanner({ kind: "error", text: msg });
      showAppToast({
        variant: "error",
        title: "ExifTool Write Error",
        message: msg,
      });
    } finally {
      setWritingExif(false);
    }
  };

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="absolute top-3 right-3 z-30 w-[345px] max-w-[calc(100%-24px)] max-h-[calc(100%-24px)] overflow-y-auto rounded-xl bg-zinc-950/95 border border-sky-500/60 shadow-2xl backdrop-blur-md p-3 text-zinc-100 space-y-2.5"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-zinc-800 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
            <Crosshair className="w-3.5 h-3.5 shrink-0" />
            <span>Pick / Move GPS Pin</span>
            {existingManual && (
              <span className="px-1.5 py-0.5 rounded bg-sky-950 border border-sky-700/60 text-[9.5px] font-mono text-sky-200">
                MANUAL 1.0
              </span>
            )}
          </div>
          <div className="text-[11px] text-zinc-300 truncate mt-0.5" title={primaryVideo?.name || ""}>
            {effectiveTargets.length === 1
              ? primaryVideo?.name || "Selected item"
              : `${effectiveTargets.length.toLocaleString()} selected items`}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer shrink-0"
          title="Exit Location Picker mode"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Multi-item pin toggle */}
      {clusterTargets.length > 1 && (
        <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-zinc-900/90 border border-zinc-800 text-[11px] cursor-pointer">
          <span className="text-zinc-300">
            Apply to all {clusterTargets.length.toLocaleString()} items at pin
          </span>
          <input
            type="checkbox"
            checked={applyToCluster}
            onChange={(e) => onApplyToClusterChange(e.target.checked)}
            className="accent-sky-500 cursor-pointer"
          />
        </label>
      )}

      {/* Cached City / Province / Region Search */}
      <div className="space-y-1 relative">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-sky-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={citySearch}
            onChange={(e) => setCitySearch(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && cityResults.length > 0) {
                e.preventDefault();
                const hit = cityResults[0];
                const next = { lat: hit.lat, lng: hit.lng };
                onCoordsChange(next);
                onFlyToCoords(next, hit.zoom);
                setCityResults([]);
              }
            }}
            placeholder="Search city / province / region (cached)..."
            className="w-full bg-zinc-900 border border-zinc-700 focus:border-sky-500 rounded-lg pl-8 pr-7 py-1.5 text-[11.5px] text-white placeholder-zinc-500 outline-none"
          />
          {searchingCities && (
            <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin absolute right-2 top-1/2 -translate-y-1/2" />
          )}
          {!searchingCities && citySearch && (
            <button
              type="button"
              onClick={() => {
                setCitySearch("");
                setCityResults([]);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {cityResults.length > 0 && (
          <div className="max-h-40 overflow-y-auto rounded-lg bg-zinc-900 border border-zinc-700 divide-y divide-zinc-800/80 shadow-xl">
            {cityResults.map((hit) => (
              <button
                key={hit.id}
                type="button"
                onClick={() => {
                  const next = { lat: hit.lat, lng: hit.lng };
                  onCoordsChange(next);
                  onFlyToCoords(next, hit.zoom);
                  setCitySearch(`${hit.name}${hit.subLabel ? `, ${hit.subLabel}` : ""}`);
                  setCityResults([]);
                }}
                className="w-full text-left px-2.5 py-1.5 hover:bg-sky-950/60 transition-colors cursor-pointer flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[11.5px] font-medium text-white truncate">
                    {hit.name}
                  </div>
                  {hit.subLabel && (
                    <div className="text-[10px] text-zinc-400 truncate">
                      {hit.subLabel}
                    </div>
                  )}
                </div>
                <span className="text-[9.5px] font-mono text-sky-300 shrink-0 uppercase">
                  {hit.kind}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Pin Preview */}
      <div className="rounded-lg bg-zinc-900/75 border border-zinc-800 px-2.5 py-2 space-y-2">
        <div className="flex items-start gap-1.5 text-[11px] text-emerald-300">
          <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-400" />
          <div className="min-w-0 flex-1">
            <div className="font-medium break-words">
              {previewGeo.label || "Custom Map Coordinates"}
            </div>
            <div className="text-[10px] text-zinc-400 mt-0.5">
              Click anywhere on map or drag the blue crosshair pin
            </div>
          </div>
        </div>

        {/* Lat / Lon / Alt numeric editors */}
        <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono">
          <div>
            <label className="block text-[9.5px] text-zinc-500 uppercase mb-0.5">
              Latitude
            </label>
            <input
              type="text"
              value={latText}
              onChange={(e) => setLatText(e.target.value)}
              onBlur={commitNumericInputs}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") commitNumericInputs();
              }}
              className="w-full bg-zinc-950 border border-zinc-700 focus:border-sky-500 rounded px-1.5 py-1 text-zinc-100 outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[9.5px] text-zinc-500 uppercase mb-0.5">
              Longitude
            </label>
            <input
              type="text"
              value={lngText}
              onChange={(e) => setLngText(e.target.value)}
              onBlur={commitNumericInputs}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") commitNumericInputs();
              }}
              className="w-full bg-zinc-950 border border-zinc-700 focus:border-sky-500 rounded px-1.5 py-1 text-zinc-100 outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[9.5px] text-zinc-500 uppercase mb-0.5">
              Alt (m)
            </label>
            <input
              type="text"
              value={altInput}
              placeholder="opt."
              onChange={(e) => onAltInputChange(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              className="w-full bg-zinc-950 border border-zinc-700 focus:border-sky-500 rounded px-1.5 py-1 text-zinc-100 outline-none tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* Save / Revert Override Actions */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={saving || effectiveTargets.length === 0}
          onClick={() => void handleSaveOverride()}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11.5px] font-semibold cursor-pointer transition-colors"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>{saving ? "Saving..." : "Save Pin Override"}</span>
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-[11.5px] font-semibold cursor-pointer transition-colors"
          title={isSaved ? "Close this panel" : "Close without saving the pin"}
        >
          <X className="w-3.5 h-3.5" />
          <span>{isSaved ? "Close" : "Cancel"}</span>
        </button>
      </div>
      {hasSavedPin && (
        <button
          type="button"
          disabled={reverting}
          onClick={() => void handleRevert()}
          className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
          title="Go back to the original or auto-inferred GPS"
        >
          {reverting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RotateCcw className="w-3.5 h-3.5" />
          )}
          <span>Remove Saved Pin</span>
        </button>
      )}

      {/* Opt-In File Metadata Write-Back (ExifTool) */}
      <div className="rounded-lg bg-zinc-900/60 border border-zinc-800/90 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10.5px] font-mono font-semibold text-indigo-300">
            <HardDrive className="w-3.5 h-3.5" />
            <span>Write GPS to File (ExifTool)</span>
          </div>
          {isDesktop && exifStatus && (
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                exifStatus.available
                  ? "bg-emerald-950/70 border-emerald-700/50 text-emerald-300"
                  : "bg-amber-950/70 border-amber-700/50 text-amber-300"
              }`}
            >
              {exifStatus.available
                ? `v${exifStatus.version || "ready"}`
                : "ExifTool missing"}
            </span>
          )}
        </div>

        <label className="flex items-center justify-between gap-2 text-[10.5px] text-zinc-300 cursor-pointer">
          <span>Keep _original backup file</span>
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

        {isDesktop && exifStatus && !exifStatus.available && (
          <div className="text-[10px] font-mono text-amber-300/90 bg-amber-950/30 border border-amber-800/50 rounded p-1.5 leading-snug break-all">
            {exifStatus.installHint}
          </div>
        )}

        <button
          type="button"
          disabled={!isDesktop || writingExif || effectiveTargets.length === 0}
          onClick={() => void handleWriteToFiles()}
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600/85 hover:bg-indigo-500 disabled:opacity-45 text-white text-[11px] font-semibold cursor-pointer transition-colors"
          title={
            isDesktop
              ? "Opt-in: write coordinates to EXIF/QuickTime tags via ExifTool and verify"
              : "ExifTool metadata write-back requires StitchDVR Desktop"
          }
        >
          {writingExif ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          )}
          <span>
            {writingExif
              ? "Writing & Verifying Tags..."
              : `Write Tags (${effectiveTargets.length} file${effectiveTargets.length === 1 ? "" : "s"})`}
          </span>
        </button>
      </div>

      {statusBanner && (
        <div
          className={`text-[10.5px] font-mono rounded-lg px-2.5 py-1.5 border leading-snug break-words ${
            statusBanner.kind === "success"
              ? "bg-emerald-950/50 border-emerald-700/60 text-emerald-200"
              : statusBanner.kind === "error"
                ? "bg-rose-950/50 border-rose-700/60 text-rose-200"
                : "bg-sky-950/50 border-sky-700/60 text-sky-200"
          }`}
        >
          {statusBanner.text}
        </div>
      )}
    </div>
  );
};
