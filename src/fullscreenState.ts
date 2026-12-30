import { useCallback, useEffect, useSyncExternalStore } from "react";

/** The windows that are in full screen now. Errors wait there until it is left. */
const fullscreenWindows = new Set<Window>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Tells the rest of the app that this window is, or no longer is, in full screen. */
export const useReportFullscreen = (win: Window | null | undefined, isFullscreen: boolean): void => {
  useEffect(() => {
    if (!win || !isFullscreen) return;
    fullscreenWindows.add(win);
    listeners.forEach((listener) => listener());
    return () => {
      fullscreenWindows.delete(win);
      listeners.forEach((listener) => listener());
    };
  }, [win, isFullscreen]);
};

export const useIsWindowFullscreen = (win: Window | null | undefined): boolean =>
  useSyncExternalStore(
    subscribe,
    useCallback(() => Boolean(win && fullscreenWindows.has(win)), [win]),
  );
