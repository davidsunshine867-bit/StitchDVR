import React, { useEffect, useRef } from "react";
import { Image as ImageIcon } from "lucide-react";
import {
  MAX_MAP_THUMB_SCALE,
  MIN_MAP_THUMB_SCALE,
  mapThumbFractionToScale,
  mapThumbScaleToFraction,
  nudgeMapThumbScaleByWheel,
  setMapThumbScale,
  useMapThumbScale,
} from "./mapThumbScale";

interface MapThumbSizeSliderProps {
  visible?: boolean;
  onInteract?: () => void;
}

/** Vertical thumbnail size slider: drag up/down, mouse wheel, or arrow keys. */
const MapThumbSizeSlider: React.FC<MapThumbSizeSliderProps> = ({ visible = true, onInteract }) => {
  const scale = useMapThumbScale();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const onInteractRef = useRef(onInteract);
  onInteractRef.current = onInteract;

  // Native non-passive listener so the wheel never scrolls or zooms anything behind the slider
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      nudgeMapThumbScaleByWheel(e);
      onInteractRef.current?.();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const setFromPointer = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    setMapThumbScale(mapThumbFractionToScale(1 - (clientY - rect.top) / rect.height));
  };

  const endDrag = () => {
    draggingRef.current = false;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const fraction = mapThumbScaleToFraction(scale);
    let next: number;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") next = fraction + 0.05;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = fraction - 0.05;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    setMapThumbScale(mapThumbFractionToScale(next));
  };

  const pct = Math.round(scale * 100);
  const fillPct = mapThumbScaleToFraction(scale) * 100;

  return (
    <div
      ref={rootRef}
      className={`absolute right-3 top-[5.625rem] z-10 w-8 py-2 rounded-lg flex flex-col items-center gap-1.5 select-none bg-zinc-950/85 border border-zinc-700/80 text-zinc-100 shadow-lg backdrop-blur-sm transition-opacity duration-300 ${
        visible ? "opacity-90 hover:opacity-100" : "opacity-0 pointer-events-none"
      }`}
      title="Thumbnail size: drag up or down, or use the mouse wheel here or over any thumbnail. Double-click resets to 100%."
    >
      <ImageIcon className="w-4 h-4 text-emerald-300 pointer-events-none" />
      <div
        role="slider"
        tabIndex={visible ? 0 : -1}
        aria-label="Map thumbnail size"
        aria-orientation="vertical"
        aria-valuemin={Math.round(MIN_MAP_THUMB_SCALE * 100)}
        aria-valuemax={Math.round(MAX_MAP_THUMB_SCALE * 100)}
        aria-valuenow={pct}
        aria-valuetext={`${pct}%`}
        className="relative w-full h-32 py-1.5 cursor-ns-resize touch-none rounded outline-none focus-visible:ring-1 focus-visible:ring-emerald-400"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setFromPointer(e.clientY);
          onInteract?.();
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          setFromPointer(e.clientY);
          onInteract?.();
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onDoubleClick={() => setMapThumbScale(1)}
        onKeyDown={handleKeyDown}
      >
        <div ref={trackRef} className="relative h-full w-1.5 mx-auto rounded-full bg-zinc-700">
          <div
            className="absolute inset-x-0 bottom-0 rounded-full bg-emerald-500"
            style={{ height: `${fillPct}%` }}
          />
          <div
            className="absolute left-1/2 w-4 h-4 -translate-x-1/2 translate-y-1/2 rounded-full bg-white border-2 border-emerald-500 shadow"
            style={{ bottom: `${fillPct}%` }}
          />
        </div>
      </div>
      <span className="text-[9px] font-mono tabular-nums leading-none pointer-events-none">{pct}%</span>
    </div>
  );
};

export default MapThumbSizeSlider;
