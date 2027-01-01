import { AudioWaveform, Settings } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

/** How long the settings button stays after the mouse has left, so that it can be reached easily. */
const GEAR_STAYS_MS = 1000;

/** Turns the sound processing on or off. Under the mouse, a gear below it opens the EQ settings. */
export const EqButton: React.FC<{ isOn: boolean; onToggle: () => void; onOpenSettings: () => void }> = ({
  isOn,
  onToggle,
  onOpenSettings,
}) => {
  const [isGearShown, setIsGearShown] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const keepGear = () => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = null;
    setIsGearShown(true);
  };
  const hideGearSoon = () => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setIsGearShown(false), GEAR_STAYS_MS);
  };
  useEffect(
    () => () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    },
    [],
  );

  return (
    <div className="relative shrink-0" onMouseEnter={keepGear} onMouseLeave={hideGearSoon}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className={`relative flex items-center gap-1 px-2 h-[26px] rounded-lg border text-[10px] font-mono font-semibold transition-colors shrink-0 cursor-pointer ${
          isOn
            ? "bg-cyan-950/70 border-cyan-500/75 text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.22)]"
            : "bg-zinc-950/80 border-zinc-800/60 text-zinc-400 hover:text-white hover:border-zinc-700"
        }`}
        title={
          isOn
            ? "KinetiField EQ / 3D / 8D is ON, click to turn OFF (the gear below opens the settings)"
            : "Turn on KinetiField EQ and 3D/8D Audio (the waveform window stays as it is)"
        }
      >
        <AudioWaveform className="w-3.5 h-3.5" />
        <span>EQ</span>
        {isOn && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_5px_#22d3ee]" />}
      </button>
      {isGearShown && (
        // The padding closes the gap to the button, so the mouse never leaves on its way down
        <div className="absolute top-full left-1/2 -translate-x-1/2 pt-1 z-50">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenSettings();
            }}
            className="flex items-center justify-center w-8 h-8 rounded-full border border-cyan-500/75 bg-zinc-950 text-cyan-200 hover:bg-cyan-900 hover:text-white shadow-[0_4px_14px_rgba(0,0,0,0.7)] transition-colors cursor-pointer"
            title="Open Sound and EQ settings"
            aria-label="Open Sound and EQ settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
