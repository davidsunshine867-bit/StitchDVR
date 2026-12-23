import React, { useMemo, useState, useEffect, useCallback, useRef } from "react";
import {
  MapPin,
  Copy,
  Check,
  ExternalLink,
  Play,
  Maximize2,
  Search,
  Waves,
  Video as VideoIcon,
  Image as ImageIcon,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Globe,
  Compass,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import { VideoFile } from "../types";
import {
  CalculatedGpsMatch,
  CalculatedGpsSettings,
  GpsCoordinates,
  ReverseGeocodeResult,
  computeCalculatedGpsLookup,
  formatGpsForGoogleMaps,
  formatTimeDeltaShort,
  getGoogleMapsSearchUrl,
  getItemFolderPath,
  reverseGeocodeCoords,
} from "../gpsUtils";
import {
  MEDIA_DETAILS_UPDATED_EVENT,
  getCachedMediaDetails,
  getEffectiveGpsCoords,
} from "../mediaDetailsCache";
import { isPhoto, thumbnailCache, safeLocalStorage } from "../utils";
import {
  OfflineCity,
  OfflineMapBundle,
  ensureOfflineCitiesLoaded,
  searchOfflineCities,
} from "../map/offlineMapData";
import OfflineVectorMapCanvas, {
  OfflineMapCameraTarget,
  OfflineMapFitTarget,
  OfflineMapLayerOptions,
  OfflineMapPinCluster,
  OfflineMapTheme,
} from "./OfflineVectorMapCanvas";

export interface PlottedMediaPoint {
  video: VideoFile;
  coords: GpsCoordinates;
  isCalculated: boolean;
  isPhotoItem: boolean;
  geo: ReverseGeocodeResult;
  locationLabel: string;
  folderPath: string;
  timestampMs: number;
  calcMatch?: CalculatedGpsMatch;
}

interface MarkerClusterGroup {
  key: string;
  coords: GpsCoordinates;
  items: PlottedMediaPoint[];
  hasReal: boolean;
  hasCalculated: boolean;
}

interface WorldMapViewProps {
  videos: VideoFile[];
  calculatedGpsSettings: CalculatedGpsSettings;
  focusedVideoId?: string | null;
  focusedCoords?: GpsCoordinates | null;
  focusRequestId?: number;
  onOpenInPlayer: (video: VideoFile) => void;
  onOpenCalculatedGpsSettings?: () => void;
  activeAlbumName?: string | null;
}

const THEME_STORAGE_KEY = "stitch_dvr_offline_map_theme";
const LAYERS_STORAGE_KEY = "stitch_dvr_offline_map_layers";

function loadSavedTheme(): OfflineMapTheme {
  const raw = safeLocalStorage.getItem(THEME_STORAGE_KEY);
  if (raw === "dark" || raw === "atlas" || raw === "blueprint") return raw;
  return "dark";
}

function loadSavedLayers(): OfflineMapLayerOptions {
  try {
    const raw = safeLocalStorage.getItem(LAYERS_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<OfflineMapLayerOptions>;
      return {
        showRoads: p.showRoads !== false,
        showUrban: p.showUrban !== false,
        showLabels: p.showLabels !== false,
        showGrid: p.showGrid !== false,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { showRoads: true, showUrban: true, showLabels: true, showGrid: true };
}

const WorldMapView: React.FC<WorldMapViewProps> = ({
  videos,
  calculatedGpsSettings,
  focusedVideoId,
  focusedCoords,
  focusRequestId = 0,
  onOpenInPlayer,
  onOpenCalculatedGpsSettings,
  activeAlbumName,
}) => {
  const [detailsTick, setDetailsTick] = useState(0);
  const [citiesVersion, setCitiesVersion] = useState(0);
  const [sourceFilter, setSourceFilter] = useState<"all" | "real" | "calculated">("all");
  const [mediaFilter, setMediaFilter] = useState<"all" | "video" | "photo">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [mapTheme, setMapTheme] = useState<OfflineMapTheme>(loadSavedTheme);
  const [layerOptions, setLayerOptions] = useState<OfflineMapLayerOptions>(loadSavedLayers);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [selectedClusterKey, setSelectedClusterKey] = useState<string | null>(null);
  const [clusterItemIndex, setClusterItemIndex] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<OfflineMapCameraTarget | null>(null);
  const [fitTarget, setFitTarget] = useState<OfflineMapFitTarget | null>(null);
  const [cityCount, setCityCount] = useState(0);
  const cameraSeqRef = useRef(0);
  const fitSeqRef = useRef(0);

  useEffect(() => {
    const onDetails = () => setDetailsTick((t) => t + 1);
    window.addEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetails);
    return () => window.removeEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetails);
  }, []);

  useEffect(() => {
    let active = true;
    ensureOfflineCitiesLoaded().then((list) => {
      if (active && list.length > 0) {
        setCityCount(list.length);
        setCitiesVersion((v) => v + 1);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    safeLocalStorage.setItem(THEME_STORAGE_KEY, mapTheme);
  }, [mapTheme]);

  useEffect(() => {
    safeLocalStorage.setItem(LAYERS_STORAGE_KEY, JSON.stringify(layerOptions));
  }, [layerOptions]);

  const handleBundleStatus = useCallback((bundle: OfflineMapBundle) => {
    if (bundle.cities.length > 0) {
      setCityCount((prev) => {
        if (prev !== bundle.cities.length) {
          setCitiesVersion((v) => v + 1);
          return bundle.cities.length;
        }
        return prev;
      });
    }
  }, []);

  // Build real + calculated GPS plotted points (recomputes once offline 7,342-city DB loads)
  const { allPoints, realCount, calcCount, missingCount } = useMemo(() => {
    void detailsTick;
    void citiesVersion;
    const realPoints: PlottedMediaPoint[] = [];
    const realMap: Record<string, GpsCoordinates | null> = {};

    for (const v of videos) {
      const det = getCachedMediaDetails(v);
      const coords = getEffectiveGpsCoords(v, det);
      realMap[v.id] = coords;
      if (coords) {
        const geo = reverseGeocodeCoords(coords);
        const locationLabel =
          (geo.isOcean ? geo.label : v.locationName?.trim() || geo.label) ||
          formatGpsForGoogleMaps(coords) ||
          "";
        realPoints.push({
          video: v,
          coords,
          isCalculated: false,
          isPhotoItem: isPhoto(v.file || v.name),
          geo,
          locationLabel,
          folderPath: getItemFolderPath(v),
          timestampMs: v.startTime > 0 ? v.startTime : v.lastModified || 0,
        });
      }
    }

    const calcPoints: PlottedMediaPoint[] = [];
    if (calculatedGpsSettings.enabled && realPoints.length > 0) {
      const calcLookup = computeCalculatedGpsLookup(
        videos,
        calculatedGpsSettings,
        (item) => realMap[item.id] || null,
      );
      for (const v of videos) {
        if (realMap[v.id]) continue;
        const match = calcLookup[v.id];
        if (!match) continue;
        calcPoints.push({
          video: v,
          coords: match.coords,
          isCalculated: true,
          isPhotoItem: isPhoto(v.file || v.name),
          geo: match.geo,
          locationLabel: match.locationLabel,
          folderPath: getItemFolderPath(v),
          timestampMs: v.startTime > 0 ? v.startTime : v.lastModified || 0,
          calcMatch: match,
        });
      }
    }

    const combined = [...realPoints, ...calcPoints].sort(
      (a, b) => a.timestampMs - b.timestampMs,
    );
    return {
      allPoints: combined,
      realCount: realPoints.length,
      calcCount: calcPoints.length,
      missingCount: Math.max(0, videos.length - combined.length),
    };
  }, [videos, calculatedGpsSettings, detailsTick, citiesVersion]);

  // Apply user filters
  const filteredPoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPoints.filter((pt) => {
      if (sourceFilter === "real" && pt.isCalculated) return false;
      if (sourceFilter === "calculated" && !pt.isCalculated) return false;
      if (mediaFilter === "video" && pt.isPhotoItem) return false;
      if (mediaFilter === "photo" && !pt.isPhotoItem) return false;
      if (q) {
        const hay = `${pt.video.name} ${pt.locationLabel} ${pt.folderPath} ${pt.geo.oceanName || ""} ${pt.geo.nearestCity || ""} ${pt.calcMatch?.sourceVideoName || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allPoints, sourceFilter, mediaFilter, searchQuery]);

  // Instant offline city search matches for jumping anywhere in the world
  const cityMatches = useMemo<OfflineCity[]>(() => {
    void citiesVersion;
    const q = searchQuery.trim();
    if (q.length < 2) return [];
    return searchOfflineCities(q, 6);
  }, [searchQuery, citiesVersion]);

  // Group identical/near-identical coords (~1m) so pins never hide each other
  const clusters = useMemo<MarkerClusterGroup[]>(() => {
    const groups: Record<string, MarkerClusterGroup> = {};
    for (const pt of filteredPoints) {
      const key = `${pt.coords.lat.toFixed(5)},${pt.coords.lng.toFixed(5)}`;
      if (!groups[key]) {
        groups[key] = {
          key,
          coords: pt.coords,
          items: [],
          hasReal: false,
          hasCalculated: false,
        };
      }
      groups[key].items.push(pt);
      if (pt.isCalculated) groups[key].hasCalculated = true;
      else groups[key].hasReal = true;
    }
    return Object.values(groups);
  }, [filteredPoints]);

  const canvasClusters = useMemo<OfflineMapPinCluster[]>(() => {
    return clusters.map((c) => {
      const first = c.items[0];
      return {
        key: c.key,
        coords: c.coords,
        itemCount: c.items.length,
        hasReal: c.hasReal,
        hasCalculated: c.hasCalculated,
        isOcean: Boolean(first?.geo.isOcean),
        primaryLabel: first?.video.name || "Location",
        primarySubLabel:
          first?.locationLabel || formatGpsForGoogleMaps(c.coords) || "",
      };
    });
  }, [clusters]);

  const selectedCluster = useMemo(
    () => clusters.find((c) => c.key === selectedClusterKey) || null,
    [clusters, selectedClusterKey],
  );

  const selectedPoint = useMemo(() => {
    if (!selectedCluster || selectedCluster.items.length === 0) return null;
    const idx = Math.max(0, Math.min(clusterItemIndex, selectedCluster.items.length - 1));
    return selectedCluster.items[idx];
  }, [selectedCluster, clusterItemIndex]);

  const flyTo = useCallback((coords: GpsCoordinates, zoom?: number) => {
    cameraSeqRef.current += 1;
    setCameraTarget({ coords, zoom, seq: cameraSeqRef.current });
  }, []);

  const fitAllPoints = useCallback(() => {
    if (clusters.length === 0) return;
    fitSeqRef.current += 1;
    setFitTarget({ points: clusters.map((c) => c.coords), seq: fitSeqRef.current });
  }, [clusters]);

  // Auto-select & fly to item when opened from Advanced Info / Media Info modal
  const lastHandledFocusRef = useRef<number>(0);
  useEffect(() => {
    if (!focusRequestId || focusRequestId === lastHandledFocusRef.current) return;
    lastHandledFocusRef.current = focusRequestId;

    if (focusedVideoId) {
      const found = allPoints.find((p) => p.video.id === focusedVideoId);
      if (found) {
        setSourceFilter("all");
        setMediaFilter("all");
        setSearchQuery("");
        const key = `${found.coords.lat.toFixed(5)},${found.coords.lng.toFixed(5)}`;
        setSelectedClusterKey(key);
        const clusterItems = allPoints.filter(
          (p) => `${p.coords.lat.toFixed(5)},${p.coords.lng.toFixed(5)}` === key,
        );
        const idx = clusterItems.findIndex((p) => p.video.id === focusedVideoId);
        setClusterItemIndex(idx >= 0 ? idx : 0);
        flyTo(found.coords, 11.5);
        return;
      }
    }
    if (focusedCoords) {
      flyTo(focusedCoords, 11.5);
    }
  }, [focusRequestId, focusedVideoId, focusedCoords, allPoints, flyTo]);

  // Auto-fit once points appear if no specific focus request is active
  const autoFittedOnceRef = useRef(false);
  useEffect(() => {
    if (!autoFittedOnceRef.current && clusters.length > 0 && !focusRequestId) {
      autoFittedOnceRef.current = true;
      fitAllPoints();
    }
  }, [clusters.length, focusRequestId, fitAllPoints]);

  const handleCopyCoords = useCallback((coords: GpsCoordinates, idKey: string) => {
    const str = formatGpsForGoogleMaps(coords);
    if (!str) return;
    navigator.clipboard?.writeText(str).catch(() => {});
    setCopiedId(idKey);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === idKey ? null : cur));
    }, 1800);
  }, []);

  const handleSelectPoint = useCallback(
    (pt: PlottedMediaPoint) => {
      const key = `${pt.coords.lat.toFixed(5)},${pt.coords.lng.toFixed(5)}`;
      const cluster = clusters.find((c) => c.key === key);
      setSelectedClusterKey(key);
      if (cluster) {
        const idx = cluster.items.findIndex((item) => item.video.id === pt.video.id);
        setClusterItemIndex(idx >= 0 ? idx : 0);
      } else {
        setClusterItemIndex(0);
      }
      flyTo(pt.coords, 11.5);
    },
    [clusters, flyTo],
  );

  const handleJumpToCity = useCallback(
    (city: OfflineCity) => {
      setSelectedClusterKey(null);
      const targetZoom = city.pop >= 2_000_000 ? 8.5 : city.pop >= 300_000 ? 9.5 : 10.5;
      flyTo({ lat: city.lat, lng: city.lng }, targetZoom);
    },
    [flyTo],
  );

  const toggleLayer = useCallback((key: keyof OfflineMapLayerOptions) => {
    setLayerOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 w-full bg-zinc-950 overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-zinc-900 border-b border-zinc-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((o) => !o)}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer transition-colors"
            title={sidebarOpen ? "Hide location list" : "Show location list"}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>
          <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-white tracking-wide truncate">
              Offline World Map{activeAlbumName ? ` — ${activeAlbumName}` : ""}
            </h2>
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-400">
              <span className="text-emerald-400">{realCount} Real GPS</span>
              <span aria-hidden="true">·</span>
              <span className={calculatedGpsSettings.enabled ? "text-amber-400" : "text-zinc-500"}>
                {calculatedGpsSettings.enabled ? `${calcCount} Calculated` : "Calculated Off"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-zinc-500">{missingCount} Unlocated</span>
              {cityCount > 0 && (
                <>
                  <span aria-hidden="true" className="hidden md:inline">·</span>
                  <span className="text-zinc-500 hidden md:inline">
                    {cityCount.toLocaleString()} cities built in
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Filters & Map Style Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                { id: "all", label: "All" },
                { id: "real", label: "Real" },
                { id: "calculated", label: "Calculated" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSourceFilter(opt.id)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  sourceFilter === opt.id
                    ? opt.id === "calculated"
                      ? "bg-amber-600/30 text-amber-200"
                      : opt.id === "real"
                        ? "bg-emerald-600/30 text-emerald-200"
                        : "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                { id: "all", label: "All Media" },
                { id: "video", label: "Videos" },
                { id: "photo", label: "Photos" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMediaFilter(opt.id)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  mediaFilter === opt.id
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                { id: "dark", label: "Dark" },
                { id: "atlas", label: "Atlas" },
                { id: "blueprint", label: "Blueprint" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMapTheme(opt.id)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  mapTheme === opt.id
                    ? "bg-blue-600/30 text-blue-200"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="hidden lg:flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[11px] font-medium">
            {(
              [
                { key: "showRoads", label: "Roads" },
                { key: "showUrban", label: "Cities" },
                { key: "showLabels", label: "Labels" },
                { key: "showGrid", label: "Grid" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => toggleLayer(opt.key)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  layerOptions[opt.key]
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
                title={`Toggle ${opt.label.toLowerCase()} layer`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={fitAllPoints}
            disabled={clusters.length === 0}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
            title="Fit all visible pins in view"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Fit All</span>
          </button>

          {onOpenCalculatedGpsSettings && (
            <button
              type="button"
              onClick={onOpenCalculatedGpsSettings}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
              title={`Calculated GPS: ${calculatedGpsSettings.enabled ? `ON (${calculatedGpsSettings.maxHours}h, ${calculatedGpsSettings.maxFolderSteps} step${calculatedGpsSettings.maxFolderSteps === 1 ? "" : "s"})` : "OFF"}`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">GPS Rules</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split Area */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Sidebar List + Offline City Jump */}
        {sidebarOpen && (
          <div className="w-72 sm:w-80 shrink-0 bg-zinc-900/95 border-r border-zinc-800 flex flex-col min-h-0">
            <div className="p-2.5 border-b border-zinc-800">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search media or jump to any city..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-blue-500/60"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-zinc-500">
                <span>
                  {filteredPoints.length} item{filteredPoints.length === 1 ? "" : "s"} ·{" "}
                  {clusters.length} pin{clusters.length === 1 ? "" : "s"}
                </span>
                <span className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    Real
                  </span>
                  <span className="inline-flex items-center gap-1 text-amber-400">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    Calc
                  </span>
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {/* Instant offline city matches for jumping straight to any global city */}
              {cityMatches.length > 0 && (
                <div className="pb-2 mb-2 border-b border-zinc-800/80 space-y-1">
                  <div className="px-1 text-[10px] font-medium text-zinc-400">
                    Jump to City
                  </div>
                  {cityMatches.map((city, idx) => (
                    <button
                      key={`${city.name}-${city.lng}-${city.lat}-${idx}`}
                      type="button"
                      onClick={() => handleJumpToCity(city)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg bg-zinc-950/70 hover:bg-blue-950/40 border border-zinc-800/80 hover:border-blue-500/40 transition-colors cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <MapPin className="w-3 h-3 text-blue-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-zinc-100 truncate">
                            {city.name}
                          </div>
                          <div className="text-[10px] text-zinc-500 truncate">
                            {city.state && city.state !== city.name
                              ? `${city.state}, ${city.country}`
                              : city.country}
                          </div>
                        </div>
                      </div>
                      <span className="text-[9.5px] font-mono text-zinc-500 shrink-0 tabular-nums">
                        {city.lat.toFixed(2)}, {city.lng.toFixed(2)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {filteredPoints.length === 0 ? (
                <div className="text-center py-8 px-4 text-xs text-zinc-500 space-y-2">
                  <Compass className="w-7 h-7 mx-auto text-zinc-600" />
                  <p className="font-medium text-zinc-400">No plotted media match.</p>
                  <p className="text-[11px] leading-relaxed">
                    {videos.length === 0
                      ? "Load an album with photos or videos to pin their GPS locations on the built-in world map, or search any city above to explore."
                      : !calculatedGpsSettings.enabled && realCount === 0
                        ? "No embedded GPS metadata was found in this album. Turn on Calculated GPS in Settings to estimate nearby items."
                        : realCount === 0
                          ? "No embedded GPS metadata was found in any file in this album."
                          : "Adjust the filters or search query above."}
                  </p>
                </div>
              ) : (
                filteredPoints.slice(0, 300).map((pt) => {
                  const isSelected = selectedPoint?.video.id === pt.video.id;
                  const coordText = formatGpsForGoogleMaps(pt.coords) || "";
                  return (
                    <button
                      key={pt.video.id}
                      type="button"
                      onClick={() => handleSelectPoint(pt)}
                      className={`w-full text-left p-2 rounded-xl border transition-colors cursor-pointer ${
                        isSelected
                          ? pt.isCalculated
                            ? "bg-amber-950/40 border-amber-500/60"
                            : "bg-emerald-950/40 border-emerald-500/60"
                          : "bg-zinc-950/70 border-zinc-800/80 hover:border-zinc-700 hover:bg-zinc-900"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {pt.isPhotoItem ? (
                            <ImageIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <VideoIcon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-zinc-100 truncate">
                            {pt.video.name}
                          </span>
                        </div>
                        <span
                          className={`text-[9.5px] font-mono font-semibold shrink-0 ${
                            pt.isCalculated ? "text-amber-400" : "text-emerald-400"
                          }`}
                        >
                          {pt.isCalculated ? "Calc" : "Real"}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center gap-1 text-[10.5px] text-zinc-300 min-w-0">
                        {pt.geo.isOcean ? (
                          <Waves className="w-3 h-3 text-cyan-400 shrink-0" />
                        ) : (
                          <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                        )}
                        <span className="truncate">{pt.locationLabel || coordText}</span>
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[9.5px] font-mono text-zinc-500">
                        <span className="truncate tabular-nums">{coordText}</span>
                        {pt.isCalculated && pt.calcMatch && (
                          <span className="text-amber-400/90 shrink-0">
                            {pt.calcMatch.folderSteps} step{pt.calcMatch.folderSteps === 1 ? "" : "s"} ·{" "}
                            {formatTimeDeltaShort(pt.calcMatch.timeDiffMs)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
              {filteredPoints.length > 300 && (
                <div className="text-center text-[10px] font-mono text-zinc-500 py-2">
                  Showing first 300 of {filteredPoints.length} items in list (all pins are on the map).
                </div>
              )}
            </div>
          </div>
        )}

        {/* Built-in Offline Vector Map Canvas */}
        <div className="flex-1 min-w-0 h-full min-h-0 relative">
          <OfflineVectorMapCanvas
            theme={mapTheme}
            layerOptions={layerOptions}
            clusters={canvasClusters}
            selectedClusterKey={selectedClusterKey}
            onSelectCluster={(key) => {
              setSelectedClusterKey(key);
              setClusterItemIndex(0);
            }}
            cameraTarget={cameraTarget}
            fitTarget={fitTarget}
            onBundleStatusChange={handleBundleStatus}
            renderSelectedPopup={({ x, y, width, height }) => {
              if (!selectedCluster || !selectedPoint) return null;
              const cardW = 280;
              const cardH = 260;
              const left = Math.max(12, Math.min(width - cardW - 12, x - cardW / 2));
              const showAbove = y > cardH + 24;
              const top = showAbove
                ? Math.max(12, y - 22)
                : Math.min(height - 12, y + 22);
              const thumbUrl = thumbnailCache.get(selectedPoint.video.id);
              const gmUrl = getGoogleMapsSearchUrl(selectedPoint.coords);

              return (
                <div
                  className="absolute z-30 rounded-xl bg-zinc-950/95 border border-zinc-700 shadow-2xl p-2.5 text-zinc-100 space-y-2 backdrop-blur-md"
                  style={{
                    width: cardW,
                    left,
                    top,
                    transform: showAbove ? "translateY(-100%)" : "none",
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white break-words leading-snug">
                        {selectedPoint.video.name}
                      </div>
                      <div className="text-[10px] font-mono text-zinc-400 mt-0.5 flex items-center gap-1.5">
                        <span
                          className={
                            selectedPoint.isCalculated ? "text-amber-400" : "text-emerald-400"
                          }
                        >
                          {selectedPoint.isCalculated ? "Calculated GPS" : "Real GPS"}
                        </span>
                        {selectedPoint.timestampMs > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              {new Date(selectedPoint.timestampMs).toLocaleDateString()}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedClusterKey(null)}
                      className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer shrink-0"
                      title="Close"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {selectedCluster.items.length > 1 && (
                    <div className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-[11px]">
                      <span className="text-zinc-300 font-medium tabular-nums">
                        Item {clusterItemIndex + 1} of {selectedCluster.items.length} here
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            setClusterItemIndex(
                              (i) =>
                                (i - 1 + selectedCluster.items.length) %
                                selectedCluster.items.length,
                            )
                          }
                          className="p-0.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                          title="Previous item"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setClusterItemIndex((i) => (i + 1) % selectedCluster.items.length)
                          }
                          className="p-0.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                          title="Next item"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {thumbUrl && (
                    <div className="w-full h-24 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800">
                      <img
                        src={thumbUrl}
                        alt={selectedPoint.video.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}

                  <div className="space-y-1 text-[11px] bg-zinc-900/70 border border-zinc-800/80 rounded-lg p-2">
                    {selectedPoint.geo.isOcean ? (
                      <div className="flex items-start gap-1.5 text-cyan-300 font-medium">
                        <Waves className="w-3.5 h-3.5 shrink-0 mt-0.5 text-cyan-400" />
                        <span className="leading-snug">{selectedPoint.locationLabel}</span>
                      </div>
                    ) : (
                      selectedPoint.locationLabel && (
                        <div className="flex items-start gap-1.5 text-zinc-200 font-medium">
                          <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
                          <span className="leading-snug">{selectedPoint.locationLabel}</span>
                        </div>
                      )
                    )}
                    <div className="font-mono text-[10.5px] text-zinc-400 tabular-nums">
                      {formatGpsForGoogleMaps(selectedPoint.coords)}
                    </div>
                    {selectedPoint.isCalculated && selectedPoint.calcMatch && (
                      <div className="pt-1 border-t border-zinc-800 text-[10px] text-amber-300 leading-snug">
                        From <strong>{selectedPoint.calcMatch.sourceVideoName}</strong> (
                        {selectedPoint.calcMatch.folderSteps} folder step
                        {selectedPoint.calcMatch.folderSteps === 1 ? "" : "s"},{" "}
                        {formatTimeDeltaShort(selectedPoint.calcMatch.timeDiffMs)} apart)
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenInPlayer(selectedPoint.video)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyCoords(selectedPoint.coords, selectedPoint.video.id)
                      }
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium cursor-pointer"
                      title="Copy coordinates"
                    >
                      {copiedId === selectedPoint.video.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    {gmUrl && (
                      <a
                        href={gmUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                        title="Open coordinates in external web map (no API usage)"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            }}
          />
        </div>
      </div>
    </div>
  );
};

export default WorldMapView;
