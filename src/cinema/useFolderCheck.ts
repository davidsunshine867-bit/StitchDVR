import { useCallback, useEffect, useRef, useState } from "react";
import { checkAlbumFolders, isTauriDesktop, type AlbumFolderChanges } from "../platformFs";
import type { Album } from "../types";
import { ThumbnailPrioritization } from "../utils";

/** Fast enough to notice a movie on the walk from one computer to the other. */
const CHECK_EVERY_MS = 5000;
/** While something plays, or nobody touched the mouse or keyboard for a while. */
const RELAXED_EVERY_MS = 30000;
const IDLE_AFTER_MS = 10 * 60 * 1000;
/** A check may take at most this share of the time (1 in 20), however many folders there are. */
const REST_FACTOR = 20;

const INPUT_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel"] as const;

/**
 * Looks for new and removed videos in the folders for as long as Cinema is on screen. The first
 * album is the open one and gets every second check; the others take turns.
 */
export function useFolderCheck(
  albums: Album[],
  isOn: boolean,
  win: Window,
  onChanges: (album: Album, changes: AlbumFolderChanges) => Promise<void> | void,
): { busyCount: number } {
  const [busy, setBusy] = useState<Record<string, number>>({});
  const onChangesRef = useRef(onChanges);
  onChangesRef.current = onChanges;
  const withFolders = isTauriDesktop() ? albums.filter((album) => album.directories?.length) : [];
  const albumsRef = useRef(withFolders);
  albumsRef.current = withFolders;
  const key = withFolders.map((album) => `${album.id}:${album.directories.join("|")}`).join("||");

  const start = useCallback(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let isStopped = false;
    let isChecking = false;
    let isRelaxed = false;
    let lastInputAt = Date.now();
    let turn = 0;

    const check = async () => {
      timer = null;
      const [first, ...others] = albumsRef.current;
      const current = others.length > 0 && turn % 2 === 1 ? others[((turn - 1) / 2) % others.length] : first;
      turn++;
      if (isStopped || isChecking || !current) return;
      isChecking = true;
      let tookMs = 0;
      try {
        if (win.document.visibilityState === "visible") {
          const paths = (current.directories ?? []).filter((dir) => !/^file:/i.test(dir));
          const changes = await checkAlbumFolders(current.id, paths, current.includeSubfolders !== false);
          tookMs = changes.tookMs;
          if (!isStopped) {
            setBusy((prev) =>
              (prev[current.id] ?? 0) === changes.busy.length ? prev : { ...prev, [current.id]: changes.busy.length },
            );
            if (changes.isFirst || changes.hasRemoved || changes.added.length > 0) {
              await onChangesRef.current(current, changes);
            }
          }
        }
      } catch (err) {
        console.warn("Cinema folder check failed:", err);
        tookMs = 1000;
      }
      isChecking = false;
      if (isStopped) return;
      isRelaxed = ThumbnailPrioritization.isPlaying || Date.now() - lastInputAt > IDLE_AFTER_MS;
      timer = setTimeout(check, Math.max(isRelaxed ? RELAXED_EVERY_MS : CHECK_EVERY_MS, tookMs * REST_FACTOR));
    };

    const onInput = () => {
      const wasIdle = Date.now() - lastInputAt > IDLE_AFTER_MS;
      lastInputAt = Date.now();
      // Whoever just came back wants to see what is new right away.
      if (wasIdle && timer) {
        clearTimeout(timer);
        void check();
      }
    };
    INPUT_EVENTS.forEach((type) => win.addEventListener(type, onInput, { passive: true }));
    void check();
    return () => {
      isStopped = true;
      if (timer) clearTimeout(timer);
      INPUT_EVENTS.forEach((type) => win.removeEventListener(type, onInput));
    };
  }, [win]);

  useEffect(() => {
    if (!isOn || !key) return;
    return start();
  }, [isOn, key, start]);

  return { busyCount: withFolders.reduce((sum, album) => sum + (busy[album.id] ?? 0), 0) };
}
