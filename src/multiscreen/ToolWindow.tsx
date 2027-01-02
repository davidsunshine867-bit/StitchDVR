import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GripHorizontal, X } from "lucide-react";
import { isTauriDesktop } from "../platformFs";
import {
  isOnSomeMonitor,
  listAvailableMonitors,
  nativeGetDetachedPanelWindows,
  nativeSetDetachedPanelGeometry,
} from "./multiScreenStore";
import { openPanelPopup, type PanelPopupHandle } from "./panelPopup";
import type { ToolWindowId } from "./multiScreenTypes";
import { getLastStateConfig } from "../lastStateUtils";
import { safeLocalStorage } from "../utils";

export interface ToolWindowSpec {
  id: ToolWindowId;
  title: string;
  placeKey: string;
  openKey: string;
  width: number;
  height: number;
  defaultAlwaysOnTop?: boolean;
}

export const SUBTITLE_STYLE_WINDOW: ToolWindowSpec = {
  id: "caption-style",
  title: "Subtitle Style",
  placeKey: "stitch_dvr_caption_style_window_v1",
  openKey: "stitch_dvr_caption_style_open",
  width: 500,
  height: 780,
};

export const AUDIO_EQ_WINDOW: ToolWindowSpec = {
  id: "audio-eq",
  title: "Sound and EQ",
  placeKey: "stitch_dvr_audio_eq_window_v1",
  openKey: "stitch_dvr_audio_eq_open",
  width: 900,
  height: 820,
};

export const GPS_ASSIGNMENT_WINDOW: ToolWindowSpec = {
  id: "gps-assignment",
  title: "GPS Assignment Manager",
  placeKey: "stitch_dvr_gps_assignment_window_v1",
  openKey: "stitch_dvr_gps_assignment_open",
  width: 1020,
  height: 760,
  defaultAlwaysOnTop: false,
};

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

const readPlace = (spec: ToolWindowSpec): Place | null => {
  try {
    const p = JSON.parse(safeLocalStorage.getItem(spec.placeKey) || "null");
    return p && [p.x, p.y, p.width, p.height].every(Number.isFinite) ? p : null;
  } catch {
    return null;
  }
};

/** There is one window of each kind for the whole app: opening it from another player moves it there. */
const openHandles = new Map<ToolWindowId, PanelPopupHandle>();

export type ToolWindowState = { kind: "window"; handle: PanelPopupHandle } | { kind: "inside" } | null;

/** Keeps the window above the player, puts it back where it was last time, and remembers where it goes. */
async function lookAfterWindow(spec: ToolWindowSpec, handle: PanelPopupHandle, isOpen: () => boolean) {
  const find = async () => (await nativeGetDetachedPanelWindows()).find((g) => String(g.panelId) === spec.id);
  const deadline = Date.now() + 8000;
  // The shell creates the window a moment after window.open() returns
  while (!(await find())) {
    if (!isOpen() || Date.now() > deadline) return;
    await new Promise((resolve) => window.setTimeout(resolve, 60));
  }
  await nativeSetDetachedPanelGeometry(spec.id, { alwaysOnTop: spec.defaultAlwaysOnTop !== false });
  const place = readPlace(spec);
  if (place && isOnSomeMonitor(await listAvailableMonitors(), place)) {
    await nativeSetDetachedPanelGeometry(spec.id, { ...place });
  }
  let last = JSON.stringify(place);
  while (isOpen()) {
    await new Promise((resolve) => window.setTimeout(resolve, 1000));
    if (!isOpen()) return;
    const g = await find();
    // A minimized window reports a place far outside every screen
    if (!g || g.maximized || g.fullscreen || g.x < -30000) continue;
    const next = JSON.stringify({ x: g.x, y: g.y, width: g.width, height: g.height });
    if (next === last) continue;
    last = next;
    safeLocalStorage.setItem(spec.placeKey, next);
  }
}

