import React, { useEffect, useState } from "react";
import {
  RotateCcw,
  Sparkles,
  Shuffle,
  Layers,
  ListOrdered,
  Timer,
} from "lucide-react";
import {
  DEFAULT_MAP_ANIMATE_SETTINGS,
  MapAnimateMode,
  MapAnimateSettings,
  formatDurationInputSec,
  parseDurationToSec,
  resetMapAnimateSettings,
  saveMapAnimateSettings,
  useMapAnimateSettings,
} from "./mapAnimateSettings";

interface MapAnimateSettingsPanelProps {
  compact?: boolean;
  className?: string;
}

const DurationInputBox: React.FC<{
  valueSec: number;
  minSec: number;
  maxSec?: number;
  onCommit: (nextSec: number) => void;
  presets: Array<{ label: string; sec: number }>;
  accentClass?: string;
}> = ({
  valueSec,
  minSec,
  maxSec = 86400,
  onCommit,
  presets,
  accentClass = "focus:border-amber-400",
}) => {
  const [draft, setDraft] = useState(() => formatDurationInputSec(valueSec));
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setDraft(formatDurationInputSec(valueSec));
    setInvalid(false);
  }, [valueSec]);

  const tryCommit = (raw: string) => {
    const parsed = parseDurationToSec(raw, minSec, maxSec);
    if (parsed !== null) {
      setInvalid(false);
      onCommit(parsed);
      setDraft(formatDurationInputSec(parsed));
    } else {
      setInvalid(true);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(e) => {
            const val = e.target.value;
            setDraft(val);
            const liveParsed = parseDurationToSec(val, minSec, maxSec);
            setInvalid(val.trim().length > 0 && liveParsed === null);
          }}
          onBlur={() => {
            const parsed = parseDurationToSec(draft, minSec, maxSec);
            if (parsed !== null) {
              tryCommit(draft);
            } else {
              setInvalid(false);
              setDraft(formatDurationInputSec(valueSec));
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              tryCommit(draft);
            } else if (e.key === "Escape") {
              setInvalid(false);
              setDraft(formatDurationInputSec(valueSec));
              (e.target as HTMLInputElement).blur();
            }
          }}
          placeholder="e.g. 0.1, 1.5, 5m30s, 10m"
          className={`w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border text-[11.5px] font-mono text-zinc-100 outline-none transition-colors ${
            invalid
              ? "border-red-500/80 text-red-200"
              : `border-zinc-700/90 ${accentClass}`
          }`}
        />
      </div>
      <div className="flex flex-wrap gap-1">
        {presets.map((p) => {
          const active = Math.abs(valueSec - p.sec) < 0.0005;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setInvalid(false);
                onCommit(p.sec);
              }}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors border ${
                active
                  ? "bg-amber-500/25 border-amber-400/70 text-amber-100"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const MapAnimateSettingsPanel: React.FC<MapAnimateSettingsPanelProps> = ({
  compact = false,
  className = "",
}) => {
  const s: MapAnimateSettings = useMapAnimateSettings();
  const [countDraft, setCountDraft] = useState(String(s.randomReplaceCount));

  useEffect(() => {
    setCountDraft(String(s.randomReplaceCount));
  }, [s.randomReplaceCount]);

  const update = (patch: Partial<MapAnimateSettings>) => {
    saveMapAnimateSettings(patch);
  };

  const commitRandomCount = (raw: string) => {
    const n = Math.round(Number(raw));
    if (Number.isFinite(n) && n >= 1) {
      const clamped = Math.min(999, Math.max(1, n));
      update({ randomReplaceCount: clamped });
      setCountDraft(String(clamped));
    } else {
      setCountDraft(String(s.randomReplaceCount));
    }
  };

  const modeCards: Array<{
    id: MapAnimateMode;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      id: "sequential",
      label: "Sequential",
      desc: "Updates one expanded picture at a time in reading order.",
      icon: <ListOrdered className="w-3.5 h-3.5 text-amber-400 shrink-0" />,
    },
    {
      id: "random",
      label: "Random",
      desc: "Randomly swaps N pictures at a time in the expanded view.",
      icon: <Shuffle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />,
    },
    {
      id: "all",
      label: "All",
      desc: "Swaps every expanded thumbnail at once to the next page.",
      icon: <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
    },
  ];

  return (
    <div className={`space-y-2.5 ${compact ? "text-[11px]" : "text-xs"} ${className}`}>
      {/* Auto-animate toggle for Expanded Thumbnails */}
      <label className="flex items-center justify-between gap-3 bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-2.5 cursor-pointer hover:border-zinc-700 transition-colors">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Auto-Animate Expanded Thumbnails</span>
          </div>
          <p className="text-[10.5px] text-zinc-500 mt-0.5 leading-snug">
            When a thumbnail group is expanded, automatically swap cards through the remaining items using the style and timing below (hovering any card pauses).
          </p>
        </div>
        <input
          type="checkbox"
          checked={s.enabled}
          onChange={(e) => update({ enabled: e.target.checked })}
          className="accent-amber-500 w-4 h-4 shrink-0 cursor-pointer"
        />
      </label>

      {/* Mode selector strip + time format hint */}
      <div className={`flex flex-wrap items-center justify-between gap-2 bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-2 transition-opacity ${s.enabled ? "" : "opacity-60"}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-zinc-300 mr-1 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Expanded Animation Style:
          </span>
          {modeCards.map((m) => {
            const active = s.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => update({ mode: m.id })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors border ${
                  active
                    ? "bg-amber-500/25 border-amber-400/75 text-amber-100 shadow-sm"
                    : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700"
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
        <span className="text-[10px] font-mono text-zinc-500">
          Enter seconds (0.001, 1.5, 9999) or durations (5m30s, 10m, 60m)
        </span>
      </div>

      {/* Wide 3-Column Layout: Sequential | Random | All */}
      <div className={`grid grid-cols-1 md:grid-cols-3 gap-2.5 items-stretch transition-opacity ${s.enabled ? "" : "opacity-60"}`}>
        {/* Column 1: Sequential */}
        <div
          onClick={() => {
            if (s.mode !== "sequential") update({ mode: "sequential" });
          }}
          className={`bg-zinc-950/85 rounded-xl px-3 py-2.5 border flex flex-col justify-between gap-2 transition-colors ${
            s.mode === "sequential"
              ? "border-amber-400/75 ring-1 ring-amber-400/25"
              : "border-zinc-800 opacity-80 hover:opacity-100"
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <ListOrdered className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Sequential Timing</span>
              </div>
              {s.mode === "sequential" && (
                <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/40">
                  ACTIVE
                </span>
              )}
            </div>
            <p className="text-[10.5px] text-zinc-500 leading-snug">
              Delay between each single-thumbnail update in book-reading order (default 0.1s).
            </p>
          </div>

          <div className="space-y-1 pt-1 border-t border-zinc-800/70">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-zinc-400 flex items-center gap-1">
                <Timer className="w-3 h-3 text-amber-400" />
                Step Delay
              </span>
              <span className="text-amber-300 font-semibold">
                {formatDurationInputSec(s.sequentialIntervalSec)}
              </span>
            </div>
            <DurationInputBox
              valueSec={s.sequentialIntervalSec}
              minSec={0.001}
              onCommit={(sec) => update({ sequentialIntervalSec: sec, mode: "sequential" })}
              presets={[
                { label: "0.01s", sec: 0.01 },
                { label: "0.1s", sec: 0.1 },
                { label: "0.5s", sec: 0.5 },
                { label: "1.5s", sec: 1.5 },
                { label: "5s", sec: 5 },
              ]}
            />
          </div>
        </div>

        {/* Column 2: Random */}
        <div
          onClick={() => {
            if (s.mode !== "random") update({ mode: "random" });
          }}
          className={`bg-zinc-950/85 rounded-xl px-3 py-2.5 border flex flex-col justify-between gap-2 transition-colors ${
            s.mode === "random"
              ? "border-cyan-400/75 ring-1 ring-cyan-400/25"
              : "border-zinc-800 opacity-80 hover:opacity-100"
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <Shuffle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Random Updates</span>
              </div>
              {s.mode === "random" && (
                <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/40">
                  ACTIVE
                </span>
              )}
            </div>
            <p className="text-[10.5px] text-zinc-500 leading-snug">
              Picks random expanded slots every interval and updates that many pictures at once.
            </p>
          </div>

          <div className="space-y-2 pt-1 border-t border-zinc-800/70">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-mono">
                <span className="text-zinc-400 flex items-center gap-1">
                  <Timer className="w-3 h-3 text-cyan-400" />
                  Random Timing
                </span>
                <span className="text-cyan-300 font-semibold">
                  {formatDurationInputSec(s.randomIntervalSec)}
                </span>
              </div>
              <DurationInputBox
                valueSec={s.randomIntervalSec}
                minSec={0.001}
                onCommit={(sec) => update({ randomIntervalSec: sec, mode: "random" })}
                accentClass="focus:border-cyan-400"
                presets={[
                  { label: "0.1s", sec: 0.1 },
                  { label: "0.5s", sec: 0.5 },
                  { label: "1.5s", sec: 1.5 },
                  { label: "5s", sec: 5 },
                ]}
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
              <span className="text-[10.5px] text-zinc-400 font-mono">
                Pics per update:
              </span>
              <input
                type="number"
                min={1}
                max={999}
                step={1}
                value={countDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setCountDraft(val);
                  const n = Math.round(Number(val));
                  if (Number.isFinite(n) && n >= 1) {
                    update({ randomReplaceCount: Math.min(999, n), mode: "random" });
                  }
                }}
                onBlur={() => commitRandomCount(countDraft)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitRandomCount(countDraft);
                  }
                }}
                className="w-20 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700/90 focus:border-cyan-400 text-[11.5px] font-mono text-cyan-200 text-right outline-none"
              />
            </div>
          </div>
        </div>

        {/* Column 3: All + Reset */}
        <div
          onClick={() => {
            if (s.mode !== "all") update({ mode: "all" });
          }}
          className={`bg-zinc-950/85 rounded-xl px-3 py-2.5 border flex flex-col justify-between gap-2 transition-colors ${
            s.mode === "all"
              ? "border-emerald-400/75 ring-1 ring-emerald-400/25"
              : "border-zinc-800 opacity-80 hover:opacity-100"
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>All Thumbnails At Once</span>
              </div>
              {s.mode === "all" && (
                <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                  ACTIVE
                </span>
              )}
            </div>
            <p className="text-[10.5px] text-zinc-500 leading-snug">
              Replaces every visible expanded thumbnail with the next batch after each interval (0.01s–9999s, 5m30s, 10m, 60m).
            </p>
          </div>

          <div className="space-y-2 pt-1 border-t border-zinc-800/70">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-mono">
                <span className="text-zinc-400 flex items-center gap-1">
                  <Timer className="w-3 h-3 text-emerald-400" />
                  Batch Interval
                </span>
                <span className="text-emerald-300 font-semibold">
                  {formatDurationInputSec(s.allIntervalSec)}
                </span>
              </div>
              <DurationInputBox
                valueSec={s.allIntervalSec}
                minSec={0.01}
                onCommit={(sec) => update({ allIntervalSec: sec, mode: "all" })}
                accentClass="focus:border-emerald-400"
                presets={[
                  { label: "0.5s", sec: 0.5 },
                  { label: "5s", sec: 5 },
                  { label: "30s", sec: 30 },
                  { label: "5m30s", sec: 330 },
                  { label: "10m", sec: 600 },
                  { label: "60m", sec: 3600 },
                ]}
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800/70">
              <span className="text-[10px] font-mono text-zinc-500">
                Def: {formatDurationInputSec(DEFAULT_MAP_ANIMATE_SETTINGS.allIntervalSec)}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  resetMapAnimateSettings();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-[10.5px] font-medium text-zinc-300 hover:text-white cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Defaults</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
