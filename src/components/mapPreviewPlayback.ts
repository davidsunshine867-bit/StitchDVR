import { useSyncExternalStore } from "react";
import type { VideoFile } from "../types";
import { repairPreview } from "../videoRepair";
import {
  applyMediaCorsForUrl,
  createPlayableMediaUrl,
  revokePlayableMediaUrl,
  setPreviewPlaybackActive,
} from "../utils";
import {
  getPlayerAudioState,
  PLAYER_AUDIO_SYNC_EVENT,
  setPlayerAudioMuted,
  setPlayerAudioVolume,
} from "../utils/playerAudioSync";
import { usePlayerLocked } from "../playerLock";
import { isAnyGroupPlaying } from "./mapGroupPlayback";
import { interruptMapCaptures, resumeMapThumbnails } from "./mapThumbnailHelper";

/**
 * Plays the map card under the mouse. There is one <video>, so the clip is decoded once however
 * many places show it: the large preview, the main player and the map player. It always stays in
 * the main window; the players, and a preview in an undocked map, show a mirror of it.
 */
export type PreviewPlayer = "main" | "map";
export type PreviewPlayers = Record<PreviewPlayer, boolean>;

interface MapPreviewState {
  video: VideoFile | null;
  isPhoto: boolean;
  stillUrl: string | null;
  players: PreviewPlayers;
  /** The clip has put its first picture on screen. */
  hasFrame: boolean;
  failed: boolean;
  /** The browser refused sound without a click. */
  audioBlocked: boolean;
}

/** Keeps the last picture in the players while the mouse moves on to the next card. */
const HOLD_LAST_PICTURE_MS = 1200;

const IDLE: MapPreviewState = {
  video: null,
  isPhoto: false,
  stillUrl: null,
  players: { main: false, map: false },
  hasFrame: false,
  failed: false,
  audioBlocked: false,
};

let state = IDLE;
let isPlayingOut = false;
let el: HTMLVideoElement | null = null;
let parking: HTMLDivElement | null = null;
let url = "";
let loadedFile: File | null = null;
/** The card that is loading ahead while the ring around the mouse fills. */
let warmId: string | null = null;
let holdTimer = 0;
let applyingAudio = false;
const listeners = new Set<() => void>();

