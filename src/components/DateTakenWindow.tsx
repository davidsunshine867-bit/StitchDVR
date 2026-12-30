import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, Clock, FileCheck2, HardDrive, Layers, Loader2, Move, X } from "lucide-react";
import { VideoFile } from "../types";
import { isTauriDesktop } from "../platformFs";
import { createSlot, moveSlot } from "../multiscreen/panelSlot";
import { surfacePortalTarget } from "../multiscreen/surfaceContext";
import {
  getKeepOriginalBackupSetting,
  writeDateMetadataBatch,
} from "../exiftoolService";
import {
  getEffectiveDateTakenMs,
  updateCachedMediaDetailsDateTaken,
} from "../mediaDetailsCache";

export interface DateTakenChange {
  video: VideoFile;
  timestampMs: number;
}

interface DateTakenWindowProps {
  /** The files that were selected when the window was opened. A later selection changes nothing. */
  videos: VideoFile[];
  /** The main window, or the undocked window to show this in. */
  win: Window;
  /** True while files are being written. */
  isWritingRef: React.MutableRefObject<boolean>;
  onClose: () => void;
  onApply: (changes: DateTakenChange[]) => void;
}

/** Keeps enough of the title bar on screen to grab it. */
const MIN_VISIBLE_PX = 120;

function useMovableWindow(win: Window) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const moveTo = useCallback(
    (x: number, y: number) => {
      const width = ref.current?.offsetWidth ?? 0;
      setPosition({
        x: Math.max(MIN_VISIBLE_PX - width, Math.min(win.innerWidth - MIN_VISIBLE_PX, x)),
        y: Math.max(0, Math.min(win.innerHeight - 50, y)),
      });
    },
    [win],
  );

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    moveTo((win.innerWidth - el.offsetWidth) / 2, (win.innerHeight - el.offsetHeight) / 2);
    const onResize = () => moveTo(el.offsetLeft, el.offsetTop);
    win.addEventListener("resize", onResize);
    return () => win.removeEventListener("resize", onResize);
  }, [win, moveTo]);

  const grabRef = useRef<{ x: number; y: number } | null>(null);
  const handleProps = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button") || !ref.current) return;
      grabRef.current = {
        x: e.clientX - ref.current.offsetLeft,
        y: e.clientY - ref.current.offsetTop,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const grab = grabRef.current;
      if (grab) moveTo(e.clientX - grab.x, e.clientY - grab.y);
    },
    onLostPointerCapture: () => {
      grabRef.current = null;
    },
  };
  return { ref, position, handleProps };
}

type DateChangeMode = "keep" | "year" | "full-date";
type StepUnit = "seconds" | "minutes" | "hours";
type SequenceOrder = "view" | "name" | "original-date";

const NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function formatLocalDateInput(d: Date): string {
  const pad2 = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatReadableDateTime(ts: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return "--";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "--";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad2 = (n: number) => String(n).padStart(2, "0");
  let h = d.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${d.getDate()}-${months[d.getMonth()]}-${d.getFullYear()} ${h}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} ${ampm}`;
}

function clampDayInMonth(year: number, monthIdx: number, day: number): number {
  const lastDay = new Date(year, monthIdx + 1, 0).getDate();
  return Math.max(1, Math.min(lastDay, day));
}

/** Changes the date taken of a set of files. It floats over the app, which stays usable. */
export const DateTakenWindow: React.FC<DateTakenWindowProps> = ({
  videos,
  win,
  isWritingRef,
  onClose,
  onApply,
}) => {
  const [slot] = useState(() => {
    const el = createSlot();
    el.style.display = "contents";
    return el;
  });
  useLayoutEffect(() => moveSlot(slot, surfacePortalTarget(win)), [slot, win]);
  useEffect(() => () => slot.remove(), [slot]);
  const { ref: frameRef, position, handleProps } = useMovableWindow(win);

  const seedMs = useMemo(() => {
    if (!videos || videos.length === 0) return Date.now();
    const first = getEffectiveDateTakenMs(videos[0]);
    return first > 0 ? first : Date.now();
  }, [videos]);

  const seedDate = useMemo(() => new Date(seedMs), [seedMs]);
  const seedHours24 = seedDate.getHours();
  const seedHour12 = seedHours24 % 12 || 12;
  const seedAmPm: "AM" | "PM" = seedHours24 >= 12 ? "PM" : "AM";

  const [dateMode, setDateMode] = useState<DateChangeMode>("year");
  const [targetYear, setTargetYear] = useState<string>(() => String(seedDate.getFullYear()));
  const [targetFullDate, setTargetFullDate] = useState<string>(() => formatLocalDateInput(seedDate));

  const [changeTimeEnabled, setChangeTimeEnabled] = useState<boolean>(false);
  const [hour12, setHour12] = useState<number>(seedHour12);
  const [minute, setMinute] = useState<number>(seedDate.getMinutes());
  const [second, setSecond] = useState<number>(seedDate.getSeconds());
  const [ampm, setAmpm] = useState<"AM" | "PM">(seedAmPm);

  const [enableTimeSpacing, setEnableTimeSpacing] = useState<boolean>(true);
  const [stepAmount, setStepAmount] = useState<number>(1);
  const [stepUnit, setStepUnit] = useState<StepUnit>("minutes");
  const [sequenceOrder, setSequenceOrder] = useState<SequenceOrder>("view");

  const [keepOriginalBackup, setKeepOriginalBackup] = useState<boolean>(() =>
    getKeepOriginalBackupSetting(),
  );
  const [isSavingToDisk, setIsSavingToDisk] = useState(false);
  const [writeProgress, setWriteProgress] = useState<{ done: number; total: number } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const orderedVideos = useMemo(() => {
    const arr = [...videos];
    if (sequenceOrder === "name") {
      arr.sort((a, b) => NAME_COLLATOR.compare(a.name, b.name));
    } else if (sequenceOrder === "original-date") {
      arr.sort((a, b) => getEffectiveDateTakenMs(a) - getEffectiveDateTakenMs(b));
    }
    return arr;
  }, [videos, sequenceOrder]);

  const stepMs = useMemo(() => {
    if (!changeTimeEnabled || !enableTimeSpacing) return 0;
    const raw = Math.max(0, Number(stepAmount) || 0);
    if (raw === 0) return 0;
    if (stepUnit === "seconds") return raw * 1000;
    if (stepUnit === "minutes") return raw * 60 * 1000;
    return raw * 3600 * 1000;
  }, [changeTimeEnabled, enableTimeSpacing, stepAmount, stepUnit]);

  const computedItems = useMemo(() => {
    const parsedYear = parseInt(targetYear, 10);
    const validYear = Number.isFinite(parsedYear) && parsedYear >= 1900 && parsedYear <= 2200;
    const fullParts = targetFullDate.split("-").map((p) => parseInt(p, 10));
    const validFull =
      fullParts.length === 3 &&
      fullParts.every((n) => Number.isFinite(n)) &&
      fullParts[0] >= 1900 &&
      fullParts[0] <= 2200;

    const h24 = ampm === "PM" ? (hour12 === 12 ? 12 : hour12 + 12) : hour12 === 12 ? 0 : hour12;

    return orderedVideos.map((v, idx) => {
      const origMs = getEffectiveDateTakenMs(v) || v.startTime || Date.now();
      const d = new Date(origMs);

      let yr = d.getFullYear();
      let mo = d.getMonth();
      let day = d.getDate();

      if (dateMode === "year" && validYear) {
        yr = parsedYear;
        day = clampDayInMonth(yr, mo, day);
      } else if (dateMode === "full-date" && validFull) {
        yr = fullParts[0];
        mo = Math.max(0, Math.min(11, fullParts[1] - 1));
        day = clampDayInMonth(yr, mo, fullParts[2]);
      }

      let hr = d.getHours();
      let min = d.getMinutes();
      let sec = d.getSeconds();
      const msPart = d.getMilliseconds();

      if (changeTimeEnabled) {
        hr = h24;
        min = Math.max(0, Math.min(59, minute));
        sec = Math.max(0, Math.min(59, second));
      }

      let nextMs = new Date(yr, mo, day, hr, min, sec, msPart).getTime();
      if (changeTimeEnabled && stepMs > 0) {
        nextMs += idx * stepMs;
      }

      return {
        video: v,
        origMs,
        nextMs,
      };
    });
  }, [
    orderedVideos,
    dateMode,
    targetYear,
    targetFullDate,
    changeTimeEnabled,
    hour12,
    minute,
    second,
    ampm,
    stepMs,
  ]);

  const hasAnyChangeEnabled = dateMode !== "keep" || changeTimeEnabled;

  const applyLocally = () => {
    computedItems.forEach(({ video, nextMs }) => updateCachedMediaDetailsDateTaken(video, nextMs));
    onApply(computedItems.map(({ video, nextMs }) => ({ video, timestampMs: nextMs })));
  };

  const handleApplyAppOnly = () => {
    if (!hasAnyChangeEnabled || computedItems.length === 0) return;
    applyLocally();
    onClose();
  };

  const handleApplyAndWriteDisk = async () => {
    if (!hasAnyChangeEnabled || computedItems.length === 0 || isSavingToDisk) return;
    setIsSavingToDisk(true);
    isWritingRef.current = true;
    setStatusMessage(null);
    setWriteProgress({ done: 0, total: computedItems.length });

    applyLocally();

    try {
      const res = await writeDateMetadataBatch(
        computedItems.map((it) => ({ video: it.video, timestampMs: it.nextMs })),
        keepOriginalBackup,
        (done) => setWriteProgress({ done, total: computedItems.length }),
      );
      if (!res.available) {
        setStatusMessage({
          ok: false,
          text: res.message || "Metadata write-back requires StitchDVR Desktop.",
        });
      } else {
        const firstFailure = res.results.find((r) => r.status === "failed");
        setStatusMessage({
          ok: res.failed === 0,
          text:
            `Applied in app & wrote metadata: ${res.written} written (${res.verifiedCount} verified)` +
            (res.skipped > 0 ? `, ${res.skipped} skipped` : "") +
            (res.failed > 0 ? `, ${res.failed} failed` : "") +
            "." +
            (firstFailure ? ` First problem: ${firstFailure.message}` : ""),
        });
      }
    } catch (err: any) {
      setStatusMessage({
        ok: false,
        text: err?.message || String(err) || "Failed writing date metadata to disk.",
      });
    } finally {
      isWritingRef.current = false;
      setIsSavingToDisk(false);
    }
  };

  const previewRows = useMemo(() => {
    if (computedItems.length <= 6) {
      return computedItems.map((it, idx) => ({ ...it, idx }));
    }
    return [
      ...computedItems.slice(0, 4).map((it, idx) => ({ ...it, idx })),
      null,
      { ...computedItems[computedItems.length - 1], idx: computedItems.length - 1 },
    ];
  }, [computedItems]);

  const fileCount = `${videos.length} ${videos.length === 1 ? "file" : "files"}`;

  return createPortal(
      <div
        ref={frameRef}
        role="dialog"
        aria-label="Change Date Taken"
        data-date-taken-window
        className="fixed z-[100040] w-[672px] max-w-[calc(100vw-16px)] max-h-[92vh] bg-zinc-900 border border-zinc-600 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden text-zinc-100"
        style={{ left: position?.x ?? 0, top: position?.y ?? 0 }}
      >
        {/* Header, also the handle to move the window */}
        <div
          {...handleProps}
          title="Drag to move this window"
          className="px-5 py-3.5 border-b border-zinc-800 bg-zinc-950/70 flex items-center justify-between gap-3 shrink-0 cursor-move select-none touch-none"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Calendar className="w-5 h-5 text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">
                Change Date Taken
              </h3>
              <p className="text-[11px] font-mono text-zinc-400">
                Changes only the {fileCount} selected when this was opened
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Move className="w-4 h-4 text-zinc-500" />
            <button
              type="button"
              onClick={onClose}
              disabled={isSavingToDisk}
              title="Close without saving"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Date Section */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                <span>Date Adjustment (Year / Month / Day)</span>
              </span>
              <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
                {(
                  [
                    { id: "keep", label: "Keep Original Date" },
                    { id: "year", label: "Change Year Only" },
                    { id: "full-date", label: "Change Full Date" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDateMode(m.id)}
                    className={`px-2.5 py-1 rounded-md font-mono text-[11px] cursor-pointer transition-colors ${
                      dateMode === m.id
                        ? "bg-blue-600 text-white font-semibold"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {dateMode === "year" && (
              <div className="flex items-center gap-3 flex-wrap pt-1">
                <label className="text-zinc-400 font-mono">New Year:</label>
                <input
                  type="number"
                  min={1970}
                  max={2150}
                  value={targetYear}
                  onChange={(e) => setTargetYear(e.target.value)}
                  className="w-28 bg-zinc-900 border border-zinc-700 focus:border-blue-500 rounded-lg px-3 py-1.5 text-white font-mono text-sm outline-none"
                />
                <span className="text-[11px] text-emerald-300/90 font-mono">
                  Month, Day & original Time (HH:MM:SS) are preserved for every file
                  {changeTimeEnabled ? " (Time overridden below)" : "."}
                </span>
              </div>
            )}

            {dateMode === "full-date" && (
              <div className="flex items-center gap-3 flex-wrap pt-1">
                <label className="text-zinc-400 font-mono">New Date:</label>
                <input
                  type="date"
                  value={targetFullDate}
                  onChange={(e) => setTargetFullDate(e.target.value)}
                  className="bg-zinc-900 border border-zinc-700 focus:border-blue-500 rounded-lg px-3 py-1.5 text-white font-mono text-sm outline-none"
                />
                <span className="text-[11px] text-emerald-300/90 font-mono">
                  {changeTimeEnabled
                    ? "Time will be set using controls below."
                    : "Each file's original Hour : Min : Sec remains unchanged."}
                </span>
              </div>
            )}
          </div>

          {/* Time Section */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-zinc-200">
                <input
                  type="checkbox"
                  checked={changeTimeEnabled}
                  onChange={(e) => setChangeTimeEnabled(e.target.checked)}
                  className="w-4 h-4 accent-blue-500 rounded cursor-pointer"
                />
                <Clock className="w-3.5 h-3.5 text-sky-400" />
                <span>Also Change Time of Day</span>
              </label>
              <span className="text-[11px] font-mono text-zinc-500">
                {changeTimeEnabled ? "Time overridden for selected files" : "Off — keeps each file's existing time"}
              </span>
            </div>

            {changeTimeEnabled && (
              <div className="space-y-3 pt-2 border-t border-zinc-800/80">
                {/* Base Start Time */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-zinc-400 font-mono mr-1">Start Time:</span>
                  <select
                    value={hour12}
                    onChange={(e) => setHour12(parseInt(e.target.value, 10))}
                    className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white font-mono cursor-pointer"
                  >
                    {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, "0")}
                      </option>
                    ))}
                  </select>
                  <span className="text-zinc-500 font-bold">:</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={String(minute).padStart(2, "0")}
                    onChange={(e) => setMinute(Math.max(0, Math.min(59, parseInt(e.target.value || "0", 10))))}
                    className="w-16 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white font-mono text-center"
                    aria-label="Minutes"
                  />
                  <span className="text-zinc-500 font-bold">:</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={String(second).padStart(2, "0")}
                    onChange={(e) => setSecond(Math.max(0, Math.min(59, parseInt(e.target.value || "0", 10))))}
                    className="w-16 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white font-mono text-center"
                    aria-label="Seconds"
                  />
                  <div className="flex items-center bg-zinc-900 border border-zinc-700 rounded-lg p-0.5">
                    {(["AM", "PM"] as const).map((ap) => (
                      <button
                        key={ap}
                        type="button"
                        onClick={() => setAmpm(ap)}
                        className={`px-2.5 py-1 rounded font-mono text-[11px] cursor-pointer ${
                          ampm === ap ? "bg-sky-600 text-white font-bold" : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        {ap}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Spacing / Increment Between Files */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="flex items-center gap-2 cursor-pointer text-zinc-200 font-medium">
                      <input
                        type="checkbox"
                        checked={enableTimeSpacing}
                        onChange={(e) => setEnableTimeSpacing(e.target.checked)}
                        className="w-3.5 h-3.5 accent-sky-500 rounded cursor-pointer"
                      />
                      <Layers className="w-3.5 h-3.5 text-sky-400" />
                      <span>Add Sequential Time Interval Between Items</span>
                    </label>
                    <span className="text-[11px] font-mono text-zinc-500">
                      {enableTimeSpacing && stepMs > 0
                        ? "Staggers timestamps sequentially"
                        : "All selected files get identical timestamp"}
                    </span>
                  </div>

                  {enableTimeSpacing && (
                    <div className="space-y-2 pl-5">
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: "1s", val: 1, unit: "seconds" as StepUnit },
                          { label: "5s", val: 5, unit: "seconds" as StepUnit },
                          { label: "10s", val: 10, unit: "seconds" as StepUnit },
                          { label: "30s", val: 30, unit: "seconds" as StepUnit },
                          { label: "1m", val: 1, unit: "minutes" as StepUnit },
                          { label: "5m", val: 5, unit: "minutes" as StepUnit },
                          { label: "10m", val: 10, unit: "minutes" as StepUnit },
                          { label: "1h", val: 1, unit: "hours" as StepUnit },
                        ].map((preset) => {
                          const active = stepAmount === preset.val && stepUnit === preset.unit;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setStepAmount(preset.val);
                                setStepUnit(preset.unit);
                              }}
                              className={`px-2 py-0.5 rounded font-mono text-[11px] border cursor-pointer ${
                                active
                                  ? "bg-sky-600/30 border-sky-400 text-sky-200 font-bold"
                                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                              }`}
                            >
                              +{preset.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-zinc-400 font-mono">Custom step:</span>
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          value={stepAmount}
                          onChange={(e) => setStepAmount(Math.max(0, parseInt(e.target.value || "0", 10)))}
                          className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white font-mono"
                        />
                        <select
                          value={stepUnit}
                          onChange={(e) => setStepUnit(e.target.value as StepUnit)}
                          className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white font-mono cursor-pointer"
                        >
                          <option value="seconds">Seconds</option>
                          <option value="minutes">Minutes</option>
                          <option value="hours">Hours</option>
                        </select>

                        <span className="text-zinc-500 font-mono ml-2">Order:</span>
                        <select
                          value={sequenceOrder}
                          onChange={(e) => setSequenceOrder(e.target.value as SequenceOrder)}
                          className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white font-mono cursor-pointer"
                        >
                          <option value="view">Current Folder Order</option>
                          <option value="name">Filename (A → Z)</option>
                          <option value="original-date">Original Date (Oldest First)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Live Preview */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 overflow-hidden">
            <div className="px-3.5 py-2 border-b border-zinc-800 bg-zinc-900/70 flex items-center justify-between text-[11px] font-mono text-zinc-400">
              <span>Live Timestamp Preview ({computedItems.length} total)</span>
              <span>Original → New</span>
            </div>
            <div className="divide-y divide-zinc-900 max-h-48 overflow-y-auto">
              {previewRows.map((row, idx) =>
                row === null ? (
                  <div
                    key={`ellipsis-${idx}`}
                    className="px-3.5 py-1.5 text-center text-[11px] font-mono text-zinc-500 bg-zinc-950"
                  >
                    … {computedItems.length - 5} more items in sequence …
                  </div>
                ) : (
                  <div
                    key={row.video.id}
                    className="px-3.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono"
                  >
                    <span className="truncate text-zinc-300 flex-1 min-w-0" title={row.video.name}>
                      #{row.idx + 1} {row.video.name}
                    </span>
                    <span className="text-zinc-500 shrink-0">
                      {formatReadableDateTime(row.origMs)}
                    </span>
                    <span className="text-zinc-600 shrink-0">→</span>
                    <span className="text-emerald-300 font-semibold shrink-0">
                      {formatReadableDateTime(row.nextMs)}
                    </span>
                  </div>
                ),
              )}
            </div>
          </div>
        </div>

        {(writeProgress && isSavingToDisk) || statusMessage ? (
        <div className="px-5 py-3 border-t border-zinc-800 shrink-0">
          {/* Progress & Feedback */}
          {writeProgress && isSavingToDisk && (
            <div className="rounded-lg bg-zinc-950 border border-zinc-800 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-sky-300">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Writing metadata to files…
                </span>
                <span>
                  {writeProgress.done} / {writeProgress.total}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{
                    width: `${Math.round((writeProgress.done / Math.max(1, writeProgress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {statusMessage && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs font-mono border ${
                statusMessage.ok
                  ? "bg-emerald-950/50 border-emerald-700/60 text-emerald-200"
                  : "bg-red-950/50 border-red-700/60 text-red-200"
              }`}
            >
              {statusMessage.text}
            </div>
          )}
        </div>
        ) : null}

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between gap-3 flex-wrap shrink-0">
          {isTauriDesktop() ? (
            <label className="flex items-center gap-2 text-[11px] font-mono text-zinc-400 cursor-pointer">
              <input
                type="checkbox"
                checked={keepOriginalBackup}
                onChange={(e) => setKeepOriginalBackup(e.target.checked)}
                className="w-3.5 h-3.5 accent-emerald-500 rounded cursor-pointer"
              />
              <span>Keep `_original` backup files</span>
            </label>
          ) : (
            <span className="text-[11px] font-mono text-zinc-500">
              Changes update app timeline & sort dates immediately
            </span>
          )}

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isSavingToDisk}
              className="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
            >
              {statusMessage?.ok ? "Close" : "Cancel"}
            </button>
            <button
              type="button"
              disabled={!hasAnyChangeEnabled || isSavingToDisk}
              onClick={handleApplyAppOnly}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>Apply in App</span>
            </button>
            {isTauriDesktop() && (
              <button
                type="button"
                disabled={!hasAnyChangeEnabled || isSavingToDisk}
                onClick={() => void handleApplyAndWriteDisk()}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm"
                title="Apply in app and permanently write Date Taken to source files using ExifTool"
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>Apply &amp; Write to Files</span>
              </button>
            )}
          </div>
        </div>
      </div>,
    slot,
  );
};
