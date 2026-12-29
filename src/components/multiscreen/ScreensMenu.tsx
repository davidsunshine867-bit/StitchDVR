import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDownLeft, ExternalLink, Monitor } from "lucide-react";
import {
  DOCKABLE_PANELS,
  DOCKABLE_PANEL_MAP,
  type DockablePanelId,
  type MonitorInfo,
  type MultiScreenPreferences,
} from "../../multiscreen/multiScreenTypes";
import { DisplaySelect } from "./DisplaySelect";

const WIDTH = 340;
const MARGIN = 8;

/**
 * The menu under the Screens button. It is drawn on top of the whole window (not inside the
 * header, which sits below the content area and let the content cover the menu).
 */
export const ScreensMenu: React.FC<{
  isOpen: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  viewMode: string;
  monitors: MonitorInfo[];
  undockedPanels: DockablePanelId[];
  prefs: MultiScreenPreferences;
  onUpdatePrefs: (next: MultiScreenPreferences) => void;
  layoutCount: number;
  onUndock: (id: DockablePanelId) => void;
  onRedock: (id: DockablePanelId) => void;
  onFocus: (id: DockablePanelId) => void;
  onUndockAll: () => void;
  onRedockAll: () => void;
  onOpenLayoutManager: () => void;
}> = (props) => {
  const { isOpen, anchorRef, onClose, viewMode, monitors, undockedPanels } = props;
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const place = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPos({
        left: Math.max(MARGIN, Math.min(rect.left, window.innerWidth - WIDTH - MARGIN)),
        top: rect.bottom + 6,
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [isOpen, anchorRef]);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !anchorRef.current?.contains(target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, anchorRef, onClose]);

  if (!isOpen || !pos) return null;

  const active: DockablePanelId =
    viewMode in DOCKABLE_PANEL_MAP ? (viewMode as DockablePanelId) : "player";

  return createPortal(
    <div
      ref={menuRef}
      style={{ left: pos.left, top: pos.top, width: WIDTH, maxHeight: `calc(100vh - ${pos.top + MARGIN}px)` }}
      className="fixed z-[1100] flex flex-col rounded-xl bg-zinc-950 border border-zinc-700 shadow-2xl p-2 gap-1.5 overflow-y-auto"
    >
      <div className="flex items-center justify-between px-2 py-1 shrink-0">
        <span className="text-[10px] font-mono font-bold uppercase text-zinc-400 whitespace-nowrap">
          Undocked windows
        </span>
        <span className="text-[10px] font-mono text-zinc-500 whitespace-nowrap">
          {monitors.length} display{monitors.length === 1 ? "" : "s"}
        </span>
      </div>

      {!undockedPanels.includes(active) && (
        <button
          type="button"
          onClick={() => props.onUndock(active)}
          className="w-full shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-200 text-xs font-medium cursor-pointer transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
          Undock This Screen ({DOCKABLE_PANEL_MAP[active].shortLabel})
        </button>
      )}

      <label className="flex items-center justify-between gap-2 px-2 py-1 shrink-0 text-[11px] text-zinc-300">
        <span className="whitespace-nowrap">Open windows on</span>
        <DisplaySelect prefs={props.prefs} onUpdatePrefs={props.onUpdatePrefs} monitors={monitors} />
      </label>

      <div className="border-t border-zinc-800/80 pt-1.5 space-y-0.5 shrink-0">
        {DOCKABLE_PANELS.map((meta) => {
          const isUndocked = undockedPanels.includes(meta.id);
          return (
            <div
              key={meta.id}
              className="flex items-center justify-between gap-1 px-2 py-1 rounded-md hover:bg-zinc-900"
            >
              <button
                type="button"
                onClick={() => (isUndocked ? props.onFocus(meta.id) : props.onUndock(meta.id))}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                title={isUndocked ? `Show the ${meta.label} window` : meta.description}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.accentHex }}
                />
                <span className="text-[11px] text-zinc-200 truncate">{meta.label}</span>
              </button>
              <button
                type="button"
                onClick={() => (isUndocked ? props.onRedock(meta.id) : props.onUndock(meta.id))}
                className={`px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] font-mono cursor-pointer shrink-0 ${
                  isUndocked ? "hover:bg-zinc-700 text-amber-200" : "hover:bg-sky-600/30 text-sky-300"
                }`}
              >
                {isUndocked ? "Redock" : "Undock"}
              </button>
            </div>
          );
        })}
      </div>

      <div className="border-t border-zinc-800/80 pt-1.5 grid grid-cols-2 gap-1.5 shrink-0">
        <button
          type="button"
          onClick={props.onUndockAll}
          className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer"
        >
          <ExternalLink className="w-3 h-3 text-emerald-400" />
          Undock All
        </button>
        <button
          type="button"
          onClick={props.onRedockAll}
          disabled={undockedPanels.length === 0}
          className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-[11px] font-medium cursor-pointer"
        >
          <ArrowDownLeft className="w-3 h-3 text-amber-400" />
          Redock All
        </button>
      </div>

      <button
        type="button"
        onClick={props.onOpenLayoutManager}
        className="w-full shrink-0 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
      >
        <Monitor className="w-3.5 h-3.5" />
        Layout Manager… ({props.layoutCount})
      </button>
    </div>,
    document.body,
  );
};
