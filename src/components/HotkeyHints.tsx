import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, GripHorizontal, Keyboard, RotateCcw, Settings, X } from "lucide-react";
import { requestOpenSettingsSection } from "../gpsUtils";
import {
  HINT_SNOOZES,
  HOTKEY_ACTIONS,
  HintSnoozeId,
  HotkeyHintsPosition,
  HotkeyScope,
  HotkeyUse,
  getHotkeySettings,
  hotkeyLabel,
  loadHotkeyHintsPosition,
  onHotkeyUsed,
  onOpenHotkeyHints,
  saveHotkeyHintsPosition,
  snoozeHotkeyHints,
  useHotkeySettings,
} from "../hotkeys";
import type { PanelPopupHandle } from "../multiscreen/panelPopup";
import { topLayerPortalTarget } from "../multiscreen/surfaceContext";
import { UndockableView } from "./multiscreen/UndockableView";

const VISIBLE_MS = 3000;
const EDGE_MARGIN = 8;

interface StaticShortcutItem {
  id: string;
  label: string;
  combos: string[];
  scope: "all" | "player" | "show";
}

/** Built-in shortcuts not stored in HOTKEY_ACTIONS so every shortcut appears on the hints card. */
const SYSTEM_SHORTCUTS: StaticShortcutItem[] = [
  { id: "sys_wheel", label: "Mouse wheel: zoom / scrub (toggle W, Z, X)", combos: ["Wheel"], scope: "player" },
  { id: "sys_select_all", label: "Select all visible items (Folders)", combos: ["Ctrl+A"], scope: "all" },
  { id: "sys_range_select", label: "Select range (Folders)", combos: ["Shift+Click"], scope: "all" },
  { id: "sys_multi_range", label: "Add second range (Folders)", combos: ["Ctrl+Shift+Click"], scope: "all" },
  { id: "sys_window_fs", label: "Toggle window full screen", combos: ["F11"], scope: "all" },
  { id: "sys_esc", label: "Exit full screen / close / clear selection", combos: ["Esc"], scope: "all" },
  { id: "sys_poly_apply", label: "Close & apply map polygon", combos: ["Enter"], scope: "all" },
  { id: "sys_poly_del", label: "Delete map polygon vertex", combos: ["Ctrl+Click"], scope: "all" },
  { id: "sys_poly_add", label: "Add vertex on polygon edge", combos: ["Shift+Click"], scope: "all" },
  { id: "sys_cinema_back", label: "Back from Cinema player", combos: ["Backspace"], scope: "all" },
  { id: "sys_safe_mode", label: "Start fresh in Safe Mode (at launch)", combos: ["Hold S"], scope: "all" },
];

export const KeyCap: React.FC<{ combo: string }> = ({ combo }) => (
  <kbd className="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded-md bg-zinc-800 border border-zinc-600 border-b-2 text-[11px] leading-tight font-mono font-semibold text-zinc-100 whitespace-nowrap">
    {combo === "+"
      ? combo
      : combo
          .split("+")
          .map((k) => ({ Left: "←", Right: "→", Up: "↑", Down: "↓" })[k] || k)
          .join(" + ")}
  </kbd>
);

const clampToWindow = (
  pos: HotkeyHintsPosition,
  el: HTMLElement | null,
  win: Window,
): HotkeyHintsPosition => {
  const w = el?.offsetWidth || Math.min(760, win.innerWidth - 32);
  const h = el?.offsetHeight || 360;
  const maxX = Math.max(EDGE_MARGIN, win.innerWidth - w - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, win.innerHeight - h - EDGE_MARGIN);
  return {
    x: Math.max(EDGE_MARGIN, Math.min(maxX, pos.x)),
    y: Math.max(EDGE_MARGIN, Math.min(maxY, pos.y)),
  };
};

