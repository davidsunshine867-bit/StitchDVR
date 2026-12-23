import React, { useMemo, useState, useEffect, useCallback, useRef } from "react";
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  useMap,
} from "@vis.gl/react-google-maps";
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
  AlertTriangle,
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

const DEFAULT_WORLD_CENTER = { lat: 20, lng: 0 };

const MapViewportController: React.FC<{
  clusters: MarkerClusterGroup[];
  selectedPoint: PlottedMediaPoint | null;
  fitRequestSeq: number;
  focusRequestId: number;
  focusedCoords?: GpsCoordinates | null;
}> = ({ clusters, selectedPoint, fitRequestSeq, focusRequestId, focusedCoords }) => {
  const map = useMap();
  const lastFitRef = useRef<number>(-1);
  const lastFocusRef = useRef<number>(-1);

  const fitAll = useCallback(() => {
    if (!map || clusters.length === 0) return;
    if (clusters.length === 1) {
      map.panTo(clusters[0].coords);
      map.setZoom(13);
      return;
    }
    const gmaps = (window as any).google?.maps;
    if (!gmaps?.LatLngBounds) return;
    const bounds = new gmaps.LatLngBounds();
    for (const c of clusters) {
      bounds.extend(c.coords);
    }
    map.fitBounds(bounds, { top: 64, right: 64, bottom: 64, left: 64 });
  }, [map, clusters]);

  useEffect(() => {
    if (!map) return;
    if (fitRequestSeq !== lastFitRef.current) {
      lastFitRef.current = fitRequestSeq;
      if (clusters.length > 0) {
        fitAll();
      }
    }
  }, [map, fitRequestSeq, clusters.length, fitAll]);

  useEffect(() => {
    if (!map) return;
    if (focusRequestId > 0 && focusRequestId !== lastFocusRef.current) {
      lastFocusRef.current = focusRequestId;
      const target = selectedPoint?.coords || focusedCoords;
      if (target) {
        map.panTo(target);
        const curZoom = map.getZoom() ?? 2;
        if (curZoom < 12) {
          map.setZoom(12);
        }
      }
    }
  }, [map, focusRequestId, selectedPoint, focusedCoords]);

  return null;
};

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
  const EMBEDDED_GMAPS_KEY = "AIzaSyAwXx_yn8p4bhpU2bc9NcXmzbDvvwS1P6g";
  const [savedKeyTick, setSavedKeyTick] = useState(0);
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || safeLocalStorage.getItem("stitch_dvr_gmaps_api_key") || EMBEDDED_GMAPS_KEY;
  const [inputApiKey, setInputApiKey] = useState("");
  const [detailsTick, setDetailsTick] = useState(0);
  const [sourceFilter, setSourceFilter] = useState<"all" | "real" | "calculated">("all");
  const [mediaFilter, setMediaFilter] = useState<"all" | "video" | "photo">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [mapTypeId, setMapTypeId] = useState<"roadmap" | "hybrid" | "terrain">("roadmap");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [selectedClusterKey, setSelectedClusterKey] = useState<string | null>(null);
  const [clusterItemIndex, setClusterItemIndex] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [fitRequestSeq, setFitRequestSeq] = useState(1);

  useEffect(() => {
    const onDetails = () => setDetailsTick((t) => t + 1);
    window.addEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetails);
    return () => window.removeEventListener(MEDIA_DETAILS_UPDATED_EVENT, onDetails);
  }, []);

  // Build real + calculated GPS plotted points
  const { allPoints, realCount, calcCount, missingCount } = useMemo(() => {
    // detailsTick triggers recomputation when async media probing finishes
    void detailsTick;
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
  }, [videos, calculatedGpsSettings, detailsTick]);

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

  // Group identical/near-identical coords (~1m) so pins never completely hide each other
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

  const selectedCluster = useMemo(
    () => clusters.find((c) => c.key === selectedClusterKey) || null,
    [clusters, selectedClusterKey],
  );

  const selectedPoint = useMemo(() => {
    if (!selectedCluster || selectedCluster.items.length === 0) return null;
    const idx = Math.max(0, Math.min(clusterItemIndex, selectedCluster.items.length - 1));
    return selectedCluster.items[idx];
  }, [selectedCluster, clusterItemIndex]);

  // Auto-select item when opened from Advanced Info / Media Info modal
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
      }
    }
  }, [focusRequestId, focusedVideoId, allPoints]);

  // Auto-fit once points appear if no specific focus request is active
  const autoFittedOnceRef = useRef(false);
  useEffect(() => {
    if (!autoFittedOnceRef.current && clusters.length > 0 && !focusRequestId) {
      autoFittedOnceRef.current = true;
      setFitRequestSeq((s) => s + 1);
    }
  }, [clusters.length, focusRequestId]);

  const handleCopyCoords = useCallback((coords: GpsCoordinates, idKey: string) => {
    const str = formatGpsForGoogleMaps(coords);
    if (!str) return;
    navigator.clipboard?.writeText(str).catch(() => {});
    setCopiedId(idKey);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === idKey ? null : cur));
    }, 1800);
  }, []);

  const handleSelectPoint = useCallback((pt: PlottedMediaPoint) => {
    const key = `${pt.coords.lat.toFixed(5)},${pt.coords.lng.toFixed(5)}`;
    const cluster = clusters.find((c) => c.key === key);
    setSelectedClusterKey(key);
    if (cluster) {
      const idx = cluster.items.findIndex((item) => item.video.id === pt.video.id);
      setClusterItemIndex(idx >= 0 ? idx : 0);
    } else {
      setClusterItemIndex(0);
    }
  }, [clusters]);

  if (!apiKey) {
    return (
      <div className="flex flex-col flex-1 h-full min-h-0 bg-zinc-950 items-center justify-center p-8 text-center">
        <AlertTriangle className="w-10 h-10 text-amber-400 mb-3" />
        <h2 className="text-lg font-bold text-white mb-1">Google Maps Key Unavailable</h2>
        <p className="text-xs text-zinc-400 max-w-md font-mono mb-4">
          Configure <span className="text-zinc-200">VITE_GOOGLE_MAPS_API_KEY</span> in environment variables or enter your Google Maps API key below:
        </p>
        <div className="flex items-center gap-2 max-w-md w-full">
          <input
            type="password"
            placeholder="AIzaSy..."
            value={inputApiKey}
            onChange={(e) => setInputApiKey(e.target.value)}
            className="flex-1 px-3 py-2 bg-zinc-900 border border-zinc-700 rounded text-xs text-white focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={() => {
              if (inputApiKey.trim()) {
                safeLocalStorage.setItem("stitch_dvr_gmaps_api_key", inputApiKey.trim());
                setSavedKeyTick((t) => t + 1);
              }
            }}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-semibold cursor-pointer"
          >
            Save Key
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 w-full bg-zinc-950 overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-zinc-900/90 border-b border-zinc-800 shrink-0">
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
              World Map{activeAlbumName ? ` — ${activeAlbumName}` : ""}
            </h2>
            <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
              <span className="text-emerald-400 font-semibold">{realCount} Real GPS</span>
              <span>·</span>
              <span className={calculatedGpsSettings.enabled ? "text-amber-400 font-semibold" : "text-zinc-500"}>
                {calculatedGpsSettings.enabled
                  ? `${calcCount} Calculated`
                  : "Calculated Off"}
              </span>
              <span>·</span>
              <span className="text-zinc-500">{missingCount} Unlocated</span>
            </div>
          </div>
        </div>

        {/* Filters */}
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
                      ? "bg-amber-600/30 text-amber-200 border border-amber-500/40"
                      : opt.id === "real"
                        ? "bg-emerald-600/30 text-emerald-200 border border-emerald-500/40"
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
                { id: "roadmap", label: "Map" },
                { id: "hybrid", label: "Satellite" },
                { id: "terrain", label: "Terrain" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMapTypeId(opt.id)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  mapTypeId === opt.id
                    ? "bg-blue-600/30 text-blue-200 border border-blue-500/40"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setFitRequestSeq((s) => s + 1)}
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
        {/* Sidebar List */}
        {sidebarOpen && (
          <div className="w-72 sm:w-80 shrink-0 bg-zinc-900/95 border-r border-zinc-800 flex flex-col min-h-0">
            <div className="p-2.5 border-b border-zinc-800">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search file, city, ocean, folder..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-blue-500/60"
                />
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
              {filteredPoints.length === 0 ? (
                <div className="text-center py-8 px-4 text-xs text-zinc-500 space-y-2">
                  <Compass className="w-7 h-7 mx-auto text-zinc-600" />
                  <p className="font-medium text-zinc-400">No plotted locations match.</p>
                  <p className="text-[11px] leading-relaxed">
                    {videos.length === 0
                      ? "Load an album with photos or videos to see their locations on the world map."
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
                          className={`text-[9px] font-mono uppercase font-bold px-1.5 py-0.5 rounded shrink-0 ${
                            pt.isCalculated
                              ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                              : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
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
                        <span className="truncate">{coordText}</span>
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

        {/* Map Canvas */}
        <div className="flex-1 min-w-0 h-full min-h-0 relative">
          <APIProvider apiKey={apiKey} language="en">
            <GoogleMap
              defaultCenter={DEFAULT_WORLD_CENTER}
              defaultZoom={2}
              mapId="DEMO_MAP_ID"
              mapTypeId={mapTypeId}
              gestureHandling="greedy"
              streetViewControl={false}
              fullscreenControl={false}
              mapTypeControl={false}
              internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
              style={{ width: "100%", height: "100%" }}
              onClick={() => setSelectedClusterKey(null)}
            >
              <MapViewportController
                clusters={clusters}
                selectedPoint={selectedPoint}
                fitRequestSeq={fitRequestSeq}
                focusRequestId={focusRequestId}
                focusedCoords={focusedCoords}
              />

              {clusters.map((cluster) => {
                const isSelected = cluster.key === selectedClusterKey;
                const count = cluster.items.length;
                const pinColor = cluster.hasReal
                  ? isSelected
                    ? "#059669"
                    : "#10b981"
                  : isSelected
                    ? "#d97706"
                    : "#f59e0b";
                const borderColor = isSelected ? "#ffffff" : cluster.hasReal ? "#064e3b" : "#78350f";

                return (
                  <AdvancedMarker
                    key={cluster.key}
                    position={cluster.coords}
                    zIndex={isSelected ? 1000 : cluster.hasReal ? 10 : 5}
                    onClick={() => {
                      setSelectedClusterKey(cluster.key);
                      setClusterItemIndex(0);
                    }}
                  >
                    <div
                      className={`relative flex items-center justify-center rounded-full border-2 shadow-lg transition-transform cursor-pointer ${
                        isSelected ? "scale-125" : "hover:scale-110"
                      }`}
                      style={{
                        width: count > 1 ? 30 : 22,
                        height: count > 1 ? 30 : 22,
                        backgroundColor: pinColor,
                        borderColor,
                      }}
                      title={`${count} item${count === 1 ? "" : "s"} (${cluster.hasReal ? "Real GPS" : "Calculated GPS"})`}
                    >
                      {count > 1 ? (
                        <span className="text-[11px] font-bold text-white leading-none tabular-nums">
                          {count > 99 ? "99+" : count}
                        </span>
                      ) : cluster.items[0].geo.isOcean ? (
                        <Waves className="w-3 h-3 text-white" />
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-white" />
                      )}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {selectedCluster && selectedPoint && (
                <InfoWindow
                  position={selectedCluster.coords}
                  onCloseClick={() => setSelectedClusterKey(null)}
                  pixelOffset={[0, -18]}
                >
                  <div className="w-64 sm:w-72 text-zinc-900 font-sans p-0.5 space-y-2">
                    {selectedCluster.items.length > 1 && (
                      <div className="flex items-center justify-between bg-zinc-100 rounded-md px-2 py-1 text-[11px] font-semibold">
                        <span>
                          Item {clusterItemIndex + 1} of {selectedCluster.items.length} here
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setClusterItemIndex(
                                (i) =>
                                  (i - 1 + selectedCluster.items.length) %
                                  selectedCluster.items.length,
                              )
                            }
                            className="p-0.5 rounded hover:bg-zinc-200 cursor-pointer"
                            title="Previous item"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setClusterItemIndex(
                                (i) => (i + 1) % selectedCluster.items.length,
                              )
                            }
                            className="p-0.5 rounded hover:bg-zinc-200 cursor-pointer"
                            title="Next item"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {(() => {
                      const thumbUrl = thumbnailCache.get(selectedPoint.video.id);
                      if (!thumbUrl) return null;
                      return (
                        <div className="w-full h-28 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-200">
                          <img
                            src={thumbUrl}
                            alt={selectedPoint.video.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      );
                    })()}

                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-xs text-zinc-950 break-words leading-snug">
                          {selectedPoint.video.name}
                        </div>
                        <span
                          className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                            selectedPoint.isCalculated
                              ? "bg-amber-100 text-amber-800 border border-amber-300"
                              : "bg-emerald-100 text-emerald-800 border border-emerald-300"
                          }`}
                        >
                          {selectedPoint.isCalculated ? "Calculated" : "Real GPS"}
                        </span>
                      </div>
                      {selectedPoint.timestampMs > 0 && (
                        <div className="text-[10.5px] text-zinc-500 mt-0.5">
                          {new Date(selectedPoint.timestampMs).toLocaleString()}
                        </div>
                      )}
                    </div>

                    <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-2 space-y-1 text-[11px]">
                      {selectedPoint.geo.isOcean && (
                        <div className="flex items-start gap-1.5 text-cyan-800 font-semibold">
                          <Waves className="w-3.5 h-3.5 shrink-0 mt-0.5 text-cyan-600" />
                          <span className="leading-snug">{selectedPoint.locationLabel}</span>
                        </div>
                      )}
                      {!selectedPoint.geo.isOcean && selectedPoint.locationLabel && (
                        <div className="flex items-start gap-1.5 text-zinc-800 font-medium">
                          <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600" />
                          <span className="leading-snug">{selectedPoint.locationLabel}</span>
                        </div>
                      )}
                      <div className="font-mono text-[10.5px] text-zinc-600">
                        {formatGpsForGoogleMaps(selectedPoint.coords)}
                      </div>
                      {selectedPoint.isCalculated && selectedPoint.calcMatch && (
                        <div className="pt-1 border-t border-zinc-200 text-[10px] text-amber-800 leading-snug">
                          From <strong>{selectedPoint.calcMatch.sourceVideoName}</strong> (
                          {selectedPoint.calcMatch.folderSteps} folder step
                          {selectedPoint.calcMatch.folderSteps === 1 ? "" : "s"},{" "}
                          {formatTimeDeltaShort(selectedPoint.calcMatch.timeDiffMs)} apart)
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onOpenInPlayer(selectedPoint.video)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>Play</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyCoords(selectedPoint.coords, selectedPoint.video.id)
                        }
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-zinc-200 hover:bg-zinc-300 text-zinc-900 text-[11px] font-semibold cursor-pointer"
                        title="Copy coordinates for Google Maps"
                      >
                        {copiedId === selectedPoint.video.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-700" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                      {(() => {
                        const gmUrl = getGoogleMapsSearchUrl(selectedPoint.coords);
                        if (!gmUrl) return null;
                        return (
                          <a
                            href={gmUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-semibold"
                            title="Open in Google Maps"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        );
                      })()}
                    </div>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          </APIProvider>
        </div>
      </div>
    </div>
  );
};

export default WorldMapView;
