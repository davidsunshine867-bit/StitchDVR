/**
 * Windows hands a video to the graphics card as a layer of its own, which is where RTX Video Super
 * Resolution works. Chromium gives that layer up as soon as anything over the picture blurs what is
 * behind it (backdrop-filter). Plain text, outlines and see-through boxes on top do no harm. So no
 * blur is drawn over the player while this is on. See [data-player-surface] in index.css.
 */
import { useSyncExternalStore } from "react";
import { safeLocalStorage } from "./utils";

const KEY = "stitch_dvr_clean_video_layer";
const CLASS = "clean-video-layer";
const listeners = new Set<() => void>();
let isOn = true;

const apply = () => document.documentElement.classList.toggle(CLASS, isOn);

const readSaved = () => {
  isOn = safeLocalStorage.getItem(KEY) !== "0";
  apply();
  listeners.forEach((listener) => listener());
};

if (typeof window !== "undefined") {
  readSaved();
  // Undocked windows have pages of their own
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) readSaved();
  });
}

export const isVideoLayerClean = () => isOn;

export function setVideoLayerClean(next: boolean) {
  isOn = next;
  safeLocalStorage.setItem(KEY, next ? "1" : "0");
  apply();
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useVideoLayerClean = () => useSyncExternalStore(subscribe, isVideoLayerClean, () => true);
