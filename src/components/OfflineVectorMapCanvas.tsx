import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import type { MapCameraLink } from "../multiscreen/mapCameraLink";
import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from "react";
import { Plus, Minus, Globe, Layers } from "lucide-react";
import {
  OfflineCity,
  OfflineMapBundle,
  SvecLayer,
  getOfflineMapBundle,
  subscribeOfflineMapBundle,
} from "../map/offlineMapData";
import { GpsCoordinates } from "../gpsUtils";
import { BERMUDA_TRIANGLE_VERTICES } from "../map/bermudaTriangle";
import { getDecodedMapImage } from "./mapThumbnailHelper";
import {
  getMapThumbScale,
  subscribeMapThumbScale,
} from "./mapThumbScale";
import {
  drawThumbFilmstripButton,
  filmstripButtonTitle,
  drawVideoTriangle,
  isOnThumbButton,
  thumbFilmstripButton,
} from "./MapThumbMarks";
import {
  WheelMomentumController,
  getWheelPhysicsConfig,
} from "../wheelPhysicsSettings";

export type OfflineMapTheme = "dark" | "atlas" | "blueprint" | "real";

export interface OfflineMapPinCluster {
  key: string;
  coords: GpsCoordinates;
  itemCount: number;
  hasReal: boolean;
  hasCalculated: boolean;
  isUnassigned?: boolean;
  isOcean: boolean;
  primaryLabel: string;
  primarySubLabel: string;
}

export interface OfflineMapCameraTarget {
  coords: GpsCoordinates;
  zoom?: number;
  seq: number;
  durationMs?: number;
  focusXFrac?: number;
  focusYFrac?: number;
}

export interface OfflineMapFitTarget {
  points: GpsCoordinates[];
  seq: number;
}

export interface OfflineMapLayerOptions {
  showRoads: boolean;
  showUrban: boolean;
  showLabels: boolean;
  showGrid: boolean;
}

export interface OfflineMapBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  zoom: number;
}

export interface OfflineMapCameraSnapshot {
  lat: number;
  lng: number;
  zoom: number;
}

export type OfflineMapInteractionMode = "pan" | "box-zoom" | "polygon";

export interface MapScreenThumbRect {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisibleMapThumbEntry {
  key: string;
  members: OfflineMapPinCluster[];
  itemCount: number;
  primaryLabel: string;
  primarySubLabel: string;
  x: number;
  y: number;
  thumbRect: MapScreenThumbRect;
}

export interface VisibleMapThumbSnapshot {
  width: number;
  height: number;
  items: VisibleMapThumbEntry[];
}

export interface OfflineMapHoverPayload {
  members: OfflineMapPinCluster[];
  itemCount: number;
  primaryLabel: string;
  primarySubLabel: string;
  x: number;
  y: number;
  width: number;
  height: number;
  thumbRect?: MapScreenThumbRect;
  allThumbRects?: MapScreenThumbRect[];
}

const camKey = (c: { mx: number; my: number; zoom: number }) =>
  `${c.mx.toFixed(9)},${c.my.toFixed(9)},${c.zoom.toFixed(4)}`;

/** Whatever moved the camera, it stays inside the world: outside of it, drawing would never finish. */
const keepCameraInWorld = (cam: { mx: number; my: number; zoom: number }): void => {
  if (!Number.isFinite(cam.zoom)) cam.zoom = 2.2;
  cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom));
  cam.mx = Number.isFinite(cam.mx) ? ((cam.mx % 1) + 1) % 1 : 0.5;
  cam.my = Number.isFinite(cam.my) ? Math.max(0, Math.min(1, cam.my)) : latToMercY(20);
};

interface OfflineVectorMapCanvasProps {
  theme: OfflineMapTheme;
  layerOptions: OfflineMapLayerOptions;
  clusters: OfflineMapPinCluster[];
  selectedClusterKey: string | null;
  /** Where the selected item is, for one that has no cluster of its own. */
  selectedCoords?: GpsCoordinates | null;
  onSelectCluster: (clusterKey: string | null) => void;
  /** Right-click on a pin or thumbnail. */
  onContextMenuCluster?: (e: React.MouseEvent, members: OfflineMapPinCluster[]) => void;
  /** Adds a filmstrip button to every thumbnail, which plays all of its items. */
  onPlayGroup?: (members: OfflineMapPinCluster[]) => void;
  /** Whether a video is among the items, which puts a triangle on the thumbnail. */
  hasClusterVideo?: (clusterKey: string) => boolean;
  cameraTarget?: OfflineMapCameraTarget | null;
  fitTarget?: OfflineMapFitTarget | null;
  initialCamera?: OfflineMapCameraSnapshot | null;
  onCameraChange?: (camera: OfflineMapCameraSnapshot) => void;
  onBundleStatusChange?: (bundle: OfflineMapBundle) => void;
  onBoundsChange?: (bounds: OfflineMapBounds) => void;
  renderSelectedPopup?: (screenPos: { x: number; y: number; width: number; height: number }) => React.ReactNode;
  interactionMode?: OfflineMapInteractionMode;
  onInteractionModeChange?: (mode: OfflineMapInteractionMode) => void;
  polygon?: GpsCoordinates[];
  onPolygonChange?: (pts: GpsCoordinates[]) => void;
  isPolygonClosed?: boolean;
  onPolygonClosedChange?: (closed: boolean) => void;
  pinDisplayMode?: "pins" | "thumbnails";
  animateThumbnails?: boolean;
  thumbTick?: number;
  getClusterThumbUrl?: (cluster: OfflineMapPinCluster, shuffleIdx: number) => string | null;
  onHoverClusterChange?: (payload: OfflineMapHoverPayload | null) => void;
  hideBuiltinTooltip?: boolean;
  arcFrom?: GpsCoordinates | null;
  arcTo?: GpsCoordinates | null;
  arcIsFlight?: boolean;
  arcFlightDurationMs?: number;
  activePulseCoords?: GpsCoordinates | null;
  onActivePulseScreenPos?: (pos: { x: number; y: number } | null) => void;
  onMapMoveOrZoomOut?: (reason: "pan" | "zoom-out") => void;
  visibleThumbsGetterRef?: React.MutableRefObject<(() => VisibleMapThumbSnapshot | null) | null>;
  locationPicker?: { active: boolean; coords: GpsCoordinates | null; label?: string } | null;
  onPickLocation?: (coords: GpsCoordinates) => void;
  /** Marks the exact place that was searched for with a crosshair. */
  searchMarker?: GpsCoordinates | null;
  /** Shares the camera with another view of the same map, under this view's id. */
  cameraLink?: MapCameraLink | null;
  cameraLinkId?: string;
}

interface ThemePalette {
  ocean: string;
  oceanGrid: string;
  landBase: string;
  landTints: string[];
  coastline: string;
  countryBorder: string;
  stateBorder: string;
  urbanFill: string;
  urbanStroke: string;
  lakeFill: string;
  lakeStroke: string;
  riverStroke: string;
  roadMajor: string;
  roadMajorCasing: string;
  roadSecondary: string;
  roadBeltway: string;
  roadLocal: string;
  roadFerry: string;
  countryLabel: string;
  countryHalo: string;
  oceanLabel: string;
  cityLabel: string;
  cityCapLabel: string;
  cityHalo: string;
  cityDot: string;
  cityCapDot: string;
  airportColor: string;
  roadShieldBg: string;
  roadShieldBorder: string;
  roadShieldText: string;
  uiBg: string;
  uiBorder: string;
  uiText: string;
}

const THEMES: Record<OfflineMapTheme, ThemePalette> = {
  dark: {
    ocean: "#0a1322",
    oceanGrid: "rgba(148, 163, 184, 0.08)",
    landBase: "#162133",
    landTints: [
      "#172235",
      "#192539",
      "#162334",
      "#1a263b",
      "#182233",
      "#1b283d",
      "#172438",
      "#192336",
      "#162030",
    ],
    coastline: "#334c70",
    countryBorder: "#40587c",
    stateBorder: "rgba(100, 128, 168, 0.38)",
    urbanFill: "rgba(56, 78, 112, 0.55)",
    urbanStroke: "rgba(96, 125, 168, 0.3)",
    lakeFill: "#0c1c31",
    lakeStroke: "#2c4b75",
    riverStroke: "rgba(56, 146, 214, 0.48)",
    roadMajor: "#f5b041",
    roadMajorCasing: "rgba(10, 19, 34, 0.85)",
    roadSecondary: "#d9822b",
    roadBeltway: "#f7c96e",
    roadLocal: "rgba(148, 163, 184, 0.48)",
    roadFerry: "rgba(56, 189, 248, 0.52)",
    countryLabel: "rgba(186, 204, 228, 0.72)",
    countryHalo: "rgba(10, 19, 34, 0.9)",
    oceanLabel: "rgba(96, 165, 250, 0.34)",
    cityLabel: "#dbeafe",
    cityCapLabel: "#ffffff",
    cityHalo: "rgba(9, 15, 26, 0.92)",
    cityDot: "#93c5fd",
    cityCapDot: "#f8fafc",
    airportColor: "#7dd3fc",
    roadShieldBg: "#1e293b",
    roadShieldBorder: "#d9822b",
    roadShieldText: "#fde68a",
    uiBg: "rgba(15, 23, 42, 0.88)",
    uiBorder: "rgba(71, 85, 105, 0.65)",
    uiText: "#e2e8f0",
  },
  atlas: {
    ocean: "#c8e0f4",
    oceanGrid: "rgba(30, 64, 115, 0.1)",
    landBase: "#efeadd",
    landTints: [
      "#f2eee2",
      "#ebe6d8",
      "#eef0e2",
      "#f5ede1",
      "#e8eee3",
      "#f3ece4",
      "#eaefe8",
      "#f0ebe0",
      "#e9ecf0",
    ],
    coastline: "#6990b5",
    countryBorder: "#9e9887",
    stateBorder: "rgba(130, 124, 110, 0.45)",
    urbanFill: "rgba(218, 204, 186, 0.72)",
    urbanStroke: "rgba(176, 160, 138, 0.45)",
    lakeFill: "#b7d6f0",
    lakeStroke: "#6d98bf",
    riverStroke: "rgba(76, 138, 194, 0.68)",
    roadMajor: "#ea7f2e",
    roadMajorCasing: "rgba(255, 252, 245, 0.9)",
    roadSecondary: "#e0a54e",
    roadBeltway: "#d45d2a",
    roadLocal: "rgba(125, 119, 106, 0.52)",
    roadFerry: "rgba(42, 117, 173, 0.55)",
    countryLabel: "rgba(74, 68, 56, 0.78)",
    countryHalo: "rgba(248, 245, 236, 0.88)",
    oceanLabel: "rgba(37, 89, 140, 0.52)",
    cityLabel: "#2d2a24",
    cityCapLabel: "#11100d",
    cityHalo: "rgba(247, 244, 236, 0.92)",
    cityDot: "#524c41",
    cityCapDot: "#b91c1c",
    airportColor: "#1d4ed8",
    roadShieldBg: "#fffbeb",
    roadShieldBorder: "#b45309",
    roadShieldText: "#78350f",
    uiBg: "rgba(250, 247, 240, 0.92)",
    uiBorder: "rgba(148, 140, 124, 0.65)",
    uiText: "#1e293b",
  },
  blueprint: {
    ocean: "#071a33",
    oceanGrid: "rgba(56, 189, 248, 0.14)",
    landBase: "#0c274a",
    landTints: [
      "#0d294d",
      "#0c2547",
      "#0e2b52",
      "#0b2444",
      "#0d2a4f",
      "#0c2649",
      "#0e2d54",
      "#0c274a",
      "#0b2342",
    ],
    coastline: "#38bdf8",
    countryBorder: "rgba(56, 189, 248, 0.75)",
    stateBorder: "rgba(125, 211, 252, 0.36)",
    urbanFill: "rgba(14, 116, 144, 0.32)",
    urbanStroke: "rgba(56, 189, 248, 0.35)",
    lakeFill: "#06172d",
    lakeStroke: "#0ea5e9",
    riverStroke: "rgba(56, 189, 248, 0.55)",
    roadMajor: "#e0f2fe",
    roadMajorCasing: "rgba(7, 26, 51, 0.9)",
    roadSecondary: "rgba(125, 211, 252, 0.8)",
    roadBeltway: "#7dd3fc",
    roadLocal: "rgba(56, 189, 248, 0.38)",
    roadFerry: "rgba(34, 211, 238, 0.55)",
    countryLabel: "rgba(186, 230, 253, 0.82)",
    countryHalo: "rgba(7, 26, 51, 0.9)",
    oceanLabel: "rgba(56, 189, 248, 0.38)",
    cityLabel: "#bae6fd",
    cityCapLabel: "#ffffff",
    cityHalo: "rgba(7, 26, 51, 0.95)",
    cityDot: "#38bdf8",
    cityCapDot: "#f0f9ff",
    airportColor: "#22d3ee",
    roadShieldBg: "#082f49",
    roadShieldBorder: "#38bdf8",
    roadShieldText: "#e0f2fe",
    uiBg: "rgba(7, 26, 51, 0.9)",
    uiBorder: "rgba(56, 189, 248, 0.45)",
    uiText: "#e0f2fe",
  },
  real: {
    ocean: "#092748",
    oceanGrid: "rgba(186, 230, 253, 0.08)",
    landBase: "#3f6340",
    landTints: [
      "#416640",
      "#4c6f46",
      "#597a4b",
      "#3a5f3c",
      "#6b7f52",
      "#486b42",
      "#537349",
      "#3d6241",
      "#5c784d",
    ],
    coastline: "rgba(255, 255, 255, 0.35)",
    countryBorder: "rgba(255, 255, 255, 0.32)",
    stateBorder: "rgba(255, 255, 255, 0.18)",
    urbanFill: "rgba(180, 174, 158, 0.42)",
    urbanStroke: "rgba(220, 214, 198, 0.28)",
    lakeFill: "#0e436f",
    lakeStroke: "rgba(110, 185, 224, 0.45)",
    riverStroke: "rgba(56, 162, 214, 0.62)",
    roadMajor: "rgba(251, 191, 36, 0.9)",
    roadMajorCasing: "rgba(15, 23, 42, 0.6)",
    roadSecondary: "rgba(245, 158, 11, 0.72)",
    roadBeltway: "rgba(253, 224, 71, 0.85)",
    roadLocal: "rgba(226, 232, 240, 0.38)",
    roadFerry: "rgba(125, 211, 252, 0.55)",
    countryLabel: "rgba(255, 255, 255, 0.86)",
    countryHalo: "rgba(10, 20, 30, 0.85)",
    oceanLabel: "rgba(186, 230, 253, 0.46)",
    cityLabel: "#f8fafc",
    cityCapLabel: "#ffffff",
    cityHalo: "rgba(5, 14, 24, 0.9)",
    cityDot: "#e2e8f0",
    cityCapDot: "#fde047",
    airportColor: "#bae6fd",
    roadShieldBg: "rgba(15, 23, 42, 0.88)",
    roadShieldBorder: "#f59e0b",
    roadShieldText: "#fef3c7",
    uiBg: "rgba(10, 18, 30, 0.88)",
    uiBorder: "rgba(100, 116, 139, 0.55)",
    uiText: "#f1f5f9",
  },
};

