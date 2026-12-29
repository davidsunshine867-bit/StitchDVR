import { createContext, useContext } from "react";

/** The window a player surface is shown in: the main window, or the undocked player window. */
export const SurfaceWindowContext = createContext<Window | null>(null);

export function useSurfaceWindow(): Window {
  return useContext(SurfaceWindowContext) || window;
}

/** Where menus and dialogs of this surface should be mounted. */
export function surfacePortalTarget(win: Window): HTMLElement {
  if (win !== window) {
    const host = win.document.getElementById("stitch-player-popup-root");
    if (host) return host;
  }
  return win.document.body;
}
