import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { MapAnimateMode, MapAnimateSettings } from "./mapAnimateSettings";

/**
 * Which items of an expanded map group are on screen, and the countdown to the next ones.
 * The timer, the arrows and the mini scrub bar all move the same position.
 */

export interface GroupTourState {
  groupKey: string;
  total: number;
  /** The item shown in each slot. */
  indices: number[];
  /** Slots that changed in the last step, to light them up. */
  updatedSlots: Set<number>;
  /** How far the tour is: the number of the item that was added last, from 1. */
  end: number;
  /** The slot that Sequential replaces next, which holds the oldest item. */
  nextSlot: number;
  /** Rises with every change, so that the countdown starts again. */
  step: number;
}

/** Fills all slots with consecutive items, never past the last one. */
function pageAt(groupKey: string, slotCount: number, total: number, start: number, step: number): GroupTourState {
  const shown = Math.min(slotCount, total);
  const first = Math.max(0, Math.min(total - shown, Math.round(start)));
  return {
    groupKey,
    total,
    indices: Array.from({ length: shown }, (_, i) => first + i),
    updatedSlots: new Set(),
    end: first + shown,
    nextSlot: 0,
    step,
  };
}

/** Keeps the position when the number of slots changes, and starts at the first item of a new group. */
function fitTour(state: GroupTourState, groupKey: string, slotCount: number, total: number): GroupTourState {
  if (state.groupKey === groupKey && state.total === total && state.indices.length === Math.min(slotCount, total)) {
    return state;
  }
  const start = state.groupKey === groupKey ? state.end - state.indices.length : 0;
  return pageAt(groupKey, slotCount, total, start, state.step + 1);
}

function turnPage(state: GroupTourState, direction: 1 | -1): GroupTourState {
  const { groupKey, total, end, step } = state;
  const count = state.indices.length;
  let start: number;
  if (direction > 0) start = end >= total ? 0 : end;
  else start = end <= count ? total : Math.max(0, end - count * 2);
  return pageAt(groupKey, count, total, start, step + 1);
}

