import { useEffect, useState } from "react";
import { safeLocalStorage } from "./utils";

/** Where a key was pressed: a player, or the map's Memory Show. */
export type HotkeyScope = "player" | "show";

export type HotkeyActionId =
  | "playPause"
  | "back1" | "forward1"
  | "back2" | "forward2"
  | "back3" | "forward3"
  | "previous" | "next"
  | "frameBack" | "frameForward"
  | "clipStart"
  | "volumeUp" | "volumeDown" | "mute"
  | "slower" | "faster" | "normalSpeed"
  | "loopClip"
  | "addFlag"
  | "captions"
  | "fullscreen"
  | "wheelToggle" | "wheelZoom" | "wheelScrub"
  | "showHints";

export interface HotkeyAction {
  id: HotkeyActionId;
  label: string;
  /** What it does in the Memory Show. Without it the key does nothing there. */
  showLabel?: string;
  keys: string[];
  /** Default length of a jump. Only on the jumps, whose length can be changed in Settings. */
  seconds?: number;
  /** Goes on while the key is held down. */
  repeats?: boolean;
}

export const HOTKEY_ACTIONS: HotkeyAction[] = [
  { id: "playPause", label: "Play or pause", showLabel: "Play or pause", keys: ["Space", "K"] },
  { id: "back1", label: "Back", showLabel: "Back", keys: ["Left"], seconds: 10, repeats: true },
  { id: "forward1", label: "Forward", showLabel: "Next memory", keys: ["Right"], seconds: 10, repeats: true },
  { id: "back2", label: "Back", showLabel: "Back", keys: ["J"], seconds: 30, repeats: true },
  { id: "forward2", label: "Forward", keys: ["L"], seconds: 30, repeats: true },
  { id: "back3", label: "Back", showLabel: "Back", keys: ["Ctrl+Left"], seconds: 60, repeats: true },
  { id: "forward3", label: "Forward", keys: ["Ctrl+Right"], seconds: 60, repeats: true },
  { id: "previous", label: "Start of clip, or clip before", showLabel: "Back one memory", keys: ["Shift+Left"] },
  { id: "next", label: "Next clip", showLabel: "Next memory", keys: ["Shift+Right"] },
  { id: "frameBack", label: "Frame back", keys: [","], repeats: true },
  { id: "frameForward", label: "Frame forward", keys: ["."], repeats: true },
  { id: "clipStart", label: "Start of clip", keys: ["Home"] },
  { id: "volumeUp", label: "Volume up", keys: ["Up"], repeats: true },
  { id: "volumeDown", label: "Volume down", keys: ["Down"], repeats: true },
  { id: "mute", label: "Mute", showLabel: "Mute", keys: ["M"] },
  { id: "slower", label: "Slower", keys: ["["] },
  { id: "faster", label: "Faster", keys: ["]"] },
  { id: "normalSpeed", label: "Normal speed", keys: ["1"] },
  { id: "loopClip", label: "Loop clip", keys: ["R"] },
  { id: "addFlag", label: "Add flag", keys: ["A"] },
  { id: "captions", label: "Captions", keys: ["C"] },
  { id: "fullscreen", label: "Full screen", showLabel: "Full screen", keys: ["F", "Alt+Enter"] },
  { id: "wheelToggle", label: "Mouse wheel: switch zoom / scrub", keys: ["W"] },
  { id: "wheelZoom", label: "Mouse wheel: zoom", keys: ["Z"] },
  { id: "wheelScrub", label: "Mouse wheel: scrub", keys: ["X"] },
  { id: "showHints", label: "Show hot keys", showLabel: "Show hot keys", keys: ["H", "?"] },
];

const ACTION_MAP = Object.fromEntries(HOTKEY_ACTIONS.map((a) => [a.id, a])) as Record<HotkeyActionId, HotkeyAction>;

export const MAX_JUMP_SEC = 3600;

export interface HotkeySettings {
  enabled: boolean;
  keys: Record<HotkeyActionId, string[]>;
  seconds: Partial<Record<HotkeyActionId, number>>;
  /** Show the hints box when a hot key is used. */
  hints: boolean;
  /** The hints box stays away until this time (ms since 1970). 0 when it isn't snoozed. */
  hintsSnoozedUntil: number;
}