// Bounded LRU cache for optional online Esri World Imagery satellite tiles (Real World theme)
const MAX_SAT_TILES = 480;
const MAX_VISIBLE_SAT_TILES = 128;
const SAT_TILE_RETRY_MS = 15_000;
interface SatTileRecord {
  img: HTMLImageElement;
  status: "loading" | "ok" | "err";
  errAt?: number;
  waiters: Array<() => void>;
}
// Pinned world base levels (z=0: 1 tile, z=1: 4 tiles) so scaled real imagery never gets evicted
const satTileBaseCache = new Map<string, SatTileRecord>();
const satTileCache = new Map<string, SatTileRecord>();

function getSatTileRecord(z: number, wx: number, y: number, touchLru: boolean): SatTileRecord | undefined {
  const key = `${z}/${y}/${wx}`;
  const base = satTileBaseCache.get(key);
  if (base) return base;
  const existing = satTileCache.get(key);
  if (existing && touchLru) {
    satTileCache.delete(key);
    satTileCache.set(key, existing);
  }
  return existing;
}

function getCachedSatelliteTile(z: number, x: number, y: number): HTMLImageElement | null {
  const maxIdx = Math.pow(2, z);
  if (y < 0 || y >= maxIdx) return null;
  const wx = ((x % maxIdx) + maxIdx) % maxIdx;
  const rec = getSatTileRecord(z, wx, y, true);
  if (rec && rec.status === "ok" && rec.img.complete && rec.img.naturalWidth > 0) {
    return rec.img;
  }
  return null;
}

