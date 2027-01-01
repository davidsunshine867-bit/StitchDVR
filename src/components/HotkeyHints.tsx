import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Keyboard, Settings, X } from "lucide-react";
import { requestOpenSettingsSection } from "../gpsUtils";
import {
  HINT_SNOOZES,
  HOTKEY_ACTIONS,
  HintSnoozeId,
  HotkeyUse,
  getHotkeySettings,
  hotkeyLabel,
  onHotkeyUsed,
  snoozeHotkeyHints,
  useHotkeySettings,
} from "../hotkeys";
import { topLayerPortalTarget } from "../multiscreen/surfaceContext";

const VISIBLE_MS = 3000;

export const KeyCap: React.FC<{ combo: string }> = ({ combo }) => (
  <kbd className="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded-md bg-zinc-800 border border-zinc-600 border-b-2 text-[11px] leading-tight font-mono font-semibold text-zinc-100 whitespace-nowrap">
    {combo === "+" ? combo : combo.split("+").map((k) => ({ Left: "←", Right: "→", Up: "↑", Down: "↓" })[k] || k).join(" + ")}
  </kbd>
);

/** The box with all hot keys that comes up when one is used, with that one animated. */
export const HotkeyHints: React.FC = () => {
  const settings = useHotkeySettings();
  const [use, setUse] = useState<(HotkeyUse & { count: number; isPinned: boolean }) | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const countRef = useRef(0);

  useEffect(
    () =>
      onHotkeyUsed((next) => {
        const { hints, hintsSnoozedUntil } = getHotkeySettings();
        countRef.current += 1;
        const count = countRef.current;
        setUse((cur) => {
          // Its own key opens it for good, also while it is off or snoozed, and closes it again
          if (next.id === "showHints") return cur?.isPinned ? null : { ...next, count, isPinned: true };
          if (cur?.isPinned) return { ...next, count, isPinned: true };
          return hints && Date.now() >= hintsSnoozedUntil ? { ...next, count, isPinned: false } : null;
        });
      }),
    [],
  );

  useEffect(() => {
    if (!use || use.isPinned || isHovered) return;
    const timer = window.setTimeout(() => setUse(null), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [use, isHovered]);

  useEffect(() => {
    if (!use) setIsHovered(false);
  }, [use]);

  if (!use || use.win.closed) return null;
  const actions = HOTKEY_ACTIONS.filter(
    (a) => (use.scope === "player" || a.showLabel) && settings.keys[a.id].length > 0,
  );
  const canOpenSettings = use.win === window && !window.document.fullscreenElement;

  return createPortal(
    <div
      data-hotkey-hints
      className="fixed top-20 left-1/2 -translate-x-1/2 z-[100000] w-[760px] max-w-[calc(100%-32px)] max-h-[70vh] overflow-y-auto rounded-2xl bg-zinc-950/92 border border-white/15 shadow-2xl backdrop-blur-md text-zinc-100 select-none"
      // Not on enter: the box can open under a mouse that is just lying there
      onPointerMove={(e) => (e.movementX || e.movementY) && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-white/10">
        <Keyboard className="w-4 h-4 text-sky-300 shrink-0" />
        <span className="text-xs font-semibold mr-auto">
          {use.scope === "show" ? "Memory Show Hot Keys" : "Hot Keys"}
        </span>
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
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-2 gap-y-0.5 p-2">
        {actions.map((a) => {
          const isUsed = a.id === use.id;
          return (
            <div
              key={isUsed ? `${a.id}-${use.count}` : a.id}
              data-used={isUsed || undefined}
              className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg ${isUsed ? "hotkey-used" : ""}`}
            >
              <span className="text-[11px] leading-tight text-zinc-300 min-w-0">
                {hotkeyLabel(a.id, use.scope, settings)}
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
    </div>,
    topLayerPortalTarget(use.win),
  );
};
