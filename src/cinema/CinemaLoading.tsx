import React from "react";
import { Check, Film, MapPin, Palmtree, Play } from "lucide-react";

const STEPS = [
  { label: "Loading your albums", icon: Film },
  { label: "Getting the places from the map", icon: MapPin },
  { label: "Finding the vacations", icon: Palmtree },
];

/** The screen while all albums are loaded, large enough to read from a couch. */
export const CinemaLoading: React.FC<{
  step: 0 | 1 | 2;
  percent: number;
  albumName: string;
  albumsDone: number;
  albumsTotal: number;
  files: number;
  /** Set once the files are there, and only the places are missing. */
  onContinue?: () => void;
  buttonClass: string;
}> = ({ step, percent, albumName, albumsDone, albumsTotal, files, onContinue, buttonClass }) => (
  <div data-cinema-loading className="min-h-full flex flex-col items-center justify-center gap-[1.4em] py-[2em] text-center">
    <div>
      <p className="text-zinc-400">Loading all your albums to Cinema</p>
      <h2 className="text-[2.3em] leading-tight font-bold text-white">{step === 0 && albumName ? albumName : STEPS[step].label}</h2>
    </div>
    <div className="text-[4.5em] leading-none font-bold tabular-nums text-white">{percent}%</div>
    <div
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-[1em] w-[44em] max-w-[88%] rounded-full bg-zinc-800 border border-zinc-700 overflow-hidden"
    >
      <span
        className="block h-full rounded-full bg-gradient-to-r from-blue-500 to-fuchsia-500 transition-[width] duration-150"
        style={{ width: `${Math.max(2, percent)}%` }}
      />
    </div>
    <p className="text-[1.4em] tabular-nums text-zinc-100" data-cinema-count>
      {albumsDone.toLocaleString()} of {albumsTotal.toLocaleString()} albums · {files.toLocaleString()} files
    </p>
    <ol className="flex flex-wrap justify-center gap-[1.6em]">
      {STEPS.map(({ label, icon: Icon }, i) => (
        <li key={label} className={`flex items-center gap-[0.5em] ${i === step ? "text-white font-semibold" : i < step ? "text-emerald-300" : "text-zinc-500"}`}>
          {i < step ? <Check className="w-[1.2em] h-[1.2em]" /> : <Icon className={`w-[1.2em] h-[1.2em] ${i === step ? "animate-pulse" : ""}`} />}
          {label}
        </li>
      ))}
    </ol>
    {onContinue && (
      <button type="button" data-nav data-nav-first autoFocus onClick={onContinue} className={`${buttonClass} text-[1.15em]`}>
        <Play className="w-[1.15em] h-[1.15em] fill-current" /> Start now, the vacations come in later
      </button>
    )}
  </div>
);
