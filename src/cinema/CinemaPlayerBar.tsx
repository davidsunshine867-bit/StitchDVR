import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Dices, RotateCcw, SkipForward } from "lucide-react";
import { usePlayerLocked } from "../playerLock";
import { eventWindow, useSurfaceWindow } from "../multiscreen/surfaceContext";
import { loadCinemaPrefs, type CinemaPlayItem } from "./cinemaSession";

const SHOWN_FOR_MS = 3500;
const SIZE_PX = { s: 26, m: 32, l: 42 };
/** In a small window the bar gets smaller, so that the title still fits. */
const MAX_SHARE = 1 / 42;

/** On the player while something from Cinema plays: what it is, the next episode, and the way back. */
export const CinemaPlayerBar: React.FC<{
  item: CinemaPlayItem;
  next: CinemaPlayItem | null;
  /** The movie or the last queued episode is over. */
  hasEnded: boolean;
  onBack: () => void;
  onNext: () => void;
  onReplay: () => void;
  /** The name of the screen that Back leads to. */
  backTo: string;
  /** A part of a vacation, not an episode. */
  isTrip: boolean;
  /** Picks something else at random, when this was picked that way. */
  onSurprise?: () => void;
  /** The player covers the whole window, not only its place in the page. */
  isPlayerFullWindow: boolean;
}> = ({ item, next, hasEnded, onBack, onNext, onReplay, backTo, isTrip, onSurprise, isPlayerFullWindow }) => {
  const win = useSurfaceWindow();
  const isLocked = usePlayerLocked("main");
  const [isAwake, setIsAwake] = useState(true);
  const [maxSize] = useState(() => SIZE_PX[loadCinemaPrefs().size]);
  const fontSize = `clamp(13px, ${MAX_SHARE * 100}vw, ${maxSize}px)`;
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wake = () => {
      setIsAwake(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setIsAwake(false), SHOWN_FOR_MS);
    };
    wake();
    win.addEventListener("pointermove", wake, { passive: true });
    win.addEventListener("keydown", wake);
    return () => {
      if (timer) clearTimeout(timer);
      win.removeEventListener("pointermove", wake);
      win.removeEventListener("keydown", wake);
    };
  }, [win, item.video.id]);

  useEffect(() => {
    if (isLocked) return;
    const onKey = (e: KeyboardEvent) => {
      if (eventWindow(e) !== win || (e.key !== "Backspace" && e.key !== "BrowserBack")) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
      e.preventDefault();
      onBackRef.current();
    };
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, [win, isLocked]);

  if (isLocked) return null;
  const position = isPlayerFullWindow ? "fixed" : "absolute";
  const pill =
    "inline-flex items-center gap-[0.45em] h-[2.4em] px-[1em] rounded-full font-semibold whitespace-nowrap cursor-pointer transition-colors outline-none focus-visible:ring-4 focus-visible:ring-blue-300";
  const primary = `${pill} bg-blue-600 hover:bg-blue-500 text-white`;
  const quiet = `${pill} bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-white`;
  const name = (
    <span className="min-w-0 truncate">
      <span className="font-bold text-white">{item.title}</span>
      {item.detail && <span className="text-zinc-300"> · {item.detail}</span>}
    </span>
  );

  if (hasEnded) {
    return (
      <div
        data-cinema-ended
        style={{ fontSize }}
        className={`${position} inset-0 z-[10000] flex flex-col items-center justify-center gap-[1.2em] bg-black/80 text-center`}
      >
        {/* Not divs: the glow themes outline every div directly inside a fixed one. */}
        <p className="text-zinc-300">Finished</p>
        <p className="text-[1.6em] max-w-[80%]">{name}</p>
        <section className="flex flex-wrap justify-center gap-[0.8em] text-[1.15em]">
          {next && (
            <button type="button" autoFocus onClick={onNext} className={primary}>
              <SkipForward className="w-[1.1em] h-[1.1em] fill-current" /> Next: {next.detail || next.title}
            </button>
          )}
          <button type="button" autoFocus={!next} onClick={onBack} className={next ? quiet : primary}>
            <ArrowLeft className="w-[1.1em] h-[1.1em]" /> Back to {backTo}
          </button>
          <button type="button" onClick={onReplay} className={quiet}>
            <RotateCcw className="w-[1.1em] h-[1.1em]" /> Watch again
          </button>
          {onSurprise && (
            <button type="button" onClick={onSurprise} className={quiet}>
              <Dices className="w-[1.1em] h-[1.1em]" /> Surprise me again
            </button>
          )}
        </section>
      </div>
    );
  }
  return (
    <div
      data-cinema-bar
      style={{ fontSize }}
      className={`${position} top-[2.2em] left-1/2 -translate-x-1/2 z-[10000] max-w-[96%] w-max flex items-center gap-[0.8em] p-[0.4em] pr-[1.2em] rounded-full bg-black/80 border border-zinc-600/70 shadow-xl transition-opacity duration-300 ${
        isAwake ? "opacity-100" : "opacity-0 pointer-events-none"
      }`}
    >
      <button type="button" onClick={onBack} className={primary} title="Your place is remembered (Backspace)">
        <ArrowLeft className="w-[1.1em] h-[1.1em]" /> Back to {backTo}
      </button>
      {name}
      {next && (
        <button type="button" onClick={onNext} className={quiet} title={[next.title, next.detail].join(", ")}>
          <SkipForward className="w-[1.1em] h-[1.1em] fill-current" /> {isTrip ? "Next" : "Next episode"}
        </button>
      )}
      {onSurprise && (
        <button type="button" onClick={onSurprise} className={quiet} title="Plays something else you haven't watched yet">
          <Dices className="w-[1.1em] h-[1.1em]" /> Surprise me again
        </button>
      )}
    </div>
  );
};
