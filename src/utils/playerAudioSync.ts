import { useCallback, useEffect, useState } from "react";
import { safeLocalStorage } from "../utils";

export const PLAYER_VOLUME_STORAGE_KEY = "stitch_player_volume";
export const PLAYER_MUTED_STORAGE_KEY = "stitch_player_muted";
export const PLAYER_LAST_UNMUTED_VOLUME_KEY = "stitch_player_last_unmuted_volume";
export const PLAYER_AUDIO_SYNC_EVENT = "stitch-player-audio-sync";

export interface PlayerAudioState {
  /** Last non-muted volume level in [0.01 .. 1], preserved when muted */
  level: number;
  /** True when user muted audio */
  muted: boolean;
  /** Actual playback volume in [0 .. 1] (0 when muted) */
  effectiveVolume: number;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

function readStoredNumber(key: string): number | null {
  try {
    const raw = safeLocalStorage.getItem(key);
    if (raw === null) return null;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? clamp01(parsed) : null;
  } catch {
    return null;
  }
}

export function getPlayerAudioState(): PlayerAudioState {
  const savedVol = readStoredNumber(PLAYER_VOLUME_STORAGE_KEY);
  const savedLast = readStoredNumber(PLAYER_LAST_UNMUTED_VOLUME_KEY);
  let savedMuted: boolean | null = null;
  try {
    const mRaw = safeLocalStorage.getItem(PLAYER_MUTED_STORAGE_KEY);
    if (mRaw === "true") savedMuted = true;
    else if (mRaw === "false") savedMuted = false;
  } catch {
    savedMuted = null;
  }

  const muted = savedMuted !== null ? savedMuted : savedVol !== null ? savedVol <= 0.001 : false;
  const fallbackLevel =
    savedLast !== null && savedLast > 0.001
      ? savedLast
      : savedVol !== null && savedVol > 0.001
        ? savedVol
        : 1;
  const level = muted
    ? fallbackLevel
    : savedVol !== null && savedVol > 0.001
      ? savedVol
      : fallbackLevel;

  return {
    level,
    muted,
    effectiveVolume: muted ? 0 : level,
  };
}

let inMemoryAudioState: PlayerAudioState = getPlayerAudioState();

function persistAndBroadcast(next: PlayerAudioState): PlayerAudioState {
  inMemoryAudioState = next;
  try {
    safeLocalStorage.setItem(PLAYER_VOLUME_STORAGE_KEY, next.effectiveVolume.toString());
    safeLocalStorage.setItem(PLAYER_MUTED_STORAGE_KEY, next.muted ? "true" : "false");
    if (next.level > 0.001) {
      safeLocalStorage.setItem(PLAYER_LAST_UNMUTED_VOLUME_KEY, next.level.toString());
    }
  } catch {
    // ignore storage errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PLAYER_AUDIO_SYNC_EVENT, { detail: next }));
  }
  return next;
}

export function syncPlayerAudioFromExternal(effectiveVol: number, explicitMuted?: boolean): PlayerAudioState {
  const clamped = clamp01(effectiveVol);
  const cur = inMemoryAudioState;
  const muted = explicitMuted !== undefined ? explicitMuted : clamped <= 0.001;
  const level =
    clamped > 0.001
      ? clamped
      : cur.level > 0.001
        ? cur.level
        : 1;
  const next: PlayerAudioState = {
    level,
    muted,
    effectiveVolume: muted ? 0 : level,
  };
  if (
    Math.abs(cur.effectiveVolume - next.effectiveVolume) < 0.0005 &&
    cur.muted === next.muted &&
    Math.abs(cur.level - next.level) < 0.0005
  ) {
    return cur;
  }
  return persistAndBroadcast(next);
}

export function setPlayerAudioVolume(newVol: number): PlayerAudioState {
  const clamped = clamp01(newVol);
  const cur = inMemoryAudioState;
  if (clamped <= 0.001) {
    const preservedLevel = cur.level > 0.001 ? cur.level : 1;
    return persistAndBroadcast({
      level: preservedLevel,
      muted: true,
      effectiveVolume: 0,
    });
  }
  return persistAndBroadcast({
    level: clamped,
    muted: false,
    effectiveVolume: clamped,
  });
}

export function setPlayerAudioMuted(muted: boolean): PlayerAudioState {
  const cur = inMemoryAudioState;
  const nextLevel = cur.level > 0.001 ? cur.level : 1;
  return persistAndBroadcast({
    level: nextLevel,
    muted: Boolean(muted),
    effectiveVolume: muted ? 0 : nextLevel,
  });
}

export function togglePlayerAudioMute(): PlayerAudioState {
  const cur = inMemoryAudioState;
  return setPlayerAudioMuted(!(cur.muted || cur.effectiveVolume <= 0.001));
}

export function usePlayerAudioSync() {
  const [audio, setAudio] = useState<PlayerAudioState>(() => {
    inMemoryAudioState = getPlayerAudioState();
    return inMemoryAudioState;
  });

  useEffect(() => {
    const handleSync = (e: Event) => {
      const custom = e as CustomEvent<PlayerAudioState>;
      const next = custom?.detail || getPlayerAudioState();
      inMemoryAudioState = next;
      setAudio(next);
    };
    const handleStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === PLAYER_VOLUME_STORAGE_KEY ||
        e.key === PLAYER_MUTED_STORAGE_KEY ||
        e.key === PLAYER_LAST_UNMUTED_VOLUME_KEY
      ) {
        const next = getPlayerAudioState();
        inMemoryAudioState = next;
        setAudio(next);
      }
    };
    window.addEventListener(PLAYER_AUDIO_SYNC_EVENT, handleSync);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(PLAYER_AUDIO_SYNC_EVENT, handleSync);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const setVolume = useCallback((val: number) => {
    setPlayerAudioVolume(val);
  }, []);

  const setMuted = useCallback((m: boolean) => {
    setPlayerAudioMuted(m);
  }, []);

  const toggleMute = useCallback(() => {
    togglePlayerAudioMute();
  }, []);

  return {
    volume: audio.level,
    muted: audio.muted || audio.effectiveVolume <= 0.001,
    effectiveVolume: audio.effectiveVolume,
    setVolume,
    setMuted,
    toggleMute,
  };
}