const HotkeyHintsGrid: React.FC<{
  scope: HotkeyScope;
  lastUsed: { id: string; count: number } | null;
}> = ({ scope, lastUsed }) => {
  const settings = useHotkeySettings();
  const actions = HOTKEY_ACTIONS.filter(
    (a) => (scope === "player" || a.showLabel) && settings.keys[a.id].length > 0,
  );
  const extraShortcuts = SYSTEM_SHORTCUTS.filter((s) => s.scope === "all" || s.scope === scope);

  return (
    <div className="p-2 space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-2 gap-y-0.5">
        {actions.map((a) => {
          const isUsed = lastUsed?.id === a.id;
          return (
            <div
              key={isUsed ? `${a.id}-${lastUsed!.count}` : a.id}
              data-used={isUsed || undefined}
              className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg ${isUsed ? "hotkey-used" : ""}`}
            >
              <span className="text-[11px] leading-tight text-zinc-300 min-w-0">
                {hotkeyLabel(a.id, scope, settings)}
              </span>
              <span className="flex items-center gap-1 shrink-0">
                {settings.keys[a.id].map((k) => (
                  <KeyCap key={k} combo={k} />
                ))}
              </span>
            </div>
          );
        })}
      </div>
      {extraShortcuts.length > 0 && (
        <div className="border-t border-white/10 pt-2">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
            System &amp; Navigation
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-2 gap-y-0.5">
            {extraShortcuts.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg">
                <span className="text-[11px] leading-tight text-zinc-400 min-w-0">{s.label}</span>
                <span className="flex items-center gap-1 shrink-0">
                  {s.combos.map((k) => (
                    <KeyCap key={k} combo={k} />
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export interface HotkeyHintsProps {
  popup?: PanelPopupHandle | null;
  onPopOut?: () => void;
  onRedock?: () => void;
  onFocusPopup?: () => void;
}

/** The box with all hot keys that comes up when one is used, draggable and pop-out-able to any monitor. */
export const HotkeyHints: React.FC<HotkeyHintsProps> = ({
  popup = null,
  onPopOut,
  onRedock,
  onFocusPopup,
}) => {
  const [use, setUse] = useState<(HotkeyUse & { count: number; isPinned: boolean }) | null>(null);
  const [lastUsed, setLastUsed] = useState<{ id: string; count: number; scope: HotkeyScope } | null>(null);
  const [popupScope, setPopupScope] = useState<HotkeyScope>("player");
  const [isHovered, setIsHovered] = useState(false);
  const [pos, setPos] = useState<HotkeyHintsPosition | null>(loadHotkeyHintsPosition);
  const countRef = useRef(0);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const popupRef = useRef(popup);
  popupRef.current = popup;
  const onFocusPopupRef = useRef(onFocusPopup);
  onFocusPopupRef.current = onFocusPopup;

  useEffect(
    () =>
      onHotkeyUsed((next) => {
        const { hints, hintsSnoozedUntil } = getHotkeySettings();
        countRef.current += 1;
        const count = countRef.current;
        setLastUsed({ id: next.id, count, scope: next.scope });
        if (popupRef.current) {
          setPopupScope(next.scope);
          if (next.id === "showHints") onFocusPopupRef.current?.();
          return;
        }
        setUse((cur) => {
          // Its own key opens it for good, also while it is off or snoozed, and closes it again
          if (next.id === "showHints") return cur?.isPinned ? null : { ...next, count, isPinned: true };
          if (cur?.isPinned) return { ...next, count, isPinned: true };
          return hints && Date.now() >= hintsSnoozedUntil ? { ...next, count, isPinned: false } : null;
        });
      }),
    [],
  );

  useEffect(
    () =>
      onOpenHotkeyHints(({ scope, win }) => {
        if (popupRef.current) {
          setPopupScope(scope);
          onFocusPopupRef.current?.();
          return;
        }
        countRef.current += 1;
        setUse({ id: "showHints", scope, win, count: countRef.current, isPinned: true });
      }),
    [],
  );

  useEffect(() => {
    if (!use || use.isPinned || isHovered || popup) return;
    const timer = window.setTimeout(() => setUse(null), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [use, isHovered, popup]);

  useEffect(() => {
    if (!use) setIsHovered(false);
  }, [use]);

  // Keep saved floating position clamped inside viewport whenever card opens or window resizes
  useEffect(() => {
    if (!use || !pos || popup) return;
    const targetWin = use.win;
    const clamp = () => {
      setPos((prev) => {
        if (!prev) return prev;
        const clamped = clampToWindow(prev, cardRef.current, targetWin);
        return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
      });
    };
    clamp();
    targetWin.addEventListener("resize", clamp);
    return () => targetWin.removeEventListener("resize", clamp);
  }, [use?.win, Boolean(pos), popup]);

  // Clear floating overlay when popped out so it doesn't appear in both places at once
  useEffect(() => {
    if (popup) setUse(null);
  }, [popup]);

  const handleHeaderPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || !use || !cardRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, select, option, input, a")) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = cardRef.current.getBoundingClientRect();
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: rect.left,
        origY: rect.top,
      };
      const targetWin = use.win;
      const onMove = (ev: PointerEvent) => {
        const d = dragRef.current;
        if (!d) return;
        const next = clampToWindow(
          { x: d.origX + (ev.clientX - d.startX), y: d.origY + (ev.clientY - d.startY) },
          cardRef.current,
          targetWin,
        );
        setPos(next);
      };
      const onUp = (ev: PointerEvent) => {
        targetWin.removeEventListener("pointermove", onMove);
        targetWin.removeEventListener("pointerup", onUp);
        targetWin.removeEventListener("pointercancel", onUp);
        const d = dragRef.current;
        dragRef.current = null;
        if (!d) return;
        if (Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) > 2) {
          const finalPos = clampToWindow(
            { x: d.origX + (ev.clientX - d.startX), y: d.origY + (ev.clientY - d.startY) },
            cardRef.current,
            targetWin,
          );
          setPos(finalPos);
          saveHotkeyHintsPosition(finalPos);
        }
      };
      targetWin.addEventListener("pointermove", onMove);
      targetWin.addEventListener("pointerup", onUp);
      targetWin.addEventListener("pointercancel", onUp);
    },
    [use],
  );

  const handleResetPosition = useCallback(() => {
    setPos(null);
    saveHotkeyHintsPosition(null);
  }, []);

  // Popped-out multi-monitor reference window (saved & restored with Layouts)
  if (popup) {
    return (
      <UndockableView
        popup={popup}
        notice={false}
        onShow={() => onFocusPopup?.()}
        onRedock={() => onRedock?.()}
      >
        <div
          data-hotkey-hints
          className="flex flex-col flex-1 h-full min-h-0 bg-zinc-950 text-zinc-100 select-none"
        >
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-white/10 shrink-0">
            <Keyboard className="w-4 h-4 text-sky-300 shrink-0" />
            <span className="text-xs font-semibold mr-auto">
              {popupScope === "show" ? "Memory Show Hot Keys" : "Hot Keys Reference"}
            </span>
            <div className="inline-flex items-center rounded-lg bg-zinc-900 border border-zinc-800 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setPopupScope("player")}
                className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  popupScope === "player" ? "bg-sky-600 text-white" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Player &amp; App
              </button>
              <button
                type="button"
                onClick={() => setPopupScope("show")}
                className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                  popupScope === "show" ? "bg-sky-600 text-white" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Memory Show
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                window.focus();
                requestOpenSettingsSection("hotkeys", "hk_main");
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] cursor-pointer transition-colors"
            >
              <Settings className="w-3 h-3" />
              <span>Change Keys</span>
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <HotkeyHintsGrid scope={popupScope} lastUsed={lastUsed} />
          </div>
        </div>
      </UndockableView>
    );
  }

  if (!use || use.win.closed) return null;
  const canOpenSettings = use.win === window && !window.document.fullscreenElement;
  const canPopOut = Boolean(onPopOut);

  return createPortal(
    <div
      ref={cardRef}
      data-hotkey-hints
      style={pos ? { left: `${pos.x}px`, top: `${pos.y}px` } : undefined}
      className={`fixed z-[100000] flex flex-col w-[760px] max-w-[calc(100%-32px)] max-h-[75vh] overflow-hidden rounded-2xl bg-zinc-950/92 border border-white/15 shadow-2xl backdrop-blur-md text-zinc-100 select-none ${
        pos ? "" : "top-20 left-1/2 -translate-x-1/2"
      }`}
      // Not on enter: the box can open under a mouse that is just lying there
      onPointerMove={(e) => (e.movementX || e.movementY) && setIsHovered(true)}
      onMouseLeave={() => {
        if (!dragRef.current) setIsHovered(false);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        onPointerDown={handleHeaderPointerDown}
        onDoubleClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (!target?.closest("button, select, option")) handleResetPosition();
        }}
        title="Drag to move anywhere (double-click to reset position)"
        className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-white/10 shrink-0 cursor-grab active:cursor-grabbing"
      >
        <GripHorizontal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
        <Keyboard className="w-4 h-4 text-sky-300 shrink-0" />
        <span className="text-xs font-semibold mr-auto">
          {use.scope === "show" ? "Memory Show Hot Keys" : "Hot Keys"}
        </span>
        {pos && (
          <button
            type="button"
            onClick={handleResetPosition}
            className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            title="Reset position to center"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        )}
        {canPopOut && (
          <button
            type="button"
            onClick={() => {
              setUse(null);
              onPopOut?.();
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-200 text-[11px] cursor-pointer transition-colors"
            title="Pop out Hot Keys to its own window (saved with Layouts)"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Pop Out</span>
          </button>
        )}
        {canOpenSettings && (
          <button
            type="button"
            onClick={() => {
              setUse(null);
              requestOpenSettingsSection("hotkeys", "hk_main");
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] cursor-pointer transition-colors"
          >
            <Settings className="w-3 h-3" />
            <span>Change Keys</span>
          </button>
        )}
        <select
          value=""
          onChange={(e) => {
            snoozeHotkeyHints(e.target.value as HintSnoozeId);
            setUse(null);
          }}
          className="bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] cursor-pointer outline-none"
          title="Keep this box away for a while. The hot keys go on working."
        >
          <option value="" disabled>
            Snooze
          </option>
          {HINT_SNOOZES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setUse(null)}
          className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          title="Close"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <HotkeyHintsGrid scope={use.scope} lastUsed={{ id: use.id, count: use.count }} />
      </div>
    </div>,
    topLayerPortalTarget(use.win),
  );
};
