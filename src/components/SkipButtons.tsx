import React from "react";
import { StepBack } from "lucide-react";

export const SKIP_STEPS_SEC = [10, 30, 60] as const;

export const skipLabel = (seconds: number) =>
  `${seconds < 0 ? "-" : "+"}${Math.abs(seconds) % 60 === 0 ? `${Math.abs(seconds) / 60}m` : `${Math.abs(seconds)}s`}`;

export const skipTitle = (seconds: number) => {
  const length = Math.abs(seconds) % 60 === 0
    ? `${Math.abs(seconds) / 60} minute${Math.abs(seconds) === 60 ? "" : "s"}`
    : `${Math.abs(seconds)} seconds`;
  return `${seconds < 0 ? "Back" : "Forward"} ${length}`;
};

/** Small buttons to go back and forward by 10 s, 30 s and 1 min, longest jump on the outside. */
export const SkipButtons: React.FC<{ onSkip: (seconds: number) => void }> = ({ onSkip }) => {
  const steps = [...SKIP_STEPS_SEC];
  const button = (seconds: number) => (
    <button
      key={seconds}
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSkip(seconds);
      }}
      className="px-1.5 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[10px] leading-tight font-mono tabular-nums text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap"
      title={skipTitle(seconds)}
    >
      {skipLabel(seconds)}
    </button>
  );
  return (
    <div className="flex items-center justify-center gap-1">
      {[...steps].reverse().map((s) => button(-s))}
      <span className="w-2 shrink-0" aria-hidden="true" />
      {steps.map((s) => button(s))}
    </div>
  );
};

/** Memory Show: back 1 min, 30 s, 10 s or one memory. Sits just left of its pause button. */
export const MemoryShowBackButtons: React.FC<{ onGoBack: (seconds: number) => void }> = ({ onGoBack }) => (
  <div className="flex items-center gap-1">
    {[60, 30, 10].map((s) => (
      <button
        key={s}
        type="button"
        onClick={() => onGoBack(s)}
        className="px-1.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-[10.5px] leading-tight font-mono tabular-nums text-zinc-200 hover:text-white cursor-pointer transition-colors whitespace-nowrap"
        title={`${skipTitle(-s)} in the Memory Show`}
      >
        {skipLabel(-s)}
      </button>
    ))}
    <button
      type="button"
      onClick={() => onGoBack(0)}
      className="p-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white cursor-pointer transition-colors"
      title="Back one memory"
    >
      <StepBack className="w-3.5 h-3.5" />
    </button>
  </div>
);
