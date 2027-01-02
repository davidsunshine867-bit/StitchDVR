import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Crosshair,
  FolderOpen,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  Search,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Video as VideoIcon,
  X,
} from "lucide-react";
import type { PlottedMediaPoint } from "../map/mapTypes";
import {
  CalculatedGpsSettings,
  GpsCoordinates,
  formatGpsForGoogleMaps,
  formatTimeDeltaShort,
  getItemFolderPath,
  reverseGeocodeCoords,
} from "../gpsUtils";
import {
  CachedCityRegionMatch,
  getManualGpsOverride,
  saveManualGpsOverride,
  searchCityRegionCached,
} from "../gpsManualStore";
import {
  ExifToolSidecarStatus,
  checkExifToolSidecar,
  getKeepOriginalBackupSetting,
  writeGpsMetadataBatch,
} from "../exiftoolService";
import { parseGpsSearch } from "../map/gpsSearch";
import { nativeSetDetachedPanelGeometry } from "../multiscreen/multiScreenStore";
import { isTauriDesktop } from "../platformFs";
import { showAppToast } from "../toastUtils";
import { VideoFile } from "../types";
import { formatDuration, safeLocalStorage, thumbnailCache } from "../utils";
import { getCachedMapThumbUrl, requestMapThumbUrl } from "./mapThumbnailHelper";

export type AssignmentStrategy = "minimal_clusters" | "one_per_folder";
export type FolderSortMode = "impact" | "date_desc" | "date_asc" | "name";
export type AssignScope = "representative" | "cluster";

export interface RecentAssignedPlace {
  lat: number;
  lng: number;
  label: string;
  usedAt: number;
}

export interface GpsAssignmentTask {
  taskKey: string;
  folderKey: string;
  folderName: string;
  parentPath: string;
  clusterIndex: number;
  clusterCount: number;
  items: PlottedMediaPoint[];
  representative: PlottedMediaPoint;
  earliestMs: number;
  latestMs: number;
  spanMs: number;
  estimatedCoverCount: number;
  neighborBefore: { point: PlottedMediaPoint; deltaMs: number } | null;
  neighborAfter: { point: PlottedMediaPoint; deltaMs: number } | null;
}

interface GpsAssignmentManagerWindowProps {
  unassignedPoints: PlottedMediaPoint[];
  locatedPoints: PlottedMediaPoint[];
  calcSettings: CalculatedGpsSettings;
  isLoadingUnassigned: boolean;
  isPopoutWindow: boolean;
  externalPickedCoords: GpsCoordinates | null;
  pickOnMapActive: boolean;
  onTogglePickOnMap: (next: boolean) => void;
  onClearExternalCoords: () => void;
  onFlyMapTo: (coords: GpsCoordinates, zoom?: number) => void;
  onFitUnassignedMap: () => void;
  onOpenCalculatedGpsSettings?: () => void;
  onPlayMedia?: (points: PlottedMediaPoint[], focus: PlottedMediaPoint, title: string) => void;
  onSavedGps: () => void;
  onClose: () => void;
}

const RECENT_PLACES_KEY = "stitch_dvr_gps_assign_recent_places_v1";

