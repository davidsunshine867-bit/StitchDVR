import React, { useEffect, useRef } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { useGlide, type Direction } from "./useGlide";

const KNOB =
  "flex items-center justify-center rounded-full bg-zinc-700/90 border border-white/30 text-white shadow-xl transition-transform group-hover/arrow:scale-110 group-hover/arrow:bg-emerald-500 group-hover/arrow:text-black";
const titleOf = (direction: Direction) =>
  direction < 0 ? "Hold the mouse here to go back, click for a whole page" : "Hold the mouse here to go on, click for a whole page";

/** Whole cards: the one that was cut off comes first on the next page. */
const findCardPage = (el: HTMLElement, from: number, direction: Direction): number => {
  const first = el.firstElementChild as HTMLElement | null;
  const second = first?.nextElementSibling as HTMLElement | null;
  const card = first && second ? second.offsetLeft - first.offsetLeft : el.clientWidth;
  const page = Math.max(card, Math.floor(el.clientWidth / card) * card);
  const stop = direction > 0 ? Math.floor((from + page) / card + 0.01) : Math.ceil((from - page) / card - 0.01);
  return stop * card;
};

/** A row of cards with an arrow on each side. */
export const GlideRow: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = "", children }) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const { canScroll, sync, glide, turnPage } = useGlide(rowRef, false, findCardPage);
  useEffect(() => {
    sync();
    const el = rowRef.current;
    if (!el) return;
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [sync, children]);

  const arrow = (direction: Direction) => (
    <span className={`absolute inset-y-0 z-10 flex ${direction < 0 ? "left-0" : "right-0"}`}>
      <button
        type="button"
        tabIndex={-1}
        title={titleOf(direction)}
        onMouseEnter={() => glide(direction)}
        onMouseLeave={() => glide(0)}
        onClick={() => turnPage(direction)}
        className={`group/arrow h-full w-[4.2em] flex items-center justify-center from-black/85 to-transparent cursor-pointer ${
          direction < 0 ? "bg-gradient-to-r" : "bg-gradient-to-l"
        }`}
      >
        <span className={`${KNOB} w-[3em] h-[3em]`}>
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
      {canScroll.back && arrow(-1)}
      {canScroll.on && arrow(1)}
    </div>
  );
};

/** Whole rows of cards: the row that was cut off comes first on the next page. */
const findRowPage = (el: HTMLElement, from: number, direction: Direction): number => {
  const height = el.clientHeight;
  const gap = height * 0.03;
  const base = el.getBoundingClientRect().top - el.scrollTop;
  const rows = [...el.querySelectorAll("[data-cinema-card]")].map((card) => {
    const { top, bottom } = card.getBoundingClientRect();
    return { top: top - base, bottom: bottom - base };
  });
  if (direction > 0) {
    const next = rows.reduce((min, row) => (row.bottom > from + height + 2 ? Math.min(min, row.top) : min), Infinity);
    return next - gap > from + height * 0.25 && next !== Infinity ? next - gap : from + height * 0.9;
  }
  const previous = rows.reduce((min, row) => (row.top >= from - height + gap ? Math.min(min, row.top) : min), Infinity);
  return previous - gap < from - height * 0.25 ? previous - gap : from - height * 0.9;
};

/** A page that scrolls up and down, with an arrow at the top and at the bottom. */
export const GlidePage: React.FC<{
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: (scrollTop: number) => void;
  fontSize: string;
  className: string;
  children: React.ReactNode;
}> = ({ scrollRef, onScroll, fontSize, className, children }) => {
  const { canScroll, sync, glide, turnPage } = useGlide(scrollRef, true, findRowPage);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    sync();
    // Cards are added as the end comes near.
    let timer = 0;
    const later = () => {
      timer ||= window.setTimeout(() => {
        timer = 0;
        sync();
      }, 60);
    };
    const sizes = new ResizeObserver(later);
    sizes.observe(el);
    const cards = new MutationObserver(later);
    cards.observe(el, { childList: true, subtree: true });
    return () => {
      window.clearTimeout(timer);
      sizes.disconnect();
      cards.disconnect();
    };
  }, [sync, scrollRef]);

  const arrow = (direction: Direction) => (
    <span
      className={`absolute inset-x-0 z-10 flex justify-center pointer-events-none from-black/85 to-transparent ${
        direction < 0 ? "top-0 bg-gradient-to-b" : "bottom-0 bg-gradient-to-t"
      }`}
    >
      <button
        type="button"
        tabIndex={-1}
        title={titleOf(direction)}
        data-cinema-arrow={direction < 0 ? "up" : "down"}
        onMouseEnter={() => glide(direction)}
        onMouseLeave={() => glide(0)}
        onClick={() => turnPage(direction)}
        className="group/arrow pointer-events-auto w-[22em] max-w-[50%] h-[3.8em] flex items-center justify-center cursor-pointer"
      >
        <span className={`${KNOB} w-[9em] h-[2.7em]`}>
          {direction < 0 ? <ChevronUp className="w-[2.2em] h-[2.2em]" /> : <ChevronDown className="w-[2.2em] h-[2.2em]" />}
        </span>
      </button>
    </span>
  );

  return (
    <main className="relative flex-1 min-h-0">
      <div
        ref={scrollRef}
        data-cinema-scroll
        style={{ fontSize }}
        onScroll={(e) => {
          onScroll(e.currentTarget.scrollTop);
          sync();
        }}
        className={`h-full overflow-y-auto overflow-x-hidden ${className}`}
      >
        {children}
      </div>
      {canScroll.back && arrow(-1)}
      {canScroll.on && arrow(1)}
    </main>
  );
};