const STORAGE_KEY = "stitch_dvr_hotkeys";
const HINTS_POS_STORAGE_KEY = "stitch_dvr_hotkey_hints_pos";
const SETTINGS_EVENT = "stitch-hotkey-settings-changed";
const USED_EVENT = "stitch-hotkey-used";
const OPEN_HINTS_EVENT = "stitch-hotkey-open-hints";

const defaults = (): HotkeySettings => ({
  enabled: true,
  keys: Object.fromEntries(HOTKEY_ACTIONS.map((a) => [a.id, [...a.keys]])) as HotkeySettings["keys"],
  seconds: Object.fromEntries(HOTKEY_ACTIONS.filter((a) => a.seconds).map((a) => [a.id, a.seconds])),
  hints: true,
  hintsSnoozedUntil: 0,
});

const validSeconds = (raw: unknown): number | null => {
  const n = Math.round(Number(raw) * 10) / 10;
  return Number.isFinite(n) && n > 0 ? Math.min(MAX_JUMP_SEC, n) : null;
};

const read = (): HotkeySettings => {
  const result = defaults();
  try {
    const raw = JSON.parse(safeLocalStorage.getItem(STORAGE_KEY) || "{}") || {};
    if (typeof raw.enabled === "boolean") result.enabled = raw.enabled;
    if (typeof raw.hints === "boolean") result.hints = raw.hints;
    if (Number.isFinite(raw.hintsSnoozedUntil)) result.hintsSnoozedUntil = raw.hintsSnoozedUntil;
    for (const { id, seconds } of HOTKEY_ACTIONS) {
      if (Array.isArray(raw.keys?.[id])) {
        result.keys[id] = raw.keys[id].filter((k: unknown) => typeof k === "string" && k);
      }
      if (seconds) result.seconds[id] = validSeconds(raw.seconds?.[id]) ?? seconds;
    }
  } catch {
    return defaults();
  }
  return result;
};

let cached: HotkeySettings | null = null;

export const getHotkeySettings = (): HotkeySettings => (cached ??= read());

const save = (partial: Partial<HotkeySettings>) => {
  // Only what differs from the defaults is stored, so that better defaults reach everyone later.
  cached = { ...getHotkeySettings(), ...partial };
  const base = defaults();
  const changed = <T,>(now: Partial<Record<HotkeyActionId, T>>, before: Partial<Record<HotkeyActionId, T>>) =>
    Object.fromEntries(
      Object.entries(now).filter(([id, v]) => JSON.stringify(v) !== JSON.stringify(before[id as HotkeyActionId])),
    );
  safeLocalStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      enabled: cached.enabled,
      hints: cached.hints,
      hintsSnoozedUntil: cached.hintsSnoozedUntil,
      keys: changed(cached.keys, base.keys),
      seconds: changed(cached.seconds, base.seconds),
    }),
  );
  window.dispatchEvent(new CustomEvent(SETTINGS_EVENT));
};

export const setHotkeysEnabled = (enabled: boolean) => save({ enabled });
export const setHotkeySeconds = (id: HotkeyActionId, seconds: number) => {
  const valid = validSeconds(seconds);
  if (valid) save({ seconds: { ...getHotkeySettings().seconds, [id]: valid } });
};
/** Gives a key to an action. An action that had this key loses it; that action is returned. */
export const addHotkey = (id: HotkeyActionId, combo: string): HotkeyAction | null => {
  const keys = { ...getHotkeySettings().keys };
  let taken: HotkeyAction | null = null;
  for (const action of HOTKEY_ACTIONS) {
    if (action.id !== id && keys[action.id].includes(combo)) {
      keys[action.id] = keys[action.id].filter((k) => k !== combo);
      taken = action;
    }
  }
  if (!keys[id].includes(combo)) keys[id] = [...keys[id], combo];
  save({ keys });
  return taken;
};
export const removeHotkey = (id: HotkeyActionId, combo: string) => {
  const { keys } = getHotkeySettings();
  save({ keys: { ...keys, [id]: keys[id].filter((k) => k !== combo) } });
};
/** Puts keys and jump lengths back. The hints box keeps its own setting. */
export const resetHotkeys = () => {
  const { keys, seconds } = defaults();
  save({ keys, seconds });
};
export const setHotkeyHints = (hints: boolean) => save({ hints, hintsSnoozedUntil: 0 });

