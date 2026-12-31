import React, { useEffect, useState } from "react";
import { Check, Film, MapPin, Palmtree, Play } from "lucide-react";
import type { AlbumReading } from "./readAlbum";

const timeLeft = (seconds: number) =>
  seconds < 60 ? "less than a minute left" : `about ${Math.ceil(seconds / 60)} min left`;

/** The screen while the whole album is loaded, large enough to read from a couch. */
export const CinemaLoading: React.FC<{
  albumName: string;
  /** null while the list of files itself is still being loaded. */
  reading: AlbumReading | null;
  filesSoFar: number;
  photoCount: number;
  videoCount: number;
  onContinue: () => void;
  buttonClass: string;
}> = ({ albumName, reading, filesSoFar, photoCount, videoCount, onContinue, buttonClass }) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const step = !reading ? 0 : reading.isFinished ? 2 : 1;
  const share = reading && reading.total > 0 ? reading.done / reading.total : 0;
  const percent = reading?.isFinished ? 100 : Math.min(99, Math.floor(share * 100));
  const passed = reading ? (now - reading.startedAt) / 1000 : 0;
  const steps = [
    { label: "Loading the files", icon: Film },
    { label: "Reading dates and places", icon: MapPin },
    { label: "Finding the vacations", icon: Palmtree },
  ];
  return (
    <div data-cinema-loading className="min-h-full flex flex-col items-center justify-center gap-[1.4em] py-[2em] text-center">
      <div>
        <p className="text-zinc-400">Loading the entire album to Cinema</p>
        <h2 className="text-[2.3em] leading-tight font-bold text-white">{albumName}</h2>
      </div>
      <div className="text-[4.5em] leading-none font-bold tabular-nums text-white">{reading ? `${percent}%` : "…"}</div>
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-[1em] w-[44em] max-w-[88%] rounded-full bg-zinc-800 border border-zinc-700 overflow-hidden"
      >
        <span
          className={`block h-full rounded-full bg-gradient-to-r from-blue-500 to-fuchsia-500 transition-[width] duration-150 ${reading ? "" : "animate-pulse"}`}
          style={{ width: `${Math.max(2, percent)}%` }}
        />
      </div>
      <p className="text-[1.4em] tabular-nums text-zinc-100" data-cinema-count>
        {reading
          ? `${reading.done.toLocaleString()} of ${reading.total.toLocaleString()} files`
          : `${filesSoFar.toLocaleString()} files so far`}
      </p>
      <p className="text-zinc-400 tabular-nums">
        {[
          `${videoCount.toLocaleString()} videos`,
          photoCount > 0 && `${photoCount.toLocaleString()} photos`,
          reading && `${reading.located.toLocaleString()} with a place`,
          step === 1 && passed > 4 && share > 0.02 && timeLeft((passed / share) * (1 - share)),
        ].filter(Boolean).join(" · ")}
      </p>
      <ol className="flex flex-wrap justify-center gap-[1.6em]">
        {steps.map(({ label, icon: Icon }, i) => (
          <li key={label} className={`flex items-center gap-[0.5em] ${i === step ? "text-white font-semibold" : i < step ? "text-emerald-300" : "text-zinc-500"}`}>
            {i < step ? <Check className="w-[1.2em] h-[1.2em]" /> : <Icon className={`w-[1.2em] h-[1.2em] ${i === step ? "animate-pulse" : ""}`} />}
            {label}
          </li>
        ))}
      </ol>
      {reading && !reading.isFinished && (
        <button type="button" data-nav data-nav-first autoFocus onClick={onContinue} className={`${buttonClass} text-[1.15em]`}>
          <Play className="w-[1.15em] h-[1.15em] fill-current" /> Start now, load the rest in the background
        </button>
      )}
    </div>
  );
};
