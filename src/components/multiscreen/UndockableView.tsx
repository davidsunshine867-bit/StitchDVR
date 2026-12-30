import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDownLeft, ExternalLink, Maximize2, Monitor } from "lucide-react";
import { useReportFullscreen } from "../../fullscreenState";
import type { PanelPopupHandle } from "../../multiscreen/panelPopup";
import { createSlot, moveSlot } from "../../multiscreen/panelSlot";
import { DOCKABLE_PANEL_MAP } from "../../multiscreen/multiScreenTypes";
import {
  isPanelWindowFullscreen,
  setPanelWindowFullscreen,
} from "../../multiscreen/panelWindowControls";
import { eventWindow, SurfaceWindowContext } from "../../multiscreen/surfaceContext";

/** Full screen state of an undocked window, which can also change outside the app's control. */
export function usePanelFullscreen(
  popup: PanelPopupHandle | null,
): [boolean, (next: boolean) => Promise<void>] {
  const [isFullscreen, setIsFullscreen] = useState(false);
  useReportFullscreen(popup?.win, isFullscreen);
  useEffect(() => {
    setIsFullscreen(false);
    if (!popup) return;
    let cancelled = false;
    const poll = window.setInterval(async () => {
      const fs = await isPanelWindowFullscreen(popup);
      if (!cancelled) setIsFullscreen(fs);
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [popup]);
  const change = useCallback(
    async (next: boolean) => {
      if (popup && (await setPanelWindowFullscreen(popup, next))) setIsFullscreen(next);
    },
    [popup],
  );
  return [isFullscreen, change];
}

/** The strip on top of an undocked window. In full screen it slides in from the top edge. */
export const PanelWindowBar: React.FC<{
  popup: PanelPopupHandle;
  onRedock: () => void;
  fullscreen: [boolean, (next: boolean) => Promise<void>];
  title?: string;
  /** Off while the content handles F11 and Esc itself. */
  handleKeys?: boolean;
  /** Extra buttons. */
  children?: React.ReactNode;
}> = ({ popup, onRedock, fullscreen, title, handleKeys = true, children }) => {
  const [isFullscreen, setFullscreen] = fullscreen;

  useEffect(() => {
    if (!handleKeys) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (eventWindow(e) !== popup.win || e.defaultPrevented) return;
      if (e.key === "F11") {
        e.preventDefault();
        void setFullscreen(!isFullscreen);
      } else if (e.key === "Escape" && isFullscreen) {
        void setFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [popup, isFullscreen, setFullscreen, handleKeys]);

  const buttonClass =
    "inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] text-zinc-200 cursor-pointer transition-colors";
  const bar = (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-zinc-950 border-b border-zinc-800 select-none">
      <span className="text-[11px] font-semibold text-zinc-300 truncate">
        {title || DOCKABLE_PANEL_MAP[popup.panelId].label}
      </span>
      <div className="flex items-center gap-1.5 shrink-0">
        {children}
        <button
          type="button"
          onClick={() => void setFullscreen(!isFullscreen)}
          className={buttonClass}
          title="Full screen on this display (F11)"
        >
          <Maximize2 className="w-3 h-3 text-sky-300" />
          <span>{isFullscreen ? "Exit Full Screen" : "Full Screen"}</span>
        </button>
        <button
          type="button"
          onClick={onRedock}
          className={buttonClass}
          title="Move this back into the main window"
        >
          <ArrowDownLeft className="w-3 h-3 text-amber-400" />
          <span>Redock</span>
        </button>
      </div>
    </div>
  );

  if (!isFullscreen) return <div className="order-first shrink-0">{bar}</div>;
  return (
    <div className="group absolute top-0 inset-x-0 h-1 hover:h-auto z-[200]">
      <div className="opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity">
        {bar}
      </div>
    </div>
  );
};

/** What the main window shows in place of a screen that is in its own window. */
export const UndockedNotice: React.FC<{
  title: string;
  text: string;
  onShow: () => void;
  onRedock: () => void;
}> = ({ title, text, onShow, onRedock }) => (
  <div className="flex-1 min-h-0 flex items-center justify-center bg-zinc-950 p-6">
    <div className="max-w-md text-center space-y-3">
      <ExternalLink className="w-6 h-6 text-sky-400 mx-auto" />
      <div className="text-sm font-semibold text-white">{title}</div>
      <p className="text-xs text-zinc-400 leading-relaxed">{text}</p>
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={onShow}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
        >
          <Monitor className="w-3.5 h-3.5" />
          Show Window
        </button>
        <button
          type="button"
          onClick={onRedock}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
        >
          <ArrowDownLeft className="w-3.5 h-3.5 text-amber-400" />
          Redock
        </button>
      </div>
    </div>
  </div>
);

/** Shows its content in the main window, or in `popup` while that is open, without restarting it. */
export const UndockableView: React.FC<{
  popup: PanelPopupHandle | null;
  onRedock: () => void;
  onShow: () => void;
  /** Whether the main window says where the screen went. */
  notice?: boolean;
  children: React.ReactNode;
}> = ({ popup, onRedock, onShow, notice = true, children }) => {
  const [slot] = useState(() => createSlot("overflow-hidden font-group-ui font-group-hover-highlight"));
  const [isPlaced, setIsPlaced] = useState(false);
  const homeRef = useRef<HTMLDivElement | null>(null);
  const fullscreen = usePanelFullscreen(popup);

  useLayoutEffect(() => {
    moveSlot(slot, popup ? popup.host : homeRef.current!);
    // Only now: content that measures itself on mount needs to be in a window already.
    setIsPlaced(true);
  }, [popup, slot]);
  useLayoutEffect(() => () => slot.remove(), [slot]);

  const label = popup ? DOCKABLE_PANEL_MAP[popup.panelId].label : "";
  return (
    <>
      <div ref={homeRef} className={popup ? "hidden" : "flex flex-col flex-1 h-full min-h-0"} />
      {popup && notice && (
        <UndockedNotice
          title={`${label} is in its own window`}
          text="Anything you pick there plays here in the main window."
          onShow={onShow}
          onRedock={onRedock}
        />
      )}
      {popup &&
        createPortal(
          <PanelWindowBar popup={popup} onRedock={onRedock} fullscreen={fullscreen} />,
          popup.host,
        )}
      {isPlaced &&
        createPortal(
          <SurfaceWindowContext.Provider value={popup?.win ?? null}>
            {children}
          </SurfaceWindowContext.Provider>,
          slot,
        )}
    </>
  );
};