export const HINT_SNOOZES = [
  { id: "10m", label: "10 minutes" },
  { id: "1d", label: "1 day" },
  { id: "1w", label: "1 week" },
  { id: "1mo", label: "1 month" },
  { id: "6mo", label: "6 months" },
  { id: "1yr", label: "1 year" },
] as const;
export type HintSnoozeId = (typeof HINT_SNOOZES)[number]["id"];

export const snoozeUntil = (id: HintSnoozeId, from: Date = new Date()): number => {
  const until = new Date(from);
  if (id === "10m") return from.getTime() + 10 * 60_000;
  if (id === "1d") until.setDate(until.getDate() + 1);
  else if (id === "1w") until.setDate(until.getDate() + 7);
  else {
    const day = until.getDate();
    until.setMonth(until.getMonth() + (id === "1mo" ? 1 : id === "6mo" ? 6 : 12));
    // 31 January plus a month is the end of February, not early March
    if (until.getDate() !== day) until.setDate(0);
  }
  return until.getTime();
};
export const snoozeHotkeyHints = (id: HintSnoozeId) => save({ hintsSnoozedUntil: snoozeUntil(id) });

const NAMED_KEYS: Record<string, string> = {
  " ": "Space",
  Spacebar: "Space",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
};
// Esc leaves full screen, F11 is the window's own full screen, Tab and Enter work the buttons.
const RESERVED_KEYS = new Set(["Escape", "F11", "Tab", "Enter"]);
const NOT_A_KEY = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock", "NumLock", "Dead", "Process", "Unidentified"]);

/** "Ctrl+Left", "Shift+A", "?"... or null for a lone Shift, or a key held with the Windows key. */
export const comboOf = (e: KeyboardEvent): string | null => {
  if (e.metaKey || NOT_A_KEY.has(e.key)) return null;
  const isSpace = e.code === "Space";
  const isCharacter = !isSpace && e.key.length === 1 && e.key !== " ";
  const isLetter = isCharacter && e.key.toUpperCase() !== e.key.toLowerCase();
  const key = isSpace ? "Space" : isCharacter ? e.key.toUpperCase() : NAMED_KEYS[e.key] || e.key;
  // AltGr types characters on many keyboards and arrives as Ctrl and Alt together
  const isTyped = isCharacter && e.getModifierState?.("AltGraph");
  const parts: string[] = [];
  if (e.ctrlKey && !isTyped) parts.push("Ctrl");
  if (e.altKey && !isTyped) parts.push("Alt");
  // Shift is already part of a character such as "?"
  if (e.shiftKey && (!isCharacter || isLetter)) parts.push("Shift");
  return [...parts, key].join("+");
};

export const isReservedCombo = (combo: string) => RESERVED_KEYS.has(combo);

/** True while a menu or keypad is open that works with the keys itself. */
const isMenuUsingKeys = (e: KeyboardEvent): boolean =>
  Boolean(
    ((e.target as Node | null)?.ownerDocument ?? document).querySelector("[data-context-menu], [data-takes-keys]"),
  );

const REPEAT_JUMP_MS = 250;
let lastJumpAt = 0;

/**
 * The action a key press stands for here, or null. `isBlocked` presses (held keys that shouldn't
 * repeat) are still ours, so that the page doesn't scroll or press a button with them.
 */
export const matchHotkey = (
  e: KeyboardEvent,
  scope: HotkeyScope,
): { action: HotkeyAction; seconds: number; isBlocked: boolean } | null => {
  const settings = getHotkeySettings();
  const combo = settings.enabled ? comboOf(e) : null;
  if (!combo) return null;
  const action = HOTKEY_ACTIONS.find((a) => settings.keys[a.id].includes(combo));
  if (!action || (scope === "show" && !action.showLabel) || isMenuUsingKeys(e)) return null;
  let isBlocked = e.repeat && !action.repeats;
  if (action.seconds) {
    const now = performance.now();
    if (e.repeat && now - lastJumpAt < REPEAT_JUMP_MS) isBlocked = true;
    else lastJumpAt = now;
  }
  return { action, seconds: settings.seconds[action.id] ?? 0, isBlocked };
};