function getSatelliteTile(z: number, x: number, y: number, onLoaded: () => void): HTMLImageElement | null {
  const maxIdx = Math.pow(2, z);
  if (y < 0 || y >= maxIdx) return null;
  const wx = ((x % maxIdx) + maxIdx) % maxIdx;
  const key = `${z}/${y}/${wx}`;
  const existing = getSatTileRecord(z, wx, y, true);
  if (existing) {
    if (existing.status === "ok" && existing.img.complete && existing.img.naturalWidth > 0) {
      return existing.img;
    }
    if (existing.status === "loading") {
      if (existing.waiters.length < 8 && !existing.waiters.includes(onLoaded)) {
        existing.waiters.push(onLoaded);
      }
      return null;
    }
    if (existing.status === "err" && Date.now() - (existing.errAt ?? 0) < SAT_TILE_RETRY_MS) {
      return null;
    }
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  const rec: SatTileRecord = { img, status: "loading", waiters: [onLoaded] };
  if (z <= 1) {
    satTileBaseCache.set(key, rec);
  } else {
    satTileCache.set(key, rec);
    if (satTileCache.size > MAX_SAT_TILES) {
      const oldest = satTileCache.keys().next().value;
      if (oldest !== undefined) satTileCache.delete(oldest);
    }
  }
  img.onload = () => {
    rec.status = img.naturalWidth > 0 ? "ok" : "err";
    if (rec.status === "err") rec.errAt = Date.now();
    const waiters = rec.waiters;
    rec.waiters = [];
    for (let i = 0; i < waiters.length; i++) waiters[i]();
  };
  img.onerror = () => {
    rec.status = "err";
    rec.errAt = Date.now();
    rec.waiters = [];
  };
  img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${wx}`;
  return null;
}

function ensureSatelliteBaseTiles(onLoaded: () => void): void {
  getSatelliteTile(0, 0, 0, onLoaded);
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      getSatelliteTile(1, x, y, onLoaded);
    }
  }
}

function getRealWorldBiomeColor(minLat: number, maxLat: number, minLng: number, maxLng: number, subtype: number): string {
  const lat = (minLat + maxLat) * 0.5;
  const lng = (minLng + maxLng) * 0.5;
  const absLat = Math.abs(lat);
  if (absLat > 70 || lat < -62) return "#e2ebf3";
  if ((lat > 14 && lat < 33 && lng > -16 && lng < 56) || (lat < -18 && lat > -32 && lng > 114 && lng < 142)) {
    return subtype % 2 === 0 ? "#c3a978" : "#b89c6a";
  }
  if (absLat < 16) return subtype % 2 === 0 ? "#2e5f36" : "#35683b";
  if (absLat < 52) return subtype % 3 === 0 ? "#4c7246" : subtype % 3 === 1 ? "#587d4c" : "#446841";
  return "#6e8670";
}

const MAX_LAT = 85.05112878;
const MIN_ZOOM = 1.15;
const MAX_ZOOM = 19;
const TILE_SIZE = 256;

function clampLat(lat: number): number {
  return Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
}

function wrapLng(lng: number): number {
  let x = ((lng + 180) % 360 + 360) % 360 - 180;
  if (x === -180 && lng > 0) x = 180;
  return x;
}

/** Projects longitude [-180, 180] -> normalized Web Mercator X [0, 1]. */
function lngToMercX(lng: number): number {
  return (lng + 180) / 360;
}

/** Projects latitude [-85.05, 85.05] -> normalized Web Mercator Y [0, 1]. */
function latToMercY(lat: number): number {
  const clamped = clampLat(lat);
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) / 2;
}

function mercXToLng(mx: number): number {
  return mx * 360 - 180;
}

function mercYToLat(my: number): number {
  const n = Math.PI - 2 * Math.PI * my;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function formatScaleBar(metersPerPx: number): { label: string; widthPx: number; imperialLabel: string; imperialWidthPx: number } {
  const niceStepsM = [
    10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000,
    200000, 500000, 1000000, 2000000, 5000000,
  ];
  const targetPx = 100;
  const rawM = metersPerPx * targetPx;
  let chosenM = niceStepsM[niceStepsM.length - 1];
  for (const s of niceStepsM) {
    if (s >= rawM * 0.6) {
      chosenM = s;
      break;
    }
  }
  const widthPx = Math.max(36, Math.min(150, chosenM / metersPerPx));
  const label = chosenM >= 1000 ? `${chosenM / 1000} km` : `${chosenM} m`;

  // Imperial companion
  const feetPerPx = metersPerPx * 3.28084;
  const milesPerPx = metersPerPx / 1609.344;
  let imperialLabel = "";
  let imperialWidthPx = widthPx;
  if (milesPerPx * targetPx >= 0.4) {
    const niceMi = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const rawMi = milesPerPx * targetPx;
    let chosenMi = niceMi[niceMi.length - 1];
    for (const s of niceMi) {
      if (s >= rawMi * 0.6) {
        chosenMi = s;
        break;
      }
    }
    imperialWidthPx = Math.max(36, Math.min(150, chosenMi / milesPerPx));
    imperialLabel = `${chosenMi} mi`;
  } else {
    const niceFt = [25, 50, 100, 200, 500, 1000, 2000];
    const rawFt = feetPerPx * targetPx;
    let chosenFt = niceFt[niceFt.length - 1];
    for (const s of niceFt) {
      if (s >= rawFt * 0.6) {
        chosenFt = s;
        break;
      }
    }
    imperialWidthPx = Math.max(36, Math.min(150, chosenFt / feetPerPx));
    imperialLabel = `${chosenFt} ft`;
  }

  return { label, widthPx, imperialLabel, imperialWidthPx };
}

function chooseGridStepDeg(zoom: number): number {
  if (zoom >= 15) return 0.002;
  if (zoom >= 13.5) return 0.01;
  if (zoom >= 11.5) return 0.05;
  if (zoom >= 9.5) return 0.25;
  if (zoom >= 7.5) return 1;
  if (zoom >= 5.5) return 2;
  if (zoom >= 4) return 5;
  if (zoom >= 2.5) return 15;
  return 30;
}

interface ScreenCluster {
  key: string;
  x: number;
  y: number;
  coords: GpsCoordinates;
  itemCount: number;
  hasReal: boolean;
  hasCalculated: boolean;
  isUnassigned?: boolean;
  isOcean: boolean;
  primaryLabel: string;
  primarySubLabel: string;
  members: OfflineMapPinCluster[];
  thumbRect?: { x: number; y: number; w: number; h: number };
}

interface Box2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: Box2D, b: Box2D): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

const OfflineVectorMapCanvas: React.FC<OfflineVectorMapCanvasProps> = ({
  theme,
  layerOptions,
  clusters,
  selectedClusterKey,
  selectedCoords = null,
  onSelectCluster,
  onContextMenuCluster,
  onPlayGroup,
  hasClusterVideo,
  cameraTarget,
  fitTarget,
  initialCamera,
  onCameraChange,
  onBundleStatusChange,
  onBoundsChange,
  renderSelectedPopup,
  interactionMode = "pan",
  onInteractionModeChange,
  polygon = [],
  onPolygonChange,
  isPolygonClosed = false,
  onPolygonClosedChange,
  pinDisplayMode = "pins",
  animateThumbnails = false,
  thumbTick = 0,
  getClusterThumbUrl,
  onHoverClusterChange,
  hideBuiltinTooltip = false,
  arcFrom = null,
  arcTo = null,
  arcIsFlight = false,
  arcFlightDurationMs = 2600,
  activePulseCoords = null,
  onActivePulseScreenPos,
  onMapMoveOrZoomOut,
  visibleThumbsGetterRef,
  locationPicker = null,
  searchMarker = null,
  onPickLocation,
  cameraLink = null,
  cameraLinkId = "map",
}) => {
  const surfaceWin = useSurfaceWindow();
  const onHoverClusterRef = useRef(onHoverClusterChange);
  onHoverClusterRef.current = onHoverClusterChange;
  const onMapMoveOrZoomOutRef = useRef(onMapMoveOrZoomOut);
  onMapMoveOrZoomOutRef.current = onMapMoveOrZoomOut;
  const onPlayGroupRef = useRef(onPlayGroup);
  onPlayGroupRef.current = onPlayGroup;
  const hasClusterVideoRef = useRef(hasClusterVideo);
  hasClusterVideoRef.current = hasClusterVideo;
  /** The thumbnail whose filmstrip button is under the mouse. */
  const hoveredButtonKeyRef = useRef<string | null>(null);
  const locationPickerRef = useRef(locationPicker);
  locationPickerRef.current = locationPicker;
  const onPickLocationRef = useRef(onPickLocation);
  onPickLocationRef.current = onPickLocation;
  const getThumbUrlRef = useRef(getClusterThumbUrl);
  getThumbUrlRef.current = getClusterThumbUrl;
  const arcFromRef = useRef(arcFrom);
  arcFromRef.current = arcFrom;
  const arcToRef = useRef(arcTo);
  arcToRef.current = arcTo;
  const arcIsFlightRef = useRef(arcIsFlight);
  arcIsFlightRef.current = arcIsFlight;
  const arcFlightDurRef = useRef(arcFlightDurationMs);
  arcFlightDurRef.current = arcFlightDurationMs;
  const arcStartTimeRef = useRef<number>(0);
  const activePulseRef = useRef(activePulseCoords);
  activePulseRef.current = activePulseCoords;
  const onPulseScreenPosRef = useRef(onActivePulseScreenPos);
  onPulseScreenPosRef.current = onActivePulseScreenPos;
  const onBoundsChangeRef = useRef(onBoundsChange);
  onBoundsChangeRef.current = onBoundsChange;
  const onCameraChangeRef = useRef(onCameraChange);
  onCameraChangeRef.current = onCameraChange;
  const boundsEmitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBoundsKeyRef = useRef<string>("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const initZoom = initialCamera
    ? Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, initialCamera.zoom))
    : 2.2;
  const [bundle, setBundle] = useState<OfflineMapBundle>(() => getOfflineMapBundle());
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 800, height: 500 });
  const sizeRef = useRef(size);
  sizeRef.current = size;

  useEffect(() => {
    if (!visibleThumbsGetterRef) return;
    visibleThumbsGetterRef.current = () => {
      const s = sizeRef.current;
      const cards = thumbCardsRef.current;
      if (!cards || cards.length === 0 || s.width < 100 || s.height < 100) return null;
      const items: VisibleMapThumbEntry[] = [];
      for (let i = 0; i < cards.length; i++) {
        const sc = cards[i];
        if (!sc.thumbRect) continue;
        const r = sc.thumbRect;
        if (r.x + r.w < 0 || r.x > s.width || r.y + r.h < 0 || r.y > s.height) continue;
        items.push({
          key: sc.key,
          members: sc.members,
          itemCount: sc.itemCount,
          primaryLabel: sc.primaryLabel,
          primarySubLabel: sc.primarySubLabel,
          x: sc.x,
          y: sc.y,
          thumbRect: { key: sc.key, x: r.x, y: r.y, w: r.w, h: r.h },
        });
      }
      // Reading order (top-left to bottom-right)
      items.sort((a, b) => {
        const rowA = Math.round(a.thumbRect.y / 64);
        const rowB = Math.round(b.thumbRect.y / 64);
        if (rowA !== rowB) return rowA - rowB;
        return a.thumbRect.x - b.thumbRect.x;
      });
      return { width: s.width, height: s.height, items };
    };
    return () => {
      if (visibleThumbsGetterRef) visibleThumbsGetterRef.current = null;
    };
  }, [visibleThumbsGetterRef]);
  const [cursorCoords, setCursorCoords] = useState<GpsCoordinates | null>(null);
  const [hoveredCluster, setHoveredCluster] = useState<ScreenCluster | null>(null);
  const [hudZoom, setHudZoom] = useState(initZoom);
  const [selectedScreenPos, setSelectedScreenPos] = useState<{ x: number; y: number } | null>(null);

  // Live camera stored in ref for buttery 60fps pan/zoom with zero React re-render overhead
  const camRef = useRef({
    mx: initialCamera ? lngToMercX(wrapLng(initialCamera.lng)) : lngToMercX(0),
    my: initialCamera
      ? Math.max(0.05, Math.min(0.95, latToMercY(initialCamera.lat)))
      : latToMercY(20),
    zoom: initZoom,
  });

  const emitCameraSnapshotNow = useCallback(() => {
    if (!onCameraChangeRef.current) return;
    const cam = camRef.current;
    onCameraChangeRef.current({
      lat: mercYToLat(cam.my),
      lng: wrapLng(mercXToLng(cam.mx)),
      zoom: cam.zoom,
    });
  }, []);

  useEffect(() => {
    return () => {
      if (boundsEmitTimerRef.current) clearTimeout(boundsEmitTimerRef.current);
      // Leaving mid-flight: save where the camera was heading, not a half-way frame
      const anim = animRef.current;
      if (anim) {
        camRef.current.mx = ((anim.toMx % 1) + 1) % 1;
        camRef.current.my = anim.toMy;
        camRef.current.zoom = anim.toZoom;
      }
      emitCameraSnapshotNow();
    };
  }, [emitCameraSnapshotNow]);
  const animRef = useRef<{
    rafId: number;
    startTime: number;
    duration: number;
    fromMx: number;
    fromMy: number;
    fromZoom: number;
    toMx: number;
    toMy: number;
    toZoom: number;
  } | null>(null);

  const renderRafRef = useRef<number>(0);
  const screenClustersRef = useRef<ScreenCluster[]>([]);
  // Thumbnail cards in paint order (last = on top)
  const thumbCardsRef = useRef<ScreenCluster[]>([]);
  const hoveredKeyRef = useRef<string | null>(null);
  const panDismissSentRef = useRef(false);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startMx: number;
    startMy: number;
    moved: boolean;
  }>({ active: false, pointerId: -1, startX: 0, startY: 0, startMx: 0, startMy: 0, moved: false });
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchDistRef = useRef<number | null>(null);

  const lastCameraSeqRef = useRef<number>(-1);
  const lastFitSeqRef = useRef<number>(-1);

  const boxZoomRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  }>({ active: false, pointerId: -1, startX: 0, startY: 0, curX: 0, curY: 0 });
  const vertexDragRef = useRef<{
    active: boolean;
    pointerId: number;
    index: number;
  }>({ active: false, pointerId: -1, index: -1 });
  const polygonClickRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  }>({ active: false, pointerId: -1, startX: 0, startY: 0, moved: false });
  const hoveredVertexRef = useRef<number>(-1);
  const pickerDragRef = useRef<{
    active: boolean;
    pointerId: number;
  }>({ active: false, pointerId: -1 });
  const polygonRef = useRef<GpsCoordinates[]>(polygon);
  polygonRef.current = polygon;
  const isPolygonClosedRef = useRef<boolean>(isPolygonClosed);
  isPolygonClosedRef.current = isPolygonClosed;
  const interactionModeRef = useRef<OfflineMapInteractionMode>(interactionMode);
  interactionModeRef.current = interactionMode;

  const palette = THEMES[theme];

  /** The camera position that was last sent to, or received from, the linked view. */
  const linkedCamKeyRef = useRef("");

  // Subscribe to progressive offline vector bundle
  useEffect(() => {
    const unsub = subscribeOfflineMapBundle((next) => {
      setBundle(next);
      onBundleStatusChange?.(next);
    });
    return unsub;
  }, [onBundleStatusChange]);

  // Observe container resize (layout effect so the first paint already uses the real size)
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(100, Math.round(rect.width));
      const h = Math.max(100, Math.round(rect.height));
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    surfaceWin.addEventListener("resize", updateSize);
    return () => {
      ro.disconnect();
      surfaceWin.removeEventListener("resize", updateSize);
    };
  }, [surfaceWin]);

  // Build worldToScreen and cluster projection helper
  const projectPoint = useCallback(
    (lng: number, lat: number, cam = camRef.current, w = size.width, h = size.height) => {
      const worldPx = TILE_SIZE * Math.pow(2, cam.zoom);
      let dx = lngToMercX(lng) - cam.mx;
      // Pick closest wrapped copy
      if (dx > 0.5) dx -= 1;
      else if (dx < -0.5) dx += 1;
      const x = w / 2 + dx * worldPx;
      const y = h / 2 + (latToMercY(lat) - cam.my) * worldPx;
      return { x, y };
    },
    [size.width, size.height],
  );

  // Main Canvas draw function
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = size.width;
    const h = size.height;
    const dpr = Math.min(surfaceWin.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cam = camRef.current;
    keepCameraInWorld(cam);
    const worldPx = TILE_SIZE * Math.pow(2, cam.zoom);
    const invWorldPx = 1 / worldPx;

    // Viewport bounds in Mercator [0..1]
    const viewLeftMx = cam.mx - (w / 2) * invWorldPx;
    const viewRightMx = cam.mx + (w / 2) * invWorldPx;
    const viewTopMy = Math.max(0, cam.my - (h / 2) * invWorldPx);
    const viewBotMy = Math.min(1, cam.my + (h / 2) * invWorldPx);

    const minVisLat = mercYToLat(viewBotMy);
    const maxVisLat = mercYToLat(viewTopMy);
    const spanMx = viewRightMx - viewLeftMx;
    const minVisLng = spanMx >= 1 ? -180 : viewLeftMx * 360 - 180;
    const maxVisLng = spanMx >= 1 ? 180 : viewRightMx * 360 - 180;

    if (cameraLink && linkedCamKeyRef.current !== camKey(cam)) {
      const isFirst = linkedCamKeyRef.current === "";
      linkedCamKeyRef.current = camKey(cam);
      // The remote opens on the map's place, never the other way round.
      if (!isFirst || cameraLinkId === "map") {
        cameraLink.publish(cameraLinkId, { mx: cam.mx, my: cam.my, zoom: cam.zoom, width: w });
      }
    }

    if (onBoundsChangeRef.current || onCameraChangeRef.current) {
      const bKey = `${minVisLat.toFixed(3)},${maxVisLat.toFixed(3)},${minVisLng.toFixed(3)},${maxVisLng.toFixed(3)},${cam.zoom.toFixed(2)}`;
      if (bKey !== lastBoundsKeyRef.current) {
        lastBoundsKeyRef.current = bKey;
        if (boundsEmitTimerRef.current) clearTimeout(boundsEmitTimerRef.current);
        const snap: OfflineMapBounds = {
          minLat: minVisLat,
          maxLat: maxVisLat,
          minLng: minVisLng,
          maxLng: maxVisLng,
          zoom: cam.zoom,
        };
        boundsEmitTimerRef.current = setTimeout(() => {
          boundsEmitTimerRef.current = null;
          onBoundsChangeRef.current?.(snap);
          emitCameraSnapshotNow();
        }, 120);
      }
    }

    // Wrapped world offsets (-1, 0, +1) visible inside viewport
    const startWrap = Math.floor(viewLeftMx);
    const endWrap = Math.floor(viewRightMx);
    const wraps: number[] = [];
    for (let wr = startWrap; wr <= endWrap; wr++) {
      wraps.push(wr);
    }

    // Helper: check if a feature bbox overlaps any visible wrap
    const isBboxVisible = (
      fMinLng: number,
      fMinLat: number,
      fMaxLng: number,
      fMaxLat: number,
      wrapOffset: number,
    ): boolean => {
      if (fMaxLat < minVisLat || fMinLat > maxVisLat) return false;
      const fx1 = lngToMercX(fMinLng) + wrapOffset;
      const fx2 = lngToMercX(fMaxLng) + wrapOffset;
      return fx2 >= viewLeftMx && fx1 <= viewRightMx;
    };

    const drawPolygons = (
      layer: SvecLayer | null,
      getFill: (rank: number, subtype: number) => string | null,
      strokeStyle: string | null,
      lineWidth: number,
      minFeaturePx: number = 0,
      maxRank: number = 255,
    ) => {
      if (!layer) return;
      const invS = layer.invScale;
      const features = layer.features;
      const halfW = w / 2;
      const halfH = h / 2;
      const camMx = cam.mx;
      const camMy = cam.my;
      // Pixel stride skip for ultra-fast drawing when zoomed far out
      const minStepPx = cam.zoom < 5 ? 0.6 : 0.45;

      for (let wrIdx = 0; wrIdx < wraps.length; wrIdx++) {
        const wrapOff = wraps[wrIdx];
        for (let fi = 0; fi < features.length; fi++) {
          const ft = features[fi];
          if (ft.rank > maxRank) continue;
          if (!isBboxVisible(ft.minLng, ft.minLat, ft.maxLng, ft.maxLat, wrapOff)) continue;
          if (minFeaturePx > 0) {
            const fw = (lngToMercX(ft.maxLng) - lngToMercX(ft.minLng)) * worldPx;
            const fh = Math.abs(latToMercY(ft.minLat) - latToMercY(ft.maxLat)) * worldPx;
            if (fw < minFeaturePx && fh < minFeaturePx) continue;
          }
          const fill = getFill(ft.rank, ft.subtype);
          ctx.beginPath();
          for (let pi = 0; pi < ft.parts.length; pi++) {
            const pts = ft.parts[pi];
            const len = pts.length;
            if (len < 6) continue;
            let lastX = -1e9;
            let lastY = -1e9;
            let started = false;
            for (let k = 0; k < len; k += 2) {
              const lng = pts[k] * invS;
              const lat = pts[k + 1] * invS;
              const sx = halfW + (lngToMercX(lng) + wrapOff - camMx) * worldPx;
              const sy = halfH + (latToMercY(lat) - camMy) * worldPx;
              if (!started) {
                ctx.moveTo(sx, sy);
                lastX = sx;
                lastY = sy;
                started = true;
              } else {
                const isLast = k + 2 >= len;
                if (isLast || Math.abs(sx - lastX) >= minStepPx || Math.abs(sy - lastY) >= minStepPx) {
                  ctx.lineTo(sx, sy);
                  lastX = sx;
                  lastY = sy;
                }
              }
            }
            ctx.closePath();
          }
          if (fill) {
            ctx.fillStyle = fill;
            ctx.fill("evenodd");
          }
          if (strokeStyle) {
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
          }
        }
      }
    };

    const drawLines = (
      layer: SvecLayer | null,
      strokeStyle: string,
      lineWidth: number,
      maxRank: number = 255,
      filterFn?: (rank: number, subtype: number) => boolean,
      dash?: number[],
    ) => {
      if (!layer) return;
      const invS = layer.invScale;
      const features = layer.features;
      const halfW = w / 2;
      const halfH = h / 2;
      const camMx = cam.mx;
      const camMy = cam.my;
      const minStepPx = cam.zoom < 6 ? 0.8 : 0.45;

      ctx.beginPath();
      for (let wrIdx = 0; wrIdx < wraps.length; wrIdx++) {
        const wrapOff = wraps[wrIdx];
        for (let fi = 0; fi < features.length; fi++) {
          const ft = features[fi];
          if (ft.rank > maxRank) continue;
          if (filterFn && !filterFn(ft.rank, ft.subtype)) continue;
          if (!isBboxVisible(ft.minLng, ft.minLat, ft.maxLng, ft.maxLat, wrapOff)) continue;
          for (let pi = 0; pi < ft.parts.length; pi++) {
            const pts = ft.parts[pi];
            const len = pts.length;
            if (len < 4) continue;
            let lastX = -1e9;
            let lastY = -1e9;
            for (let k = 0; k < len; k += 2) {
              const lng = pts[k] * invS;
              const lat = pts[k + 1] * invS;
              const sx = halfW + (lngToMercX(lng) + wrapOff - camMx) * worldPx;
              const sy = halfH + (latToMercY(lat) - camMy) * worldPx;
              if (k === 0) {
                ctx.moveTo(sx, sy);
                lastX = sx;
                lastY = sy;
              } else {
                const isLast = k + 2 >= len;
                if (isLast || Math.abs(sx - lastX) >= minStepPx || Math.abs(sy - lastY) >= minStepPx) {
                  ctx.lineTo(sx, sy);
                  lastX = sx;
                  lastY = sy;
                }
              }
            }
          }
        }
      }
      ctx.save();
      if (dash) ctx.setLineDash(dash);
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.restore();
    };

    // 1. Ocean background (bathymetric gradient in Real World theme)
    if (theme === "real") {
      const oGrad = ctx.createLinearGradient(0, 0, 0, h);
      oGrad.addColorStop(0, "#1c436b");
      oGrad.addColorStop(0.25, "#0d2f56");
      oGrad.addColorStop(0.5, "#072244");
      oGrad.addColorStop(0.75, "#0d2f56");
      oGrad.addColorStop(1, "#1c436b");
      ctx.fillStyle = oGrad;
    } else {
      ctx.fillStyle = palette.ocean;
    }
    ctx.fillRect(0, 0, w, h);

    // 1b. Optional Real World satellite tile layer (automatically falls back to offline biomes when offline!)
    let drewAnySatTile = false;
    if (theme === "real") {
      const onSatLoaded = () => scheduleDrawRef.current();
      ensureSatelliteBaseTiles(onSatLoaded);

      // Pick the best tile zoom for the viewport and step down if the screen is very wide (e.g. ultrawide/4K)
      // so we always render scaled real-world imagery instead of dropping out to green/blue fallback.
      let tz = Math.max(0, Math.min(18, Math.floor(cam.zoom + 0.25)));
      while (tz > 0) {
        const n = Math.pow(2, tz);
        const sx0 = Math.floor(viewLeftMx * n);
        const sx1 = Math.floor(viewRightMx * n);
        const sy0 = Math.max(0, Math.floor(viewTopMy * n));
        const sy1 = Math.min(n - 1, Math.floor(viewBotMy * n));
        if ((sx1 - sx0 + 1) * (sy1 - sy0 + 1) <= MAX_VISIBLE_SAT_TILES) break;
        tz--;
      }

      const numTiles = Math.pow(2, tz);
      const tilePx = worldPx / numTiles;
      const startTx = Math.floor(viewLeftMx * numTiles);
      const endTx = Math.floor(viewRightMx * numTiles);
      const startTy = Math.max(0, Math.floor(viewTopMy * numTiles));
      const endTy = Math.min(numTiles - 1, Math.floor(viewBotMy * numTiles));

      const drawSatAncestor = (
        tx: number,
        ty: number,
        dx: number,
        dy: number,
        dw: number,
        dh: number,
      ): boolean => {
        const wrappedTx = ((tx % numTiles) + numTiles) % numTiles;
        for (let pz = tz - 1; pz >= 0; pz--) {
          const scale = Math.pow(2, tz - pz);
          const ptx = Math.floor(wrappedTx / scale);
          const pty = Math.floor(ty / scale);
          const ancImg = getCachedSatelliteTile(pz, ptx, pty);
          if (!ancImg) continue;
          const imgW = ancImg.naturalWidth || TILE_SIZE;
          const imgH = ancImg.naturalHeight || TILE_SIZE;
          const sw = imgW / scale;
          const sh = imgH / scale;
          const sx = (wrappedTx - ptx * scale) * sw;
          const sy = (ty - pty * scale) * sh;
          ctx.drawImage(ancImg, sx, sy, sw, sh, dx, dy, dw, dh);
          return true;
        }
        return false;
      };

      const prevSmoothing = ctx.imageSmoothingEnabled;
      const prevSmoothingQuality = ctx.imageSmoothingQuality;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "medium";

      for (let ty = startTy; ty <= endTy; ty++) {
        for (let tx = startTx; tx <= endTx; tx++) {
          const dx = w / 2 + (tx / numTiles - cam.mx) * worldPx;
          const dy = h / 2 + (ty / numTiles - cam.my) * worldPx;
          const tileImg = getSatelliteTile(tz, tx, ty, onSatLoaded);
          if (tileImg) {
            ctx.drawImage(tileImg, dx - 0.5, dy - 0.5, tilePx + 1, tilePx + 1);
            drewAnySatTile = true;
            continue;
          }
          // While loading (or if this tile failed at high zoom), draw cached parent/child imagery scaled seamlessly.
          const drewAncestor = drawSatAncestor(tx, ty, dx - 0.5, dy - 0.5, tilePx + 1, tilePx + 1);
          if (drewAncestor) drewAnySatTile = true;
          if (tz < 18) {
            const halfPx = tilePx * 0.5;
            const cBaseX = tx * 2;
            const cBaseY = ty * 2;
            for (let cy = 0; cy < 2; cy++) {
              for (let cx = 0; cx < 2; cx++) {
                const childImg = getCachedSatelliteTile(tz + 1, cBaseX + cx, cBaseY + cy);
                if (childImg) {
                  ctx.drawImage(childImg, dx + cx * halfPx - 0.5, dy + cy * halfPx - 0.5, halfPx + 1, halfPx + 1);
                  drewAnySatTile = true;
                }
              }
            }
          }
        }
      }

      ctx.imageSmoothingEnabled = prevSmoothing;
      ctx.imageSmoothingQuality = prevSmoothingQuality;
    }

    // 2. Graticule / Coordinate reference grid (subtle diagrammatic backdrop)
    if (layerOptions.showGrid) {
      const step = chooseGridStepDeg(cam.zoom);
      const minVisLng = mercXToLng(viewLeftMx);
      const maxVisLng = mercXToLng(viewRightMx);
      ctx.save();
      ctx.strokeStyle = palette.oceanGrid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const firstLng = Math.floor(minVisLng / step) * step;
      for (let lng = firstLng; lng <= maxVisLng + step; lng += step) {
        const sx = w / 2 + (lngToMercX(lng) - cam.mx) * worldPx;
        if (sx >= -1 && sx <= w + 1) {
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
        }
      }
      const firstLat = Math.max(-80, Math.floor(minVisLat / step) * step);
      const endLat = Math.min(80, Math.ceil(maxVisLat / step) * step);
      for (let lat = firstLat; lat <= endLat; lat += step) {
        const sy = h / 2 + (latToMercY(lat) - cam.my) * worldPx;
        if (sy >= -1 && sy <= h + 1) {
          ctx.moveTo(0, sy);
          ctx.lineTo(w, sy);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Use 1:10m layers once loaded and zoomed in (>= 4.2), fast 50m below
    const useDetail = bundle.detailReady && cam.zoom >= 4.0;
    const countriesLayer = useDetail ? bundle.countries10m : bundle.countries50m || bundle.countries10m;
    const statesLayer = useDetail ? bundle.states10m : bundle.states50m || bundle.states10m;
    const lakesLayer = useDetail ? bundle.lakes10m : bundle.lakes50m || bundle.lakes10m;
    const riversLayer = useDetail ? bundle.rivers10m : bundle.rivers50m || bundle.rivers10m;

    // 3. Countries land fill + coastline/borders (translucent borders over satellite tiles in Real World mode)
    if (theme === "real" && drewAnySatTile) {
      drawPolygons(
        countriesLayer,
        () => null,
        "rgba(255, 255, 255, 0.28)",
        cam.zoom >= 6 ? 1.05 : 0.75,
        0,
      );
    } else if (theme === "real") {
      // Continental shelf coastal halo for rich offline ocean depth
      drawPolygons(
        countriesLayer,
        () => null,
        "rgba(45, 165, 196, 0.28)",
        cam.zoom >= 5 ? 8 : 5,
        0,
      );
      if (countriesLayer) {
        const invS = countriesLayer.invScale;
        const features = countriesLayer.features;
        const halfW = w / 2;
        const halfH = h / 2;
        const minStepPx = cam.zoom < 5 ? 0.6 : 0.45;
        for (let wrIdx = 0; wrIdx < wraps.length; wrIdx++) {
          const wrapOff = wraps[wrIdx];
          for (let fi = 0; fi < features.length; fi++) {
            const ft = features[fi];
            if (!isBboxVisible(ft.minLng, ft.minLat, ft.maxLng, ft.maxLat, wrapOff)) continue;
            ctx.beginPath();
            for (let pi = 0; pi < ft.parts.length; pi++) {
              const pts = ft.parts[pi];
              if (pts.length < 6) continue;
              let lastX = -1e9;
              let lastY = -1e9;
              for (let k = 0; k < pts.length; k += 2) {
                const lng = pts[k] * invS;
                const lat = pts[k + 1] * invS;
                const sx = halfW + (lngToMercX(lng) + wrapOff - cam.mx) * worldPx;
                const sy = halfH + (latToMercY(lat) - cam.my) * worldPx;
                if (k === 0) {
                  ctx.moveTo(sx, sy);
                  lastX = sx;
                  lastY = sy;
                } else if (k + 2 >= pts.length || Math.abs(sx - lastX) >= minStepPx || Math.abs(sy - lastY) >= minStepPx) {
                  ctx.lineTo(sx, sy);
                  lastX = sx;
                  lastY = sy;
                }
              }
              ctx.closePath();
            }
            ctx.fillStyle = getRealWorldBiomeColor(ft.minLat, ft.maxLat, ft.minLng, ft.maxLng, ft.subtype);
            ctx.fill("evenodd");
            ctx.strokeStyle = palette.countryBorder;
            ctx.lineWidth = cam.zoom >= 6 ? 1.1 : 0.8;
            ctx.stroke();
          }
        }
      }
    } else {
      drawPolygons(
        countriesLayer,
        (_rank, subtype) => {
          const idx = subtype > 0 ? (subtype - 1) % palette.landTints.length : 0;
          return palette.landTints[idx] || palette.landBase;
        },
        palette.countryBorder,
        cam.zoom >= 6 ? 1.15 : 0.85,
        0,
      );
    }

    // 4. Urban areas (city metropolitan footprints at zoom >= 5.2; avoid covering real satellite cities)
    if (layerOptions.showUrban && bundle.urban10m && cam.zoom >= 5.2) {
      drawPolygons(
        bundle.urban10m,
        () => (theme === "real" && drewAnySatTile ? null : palette.urbanFill),
        cam.zoom >= 7 ? palette.urbanStroke : null,
        0.65,
        cam.zoom < 7 ? 2.5 : 1.0,
      );
    }

    // 5. Lakes & Inland Seas (outline-only over real satellite tiles so water stays photorealistic)
    drawPolygons(
      lakesLayer,
      () => (theme === "real" && drewAnySatTile ? null : palette.lakeFill),
      palette.lakeStroke,
      cam.zoom >= 6 ? 0.9 : 0.5,
      cam.zoom < 5 ? 2 : 0.8,
      cam.zoom < 4.5 ? 4 : 255,
    );

    // 6. Rivers
    const riverMaxRank = cam.zoom >= 8 ? 12 : cam.zoom >= 6 ? 8 : cam.zoom >= 4 ? 5 : 2;
    drawLines(
      riversLayer,
      palette.riverStroke,
      cam.zoom >= 8 ? 1.35 : cam.zoom >= 5.5 ? 1.0 : 0.65,
      riverMaxRank,
    );

    // 7. State / Province borders
    if (cam.zoom >= 3.2) {
      drawLines(
        statesLayer,
        palette.stateBorder,
        cam.zoom >= 7 ? 1.05 : 0.7,
        cam.zoom >= 6 ? 255 : 6,
        undefined,
        cam.zoom >= 6 ? [4, 3] : undefined,
      );
    }

    // 8. Global Major Highways, Beltways, Arterial Roads & Ferries
    if (layerOptions.showRoads && bundle.roads10m && cam.zoom >= 4.0) {
      // Ferry routes
      if (cam.zoom >= 6.0) {
        drawLines(
          bundle.roads10m,
          palette.roadFerry,
          0.9,
          255,
          (_r, s) => s === 5,
          [4, 4],
        );
      }
      // Minor/Local/Unknown arterial roads at higher zoom
      if (cam.zoom >= 7.0) {
        drawLines(
          bundle.roads10m,
          palette.roadLocal,
          cam.zoom >= 10 ? 1.3 : 0.75,
          cam.zoom >= 8.5 ? 255 : 8,
          (_r, s) => s === 0 || s === 4 || s === 6,
        );
      }
      // Secondary highways
      if (cam.zoom >= 5.5) {
        drawLines(
          bundle.roads10m,
          palette.roadSecondary,
          cam.zoom >= 10 ? 2.0 : cam.zoom >= 7.5 ? 1.35 : 0.85,
          cam.zoom >= 7 ? 255 : 7,
          (_r, s) => s === 2,
        );
      }
      // Beltways & Major Highways (drawn on top with subtle casing for crisp readability)
      const majorWidth = cam.zoom >= 12 ? 3.2 : cam.zoom >= 9 ? 2.4 : cam.zoom >= 6.5 ? 1.7 : 1.05;
      const majorRankCap = cam.zoom >= 6.5 ? 255 : cam.zoom >= 5.0 ? 6 : 4;
      if (cam.zoom >= 6.5) {
        drawLines(
          bundle.roads10m,
          palette.roadMajorCasing,
          majorWidth + 1.5,
          majorRankCap,
          (_r, s) => s === 1 || s === 3,
        );
      }
      drawLines(
        bundle.roads10m,
        palette.roadMajor,
        majorWidth,
        majorRankCap,
        (_r, s) => s === 1 || s === 3,
      );
    }

    // 9. Fine coordinate grid overlay on land when zoomed to street-block scale (zoom >= 11.5)
    if (layerOptions.showGrid && cam.zoom >= 11.5) {
      const fineStep = chooseGridStepDeg(cam.zoom);
      const minVisLng = mercXToLng(viewLeftMx);
      const maxVisLng = mercXToLng(viewRightMx);
      ctx.save();
      ctx.strokeStyle = theme === "atlas" ? "rgba(71, 85, 105, 0.14)" : "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      const firstLng = Math.floor(minVisLng / fineStep) * fineStep;
      for (let lng = firstLng; lng <= maxVisLng + fineStep; lng += fineStep) {
        const sx = w / 2 + (lngToMercX(lng) - cam.mx) * worldPx;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
      }
      const firstLat = Math.max(-80, Math.floor(minVisLat / fineStep) * fineStep);
      const endLat = Math.min(80, Math.ceil(maxVisLat / fineStep) * fineStep);
      for (let lat = firstLat; lat <= endLat; lat += fineStep) {
        const sy = h / 2 + (latToMercY(lat) - cam.my) * worldPx;
        ctx.moveTo(0, sy);
        ctx.lineTo(w, sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 10. Crisp Typography Labels with Collision Decluttering
    if (layerOptions.showLabels) {
      const placedBoxes: Box2D[] = [];
      const tryPlaceBox = (box: Box2D): boolean => {
        for (let i = 0; i < placedBoxes.length; i++) {
          if (boxesOverlap(box, placedBoxes[i])) return false;
        }
        placedBoxes.push(box);
        return true;
      };

      const drawHaloText = (
        text: string,
        x: number,
        y: number,
        fill: string,
        halo: string,
        haloW: number,
        align: CanvasTextAlign = "center",
      ) => {
        ctx.textAlign = align;
        ctx.lineWidth = haloW;
        ctx.strokeStyle = halo;
        ctx.lineJoin = "round";
        ctx.strokeText(text, x, y);
        ctx.fillStyle = fill;
        ctx.fillText(text, x, y);
      };

      ctx.textBaseline = "middle";

      // 10a. Ocean & Sea labels
      if (cam.zoom <= 7.5 && bundle.marineLabels.length > 0) {
        const maxMarineRank = cam.zoom >= 4.5 ? 5 : cam.zoom >= 3 ? 2 : 0;
        ctx.font = `italic 600 ${Math.round(cam.zoom >= 4 ? 12 : 10.5)}px system-ui, -apple-system, sans-serif`;
        for (const m of bundle.marineLabels) {
          if (m.rank > maxMarineRank) continue;
          const p = projectPoint(m.lng, m.lat, cam, w, h);
          if (p.x < -80 || p.x > w + 80 || p.y < -20 || p.y > h + 20) continue;
          const text = m.name.toUpperCase();
          const tw = ctx.measureText(text).width;
          if (!tryPlaceBox({ x1: p.x - tw / 2 - 4, y1: p.y - 8, x2: p.x + tw / 2 + 4, y2: p.y + 8 })) {
            continue;
          }
          ctx.fillStyle = palette.oceanLabel;
          ctx.textAlign = "center";
          ctx.fillText(text, p.x, p.y);
        }
      }

      // 10b. Country labels
      if (cam.zoom >= 1.5 && cam.zoom <= 8.5 && bundle.countryLabels.length > 0) {
        const maxCountryRank = cam.zoom >= 5 ? 9 : cam.zoom >= 3.2 ? 5 : 3;
        const sizePx = cam.zoom >= 5 ? 12.5 : cam.zoom >= 3 ? 11 : 9.5;
        ctx.font = `700 ${sizePx}px system-ui, -apple-system, sans-serif`;
        for (const cl of bundle.countryLabels) {
          if (cl.rank > maxCountryRank) continue;
          const p = projectPoint(cl.lng, cl.lat, cam, w, h);
          if (p.x < -60 || p.x > w + 60 || p.y < -20 || p.y > h + 20) continue;
          const text = cl.name.toUpperCase();
          const tw = ctx.measureText(text).width;
          if (!tryPlaceBox({ x1: p.x - tw / 2 - 6, y1: p.y - 9, x2: p.x + tw / 2 + 6, y2: p.y + 9 })) {
            continue;
          }
          drawHaloText(text, p.x, p.y, palette.countryLabel, palette.countryHalo, 3);
        }
      }

      // 10c. Cities (from our 7,342-city global offline database, pre-sorted by population!)
      if (bundle.cities.length > 0) {
        const minPop =
          cam.zoom >= 9.5
            ? 0
            : cam.zoom >= 7.5
              ? 15000
              : cam.zoom >= 6
                ? 80000
                : cam.zoom >= 4.5
                  ? 350000
                  : cam.zoom >= 3
                    ? 1200000
                    : 4000000;
        const maxLabels = cam.zoom >= 8 ? 140 : cam.zoom >= 5 ? 90 : 42;
        let drawn = 0;

        for (let i = 0; i < bundle.cities.length && drawn < maxLabels; i++) {
          const c: OfflineCity = bundle.cities[i];
          if (c.pop < minPop && c.capType !== 1 && !(cam.zoom >= 6 && c.capType === 2)) continue;
          const p = projectPoint(c.lng, c.lat, cam, w, h);
          if (p.x < -60 || p.x > w + 60 || p.y < -20 || p.y > h + 20) continue;

          const isCap = c.capType === 1;
          const isMajor = isCap || c.pop >= 1_500_000;
          const fontSize = isMajor ? 11.5 : cam.zoom >= 8 ? 11 : 10;
          ctx.font = `${isMajor ? "700" : "500"} ${fontSize}px system-ui, -apple-system, sans-serif`;
          const tw = ctx.measureText(c.name).width;
          const box: Box2D = {
            x1: p.x - tw / 2 - 5,
            y1: p.y - 16,
            x2: p.x + tw / 2 + 5,
            y2: p.y + 4,
          };
          if (!tryPlaceBox(box)) continue;

          // City dot
          ctx.beginPath();
          ctx.arc(p.x, p.y, isCap ? 3.2 : isMajor ? 2.5 : 2.0, 0, Math.PI * 2);
          ctx.fillStyle = isCap ? palette.cityCapDot : palette.cityDot;
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = palette.cityHalo;
          ctx.stroke();

          drawHaloText(
            c.name,
            p.x,
            p.y - 9,
            isCap || isMajor ? palette.cityCapLabel : palette.cityLabel,
            palette.cityHalo,
            3,
          );
          drawn++;
        }
      }

      // 10d. Highway Route Shields (when zoomed into road network)
      if (layerOptions.showRoads && cam.zoom >= 7.2 && bundle.roadLabels.length > 0) {
        ctx.font = "700 9px ui-monospace, SFMono-Regular, monospace";
        let drawnShields = 0;
        const maxShields = 45;
        for (let i = 0; i < bundle.roadLabels.length && drawnShields < maxShields; i++) {
          const rl = bundle.roadLabels[i];
          if (cam.zoom < 9 && rl.subtype !== 1) continue;
          const p = projectPoint(rl.lng, rl.lat, cam, w, h);
          if (p.x < 10 || p.x > w - 10 || p.y < 10 || p.y > h - 10) continue;
          const tw = ctx.measureText(rl.name).width;
          const bw = tw + 8;
          const bh = 14;
          const box: Box2D = { x1: p.x - bw / 2 - 4, y1: p.y - bh / 2 - 4, x2: p.x + bw / 2 + 4, y2: p.y + bh / 2 + 4 };
          if (!tryPlaceBox(box)) continue;

          ctx.fillStyle = palette.roadShieldBg;
          ctx.strokeStyle = palette.roadShieldBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(p.x - bw / 2, p.y - bh / 2, bw, bh, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = palette.roadShieldText;
          ctx.textAlign = "center";
          ctx.fillText(rl.name, p.x, p.y + 0.5);
          drawnShields++;
        }
      }

      // 10e. Airports (IATA codes at zoom >= 7.5)
      if (cam.zoom >= 7.5 && bundle.airports.length > 0) {
        ctx.font = "600 9px ui-monospace, SFMono-Regular, monospace";
        let drawnAp = 0;
        for (let i = 0; i < bundle.airports.length && drawnAp < 30; i++) {
          const ap = bundle.airports[i];
          if (!ap.iata) continue;
          const p = projectPoint(ap.lng, ap.lat, cam, w, h);
          if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue;
          const label = `✈ ${ap.iata}`;
          const tw = ctx.measureText(label).width;
          if (!tryPlaceBox({ x1: p.x - tw / 2 - 3, y1: p.y - 7, x2: p.x + tw / 2 + 3, y2: p.y + 7 })) continue;
          drawHaloText(label, p.x, p.y, palette.airportColor, palette.cityHalo, 2.5);
          drawnAp++;
        }
      }
    }

    // 11. Screen-space clustering & rendering of media GPS pins
    const hasUnassignedClusters = clusters.some((c) => c.isUnassigned);
    if (hasUnassignedClusters) {
      const [a, b, c] = BERMUDA_TRIANGLE_VERTICES;
      const pa = projectPoint(a.lng, a.lat, cam, w, h);
      const pb = projectPoint(b.lng, b.lat, cam, w, h);
      const pc = projectPoint(c.lng, c.lat, cam, w, h);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.lineTo(pc.x, pc.y);
      ctx.closePath();
      ctx.fillStyle = "rgba(168, 85, 247, 0.08)";
      ctx.fill();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = "rgba(192, 132, 252, 0.72)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      const cxTri = (pa.x + pb.x + pc.x) / 3;
      const cyTri = (pa.y + pb.y + pc.y) / 3;
      ctx.font = "700 12px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(15, 10, 28, 0.9)";
      ctx.lineJoin = "round";
      ctx.strokeText("BERMUDA TRIANGLE · UNASSIGNED GPS", cxTri, cyTri);
      ctx.fillStyle = "#e9d5ff";
      ctx.fillText("BERMUDA TRIANGLE · UNASSIGNED GPS", cxTri, cyTri);
      ctx.restore();
    }

    const clusterRadiusPx = hasUnassignedClusters
      ? (cam.zoom >= 6.2 ? 0 : 18)
      : cam.zoom >= 15.5
        ? 0
        : cam.zoom >= 12
          ? 18
          : 26;
    const screenClusters: ScreenCluster[] = [];
    const thumbScale = getMapThumbScale();
    // Large cards stay visible while their exact location is just outside the viewport
    const cullPx = pinDisplayMode === "thumbnails" ? 40 * Math.max(1, thumbScale) : 40;

    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i];
      const p = projectPoint(c.coords.lng, c.coords.lat, cam, w, h);
      if (p.x < -cullPx || p.x > w + cullPx || p.y < -cullPx || p.y > h + cullPx) continue;

      if (clusterRadiusPx > 0 && c.key !== selectedClusterKey) {
        let merged = false;
        for (let j = 0; j < screenClusters.length; j++) {
          const sc = screenClusters[j];
          if (sc.key === selectedClusterKey) continue;
          const dx = p.x - sc.x;
          const dy = p.y - sc.y;
          if (dx * dx + dy * dy <= clusterRadiusPx * clusterRadiusPx) {
            const total = sc.itemCount + c.itemCount;
            sc.x = (sc.x * sc.itemCount + p.x * c.itemCount) / total;
            sc.y = (sc.y * sc.itemCount + p.y * c.itemCount) / total;
            sc.itemCount = total;
            sc.hasReal = sc.hasReal || c.hasReal;
            sc.hasCalculated = sc.hasCalculated || c.hasCalculated;
            sc.isUnassigned = sc.isUnassigned || Boolean(c.isUnassigned);
            sc.isOcean = sc.isOcean && c.isOcean;
            sc.members.push(c);
            merged = true;
            break;
          }
        }
        if (merged) continue;
      }

      screenClusters.push({
        key: c.key,
        x: p.x,
        y: p.y,
        coords: c.coords,
        itemCount: c.itemCount,
        hasReal: c.hasReal,
        hasCalculated: c.hasCalculated,
        isUnassigned: Boolean(c.isUnassigned),
        isOcean: c.isOcean,
        primaryLabel: c.primaryLabel,
        primarySubLabel: c.primarySubLabel,
        members: [c],
      });
    }

    // Sort so selected pin always draws on top
    screenClusters.sort((a, b) => {
      if (a.key === selectedClusterKey) return 1;
      if (b.key === selectedClusterKey) return -1;
      if (a.hasReal !== b.hasReal) return a.hasReal ? 1 : -1;
      return a.itemCount - b.itemCount;
    });

    screenClustersRef.current = screenClusters;

    // 10f. Animated curved travel arc (with soaring airplane icon for flights!)
    if (arcFromRef.current && arcToRef.current) {
      const p1 = projectPoint(arcFromRef.current.lng, arcFromRef.current.lat, cam, w, h);
      const p2 = projectPoint(arcToRef.current.lng, arcToRef.current.lat, cam, w, h);
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (dist > 8 && dist < w * 2.5) {
        const mx = (p1.x + p2.x) * 0.5;
        const my = (p1.y + p2.y) * 0.5 - Math.min(180, dist * 0.28);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
        ctx.strokeStyle = arcIsFlightRef.current
          ? "rgba(251, 191, 36, 0.28)"
          : "rgba(56, 189, 248, 0.32)";
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
        ctx.strokeStyle = arcIsFlightRef.current ? "#fde68a" : "#7dd3fc";
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.stroke();
        ctx.setLineDash([]);

        if (arcIsFlightRef.current) {
          const elapsed = Math.max(0, performance.now() - arcStartTimeRef.current);
          const rawT = Math.min(1, elapsed / Math.max(1000, arcFlightDurRef.current));
          const t = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
          const omt = 1 - t;
          const px = omt * omt * p1.x + 2 * omt * t * mx + t * t * p2.x;
          const py = omt * omt * p1.y + 2 * omt * t * my + t * t * p2.y;
          const tx = 2 * omt * (mx - p1.x) + 2 * t * (p2.x - mx);
          const ty = 2 * omt * (my - p1.y) + 2 * t * (p2.y - my);
          const angle = Math.atan2(ty, tx);

          ctx.translate(px, py);
          ctx.rotate(angle);
          ctx.shadowColor = "rgba(253, 224, 71, 0.8)";
          ctx.shadowBlur = 10;
          ctx.fillStyle = "#ffffff";
          // Clean minimalist airplane silhouette pointing along +X
          ctx.beginPath();
          ctx.moveTo(11, 0);
          ctx.lineTo(2, 2.2);
          ctx.lineTo(-3, 9.5);
          ctx.lineTo(-5.2, 9.5);
          ctx.lineTo(-2.2, 2.2);
          ctx.lineTo(-7.5, 2.0);
          ctx.lineTo(-10, 4.8);
          ctx.lineTo(-11.4, 4.8);
          ctx.lineTo(-9.8, 0);
          ctx.lineTo(-11.4, -4.8);
          ctx.lineTo(-10, -4.8);
          ctx.lineTo(-7.5, -2.0);
          ctx.lineTo(-2.2, -2.2);
          ctx.lineTo(-5.2, -9.5);
          ctx.lineTo(-3, -9.5);
          ctx.lineTo(2, -2.2);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 11. Draw pins OR framed thumbnail cards
    let foundSelectedPos: { x: number; y: number } | null = null;
    const placedThumbBoxes: Box2D[] = [];
    const maxThumbCards = cam.zoom < 4.5 ? 25 : 48;
    const thumbCards: Array<{ sc: ScreenCluster; idx: number; isSelected: boolean; accent: string }> = [];
    // Card trim (corners, badge) grows more gently than the picture itself
    const trimScale = Math.max(1, Math.min(2, Math.sqrt(thumbScale)));

    // In thumbnails mode draw high-count/selected items last so they render on top cleanly
    for (let idx = 0; idx < screenClusters.length; idx++) {
      const sc = screenClusters[idx];
      const isSelected = sc.key === selectedClusterKey || (selectedClusterKey !== null && sc.members.some((m) => m.key === selectedClusterKey));
      if (isSelected) {
        foundSelectedPos = { x: sc.x, y: sc.y };
      }
      sc.thumbRect = undefined;

      const accent = sc.isUnassigned ? "#a855f7" : sc.hasReal ? "#10b981" : "#f59e0b";

      if (pinDisplayMode === "thumbnails") {
        const baseW = isSelected ? 78 : sc.itemCount > 10 ? 64 : 54;
        const cardW = baseW * thumbScale;
        const cardH = Math.round(cardW * 0.66);
        const cx = sc.x;
        const cy = sc.y - cardH * 0.5 - 6;
        // Crowding is judged at normal size at most, so enlarging never makes thumbnails disappear:
        // they grow over each other instead.
        const boxW = baseW * Math.min(1, thumbScale);
        const boxH = Math.round(boxW * 0.66);
        const boxCy = sc.y - boxH * 0.5 - 6;
        const box: Box2D = {
          x1: cx - boxW / 2 - 3,
          y1: boxCy - boxH / 2 - 3,
          x2: cx + boxW / 2 + 3,
          y2: boxCy + boxH / 2 + 3,
        };
        const overlaps = placedThumbBoxes.some((b) => boxesOverlap(box, b));
        if ((isSelected || (!overlaps && thumbCards.length < maxThumbCards)) && getThumbUrlRef.current) {
          placedThumbBoxes.push(box);
          sc.thumbRect = { x: cx - cardW / 2, y: cy - cardH / 2, w: cardW, h: cardH };
          thumbCards.push({ sc, idx, isSelected, accent });
          continue;
        }
        // Fallback compact dot for crowded overlapping clusters in thumbnails mode
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.6)";
        ctx.lineWidth = 1;
        ctx.stroke();
        continue;
      }

      const r = sc.itemCount > 1 ? Math.min(18, 12 + Math.log2(sc.itemCount) * 2.2) : isSelected ? 10 : 8;
      const fill = sc.isUnassigned
        ? isSelected
          ? "#9333ea"
          : "#a855f7"
        : sc.hasReal
          ? isSelected
            ? "#059669"
            : "#10b981"
          : isSelected
            ? "#d97706"
            : "#f59e0b";
      const ring = isSelected ? "#ffffff" : sc.isUnassigned ? "#4c1d95" : sc.hasReal ? "#064e3b" : "#78350f";

      // Soft outer glow on selected or real GPS pins
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, r + 6, 0, Math.PI * 2);
        ctx.fillStyle = sc.isUnassigned
          ? "rgba(168, 85, 247, 0.35)"
          : sc.hasReal
            ? "rgba(16, 185, 129, 0.35)"
            : "rgba(245, 158, 11, 0.35)";
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(sc.x, sc.y + 1.5, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(sc.x, sc.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.5 : 1.75;
      ctx.strokeStyle = ring;
      ctx.stroke();

      if (sc.itemCount > 1) {
        ctx.fillStyle = "#ffffff";
        ctx.font = `700 ${sc.itemCount > 99 ? 9.5 : 10.5}px ui-monospace, SFMono-Regular, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(sc.itemCount > 999 ? "999+" : String(sc.itemCount), sc.x, sc.y + 0.5);
      } else {
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, 2.75, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
    }

    // Paint thumbnail cards above the compact dots: selected on top, then the one under the pointer
    const paintRank = (card: { sc: ScreenCluster; isSelected: boolean }) =>
      card.isSelected ? 2 : card.sc.key === hoveredKeyRef.current ? 1 : 0;
    thumbCards.sort((a, b) => paintRank(a) - paintRank(b));
    thumbCardsRef.current = thumbCards.map((card) => card.sc);
    for (const { sc, idx, isSelected, accent } of thumbCards) {
      const { x: cardX, y: cardY, w: cardW, h: cardH } = sc.thumbRect!;
      const cx = cardX + cardW / 2;
      const cy = cardY + cardH / 2;
      const isHovered = sc.key === hoveredKeyRef.current;

      // Pointer tip stem dot on exact coordinates
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, isSelected ? 4.5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Luminous map-thumbnail glow aura so map thumbnails stand apart from expanded thumbnails
      ctx.save();
      ctx.shadowColor = isSelected
        ? "rgba(255, 255, 255, 0.92)"
        : sc.isUnassigned
          ? isHovered
            ? "rgba(192, 132, 252, 0.95)"
            : "rgba(168, 85, 247, 0.85)"
          : sc.hasReal
            ? isHovered
              ? "rgba(52, 211, 153, 0.95)"
              : "rgba(16, 185, 129, 0.82)"
            : isHovered
              ? "rgba(251, 191, 36, 0.95)"
              : "rgba(245, 158, 11, 0.82)";
      ctx.shadowBlur = isSelected ? 24 : isHovered ? 22 : 16;
      ctx.fillStyle = "#09090b";
      ctx.beginPath();
      ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 7 * trimScale);
      ctx.fill();
      ctx.restore();

      // Soft outer halo ring around map thumbnail
      ctx.save();
      ctx.strokeStyle = isSelected
        ? "rgba(255, 255, 255, 0.52)"
        : sc.isUnassigned
          ? "rgba(192, 132, 252, 0.48)"
          : sc.hasReal
            ? "rgba(52, 211, 153, 0.44)"
            : "rgba(251, 191, 36, 0.44)";
      ctx.lineWidth = isSelected || isHovered ? 5 : 4;
      ctx.beginPath();
      ctx.roundRect(cx - cardW / 2 - 1, cy - cardH / 2 - 1, cardW + 2, cardH + 2, 8 * trimScale);
      ctx.stroke();
      ctx.restore();

      // Thumbnail image
      const shuffleIdx = animateThumbnails ? thumbTick + idx : 0;
      const url = getThumbUrlRef.current(sc.members[0], shuffleIdx);
      const img = url ? getDecodedMapImage(url, () => scheduleDrawRef.current()) : null;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cx - cardW / 2 + 1.5, cy - cardH / 2 + 1.5, cardW - 3, cardH - 3, 7 * trimScale - 1.5);
      ctx.clip();
      if (img) {
        const sr = img.naturalWidth / img.naturalHeight;
        const dr = cardW / cardH;
        let sx = 0;
        let sy = 0;
        let sw = img.naturalWidth;
        let sh = img.naturalHeight;
        if (sr > dr) {
          sw = img.naturalHeight * dr;
          sx = (img.naturalWidth - sw) / 2;
        } else {
          sh = img.naturalWidth / dr;
          sy = (img.naturalHeight - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, cx - cardW / 2, cy - cardH / 2, cardW, cardH);
      } else {
        ctx.fillStyle = sc.isUnassigned ? "#3b0764" : sc.hasReal ? "#064e3b" : "#78350f";
        ctx.fillRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH);
      }
      ctx.restore();

      // Crisp luminous rim border
      ctx.beginPath();
      ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 7 * trimScale);
      ctx.strokeStyle = isSelected
        ? "#ffffff"
        : sc.isUnassigned
          ? "#c084fc"
          : sc.hasReal
            ? "#34d399"
            : "#fbbf24";
      ctx.lineWidth = isSelected ? 2.6 : 2.1;
      ctx.stroke();

      if (sc.members.some((m) => hasClusterVideoRef.current?.(m.key))) drawVideoTriangle(ctx, sc.thumbRect!);

      // Count badge
      if (sc.itemCount > 1) {
        const txt = sc.itemCount > 999 ? "999+" : String(sc.itemCount);
        ctx.font = `700 ${9 * trimScale}px ui-monospace, SFMono-Regular, monospace`;
        const tw = ctx.measureText(txt).width;
        const bw = tw + 6 * trimScale;
        const bh = 13 * trimScale;
        const bx = cx + cardW / 2 - bw - 2;
        const by = cy - cardH / 2 + 2;
        ctx.fillStyle = "rgba(9, 9, 11, 0.88)";
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 4 * trimScale);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, bx + bw / 2, by + bh / 2 + 0.5);
      }

      if (onPlayGroupRef.current) {
        drawThumbFilmstripButton(
          ctx,
          thumbFilmstripButton(sc.thumbRect!),
          sc.key === hoveredButtonKeyRef.current,
        );
      }
    }

    // Active pulsing beacon ring during screensaver + live screen position broadcast
    if (activePulseRef.current) {
      const pp = projectPoint(activePulseRef.current.lng, activePulseRef.current.lat, cam, w, h);
      onPulseScreenPosRef.current?.({ x: pp.x, y: pp.y });
      const t = (performance.now() * 0.0014) % 1;
      for (let i = 0; i < 2; i++) {
        const pt = (t + i * 0.5) % 1;
        const rad = 8 + pt * 32;
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, rad, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(52, 211, 153, ${((1 - pt) * 0.85).toFixed(2)})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    } else {
      onPulseScreenPosRef.current?.(null);
    }

    // Draw active polygon boundary overlay (editable vertices & edges)
    const poly = polygonRef.current;
    if (poly.length > 0) {
      const closed = isPolygonClosedRef.current;
      const screenPts = poly.map((pt) => projectPoint(pt.lng, pt.lat, cam, w, h));
      ctx.save();
      if (screenPts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) {
          ctx.lineTo(screenPts[i].x, screenPts[i].y);
        }
        if (closed && screenPts.length >= 3) {
          ctx.closePath();
          ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
          ctx.fill();
        }
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2.2;
        ctx.setLineDash(closed ? [] : [7, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Subtle translucent closing guide line while drawing
      if (!closed && screenPts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(screenPts[screenPts.length - 1].x, screenPts[screenPts.length - 1].y);
        ctx.lineTo(screenPts[0].x, screenPts[0].y);
        ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Draw draggable vertex handles
      for (let i = 0; i < screenPts.length; i++) {
        const sp = screenPts[i];
        const isFirst = i === 0 && !closed && screenPts.length >= 3;
        const isHov = hoveredVertexRef.current === i;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, isHov || isFirst ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fillStyle = isFirst ? "#10b981" : isHov ? "#facc15" : "#0ea5e9";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw box-zoom marquee rectangle if dragging
    if (boxZoomRef.current.active) {
      const bz = boxZoomRef.current;
      const rx = Math.min(bz.startX, bz.curX);
      const ry = Math.min(bz.startY, bz.curY);
      const rw = Math.abs(bz.curX - bz.startX);
      const rh = Math.abs(bz.curY - bz.startY);
      ctx.save();
      ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // Draw Location Picker target crosshair & draggable pin overlay
    const lp = locationPickerRef.current;
    if (lp?.active && lp.coords) {
      const tp = projectPoint(lp.coords.lng, lp.coords.lat, cam, w, h);
      ctx.save();
      // Pulsing radial aura
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, 24, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(59, 130, 246, 0.18)";
      ctx.fill();
      ctx.strokeStyle = "rgba(96, 165, 250, 0.85)";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Precision crosshair lines
      ctx.beginPath();
      ctx.moveTo(tp.x - 16, tp.y);
      ctx.lineTo(tp.x - 6, tp.y);
      ctx.moveTo(tp.x + 6, tp.y);
      ctx.lineTo(tp.x + 16, tp.y);
      ctx.moveTo(tp.x, tp.y - 16);
      ctx.lineTo(tp.x, tp.y - 6);
      ctx.moveTo(tp.x, tp.y + 6);
      ctx.lineTo(tp.x, tp.y + 16);
      ctx.strokeStyle = "#93c5fd";
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Pin head above exact coordinate point
      ctx.shadowColor = "rgba(37, 99, 235, 0.85)";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = "#2563eb";
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(tp.x, tp.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();

      // Coordinate pill label
      const badgeTxt = lp.label?.trim()
        ? `PIN · ${lp.label.trim()}`
        : `PIN · ${lp.coords.lat.toFixed(4)}, ${lp.coords.lng.toFixed(4)}`;
      ctx.font = "600 10.5px ui-monospace, SFMono-Regular, monospace";
      const tw = ctx.measureText(badgeTxt).width;
      const bw = Math.min(240, tw + 14);
      const bh = 20;
      const bx = Math.max(8, Math.min(w - bw - 8, tp.x - bw / 2));
      const by = Math.max(8, tp.y - 38);
      ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 6);
      ctx.fill();
      ctx.strokeStyle = "rgba(96, 165, 250, 0.85)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = "#e0f2fe";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeTxt, bx + bw / 2, by + bh / 2 + 0.5, bw - 10);
      ctx.restore();
    }

    if (searchMarker) {
      const { x, y } = projectPoint(searchMarker.lng, searchMarker.lat, cam, w, h);
      ctx.save();
      // The middle stays open, so the exact spot is not covered.
      const cross = () => {
        ctx.beginPath();
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          ctx.moveTo(x + dx * 7, y + dy * 7);
          ctx.lineTo(x + dx * 44, y + dy * 44);
        }
        ctx.moveTo(x + 22, y);
        ctx.arc(x, y, 22, 0, Math.PI * 2);
        ctx.stroke();
      };
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(0, 0, 0, 0.8)";
      ctx.lineWidth = 5.5;
      cross();
      ctx.strokeStyle = "#ff3b30";
      ctx.lineWidth = 2.4;
      cross();
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = "#ff3b30";
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();

      const text = `${searchMarker.lat.toFixed(6)}, ${searchMarker.lng.toFixed(6)}`;
      ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
      const bw = ctx.measureText(text).width + 16;
      ctx.fillStyle = "rgba(9, 9, 11, 0.92)";
      ctx.beginPath();
      ctx.roundRect(x - bw / 2, y + 50, bw, 21, 6);
      ctx.fill();
      ctx.strokeStyle = "#ff3b30";
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y + 61);
      ctx.restore();
    }

    // Only update React popup anchor when selected key actually exists
    if (selectedClusterKey && foundSelectedPos) {
      setSelectedScreenPos((prev) => {
        if (prev && Math.abs(prev.x - foundSelectedPos!.x) < 0.5 && Math.abs(prev.y - foundSelectedPos!.y) < 0.5) {
          return prev;
        }
        return foundSelectedPos;
      });
    } else if (selectedClusterKey && !foundSelectedPos) {
      const coords = selectedCoords ?? clusters.find((c) => c.key === selectedClusterKey)?.coords;
      if (coords) {
        const p = projectPoint(coords.lng, coords.lat, cam, w, h);
        setSelectedScreenPos({ x: p.x, y: p.y });
      } else {
        setSelectedScreenPos(null);
      }
    } else {
      setSelectedScreenPos((prev) => (prev === null ? prev : null));
    }
  }, [bundle, size.width, size.height, palette, theme, layerOptions, clusters, selectedClusterKey, selectedCoords, projectPoint, polygon, isPolygonClosed, pinDisplayMode, animateThumbnails, thumbTick, arcFrom, arcTo, activePulseCoords, locationPicker, searchMarker, cameraLink, cameraLinkId, surfaceWin]);

  // Queued frames must call the latest draw: a frame queued before a resize would otherwise
  // paint at the old size and stay stretched until the next interaction.
  const drawRef = useRef(draw);
  drawRef.current = draw;

  const scheduleDrawRef = useRef<() => void>(() => {});
  useEffect(() => {
    linkedCamKeyRef.current = "";
    if (!cameraLink) return;
    return cameraLink.join(cameraLinkId, (from) => {
      if (animRef.current) {
        cancelAnimationFrame(animRef.current.rafId);
        animRef.current = null;
      }
      const cam = camRef.current;
      cam.mx = from.mx;
      cam.my = from.my;
      cam.zoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, from.zoom + Math.log2(sizeRef.current.width / Math.max(1, from.width))),
      );
      linkedCamKeyRef.current = camKey(cam);
      setHudZoom(cam.zoom);
      scheduleDrawRef.current();
    });
  }, [cameraLink, cameraLinkId]);
  const scheduleDraw = useCallback(() => {
    if (renderRafRef.current) return;
    renderRafRef.current = requestAnimationFrame(() => {
      renderRafRef.current = 0;
      drawRef.current();
    });
  }, [draw]);
  scheduleDrawRef.current = scheduleDraw;

  useEffect(() => {
    scheduleDraw();
  }, [scheduleDraw]);

  // Redraw when the thumbnail size changes
  useEffect(() => {
    if (pinDisplayMode !== "thumbnails") return;
    return subscribeMapThumbScale(() => scheduleDrawRef.current());
  }, [pinDisplayMode]);

  // Bring the thumbnail under the pointer to the front when cards overlap
  useEffect(() => {
    hoveredKeyRef.current = hoveredCluster?.key ?? null;
    if (pinDisplayMode === "thumbnails") scheduleDrawRef.current();
  }, [hoveredCluster?.key, pinDisplayMode]);

  // Reset flight clock when a new arc begins
  useEffect(() => {
    if (arcFrom && arcTo && arcIsFlight) {
      arcStartTimeRef.current = performance.now();
    }
  }, [arcFrom, arcTo, arcIsFlight]);

  // Animate pulsing beacon smoothly while screensaver highlights a location
  useEffect(() => {
    if (!activePulseCoords && !(arcFrom && arcTo && arcIsFlight)) return;
    const id = window.setInterval(() => scheduleDrawRef.current(), 50);
    return () => window.clearInterval(id);
  }, [activePulseCoords, arcFrom, arcTo, arcIsFlight]);

  const mapWheelCtrlRef = useRef<WheelMomentumController | null>(null);
  if (!mapWheelCtrlRef.current) {
    mapWheelCtrlRef.current = new WheelMomentumController();
  }
  const mapWheelAnchorRef = useRef<{ px: number; py: number; mx: number; my: number } | null>(null);

  useEffect(() => {
    return () => {
      if (renderRafRef.current) cancelAnimationFrame(renderRafRef.current);
      if (animRef.current) cancelAnimationFrame(animRef.current.rafId);
      mapWheelCtrlRef.current?.cancel();
    };
  }, []);

  // Smooth camera fly animation (with optional horizontal/vertical viewport offset)
  const animateCameraTo = useCallback(
    (
      targetLng: number,
      targetLat: number,
      targetZoom: number,
      durationMs: number = 380,
      focusXFrac: number = 0.5,
      focusYFrac: number = 0.5,
    ) => {
      mapWheelCtrlRef.current?.cancel();
      if (animRef.current) {
        cancelAnimationFrame(animRef.current.rafId);
        animRef.current = null;
      }
      const fromMx = camRef.current.mx;
      const fromMy = camRef.current.my;
      const fromZoom = camRef.current.zoom;
      const toZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom));
      const targetWorldPx = TILE_SIZE * Math.pow(2, toZoom);
      const curSize = sizeRef.current;
      let toMx =
        lngToMercX(wrapLng(targetLng)) +
        (0.5 - focusXFrac) * (curSize.width / targetWorldPx);
      toMx = ((toMx % 1) + 1) % 1;
      // Take shortest horizontal path across antimeridian
      const dx = toMx - fromMx;
      if (dx > 0.5) toMx -= 1;
      else if (dx < -0.5) toMx += 1;
      const toMy = Math.max(
        0.05,
        Math.min(
          0.95,
          latToMercY(targetLat) + (0.5 - focusYFrac) * (curSize.height / targetWorldPx),
        ),
      );

      const startTime = performance.now();
      const step = (now: number) => {
        // After a busy moment, a frame can carry a time from before the start
        const t = Math.max(0, Math.min(1, (now - startTime) / durationMs));
        const ease = 1 - Math.pow(1 - t, 3);
        camRef.current.mx = (((fromMx + (toMx - fromMx) * ease) % 1) + 1) % 1;
        camRef.current.my = fromMy + (toMy - fromMy) * ease;
        camRef.current.zoom = fromZoom + (toZoom - fromZoom) * ease;
        drawRef.current();
        if (t < 1) {
          animRef.current = {
            rafId: requestAnimationFrame(step),
            startTime,
            duration: durationMs,
            fromMx,
            fromMy,
            fromZoom,
            toMx,
            toMy,
            toZoom,
          };
        } else {
          animRef.current = null;
          setHudZoom(camRef.current.zoom);
          emitCameraSnapshotNow();
        }
      };
      animRef.current = {
        rafId: requestAnimationFrame(step),
        startTime,
        duration: durationMs,
        fromMx,
        fromMy,
        fromZoom,
        toMx,
        toMy,
        toZoom,
      };
    },
    [emitCameraSnapshotNow],
  );

  // External camera focus requests (selecting a pin, jumping to a searched city, or screensaver fly)
  useEffect(() => {
    if (!cameraTarget || cameraTarget.seq === lastCameraSeqRef.current) return;
    lastCameraSeqRef.current = cameraTarget.seq;
    const z = cameraTarget.zoom ?? Math.max(camRef.current.zoom, 10.5);
    animateCameraTo(
      cameraTarget.coords.lng,
      cameraTarget.coords.lat,
      z,
      cameraTarget.durationMs ?? 420,
      cameraTarget.focusXFrac ?? 0.5,
      cameraTarget.focusYFrac ?? 0.5,
    );
  }, [cameraTarget, animateCameraTo]);

  // External fit-bounds requests
  useEffect(() => {
    if (!fitTarget || fitTarget.seq === lastFitSeqRef.current) return;
    lastFitSeqRef.current = fitTarget.seq;
    const pts = fitTarget.points;
    if (!pts || pts.length === 0) return;
    if (pts.length === 1) {
      animateCameraTo(pts[0].lng, pts[0].lat, 12.5, 420);
      return;
    }
    let minMx = Infinity;
    let maxMx = -Infinity;
    let minMy = Infinity;
    let maxMy = -Infinity;
    for (const p of pts) {
      const mx = lngToMercX(p.lng);
      const my = latToMercY(p.lat);
      if (mx < minMx) minMx = mx;
      if (mx > maxMx) maxMx = mx;
      if (my < minMy) minMy = my;
      if (my > maxMy) maxMy = my;
    }
    const spanX = Math.max(0.0005, maxMx - minMx);
    const spanY = Math.max(0.0005, maxMy - minMy);
    const padW = Math.max(80, size.width - 140);
    const padH = Math.max(80, size.height - 140);
    const zx = Math.log2(padW / (TILE_SIZE * spanX));
    const zy = Math.log2(padH / (TILE_SIZE * spanY));
    const targetZoom = Math.max(MIN_ZOOM, Math.min(15, Math.min(zx, zy)));
    const centerLng = mercXToLng((minMx + maxMx) / 2);
    const centerLat = mercYToLat((minMy + maxMy) / 2);
    animateCameraTo(centerLng, centerLat, targetZoom, 460);
  }, [fitTarget, size.width, size.height, animateCameraTo]);

  const findHitThumbCard = useCallback((px: number, py: number): ScreenCluster | null => {
    const cards = thumbCardsRef.current;
    for (let i = cards.length - 1; i >= 0; i--) {
      const tr = cards[i].thumbRect;
      if (tr && px >= tr.x - 2 && px <= tr.x + tr.w + 2 && py >= tr.y - 2 && py <= tr.y + tr.h + 2) {
        return cards[i];
      }
    }
    return null;
  }, []);

  const findHitPlayButton = useCallback(
    (px: number, py: number): ScreenCluster | null => {
      const card = onPlayGroupRef.current ? findHitThumbCard(px, py) : null;
      if (!card) return null;
      return isOnThumbButton(thumbFilmstripButton(card.thumbRect!), px, py) ? card : null;
    },
    [findHitThumbCard],
  );

  // Mouse wheel always zooms the map centered on the pointer (never resizes thumbnails)
  // Supports exponential acceleration and heavy-wheel coasting momentum via Map Wheel Physics settings.
  const applyAnchoredZoomDelta = useCallback(
    (deltaZoom: number, px: number, py: number, anchorMx: number, anchorMy: number): boolean => {
      const cam = camRef.current;
      const curSize = sizeRef.current;
      const prevZoom = cam.zoom;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prevZoom + deltaZoom));
      if (Math.abs(nextZoom - prevZoom) < 1e-6) return false;

      const worldAfter = TILE_SIZE * Math.pow(2, nextZoom);
      cam.zoom = nextZoom;
      cam.mx = (((anchorMx - (px - curSize.width / 2) / worldAfter) % 1) + 1) % 1;
      cam.my = Math.max(0.05, Math.min(0.95, anchorMy - (py - curSize.height / 2) / worldAfter));
      setHudZoom(nextZoom);
      if (nextZoom < prevZoom - 0.001) {
        onMapMoveOrZoomOutRef.current?.("zoom-out");
      }
      emitCameraSnapshotNow();
      scheduleDraw();
      return nextZoom > MIN_ZOOM && nextZoom < MAX_ZOOM;
    },
    [emitCameraSnapshotNow, scheduleDraw],
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      if (animRef.current) {
        cancelAnimationFrame(animRef.current.rafId);
        animRef.current = null;
      }

      const cam = camRef.current;
      const curSize = sizeRef.current;
      const worldBefore = TILE_SIZE * Math.pow(2, cam.zoom);
      const anchorMx = cam.mx + (px - curSize.width / 2) / worldBefore;
      const anchorMy = cam.my + (py - curSize.height / 2) / worldBefore;
      mapWheelAnchorRef.current = { px, py, mx: anchorMx, my: anchorMy };

      const baseDelta = -e.deltaY * (e.deltaMode === 1 ? 0.06 : 0.0022);
      if (baseDelta === 0) return;

      const profile = getWheelPhysicsConfig().map;
      const ctrl = mapWheelCtrlRef.current!;
      const dir = baseDelta > 0 ? 1 : -1;
      const impulse = ctrl.registerWheel(dir, Math.abs(baseDelta), profile);
      const stepDelta = baseDelta * impulse.multiplier;

      const canContinue = applyAnchoredZoomDelta(stepDelta, px, py, anchorMx, anchorMy);
      if (!canContinue) {
        ctrl.cancel();
        return;
      }

      if (impulse.shouldCoast) {
        ctrl.addMomentum(
          impulse.momentumBoost,
          14.0 * Math.max(1, profile.baseMultiplier),
          profile,
          (deltaUnits) => {
            const anchor = mapWheelAnchorRef.current;
            if (!anchor) return false;
            return applyAnchoredZoomDelta(
              deltaUnits,
              anchor.px,
              anchor.py,
              anchor.mx,
              anchor.my,
            );
          },
        );
      }
    },
    [applyAnchoredZoomDelta],
  );

  const findHitCluster = useCallback((px: number, py: number): ScreenCluster | null => {
    const card = findHitThumbCard(px, py);
    if (card) return card;
    const arr = screenClustersRef.current;
    // Search top-down (selected drawn last)
    for (let i = arr.length - 1; i >= 0; i--) {
      const sc = arr[i];
      const r = sc.itemCount > 1 ? Math.min(18, 12 + Math.log2(sc.itemCount) * 2.2) + 5 : 14;
      const dx = px - sc.x;
      const dy = py - sc.y;
      if (dx * dx + dy * dy <= r * r) {
        return sc;
      }
    }
    return null;
  }, [findHitThumbCard]);

  const screenToCoords = useCallback(
    (px: number, py: number): GpsCoordinates => {
      const worldPx = TILE_SIZE * Math.pow(2, camRef.current.zoom);
      const mx = camRef.current.mx + (px - size.width / 2) / worldPx;
      const my = Math.max(0.05, Math.min(0.95, camRef.current.my + (py - size.height / 2) / worldPx));
      return {
        lat: mercYToLat(my),
        lng: wrapLng(mercXToLng(mx)),
      };
    },
    [size.width, size.height],
  );

  const fitPointsNow = useCallback(
    (pts: GpsCoordinates[]) => {
      if (!pts || pts.length === 0) return;
      if (pts.length === 1) {
        animateCameraTo(pts[0].lng, pts[0].lat, 12.5, 380);
        return;
      }
      let minMx = Infinity;
      let maxMx = -Infinity;
      let minMy = Infinity;
      let maxMy = -Infinity;
      for (const p of pts) {
        const mx = lngToMercX(p.lng);
        const my = latToMercY(p.lat);
        if (mx < minMx) minMx = mx;
        if (mx > maxMx) maxMx = mx;
        if (my < minMy) minMy = my;
        if (my > maxMy) maxMy = my;
      }
      const spanX = Math.max(0.0005, maxMx - minMx);
      const spanY = Math.max(0.0005, maxMy - minMy);
      const padW = Math.max(80, size.width - 120);
      const padH = Math.max(80, size.height - 120);
      const zx = Math.log2(padW / (TILE_SIZE * spanX));
      const zy = Math.log2(padH / (TILE_SIZE * spanY));
      const targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(zx, zy)));
      animateCameraTo(mercXToLng((minMx + maxMx) / 2), mercYToLat((minMy + maxMy) / 2), targetZoom, 380);
    },
    [animateCameraTo, size.width, size.height],
  );

  const findHitVertex = useCallback(
    (px: number, py: number): number => {
      const poly = polygonRef.current;
      for (let i = 0; i < poly.length; i++) {
        const sp = projectPoint(poly[i].lng, poly[i].lat, camRef.current, size.width, size.height);
        if (Math.hypot(px - sp.x, py - sp.y) <= 10) return i;
      }
      return -1;
    },
    [projectPoint, size.width, size.height],
  );

  const findHitEdge = useCallback(
    (px: number, py: number): { insertIndex: number; coords: GpsCoordinates } | null => {
      const poly = polygonRef.current;
      if (poly.length < 2) return null;
      const edgeCount = isPolygonClosedRef.current && poly.length >= 3 ? poly.length : poly.length - 1;
      let bestDist = 11;
      let bestIdx = -1;
      for (let i = 0; i < edgeCount; i++) {
        const a = projectPoint(poly[i].lng, poly[i].lat, camRef.current, size.width, size.height);
        const bPt = poly[(i + 1) % poly.length];
        const b = projectPoint(bPt.lng, bPt.lat, camRef.current, size.width, size.height);
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const lenSq = vx * vx + vy * vy;
        if (lenSq < 1) continue;
        const t = Math.max(0.05, Math.min(0.95, ((px - a.x) * vx + (py - a.y) * vy) / lenSq));
        const projX = a.x + t * vx;
        const projY = a.y + t * vy;
        const d = Math.hypot(px - projX, py - projY);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i + 1;
        }
      }
      if (bestIdx < 0) return null;
      return { insertIndex: bestIdx, coords: screenToCoords(px, py) };
    },
    [projectPoint, screenToCoords, size.width, size.height],
  );

  // Keyboard shortcuts for polygon drawing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.key === "Escape") {
        if (interactionModeRef.current === "box-zoom") {
          onInteractionModeChange?.("pan");
        } else if (interactionModeRef.current === "polygon" && !isPolygonClosedRef.current) {
          if (polygonRef.current.length >= 3) {
            onPolygonClosedChange?.(true);
            fitPointsNow(polygonRef.current);
          }
          onInteractionModeChange?.("pan");
        }
      } else if (e.key === "Enter") {
        if (interactionModeRef.current === "polygon" && !isPolygonClosedRef.current && polygonRef.current.length >= 3) {
          e.preventDefault();
          onPolygonClosedChange?.(true);
          onInteractionModeChange?.("pan");
          fitPointsNow(polygonRef.current);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fitPointsNow, onInteractionModeChange, onPolygonClosedChange]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      mapWheelCtrlRef.current?.cancel();
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (animRef.current) {
        cancelAnimationFrame(animRef.current.rafId);
        animRef.current = null;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      // Polygon vertex editing (CTRL-Click delete, SHIFT-Click edge to add, Drag vertex)
      if (polygonRef.current.length > 0 && onPolygonChange) {
        const hitV = findHitVertex(px, py);
        if (hitV >= 0) {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            e.stopPropagation();
            const next = polygonRef.current.filter((_, idx) => idx !== hitV);
            onPolygonChange(next);
            if (next.length < 3) {
              onPolygonClosedChange?.(false);
            }
            return;
          }
          // Clicking vertex 0 while drawing closes the polygon
          if (
            interactionModeRef.current === "polygon" &&
            !isPolygonClosedRef.current &&
            hitV === 0 &&
            polygonRef.current.length >= 3
          ) {
            e.preventDefault();
            onPolygonClosedChange?.(true);
            onInteractionModeChange?.("pan");
            fitPointsNow(polygonRef.current);
            return;
          }
          // Drag existing vertex to reposition
          e.currentTarget.setPointerCapture(e.pointerId);
          vertexDragRef.current = { active: true, pointerId: e.pointerId, index: hitV };
          return;
        }

        // SHIFT-Click on an edge/line to insert a new vertex
        if (e.shiftKey) {
          const hitEdge = findHitEdge(px, py);
          if (hitEdge) {
            e.preventDefault();
            e.stopPropagation();
            const next = [...polygonRef.current];
            next.splice(hitEdge.insertIndex, 0, hitEdge.coords);
            onPolygonChange(next);
            return;
          }
        }
      }

      // Location Picker pin drag initiation (within 22px of active target pin)
      if (
        locationPickerRef.current?.active &&
        locationPickerRef.current.coords &&
        interactionModeRef.current === "pan" &&
        !e.shiftKey
      ) {
        const tp = projectPoint(
          locationPickerRef.current.coords.lng,
          locationPickerRef.current.coords.lat,
          camRef.current,
          size.width,
          size.height,
        );
        if (Math.hypot(px - tp.x, py - tp.y) <= 22) {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          pickerDragRef.current = { active: true, pointerId: e.pointerId };
          return;
        }
      }

      // Box Zoom mode (or Shift+Drag in pan mode)
      if (
        interactionModeRef.current === "box-zoom" ||
        (interactionModeRef.current === "pan" && e.shiftKey)
      ) {
        e.currentTarget.setPointerCapture(e.pointerId);
        boxZoomRef.current = {
          active: true,
          pointerId: e.pointerId,
          startX: px,
          startY: py,
          curX: px,
          curY: py,
        };
        scheduleDraw();
        return;
      }

      // Polygon append vertex mode
      if (interactionModeRef.current === "polygon" && !isPolygonClosedRef.current) {
        e.currentTarget.setPointerCapture(e.pointerId);
        polygonClickRef.current = {
          active: true,
          pointerId: e.pointerId,
          startX: px,
          startY: py,
          moved: false,
        };
        dragRef.current = {
          active: true,
          pointerId: e.pointerId,
          startX: px,
          startY: py,
          startMx: camRef.current.mx,
          startMy: camRef.current.my,
          moved: false,
        };
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      activePointersRef.current.set(e.pointerId, { x: px, y: py });

      if (activePointersRef.current.size === 2) {
        const pts = Array.from(activePointersRef.current.values()) as Array<{ x: number; y: number }>;
        pinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        dragRef.current.active = false;
        return;
      }

      panDismissSentRef.current = false;
      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: px,
        startY: py,
        startMx: camRef.current.mx,
        startMy: camRef.current.my,
        moved: false,
      };
    },
    [
      findHitVertex,
      findHitEdge,
      onPolygonChange,
      onPolygonClosedChange,
      onInteractionModeChange,
      fitPointsNow,
      scheduleDraw,
    ],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      // Update live cursor lat/lng
      const worldPx = TILE_SIZE * Math.pow(2, camRef.current.zoom);
      const mx = camRef.current.mx + (px - size.width / 2) / worldPx;
      const my = Math.max(0, Math.min(1, camRef.current.my + (py - size.height / 2) / worldPx));
      setCursorCoords({ lat: mercYToLat(my), lng: wrapLng(mercXToLng(mx)) });

      if (pickerDragRef.current.active && pickerDragRef.current.pointerId === e.pointerId) {
        const nextCoords = screenToCoords(px, py);
        onPickLocationRef.current?.(nextCoords);
        scheduleDraw();
        return;
      }

      if (vertexDragRef.current.active && vertexDragRef.current.pointerId === e.pointerId && onPolygonChange) {
        const nextCoords = screenToCoords(px, py);
        const next = polygonRef.current.map((pt, idx) =>
          idx === vertexDragRef.current.index ? nextCoords : pt,
        );
        onPolygonChange(next);
        scheduleDraw();
        return;
      }

      if (boxZoomRef.current.active && boxZoomRef.current.pointerId === e.pointerId) {
        boxZoomRef.current.curX = px;
        boxZoomRef.current.curY = py;
        scheduleDraw();
        return;
      }

      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { x: px, y: py });
      }

      // Pinch zoom (touch)
      if (activePointersRef.current.size === 2 && pinchDistRef.current !== null) {
        const pts = Array.from(activePointersRef.current.values()) as Array<{ x: number; y: number }>;
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (pinchDistRef.current > 10 && dist > 10) {
          const factor = dist / pinchDistRef.current;
          const prevZoom = camRef.current.zoom;
          const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prevZoom + Math.log2(factor)));
          camRef.current.zoom = nextZoom;
          setHudZoom(nextZoom);
          if (nextZoom < prevZoom - 0.001) {
            onMapMoveOrZoomOutRef.current?.("zoom-out");
          }
          pinchDistRef.current = dist;
          scheduleDraw();
        }
        return;
      }

      if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
        const dx = px - dragRef.current.startX;
        const dy = py - dragRef.current.startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
          dragRef.current.moved = true;
          if (polygonClickRef.current.active) polygonClickRef.current.moved = true;
          if (!panDismissSentRef.current) {
            panDismissSentRef.current = true;
            onMapMoveOrZoomOutRef.current?.("pan");
          }
        }
        const curWorld = TILE_SIZE * Math.pow(2, camRef.current.zoom);
        camRef.current.mx = (((dragRef.current.startMx - dx / curWorld) % 1) + 1) % 1;
        camRef.current.my = Math.max(0.05, Math.min(0.95, dragRef.current.startMy - dy / curWorld));
        setHoveredCluster(null);
        scheduleDraw();
        return;
      }

      // Highlight hovered polygon vertex
      const hovV = polygonRef.current.length > 0 ? findHitVertex(px, py) : -1;
      if (hovV !== hoveredVertexRef.current) {
        hoveredVertexRef.current = hovV;
        scheduleDraw();
      }

      // Hover hit-test
      const hit = findHitCluster(px, py);
      setHoveredCluster((prev) => (prev?.key === hit?.key && prev?.itemCount === hit?.itemCount ? prev : hit));
      const buttonCard = findHitPlayButton(px, py);
      if ((buttonCard?.key ?? null) !== hoveredButtonKeyRef.current) {
        hoveredButtonKeyRef.current = buttonCard?.key ?? null;
        e.currentTarget.title = buttonCard ? filmstripButtonTitle(buttonCard.itemCount) : "";
        scheduleDraw();
      }
      let allThumbRects: MapScreenThumbRect[] | undefined;
      if (hit && pinDisplayMode === "thumbnails" && thumbCardsRef.current.length > 0) {
        allThumbRects = [];
        for (let i = 0; i < thumbCardsRef.current.length; i++) {
          const tc = thumbCardsRef.current[i];
          if (tc.thumbRect) {
            allThumbRects.push({
              key: tc.key,
              x: tc.thumbRect.x,
              y: tc.thumbRect.y,
              w: tc.thumbRect.w,
              h: tc.thumbRect.h,
            });
          }
        }
      }
      // The filmstrip button counts as outside the thumbnail, so resting on it never expands the group.
      onHoverClusterRef.current?.(
        hit && !buttonCard
          ? {
              members: hit.members,
              itemCount: hit.itemCount,
              primaryLabel: hit.primaryLabel,
              primarySubLabel: hit.primarySubLabel,
              x: hit.x,
              y: hit.y,
              width: size.width,
              height: size.height,
              thumbRect: hit.thumbRect
                ? {
                    key: hit.key,
                    x: hit.thumbRect.x,
                    y: hit.thumbRect.y,
                    w: hit.thumbRect.w,
                    h: hit.thumbRect.h,
                  }
                : undefined,
              allThumbRects,
            }
          : null,
      );
    },
    [size.width, size.height, scheduleDraw, findHitCluster, findHitVertex, onPolygonChange, screenToCoords, pinDisplayMode],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (pickerDragRef.current.active && pickerDragRef.current.pointerId === e.pointerId) {
        pickerDragRef.current.active = false;
        pickerDragRef.current.pointerId = -1;
        const rect = e.currentTarget.getBoundingClientRect();
        const nextCoords = screenToCoords(e.clientX - rect.left, e.clientY - rect.top);
        onPickLocationRef.current?.(nextCoords);
        scheduleDraw();
        return;
      }

      if (vertexDragRef.current.active && vertexDragRef.current.pointerId === e.pointerId) {
        vertexDragRef.current.active = false;
        vertexDragRef.current.pointerId = -1;
        vertexDragRef.current.index = -1;
        return;
      }

      if (boxZoomRef.current.active && boxZoomRef.current.pointerId === e.pointerId) {
        const bz = boxZoomRef.current;
        boxZoomRef.current = { active: false, pointerId: -1, startX: 0, startY: 0, curX: 0, curY: 0 };
        const rw = Math.abs(bz.curX - bz.startX);
        const rh = Math.abs(bz.curY - bz.startY);
        if (rw >= 12 && rh >= 12) {
          const c1 = screenToCoords(bz.startX, bz.startY);
          const c2 = screenToCoords(bz.curX, bz.curY);
          fitPointsNow([c1, c2]);
          if (interactionModeRef.current === "box-zoom") {
            onInteractionModeChange?.("pan");
          }
        }
        scheduleDraw();
        return;
      }

      if (polygonClickRef.current.active && polygonClickRef.current.pointerId === e.pointerId) {
        const wasClick = !polygonClickRef.current.moved;
        polygonClickRef.current.active = false;
        polygonClickRef.current.pointerId = -1;
        dragRef.current.active = false;
        dragRef.current.pointerId = -1;
        if (wasClick && onPolygonChange) {
          const rect = e.currentTarget.getBoundingClientRect();
          const pt = screenToCoords(e.clientX - rect.left, e.clientY - rect.top);
          onPolygonChange([...polygonRef.current, pt]);
        } else {
          emitCameraSnapshotNow();
        }
        return;
      }

      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchDistRef.current = null;
      }
      if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
      const wasClick = !dragRef.current.moved;
      dragRef.current.active = false;
      dragRef.current.pointerId = -1;
      emitCameraSnapshotNow();

      if (!wasClick) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      if (locationPickerRef.current?.active && onPickLocationRef.current) {
        const picked = screenToCoords(px, py);
        onPickLocationRef.current(picked);
        scheduleDraw();
        return;
      }

      const playCard = findHitPlayButton(px, py);
      if (playCard) {
        onPlayGroupRef.current?.(playCard.members);
        return;
      }

      const hit = findHitCluster(px, py);
      if (!hit) {
        onSelectCluster(null);
        return;
      }
      if (hit.members.length > 1) {
        // Multi-location cluster: smoothly zoom in so individual locations separate
        animateCameraTo(hit.coords.lng, hit.coords.lat, Math.min(MAX_ZOOM, camRef.current.zoom + 2.6), 360);
      } else {
        onSelectCluster(hit.members[0].key);
      }
    },
    [
      findHitCluster,
      findHitPlayButton,
      onSelectCluster,
      animateCameraTo,
      emitCameraSnapshotNow,
      screenToCoords,
      fitPointsNow,
      onInteractionModeChange,
      onPolygonChange,
      scheduleDraw,
    ],
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (interactionModeRef.current === "polygon" && !isPolygonClosedRef.current) {
        if (polygonRef.current.length >= 3) {
          onPolygonClosedChange?.(true);
          onInteractionModeChange?.("pan");
          fitPointsNow(polygonRef.current);
        }
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      if (findHitPlayButton(px, py)) return;
      const worldPx = TILE_SIZE * Math.pow(2, camRef.current.zoom);
      const mx = camRef.current.mx + (px - size.width / 2) / worldPx;
      const my = Math.max(0.05, Math.min(0.95, camRef.current.my + (py - size.height / 2) / worldPx));
      animateCameraTo(wrapLng(mercXToLng(mx)), mercYToLat(my), camRef.current.zoom + 1.8, 300);
    },
    [size.width, size.height, animateCameraTo, findHitPlayButton, fitPointsNow, onInteractionModeChange, onPolygonClosedChange],
  );

  // Accurate scale bar at current viewport center latitude
  const scaleInfo = useMemo(() => {
    const centerLat = mercYToLat(camRef.current.my);
    const metersPerPx =
      (156543.03392 * Math.cos((centerLat * Math.PI) / 180)) / Math.pow(2, hudZoom);
    return formatScaleBar(Math.max(0.01, metersPerPx));
  }, [hudZoom]);

  const loadingStageText = !bundle.baseReady
    ? "Loading offline world map..."
    : !bundle.detailReady
      ? "Loading 1:10m coastlines, cities & borders..."
      : !bundle.roadsReady
        ? "Loading global highways..."
        : null;

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden select-none touch-none"
      style={{ backgroundColor: palette.ocean }}
    >
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          setHoveredCluster(null);
          hoveredButtonKeyRef.current = null;
          setCursorCoords(null);
          onHoverClusterRef.current?.(null);
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => {
          if (!onContextMenuCluster || locationPicker?.active || interactionMode !== "pan") return;
          const rect = e.currentTarget.getBoundingClientRect();
          const hit = findHitCluster(e.clientX - rect.left, e.clientY - rect.top);
          if (hit) onContextMenuCluster(e, hit.members);
        }}
        className={`w-full h-full block ${
          locationPicker?.active || interactionMode === "box-zoom" || interactionMode === "polygon"
            ? "cursor-crosshair"
            : hoveredCluster
              ? "cursor-pointer"
              : "cursor-grab active:cursor-grabbing"
        }`}
      />

      {/* Lightweight progressive load indicator (disappears once complete) */}
      {loadingStageText && (
        <div
          className="absolute top-3 left-3 px-2.5 py-1 rounded-md text-[11px] font-mono backdrop-blur-sm pointer-events-none"
          style={{
            backgroundColor: palette.uiBg,
            border: `1px solid ${palette.uiBorder}`,
            color: palette.uiText,
          }}
        >
          {loadingStageText}
        </div>
      )}

      {/* Interactive Box-Zoom / Polygon Control Hints */}
      {(interactionMode === "box-zoom" ||
        interactionMode === "polygon" ||
        polygon.length > 0) && (
        <div
          className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-lg text-[11px] font-mono shadow-xl backdrop-blur-md flex flex-wrap items-center justify-center gap-2 max-w-[92%]"
          style={{
            backgroundColor: palette.uiBg,
            border: `1px solid ${palette.uiBorder}`,
            color: palette.uiText,
          }}
        >
          {interactionMode === "box-zoom" ? (
            <span>Drag a box on the map to zoom in · Esc to cancel</span>
          ) : interactionMode === "polygon" && !isPolygonClosed ? (
            <>
              <span>
                Click: Add point ({polygon.length}) · Double-click/Enter/Green dot: Finish · Drag vertex: Move · Shift+Click line: Insert · Ctrl+Click vertex: Delete
              </span>
              {polygon.length >= 3 && (
                <button
                  type="button"
                  onClick={() => {
                    onPolygonClosedChange?.(true);
                    onInteractionModeChange?.("pan");
                    fitPointsNow(polygon);
                  }}
                  className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold cursor-pointer"
                >
                  Finish
                </button>
              )}
            </>
          ) : (
            <>
              <span>
                Polygon filter active ({polygon.length} pts) · Drag vertex: Move · Shift+Click line: Add vertex · Ctrl+Click vertex: Delete
              </span>
              <button
                type="button"
                onClick={() => fitPointsNow(polygon)}
                className="px-2 py-0.5 rounded bg-sky-600/80 hover:bg-sky-500 text-white text-[10px] font-semibold cursor-pointer"
              >
                Fit
              </button>
              {onPolygonChange && (
                <button
                  type="button"
                  onClick={() => {
                    onPolygonChange([]);
                    onPolygonClosedChange?.(false);
                    onInteractionModeChange?.("pan");
                  }}
                  className="px-2 py-0.5 rounded bg-red-600/75 hover:bg-red-500 text-white text-[10px] font-semibold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Hover tooltip */}
      {!hideBuiltinTooltip && hoveredCluster && !selectedClusterKey && (
        <div
          className="absolute z-20 pointer-events-none px-2.5 py-1.5 rounded-lg shadow-xl max-w-[230px]"
          style={{
            left: Math.min(size.width - 240, Math.max(8, hoveredCluster.x + 14)),
            top: Math.max(8, hoveredCluster.y - 46),
            backgroundColor: palette.uiBg,
            border: `1px solid ${palette.uiBorder}`,
            color: palette.uiText,
          }}
        >
          <div className="text-[11px] font-semibold truncate">
            {hoveredCluster.members.length > 1
              ? `${hoveredCluster.itemCount} items in ${hoveredCluster.members.length} spots`
              : hoveredCluster.primaryLabel}
          </div>
          <div className="text-[10px] opacity-75 font-mono truncate">
            {hoveredCluster.members.length > 1
              ? "Click to zoom in"
              : hoveredCluster.primarySubLabel}
          </div>
        </div>
      )}

      {/* Selected pin floating popup */}
      {selectedClusterKey &&
        selectedScreenPos &&
        renderSelectedPopup &&
        renderSelectedPopup({
          x: selectedScreenPos.x,
          y: selectedScreenPos.y,
          width: size.width,
          height: size.height,
        })}

      {/* Zoom Controls (Right Side) */}
      <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() =>
            animateCameraTo(
              mercXToLng(camRef.current.mx),
              mercYToLat(camRef.current.my),
              camRef.current.zoom + 1.2,
              260,
            )
          }
          className="w-8 h-8 rounded-lg flex items-center justify-center shadow-lg cursor-pointer transition-opacity hover:opacity-100 opacity-90"
          style={{
            backgroundColor: palette.uiBg,
            border: `1px solid ${palette.uiBorder}`,
            color: palette.uiText,
          }}
          title="Zoom in"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() =>
            animateCameraTo(
              mercXToLng(camRef.current.mx),
              mercYToLat(camRef.current.my),
              camRef.current.zoom - 1.2,
              260,
            )
          }
          className="w-8 h-8 rounded-lg flex items-center justify-center shadow-lg cursor-pointer transition-opacity hover:opacity-100 opacity-90"
          style={{
            backgroundColor: palette.uiBg,
            border: `1px solid ${palette.uiBorder}`,
            color: palette.uiText,
          }}
          title="Zoom out"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => animateCameraTo(0, 20, 2.0, 420)}
          className="w-8 h-8 rounded-lg flex items-center justify-center shadow-lg cursor-pointer transition-opacity hover:opacity-100 opacity-90"
          style={{
            backgroundColor: palette.uiBg,
            border: `1px solid ${palette.uiBorder}`,
            color: palette.uiText,
          }}
          title="Reset to whole world"
        >
          <Globe className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom Bar: Live Coordinates + Scale Bar + Layer Zoom readout */}
      <div
        className="absolute bottom-3 right-3 z-10 flex items-center gap-3 px-2.5 py-1.5 rounded-lg text-[10px] font-mono backdrop-blur-sm pointer-events-none"
        style={{
          backgroundColor: palette.uiBg,
          border: `1px solid ${palette.uiBorder}`,
          color: palette.uiText,
        }}
      >
        {cursorCoords && (
          <span className="tabular-nums opacity-85 hidden sm:inline">
            {cursorCoords.lat.toFixed(5)}, {cursorCoords.lng.toFixed(5)}
          </span>
        )}
        <span className="opacity-65 tabular-nums flex items-center gap-1">
          <Layers className="w-3 h-3" />Z{hudZoom.toFixed(1)}
        </span>
        <div className="flex flex-col items-end gap-0.5 leading-none">
          <div className="flex items-center gap-1.5">
            <span className="opacity-90">{scaleInfo.label}</span>
            <span
              className="block h-1.5 border-x border-b"
              style={{ width: scaleInfo.widthPx, borderColor: palette.uiText }}
            />
          </div>
          <div className="flex items-center gap-1.5 opacity-65 text-[9px]">
            <span>{scaleInfo.imperialLabel}</span>
            <span
              className="block h-1 border-x border-t"
              style={{ width: scaleInfo.imperialWidthPx, borderColor: palette.uiText }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default OfflineVectorMapCanvas;
