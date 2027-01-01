import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { getCinemaScroll } from "./cinemaScroll";

export type Direction = -1 | 1;

const getScroll = (el: HTMLElement, isVertical: boolean) =>
  isVertical
    ? { at: el.scrollTop, size: el.clientHeight, max: el.scrollHeight - el.clientHeight }
    : { at: el.scrollLeft, size: el.clientWidth, max: el.scrollWidth - el.clientWidth };

/**
 * Moves a list while the mouse rests on one of its arrows, from standing still to the top speed. A
 * click turns the page; after a short rest it starts again from standing still. Quick clicks add up.
 */
export function useGlide(
  ref: RefObject<HTMLElement | null>,
  isVertical: boolean,
  /** Where the page before or after this position starts. */
  findPage: (el: HTMLElement, from: number, direction: Direction) => number,
) {
  const [canScroll, setCanScroll] = useState({ back: false, on: false });
  const motionRef = useRef({
    frame: 0,
    win: null as Window | null,
    lastMs: 0,
    /** Where the list is, with fractions; the element may round it. */
    at: 0,
    /** What the element said after the last step, to notice the wheel and the scroll bar. */
    seen: 0,
    glide: 0 as 0 | Direction,
    glideSec: 0,
    turn: null as { from: number; to: number; sec: number } | null,
    restSec: 0,
  });

  const step = (now: number) => {
    const el = ref.current;
    const motion = motionRef.current;
    motion.frame = 0;
    if (!el) return;
    const { topSpeed, speedUpSec, softness, pageSec, restSec } = getCinemaScroll();
    const seconds = Math.max(0, Math.min(0.05, (now - motion.lastMs) / 1000));
    motion.lastMs = now;
    const { at, size, max } = getScroll(el, isVertical);
    if (Math.abs(at - motion.seen) > 2) {
      motion.at = at;
      motion.turn = null;
    }
    const { turn } = motion;
    if (turn) {
      turn.sec += seconds;
      const share = pageSec > 0 ? Math.min(1, turn.sec / pageSec) : 1;
      motion.at = turn.from + (turn.to - turn.from) * (1 - (1 - share) ** 3);
      if (share === 1) {
        motion.turn = null;
        motion.glideSec = 0;
        motion.restSec = restSec;
      }
    } else if (motion.restSec > 0) {
      motion.restSec -= seconds;
    } else if (motion.glide !== 0) {
      motion.glideSec += seconds;
      const share = speedUpSec > 0 ? Math.min(1, motion.glideSec / speedUpSec) : 1;
      motion.at += motion.glide * topSpeed * share ** softness * size * seconds;
    }
    motion.at = Math.max(0, Math.min(max, motion.at));
    if (isVertical) el.scrollTop = motion.at;
    else el.scrollLeft = motion.at;
    motion.seen = getScroll(el, isVertical).at;
    const isAtEnd = motion.glide === 0 || (motion.glide > 0 ? motion.at >= max : motion.at <= 0);
    if (motion.turn || !isAtEnd) motion.frame = motion.win!.requestAnimationFrame(step);
  };
  const start = () => {
    const el = ref.current;
    const motion = motionRef.current;
    if (motion.frame || !el) return;
    // An undocked window has its own rhythm, and goes on while the main window is minimized.
    motion.win = el.ownerDocument.defaultView ?? window;
    motion.at = motion.seen = getScroll(el, isVertical).at;
    motion.lastMs = motion.win.performance.now();
    motion.frame = motion.win.requestAnimationFrame(step);
  };
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(
    () => () => {
      const motion = motionRef.current;
      motion.win?.cancelAnimationFrame(motion.frame);
      motion.frame = 0;
    },
    [],
  );

  const sync = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { at, max } = getScroll(el, isVertical);
    const back = at > 4;
    const on = at < max - 4;
    setCanScroll((prev) => (prev.back === back && prev.on === on ? prev : { back, on }));
    // An arrow that disappears does not report that the mouse left it.
    const motion = motionRef.current;
    if ((motion.glide > 0 && !on) || (motion.glide < 0 && !back)) motion.glide = 0;
    // More cards came in below.
    else if (motion.glide !== 0) startRef.current();
  }, [ref, isVertical]);

  const glide = (direction: 0 | Direction) => {
    const motion = motionRef.current;
    motion.glide = direction;
    motion.glideSec = 0;
    motion.restSec = 0;
    if (direction !== 0) startRef.current();
  };
  const turnPage = (direction: Direction) => {
    const el = ref.current;
    if (!el) return;
    const motion = motionRef.current;
    startRef.current();
    const { max } = getScroll(el, isVertical);
    const to = findPage(el, motion.turn?.to ?? motion.at, direction);
    motion.turn = { from: motion.at, to: Math.max(0, Math.min(max, to)), sec: 0 };
  };
  return { canScroll, sync, glide, turnPage };
}