function update(patch: Partial<MapPreviewState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function setActive(active: boolean) {
  setPreviewPlaybackActive(active);
  if (active) interruptMapCaptures();
  else resumeMapThumbnails();
}

function applyAudio() {
  if (!el) return;
  const audio = getPlayerAudioState();
  applyingAudio = true;
  el.volume = audio.level;
  // The sound of a group that is playing goes first.
  el.muted = audio.muted || state.audioBlocked || isAnyGroupPlaying();
  window.setTimeout(() => {
    applyingAudio = false;
  }, 0);
}

function decoder(): HTMLVideoElement {
  if (el) return el;
  parking = document.createElement("div");
  // Not display:none, which would stop the frames that the mirrors need.
  parking.style.cssText =
    "position:fixed;inset:0;z-index:-1;opacity:0;pointer-events:none;overflow:hidden;";
  document.body.appendChild(parking);
  const v = document.createElement("video");
  v.playsInline = true;
  v.loop = true;
  v.preload = "auto";
  v.className = "w-full h-full object-contain bg-black";
  v.addEventListener("error", () => {
    if (!url) return;
    const src = url;
    void repairPreview(v, loadedFile).then((plays) => {
      if (plays || url !== src) return;
      setActive(false);
      update({ failed: true });
    });
  });
  // The controls on the picture and the players share one volume.
  v.addEventListener("volumechange", () => {
    if (applyingAudio || (v.muted && isAnyGroupPlaying())) return;
    const audio = getPlayerAudioState();
    if (state.audioBlocked && !v.muted) update({ audioBlocked: false });
    if (v.muted !== audio.muted) setPlayerAudioMuted(v.muted);
    if (!v.muted && Math.abs(v.volume - audio.level) > 0.005) setPlayerAudioVolume(v.volume);
  });
  window.addEventListener(PLAYER_AUDIO_SYNC_EVENT, applyAudio);
  parking.appendChild(v);
  el = v;
  return v;
}

function load(video: VideoFile): string {
  const src = createPlayableMediaUrl(video.file) || "";
  setActive(Boolean(src));
  if (!src) return "";
  const v = decoder();
  url = src;
  loadedFile = video.file as File;
  applyMediaCorsForUrl(v, src);
  v.src = src;
  return src;
}

/** Starts reading a clip that will probably be shown in a moment, before any thumbnail. */
export function warmMapPreview(video: VideoFile): void {
  // Not while a card is shown, or its last picture is still kept in the players.
  if (state.video || warmId === video.id || !video.file) return;
  unload();
  if (load(video)) warmId = video.id;
}

/** The mouse left before the preview opened. */
export function cancelWarmMapPreview(): void {
  if (warmId === null) return;
  unload();
  setActive(false);
}

function unload() {
  warmId = null;
  window.clearTimeout(holdTimer);
  holdTimer = 0;
  if (!url) return;
  const old = url;
  url = "";
  el?.pause();
  el?.removeAttribute("src");
  el?.load();
  revokePlayableMediaUrl(old);
}

function start(v: HTMLVideoElement, src: string) {
  const isCurrent = () => url === src && isPlayingOut;
  v.requestVideoFrameCallback(() => {
    // Give the mirrors a moment to pick up this picture instead of the previous clip's last one.
    window.setTimeout(() => {
      if (url === src) update({ hasFrame: true });
    }, 60);
  });
  v.play().catch((err: DOMException) => {
    if (!isCurrent() || err?.name !== "NotAllowedError" || v.muted) return;
    update({ audioBlocked: true });
    applyAudio();
    void v.play().catch(() => undefined);
  });
}

/** Shows a card. Calling it again for the same card only changes where it is shown. */
export function showMapPreview(opts: {
  video: VideoFile;
  isPhoto: boolean;
  stillUrl: string | null;
  players: PreviewPlayers;
}): void {
  if (isPlayingOut && state.video?.id === opts.video.id) {
    update({ players: opts.players });
    return;
  }
  const isWarm = warmId === opts.video.id && !el?.error;
  warmId = null;
  if (!isWarm) unload();
  window.clearTimeout(holdTimer);
  isPlayingOut = true;
  let src = "";
  if (isWarm) src = url;
  else if (opts.isPhoto) setActive(false);
  else src = load(opts.video);
  update({ ...opts, hasFrame: false, audioBlocked: false, failed: !opts.isPhoto && !src });
  if (!src) return;
  applyAudio();
  start(decoder(), src);
}

export function setMapPreviewStill(videoId: string, stillUrl: string | null): void {
  if (state.video?.id === videoId && stillUrl && state.stillUrl !== stillUrl) update({ stillUrl });
}

export function stopMapPreview({ hold = false }: { hold?: boolean } = {}): void {
  if (!state.video) return;
  isPlayingOut = false;
  el?.pause();
  setActive(false);
  window.clearTimeout(holdTimer);
  const clear = () => {
    unload();
    state = IDLE;
    listeners.forEach((l) => l());
  };
  if (hold && (state.players.main || state.players.map)) {
    holdTimer = window.setTimeout(clear, HOLD_LAST_PICTURE_MS);
  } else {
    clear();
  }
}

/** Puts the real <video> into an element of the main window. Returns how to take it out again. */
export function placeMapPreviewVideo(container: HTMLElement): () => void {
  const v = decoder();
  const move = (to: HTMLElement, controls: boolean) => {
    const wasPlaying = !v.paused;
    v.controls = controls;
    to.appendChild(v);
    if (wasPlaying && isPlayingOut && v.paused) void v.play().catch(() => undefined);
  };
  move(container, true);
  return () => {
    if (v.parentElement === container) move(parking!, false);
  };
}

export const getMapPreviewVideo = (): HTMLVideoElement | null => (url ? el : null);

export function unblockMapPreviewAudio(): void {
  update({ audioBlocked: false });
  setPlayerAudioMuted(false);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useMapPreview(): MapPreviewState {
  return useSyncExternalStore(subscribe, () => state);
}

/** True while a card is shown over this player. */
export function useIsPreviewOver(player: PreviewPlayer): boolean {
  const isOver = useSyncExternalStore(subscribe, () => Boolean(state.video) && state.players[player]);
  return !usePlayerLocked(player) && isOver;
}
