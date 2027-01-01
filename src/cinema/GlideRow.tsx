import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Row widths per second while the mouse rests on an arrow. */
const GLIDE_SPEED = 0.45;
const SPEED_UP_SEC = 0.5;
/** After a click the row stays put this long, so that the new page can be read. */
const REST_MS = 900;

/**
 * A row of cards with an arrow on each side. The mouse on an arrow makes the row glide along; each
 * click jumps a whole page, and quick clicks add up.
 */
export const GlideRow: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = "", children }) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState({ left: false, right: false });
  const motionRef = useRef({
    frame: 0,
    lastMs: 0,
    /** Where the row is, with fractions; the element may round it. */
    at: 0,
    glide: 0 as -1 | 0 | 1,
    glideSec: 0,
    target: null as number | null,
    restUntilMs: 0,
  });

  const sync = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setCanScroll((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);
  useEffect(() => {
    sync();
    const el = rowRef.current;
    if (!el) return;
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [sync, children]);

  const step = (now: number) => {
    const el = rowRef.current;
    const motion = motionRef.current;
    motion.frame = 0;
    if (!el) return;
    const seconds = Math.min(0.05, (now - motion.lastMs) / 1000);
    motion.lastMs = now;
    const max = el.scrollWidth - el.clientWidth;
    if (motion.target !== null) {
      motion.at += (motion.target - motion.at) * (1 - Math.exp(-seconds * 11));
      if (Math.abs(motion.target - motion.at) < 0.6) {
        motion.at = motion.target;
        motion.target = null;
        motion.restUntilMs = now + REST_MS;
        motion.glideSec = 0;
      }
    } else if (motion.glide !== 0 && now >= motion.restUntilMs) {
      motion.glideSec += seconds;
      const speed = GLIDE_SPEED * Math.min(1, motion.glideSec / SPEED_UP_SEC);
      motion.at += motion.glide * speed * el.clientWidth * seconds;
    }
    motion.at = Math.max(0, Math.min(max, motion.at));
    el.scrollLeft = motion.at;
    const isAtEnd = motion.glide === 0 || (motion.glide > 0 ? motion.at >= max : motion.at <= 0);
    if (motion.target !== null || !isAtEnd) motion.frame = requestAnimationFrame(step);
  };
  const start = () => {
    const motion = motionRef.current;
    if (motion.frame || !rowRef.current) return;
    motion.at = rowRef.current.scrollLeft;
    motion.lastMs = performance.now();
    motion.frame = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(motionRef.current.frame), []);

  const glide = (direction: -1 | 0 | 1) => {
    motionRef.current.glide = direction;
    motionRef.current.glideSec = 0;
    if (direction !== 0) start();
  };
  // An arrow that disappears at the end of the row does not report that the mouse left it.
  useEffect(() => {
    const { glide: direction } = motionRef.current;
    if ((direction > 0 && !canScroll.right) || (direction < 0 && !canScroll.left)) motionRef.current.glide = 0;
  }, [canScroll]);

  const page = (direction: -1 | 1) => {
    const el = rowRef.current;
    if (!el) return;
    const motion = motionRef.current;
    start();
    const first = el.firstElementChild as HTMLElement | null;
    const second = first?.nextElementSibling as HTMLElement | null;
    // Whole cards: the one that was cut off comes first on the next page.
    const card = first && second ? second.offsetLeft - first.offsetLeft : el.clientWidth;
    const pageWidth = Math.max(card, Math.floor(el.clientWidth / card) * card);
    const from = motion.target ?? motion.at;
    const stop = direction > 0 ? Math.floor((from + pageWidth) / card + 0.01) : Math.ceil((from - pageWidth) / card - 0.01);
    motion.target = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, stop * card));
  };

  const arrow = (direction: -1 | 1) => (
    <span className={`absolute inset-y-0 z-10 flex ${direction < 0 ? "left-0" : "right-0"}`}>
      <button
        type="button"
        tabIndex={-1}
        title={direction < 0 ? "Hold the mouse here to go back, click for a whole page" : "Hold the mouse here to go on, click for a whole page"}
        onMouseEnter={() => glide(direction)}
        onMouseLeave={() => glide(0)}
        onClick={() => page(direction)}
        className={`group/arrow h-full w-[4.2em] flex items-center justify-center from-black/85 to-transparent cursor-pointer ${
          direction < 0 ? "bg-gradient-to-r" : "bg-gradient-to-l"
        }`}
      >
        <span className="flex items-center justify-center w-[3em] h-[3em] rounded-full bg-zinc-700/90 border border-white/30 text-white shadow-xl transition-transform group-hover/arrow:scale-110 group-hover/arrow:bg-emerald-500 group-hover/arrow:text-black">
          {direction < 0 ? <ChevronLeft className="w-[2em] h-[2em]" /> : <ChevronRight className="w-[2em] h-[2em]" />}
        </span>
      </button>
    </span>
  );

  return (
    <div className="relative h-full min-h-0">
      <div
        ref={rowRef}
        data-nav-row
        onScroll={sync}
        className={`relative flex overflow-x-auto overflow-y-hidden [scrollbar-width:none] ${className}`}
      >
        {children}
      </div>
      {canScroll.left && arrow(-1)}
      {canScroll.right && arrow(1)}
    </div>
  );
};
