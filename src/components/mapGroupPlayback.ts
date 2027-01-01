import { useSyncExternalStore } from "react";
import type { VideoFile } from "../types";
import { safeLocalStorage } from "../utils";
import type { PreviewPlayer, PreviewPlayers } from "./mapPreviewPlayback";

/**
 * Plays every item of a map thumbnail in the map player, the main player or both. Both means that
 * the map player plays and the main player shows a mirror of it, so each clip is decoded once.
 */
export interface MapGroup {
  /** Started from Cinema, with files that are not in the open album. */
  isCinema?: boolean;
  title: string;
  videos: VideoFile[];
  timeRangeStart: number;
  timeRangeEnd: number;
  jumpToTime: {
    timestamp: number;
    videoId?: string;
    videoName?: string;
    offsetSec?: number;
    reqId: number;
    autoPlay: boolean;
    fromSearch: boolean;
  } | null;
}

/** The map player's picture, for the main player to show. */
export interface GroupMirror {
  title: string;
  getSource: () => HTMLVideoElement | HTMLImageElement | null;
  togglePlay: () => void;
}

const LOOP_KEY = "stitch_dvr_map_group_loop";

let loop = safeLocalStorage.getItem(LOOP_KEY) !== "false";
let mirror: GroupMirror | null = null;
let isMirrorDismissed = false;
let playing: PreviewPlayers = { main: false, map: false };
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Play Loop for groups. It is kept apart from the players' own Play Loop. */
export const useGroupLoop = () => useSyncExternalStore(subscribe, () => loop);

export function setGroupLoop(next: boolean): void {
  loop = next;
  safeLocalStorage.setItem(LOOP_KEY, String(next));
  notify();
}

export function setGroupPlaying(player: PreviewPlayer, isPlaying: boolean): void {
  if (playing[player] === isPlaying) return;
  playing = { ...playing, [player]: isPlaying };
  notify();
}

/** True while a group plays in this player, which hovering over the map must not interrupt. */
export const useIsGroupPlaying = (player: PreviewPlayer) =>
  useSyncExternalStore(subscribe, () => playing[player] || (player === "main" && playing.map && isMirrorShown()));

export const isAnyGroupPlaying = () => playing.main || playing.map;

const isMirrorShown = () => Boolean(mirror) && !isMirrorDismissed;

export function setGroupMirror(next: GroupMirror | null): void {
  mirror = next;
  isMirrorDismissed = false;
  notify();
}

/** The main player goes back to its own video, while the map player carries on. */
export function dismissGroupMirror(): void {
  if (!isMirrorShown()) return;
  isMirrorDismissed = true;
  notify();
}

export const useGroupMirror = () => useSyncExternalStore(subscribe, () => (isMirrorShown() ? mirror : null));
