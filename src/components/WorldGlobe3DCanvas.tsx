import React, { useEffect, useRef, useState, useCallback } from "react";
import * as THREE from "three";
import { Plus, Minus, Globe } from "lucide-react";
import {
  OfflineMapBundle,
  SvecLayer,
  getOfflineMapBundle,
  subscribeOfflineMapBundle,
} from "../map/offlineMapData";
import { GpsCoordinates } from "../gpsUtils";
import {
  MapScreenThumbRect,
  OfflineMapCameraTarget,
  OfflineMapPinCluster,
  OfflineMapTheme,
  VisibleMapThumbEntry,
  VisibleMapThumbSnapshot,
} from "./OfflineVectorMapCanvas";
import { getDecodedMapImage } from "./mapThumbnailHelper";
import {
  getMapThumbScale,
  subscribeMapThumbScale,
} from "./mapThumbScale";
import {
  drawThumbFilmstripButton,
  drawVideoTriangle,
  filmstripButtonTitle,
  isOnThumbButton,
  thumbFilmstripButton,
} from "./MapThumbMarks";
import {
  WheelMomentumController,
  getWheelPhysicsConfig,
} from "../wheelPhysicsSettings";

const GLOBE_RADIUS = 1.0;
const MIN_CAM_DIST = 1.38;
const MAX_CAM_DIST = 4.5;
// Above this thumbnail size, cards are painted at double resolution so they stay sharp
const HI_RES_THUMB_SCALE = 1.5;
const SPRITE_W = 192;
const SPRITE_H = 128;
const SPRITE_BUTTON = thumbFilmstripButton({ x: 8, y: 8, w: SPRITE_W - 16, h: SPRITE_H - 26 });

export interface GlobeHoverPayload {
  cluster: OfflineMapPinCluster;
  x: number;
  y: number;
  width: number;
  height: number;
  thumbRect?: MapScreenThumbRect;
  allThumbRects?: MapScreenThumbRect[];
}

export interface GlobeOrbitSnapshot {
  lat: number;
  lng: number;
  dist: number;
}

interface WorldGlobe3DCanvasProps {
  theme: OfflineMapTheme;
  clusters: OfflineMapPinCluster[];
  selectedClusterKey: string | null;
  onSelectCluster: (key: string | null) => void;
  /** Right-click on a pin or thumbnail. */
  onContextMenuCluster?: (e: React.MouseEvent, members: OfflineMapPinCluster[]) => void;
  /** Adds a filmstrip button to every thumbnail, which plays all of its items. */
  onPlayGroup?: (members: OfflineMapPinCluster[]) => void;
  /** Whether a video is among the items, which puts a triangle on the thumbnail. */
  hasClusterVideo?: (clusterKey: string) => boolean;
  cameraTarget?: OfflineMapCameraTarget | null;
  /** Lets cameraTarget place the globe beside the middle, as Memory Show does. Otherwise it stays centered. */
  allowOffCenter?: boolean;
  /** Orbit position to start from (restores the previous view) */
  initialOrbit?: GlobeOrbitSnapshot | null;
  /** Reports the orbit position when the globe is closed */
  onOrbitSave?: (orbit: GlobeOrbitSnapshot) => void;
  pinDisplayMode: "pins" | "thumbnails";
  animateThumbnails: boolean;
  thumbTick: number;
  getClusterThumbUrl?: (cluster: OfflineMapPinCluster, shuffleIdx: number) => string | null;
  onHoverClusterChange?: (payload: GlobeHoverPayload | null) => void;
  arcFrom?: GpsCoordinates | null;
  arcTo?: GpsCoordinates | null;
  arcIsFlight?: boolean;
  arcFlightDurationMs?: number;
  activePulseCoords?: GpsCoordinates | null;
  onActivePulseScreenPos?: (pos: { x: number; y: number } | null) => void;
  slowAutoRotate?: boolean;
  onMapMoveOrZoomOut?: (reason: "pan" | "zoom-out") => void;
  renderSelectedPopup?: (pos: { x: number; y: number; width: number; height: number }) => React.ReactNode;
  visibleThumbsGetterRef?: React.MutableRefObject<(() => VisibleMapThumbSnapshot | null) | null>;
}

