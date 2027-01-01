import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GripHorizontal, X } from "lucide-react";
import { isTauriDesktop } from "../platformFs";
import {
  isOnSomeMonitor,
  listAvailableMonitors,
  nativeGetDetachedPanelWindows,
  nativeSetDetachedPanelGeometry,
} from "../multiscreen/multiScreenStore";
import { openPanelPopup, type PanelPopupHandle } from "../multiscreen/panelPopup";
import type { ToolWindowId } from "../multiscreen/multiScreenTypes";
import { getLastStateConfig } from "../lastStateUtils";
import { safeLocalStorage } from "../utils";

const WINDOW_ID: ToolWindowId = "caption-style";
const PLACE_KEY = "stitch_dvr_caption_style_window_v1";
const OPEN_KEY = "stitch_dvr_caption_style_open";
const DEFAULT_SIZE = { width: 500, height: 780 };

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

const readPlace = (): Place | null => {
  try {
    const p = JSON.parse(safeLocalStorage.getItem(PLACE_KEY) || "null");
    return p && [p.x, p.y, p.width, p.height].every(Number.isFinite) ? p : null;
  } catch {
    return null;
  }
};

/** There is one style window for the whole app: opening it from another player moves it there. */
let openHandle: PanelPopupHandle | null = null;

export type SubtitleStyleWindowState = { kind: "window"; handle: PanelPopupHandle } | { kind: "inside" } | null;

/** Keeps the window above the player, puts it back where it was last time, and remembers where it goes. */
async function lookAfterWindow(handle: PanelPopupHandle, isOpen: () => boolean) {
  const find = async () => (await nativeGetDetachedPanelWindows()).find((g) => String(g.panelId) === WINDOW_ID);
  const deadline = Date.now() + 8000;
  // The shell creates the window a moment after window.open() returns
  while (!(await find())) {
    if (!isOpen() || Date.now() > deadline) return;
    await new Promise((resolve) => window.setTimeout(resolve, 60));
  }
  await nativeSetDetachedPanelGeometry(WINDOW_ID, { alwaysOnTop: true });
  const place = readPlace();
  if (place && isOnSomeMonitor(await listAvailableMonitors(), place)) {
    await nativeSetDetachedPanelGeometry(WINDOW_ID, { ...place });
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
    safeLocalStorage.setItem(PLACE_KEY, next);
  }
}

/** Opens and closes the style window. open() must be called straight from a click. */
export function useSubtitleStyleWindow(opensAfterRestart: boolean) {
  const [state, setState] = useState<SubtitleStyleWindowState>(null);
  const mineRef = useRef<PanelPopupHandle | null>(null);

  const open = useCallback(() => {
    if (mineRef.current) {
      mineRef.current.win.focus();
      return;
    }
    openHandle?.close();
    const handle = openPanelPopup({
      panelId: WINDOW_ID,
      title: "Subtitle Style",
      ...DEFAULT_SIZE,
      onClosed: () => {
        if (openHandle === mineRef.current) openHandle = null;
        mineRef.current = null;
        setState(null);
      },
    });
    if (!handle) {
      setState({ kind: "inside" });
      return;
    }
    openHandle = handle;
    mineRef.current = handle;
    setState({ kind: "window", handle });
    if (isTauriDesktop()) void lookAfterWindow(handle, () => mineRef.current === handle);
  }, []);

  // Open again after a restart. Closing the program closes this window too, a moment before the end,
  // so that only counts when the program is still there some seconds later.
  const isOpen = state?.kind === "window";
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!opensAfterRestart) return;
    if (isOpen) {
      wasOpenRef.current = true;
      safeLocalStorage.setItem(OPEN_KEY, "1");
      return;
    }
    if (!wasOpenRef.current) return;
    const timer = window.setTimeout(() => {
      wasOpenRef.current = false;
      safeLocalStorage.removeItem(OPEN_KEY);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [isOpen, opensAfterRestart]);
  useEffect(() => {
    if (!opensAfterRestart || !isTauriDesktop() || !getLastStateConfig().restoreFullWorkspaceState) return;
    if (safeLocalStorage.getItem(OPEN_KEY) !== "1") return;
    const timer = window.setTimeout(open, 2500);
    return () => window.clearTimeout(timer);
  }, [open, opensAfterRestart]);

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

/** What happens in the style window must not reach the player behind it, such as a click that pauses the video. */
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

export const SubtitleStyleWindow: React.FC<{
  state: SubtitleStyleWindowState;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ state, onClose, children }) => {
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
      className="fixed z-[200] w-[440px] max-w-[96vw] h-[80vh] flex flex-col rounded-xl overflow-hidden border border-zinc-700 shadow-2xl"
      style={{ left: pos.x, top: pos.y }}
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
        <span className="flex-1">Subtitle Style</span>
        <button type="button" aria-label="Close" onClick={onClose} className="p-1 rounded hover:bg-zinc-800 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </div>,
    document.body,
  );
};
