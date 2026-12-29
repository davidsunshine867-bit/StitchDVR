import React from "react";
import type { MonitorInfo, MultiScreenPreferences } from "../../multiscreen/multiScreenTypes";

/** Picks the display that undocked windows open on. */
export const DisplaySelect: React.FC<{
  prefs: MultiScreenPreferences;
  onUpdatePrefs: (next: MultiScreenPreferences) => void;
  monitors: MonitorInfo[];
}> = ({ prefs, onUpdatePrefs, monitors }) => {
  const value = prefs.openOnDisplay;
  const isMissing = typeof value === "number" && value >= monitors.length;
  return (
    <select
      value={String(value)}
      onChange={(e) => {
        const v = e.target.value;
        onUpdatePrefs({
          ...prefs,
          openOnDisplay: v === "other" || v === "main" ? v : Number(v),
        });
      }}
      className="min-w-0 max-w-[200px] bg-zinc-900 border border-zinc-700 rounded-md px-1.5 py-1 text-[11px] text-zinc-100 cursor-pointer focus:outline-none focus:border-sky-500"
    >
      <option value="other">Other display</option>
      <option value="main">Main window's display</option>
      {monitors.map((m) => (
        <option key={m.index} value={String(m.index)}>
          Display {m.index + 1} ({m.width}x{m.height}){m.isPrimary ? ", primary" : ""}
        </option>
      ))}
      {isMissing && <option value={String(value)}>Display {(value as number) + 1} (not connected)</option>}
    </select>
  );
};