function latLngToVec3(lat: number, lng: number, radius: number = GLOBE_RADIUS): THREE.Vector3 {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

function isSoftwareWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function hash2D(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number): number {
  return (
    valueNoise(x, y) * 0.55 +
    valueNoise(x * 2.1, y * 2.1) * 0.28 +
    valueNoise(x * 4.3, y * 4.3) * 0.17
  );
}

function pickBiomeColor(lat: number, lng: number, subtype: number): string {
  const absLat = Math.abs(lat);
  const n = fbm((lng + 180) * 0.06, (lat + 90) * 0.06);
  // Polar ice caps
  if (absLat > 71 || (lat < -62)) {
    const shade = Math.round(220 + n * 30);
    return `rgb(${shade - 6}, ${shade}, ${Math.min(255, shade + 10)})`;
  }
  // Sahara / Arabia / Central Asia / Outback / SW US arid belts
  const inSahara = lat > 14 && lat < 33 && lng > -16 && lng < 56;
  const inOutback = lat < -18 && lat > -32 && lng > 114 && lng < 142;
  const inSubtrop = absLat > 17 && absLat < 35 && n > 0.52;
  if (inSahara || inOutback || inSubtrop) {
    const r = Math.round(168 + n * 36 + (subtype % 3) * 4);
    const g = Math.round(145 + n * 28);
    const b = Math.round(102 + n * 22);
    return `rgb(${r}, ${g}, ${b})`;
  }
  // Equatorial rainforest
  if (absLat < 16) {
    const r = Math.round(42 + n * 26);
    const g = Math.round(88 + n * 34 + (subtype % 3) * 3);
    const b = Math.round(46 + n * 20);
    return `rgb(${r}, ${g}, ${b})`;
  }
  // Temperate forest & plains
  if (absLat < 52) {
    const r = Math.round(68 + n * 38 + (subtype % 4) * 3);
    const g = Math.round(104 + n * 36 + (subtype % 3) * 2);
    const b = Math.round(58 + n * 24);
    return `rgb(${r}, ${g}, ${b})`;
  }
  // Boreal / tundra
  const t = Math.min(1, (absLat - 52) / 19);
  const r = Math.round(78 + t * 88 + n * 18);
  const g = Math.round(98 + t * 76 + n * 18);
  const b = Math.round(72 + t * 92 + n * 16);
  return `rgb(${r}, ${g}, ${b})`;
}

interface GlobeTextures {
  diffuse: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
}

function drawEquirectPolygons(
  ctx: CanvasRenderingContext2D,
  layer: SvecLayer | null,
  w: number,
  h: number,
  getFill: (ftLat: number, ftLng: number, subtype: number) => string | null,
  strokeStyle: string | null,
  lineWidth: number,
) {
  if (!layer) return;
  const invS = layer.invScale;
  for (let i = 0; i < layer.features.length; i++) {
    const ft = layer.features[i];
    const cLat = (ft.minLat + ft.maxLat) * 0.5;
    const cLng = (ft.minLng + ft.maxLng) * 0.5;
    ctx.beginPath();
    for (let pi = 0; pi < ft.parts.length; pi++) {
      const pts = ft.parts[pi];
      if (pts.length < 6) continue;
      let prevLng = pts[0] * invS;
      for (let k = 0; k < pts.length; k += 2) {
        const lng = pts[k] * invS;
        const lat = pts[k + 1] * invS;
        const x = ((lng + 180) / 360) * w;
        const y = ((90 - lat) / 180) * h;
        if (k === 0 || Math.abs(lng - prevLng) > 160) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        prevLng = lng;
      }
      ctx.closePath();
    }
    const fill = getFill(cLat, cLng, ft.subtype);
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

function drawEquirectLines(
  ctx: CanvasRenderingContext2D,
  layer: SvecLayer | null,
  w: number,
  h: number,
  strokeStyle: string,
  lineWidth: number,
  maxRank: number = 6,
) {
  if (!layer) return;
  const invS = layer.invScale;
  ctx.beginPath();
  for (let i = 0; i < layer.features.length; i++) {
    const ft = layer.features[i];
    if (ft.rank > maxRank) continue;
    for (let pi = 0; pi < ft.parts.length; pi++) {
      const pts = ft.parts[pi];
      if (pts.length < 4) continue;
      let prevLng = pts[0] * invS;
      for (let k = 0; k < pts.length; k += 2) {
        const lng = pts[k] * invS;
        const lat = pts[k + 1] * invS;
        const x = ((lng + 180) / 360) * w;
        const y = ((90 - lat) / 180) * h;
        if (k === 0 || Math.abs(lng - prevLng) > 160) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        prevLng = lng;
      }
    }
  }
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function generateEarthTextures(
  bundle: OfflineMapBundle,
  theme: OfflineMapTheme,
): GlobeTextures {
  const W = 2048;
  const H = 1024;

  const diffC = document.createElement("canvas");
  diffC.width = W;
  diffC.height = H;
  const dCtx = diffC.getContext("2d")!;

  const bumpC = document.createElement("canvas");
  bumpC.width = W;
  bumpC.height = H;
  const bCtx = bumpC.getContext("2d")!;

  const roughC = document.createElement("canvas");
  roughC.width = W;
  roughC.height = H;
  const rCtx = roughC.getContext("2d")!;

  const emisC = document.createElement("canvas");
  emisC.width = W;
  emisC.height = H;
  const eCtx = emisC.getContext("2d")!;

  // 1. Ocean backdrop with bathymetric latitude gradient
  const oceanGrad = dCtx.createLinearGradient(0, 0, 0, H);
  if (theme === "real") {
    oceanGrad.addColorStop(0, "#1d4268");
    oceanGrad.addColorStop(0.18, "#0f3159");
    oceanGrad.addColorStop(0.5, "#082447");
    oceanGrad.addColorStop(0.82, "#0f3159");
    oceanGrad.addColorStop(1, "#1e4469");
  } else if (theme === "atlas") {
    oceanGrad.addColorStop(0, "#d7e8f5");
    oceanGrad.addColorStop(0.5, "#b5d6ee");
    oceanGrad.addColorStop(1, "#d7e8f5");
  } else if (theme === "blueprint") {
    oceanGrad.addColorStop(0, "#051936");
    oceanGrad.addColorStop(0.5, "#072145");
    oceanGrad.addColorStop(1, "#051936");
  } else {
    oceanGrad.addColorStop(0, "#091224");
    oceanGrad.addColorStop(0.5, "#0a172c");
    oceanGrad.addColorStop(1, "#091224");
  }
  dCtx.fillStyle = oceanGrad;
  dCtx.fillRect(0, 0, W, H);

  // Subtle graticule on non-real themes
  if (theme !== "real") {
    dCtx.strokeStyle =
      theme === "blueprint"
        ? "rgba(56, 189, 248, 0.16)"
        : theme === "atlas"
          ? "rgba(30, 64, 115, 0.12)"
          : "rgba(148, 163, 184, 0.08)";
    dCtx.lineWidth = 1;
    for (let lng = -180; lng <= 180; lng += 15) {
      const x = ((lng + 180) / 360) * W;
      dCtx.beginPath();
      dCtx.moveTo(x, 0);
      dCtx.lineTo(x, H);
      dCtx.stroke();
    }
    for (let lat = -75; lat <= 75; lat += 15) {
      const y = ((90 - lat) / 180) * H;
      dCtx.beginPath();
      dCtx.moveTo(0, y);
      dCtx.lineTo(W, y);
      dCtx.stroke();
    }
  }

  // Base ocean roughness (glossy water) & bump (flat sea level)
  bCtx.fillStyle = "#181818";
  bCtx.fillRect(0, 0, W, H);
  rCtx.fillStyle = theme === "real" ? "#3b3b3b" : "#5e5e5e";
  rCtx.fillRect(0, 0, W, H);
  eCtx.fillStyle = "#000000";
  eCtx.fillRect(0, 0, W, H);

  const countries = bundle.countries50m || bundle.countries10m;
  const states = bundle.states50m || bundle.states10m;
  const lakes = bundle.lakes50m || bundle.lakes10m;
  const rivers = bundle.rivers50m || bundle.rivers10m;

  // Soft continental shelf glow around coasts in Real World mode
  if (theme === "real" && countries) {
    dCtx.save();
    drawEquirectPolygons(
      dCtx,
      countries,
      W,
      H,
      () => null,
      "rgba(42, 148, 178, 0.34)",
      11,
    );
    drawEquirectPolygons(
      dCtx,
      countries,
      W,
      H,
      () => null,
      "rgba(66, 178, 198, 0.25)",
      5,
    );
    dCtx.restore();
  }

  // Landmasses
  drawEquirectPolygons(
    dCtx,
    countries,
    W,
    H,
    (lat, lng, subtype) => {
      if (theme === "real") return pickBiomeColor(lat, lng, subtype);
      if (theme === "atlas") {
        const tints = ["#f2eee2", "#ebe6d8", "#eef0e2", "#e8eee3", "#f3ece4"];
        return tints[Math.abs(subtype) % tints.length];
      }
      if (theme === "blueprint") {
        const tints = ["#0d294d", "#0c2547", "#0f3059", "#0b2444"];
        return tints[Math.abs(subtype) % tints.length];
      }
      const tints = ["#172235", "#19263c", "#162334", "#1b2940"];
      return tints[Math.abs(subtype) % tints.length];
    },
    theme === "real"
      ? "rgba(25, 42, 34, 0.45)"
      : theme === "blueprint"
        ? "rgba(56, 189, 248, 0.72)"
        : theme === "atlas"
          ? "#8d8676"
          : "#3b567c",
    theme === "blueprint" ? 1.4 : 0.9,
  );

  // Subtle biome elevation & coastal highlights for Real World mode
  if (theme === "real" && countries) {
    // Organic subtle texture flecks on land via soft radial patches
    dCtx.save();
    drawEquirectPolygons(
      dCtx,
      countries,
      W,
      H,
      (lat, lng) => {
        const n = fbm((lng + 180) * 0.14, (lat + 90) * 0.14);
        return n > 0.56 ? "rgba(255, 245, 220, 0.08)" : "rgba(18, 42, 24, 0.08)";
      },
      null,
      0,
    );
    dCtx.restore();
  }

  // Land bump + matte roughness
  drawEquirectPolygons(
    bCtx,
    countries,
    W,
    H,
    (lat, lng) => {
      const n = fbm((lng + 180) * 0.12, (lat + 90) * 0.12);
      const v = Math.round(90 + n * 120);
      return `rgb(${v},${v},${v})`;
    },
    "#444444",
    2,
  );
  drawEquirectPolygons(rCtx, countries, W, H, () => "#d2d2d2", null, 0);

  // Lakes
  drawEquirectPolygons(
    dCtx,
    lakes,
    W,
    H,
    () =>
      theme === "real"
        ? "#0e4774"
        : theme === "atlas"
          ? "#b7d6f0"
          : theme === "blueprint"
            ? "#06172d"
            : "#0c1c31",
    theme === "blueprint" ? "#0ea5e9" : null,
    0.7,
  );
  drawEquirectPolygons(rCtx, lakes, W, H, () => "#3b3b3b", null, 0);

  // Rivers
  drawEquirectLines(
    dCtx,
    rivers,
    W,
    H,
    theme === "real"
      ? "rgba(56, 152, 206, 0.55)"
      : theme === "blueprint"
        ? "rgba(56, 189, 248, 0.5)"
        : "rgba(56, 146, 214, 0.45)",
    0.8,
    5,
  );

  // Subtle state borders
  drawEquirectLines(
    dCtx,
    states,
    W,
    H,
    theme === "real"
      ? "rgba(255, 255, 255, 0.14)"
      : theme === "blueprint"
        ? "rgba(125, 211, 252, 0.28)"
        : theme === "atlas"
          ? "rgba(130, 124, 110, 0.35)"
          : "rgba(100, 128, 168, 0.28)",
    0.6,
    6,
  );

  // Soft city lights glow on emissive map (warm gold in Real/Dark modes)
  if ((theme === "real" || theme === "dark") && bundle.cities.length > 0) {
    const cityLimit = Math.min(bundle.cities.length, 2200);
    for (let i = 0; i < cityLimit; i++) {
      const c = bundle.cities[i];
      if (c.pop < 80000 && c.capType !== 1) continue;
      const x = ((c.lng + 180) / 360) * W;
      const y = ((90 - c.lat) / 180) * H;
      const rad = c.pop > 3_000_000 ? 4.2 : c.pop > 800_000 ? 2.6 : 1.5;
      const g = eCtx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, c.pop > 2_000_000 ? "rgba(255, 224, 148, 0.9)" : "rgba(255, 200, 112, 0.55)");
      g.addColorStop(1, "rgba(255, 180, 80, 0)");
      eCtx.fillStyle = g;
      eCtx.beginPath();
      eCtx.arc(x, y, rad, 0, Math.PI * 2);
      eCtx.fill();
    }
  }

  const diffuse = new THREE.CanvasTexture(diffC);
  diffuse.colorSpace = THREE.SRGBColorSpace;
  diffuse.anisotropy = 4;

  const bump = new THREE.CanvasTexture(bumpC);
  const roughness = new THREE.CanvasTexture(roughC);
  const emissive = new THREE.CanvasTexture(emisC);
  emissive.colorSpace = THREE.SRGBColorSpace;

  return { diffuse, bump, roughness, emissive };
}

function generateCloudTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    const ny = y / H;
    const latBand = Math.sin(ny * Math.PI);
    for (let x = 0; x < W; x++) {
      const nx = x / W;
      // Tile smoothly in X using circular sampling
      const angle = nx * Math.PI * 2;
      const n1 = fbm(Math.cos(angle) * 2.4 + 5, Math.sin(angle) * 2.4 + ny * 6.5);
      const n2 = fbm(Math.cos(angle) * 5.2 + 12, Math.sin(angle) * 5.2 + ny * 12.0);
      const v = n1 * 0.68 + n2 * 0.32;
      const alpha = Math.max(0, Math.min(1, (v - 0.56) * 3.1)) * (0.35 + 0.65 * latBand);
      const idx = (y * W + x) * 4;
      d[idx] = 242;
      d[idx + 1] = 247;
      d[idx + 2] = 255;
      d[idx + 3] = Math.round(alpha * 115);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function drawRoundedThumbCardTexture(
  img: HTMLImageElement | null,
  hasReal: boolean,
  itemCount: number,
  isSelected: boolean,
  resolution: number,
  hasVideo: boolean,
): THREE.CanvasTexture {
  const W = SPRITE_W;
  const H = SPRITE_H;
  const c = document.createElement("canvas");
  c.width = W * resolution;
  c.height = H * resolution;
  const ctx = c.getContext("2d")!;
  ctx.scale(resolution, resolution);
  ctx.clearRect(0, 0, W, H);

  const pad = 8;
  const cw = W - pad * 2;
  const ch = H - pad * 2 - 10;
  const accent = hasReal ? "#10b981" : "#f59e0b";

  // Luminous map-thumbnail glow aura
  ctx.save();
  ctx.shadowColor = isSelected
    ? "rgba(255,255,255,0.9)"
    : hasReal
      ? "rgba(52, 211, 153, 0.85)"
      : "rgba(251, 191, 36, 0.85)";
  ctx.shadowBlur = isSelected ? 18 : 14;
  ctx.fillStyle = "#09090b";
  ctx.beginPath();
  ctx.roundRect(pad, pad, cw, ch, 14);
  ctx.fill();
  ctx.restore();

  // Image clipped inside rounded frame
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad + 3, pad + 3, cw - 6, ch - 6, 11);
  ctx.clip();
  if (img && img.complete && img.naturalWidth > 0) {
    const sr = img.naturalWidth / img.naturalHeight;
    const dr = (cw - 6) / (ch - 6);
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
    ctx.drawImage(img, sx, sy, sw, sh, pad + 3, pad + 3, cw - 6, ch - 6);
  } else {
    const g = ctx.createLinearGradient(0, pad, cw, ch);
    g.addColorStop(0, hasReal ? "#064e3b" : "#78350f");
    g.addColorStop(1, "#0f172a");
    ctx.fillStyle = g;
    ctx.fillRect(pad + 3, pad + 3, cw - 6, ch - 6);
  }
  ctx.restore();

  // Glowing rim ring
  ctx.strokeStyle = isSelected ? "#ffffff" : hasReal ? "#34d399" : "#fbbf24";
  ctx.lineWidth = isSelected ? 5 : 4.2;
  ctx.beginPath();
  ctx.roundRect(pad + 1.5, pad + 1.5, cw - 3, ch - 3, 13);
  ctx.stroke();

  // Pointer tip dot
  ctx.beginPath();
  ctx.arc(W / 2, H - 8, 5, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.stroke();

  if (hasVideo) drawVideoTriangle(ctx, { x: pad, y: pad, w: cw, h: ch });

  // Count badge if > 1
  if (itemCount > 1) {
    const txt = itemCount > 999 ? "999+" : String(itemCount);
    ctx.font = "700 20px ui-monospace, SFMono-Regular, monospace";
    const tw = ctx.measureText(txt).width;
    const bw = tw + 16;
    const bh = 28;
    const bx = W - pad - bw - 4;
    const by = pad + 4;
    ctx.fillStyle = "rgba(9, 9, 11, 0.88)";
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 8);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(txt, bx + bw / 2, by + bh / 2 + 1);
  }

  drawThumbFilmstripButton(ctx, SPRITE_BUTTON, false);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sizes every thumbnail card for the current slider value and camera position. */
function layoutThumbSprites(pinsGroup: THREE.Group, camera: THREE.PerspectiveCamera): void {
  const scale = getMapThumbScale();
  const enlarged = scale > 1;
  const viewHeightPerDist = 2 * Math.tan((camera.fov * Math.PI) / 360);
  for (const child of pinsGroup.children) {
    const base = child.userData.thumbBaseSize as number | undefined;
    if (!base) continue;
    const sprite = child as THREE.Sprite;
    // Keep an enlarged card within about half the view height when the camera is very close
    const maxSize = 0.55 * viewHeightPerDist * camera.position.distanceTo(sprite.position);
    const size = Math.min(base * scale, Math.max(base, maxSize));
    sprite.scale.set(size * 1.5, size, 1);
    // Grow upward from the location instead of over it
    sprite.center.set(0.5, 0.5 * Math.min(1, base / size));
    // Enlarged cards would be cut by the globe's curve, so hide the far side here instead
    sprite.material.depthTest = !enlarged;
    const facing = (child.userData.surfaceNormal as THREE.Vector3).dot(camera.position);
    sprite.visible = facing > GLOBE_RADIUS * (enlarged ? 0.97 : 0.8);
  }
}

const WorldGlobe3DCanvas: React.FC<WorldGlobe3DCanvasProps> = ({
  theme,
  clusters,
  selectedClusterKey,
  onSelectCluster,
  onContextMenuCluster,
  onPlayGroup,
  hasClusterVideo,
  cameraTarget,
  allowOffCenter = false,
  initialOrbit = null,
  onOrbitSave,
  pinDisplayMode,
  animateThumbnails,
  thumbTick,
  getClusterThumbUrl,
  onHoverClusterChange,
  arcFrom,
  arcTo,
  arcIsFlight = false,
  arcFlightDurationMs = 2800,
  activePulseCoords,
  onActivePulseScreenPos,
  slowAutoRotate = false,
  onMapMoveOrZoomOut,
  renderSelectedPopup,
  visibleThumbsGetterRef,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [bundle, setBundle] = useState<OfflineMapBundle>(() => getOfflineMapBundle());
  const [selectedScreenPos, setSelectedScreenPos] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [isFallbackError, setIsFallbackError] = useState(false);

  const clustersRef = useRef(clusters);
  clustersRef.current = clusters;
  const selectedKeyRef = useRef(selectedClusterKey);
  selectedKeyRef.current = selectedClusterKey;
  const onSelectClusterRef = useRef(onSelectCluster);
  onSelectClusterRef.current = onSelectCluster;
  const onHoverClusterRef = useRef(onHoverClusterChange);
  onHoverClusterRef.current = onHoverClusterChange;
  const onMapMoveOrZoomOutRef = useRef(onMapMoveOrZoomOut);
  onMapMoveOrZoomOutRef.current = onMapMoveOrZoomOut;
  const getThumbRef = useRef(getClusterThumbUrl);
  getThumbRef.current = getClusterThumbUrl;
  const hasClusterVideoRef = useRef(hasClusterVideo);
  hasClusterVideoRef.current = hasClusterVideo;
  const slowAutoRotateRef = useRef(slowAutoRotate);
  slowAutoRotateRef.current = slowAutoRotate;
  const activePulseCoordsRef = useRef(activePulseCoords);
  activePulseCoordsRef.current = activePulseCoords;
  const onPulseScreenPosRef = useRef(onActivePulseScreenPos);
  onPulseScreenPosRef.current = onActivePulseScreenPos;
  const viewFocusFracRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });

  // Spherical camera state in refs for silky 60fps orbiting
  const camSphRef = useRef({
    lat: initialOrbit?.lat ?? 20,
    lng: initialOrbit?.lng ?? 10,
    dist: initialOrbit?.dist ?? 2.9,
    targetLat: 20,
    targetLng: 10,
    targetDist: 2.9,
    isFlying: false,
    flyStart: 0,
    flyDur: 900,
    fromVec: new THREE.Vector3(),
    toVec: new THREE.Vector3(),
    fromDist: 2.9,
    toDist: 2.9,
    velLat: 0,
    velLng: 0,
  });

  const onOrbitSaveRef = useRef(onOrbitSave);
  onOrbitSaveRef.current = onOrbitSave;
  useEffect(() => {
    return () => {
      const s = camSphRef.current;
      onOrbitSaveRef.current?.(
        s.isFlying
          ? { lat: s.targetLat, lng: s.targetLng, dist: s.targetDist }
          : { lat: s.lat, lng: s.lng, dist: s.dist },
      );
    };
  }, []);

  const sceneRefs = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    earthMat: THREE.MeshStandardMaterial;
    cloudsMesh: THREE.Mesh;
    pinsGroup: THREE.Group;
    arcGroup: THREE.Group;
    pulseGroup: THREE.Group;
    earthTextures: GlobeTextures | null;
    isSoftwareGl: boolean;
    hitMeshes: Array<{ mesh: THREE.Object3D; cluster: OfflineMapPinCluster }>;
    requestRender: () => void;
    disposeSpriteTextures: () => void;
    flightCurve: THREE.CatmullRomCurve3 | null;
    flightPlane: THREE.Object3D | null;
    flightStartMs: number;
    flightDurMs: number;
  } | null>(null);

  const lastCameraSeqRef = useRef<number>(-1);
  const [thumbRebuildSeq, setThumbRebuildSeq] = useState(0);

  useEffect(() => {
    return subscribeOfflineMapBundle((next) => setBundle({ ...next }));
  }, []);

  const flyToCoords = useCallback((lat: number, lng: number, dist: number = 1.95, durationMs: number = 1100) => {
    const s = camSphRef.current;
    s.fromVec.copy(latLngToVec3(s.lat, s.lng, 1)).normalize();
    s.toVec.copy(latLngToVec3(lat, lng, 1)).normalize();
    s.fromDist = s.dist;
    s.toDist = Math.max(MIN_CAM_DIST, Math.min(MAX_CAM_DIST, dist));
    s.targetLat = lat;
    s.targetLng = lng;
    s.targetDist = s.toDist;
    s.flyStart = performance.now();
    s.flyDur = durationMs;
    s.isFlying = true;
    s.velLat = 0;
    s.velLng = 0;
    sceneRefs.current?.requestRender();
  }, []);

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = isSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      setIsFallbackError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

    const w = Math.max(100, container.clientWidth);
    const h = Math.max(100, container.clientHeight);
    renderer.setSize(w, h);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#020612");

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 80);

    // Subtle deep-space starfield
    const starCount = 2400;
    const starPos = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 16 + Math.random() * 24;
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const bright = 0.55 + Math.random() * 0.45;
      starColors[i * 3] = bright * (0.9 + Math.random() * 0.1);
      starColors[i * 3 + 1] = bright * (0.92 + Math.random() * 0.08);
      starColors[i * 3 + 2] = bright;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.08,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      sizeAttenuation: true,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Lighting rig (warm sun key + cool orbital bounce so night side remains gently visible!)
    const amb = new THREE.AmbientLight(0x9fb8db, 0.92);
    scene.add(amb);
    const sun = new THREE.DirectionalLight(0xfff4df, 1.55);
    sun.position.set(5, 2.5, 4);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x5ea8ff, 0.55);
    rim.position.set(-4, -1.5, -3);
    scene.add(rim);

    // Earth sphere
    const earthGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 72, 48);
    const earthMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.06,
      bumpScale: 0.018,
      emissive: new THREE.Color(0xffd28a),
      emissiveIntensity: 0.65,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    scene.add(earthMesh);

    // Translucent drifting cloud layer
    const cloudGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.012, 56, 36);
    const cloudTex = generateCloudTexture();
    const cloudMat = new THREE.MeshStandardMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      roughness: 0.95,
    });
    const cloudsMesh = new THREE.Mesh(cloudGeo, cloudMat);
    scene.add(cloudsMesh);

    // Atmosphere Fresnel halo shader
    const atmoGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.085, 56, 36);
    const atmoMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 glowColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float rim = 1.0 - max(0.0, dot(vNormal, normalize(vViewPos)));
          float intensity = pow(rim, 3.2) * 0.85;
          gl_FragColor = vec4(glowColor, intensity);
        }
      `,
      uniforms: {
        glowColor: { value: new THREE.Color(0x4ea8ff) },
      },
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      transparent: true,
      depthWrite: false,
    });
    const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
    scene.add(atmoMesh);

    const pinsGroup = new THREE.Group();
    const arcGroup = new THREE.Group();
    const pulseGroup = new THREE.Group();
    scene.add(pinsGroup);
    scene.add(arcGroup);
    scene.add(pulseGroup);

    const spriteTexturesToDispose: THREE.Texture[] = [];
    const disposeSpriteTextures = () => {
      while (spriteTexturesToDispose.length > 0) {
        spriteTexturesToDispose.pop()?.dispose();
      }
      while (pinsGroup.children.length > 0) {
        const ch = pinsGroup.children.pop()!;
        const m = ch as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
          if (mat.map) mat.map.dispose();
          mat.dispose();
        }
      }
    };

    let rafId = 0;
    let alive = true;
    const tmpProj = new THREE.Vector3();

    const updateSelectedPopupScreenPos = () => {
      const key = selectedKeyRef.current;
      if (!key) {
        setSelectedScreenPos((prev) => (prev === null ? prev : null));
        return;
      }
      const c = clustersRef.current.find((item) => item.key === key);
      if (!c) {
        setSelectedScreenPos(null);
        return;
      }
      const p3 = latLngToVec3(c.coords.lat, c.coords.lng, GLOBE_RADIUS * 1.018);
      // Only show popup if on camera-facing hemisphere
      const camDir = camera.position.clone().normalize();
      if (p3.clone().normalize().dot(camDir) < 0.08) {
        setSelectedScreenPos(null);
        return;
      }
      tmpProj.copy(p3).project(camera);
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const sx = (tmpProj.x * 0.5 + 0.5) * cw;
      const sy = (-tmpProj.y * 0.5 + 0.5) * ch;
      setSelectedScreenPos((prev) => {
        if (prev && Math.abs(prev.x - sx) < 0.7 && Math.abs(prev.y - sy) < 0.7) return prev;
        return { x: sx, y: sy, width: cw, height: ch };
      });
    };

    const renderFrame = (now: number) => {
      if (!alive) return;
      rafId = 0;
      const s = camSphRef.current;
      let keepLooping = false;

      if (s.isFlying) {
        // After a busy moment, a frame can carry a time from before the start
        const t = Math.max(0, Math.min(1, (now - s.flyStart) / s.flyDur));
        const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const curDir = new THREE.Vector3().copy(s.fromVec).lerp(s.toVec, ease).normalize();
        const midArcLift = Math.sin(t * Math.PI) * Math.min(0.65, s.fromVec.distanceTo(s.toVec) * 0.45);
        s.dist = s.fromDist + (s.toDist - s.fromDist) * ease + midArcLift;
        s.lat = Math.asin(Math.max(-1, Math.min(1, curDir.y))) * (180 / Math.PI);
        s.lng = Math.atan2(curDir.z, -curDir.x) * (180 / Math.PI) - 180;
        if (s.lng < -180) s.lng += 360;
        if (t >= 1) {
          s.isFlying = false;
          s.dist = s.toDist;
        } else {
          keepLooping = true;
        }
      } else {
        if (Math.abs(s.velLat) > 0.004 || Math.abs(s.velLng) > 0.004) {
          s.lat = Math.max(-82, Math.min(82, s.lat + s.velLat));
          s.lng = ((s.lng + s.velLng + 540) % 360) - 180;
          s.velLat *= 0.88;
          s.velLng *= 0.88;
          keepLooping = true;
        }
        if (slowAutoRotateRef.current) {
          s.lng = ((s.lng + 0.04 + 540) % 360) - 180;
          keepLooping = true;
        }
      }

      const pos = latLngToVec3(s.lat, s.lng, s.dist);
      camera.position.copy(pos);
      camera.lookAt(0, 0, 0);

      // Gentle sun tracking relative to camera side so user always views a richly lit planet!
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), pos).normalize();
      sun.position.copy(pos).multiplyScalar(2.4).addScaledVector(right, 3.2).add(new THREE.Vector3(0, 2.2, 0));

      // Gentle cloud drift
      cloudsMesh.rotation.y += 0.00025;

      // Animate 3D airplane gliding along the active great-circle flight arc
      const rObj = sceneRefs.current;
      if (rObj && rObj.flightCurve && rObj.flightPlane) {
        const rawT = Math.min(
          1,
          Math.max(0, (now - rObj.flightStartMs) / Math.max(1000, rObj.flightDurMs)),
        );
        const easeT = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
        const pt = rObj.flightCurve.getPoint(easeT);
        const tangent = rObj.flightCurve.getTangent(easeT).normalize();
        rObj.flightPlane.position.copy(pt);
        const up = pt.clone().normalize();
        const lookAtPos = pt.clone().add(tangent);
        rObj.flightPlane.up.copy(up);
        rObj.flightPlane.lookAt(lookAtPos);
        if (rawT < 1) keepLooping = true;
      }

      // Animate pulsing beacon rings if active
      if (pulseGroup.children.length > 0) {
        const pulseT = (now * 0.0014) % 1;
        pulseGroup.children.forEach((ch, idx) => {
          const offset = (pulseT + idx * 0.5) % 1;
          const sc = 1 + offset * 2.8;
          ch.scale.set(sc, sc, sc);
          const mat = (ch as THREE.Mesh).material as THREE.MeshBasicMaterial;
          if (mat) mat.opacity = Math.max(0, (1 - offset) * 0.78);
        });
        keepLooping = true;
      }

      layoutThumbSprites(pinsGroup, camera);
      renderer.render(scene, camera);
      updateSelectedPopupScreenPos();

      const pulseTarget = activePulseCoordsRef.current;
      if (pulseTarget) {
        const p3 = latLngToVec3(pulseTarget.lat, pulseTarget.lng, GLOBE_RADIUS * 1.015);
        const camDir = camera.position.clone().normalize();
        if (p3.clone().normalize().dot(camDir) >= 0.05) {
          tmpProj.copy(p3).project(camera);
          const cw = container.clientWidth;
          const ch = container.clientHeight;
          onPulseScreenPosRef.current?.({
            x: (tmpProj.x * 0.5 + 0.5) * cw,
            y: (-tmpProj.y * 0.5 + 0.5) * ch,
          });
        } else {
          onPulseScreenPosRef.current?.(null);
        }
      } else {
        onPulseScreenPosRef.current?.(null);
      }

      if (keepLooping || !isSoftwareGl) {
        if (keepLooping && !isSoftwareGl) {
          rafId = requestAnimationFrame(renderFrame);
        }
      }
    };

    const requestRender = () => {
      if (!alive || rafId) return;
      rafId = requestAnimationFrame(renderFrame);
    };

    sceneRefs.current = {
      renderer,
      scene,
      camera,
      earthMat,
      cloudsMesh,
      pinsGroup,
      arcGroup,
      pulseGroup,
      earthTextures: null,
      isSoftwareGl,
      hitMeshes: [],
      requestRender,
      disposeSpriteTextures,
      flightCurve: null,
      flightPlane: null,
      flightStartMs: 0,
      flightDurMs: 2800,
    };

    // Subtle gentle cloud animation heartbeat on hardware GPUs
    const idleInterval = isSoftwareGl ? 0 : window.setInterval(() => requestRender(), 90);

    const resizeObs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const rw = Math.max(100, entry.contentRect.width);
        const rh = Math.max(100, entry.contentRect.height);
        camera.aspect = rw / rh;
        const vf = viewFocusFracRef.current;
        if (Math.abs(vf.x - 0.5) > 0.01 || Math.abs(vf.y - 0.5) > 0.01) {
          camera.setViewOffset(rw, rh, (0.5 - vf.x) * rw, (0.5 - vf.y) * rh, rw, rh);
        } else {
          camera.clearViewOffset();
        }
        camera.updateProjectionMatrix();
        renderer.setSize(rw, rh);
        requestRender();
      }
    });
    resizeObs.observe(container);

    requestRender();

    return () => {
      alive = false;
      if (idleInterval) window.clearInterval(idleInterval);
      if (rafId) cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      disposeSpriteTextures();
      if (sceneRefs.current?.earthTextures) {
        const et = sceneRefs.current.earthTextures;
        et.diffuse.dispose();
        et.bump.dispose();
        et.roughness.dispose();
        et.emissive.dispose();
      }
      cloudTex.dispose();
      starGeo.dispose();
      starMat.dispose();
      earthGeo.dispose();
      earthMat.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      renderer.dispose();
      sceneRefs.current = null;
    };
  }, []);

  // Rebuild Earth surface textures when theme or map vector bundle updates
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    if (refs.earthTextures) {
      refs.earthTextures.diffuse.dispose();
      refs.earthTextures.bump.dispose();
      refs.earthTextures.roughness.dispose();
      refs.earthTextures.emissive.dispose();
      refs.earthTextures = null;
    }
    const nextTex = generateEarthTextures(bundle, theme);
    refs.earthTextures = nextTex;
    refs.earthMat.map = nextTex.diffuse;
    refs.earthMat.bumpMap = theme === "real" ? nextTex.bump : null;
    refs.earthMat.roughnessMap = nextTex.roughness;
    refs.earthMat.emissiveMap = theme === "real" || theme === "dark" ? nextTex.emissive : null;
    refs.earthMat.emissiveIntensity = theme === "real" ? 0.85 : theme === "dark" ? 0.55 : 0;
    refs.earthMat.needsUpdate = true;
    refs.cloudsMesh.visible = theme === "real";
    refs.scene.background = new THREE.Color(
      theme === "atlas" ? "#0b192d" : theme === "blueprint" ? "#020c1c" : "#020612",
    );
    refs.requestRender();
  }, [bundle.baseReady, theme]);

  // Resize thumbnail cards live; repaint their textures only when crossing the sharpness threshold
  useEffect(() => {
    if (pinDisplayMode !== "thumbnails") return;
    let hiRes = getMapThumbScale() > HI_RES_THUMB_SCALE;
    return subscribeMapThumbScale(() => {
      const nextHiRes = getMapThumbScale() > HI_RES_THUMB_SCALE;
      if (nextHiRes !== hiRes) {
        hiRes = nextHiRes;
        setThumbRebuildSeq((n) => n + 1);
      }
      sceneRefs.current?.requestRender();
    });
  }, [pinDisplayMode]);

  // Build 3D Pins OR Floating Framed Thumbnail Cards
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.disposeSpriteTextures();
    refs.hitMeshes = [];

    const maxPins = pinDisplayMode === "thumbnails" ? 25 : 380;
    const sorted = clusters.slice().sort((a, b) => {
      if (a.key === selectedClusterKey) return -1;
      if (b.key === selectedClusterKey) return 1;
      if (a.itemCount !== b.itemCount) return b.itemCount - a.itemCount;
      return a.hasReal === b.hasReal ? 0 : a.hasReal ? -1 : 1;
    });
    const visible = sorted.slice(0, maxPins);
    const thumbResolution = getMapThumbScale() > HI_RES_THUMB_SCALE ? 2 : 1;

    for (let i = 0; i < visible.length; i++) {
      const c = visible[i];
      const isSelected = c.key === selectedClusterKey;
      const surfacePos = latLngToVec3(c.coords.lat, c.coords.lng, GLOBE_RADIUS * 1.008);
      const normal = surfacePos.clone().normalize();

      if (pinDisplayMode === "thumbnails") {
        const shuffleOffset = animateThumbnails ? thumbTick + i : 0;
        const url = getThumbRef.current?.(c, shuffleOffset) || null;
        const img = url
          ? getDecodedMapImage(url, () => setThumbRebuildSeq((n) => n + 1))
          : null;
        const tex = drawRoundedThumbCardTexture(
          img,
          c.hasReal,
          c.itemCount,
          isSelected,
          thumbResolution,
          Boolean(hasClusterVideoRef.current?.(c.key)),
        );
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: true,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        const sizeScale = isSelected ? 0.145 : c.itemCount > 10 ? 0.125 : 0.105;
        sprite.scale.set(sizeScale * 1.5, sizeScale, 1);
        sprite.userData.thumbBaseSize = sizeScale;
        sprite.userData.surfaceNormal = normal;
        sprite.position.copy(surfacePos).addScaledVector(normal, sizeScale * 0.45);
        refs.pinsGroup.add(sprite);
        refs.hitMeshes.push({ mesh: sprite, cluster: c });
      } else {
        // Elevated glowing 3D pin bead
        const pinColor = c.hasReal ? 0x10b981 : 0xf59e0b;
        const rad = isSelected ? 0.022 : c.itemCount > 1 ? Math.min(0.022, 0.012 + Math.log2(c.itemCount) * 0.0022) : 0.011;
        const stemGeo = new THREE.CylinderGeometry(0.0022, 0.0022, 0.042, 6);
        const stemMat = new THREE.MeshBasicMaterial({ color: pinColor, transparent: true, opacity: 0.78 });
        const stem = new THREE.Mesh(stemGeo, stemMat);
        stem.position.copy(surfacePos).addScaledVector(normal, 0.02);
        stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
        refs.pinsGroup.add(stem);

        const headGeo = new THREE.SphereGeometry(rad, 12, 10);
        const headMat = new THREE.MeshBasicMaterial({ color: isSelected ? 0xffffff : pinColor });
        const head = new THREE.Mesh(headGeo, headMat);
        head.position.copy(surfacePos).addScaledVector(normal, 0.042);
        refs.pinsGroup.add(head);
        refs.hitMeshes.push({ mesh: head, cluster: c });
      }
    }

    refs.requestRender();
  }, [clusters, selectedClusterKey, pinDisplayMode, animateThumbnails, thumbTick, thumbRebuildSeq]);

  // Great-circle animated travel arc + 3D airplane for flight hops
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.flightCurve = null;
    refs.flightPlane = null;
    while (refs.arcGroup.children.length > 0) {
      const ch = refs.arcGroup.children.pop()!;
      ch.traverse((node) => {
        const m = node as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
        else (m.material as THREE.Material | undefined)?.dispose();
      });
    }
    if (arcFrom && arcTo) {
      const p1 = latLngToVec3(arcFrom.lat, arcFrom.lng, GLOBE_RADIUS * 1.005);
      const p2 = latLngToVec3(arcTo.lat, arcTo.lng, GLOBE_RADIUS * 1.005);
      const chord = p1.distanceTo(p2);
      if (chord > 0.02) {
        const pts: THREE.Vector3[] = [];
        const steps = 48;
        const maxLift = Math.min(0.45, chord * 0.38 + 0.04);
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const v = new THREE.Vector3().copy(p1).lerp(p2, t).normalize();
          const lift = Math.sin(t * Math.PI) * maxLift;
          v.multiplyScalar(GLOBE_RADIUS * 1.006 + lift);
          pts.push(v);
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, 48, arcIsFlight ? 0.0055 : 0.0045, 6, false);
        const mat = new THREE.MeshBasicMaterial({
          color: arcIsFlight ? 0xfde68a : 0x38bdf8,
          transparent: true,
          opacity: 0.88,
        });
        refs.arcGroup.add(new THREE.Mesh(geo, mat));

        if (arcIsFlight) {
          // Composite miniature 3D airplane (fuselage + swept wings + tail) oriented along +Z
          const plane = new THREE.Group();
          const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
          const glowMat = new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.55 });

          const fuselage = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.058, 6), whiteMat);
          fuselage.rotation.x = Math.PI / 2;
          plane.add(fuselage);

          const wings = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.003, 0.016), whiteMat);
          wings.position.set(0, 0, -0.004);
          plane.add(wings);

          const tail = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.003, 0.01), whiteMat);
          tail.position.set(0, 0, -0.024);
          plane.add(tail);

          const halo = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), glowMat);
          halo.position.set(0, 0, 0.004);
          plane.add(halo);

          refs.arcGroup.add(plane);
          refs.flightCurve = curve;
          refs.flightPlane = plane;
          refs.flightStartMs = performance.now();
          refs.flightDurMs = arcFlightDurationMs;
        }
      }
    }
    refs.requestRender();
  }, [arcFrom, arcTo, arcIsFlight, arcFlightDurationMs]);

  // Active pulsing beacon ring on current screensaver location
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    while (refs.pulseGroup.children.length > 0) {
      const ch = refs.pulseGroup.children.pop() as THREE.Mesh;
      ch.geometry?.dispose();
      (ch.material as THREE.Material | undefined)?.dispose();
    }
    if (activePulseCoords) {
      const pos = latLngToVec3(activePulseCoords.lat, activePulseCoords.lng, GLOBE_RADIUS * 1.015);
      const normal = pos.clone().normalize();
      for (let i = 0; i < 2; i++) {
        const geo = new THREE.RingGeometry(0.018, 0.026, 28);
        const mat = new THREE.MeshBasicMaterial({
          color: 0x34d399,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(geo, mat);
        ring.position.copy(pos);
        ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        refs.pulseGroup.add(ring);
      }
    } else if (Math.abs(viewFocusFracRef.current.x - 0.5) > 0.01 || Math.abs(viewFocusFracRef.current.y - 0.5) > 0.01) {
      viewFocusFracRef.current = { x: 0.5, y: 0.5 };
      refs.camera.clearViewOffset();
      refs.camera.updateProjectionMatrix();
      onPulseScreenPosRef.current?.(null);
    }
    refs.requestRender();
  }, [activePulseCoords]);

  // Back to the middle when Memory Show ends, also while a GPS search still marks a place
  const allowOffCenterRef = useRef(allowOffCenter);
  allowOffCenterRef.current = allowOffCenter;
  useEffect(() => {
    if (allowOffCenter) return;
    viewFocusFracRef.current = { x: 0.5, y: 0.5 };
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.camera.clearViewOffset();
    refs.camera.updateProjectionMatrix();
    refs.requestRender();
  }, [allowOffCenter]);

  // External camera fly-to target
  useEffect(() => {
    if (!cameraTarget || cameraTarget.seq === lastCameraSeqRef.current) return;
    lastCameraSeqRef.current = cameraTarget.seq;
    // A new globe gets the last target again, which can be left over from Memory Show or the 2D map
    const offCenter = allowOffCenterRef.current;
    const fx = (offCenter && cameraTarget.focusXFrac) || 0.5;
    const fy = (offCenter && cameraTarget.focusYFrac) || 0.5;
    viewFocusFracRef.current = { x: fx, y: fy };
    const refs = sceneRefs.current;
    const el = containerRef.current;
    if (refs && el) {
      const rw = Math.max(100, el.clientWidth);
      const rh = Math.max(100, el.clientHeight);
      if (Math.abs(fx - 0.5) > 0.01 || Math.abs(fy - 0.5) > 0.01) {
        refs.camera.setViewOffset(rw, rh, (0.5 - fx) * rw, (0.5 - fy) * rh, rw, rh);
      } else {
        refs.camera.clearViewOffset();
      }
      refs.camera.updateProjectionMatrix();
    }
    const z = cameraTarget.zoom ?? 6;
    // Map Mercator zoom [1.5..14] -> globe orbit distance [4.1..1.45]
    const norm = Math.max(0, Math.min(1, (z - 1.5) / 10.5));
    const targetDist = 3.9 - norm * 2.38;
    flyToCoords(cameraTarget.coords.lat, cameraTarget.coords.lng, targetDist, 1600);
  }, [cameraTarget, flyToCoords]);

  // Pointer dragging, wheel zoom, click & hover raycasting
  const dragRef = useRef({ active: false, moved: false, lastX: 0, lastY: 0, pointerId: -1, panNotified: false });
  const raycasterRef = useRef(new THREE.Raycaster());
  const ptrNdcRef = useRef(new THREE.Vector2());

  const raycastHit = useCallback((clientX: number, clientY: number) => {
    const refs = sceneRefs.current;
    const el = containerRef.current;
    if (!refs || !el || refs.hitMeshes.length === 0) return null;
    const rect = el.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    ptrNdcRef.current.x = (px / rect.width) * 2 - 1;
    ptrNdcRef.current.y = -(py / rect.height) * 2 + 1;
    raycasterRef.current.setFromCamera(ptrNdcRef.current, refs.camera);

    const objs = refs.hitMeshes.map((h) => h.mesh).filter((m) => m.visible);
    const hits = raycasterRef.current.intersectObjects(objs, false);
    if (hits.length === 0) return null;
    const hitObj = hits[0].object;
    const found = refs.hitMeshes.find((h) => h.mesh === hitObj);
    if (!found) return null;
    const projectSpriteScreenRect = (
      mesh: THREE.Object3D,
      clusterKey: string,
    ): MapScreenThumbRect | null => {
      if (!(mesh instanceof THREE.Sprite)) return null;
      const center = new THREE.Vector3();
      mesh.getWorldPosition(center);
      const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(refs.camera.quaternion);
      const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(refs.camera.quaternion);
      const hw = mesh.scale.x * 0.5;
      const hh = mesh.scale.y * 0.5;
      const pL = center.clone().addScaledVector(camRight, -hw).project(refs.camera);
      const pR = center.clone().addScaledVector(camRight, hw).project(refs.camera);
      const pT = center.clone().addScaledVector(camUp, hh).project(refs.camera);
      const pB = center.clone().addScaledVector(camUp, -hh).project(refs.camera);
      const pC = center.clone().project(refs.camera);
      if (pC.z > 1 || pC.z < -1) return null;
      const sx1 = (Math.min(pL.x, pR.x) * 0.5 + 0.5) * rect.width;
      const sx2 = (Math.max(pL.x, pR.x) * 0.5 + 0.5) * rect.width;
      const sy1 = (-Math.max(pT.y, pB.y) * 0.5 + 0.5) * rect.height;
      const sy2 = (-Math.min(pT.y, pB.y) * 0.5 + 0.5) * rect.height;
      const w = sx2 - sx1;
      const h = sy2 - sy1;
      if (w < 4 || h < 4 || sx2 < 0 || sx1 > rect.width || sy2 < 0 || sy1 > rect.height) {
        return null;
      }
      return { key: clusterKey, x: sx1, y: sy1, w, h };
    };

    const thumbRect = projectSpriteScreenRect(found.mesh, found.cluster.key) || undefined;
    let allThumbRects: MapScreenThumbRect[] | undefined;
    if (thumbRect) {
      allThumbRects = [];
      for (let i = 0; i < refs.hitMeshes.length; i++) {
        const hm = refs.hitMeshes[i];
        if (!hm.mesh.visible) continue;
        const r = projectSpriteScreenRect(hm.mesh, hm.cluster.key);
        if (r) allThumbRects.push(r);
      }
    }

    return {
      cluster: found.cluster,
      x: thumbRect ? thumbRect.x + thumbRect.w * 0.5 : px,
      y: thumbRect ? thumbRect.y + thumbRect.h * 0.5 : py,
      width: rect.width,
      height: rect.height,
      thumbRect,
      allThumbRects,
    };
  }, []);

  useEffect(() => {
    if (!visibleThumbsGetterRef) return;
    visibleThumbsGetterRef.current = () => {
      const refs = sceneRefs.current;
      const el = containerRef.current;
      if (!refs || !el || refs.hitMeshes.length === 0) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 100) return null;
      const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(refs.camera.quaternion);
      const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(refs.camera.quaternion);
      const camDir = new THREE.Vector3();
      refs.camera.getWorldPosition(camDir).normalize();
      const items: VisibleMapThumbEntry[] = [];
      for (let i = 0; i < refs.hitMeshes.length; i++) {
        const hm = refs.hitMeshes[i];
        if (!hm.mesh.visible || !(hm.mesh instanceof THREE.Sprite)) continue;
        const center = new THREE.Vector3();
        hm.mesh.getWorldPosition(center);
        // Only sprites facing the camera hemisphere
        if (center.clone().normalize().dot(camDir) < 0.08) continue;
        const pC = center.clone().project(refs.camera);
        if (pC.z > 1 || pC.z < -1) continue;
        const hw = hm.mesh.scale.x * 0.5;
        const hh = hm.mesh.scale.y * 0.5;
        const pL = center.clone().addScaledVector(camRight, -hw).project(refs.camera);
        const pR = center.clone().addScaledVector(camRight, hw).project(refs.camera);
        const pT = center.clone().addScaledVector(camUp, hh).project(refs.camera);
        const pB = center.clone().addScaledVector(camUp, -hh).project(refs.camera);
        const sx1 = (Math.min(pL.x, pR.x) * 0.5 + 0.5) * rect.width;
        const sx2 = (Math.max(pL.x, pR.x) * 0.5 + 0.5) * rect.width;
        const sy1 = (-Math.max(pT.y, pB.y) * 0.5 + 0.5) * rect.height;
        const sy2 = (-Math.min(pT.y, pB.y) * 0.5 + 0.5) * rect.height;
        const w = sx2 - sx1;
        const h = sy2 - sy1;
        if (w < 8 || h < 8 || sx2 < 0 || sx1 > rect.width || sy2 < 0 || sy1 > rect.height) continue;
        items.push({
          key: hm.cluster.key,
          members: [hm.cluster],
          itemCount: hm.cluster.itemCount,
          primaryLabel: hm.cluster.primaryLabel,
          primarySubLabel: hm.cluster.primarySubLabel,
          x: (sx1 + sx2) * 0.5,
          y: (sy1 + sy2) * 0.5,
          thumbRect: { key: hm.cluster.key, x: sx1, y: sy1, w, h },
        });
      }
      items.sort((a, b) => {
        const rowA = Math.round(a.thumbRect.y / 64);
        const rowB = Math.round(b.thumbRect.y / 64);
        if (rowA !== rowB) return rowA - rowB;
        return a.thumbRect.x - b.thumbRect.x;
      });
      return { width: rect.width, height: rect.height, items };
    };
    return () => {
      if (visibleThumbsGetterRef) visibleThumbsGetterRef.current = null;
    };
  }, [visibleThumbsGetterRef]);

  // The cards are textures, so the raised button is drawn on a small canvas above the globe
  const raisedButtonRef = useRef<HTMLCanvasElement>(null);
  const showRaisedButton = (rect: MapScreenThumbRect | null) => {
    const canvas = raisedButtonRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.style.display = rect ? "block" : "none";
    if (!rect) return;
    const scale = rect.w / SPRITE_W;
    const dpr = window.devicePixelRatio || 1;
    const hw = SPRITE_BUTTON.hw * scale;
    const hh = SPRITE_BUTTON.hh * scale;
    const half = hw * 2 + 14;
    canvas.width = canvas.height = Math.ceil(half * 2 * dpr);
    canvas.style.width = canvas.style.height = `${half * 2}px`;
    canvas.style.left = `${rect.x + SPRITE_BUTTON.x * scale - half}px`;
    canvas.style.top = `${rect.y + SPRITE_BUTTON.y * scale - half}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawThumbFilmstripButton(ctx, { x: half, y: half, hw, hh }, true);
  };

  const isOnPlayButton = (hit: GlobeHoverPayload, clientX: number, clientY: number): boolean => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!onPlayGroup || !hit.thumbRect || !box) return false;
    const u = ((clientX - box.left - hit.thumbRect.x) / hit.thumbRect.w) * SPRITE_W;
    const v = ((clientY - box.top - hit.thumbRect.y) / hit.thumbRect.h) * SPRITE_H;
    return isOnThumbButton(SPRITE_BUTTON, u, v, 5);
  };

  const globeWheelCtrlRef = useRef<WheelMomentumController | null>(null);
  if (!globeWheelCtrlRef.current) {
    globeWheelCtrlRef.current = new WheelMomentumController();
  }

  useEffect(() => {
    return () => {
      globeWheelCtrlRef.current?.cancel();
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    globeWheelCtrlRef.current?.cancel();
    camSphRef.current.isFlying = false;
    dragRef.current = {
      active: true,
      moved: false,
      lastX: e.clientX,
      lastY: e.clientY,
      pointerId: e.pointerId,
      panNotified: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        dragRef.current.moved = true;
        if (!dragRef.current.panNotified) {
          dragRef.current.panNotified = true;
          onMapMoveOrZoomOutRef.current?.("pan");
        }
      }
      const scale = 0.22 * (camSphRef.current.dist / 2.8);
      camSphRef.current.lng = ((camSphRef.current.lng - dx * scale + 540) % 360) - 180;
      camSphRef.current.lat = Math.max(-82, Math.min(82, camSphRef.current.lat + dy * scale));
      camSphRef.current.velLng = -dx * scale * 0.65;
      camSphRef.current.velLat = dy * scale * 0.65;
      onHoverClusterRef.current?.(null);
      showRaisedButton(null);
      sceneRefs.current?.requestRender();
      return;
    }

    const hit = raycastHit(e.clientX, e.clientY);
    const isPlayButton = hit !== null && isOnPlayButton(hit, e.clientX, e.clientY);
    e.currentTarget.style.cursor = isPlayButton ? "pointer" : "";
    e.currentTarget.title = isPlayButton ? filmstripButtonTitle(hit.cluster.itemCount) : "";
    showRaisedButton(isPlayButton ? hit.thumbRect! : null);
    // The filmstrip button counts as outside the thumbnail, so resting on it never expands the group.
    onHoverClusterRef.current?.(isPlayButton ? null : hit);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const wasClick = !dragRef.current.moved;
    dragRef.current.active = false;
    dragRef.current.pointerId = -1;
    if (!wasClick || e.button === 2) return;
    const hit = raycastHit(e.clientX, e.clientY);
    if (hit) {
      if (isOnPlayButton(hit, e.clientX, e.clientY)) {
        onPlayGroup?.([hit.cluster]);
        return;
      }
      onSelectClusterRef.current(hit.cluster.key);
      flyToCoords(hit.cluster.coords.lat, hit.cluster.coords.lng, Math.min(camSphRef.current.dist, 2.0), 800);
    } else {
      onSelectClusterRef.current(null);
    }
  };

  const applyGlobeZoomLogDelta = (logDelta: number): boolean => {
    const prevDist = camSphRef.current.dist;
    const nextDist = Math.max(
      MIN_CAM_DIST,
      Math.min(MAX_CAM_DIST, prevDist * Math.exp(logDelta)),
    );
    if (Math.abs(nextDist - prevDist) < 1e-5) return false;
    camSphRef.current.dist = nextDist;
    if (nextDist > prevDist + 0.001) {
      onMapMoveOrZoomOutRef.current?.("zoom-out");
    }
    sceneRefs.current?.requestRender();
    return nextDist > MIN_CAM_DIST && nextDist < MAX_CAM_DIST;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    camSphRef.current.isFlying = false;
    showRaisedButton(null);
    const dir = e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0;
    if (dir === 0) return;
    // Match original ~1.12 / 0.89 step in log-distance space
    const baseLogStep = e.deltaY > 0 ? Math.log(1.12) : -Math.log(1 / 0.89);
    const profile = getWheelPhysicsConfig().map;
    const ctrl = globeWheelCtrlRef.current!;
    const impulse = ctrl.registerWheel(dir, Math.abs(baseLogStep), profile);
    const canContinue = applyGlobeZoomLogDelta(baseLogStep * impulse.multiplier);
    if (!canContinue) {
      ctrl.cancel();
      return;
    }
    if (impulse.shouldCoast) {
      ctrl.addMomentum(
        impulse.momentumBoost,
        6.5 * Math.max(1, profile.baseMultiplier),
        profile,
        (deltaUnits) => applyGlobeZoomLogDelta(deltaUnits),
      );
    }
  };

  if (isFallbackError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-zinc-950 text-zinc-300 text-sm">
        3D WebGL view is unavailable on this device. Switch back to 2D Map.
      </div>
    );
  }

  return (
    <div
      className="relative w-full h-full overflow-hidden select-none touch-none bg-[#020612] cursor-grab active:cursor-grabbing"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => onHoverClusterRef.current?.(null)}
      onWheel={handleWheel}
      onContextMenu={(e) => {
        if (!onContextMenuCluster || dragRef.current.moved) return;
        const hit = raycastHit(e.clientX, e.clientY);
        if (hit) onContextMenuCluster(e, [hit.cluster]);
      }}
    >
      <div ref={containerRef} className="w-full h-full" />
      <canvas ref={raisedButtonRef} className="absolute pointer-events-none" style={{ display: "none" }} />

      {/* Selected pin floating popup */}
      {selectedClusterKey &&
        selectedScreenPos &&
        renderSelectedPopup &&
        renderSelectedPopup(selectedScreenPos)}

      {/* Right-side Zoom & Reset Controls */}
      <div
        className="absolute right-3 top-3 z-10 flex flex-col gap-1.5"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => {
            globeWheelCtrlRef.current?.cancel();
            camSphRef.current.isFlying = false;
            camSphRef.current.dist = Math.max(MIN_CAM_DIST, camSphRef.current.dist * 0.78);
            sceneRefs.current?.requestRender();
          }}
          className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-900/85 border border-slate-700/70 text-slate-100 shadow-lg cursor-pointer hover:bg-slate-800"
          title="Zoom in"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            globeWheelCtrlRef.current?.cancel();
            camSphRef.current.isFlying = false;
            camSphRef.current.dist = Math.min(MAX_CAM_DIST, camSphRef.current.dist * 1.28);
            sceneRefs.current?.requestRender();
          }}
          className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-900/85 border border-slate-700/70 text-slate-100 shadow-lg cursor-pointer hover:bg-slate-800"
          title="Zoom out"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            globeWheelCtrlRef.current?.cancel();
            flyToCoords(20, 0, 2.95, 900);
          }}
          className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-900/85 border border-slate-700/70 text-slate-100 shadow-lg cursor-pointer hover:bg-slate-800"
          title="Reset globe view"
        >
          <Globe className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export default WorldGlobe3DCanvas;
