import { useRef, useSyncExternalStore } from "react";
import { syncPinLockKioskGuard } from "./tauriWindowUtils";
import { eventWindow } from "./multiscreen/surfaceContext";

/**
 * Which players are locked. A locked player keeps doing what it does, whatever happens elsewhere in
 * the app: everything that would stop or change it asks refuseWhileLocked() first.
 */
export type LockablePlayer = "main" | "map";

export const LOCK_NOTICE = "Unlock Player to Continue";

let locked: Record<LockablePlayer, boolean> = { main: false, map: false };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const isPlayerLocked = (player: LockablePlayer) => locked[player];
export const isAnyPlayerLocked = () => locked.main || locked.map;

export function setPlayerLocked(player: LockablePlayer, isLocked: boolean): void {
  if (locked[player] === isLocked) return;
  locked = { ...locked, [player]: isLocked };
  notify();
}

export const usePlayerLocked = (player: LockablePlayer) =>
  useSyncExternalStore(subscribe, () => locked[player]);

/** The value from the moment the player was locked, until it is unlocked. */
export function useFrozenWhile<T>(isFrozen: boolean, value: T): T {
  const ref = useRef(value);
  if (!isFrozen) ref.current = value;
  return ref.current;
}

/**
 * True when a player is locked, and then says so below the mouse. Use it as the first line of
 * anything the user can do that would stop or change that player.
 */
export function refuseWhileLocked(player: LockablePlayer | "any" = "main"): boolean {
  if (player === "any" ? !isAnyPlayerLocked() : !locked[player]) return false;
  showLockNotice();
  return true;
}

/** Wraps a handler so that it is refused while the main player is locked. */
export function unlessLocked<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  return (...args) => {
    if (!refuseWhileLocked()) fn(...args);
  };
}

// ---- The message below the mouse ----

export interface LockNoticeState {
  id: number;
  x: number;
  y: number;
  win: Window;
}

let notice: LockNoticeState | null = null;
let noticeCount = 0;
let pointer: Omit<LockNoticeState, "id"> | null = null;

if (typeof window !== "undefined") {
  const track = (e: Event) => {
    const { clientX: x, clientY: y } = e as PointerEvent;
    pointer = { x, y, win: eventWindow(e as UIEvent) };
  };
  window.addEventListener("pointermove", track, { capture: true, passive: true });
  window.addEventListener("pointerdown", track, { capture: true, passive: true });
}

export function showLockNotice(): void {
  const at =
    pointer && !pointer.win.closed
      ? pointer
      : { x: window.innerWidth / 2, y: window.innerHeight / 2, win: window };
  notice = { ...at, id: ++noticeCount };
  notify();
}

export function clearLockNotice(id: number): void {
  if (notice?.id !== id) return;
  notice = null;
  notify();
}

export const useLockNotice = () => useSyncExternalStore(subscribe, () => notice);

// ---- The main window ----

/**
 * A locked player that fills the main window owns its keyboard and its full screen. One that plays
 * in its own window, or behind another view, does not: the rest of the app stays usable.
 */
const guards = new Map<LockablePlayer, { fullscreen: boolean }>();

export function setMainWindowGuard(player: LockablePlayer, guard: { fullscreen: boolean } | null): void {
  if (guard) guards.set(player, guard);
  else if (!guards.delete(player)) return;
  const isLocked = guards.size > 0;
  (window as any).__STITCH_PLAYER_LOCKED__ = isLocked;
  window.dispatchEvent(new CustomEvent("stitch-player-lock-change", { detail: { isLocked } }));
  void syncPinLockKioskGuard(isLocked, [...guards.values()].some((g) => g.fullscreen));
}