/**
 * True while typing, or on a control that needs the keys itself. Sliders don't count: after setting
 * the volume with the mouse, the arrow keys should jump again.
 */
export const isTypingTarget = (e: KeyboardEvent): boolean =>
  Boolean(
    (e.target as HTMLElement | null)?.closest?.(
      'input:not([type="range"]), textarea, select, [contenteditable="true"]',
    ),
  );

export const jumpLengthText = (seconds: number): string =>
  seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;

export const hotkeyLabel = (id: HotkeyActionId, scope: HotkeyScope, settings = getHotkeySettings()): string => {
  const action = ACTION_MAP[id];
  const label = scope === "show" ? action.showLabel || action.label : action.label;
  const hasLength = action.seconds && !(scope === "show" && action.showLabel === "Next memory");
  return hasLength ? `${label} ${jumpLengthText(settings.seconds[id] ?? action.seconds!)}` : label;
};

/** For button tooltips, such as " (Space or K)". Empty if the action has no key. */
export const hotkeyHint = (id: HotkeyActionId): string => {
  const { enabled, keys } = getHotkeySettings();
  return enabled && keys[id].length > 0 ? ` (${keys[id].join(" or ")})` : "";
};

export interface HotkeyUse {
  id: HotkeyActionId;
  scope: HotkeyScope;
  win: Window;
}

export const announceHotkey = (use: HotkeyUse) =>
  window.dispatchEvent(new CustomEvent<HotkeyUse>(USED_EVENT, { detail: use }));

export const onHotkeyUsed = (listener: (use: HotkeyUse) => void): (() => void) => {
  const handler = (e: Event) => listener((e as CustomEvent<HotkeyUse>).detail);
  window.addEventListener(USED_EVENT, handler);
  return () => window.removeEventListener(USED_EVENT, handler);
};

export interface HotkeyHintsPosition {
  x: number;
  y: number;
}

export const loadHotkeyHintsPosition = (): HotkeyHintsPosition | null => {
  try {
    const raw = JSON.parse(safeLocalStorage.getItem(HINTS_POS_STORAGE_KEY) || "null");
    if (raw && Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
      return { x: raw.x, y: raw.y };
    }
  } catch {
    // Ignore malformed saved position
  }
  return null;
};

export const saveHotkeyHintsPosition = (pos: HotkeyHintsPosition | null): void => {
  try {
    if (!pos) safeLocalStorage.removeItem(HINTS_POS_STORAGE_KEY);
    else safeLocalStorage.setItem(HINTS_POS_STORAGE_KEY, JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) }));
  } catch {
    // Ignore storage errors
  }
};

/** Unhides and unsnoozes the hot keys hints card and asks it to open pinned. */
export const requestOpenHotkeyHints = (scope: HotkeyScope = "player", win: Window = window): void => {
  setHotkeyHints(true);
  window.dispatchEvent(new CustomEvent<{ scope: HotkeyScope; win: Window }>(OPEN_HINTS_EVENT, { detail: { scope, win } }));
};

export const onOpenHotkeyHints = (
  listener: (detail: { scope: HotkeyScope; win: Window }) => void,
): (() => void) => {
  const handler = (e: Event) => listener((e as CustomEvent<{ scope: HotkeyScope; win: Window }>).detail);
  window.addEventListener(OPEN_HINTS_EVENT, handler);
  return () => window.removeEventListener(OPEN_HINTS_EVENT, handler);
};

export const useHotkeySettings = (): HotkeySettings => {
  const [settings, setSettings] = useState(getHotkeySettings);
  useEffect(() => {
    const sync = () => setSettings(getHotkeySettings());
    sync();
    window.addEventListener(SETTINGS_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_EVENT, sync);
  }, []);
  return settings;
};
