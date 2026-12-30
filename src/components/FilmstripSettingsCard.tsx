import React from "react";
import { Film, RotateCcw } from "lucide-react";
import {
  DEFAULT_FILMSTRIP_SETTINGS,
  FilmstripEngine,
  FilmstripPriority,
  getFilmstripAutoTune,
  saveFilmstripSettings,
  useFilmstripSettings,
} from "../filmstripSettings";

const PRIORITIES: { id: FilmstripPriority; title: string; desc: string }[] = [
  { id: "aggressive", title: "Aggressive", desc: "Builds as fast as it can. May affect video playback." },
  { id: "balanced", title: "Balanced", desc: "Builds steadily and waits when playback gets choppy." },
  { id: "passive", title: "Passive", desc: "Builds slowly, and only when playback has plenty of room." },
  { id: "off", title: "Off While Playing", desc: "Builds filmstrips only when the video is paused." },
];

const ENGINES: { id: FilmstripEngine; title: string; desc: string }[] = [
  { id: "auto", title: "Automatic", desc: "CPU while a video plays, CPU and GPU together while paused." },
  { id: "cpu", title: "Always CPU", desc: "Keeps the graphics card free for playback." },
  { id: "gpu", title: "Always GPU", desc: "Uses the built-in video player, as before." },
];

const choiceClass = (active: boolean) =>
  `p-3 rounded-xl border text-left transition-all cursor-pointer ${
    active
      ? "bg-blue-950/35 border-blue-500/70 text-white"
      : "bg-zinc-950/80 border-zinc-800 text-zinc-300 hover:border-zinc-700"
  }`;

const NumberSetting: React.FC<{
  label: string;
  desc: string;
  unit: string;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
}> = ({ label, desc, unit, max, step = 1, value, onChange }) => (
  <label className="p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 flex flex-col justify-between gap-3">
    <span>
      <span className="text-sm font-medium text-zinc-200 block">{label}</span>
      <span className="text-xs text-zinc-500 mt-1 block">{desc}</span>
    </span>
    <span className="flex items-center gap-3">
      <input
        type="range"
        aria-label={label}
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="flex-1 min-w-0 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
      />
      <span className="text-xs text-blue-400 font-mono font-bold whitespace-nowrap">
        {value} {unit}
      </span>
    </span>
  </label>
);

export const FilmstripSettingsCard: React.FC = () => {
  const settings = useFilmstripSettings();
  const tuned = getFilmstripAutoTune();
  const priority = settings.autoTune ? tuned.priority : settings.priority;
  const tunedTitle = PRIORITIES.find((p) => p.id === tuned.priority)?.title;

  return (
    <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-zinc-800/80 pb-4">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <Film className="w-4 h-4 text-blue-400" />
            <span>Filmstrip Creation</span>
          </h3>
          <p className="text-xs text-zinc-500 mt-1">
            How filmstrip thumbnails of the current and upcoming videos are made while you watch.
          </p>
        </div>
        <button
          type="button"
          onClick={() => saveFilmstripSettings(DEFAULT_FILMSTRIP_SETTINGS)}
          className="self-start text-xs font-mono text-zinc-400 hover:text-zinc-200 bg-zinc-950 border border-zinc-800 hover:border-zinc-700 px-3 py-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Filmstrip Defaults</span>
        </button>
      </div>

      <label className="flex items-center justify-between gap-4 p-4 bg-zinc-950/60 rounded-xl border border-zinc-800/80 cursor-pointer hover:border-zinc-700 transition-colors">
        <span>
          <span className="text-sm font-medium text-zinc-200 block">Auto Tune</span>
          <span className="text-xs text-zinc-500 mt-0.5 block">
            Picks the priority for this computer: {tunedTitle} ({tuned.cores} processor threads, {tuned.gpuName}).
            Choosing a priority yourself turns this off.
          </span>
        </span>
        <input
          type="checkbox"
          checked={settings.autoTune}
          onChange={(e) => saveFilmstripSettings({ autoTune: e.target.checked, priority })}
          className="form-checkbox bg-zinc-900 border-zinc-700 text-blue-500 rounded w-4 h-4 shrink-0 cursor-pointer"
        />
      </label>

      <div className="space-y-2">
        <span className="text-xs font-semibold text-zinc-300 block">Filmstrip Creation Priority</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {PRIORITIES.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={priority === p.id}
              onClick={() => saveFilmstripSettings({ autoTune: false, priority: p.id })}
              className={choiceClass(priority === p.id)}
            >
              <span className="text-xs font-semibold block">{p.title}</span>
              <span className="text-[11px] text-zinc-400 mt-1 leading-snug block">{p.desc}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <NumberSetting
          label="Start Delay"
          desc="How long a video plays before its filmstrip starts."
          unit="sec"
          max={30}
          step={0.5}
          value={settings.startDelaySec}
          onChange={(startDelaySec) => saveFilmstripSettings({ startDelaySec })}
        />
        <NumberSetting
          label="Playback Buffer"
          desc="Upcoming filmstrips to keep ready while playing."
          unit="ahead"
          max={10}
          value={settings.playbackBuffer}
          onChange={(playbackBuffer) => saveFilmstripSettings({ playbackBuffer })}
        />
        <NumberSetting
          label="Idle Buffer"
          desc={`Extra filmstrips to build while paused, ${settings.playbackBuffer + settings.idleBuffer} ahead in total.`}
          unit="more"
          max={30}
          value={settings.idleBuffer}
          onChange={(idleBuffer) => saveFilmstripSettings({ idleBuffer })}
        />
      </div>

      <div className="space-y-2">
        <span className="text-xs font-semibold text-zinc-300 block">Build Filmstrips With</span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {ENGINES.map((e) => (
            <button
              key={e.id}
              type="button"
              aria-pressed={settings.engine === e.id}
              onClick={() => saveFilmstripSettings({ engine: e.id })}
              className={choiceClass(settings.engine === e.id)}
            >
              <span className="text-xs font-semibold block">{e.title}</span>
              <span className="text-[11px] text-zinc-400 mt-1 leading-snug block">{e.desc}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
