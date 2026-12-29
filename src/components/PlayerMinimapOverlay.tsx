import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import { Globe, MapPin, Minus, Move, Plus, X, Crosshair } from "lucide-react";
import {
  OfflineMapBundle,
  SvecLayer,
  getOfflineMapBundle,
  subscribeOfflineMapBundle,
  ensureOfflineCitiesLoaded,
} from "../map/offlineMapData";
import { GpsCoordinates } from "../gpsUtils";
import { usePlayerConfigStorage } from "../utils/playerConfigStore";

const MINIMAP_RECT_KEY = "stitch_dvr_player_minimap_rect_v1";

interface MinimapRect {
  right: number;
  bottom: number;
  width: number;
  height: number;
}

const DEFAULT_RECT: MinimapRect = {
  right: 18,
  bottom: 132,
  width: 280,
  height: 170,
};

function loadRect(getItem: (k: string) => string | null): MinimapRect {
  try {
    const raw = getItem(MINIMAP_RECT_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<MinimapRect>;
      if (
        typeof p.right === "number" &&
        typeof p.bottom === "number" &&
        typeof p.width === "number" &&
        typeof p.height === "number"
      ) {
        return {
          right: Math.max(8, p.right),
          bottom: Math.max(8, p.bottom),
          width: Math.max(190, Math.min(640, p.width)),
          height: Math.max(125, Math.min(440, p.height)),
        };
      }
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_RECT };
}

function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

function lngToX(lng: number): number {
  return (lng + 180) / 360;
}

function latToY(lat: number): number {
  const c = clampLat(lat);
  const rad = (c * Math.PI) / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) / 2;
}

function drawSvecPolygons(
  ctx: CanvasRenderingContext2D,
  layer: SvecLayer | null | undefined,
  w: number,
  h: number,
  centerLng: number,
  centerLat: number,
  zoomFactor: number,
) {
  if (!layer || !layer.features) return;
  const cx = lngToX(centerLng);
  const cy = latToY(centerLat);
  const scaleX = w * zoomFactor;
  const scaleY = h * zoomFactor * 1.45;

  const project = (lng: number, lat: number) => {
    let dx = lngToX(lng) - cx;
    if (zoomFactor <= 1.05) {
      dx = lngToX(lng) - 0.5;
    } else {
      if (dx > 0.5) dx -= 1;
      else if (dx < -0.5) dx += 1;
    }
    const yBase = zoomFactor <= 1.05 ? 0.45 : cy;
    return {
      x: w / 2 + dx * scaleX,
      y: h / 2 + (latToY(lat) - yBase) * scaleY,
    };
  };

  const invScale = layer.invScale || 1;
  for (let i = 0; i < layer.features.length; i++) {
    const feat = layer.features[i];
    if (!feat.parts || feat.parts.length === 0) continue;
    ctx.beginPath();
    for (let r = 0; r < feat.parts.length; r++) {
      const part = feat.parts[r];
      if (!part || part.length < 4) continue;
      const lng0 = part[0] * invScale;
      const lat0 = part[1] * invScale;
      const p0 = project(lng0, lat0);
      ctx.moveTo(p0.x, p0.y);
      let prevLng = lng0;
      for (let j = 2; j < part.length; j += 2) {
        const lng = part[j] * invScale;
        const lat = part[j + 1] * invScale;
        // Skip huge antimeridian jumps
        if (Math.abs(lng - prevLng) > 180) {
          const pn = project(lng, lat);
          ctx.moveTo(pn.x, pn.y);
        } else {
          const pn = project(lng, lat);
          ctx.lineTo(pn.x, pn.y);
        }
        prevLng = lng;
      }
    }
    ctx.fill();
    ctx.stroke();
  }
}

export interface PlayerMinimapOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  coords: GpsCoordinates | null;
  locationLabel?: string | null;
  isCalculated?: boolean;
  onOpenOnFullMap?: () => void;
}