function loadRecentPlaces(): RecentAssignedPlace[] {
  try {
    const raw = safeLocalStorage.getItem(RECENT_PLACES_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(
        (x) =>
          x &&
          Number.isFinite(Number(x.lat)) &&
          Number.isFinite(Number(x.lng)) &&
          typeof x.label === "string",
      )
      .slice(0, 10);
  } catch {
    return [];
  }
}

function saveRecentPlace(place: RecentAssignedPlace, prev: RecentAssignedPlace[]): RecentAssignedPlace[] {
  const deduped = prev.filter(
    (p) => Math.abs(p.lat - place.lat) > 0.0005 || Math.abs(p.lng - place.lng) > 0.0005,
  );
  const next = [place, ...deduped].slice(0, 10);
  try {
    safeLocalStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

function splitFolderPath(folderPath: string): { name: string; parent: string } {
  const norm = (folderPath || "").replace(/\//g, "\\").replace(/\\+$/, "");
  if (!norm || norm === "Unorganized") {
    return { name: "Unorganized / Root", parent: "" };
  }
  const idx = norm.lastIndexOf("\\");
  if (idx <= 0) return { name: norm, parent: "" };
  return {
    name: norm.slice(idx + 1) || norm,
    parent: norm.slice(0, idx),
  };
}

function formatDateRangeShort(startMs: number, endMs: number): string {
  if (!startMs || startMs <= 0) return "Date unknown";
  const d1 = new Date(startMs);
  const s1 = d1.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  if (!endMs || endMs <= startMs || Math.abs(endMs - startMs) < 3600_000 * 12) {
    return s1;
  }
  const d2 = new Date(endMs);
  if (d1.toDateString() === d2.toDateString()) return s1;
  const s2 = d2.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `${s1} – ${s2}`;
}

function pickOptimalRepresentative(items: PlottedMediaPoint[]): PlottedMediaPoint {
  if (items.length <= 1) return items[0];
  let validTimes = items.map((p) => p.timestampMs || 0).filter((t) => t > 0);
  if (validTimes.length === 0) {
    return items[Math.floor(items.length / 2)];
  }
  validTimes.sort((a, b) => a - b);
  const medianMs = validTimes[Math.floor(validTimes.length / 2)];
  const span = Math.max(1, validTimes[validTimes.length - 1] - validTimes[0]);

  let best = items[0];
  let bestScore = -Infinity;
  for (let i = 0; i < items.length; i++) {
    const pt = items[i];
    const t = pt.timestampMs || medianMs;
    // Favor middle of cluster so both earlier & later items fall within symmetric/asymmetric windows
    const centrality = 1 - Math.min(1, Math.abs(t - medianMs) / span);
    const hasThumb = Boolean(getCachedMapThumbUrl(pt.video) || thumbnailCache.get(pt.video.id));
    const photoBonus = pt.isPhotoItem ? 0.08 : 0;
    const thumbBonus = hasThumb ? 0.14 : 0;
    const score = centrality + photoBonus + thumbBonus;
    if (score > bestScore) {
      bestScore = score;
      best = pt;
    }
  }
  return best;
}

function findNearestNeighbors(
  sortedLocated: PlottedMediaPoint[],
  earliestMs: number,
  latestMs: number,
): {
  before: { point: PlottedMediaPoint; deltaMs: number } | null;
  after: { point: PlottedMediaPoint; deltaMs: number } | null;
} {
  if (sortedLocated.length === 0 || earliestMs <= 0) {
    return { before: null, after: null };
  }
  const refMs = earliestMs;
  let lo = 0;
  let hi = sortedLocated.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((sortedLocated[mid].timestampMs || 0) < refMs) lo = mid + 1;
    else hi = mid;
  }
  let before: { point: PlottedMediaPoint; deltaMs: number } | null = null;
  if (lo > 0) {
    const p = sortedLocated[lo - 1];
    if (p.timestampMs > 0) {
      before = { point: p, deltaMs: Math.max(0, earliestMs - p.timestampMs) };
    }
  }
  // Find first located point strictly after latestMs (or earliestMs if latestMs invalid)
  const afterRef = latestMs > 0 ? latestMs : earliestMs;
  let loA = lo;
  let hiA = sortedLocated.length;
  while (loA < hiA) {
    const mid = (loA + hiA) >>> 1;
    if ((sortedLocated[mid].timestampMs || 0) <= afterRef) loA = mid + 1;
    else hiA = mid;
  }
  let after: { point: PlottedMediaPoint; deltaMs: number } | null = null;
  if (loA < sortedLocated.length) {
    const p = sortedLocated[loA];
    if (p.timestampMs > 0) {
      after = { point: p, deltaMs: Math.max(0, p.timestampMs - afterRef) };
    }
  }
  return { before, after };
}

export const GpsAssignmentManagerWindow: React.FC<GpsAssignmentManagerWindowProps> = ({
  unassignedPoints,
  locatedPoints,
  calcSettings,
  isLoadingUnassigned,
  isPopoutWindow,
  externalPickedCoords,
  pickOnMapActive,
  onTogglePickOnMap,
  onClearExternalCoords,
  onFlyMapTo,
  onFitUnassignedMap,
  onOpenCalculatedGpsSettings,
  onPlayMedia,
  onSavedGps,
  onClose,
}) => {
  const [strategy, setStrategy] = useState<AssignmentStrategy>("minimal_clusters");
  const [sortMode, setSortMode] = useState<FolderSortMode>("impact");
  const [searchText, setSearchText] = useState("");
  const [onlyWithSuggestions, setOnlyWithSuggestions] = useState(false);

  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(null);
  const [repOffsetByTask, setRepOffsetByTask] = useState<Record<string, number>>({});
  const [skippedTaskKeys, setSkippedTaskKeys] = useState<Set<string>>(() => new Set());
  const [sessionAssignedIds, setSessionAssignedIds] = useState<Set<string>>(() => new Set());
  const [sessionAssignedCount, setSessionAssignedCount] = useState(0);
  const [sessionUnlockedTotal, setSessionUnlockedTotal] = useState(0);

  const [coordsInput, setCoordsInput] = useState<GpsCoordinates | null>(null);
  const [latText, setLatText] = useState("");
  const [lngText, setLngText] = useState("");
  const [altText, setAltText] = useState("");
  const [quickSearch, setQuickSearch] = useState("");
  const [cityResults, setCityResults] = useState<CachedCityRegionMatch[]>([]);
  const [searchingCities, setSearchingCities] = useState(false);
  const [parsedCoordInput, setParsedCoordInput] = useState<GpsCoordinates | null>(null);

  const [assignScope, setAssignScope] = useState<AssignScope>("representative");
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [writeExifOnSave, setWriteExifOnSave] = useState(false);
  const [exifStatus, setExifStatus] = useState<ExifToolSidecarStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [recentPlaces, setRecentPlaces] = useState<RecentAssignedPlace[]>(() => loadRecentPlaces());
  const [statusFeedback, setStatusFeedback] = useState<{
    kind: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const [repThumbUrl, setRepThumbUrl] = useState<string | null>(null);
  const listRef = useRef<VirtuosoHandle | null>(null);
  const isDesktop = isTauriDesktop();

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

  // Sync external map-click coordinate into the Assignment Manager immediately
  useEffect(() => {
    if (!externalPickedCoords) return;
    setCoordsInput(externalPickedCoords);
    setLatText(externalPickedCoords.lat.toFixed(6));
    setLngText(externalPickedCoords.lng.toFixed(6));
    setStatusFeedback(null);
  }, [externalPickedCoords?.lat, externalPickedCoords?.lng]);

  // Live sorted located points for O(log N) nearest-in-time neighbor suggestions
  const sortedLocated = useMemo(() => {
    const dated = locatedPoints.filter((p) => (p.timestampMs || 0) > 0);
    dated.sort((a, b) => a.timestampMs - b.timestampMs);
    return dated;
  }, [locatedPoints]);

  // Effective Calculated GPS coverage span from user's real settings
  const coverageSpanMs = useMemo(() => {
    const symMs = Math.max(5, calcSettings.normalSymmetricMinutes || 60) * 60_000;
    const asymMs =
      Math.max(
        calcSettings.postArrivalForwardHours || 8,
        calcSettings.preDepartureBackHours || 8,
        calcSettings.maxHours || 8,
      ) * 3600_000;
    return Math.max(symMs * 2, asymMs * 1.5);
  }, [calcSettings]);

  // Build optimal minimum-work task queue across folders
  const { allTasks, pendingFolderCount, totalUnassignedItems } = useMemo(() => {
    const pendingPoints = unassignedPoints.filter(
      (pt) => !sessionAssignedIds.has(pt.video.id) && !getManualGpsOverride(pt.video),
    );
    const byFolder = new Map<string, PlottedMediaPoint[]>();
    for (let i = 0; i < pendingPoints.length; i++) {
      const pt = pendingPoints[i];
      const fKey = (pt.folderPath || getItemFolderPath(pt.video) || "Unorganized")
        .replace(/\//g, "\\")
        .toLowerCase();
      const arr = byFolder.get(fKey);
      if (arr) arr.push(pt);
      else byFolder.set(fKey, [pt]);
    }

    const tasks: GpsAssignmentTask[] = [];
    for (const [fKey, folderItems] of byFolder.entries()) {
      const rawFolderPath = folderItems[0]?.folderPath || getItemFolderPath(folderItems[0].video) || fKey;
      const { name, parent } = splitFolderPath(rawFolderPath);
      const sorted = [...folderItems].sort((a, b) => (a.timestampMs || 0) - (b.timestampMs || 0));

      let clusters: PlottedMediaPoint[][] = [sorted];
      if (strategy === "minimal_clusters" && sorted.length > 1) {
        const split: PlottedMediaPoint[][] = [];
        let cur: PlottedMediaPoint[] = [];
        let curStart = 0;
        let lastT = 0;
        for (let i = 0; i < sorted.length; i++) {
          const item = sorted[i];
          const t = item.timestampMs || 0;
          if (cur.length === 0) {
            cur.push(item);
            curStart = t;
            lastT = t;
            continue;
          }
          // Split if gap > coverage radius OR total cluster span > 2x max cover window
          if (
            t > 0 &&
            lastT > 0 &&
            (t - lastT > coverageSpanMs * 0.9 || (curStart > 0 && t - curStart > coverageSpanMs * 1.9))
          ) {
            split.push(cur);
            cur = [item];
            curStart = t;
            lastT = t;
          } else {
            cur.push(item);
            if (t > 0) lastT = t;
          }
        }
        if (cur.length > 0) split.push(cur);
        clusters = split;
      }

      for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
        const cItems = clusters[cIdx];
        const validTimes = cItems.map((p) => p.timestampMs || 0).filter((t) => t > 0);
        const earliestMs = validTimes.length > 0 ? validTimes[0] : 0;
        const latestMs = validTimes.length > 0 ? validTimes[validTimes.length - 1] : earliestMs;
        const spanMs = Math.max(0, latestMs - earliestMs);
        const rep = pickOptimalRepresentative(cItems);
        const neighbors = findNearestNeighbors(sortedLocated, earliestMs, latestMs);

        // Estimate how many items in this cluster fall within cover range of the chosen representative
        const maxReachMs = Math.max(
          (calcSettings.maxHours || 8) * 3600_000,
          (calcSettings.normalSymmetricMinutes || 60) * 60_000,
        );
        const repT = rep.timestampMs || earliestMs;
        let coverCount = cItems.length;
        if (calcSettings.enabled && repT > 0) {
          coverCount = cItems.filter((p) => !p.timestampMs || Math.abs(p.timestampMs - repT) <= maxReachMs).length;
        } else if (!calcSettings.enabled) {
          coverCount = 1;
        }

        tasks.push({
          taskKey: `${fKey}::${cIdx}`,
          folderKey: fKey,
          folderName: name,
          parentPath: parent,
          clusterIndex: cIdx,
          clusterCount: clusters.length,
          items: cItems,
          representative: rep,
          earliestMs,
          latestMs,
          spanMs,
          estimatedCoverCount: Math.max(1, coverCount),
          neighborBefore: neighbors.before,
          neighborAfter: neighbors.after,
        });
      }
    }

    return {
      allTasks: tasks,
      pendingFolderCount: byFolder.size,
      totalUnassignedItems: pendingPoints.length,
    };
  }, [unassignedPoints, sessionAssignedIds, strategy, coverageSpanMs, sortedLocated, calcSettings]);

  const filteredTasks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    let list = allTasks;
    if (q) {
      list = list.filter(
        (t) =>
          t.folderName.toLowerCase().includes(q) ||
          t.folderKey.includes(q) ||
          t.representative.video.name.toLowerCase().includes(q),
      );
    }
    if (onlyWithSuggestions) {
      list = list.filter((t) => Boolean(t.neighborBefore || t.neighborAfter));
    }
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortMode === "impact") {
        if (b.items.length !== a.items.length) return b.items.length - a.items.length;
        return a.folderName.localeCompare(b.folderName, undefined, { numeric: true });
      }
      if (sortMode === "date_desc") {
        if (b.earliestMs !== a.earliestMs) return b.earliestMs - a.earliestMs;
        return b.items.length - a.items.length;
      }
      if (sortMode === "date_asc") {
        if (a.earliestMs !== b.earliestMs) return a.earliestMs - b.earliestMs;
        return b.items.length - a.items.length;
      }
      return a.folderKey.localeCompare(b.folderKey, undefined, { numeric: true });
    });
    return sorted;
  }, [allTasks, searchText, onlyWithSuggestions, sortMode]);

  // Keep selectedTaskKey valid
  useEffect(() => {
    if (filteredTasks.length === 0) {
      setSelectedTaskKey(null);
      return;
    }
    if (!selectedTaskKey || !filteredTasks.some((t) => t.taskKey === selectedTaskKey)) {
      const next = filteredTasks.find((t) => !skippedTaskKeys.has(t.taskKey)) || filteredTasks[0];
      setSelectedTaskKey(next.taskKey);
    }
  }, [filteredTasks, selectedTaskKey, skippedTaskKeys]);

  const activeTask = useMemo(
    () => filteredTasks.find((t) => t.taskKey === selectedTaskKey) || filteredTasks[0] || null,
    [filteredTasks, selectedTaskKey],
  );

  // Representative item (user can step through items inside activeTask)
  const activeRepPoint = useMemo(() => {
    if (!activeTask) return null;
    const offset = repOffsetByTask[activeTask.taskKey];
    if (typeof offset === "number" && activeTask.items.length > 0) {
      const wrapped = ((offset % activeTask.items.length) + activeTask.items.length) % activeTask.items.length;
      return activeTask.items[wrapped];
    }
    return activeTask.representative;
  }, [activeTask, repOffsetByTask]);

  const activeRepIndex = useMemo(() => {
    if (!activeTask || !activeRepPoint) return 0;
    const idx = activeTask.items.findIndex((p) => p.video.id === activeRepPoint.video.id);
    return idx >= 0 ? idx : 0;
  }, [activeTask, activeRepPoint]);

  // Load thumbnail for representative item
  useEffect(() => {
    if (!activeRepPoint) {
      setRepThumbUrl(null);
      return;
    }
    const cached = getCachedMapThumbUrl(activeRepPoint.video) || thumbnailCache.get(activeRepPoint.video.id);
    if (cached && cached !== "error") {
      setRepThumbUrl(cached);
      return;
    }
    setRepThumbUrl(null);
    let cancelled = false;
    void requestMapThumbUrl(activeRepPoint.video)
      .then((url) => {
        if (!cancelled && url && url !== "error") {
          setRepThumbUrl(url);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeRepPoint?.video.id]);

  // Debounced city & direct-GPS quick search
  useEffect(() => {
    const q = quickSearch.trim();
    if (!q) {
      setParsedCoordInput(null);
      setCityResults([]);
      setSearchingCities(false);
      return;
    }
    const parsedGps = parseGpsSearch(q);
    setParsedCoordInput(parsedGps);
    if (parsedGps) {
      setCityResults([]);
      setSearchingCities(false);
      return;
    }
    setSearchingCities(true);
    const timer = window.setTimeout(() => {
      void searchCityRegionCached(q, 10)
        .then((hits) => setCityResults(hits))
        .catch(() => setCityResults([]))
        .finally(() => setSearchingCities(false));
    }, 170);
    return () => window.clearTimeout(timer);
  }, [quickSearch]);

  const applyCoordsSelection = useCallback(
    (next: GpsCoordinates, flyZoom?: number) => {
      setCoordsInput(next);
      setLatText(next.lat.toFixed(6));
      setLngText(next.lng.toFixed(6));
      setStatusFeedback(null);
      if (flyZoom) {
        onFlyMapTo(next, flyZoom);
      }
    },
    [onFlyMapTo],
  );

  const commitManualLatLng = useCallback(() => {
    const lat = parseFloat(latText);
    const lng = parseFloat(lngText);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      applyCoordsSelection({ lat, lng }, 11);
    }
  }, [latText, lngText, applyCoordsSelection]);

  const previewGeo = useMemo(
    () => (coordsInput ? reverseGeocodeCoords(coordsInput) : null),
    [coordsInput?.lat, coordsInput?.lng],
  );

  const advanceToNextTask = useCallback(
    (currentKey: string) => {
      const idx = filteredTasks.findIndex((t) => t.taskKey === currentKey);
      if (idx === -1) return;
      const next =
        filteredTasks.find((t, i) => i > idx && !skippedTaskKeys.has(t.taskKey)) ||
        filteredTasks.find((t, i) => i !== idx && !skippedTaskKeys.has(t.taskKey)) ||
        null;
      if (next) {
        setSelectedTaskKey(next.taskKey);
        const nextIdx = filteredTasks.findIndex((t) => t.taskKey === next.taskKey);
        if (nextIdx >= 0) {
          listRef.current?.scrollToIndex({ index: nextIdx, align: "center" });
        }
      }
    },
    [filteredTasks, skippedTaskKeys],
  );

  const handleAssignLocation = useCallback(async () => {
    if (!activeTask || !activeRepPoint || !coordsInput || saving) return;
    setSaving(true);
    setStatusFeedback(null);
    try {
      const parsedAlt =
        altText.trim() !== "" && Number.isFinite(parseFloat(altText))
          ? parseFloat(altText)
          : null;
      const geo = reverseGeocodeCoords(coordsInput);
      const label = geo.label || formatGpsForGoogleMaps(coordsInput) || null;
      const targetVideos: VideoFile[] =
        assignScope === "cluster"
          ? activeTask.items.map((pt) => pt.video)
          : [activeRepPoint.video];

      await saveManualGpsOverride(
        targetVideos,
        { lat: coordsInput.lat, lng: coordsInput.lng, alt: parsedAlt },
        label,
      );

      let exifMsg = "";
      if (writeExifOnSave && isDesktop && exifStatus?.available) {
        const res = await writeGpsMetadataBatch(
          targetVideos.map((video) => ({
            video,
            lat: coordsInput.lat,
            lng: coordsInput.lng,
            alt: parsedAlt,
          })),
          getKeepOriginalBackupSetting(),
        );
        exifMsg = res.verifiedCount > 0 ? ` · Verified EXIF on ${res.verifiedCount} file(s)` : "";
      }

      // Mark entire cluster/folder items as covered optimistically so user sees instant feedback
      const newlyCoveredIds = new Set(sessionAssignedIds);
      if (assignScope === "cluster" || calcSettings.enabled) {
        for (const pt of activeTask.items) newlyCoveredIds.add(pt.video.id);
      } else {
        newlyCoveredIds.add(activeRepPoint.video.id);
      }
      const unlockedHere =
        assignScope === "cluster" ? activeTask.items.length : activeTask.estimatedCoverCount;

      setSessionAssignedIds(newlyCoveredIds);
      setSessionAssignedCount((n) => n + targetVideos.length);
      setSessionUnlockedTotal((n) => n + unlockedHere);
      setRecentPlaces((prev) =>
        saveRecentPlace(
          {
            lat: coordsInput.lat,
            lng: coordsInput.lng,
            label: label || `${coordsInput.lat.toFixed(4)}, ${coordsInput.lng.toFixed(4)}`,
            usedAt: Date.now(),
          },
          prev,
        ),
      );

      setStatusFeedback({
        kind: "success",
        text: `Pinned ${targetVideos.length} representative → unlocked ~${unlockedHere.toLocaleString()} item${unlockedHere === 1 ? "" : "s"} at ${label || "coordinates"}${exifMsg}`,
      });
      showAppToast({
        variant: "success",
        title: "Folder GPS Seeded",
        message: `${activeTask.folderName}: pinned ${targetVideos.length} → Calculated GPS covers ~${unlockedHere.toLocaleString()} items`,
      });

      onSavedGps();
      if (autoAdvance) {
        setCoordsInput(null);
        setLatText("");
        setLngText("");
        setAltText("");
        onClearExternalCoords();
        advanceToNextTask(activeTask.taskKey);
      }
    } catch (err: any) {
      setStatusFeedback({
        kind: "error",
        text: err?.message || "Failed to save GPS assignment.",
      });
    } finally {
      setSaving(false);
    }
  }, [
    activeTask,
    activeRepPoint,
    coordsInput,
    saving,
    altText,
    assignScope,
    writeExifOnSave,
    isDesktop,
    exifStatus?.available,
    sessionAssignedIds,
    calcSettings.enabled,
    onSavedGps,
    autoAdvance,
    onClearExternalCoords,
    advanceToNextTask,
  ]);

  const handleTogglePinOnTop = () => {
    const next = !alwaysOnTop;
    setAlwaysOnTop(next);
    if (isDesktop && isPopoutWindow) {
      void nativeSetDetachedPanelGeometry("gps-assignment", { alwaysOnTop: next });
    }
  };

  const handleCycleRep = (dir: -1 | 1) => {
    if (!activeTask || activeTask.items.length <= 1) return;
    setRepOffsetByTask((prev) => {
      const cur = prev[activeTask.taskKey] ?? activeRepIndex;
      const next = (cur + dir + activeTask.items.length) % activeTask.items.length;
      return { ...prev, [activeTask.taskKey]: next };
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-zinc-950 text-zinc-100 select-none overflow-hidden">
      {/* Header Toolbar */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-zinc-800 bg-zinc-900/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-purple-500/20 border border-purple-400/40 flex items-center justify-center shrink-0">
            <Compass className="w-4 h-4 text-purple-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-white tracking-tight">
                GPS Assignment Manager
              </h2>
              <span className="text-[10.5px] font-mono text-purple-300 bg-purple-950/60 border border-purple-500/35 px-2 py-0.5 rounded-md tabular-nums">
                {pendingFolderCount.toLocaleString()} folder{pendingFolderCount === 1 ? "" : "s"} ·{" "}
                {allTasks.length.toLocaleString()} optimal pin{allTasks.length === 1 ? "" : "s"} needed
              </span>
              {sessionUnlockedTotal > 0 && (
                <span className="text-[10.5px] font-mono text-emerald-300 bg-emerald-950/60 border border-emerald-500/35 px-2 py-0.5 rounded-md tabular-nums">
                  {sessionAssignedCount} pinned → ~{sessionUnlockedTotal.toLocaleString()} unlocked
                </span>
              )}
            </div>
            <p className="text-[10.5px] text-zinc-400 truncate">
              Seed 1 representative per folder/time cluster — Calculated GPS fills remaining items automatically ({calcSettings.enabled ? `${calcSettings.maxHours}h / ${calcSettings.maxFolderSteps} step${calcSettings.maxFolderSteps === 1 ? "" : "s"}` : "Calculated GPS OFF"}).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => onTogglePickOnMap(!pickOnMapActive)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
              pickOnMapActive
                ? "bg-sky-600/30 border-sky-400/70 text-sky-100"
                : "bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
            }`}
            title="When enabled, clicking anywhere on the World Map sends coordinates straight to this window"
          >
            <Crosshair className="w-3.5 h-3.5 text-sky-400" />
            <span>{pickOnMapActive ? "Map Click Sync: ON" : "Map Click Sync: OFF"}</span>
          </button>

          <button
            type="button"
            onClick={onFitUnassignedMap}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
            title="Zoom World Map to unassigned Bermuda Triangle clusters"
          >
            <Navigation className="w-3.5 h-3.5 text-purple-400" />
            <span>Show Unassigned</span>
          </button>

          {onOpenCalculatedGpsSettings && (
            <button
              type="button"
              onClick={onOpenCalculatedGpsSettings}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
              title="Adjust Calculated GPS time windows and folder steps"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
              <span>GPS Rules</span>
            </button>
          )}

          {isDesktop && isPopoutWindow && (
            <button
              type="button"
              onClick={handleTogglePinOnTop}
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                alwaysOnTop
                  ? "bg-amber-600/25 border-amber-500/60 text-amber-200"
                  : "bg-zinc-900 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
              }`}
              title={alwaysOnTop ? "Pinned above other windows (click to unpin)" : "Keep window on top of other windows"}
            >
              {alwaysOnTop ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer transition-colors"
            title="Close GPS Assignment Manager"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* LEFT PANE: Optimized Folder / Cluster Queue */}
        <div className="w-full md:w-[370px] lg:w-[400px] h-[42%] md:h-full border-b md:border-b-0 md:border-r border-zinc-800 bg-zinc-900/40 flex flex-col shrink-0 min-h-0">
          {/* Strategy & Filter Controls */}
          <div className="p-2.5 border-b border-zinc-800 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2 bg-zinc-950/80 border border-zinc-800 rounded-lg px-2.5 py-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-white">
                  {totalUnassignedItems.toLocaleString()} unassigned items
                </div>
                <div className="text-[10px] text-zinc-400">
                  Optimized to <span className="text-purple-300 font-semibold">{allTasks.length.toLocaleString()}</span> pin{allTasks.length === 1 ? "" : "s"} across {pendingFolderCount.toLocaleString()} folders
                </div>
              </div>
              <button
                type="button"
                onClick={onSavedGps}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-[10px] font-medium text-zinc-200 cursor-pointer shrink-0"
                title="Recompute Calculated GPS & refresh queue"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingUnassigned ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setStrategy("minimal_clusters")}
                className={`px-2 py-1 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                  strategy === "minimal_clusters"
                    ? "bg-purple-600/30 border-purple-500/70 text-purple-100"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
                title="Split multi-day folders into minimal time clusters matching Calculated GPS reach"
              >
                Minimal Time Clusters
              </button>
              <button
                type="button"
                onClick={() => setStrategy("one_per_folder")}
                className={`px-2 py-1 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                  strategy === "one_per_folder"
                    ? "bg-purple-600/30 border-purple-500/70 text-purple-100"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
                title="Show strictly 1 representative pin per folder"
              >
                1 Pin Per Folder
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Filter folders..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-md pl-7 pr-6 py-1 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-purple-500/60"
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText("")}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as FolderSortMode)}
                className="bg-zinc-950 border border-zinc-800 rounded-md px-1.5 py-1 text-[11px] text-zinc-200 outline-none cursor-pointer"
                title="Sort folder queue"
              >
                <option value="impact">Most Items First</option>
                <option value="date_desc">Newest First</option>
                <option value="date_asc">Oldest First</option>
                <option value="name">Folder Path A–Z</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-[10.5px] text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyWithSuggestions}
                onChange={(e) => setOnlyWithSuggestions(e.target.checked)}
                className="rounded border-zinc-700 accent-emerald-500"
              />
              <span>Only show folders with a nearby-in-time GPS match</span>
            </label>
          </div>

          {/* Virtualized Queue */}
          <div className="flex-1 min-h-0">
            {isLoadingUnassigned && allTasks.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center text-zinc-400 text-xs gap-2">
                <Loader2 className="w-6 h-6 text-purple-400 animate-spin" />
                <span>Scanning unassigned folders...</span>
              </div>
            ) : filteredTasks.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center text-zinc-400 text-xs gap-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                <div className="text-sm font-semibold text-white">
                  {allTasks.length === 0 ? "All Folders Have GPS Coverage!" : "No Folders Match Filter"}
                </div>
                <p className="max-w-xs text-[11px] text-zinc-400">
                  {allTasks.length === 0
                    ? "Every unassigned folder has been seeded or filtered out."
                    : "Clear the search or nearby-match filter to inspect remaining folders."}
                </p>
              </div>
            ) : (
              <Virtuoso
                ref={listRef}
                style={{ height: "100%", width: "100%" }}
                data={filteredTasks}
                overscan={250}
                computeItemKey={(_i, t) => t.taskKey}
                itemContent={(_i, task) => {
                  const isActive = activeTask?.taskKey === task.taskKey;
                  const isSkipped = skippedTaskKeys.has(task.taskKey);
                  const hasHint = Boolean(task.neighborBefore || task.neighborAfter);
                  return (
                    <div className="px-2 py-1">
                      <button
                        type="button"
                        onClick={() => setSelectedTaskKey(task.taskKey)}
                        className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                          isActive
                            ? "bg-purple-950/55 border-purple-400/75 shadow-[0_0_0_1px_rgba(192,132,252,0.25)]"
                            : isSkipped
                              ? "bg-zinc-950/50 border-zinc-800/60 opacity-60 hover:opacity-90"
                              : "bg-zinc-950/90 border-zinc-800/80 hover:border-zinc-600"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <FolderOpen className={`w-3.5 h-3.5 shrink-0 ${isActive ? "text-purple-300" : "text-amber-400"}`} />
                            <span className="text-xs font-semibold text-white truncate">
                              {task.folderName}
                            </span>
                            {task.clusterCount > 1 && (
                              <span className="text-[9.5px] font-mono text-sky-300 bg-sky-950/60 border border-sky-500/35 px-1.5 rounded shrink-0">
                                {task.clusterIndex + 1}/{task.clusterCount}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono font-bold text-purple-200 bg-purple-600/25 border border-purple-500/30 px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                            +{task.items.length.toLocaleString()}
                          </span>
                        </div>
                        {task.parentPath && (
                          <div className="text-[9.5px] font-mono text-zinc-500 truncate mt-0.5">
                            {task.parentPath}
                          </div>
                        )}
                        <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                          <span className="truncate flex items-center gap-1">
                            <Calendar className="w-2.5 h-2.5 shrink-0 text-zinc-500" />
                            <span>{formatDateRangeShort(task.earliestMs, task.latestMs)}</span>
                          </span>
                          {hasHint && (
                            <span className="text-[9.5px] font-medium text-emerald-300 shrink-0 flex items-center gap-0.5">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>Hint</span>
                            </span>
                          )}
                        </div>
                      </button>
                    </div>
                  );
                }}
              />
            )}
          </div>
        </div>

        {/* RIGHT PANE: Representative Inspector & Fast Location Assigner */}
        <div className="flex-1 min-w-0 min-h-0 overflow-y-auto p-3.5 space-y-3 bg-zinc-950">
          {!activeTask || !activeRepPoint ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-zinc-400 text-xs gap-2 p-6">
              <MapPin className="w-8 h-8 text-zinc-600" />
              <span className="text-sm font-semibold text-zinc-200">
                Select a folder from the queue to assign a representative GPS pin
              </span>
            </div>
          ) : (
            <>
              {/* Representative Media Preview Card */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3 flex flex-col sm:flex-row gap-3">
                <div className="relative w-full sm:w-48 h-32 rounded-lg overflow-hidden bg-black border border-zinc-800 shrink-0 flex items-center justify-center">
                  {repThumbUrl ? (
                    <img
                      src={repThumbUrl}
                      alt={activeRepPoint.video.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-zinc-500 gap-1">
                      {activeRepPoint.isPhotoItem ? (
                        <ImageIcon className="w-7 h-7" />
                      ) : (
                        <VideoIcon className="w-7 h-7" />
                      )}
                      <span className="text-[10px] font-mono">No preview cached</span>
                    </div>
                  )}

                  {activeTask.items.length > 1 && (
                    <div className="absolute bottom-1.5 inset-x-1.5 flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => handleCycleRep(-1)}
                        className="p-1 rounded bg-black/75 hover:bg-black text-white border border-zinc-700/80 cursor-pointer"
                        title="Previous item in folder"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-1.5 py-0.5 rounded bg-black/80 text-[9.5px] font-mono text-zinc-200 tabular-nums">
                        Item {activeRepIndex + 1} / {activeTask.items.length.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCycleRep(1)}
                        className="p-1 rounded bg-black/75 hover:bg-black text-white border border-zinc-700/80 cursor-pointer"
                        title="Next item in folder"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-white truncate" title={activeRepPoint.video.name}>
                        {activeRepPoint.video.name}
                      </div>
                      {onPlayMedia && (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayMedia(
                              activeTask.items,
                              activeRepPoint,
                              `${activeTask.folderName} (${activeTask.items.length} unassigned)`,
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-600/85 hover:bg-blue-500 text-white text-[10.5px] font-semibold cursor-pointer shrink-0"
                          title="Play or inspect this folder's items to verify where it was filmed"
                        >
                          <Play className="w-3 h-3" />
                          <span>Inspect Media</span>
                        </button>
                      )}
                    </div>
                    <div className="text-[10.5px] font-mono text-zinc-400 truncate mt-0.5" title={activeTask.folderKey}>
                      {activeRepPoint.folderPath || activeTask.folderKey}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-zinc-300">
                      <span className="inline-flex items-center gap-1 font-mono bg-zinc-950 border border-zinc-800 px-1.5 py-0.5 rounded">
                        <Clock className="w-3 h-3 text-sky-400" />
                        {activeRepPoint.timestampMs > 0
                          ? new Date(activeRepPoint.timestampMs).toLocaleString()
                          : "Unknown timestamp"}
                      </span>
                      {!activeRepPoint.isPhotoItem && activeRepPoint.video.duration > 0 && (
                        <span className="font-mono text-zinc-400">
                          {formatDuration(activeRepPoint.video.duration)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-purple-950/35 border border-purple-500/30 text-[11px]">
                    <span className="text-purple-200 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span>
                        1 representative pin unlocks Calculated GPS for{" "}
                        <strong className="text-white">
                          ~{activeTask.estimatedCoverCount.toLocaleString()}
                        </strong>{" "}
                        of {activeTask.items.length.toLocaleString()} items in this{" "}
                        {activeTask.clusterCount > 1 ? "cluster" : "folder"}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Nearest-in-Time Known GPS Neighbor Suggestions */}
              {(activeTask.neighborBefore || activeTask.neighborAfter) && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-2.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Nearest-in-Time Located Media (1-Click Match)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeTask.neighborBefore && (
                      <button
                        type="button"
                        onClick={() => applyCoordsSelection(activeTask.neighborBefore!.point.coords, 11)}
                        className="text-left p-2 rounded-lg bg-zinc-950/85 hover:bg-emerald-950/50 border border-zinc-800 hover:border-emerald-500/50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-emerald-300">
                          <span>Before (-{formatTimeDeltaShort(activeTask.neighborBefore.deltaMs)})</span>
                          <span className="underline">Use Location</span>
                        </div>
                        <div className="text-xs font-semibold text-white truncate mt-0.5">
                          {activeTask.neighborBefore.point.locationLabel}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-400 truncate">
                          {activeTask.neighborBefore.point.coords.lat.toFixed(4)},{" "}
                          {activeTask.neighborBefore.point.coords.lng.toFixed(4)}
                        </div>
                      </button>
                    )}
                    {activeTask.neighborAfter && (
                      <button
                        type="button"
                        onClick={() => applyCoordsSelection(activeTask.neighborAfter!.point.coords, 11)}
                        className="text-left p-2 rounded-lg bg-zinc-950/85 hover:bg-emerald-950/50 border border-zinc-800 hover:border-emerald-500/50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-sky-300">
                          <span>After (+{formatTimeDeltaShort(activeTask.neighborAfter.deltaMs)})</span>
                          <span className="underline">Use Location</span>
                        </div>
                        <div className="text-xs font-semibold text-white truncate mt-0.5">
                          {activeTask.neighborAfter.point.locationLabel}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-400 truncate">
                          {activeTask.neighborAfter.point.coords.lat.toFixed(4)},{" "}
                          {activeTask.neighborAfter.point.coords.lng.toFixed(4)}
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Fast Location Picker (Offline City Search, GPS Paste, Map Click, Recent Places) */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <MapPin className="w-3.5 h-3.5 text-sky-400" />
                    <span>Pick Location for {activeTask.folderName}</span>
                  </div>
                  <span className="text-[10px] text-zinc-400">
                    {pickOnMapActive
                      ? "Tip: Click anywhere on the World Map window to drop coordinates here"
                      : "Enable Map Click Sync above to pick directly from the map"}
                  </span>
                </div>

                {/* Search Offline Cities or Paste Coordinates / Google Maps URL */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={quickSearch}
                    onChange={(e) => setQuickSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && parsedCoordInput) {
                        e.preventDefault();
                        applyCoordsSelection(parsedCoordInput, 12);
                        setQuickSearch("");
                      } else if (e.key === "Enter" && cityResults.length > 0) {
                        e.preventDefault();
                        const hit = cityResults[0];
                        applyCoordsSelection({ lat: hit.lat, lng: hit.lng }, hit.zoom);
                        setQuickSearch("");
                      }
                    }}
                    placeholder="Type city, country, coordinates (35.625, 139.775), DMS, or Google Maps URL..."
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-sky-500"
                  />
                  {quickSearch && (
                    <button
                      type="button"
                      onClick={() => setQuickSearch("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {parsedCoordInput && (
                  <button
                    type="button"
                    onClick={() => {
                      applyCoordsSelection(parsedCoordInput, 12);
                      setQuickSearch("");
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg bg-sky-950/50 hover:bg-sky-900/60 border border-sky-500/45 flex items-center justify-between gap-2 text-xs text-sky-100 cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 font-mono">
                      <Crosshair className="w-3.5 h-3.5 text-sky-400" />
                      Use Coordinates: {parsedCoordInput.lat.toFixed(6)}, {parsedCoordInput.lng.toFixed(6)}
                    </span>
                    <span className="text-[10px] font-semibold">Apply &amp; Fly</span>
                  </button>
                )}

                {searchingCities && (
                  <div className="text-[11px] text-zinc-400 flex items-center gap-1.5 px-1">
                    <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                    <span>Searching cached city &amp; region index...</span>
                  </div>
                )}

                {cityResults.length > 0 && (
                  <div className="bg-zinc-950 border border-zinc-800 rounded-lg max-h-40 overflow-y-auto divide-y divide-zinc-800/70">
                    {cityResults.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        onClick={() => {
                          applyCoordsSelection({ lat: hit.lat, lng: hit.lng }, hit.zoom);
                          setQuickSearch("");
                        }}
                        className="w-full text-left px-2.5 py-1.5 hover:bg-sky-950/45 flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-zinc-100 font-medium truncate">{hit.name}</div>
                          <div className="text-[10px] text-zinc-500 truncate">{hit.subLabel}</div>
                        </div>
                        <span className="text-[10px] font-mono text-zinc-400 shrink-0 tabular-nums">
                          {hit.lat.toFixed(3)}, {hit.lng.toFixed(3)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Direct Lat / Lng / Altitude Inputs */}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-mono text-zinc-400 mb-0.5">
                      Latitude
                    </label>
                    <input
                      type="text"
                      value={latText}
                      onChange={(e) => setLatText(e.target.value)}
                      onBlur={commitManualLatLng}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitManualLatLng();
                      }}
                      placeholder="e.g. 35.676200"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono text-zinc-400 mb-0.5">
                      Longitude
                    </label>
                    <input
                      type="text"
                      value={lngText}
                      onChange={(e) => setLngText(e.target.value)}
                      onBlur={commitManualLatLng}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitManualLatLng();
                      }}
                      placeholder="e.g. 139.650300"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono text-zinc-400 mb-0.5">
                      Altitude (m, opt)
                    </label>
                    <input
                      type="text"
                      value={altText}
                      onChange={(e) => setAltText(e.target.value)}
                      placeholder="optional"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                {coordsInput && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-sky-950/35 border border-sky-500/35 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-sky-100 truncate">
                        {previewGeo?.label || "Selected Coordinates"}
                      </div>
                      <div className="text-[10px] font-mono text-sky-300/80 tabular-nums">
                        {coordsInput.lat.toFixed(6)}, {coordsInput.lng.toFixed(6)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onFlyMapTo(coordsInput, 11)}
                        className="px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10.5px] text-zinc-200 cursor-pointer"
                      >
                        Fly Map Here
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCoordsInput(null);
                          setLatText("");
                          setLngText("");
                          onClearExternalCoords();
                        }}
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                        title="Clear selected coordinates"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Recent Locations Quick Strip */}
                {recentPlaces.length > 0 && (
                  <div className="pt-1 space-y-1">
                    <div className="flex items-center gap-1 text-[10px] font-mono text-zinc-400">
                      <History className="w-3 h-3 text-zinc-500" />
                      <span>Recent Locations (1-Click Reuse):</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {recentPlaces.map((p, i) => (
                        <button
                          key={`${p.lat}-${p.lng}-${i}`}
                          type="button"
                          onClick={() => applyCoordsSelection({ lat: p.lat, lng: p.lng }, 10)}
                          className="px-2 py-1 rounded-md bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 hover:border-sky-500/50 text-[10.5px] text-zinc-200 truncate max-w-[200px] cursor-pointer transition-colors"
                          title={`${p.label} (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Assignment Options & Commit Action */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignScope("representative")}
                    className={`text-left p-2 rounded-lg border cursor-pointer transition-colors ${
                      assignScope === "representative"
                        ? "bg-emerald-950/45 border-emerald-500/60 text-emerald-100"
                        : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <div className="text-xs font-semibold flex items-center justify-between">
                      <span>Pin Representative Only (1 item)</span>
                      {assignScope === "representative" && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                    </div>
                    <div className="text-[10px] opacity-80 mt-0.5">
                      Minimum pins. Calculated GPS propagates to sibling items by time.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAssignScope("cluster")}
                    className={`text-left p-2 rounded-lg border cursor-pointer transition-colors ${
                      assignScope === "cluster"
                        ? "bg-sky-950/45 border-sky-500/60 text-sky-100"
                        : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <div className="text-xs font-semibold flex items-center justify-between">
                      <span>Pin All {activeTask.items.length.toLocaleString()} Items in {activeTask.clusterCount > 1 ? "Cluster" : "Folder"}</span>
                      {assignScope === "cluster" && <Check className="w-3.5 h-3.5 text-sky-400" />}
                    </div>
                    <div className="text-[10px] opacity-80 mt-0.5">
                      Marks every item in this group directly as a manual GPS pin.
                    </div>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5 text-[11px] text-zinc-300">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoAdvance}
                        onChange={(e) => setAutoAdvance(e.target.checked)}
                        className="rounded border-zinc-700 accent-emerald-500"
                      />
                      <span>Auto-advance to next folder after Assign</span>
                    </label>

                    {isDesktop && exifStatus?.available && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer" title="Also write GPS coordinates permanently into EXIF/QuickTime metadata using ExifTool">
                        <input
                          type="checkbox"
                          checked={writeExifOnSave}
                          onChange={(e) => setWriteExifOnSave(e.target.checked)}
                          className="rounded border-zinc-700 accent-amber-500"
                        />
                        <span>Also write EXIF to disk</span>
                      </label>
                    )}
                  </div>
                </div>

                {statusFeedback && (
                  <div
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] border ${
                      statusFeedback.kind === "success"
                        ? "bg-emerald-950/50 border-emerald-500/45 text-emerald-200"
                        : statusFeedback.kind === "error"
                          ? "bg-rose-950/50 border-rose-500/45 text-rose-200"
                          : "bg-sky-950/50 border-sky-500/45 text-sky-200"
                    }`}
                  >
                    {statusFeedback.text}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSkippedTaskKeys((prev) => {
                        const next = new Set(prev);
                        next.add(activeTask.taskKey);
                        return next;
                      });
                      advanceToNextTask(activeTask.taskKey);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer transition-colors"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Skip Folder</span>
                  </button>

                  <button
                    type="button"
                    disabled={!coordsInput || saving}
                    onClick={() => void handleAssignLocation()}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold shadow cursor-pointer transition-colors"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Saving GPS &amp; Recalculating...</span>
                      </>
                    ) : (
                      <>
                        <MapPin className="w-4 h-4" />
                        <span>
                          {assignScope === "representative"
                            ? `Assign Representative${autoAdvance ? " & Next Folder" : ""}`
                            : `Assign All ${activeTask.items.length.toLocaleString()} Items${autoAdvance ? " & Next" : ""}`}
                        </span>
                        {autoAdvance && <ArrowRight className="w-3.5 h-3.5" />}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default GpsAssignmentManagerWindow;
