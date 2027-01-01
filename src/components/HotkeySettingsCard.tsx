import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Plus, RotateCcw, X } from "lucide-react";
import {
  HINT_SNOOZES,
  HOTKEY_ACTIONS,
  HintSnoozeId,
  HotkeyActionId,
  MAX_JUMP_SEC,
  addHotkey,
  comboOf,
  hotkeyLabel,
  isReservedCombo,
  removeHotkey,
  resetHotkeys,
  setHotkeyHints,
  setHotkeySeconds,
  setHotkeysEnabled,
  snoozeHotkeyHints,
  useHotkeySettings,
} from "../hotkeys";
import { KeyCap } from "./HotkeyHints";

const buttonClass =
  "text-xs font-mono text-zinc-400 hover:text-zinc-200 bg-zinc-950 border border-zinc-800 hover:border-zinc-700 px-3 py-1.5 rounded-xl transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap";

const SecondsInput: React.FC<{ id: HotkeyActionId; label: string; seconds: number }> = ({ id, label, seconds }) => {
  // Its own text, so that the box can be emptied while typing
  const [text, setText] = useState(String(seconds));
  useEffect(() => setText(String(seconds)), [seconds]);
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
      <input
        type="number"
        aria-label={`${label}, seconds`}
        min={0.5}
        max={MAX_JUMP_SEC}
        step={1}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setHotkeySeconds(id, Number(e.target.value));
        }}
        onBlur={() => setText(String(seconds))}
        className="w-20 bg-zinc-950 border border-zinc-700 focus:border-blue-500 rounded-lg px-2 py-1 text-xs font-mono text-zinc-100 outline-none"
      />
      <span>seconds</span>
    </label>
  );
};

export const HotkeySettingsCard: React.FC = () => {
  const settings = useHotkeySettings();
  const [recording, setRecording] = useState<HotkeyActionId | null>(null);
  const [message, setMessage] = useState<{ id: HotkeyActionId; text: string } | null>(null);
  const recorderRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!recording) return;
    recorderRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        setRecording(null);
        return;
      }
      const combo = comboOf(e);
      if (!combo) return;
      if (isReservedCombo(combo)) {
        setMessage({ id: recording, text: `${combo} is used by the app itself. Pick another key.` });
        return;
      }
      const taken = addHotkey(recording, combo);
      setMessage(taken ? { id: recording, text: `${combo} was taken from "${hotkeyLabel(taken.id, "player")}".` } : null);
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording]);

  const isSnoozed = settings.hintsSnoozedUntil > Date.now();
  const hintsValue = !settings.hints ? "off" : isSnoozed ? "snoozed" : "on";

  return (
    <div className="space-y-6">
      <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Hints Box</h3>
            <p className="text-xs text-zinc-500 mt-1">
              Lists the hot keys each time you use one, and lights up the one you pressed.
            </p>
          </div>
          <select
            aria-label="Hints box"
            value={hintsValue}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "on" || v === "off") setHotkeyHints(v === "on");
              else if (v !== "snoozed") {
                setHotkeyHints(true);
                snoozeHotkeyHints(v as HintSnoozeId);
              }
            }}
            className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs text-zinc-100 cursor-pointer outline-none"
          >
            <option value="on">Show</option>
            {isSnoozed && settings.hints && (
              <option value="snoozed">Snoozed until {new Date(settings.hintsSnoozedUntil).toLocaleString()}</option>
            )}
            {HINT_SNOOZES.map((s) => (
              <option key={s.id} value={s.id}>
                Snooze {s.label}
              </option>
            ))}
            <option value="off">Never show</option>
          </select>
        </div>
      </div>

      <div className="bg-zinc-900/40 p-5 rounded-2xl border border-zinc-800/80 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-blue-400" />
              <span>Keys</span>
            </h3>
            <p className="text-xs text-zinc-500 mt-1">
              For the player, and for the Memory Show where noted. Jumps can be any length up to an hour.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => setHotkeysEnabled(e.target.checked)}
                className="accent-blue-500"
              />
              <span>Hot keys on</span>
            </label>
            <button type="button" onClick={resetHotkeys} className={buttonClass}>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Keys and Times</span>
            </button>
          </div>
        </div>

        <div className={`divide-y divide-zinc-800/60 ${settings.enabled ? "" : "opacity-50"}`}>
          {HOTKEY_ACTIONS.map((a) => {
            const label = hotkeyLabel(a.id, "player", settings);
            const inShow = a.showLabel ? hotkeyLabel(a.id, "show", settings) : null;
            const isRecording = recording === a.id;
            return (
              <div key={a.id} data-hotkey-row={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
                <div className="w-64 max-w-full">
                  <div className="text-xs font-medium text-zinc-200">{a.seconds ? a.label : label}</div>
                  {inShow && (
                    <div className="text-[11px] text-zinc-500">
                      Memory Show: {inShow === label ? "same" : inShow.toLowerCase()}
                    </div>
                  )}
                </div>
                <div className="w-44">
                  {a.seconds && (
                    <SecondsInput id={a.id} label={a.label} seconds={settings.seconds[a.id] ?? a.seconds} />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[200px]">
                  {settings.keys[a.id].map((k) => (
                    <span key={k} className="inline-flex items-center gap-0.5">
                      <KeyCap combo={k} />
                      <button
                        type="button"
                        onClick={() => {
                          removeHotkey(a.id, k);
                          setMessage(null);
                        }}
                        className="p-0.5 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                        title={`Remove ${k}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <button
                    ref={isRecording ? recorderRef : undefined}
                    type="button"
                    onClick={() => {
                      setMessage(null);
                      setRecording(isRecording ? null : a.id);
                    }}
                    onBlur={() => setRecording((cur) => (cur === a.id ? null : cur))}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] cursor-pointer transition-colors ${
                      isRecording
                        ? "bg-blue-600/30 border-blue-400 text-blue-100 animate-pulse"
                        : "bg-zinc-950 border-zinc-800 hover:border-zinc-600 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {!isRecording && <Plus className="w-3 h-3" />}
                    <span>{isRecording ? "Press a key (Esc to cancel)" : "Add key"}</span>
                  </button>
                  {message?.id === a.id && <span className="text-[11px] text-amber-300">{message.text}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
