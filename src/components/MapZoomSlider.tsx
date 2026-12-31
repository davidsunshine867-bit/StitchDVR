import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Globe, ZoomIn } from "lucide-react";

interface MapZoomSliderProps {
  visible?: boolean;
  /** 0 is zoomed out all the way, 1 is zoomed in all the way. */
  initialFraction: number;
  /** The map reports its zoom through this on every frame, without redrawing the whole map view. */
  reportRef: React.MutableRefObject<((fraction: number) => void) | null>;
  onChange: (fraction: number) => void;
  onWholeWorld: () => void;
  /** How much of the slider one unit of mouse wheel zoom covers. */
  wheelStep: number;
  colors: { bg: string; border: string; text: string };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// Heights in rem, because the text size setting scales every control on the map:
// the zoom buttons and thumbnail size slider above, and everything here but the track.
const SPACE_ABOVE = 18.25;
const FIXED_HEIGHT = 8.375;
const MIN_TRACK = 4;
const MAX_TRACK = 10;

/** Vertical map zoom slider with the whole world button below it, above the scale bar. */
const MapZoomSlider: React.FC<MapZoomSliderProps> = ({
  visible = true,
  initialFraction,
  reportRef,
  onChange,
  onWholeWorld,
  wheelStep,
  colors,
}) => {
  const [fraction, setFraction] = useState(() => clamp01(initialFraction));
  const [mapHeightRem, setMapHeightRem] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const fractionRef = useRef(fraction);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useLayoutEffect(() => {
    const report = (next: number) => {
      const value = clamp01(next);
      if (Math.abs(value - fractionRef.current) < 0.0005) return;
      fractionRef.current = value;
      setFraction(value);
    };
    reportRef.current = report;
    return () => {
      if (reportRef.current === report) reportRef.current = null;
    };
  }, [reportRef]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (!root || !parent) return;
    const doc = root.ownerDocument;
    const measure = () => {
      const rem = parseFloat((doc.defaultView ?? window).getComputedStyle(doc.documentElement).fontSize);
      setMapHeightRem(parent.clientHeight / (rem || 16));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    ro.observe(root); // its size follows the text size
    return () => ro.disconnect();
  }, []);

  const change = (next: number) => {
    const value = clamp01(next);
    fractionRef.current = value;
    setFraction(value);
    onChangeRef.current(value);
  };
  const changeRef = useRef(change);
  changeRef.current = change;

  // Native non-passive listener so the wheel never scrolls the page or zooms at the pointer instead
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = -e.deltaY * (e.deltaMode === 1 ? 0.06 : 0.0022);
      changeRef.current(fractionRef.current + delta * wheelStep);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [wheelStep]);

  const setFromPointer = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    change(1 - (clientY - rect.top) / rect.height);
  };

  const endDrag = () => {
    draggingRef.current = false;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") next = fraction + 0.03;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = fraction - 0.03;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    change(next);
  };

  // On a low map there is no room under the thumbnail size slider, so this one goes beside it.
  const room = mapHeightRem - SPACE_ABOVE - FIXED_HEIGHT;
  const beside = mapHeightRem > 0 && room < MIN_TRACK;
  const trackHeight = Math.max(
    MIN_TRACK,
    Math.min(MAX_TRACK, beside ? mapHeightRem - FIXED_HEIGHT - 1 : room),
  );
  const pct = fraction * 100;
  const surface = {
    backgroundColor: colors.bg,
    border: `1px solid ${colors.border}`,
    color: colors.text,
  };

  return (
    <div
      ref={rootRef}
      className={`absolute bottom-[3.625rem] z-10 flex flex-col items-center gap-1.5 select-none transition-opacity duration-300 ${
        beside ? "right-[3.25rem]" : "right-3"
      } ${visible ? "opacity-90 hover:opacity-100" : "opacity-0 pointer-events-none"}`}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
    >
      <div
        className="w-8 py-2 rounded-lg flex flex-col items-center gap-1.5 shadow-lg backdrop-blur-sm"
        style={surface}
        title="Map zoom: drag up to zoom in, down to zoom out, or use the mouse wheel here."
      >
        <ZoomIn className="w-4 h-4 pointer-events-none" />
        <div
          role="slider"
          tabIndex={visible ? 0 : -1}
          aria-label="Map zoom"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          className="relative w-full py-1.5 cursor-ns-resize touch-none rounded outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
          style={{ height: `${trackHeight}rem` }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            draggingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            setFromPointer(e.clientY);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) setFromPointer(e.clientY);
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={handleKeyDown}
        >
          <div ref={trackRef} className="relative h-full w-1.5 mx-auto rounded-full bg-zinc-500/60">
            <div
              className="absolute inset-x-0 bottom-0 rounded-full bg-sky-500"
              style={{ height: `${pct}%` }}
            />
            <div
              className="absolute left-1/2 w-4 h-4 -translate-x-1/2 translate-y-1/2 rounded-full bg-white border-2 border-sky-500 shadow"
              style={{ bottom: `${pct}%` }}
            />
          </div>
        </div>
      </div>
      <button
        type="button"
        tabIndex={visible ? 0 : -1}
        onClick={onWholeWorld}
        className="w-8 h-8 rounded-lg flex items-center justify-center shadow-lg cursor-pointer"
        style={surface}
        title="Show the whole world"
      >
        <Globe className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export default MapZoomSlider;