export const PlayerMinimapOverlay: React.FC<PlayerMinimapOverlayProps> = ({
  isOpen,
  onClose,
  coords,
  locationLabel,
  isCalculated = false,
  onOpenOnFullMap,
}) => {
  const surfaceWin = useSurfaceWindow();
  const cfgStorage = usePlayerConfigStorage();
  const didMountPersistRef = useRef(false);
  const [rect, setRect] = useState<MinimapRect>(() => loadRect(cfgStorage.getItem));
  const [zoomMode, setZoomMode] = useState<"world" | "region">("world");
  const [bundle, setBundle] = useState<OfflineMapBundle>(() => getOfflineMapBundle());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<
    | { kind: "move"; startX: number; startY: number; initRight: number; initBottom: number }
    | { kind: "resize"; startX: number; startY: number; initW: number; initH: number; initRight: number; initBottom: number }
    | null
  >(null);

  useEffect(() => {
    if (!isOpen) return;
    void ensureOfflineCitiesLoaded();
    const unsub = subscribeOfflineMapBundle((next) => setBundle(next));
    return unsub;
  }, [isOpen]);

  useEffect(() => {
    if (!didMountPersistRef.current) {
      didMountPersistRef.current = true;
      return;
    }
    try {
      cfgStorage.setItem(MINIMAP_RECT_KEY, JSON.stringify(rect));
    } catch {
      // ignore
    }
  }, [rect, cfgStorage]);

  const drawFrame = useCallback(
    (pulsePhase: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const w = rect.width;
      const h = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep ocean backdrop
      const oceanGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
      oceanGrad.addColorStop(0, "#0b1a2e");
      oceanGrad.addColorStop(1, "#050b14");
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle lat/lng grid lines
      ctx.strokeStyle = "rgba(56, 189, 248, 0.08)";
      ctx.lineWidth = 0.75;
      for (let gx = 1; gx < 6; gx++) {
        const x = (w / 6) * gx;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let gy = 1; gy < 4; gy++) {
        const y = (h / 4) * gy;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const isRegion = zoomMode === "region" && Boolean(coords);
      const zoomFactor = isRegion ? 3.2 : 1.0;
      const centerLng = isRegion && coords ? coords.lng : 0;
      const centerLat = isRegion && coords ? coords.lat : 18;

      const landLayer = bundle.land10 || bundle.land50 || bundle.land110;
      ctx.fillStyle = "#172a3e";
      ctx.strokeStyle = "rgba(125, 211, 252, 0.35)";
      ctx.lineWidth = isRegion ? 0.9 : 0.65;
      drawSvecPolygons(ctx, landLayer, w, h, centerLng, centerLat, zoomFactor);

      // Draw country borders subtly if available
      const countriesLayer = bundle.countries110 || bundle.countries50;
      if (countriesLayer) {
        ctx.fillStyle = "rgba(0,0,0,0)";
        ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
        ctx.lineWidth = 0.5;
        drawSvecPolygons(ctx, countriesLayer, w, h, centerLng, centerLat, zoomFactor);
      }

      // Draw glowing pulsing point for active video/photo
      if (coords) {
        let dx = lngToX(coords.lng) - (isRegion ? lngToX(centerLng) : 0.5);
        if (isRegion) {
          if (dx > 0.5) dx -= 1;
          else if (dx < -0.5) dx += 1;
        }
        const yBase = isRegion ? latToY(centerLat) : 0.45;
        const px = w / 2 + dx * w * zoomFactor;
        const py = h / 2 + (latToY(coords.lat) - yBase) * h * zoomFactor * 1.45;

        const baseRgb = isCalculated ? "251, 191, 36" : "52, 211, 153";
        const coreColor = isCalculated ? "#fef3c7" : "#d1fae5";
        const ringColor = isCalculated ? "#f59e0b" : "#10b981";

        // Outer expanding halo pulse
        const haloR = 10 + pulsePhase * 16;
        const haloAlpha = Math.max(0, (1 - pulsePhase) * 0.65);
        ctx.beginPath();
        ctx.arc(px, py, haloR, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${baseRgb}, ${haloAlpha.toFixed(3)})`;
        ctx.fill();

        // Soft static glow
        const glow = ctx.createRadialGradient(px, py, 1, px, py, 14);
        glow.addColorStop(0, `rgba(${baseRgb}, 0.95)`);
        glow.addColorStop(0.35, `rgba(${baseRgb}, 0.45)`);
        glow.addColorStop(1, `rgba(${baseRgb}, 0)`);
        ctx.beginPath();
        ctx.arc(px, py, 14, 0, Math.PI * 2);
        ctx.fillStyle = glow;
        ctx.fill();

        // Crisp dot core
        ctx.beginPath();
        ctx.arc(px, py, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = ringColor;
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(px, py, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = coreColor;
        ctx.fill();
      }
    },
    [bundle, coords, isCalculated, rect.height, rect.width, zoomMode],
  );

  // Smooth pulsing glow animation
  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const phase = ((now - start) % 1800) / 1800;
      drawFrame(phase);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, drawFrame]);

  // Drag / Resize handlers
  const onPointerMove = useCallback((e: PointerEvent) => {
    const st = dragStateRef.current;
    if (!st) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (st.kind === "move") {
      setRect((prev) => ({
        ...prev,
        right: Math.max(8, Math.min(surfaceWin.innerWidth - prev.width - 8, st.initRight - dx)),
        bottom: Math.max(8, Math.min(surfaceWin.innerHeight - prev.height - 8, st.initBottom - dy)),
      }));
    } else {
      // Resize from top-left corner
      const nextW = Math.max(190, Math.min(640, st.initW - dx));
      const nextH = Math.max(125, Math.min(440, st.initH - dy));
      setRect({
        right: st.initRight,
        bottom: st.initBottom,
        width: nextW,
        height: nextH,
      });
    }
  }, []);

  const onPointerUp = useCallback(() => {
    dragStateRef.current = null;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
  }, [onPointerMove]);

  useEffect(() => {
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [onPointerMove, onPointerUp]);

  if (!isOpen) return null;

  const cleanLabel = (locationLabel || "").trim();
  const hasLabel = cleanLabel && cleanLabel !== "N/A";
  const displayLabel = coords
    ? hasLabel
      ? cleanLabel
      : `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`
    : "No GPS Data";

  return (
    <div
      className="fixed z-40 rounded-xl overflow-hidden shadow-[0_12px_40px_rgba(0,0,0,0.75)] border border-sky-500/40 bg-zinc-950/90 backdrop-blur-md select-none group"
      style={{
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* World Map Canvas */}
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Top-center glowing location label */}
      <div className="absolute top-2 left-1/2 -translate-x-1/2 max-w-[82%] pointer-events-none z-10">
        <div
          className={`px-3 py-0.5 rounded-full text-[11px] font-semibold tracking-wide truncate shadow-lg backdrop-blur-md border flex items-center gap-1.5 ${
            !coords
              ? "bg-zinc-950/80 border-zinc-700/80 text-zinc-400"
              : isCalculated
                ? "bg-amber-950/80 border-amber-400/55 text-amber-100"
                : "bg-zinc-950/80 border-emerald-400/55 text-white"
          }`}
          style={{
            textShadow: "0 1px 6px rgba(0,0,0,0.95)",
          }}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              !coords
                ? "bg-zinc-500"
                : isCalculated
                  ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.95)]"
                  : "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.95)]"
            }`}
          />
          <span className="truncate">{displayLabel}</span>
        </div>
      </div>

      {/* Top-left drag handle */}
      <button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          dragStateRef.current = {
            kind: "move",
            startX: e.clientX,
            startY: e.clientY,
            initRight: rect.right,
            initBottom: rect.bottom,
          };
          window.addEventListener("pointermove", onPointerMove);
          window.addEventListener("pointerup", onPointerUp);
        }}
        className="absolute top-1.5 left-1.5 z-20 p-1 rounded-md bg-black/55 hover:bg-black/80 text-zinc-300 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing"
        title="Drag minimap"
      >
        <Move className="w-3 h-3" />
      </button>

      {/* Top-right controls */}
      <div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        {coords && (
          <button
            type="button"
            onClick={() => setZoomMode((m) => (m === "world" ? "region" : "world"))}
            className="p-1 rounded-md bg-black/60 hover:bg-black/85 text-zinc-200 hover:text-white cursor-pointer"
            title={zoomMode === "world" ? "Zoom in on region" : "Show full world"}
          >
            {zoomMode === "world" ? (
              <Plus className="w-3 h-3" />
            ) : (
              <Minus className="w-3 h-3" />
            )}
          </button>
        )}
        {onOpenOnFullMap && coords && (
          <button
            type="button"
            onClick={onOpenOnFullMap}
            className="p-1 rounded-md bg-black/60 hover:bg-black/85 text-emerald-300 hover:text-emerald-200 cursor-pointer"
            title="Open on full World Map"
          >
            <Crosshair className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md bg-black/60 hover:bg-red-900/80 text-zinc-300 hover:text-white cursor-pointer"
          title="Hide minimap"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      {/* Bottom-right subtle coords + type badge */}
      {coords && (
        <div className="absolute bottom-1.5 right-2 z-10 pointer-events-none text-[9px] font-mono text-sky-200/80 bg-black/55 px-1.5 py-0.5 rounded tabular-nums flex items-center gap-1">
          <MapPin className="w-2.5 h-2.5 text-emerald-400" />
          <span>
            {coords.lat.toFixed(2)}, {coords.lng.toFixed(2)}
          </span>
          {isCalculated && <span className="text-amber-300 ml-0.5">(Calc)</span>}
        </div>
      )}

      {/* Bottom-left world indicator when no GPS */}
      {!coords && (
        <div className="absolute bottom-1.5 left-2 z-10 pointer-events-none text-[9px] font-mono text-zinc-400 flex items-center gap-1">
          <Globe className="w-2.5 h-2.5" />
          <span>World</span>
        </div>
      )}

      {/* Top-left corner resize grip */}
      <div
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragStateRef.current = {
            kind: "resize",
            startX: e.clientX,
            startY: e.clientY,
            initW: rect.width,
            initH: rect.height,
            initRight: rect.right,
            initBottom: rect.bottom,
          };
          window.addEventListener("pointermove", onPointerMove);
          window.addEventListener("pointerup", onPointerUp);
        }}
        className="absolute bottom-0 left-0 w-4 h-4 z-20 cursor-nwse-resize opacity-40 hover:opacity-100 transition-opacity flex items-end justify-start p-0.5"
        title="Drag to resize minimap"
      >
        <div className="w-2.5 h-2.5 border-l-2 border-b-2 border-sky-400/90 rounded-bl-sm" />
      </div>
    </div>
  );
};

export default PlayerMinimapOverlay;