function advanceTour(state: GroupTourState, mode: MapAnimateMode, randomReplaceCount: number): GroupTourState {
  const { total } = state;
  const count = state.indices.length;
  if (count === 0) return state;
  if (mode === "all") {
    const next = turnPage(state, 1);
    return { ...next, updatedSlots: new Set(next.indices.keys()) };
  }

  const indices = state.indices.slice();
  let end = state.end;
  let nextSlot = state.nextSlot;
  let slots: number[];
  if (mode === "sequential") {
    slots = [nextSlot];
    nextSlot = (nextSlot + 1) % count;
  } else {
    slots = Array.from(indices.keys());
    const replaceCount = Math.min(count, Math.max(1, randomReplaceCount));
    for (let i = 0; i < replaceCount; i++) {
      const j = i + Math.floor(Math.random() * (count - i));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    slots.length = replaceCount;
  }
  for (const slot of slots) {
    if (total > count) {
      let item = end % total;
      while (indices.includes(item)) item = (item + 1) % total;
      indices[slot] = item;
      end = item + 1;
    } else if (total > 1) {
      // Everything is on screen already, so the slot only gets a different picture
      const item = Math.floor(Math.random() * total);
      indices[slot] = item === indices[slot] ? (item + 1) % total : item;
    }
  }
  return { ...state, indices, end, nextSlot, updatedSlots: new Set(slots), step: state.step + 1 };
}

export function getAnimateIntervalMs(s: MapAnimateSettings): number {
  if (s.mode === "sequential") return Math.max(1, Math.round(s.sequentialIntervalSec * 1000));
  if (s.mode === "random") return Math.max(1, Math.round(s.randomIntervalSec * 1000));
  return Math.max(10, Math.round(s.allIntervalSec * 1000));
}

/** Below this a filling bar would only flicker, so it stays full while the tour runs. */
const SHORTEST_VISIBLE_COUNTDOWN_MS = 400;

/** Kept while the program runs, so that the next group does not start moving again by itself. */
let isPausedByButton = false;

export function useGroupTour(options: {
  groupKey: string;
  slotCount: number;
  total: number;
  settings: MapAnimateSettings;
  /** The mouse is on a card, its preview or the scrub bar: the countdown goes back to zero and waits. */
  isHeld: boolean;
  /** The least time to wait after such a hold, for tours that step many times a second. */
  resumeDelayMs: number;
  progressRef: RefObject<HTMLDivElement | null>;
}) {
  const { groupKey, slotCount, total, settings, isHeld, resumeDelayMs, progressRef } = options;
  const [stored, setStored] = useState<GroupTourState>(() => pageAt(groupKey, slotCount, total, 0, 0));
  const state = useMemo(
    () => fitTour(stored, groupKey, slotCount, total),
    [stored, groupKey, slotCount, total],
  );
  const change = useCallback(
    (update: (current: GroupTourState) => GroupTourState) =>
      setStored((prev) => update(fitTour(prev, groupKey, slotCount, total))),
    [groupKey, slotCount, total],
  );

  const [isPaused, setIsPaused] = useState(isPausedByButton);
  const setPaused = useCallback((paused: boolean) => {
    isPausedByButton = paused;
    setIsPaused(paused);
  }, []);

  const isEnabled = settings.enabled;
  // Switching Auto-Tour off and on in the menu also undoes the pause button
  useEffect(() => {
    if (!isEnabled) setPaused(false);
  }, [isEnabled, setPaused]);

  const shown = state.indices.length;
  const hasMore = shown > 0 && total > shown;
  const isTouring = isEnabled && shown > 0 && (hasMore || (settings.mode === "random" && total > 1));

  const intervalMs = getAnimateIntervalMs(settings);
  const { mode, randomReplaceCount } = settings;
  const elapsedRef = useRef(0);
  const countdownKeyRef = useRef("");
  const wasHeldRef = useRef(false);

  useEffect(() => {
    const bar = progressRef.current;
    const setBar = (portion: number) => {
      if (bar) bar.style.transform = `scaleX(${portion})`;
    };
    const countdownKey = `${state.step}|${intervalMs}`;
    if (!isTouring || isHeld || countdownKeyRef.current !== countdownKey) elapsedRef.current = 0;
    countdownKeyRef.current = countdownKey;
    if (!isTouring || isHeld) {
      wasHeldRef.current = isHeld;
      setBar(0);
      return;
    }

    const fullMs = wasHeldRef.current ? Math.max(intervalMs, resumeDelayMs) : intervalMs;
    const portion = Math.min(1, elapsedRef.current / fullMs);
    if (isPaused) {
      setBar(portion);
      return;
    }
    const remainingMs = Math.max(1, fullMs - elapsedRef.current);
    let fill: Animation | undefined;
    if (fullMs < SHORTEST_VISIBLE_COUNTDOWN_MS) {
      setBar(1);
    } else {
      setBar(portion);
      fill = bar?.animate([{ transform: `scaleX(${portion})` }, { transform: "scaleX(1)" }], {
        duration: remainingMs,
        easing: "linear",
      });
    }
    const startedAt = performance.now();
    const timer = window.setTimeout(() => {
      wasHeldRef.current = false;
      change((current) => advanceTour(current, mode, randomReplaceCount));
    }, remainingMs);
    return () => {
      window.clearTimeout(timer);
      fill?.cancel();
      elapsedRef.current += performance.now() - startedAt;
    };
  }, [
    state.step,
    isTouring,
    isHeld,
    isPaused,
    intervalMs,
    resumeDelayMs,
    mode,
    randomReplaceCount,
    change,
    progressRef,
  ]);

  return {
    state,
    isTouring,
    /** There are more items than slots, so the arrows and the scrub bar have somewhere to go. */
    isCycling: isTouring && hasMore,
    isPaused,
    setPaused,
    turn: useCallback((direction: 1 | -1) => change((current) => turnPage(current, direction)), [change]),
    /** Shows the items around this one. */
    jumpTo: useCallback(
      (index: number) =>
        change((current) => {
          const count = current.indices.length;
          const next = pageAt(groupKey, count, total, index - Math.floor(count / 2), current.step + 1);
          const isSame = next.end === current.end && next.indices.every((item, slot) => item === current.indices[slot]);
          return isSame ? current : next;
        }),
      [change, groupKey, total],
    ),
  };
}