/** Opens and closes a window with settings. open() must be called straight from a click. */
export function useToolWindow(spec: ToolWindowSpec, opensAfterRestart: boolean) {
  const [state, setState] = useState<ToolWindowState>(null);
  const mineRef = useRef<PanelPopupHandle | null>(null);

  const open = useCallback(() => {
    if (mineRef.current) {
      mineRef.current.win.focus();
      return;
    }
    openHandles.get(spec.id)?.close();
    const handle = openPanelPopup({
      panelId: spec.id,
      title: spec.title,
      width: spec.width,
      height: spec.height,
      onClosed: () => {
        if (openHandles.get(spec.id) === mineRef.current) openHandles.delete(spec.id);
        mineRef.current = null;
        setState(null);
      },
    });
    if (!handle) {
      setState({ kind: "inside" });
      return;
    }
    openHandles.set(spec.id, handle);
    mineRef.current = handle;
    setState({ kind: "window", handle });
    if (isTauriDesktop()) void lookAfterWindow(spec, handle, () => mineRef.current === handle);
  }, [spec]);

  // Open again after a restart. Closing the program closes this window too, a moment before the end,
  // so that only counts when the program is still there some seconds later.
  const isOpen = state?.kind === "window";
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!opensAfterRestart) return;
    if (isOpen) {
      wasOpenRef.current = true;
      safeLocalStorage.setItem(spec.openKey, "1");
      return;
    }
    if (!wasOpenRef.current) return;
    const timer = window.setTimeout(() => {
      wasOpenRef.current = false;
      safeLocalStorage.removeItem(spec.openKey);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [isOpen, opensAfterRestart, spec]);
  useEffect(() => {
    if (!opensAfterRestart || !isTauriDesktop() || !getLastStateConfig().restoreFullWorkspaceState) return;
    if (safeLocalStorage.getItem(spec.openKey) !== "1") return;
    const timer = window.setTimeout(open, 2500);
    return () => window.clearTimeout(timer);
  }, [open, opensAfterRestart, spec]);

  const close = useCallback(() => {
    if (mineRef.current) mineRef.current.close();
    else setState(null);
  }, []);

  // Closed a moment later, because closing draws once more and this runs in the middle of drawing
  useEffect(
    () => () => {
      const handle = mineRef.current;
      if (handle) window.setTimeout(() => handle.close(), 0);
    },
    [],
  );

  return { state, open, close };
}

const swallow = (e: React.SyntheticEvent) => e.stopPropagation();

/** What happens in such a window must not reach the player behind it, such as a click that pauses the video. */
const KEEP_EVENTS: React.HTMLAttributes<HTMLDivElement> = {
  onClick: swallow,
  onDoubleClick: swallow,
  onContextMenu: swallow,
  onMouseDown: swallow,
  onMouseUp: swallow,
  onMouseMove: swallow,
  onPointerDown: swallow,
  onPointerUp: swallow,
  onPointerMove: swallow,
  onWheel: swallow,
  onKeyDown: swallow,
  onKeyUp: swallow,
};

export const ToolWindow: React.FC<{
  spec: ToolWindowSpec;
  state: ToolWindowState;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ spec, state, onClose, children }) => {
  const [pos, setPos] = useState({ x: 24, y: 24 });
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const host = state?.kind === "window" ? state.handle.host : null;

  // The app also listens to this window's keys and wheel, for its shortcuts. Typing a name is not a shortcut.
  useEffect(() => {
    if (!host) return;
    const stop = (e: Event) => e.stopPropagation();
    const types = ["keydown", "keyup", "wheel"];
    types.forEach((t) => host.addEventListener(t, stop));
    return () => types.forEach((t) => host.removeEventListener(t, stop));
  }, [host]);

  if (!state) return null;
  if (host) {
    return createPortal(
      <div className="flex-1 min-h-0 flex flex-col" {...KEEP_EVENTS}>
        {children}
      </div>,
      host,
    );
  }

  // Only where no real window could be opened: a panel inside the app that can be dragged aside
  return createPortal(
    <div
      {...KEEP_EVENTS}
      className="fixed z-[10060] max-w-[96vw] max-h-[92vh] flex flex-col rounded-xl overflow-hidden border border-zinc-700 shadow-2xl resize both bg-zinc-950"
      style={{ left: pos.x, top: pos.y, width: spec.width, height: spec.height }}
    >
      <div
        className="shrink-0 flex items-center gap-2 px-3 py-2 bg-zinc-900 text-zinc-200 text-xs font-semibold cursor-move touch-none"
        onPointerDown={(e) => {
          e.stopPropagation();
          if ((e.target as Element).closest("button")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          setPos({
            x: Math.max(0, Math.min(window.innerWidth - 80, e.clientX - d.dx)),
            y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - d.dy)),
          });
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
      >
        <GripHorizontal className="w-4 h-4 text-zinc-500" />
        <span className="flex-1">{spec.title}</span>
        <button type="button" aria-label="Close" onClick={onClose} className="p-1 rounded hover:bg-zinc-800 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </div>,
    document.body,
  );
};
