import { createContext, useContext } from "react";

export const POPUP_ROOT_ID = "stitch-popup-root";

/** The window a screen is shown in: the main window, or its own undocked window. */
export const SurfaceWindowContext = createContext<Window | null>(null);

export function useSurfaceWindow(): Window {
  return useContext(SurfaceWindowContext) || window;
}

/** Where menus and dialogs of this surface should be mounted. */
export function surfacePortalTarget(win: Window): HTMLElement {
  if (win !== window && !win.closed) {
    const host = win.document.getElementById(POPUP_ROOT_ID);
    if (host) return host;
  }
  return document.body;
}

/** Like surfacePortalTarget, but inside a full screen map or preview, since nothing outside it is drawn then. */
export function topLayerPortalTarget(win: Window): HTMLElement {
  const doc = win.closed ? document : win.document;
  const full = doc.fullscreenElement as HTMLElement | null;
  const isOnePart = full && full !== doc.documentElement && full !== doc.body;
  return isOnePart ? full : surfacePortalTarget(win);
}

/** The window an input event happened in. */
export function eventWindow(e: { view?: unknown; nativeEvent?: unknown }): Window {
  const native = (e.nativeEvent ?? e) as UIEvent;
  return (native.view as Window | null) || window;
}

let lastInput: Window = window;
if (typeof window !== "undefined") {
  const remember = (e: Event) => {
    lastInput = eventWindow(e as UIEvent);
  };
  window.addEventListener("pointerdown", remember, true);
  window.addEventListener("contextmenu", remember, true);
}

/** The window that was last clicked in, for dialogs that are opened by code elsewhere. */
export function lastInputWindow(): Window {
  return lastInput.closed ? window : lastInput;
}
