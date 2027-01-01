import React from "react";
import { MoveVertical, RotateCcw } from "lucide-react";
import { changeCinemaScroll, DEFAULT_CINEMA_SCROLL, useCinemaScroll, type CinemaScrollSettings } from "./cinemaScroll";

const SLIDERS: {
  key: keyof CinemaScrollSettings;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
}[] = [
  { key: "topSpeed", label: "Top Speed", hint: "How fast it scrolls in the end.", min: 0.1, max: 4, step: 0.05, format: (v) => `${v.toFixed(2)} screens per second` },
  { key: "speedUpSec", label: "Time to Top Speed", hint: "From standing still to the top speed.", min: 0, max: 20, step: 0.5, format: (v) => `${v.toFixed(1)} s` },
  { key: "softness", label: "Gentle Start", hint: "Higher stays slow for longer at first.", min: 1, max: 4, step: 0.1, format: (v) => (v === 1 ? "Even" : v.toFixed(1)) },
  { key: "pageSec", label: "Page Turn Time", hint: "How long a click takes to jump a page.", min: 0, max: 2, step: 0.05, format: (v) => `${v.toFixed(2)} s` },
  { key: "restSec", label: "Pause After a Page", hint: "The new page stands still this long, then it speeds up again.", min: 0, max: 10, step: 0.1, format: (v) => `${v.toFixed(1)} s` },
];

/** "Cinema Scrolling Adjustments" in Settings. */
export const CinemaScrollCard: React.FC = () => {
  const settings = useCinemaScroll();
  return (
    <div data-font-group="settings_appearance_cards" className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4 font-group-hover-highlight">
      <div className="flex justify-between items-start flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
            <MoveVertical className="w-4 h-4 text-emerald-400" />
            <span>Cinema Scrolling Adjustments</span>
          </h3>
          <p className="text-xs text-zinc-400 mt-1">
            For the scroll arrows in Cinema, up and down as well as left and right. Changes work right away.
          </p>
        </div>
        <button
          type="button"
          onClick={() => changeCinemaScroll(DEFAULT_CINEMA_SCROLL)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Defaults</span>
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {SLIDERS.map(({ key, label, hint, min, max, step, format }) => (
          <label key={key} className="block p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1.5">
            <span className="flex items-center justify-between text-xs text-zinc-300">
              <span className="font-semibold">{label}</span>
              <span className="font-mono text-emerald-300">{format(settings[key])}</span>
            </span>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={settings[key]}
              onChange={(e) => changeCinemaScroll({ [key]: Number(e.target.value) })}
              className="w-full accent-emerald-500 cursor-pointer"
            />
            <span className="block text-[11px] text-zinc-500">{hint}</span>
          </label>
        ))}
      </div>
    </div>
  );
};
