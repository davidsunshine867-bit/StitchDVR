import React, { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Camera,
  Check,
  Clock,
  Edit3,
  Film,
  Filter,
  FolderOpen,
  Gauge,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  DEFAULT_MAP_ADVANCED_FILTER,
  FPS_BUCKET_OPTIONS,
  FpsBucketFilter,
  IncludeExcludeMode,
  MONTH_LABELS_SHORT,
  MapAdvancedFilterState,
  MapDateRangeRule,
  RESOLUTION_TIER_OPTIONS,
  ResolutionTierFilter,
  countActiveMapAdvancedFilterRules,
  normalizeFolderForFilter,
} from "../mapAdvancedFilter";
import {
  CAMERA_TYPE_OPTIONS,
  CameraTypeCategory,
  getCameraTypeBadgeClass,
} from "../cameraTypeUtils";
import { DaypartFilter, getDaypartMeta } from "../utils";

export interface MapFilterFacetSummary {
  years: Array<{ year: number; count: number }>;
  cameraTypes: Array<{ type: CameraTypeCategory; count: number }>;
  cameraModels: Array<{ model: string; type: CameraTypeCategory; count: number }>;
  resolutionCounts: Record<ResolutionTierFilter, number>;
  fpsCounts: Record<FpsBucketFilter, number>;
}

interface MapAdvancedFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  filter: MapAdvancedFilterState;
  onChangeFilter: (next: MapAdvancedFilterState) => void;
  totalCount: number;
  matchedCount: number;
  facets: MapFilterFacetSummary;
  onOpenFolderPicker: (viewMode: "graphical" | "text") => void;
}

const DAYPART_IDS: Array<Exclude<DaypartFilter, "all">> = [
  "dawn",
  "day",
  "dusk",
  "night",
];

function formatYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const MapAdvancedFilterModal: React.FC<MapAdvancedFilterModalProps> = ({
  isOpen,
  onClose,
  filter,
  onChangeFilter,
  totalCount,
  matchedCount,
  facets,
  onOpenFolderPicker,
}) => {
  const [inlineTextFoldersOpen, setInlineTextFoldersOpen] = useState(false);
  const [folderTextDraft, setFolderTextDraft] = useState("");
  const [customYearInput, setCustomYearInput] = useState("");
  const [modelSearch, setModelSearch] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setFolderTextDraft(filter.folders.join("\n"));
  }, [isOpen, filter.folders]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const activeRuleCount = useMemo(
    () => countActiveMapAdvancedFilterRules(filter),
    [filter],
  );

  const mergedYears = useMemo(() => {
    const map = new Map<number, number>();
    for (const y of facets.years) map.set(y.year, y.count);
    for (const y of filter.selectedYears) {
      if (!map.has(y)) map.set(y, 0);
    }
    return Array.from(map.entries())
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => b.year - a.year);
  }, [facets.years, filter.selectedYears]);

  const filteredCameraModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const list = facets.cameraModels;
    if (!q) return list.slice(0, 60);
    return list.filter(
      (m) =>
        m.model.toLowerCase().includes(q) || m.type.toLowerCase().includes(q),
    );
  }, [facets.cameraModels, modelSearch]);

  if (!isOpen) return null;

  const update = (patch: Partial<MapAdvancedFilterState>) => {
    onChangeFilter({ ...filter, ...patch });
  };

  const toggleInArray = <T,>(arr: T[], value: T): T[] => {
    return arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value];
  };

  const handleApplyInlineFolders = () => {
    const parsed: string[] = Array.from(
      new Set<string>(
        folderTextDraft
          .split(/\r?\n/)
          .map((l) => normalizeFolderForFilter(l))
          .filter(Boolean),
      ),
    );
    update({ folders: parsed });
    setInlineTextFoldersOpen(false);
  };

  const handleAddDateRange = (preset?: "last30" | "last90" | "thisYear") => {
    const now = new Date();
    let startDate = "";
    let endDate = "";
    let label = "";
    if (preset === "last30") {
      const s = new Date(now);
      s.setDate(s.getDate() - 30);
      startDate = formatYmd(s);
      endDate = formatYmd(now);
      label = "Last 30 days";
    } else if (preset === "last90") {
      const s = new Date(now);
      s.setDate(s.getDate() - 90);
      startDate = formatYmd(s);
      endDate = formatYmd(now);
      label = "Last 90 days";
    } else if (preset === "thisYear") {
      startDate = `${now.getFullYear()}-01-01`;
      endDate = `${now.getFullYear()}-12-31`;
      label = `${now.getFullYear()}`;
    }
    const rule: MapDateRangeRule = {
      id: `dr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      startDate,
      endDate,
      label,
    };
    update({ dateRanges: [...filter.dateRanges, rule] });
  };

  const handleUpdateDateRange = (
    id: string,
    patch: Partial<MapDateRangeRule>,
  ) => {
    update({
      dateRanges: filter.dateRanges.map((r) =>
        r.id === id ? { ...r, ...patch } : r,
      ),
    });
  };

  const handleRemoveDateRange = (id: string) => {
    update({
      dateRanges: filter.dateRanges.filter((r) => r.id !== id),
    });
  };

  const handleAddCustomYear = () => {
    const yr = parseInt(customYearInput.trim(), 10);
    if (!Number.isFinite(yr) || yr < 1900 || yr > 2100) return;
    const nextYears = filter.selectedYears.includes(yr)
      ? filter.selectedYears
      : [...filter.selectedYears, yr].sort((a, b) => a - b);
    update({
      selectedYears: nextYears,
      yearsMode: filter.yearsMode === "off" ? "include" : filter.yearsMode,
    });
    setCustomYearInput("");
  };

  const renderModeToggle = (
    mode: IncludeExcludeMode,
    onSelect: (m: IncludeExcludeMode) => void,
    activeLabelInclude = "Include",
    activeLabelExclude = "Exclude",
  ) => (
    <div className="inline-flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[10px] font-mono">
      {(
        [
          { id: "off", label: "Any", cls: "bg-zinc-800 text-zinc-100" },
          {
            id: "include",
            label: activeLabelInclude,
            cls: "bg-emerald-600/80 text-white",
          },
          {
            id: "exclude",
            label: activeLabelExclude,
            cls: "bg-rose-600/80 text-white",
          },
        ] as const
      ).map((opt) => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onSelect(opt.id)}
          className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors font-semibold ${
            mode === opt.id
              ? opt.cls
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[1180px] max-h-[92vh] flex flex-col rounded-2xl bg-zinc-950 border border-zinc-700/90 shadow-[0_24px_80px_rgba(0,0,0,0.92)] overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-zinc-900/95 border-b border-zinc-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
              <Filter className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white tracking-wide">
                  Advanced Map Filter
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-zinc-800 border border-zinc-700 text-zinc-200">
                  {matchedCount.toLocaleString()} / {totalCount.toLocaleString()} pins
                </span>
                {activeRuleCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-950/80 border border-emerald-600/60 text-emerald-300">
                    {activeRuleCount} active rule{activeRuleCount === 1 ? "" : "s"}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400">
                Filter Map pins live by folders, date ranges, years, months, dawn/dusk, resolution, FPS, bitrate, camera &amp; camera type.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeFilter({ ...DEFAULT_MAP_ADVANCED_FILTER })}
              disabled={activeRuleCount === 0}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-xs font-medium cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset All</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Done</span>
            </button>
          </div>
        </div>

        {/* Wide Multi-Column Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* COLUMN 1: Folders + Time of Day + Technical Specs */}
          <div className="space-y-4">
            {/* Folders Filter */}
            <section className="rounded-xl bg-zinc-900/65 border border-zinc-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                  <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                  <span>Folders Filter</span>
                </h3>
                <div className="inline-flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 text-[10px] font-mono">
                  <button
                    type="button"
                    onClick={() => update({ folderMode: "include" })}
                    className={`px-2 py-0.5 rounded-md cursor-pointer font-semibold ${
                      filter.folderMode === "include"
                        ? "bg-emerald-600/80 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Include
                  </button>
                  <button
                    type="button"
                    onClick={() => update({ folderMode: "exclude" })}
                    className={`px-2 py-0.5 rounded-md cursor-pointer font-semibold ${
                      filter.folderMode === "exclude"
                        ? "bg-rose-600/80 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Exclude
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenFolderPicker("graphical")}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/50 text-emerald-200 text-[11px] font-semibold cursor-pointer transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Graphical Selector</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!inlineTextFoldersOpen) {
                      setFolderTextDraft(filter.folders.join("\n"));
                    }
                    setInlineTextFoldersOpen((v) => !v);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                    inlineTextFoldersOpen
                      ? "bg-blue-600/30 border-blue-400/70 text-blue-100"
                      : "bg-zinc-950 hover:bg-zinc-800 border-zinc-700 text-zinc-200"
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5 text-blue-400" />
                  <span>Text Selector</span>
                </button>
              </div>

              {inlineTextFoldersOpen && (
                <div className="space-y-2 pt-1">
                  <textarea
                    value={folderTextDraft}
                    onChange={(e) => setFolderTextDraft(e.target.value)}
                    rows={4}
                    placeholder={`E:\\Trips\\2024\\Japan\nD:\\Camera\\Hawaii`}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg p-2 text-[11px] font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-blue-500 resize-y"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenFolderPicker("text")}
                      className="text-[10.5px] font-mono text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      Open full text modal
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setInlineTextFoldersOpen(false)}
                        className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10.5px] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyInlineFolders}
                        className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10.5px] font-semibold cursor-pointer"
                      >
                        Apply Folders
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {filter.folders.length > 0 ? (
                <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                  {filter.folders.map((folder) => (
                    <div
                      key={folder}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-zinc-950 border border-zinc-800 text-[10.5px] font-mono text-zinc-200"
                    >
                      <span className="truncate" title={folder}>
                        {folder}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          update({
                            folders: filter.folders.filter((f) => f !== folder),
                          })
                        }
                        className="text-zinc-500 hover:text-rose-400 cursor-pointer shrink-0"
                        title="Remove folder"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => update({ folders: [] })}
                    className="text-[10px] font-mono text-rose-400 hover:text-rose-300 cursor-pointer pt-0.5"
                  >
                    Clear all folders
                  </button>
                </div>
              ) : (
                <p className="text-[10.5px] text-zinc-500 font-mono">
                  All folders shown. Select folders to restrict or exclude subtrees.
                </p>
              )}
            </section>

            {/* Time of Day (Dawn / Day / Dusk / Night) */}
            <section className="rounded-xl bg-zinc-900/65 border border-zinc-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Time of Day (Dawn / Dusk)</span>
                </h3>
                {filter.dayparts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => update({ dayparts: [] })}
                    className="text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {DAYPART_IDS.map((dp) => {
                  const meta = getDaypartMeta(dp);
                  const active = filter.dayparts.includes(dp);
                  return (
                    <button
                      key={dp}
                      type="button"
                      onClick={() =>
                        update({ dayparts: toggleInArray(filter.dayparts, dp) })
                      }
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
                        active
                          ? "bg-amber-500/20 border-amber-400/75 text-amber-100"
                          : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                      }`}
                    >
                      <span className="text-sm leading-none">{meta.icon}</span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold leading-tight">
                          {meta.label}
                        </div>
                        <div className="text-[9.5px] font-mono text-zinc-400 truncate">
                          {meta.rangeText}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Bitrate */}
            <section className="rounded-xl bg-zinc-900/65 border border-zinc-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Bitrate (Mbps)</span>
                </h3>
                {(filter.bitrateMinMbps !== null ||
                  filter.bitrateMaxMbps !== null) && (
                  <button
                    type="button"
                    onClick={() =>
                      update({ bitrateMinMbps: null, bitrateMaxMbps: null })
                    }
                    className="text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-mono text-zinc-400 block mb-0.5">
                    Min Mbps
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={filter.bitrateMinMbps ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        bitrateMinMbps: raw === "" ? null : Math.max(0, Number(raw)),
                      });
                    }}
                    placeholder="Any"
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono text-zinc-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-mono text-zinc-400 block mb-0.5">
                    Max Mbps
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={filter.bitrateMaxMbps ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        bitrateMaxMbps: raw === "" ? null : Math.max(0, Number(raw)),
                      });
                    }}
                    placeholder="Any"
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono text-zinc-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {[
                  { label: "<5 Mbps", min: null, max: 5 },
                  { label: "5–20", min: 5, max: 20 },
                  { label: "20–50", min: 20, max: 50 },
                  { label: "50+ Mbps", min: 50, max: null },
                ].map((preset) => {
                  const active =
                    filter.bitrateMinMbps === preset.min &&
                    filter.bitrateMaxMbps === preset.max;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        update(
                          active
                            ? { bitrateMinMbps: null, bitrateMaxMbps: null }
                            : {
                                bitrateMinMbps: preset.min,
                                bitrateMaxMbps: preset.max,
                              },
                        )
                      }
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-mono cursor-pointer transition-colors ${
                        active
                          ? "bg-cyan-600/30 border-cyan-400/70 text-cyan-100"
                          : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* COLUMN 2: Multi-Range Dates, Years & Months */}
          <div className="space-y-4">
            <section className="rounded-xl bg-zinc-900/65 border border-zinc-800 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-sky-400" />
                  <span>Date Ranges</span>
                </h3>
                <button
                  type="button"
                  onClick={() => handleAddDateRange()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/50 text-sky-200 text-[10.5px] font-semibold cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Range</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => handleAddDateRange("last30")}
                  className="px-2 py-0.5 rounded-md bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono text-zinc-300 cursor-pointer"
                >
                  + Last 30d
                </button>
                <button
                  type="button"
                  onClick={() => handleAddDateRange("last90")}
                  className="px-2 py-0.5 rounded-md bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono text-zinc-300 cursor-pointer"
                >
                  + Last 90d
                </button>
                <button
                  type="button"
                  onClick={() => handleAddDateRange("thisYear")}
                  className="px-2 py-0.5 rounded-md bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono text-zinc-300 cursor-pointer"
                >
                  + This Year
                </button>
                {filter.dateRanges.length > 0 && (
                  <button
                    type="button"
                    onClick={() => update({ dateRanges: [] })}
                    className="px-2 py-0.5 rounded-md bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/50 text-[10px] font-mono text-rose-300 cursor-pointer ml-auto"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {filter.dateRanges.length === 0 ? (
                <p className="text-[10.5px] text-zinc-500 font-mono">
                  No date range limit. Add 1 or multiple ranges (items matching any range are kept).
                </p>
              ) : (
                <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                  {filter.dateRanges.map((r, idx) => (
                    <div
                      key={r.id}
                      className="rounded-lg bg-zinc-950 border border-zinc-800 p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-zinc-400">
                        <span>Range #{idx + 1}{r.label ? ` · ${r.label}` : ""}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveDateRange(r.id)}
                          className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                          title="Remove date range"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="date"
                          value={r.startDate}
                          onChange={(e) =>
                            handleUpdateDateRange(r.id, {
                              startDate: e.target.value,
                            })
                          }
                          className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 text-[10.5px] font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                        />
                        <input
                          type="date"
                          value={r.endDate}
                          onChange={(e) =>
                            handleUpdateDateRange(r.id, {
                              endDate: e.target.value,
                            })
                          }
                          className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-1 text-[10.5px] font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Years Include / Exclude */}
              <div className="pt-2.5 border-t border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold font-mono text-zinc-200">
                    Years
                  </span>
                  {renderModeToggle(
                    filter.yearsMode,
                    (yearsMode) => update({ yearsMode }),
                    "Include",
                    "Exclude",
                  )}
                </div>
                <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                  {mergedYears.map(({ year, count }) => {
                    const selected = filter.selectedYears.includes(year);
                    return (
                      <button
                        key={year}
                        type="button"
                        onClick={() => {
                          const next = toggleInArray(filter.selectedYears, year);
                          update({
                            selectedYears: next,
                            yearsMode:
                              next.length > 0 && filter.yearsMode === "off"
                                ? "include"
                                : next.length === 0
                                  ? "off"
                                  : filter.yearsMode,
                          });
                        }}
                        className={`px-2 py-1 rounded-md border text-[10.5px] font-mono cursor-pointer transition-colors ${
                          selected
                            ? filter.yearsMode === "exclude"
                              ? "bg-rose-600/30 border-rose-400/75 text-rose-100"
                              : "bg-emerald-600/30 border-emerald-400/75 text-emerald-100"
                            : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        {year}
                        {count > 0 && (
                          <span className="ml-1 opacity-60 text-[9.5px]">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    value={customYearInput}
                    onChange={(e) => setCustomYearInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddCustomYear();
                    }}
                    placeholder="Add year (e.g. 2018)"
                    className="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] font-mono text-zinc-100 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomYear}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10.5px] font-mono cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Months Include / Exclude */}
              <div className="pt-2.5 border-t border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold font-mono text-zinc-200">
                    Months (All Years)
                  </span>
                  {renderModeToggle(
                    filter.monthsMode,
                    (monthsMode) => update({ monthsMode }),
                    "Include",
                    "Exclude",
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {MONTH_LABELS_SHORT.map((label, idx) => {
                    const monthNum = idx + 1;
                    const selected = filter.selectedMonths.includes(monthNum);
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          const next = toggleInArray(
                            filter.selectedMonths,
                            monthNum,
                          );
                          update({
                            selectedMonths: next,
                            monthsMode:
                              next.length > 0 && filter.monthsMode === "off"
                                ? "include"
                                : next.length === 0
                                  ? "off"
                                  : filter.monthsMode,
                          });
                        }}
                        className={`py-1 rounded-md border text-[10.5px] font-mono font-semibold cursor-pointer transition-colors ${
                          selected
                            ? filter.monthsMode === "exclude"
                              ? "bg-rose-600/30 border-rose-400/75 text-rose-100"
                              : "bg-emerald-600/30 border-emerald-400/75 text-emerald-100"
                            : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      update({
                        monthsMode: "exclude",
                        selectedMonths: [5, 6, 7, 8, 9],
                      })
                    }
                    className="px-2 py-0.5 rounded bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/50 text-[10px] font-mono text-rose-200 cursor-pointer"
                  >
                    Exclude May–Sep
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      update({
                        monthsMode: "include",
                        selectedMonths: [12],
                      })
                    }
                    className="px-2 py-0.5 rounded bg-emerald-950/40 hover:bg-emerald-900/60 border border-emerald-800/50 text-[10px] font-mono text-emerald-200 cursor-pointer"
                  >
                    Only Dec
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      update({
                        monthsMode: "include",
                        selectedMonths: [12, 1, 2],
                      })
                    }
                    className="px-2 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-200 cursor-pointer"
                  >
                    Winter
                  </button>
                  {filter.selectedMonths.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        update({ monthsMode: "off", selectedMonths: [] })
                      }
                      className="px-2 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-400 cursor-pointer ml-auto"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* COLUMN 3: Resolution, FPS, Camera Type & Camera Model */}
          <div className="space-y-4">
            {/* Resolution & FPS */}
            <section className="rounded-xl bg-zinc-900/65 border border-zinc-800 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Resolution &amp; FPS</span>
                </h3>
                <label className="inline-flex items-center gap-1.5 text-[10px] font-mono text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filter.includeUnknownSpecs}
                    onChange={(e) =>
                      update({ includeUnknownSpecs: e.target.checked })
                    }
                    className="accent-cyan-500 cursor-pointer"
                  />
                  <span>Keep unprobed</span>
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="text-[10.5px] font-mono text-zinc-400 block">
                  Resolution Tier
                </span>
                <div className="flex flex-wrap gap-1">
                  {RESOLUTION_TIER_OPTIONS.map((opt) => {
                    const active = filter.resolutionTiers.includes(opt.id);
                    const count = facets.resolutionCounts[opt.id] || 0;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.hint}
                        onClick={() =>
                          update({
                            resolutionTiers: toggleInArray(
                              filter.resolutionTiers,
                              opt.id,
                            ),
                          })
                        }
                        className={`px-2 py-1 rounded-md border text-[10.5px] font-mono cursor-pointer transition-colors ${
                          active
                            ? "bg-cyan-600/30 border-cyan-400/75 text-cyan-100"
                            : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        {opt.label}
                        <span className="ml-1 opacity-55 text-[9.5px]">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={filter.minWidth ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        minWidth: raw === "" ? null : Math.max(0, Number(raw)),
                      });
                    }}
                    placeholder="Min long edge (px)"
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-[10.5px] font-mono text-zinc-100 focus:outline-none focus:border-cyan-500"
                  />
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={filter.minHeight ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        minHeight: raw === "" ? null : Math.max(0, Number(raw)),
                      });
                    }}
                    placeholder="Min short edge (px)"
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-[10.5px] font-mono text-zinc-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-zinc-800">
                <span className="text-[10.5px] font-mono text-zinc-400 block">
                  Frame Rate (FPS)
                </span>
                <div className="flex flex-wrap gap-1">
                  {FPS_BUCKET_OPTIONS.map((opt) => {
                    const active = filter.fpsBuckets.includes(opt.id);
                    const count = facets.fpsCounts[opt.id] || 0;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.hint}
                        onClick={() =>
                          update({
                            fpsBuckets: toggleInArray(filter.fpsBuckets, opt.id),
                          })
                        }
                        className={`px-2 py-1 rounded-md border text-[10.5px] font-mono cursor-pointer transition-colors ${
                          active
                            ? "bg-indigo-600/30 border-indigo-400/75 text-indigo-100"
                            : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        {opt.label}
                        <span className="ml-1 opacity-55 text-[9.5px]">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={filter.fpsMin ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        fpsMin: raw === "" ? null : Math.max(0, Number(raw)),
                      });
                    }}
                    placeholder="Min FPS"
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-[10.5px] font-mono text-zinc-100 focus:outline-none focus:border-indigo-500"
                  />
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={filter.fpsMax ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        fpsMax: raw === "" ? null : Math.max(0, Number(raw)),
                      });
                    }}
                    placeholder="Max FPS"
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-[10.5px] font-mono text-zinc-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </section>

            {/* Camera Type & Camera Model */}
            <section className="rounded-xl bg-zinc-900/65 border border-zinc-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-purple-400" />
                  <span>Camera Type &amp; Model</span>
                </h3>
                {(filter.cameraTypes.length > 0 ||
                  filter.cameraModels.length > 0 ||
                  filter.cameraQuery) && (
                  <button
                    type="button"
                    onClick={() =>
                      update({
                        cameraTypes: [],
                        cameraModels: [],
                        cameraQuery: "",
                      })
                    }
                    className="text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                {CAMERA_TYPE_OPTIONS.map((ct) => {
                  const facet = facets.cameraTypes.find((c) => c.type === ct);
                  const count = facet?.count || 0;
                  const active = filter.cameraTypes.includes(ct);
                  if (count === 0 && !active) return null;
                  return (
                    <button
                      key={ct}
                      type="button"
                      onClick={() =>
                        update({
                          cameraTypes: toggleInArray(filter.cameraTypes, ct),
                        })
                      }
                      className={`px-2 py-1 rounded-md border text-[10px] font-mono font-semibold cursor-pointer transition-all ${
                        active
                          ? `${getCameraTypeBadgeClass(ct)} ring-1 ring-white/50`
                          : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600"
                      }`}
                    >
                      {ct}
                      <span className="ml-1 opacity-60">{count}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative pt-1">
                <Search className="w-3 h-3 text-zinc-500 absolute left-2.5 top-[13px]" />
                <input
                  type="text"
                  value={modelSearch}
                  onChange={(e) => {
                    setModelSearch(e.target.value);
                  }}
                  placeholder="Filter camera model list..."
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg pl-7 pr-2 py-1 text-[11px] font-mono text-zinc-100 focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                {filteredCameraModels.length === 0 ? (
                  <p className="text-[10.5px] font-mono text-zinc-500 py-1">
                    No camera models cached yet for current pins.
                  </p>
                ) : (
                  filteredCameraModels.map((entry) => {
                    const active = filter.cameraModels.some(
                      (m) => m.toLowerCase() === entry.model.toLowerCase(),
                    );
                    return (
                      <button
                        key={entry.model}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? filter.cameraModels.filter(
                                (m) =>
                                  m.toLowerCase() !== entry.model.toLowerCase(),
                              )
                            : [...filter.cameraModels, entry.model];
                          update({ cameraModels: next });
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md border text-[10.5px] font-mono cursor-pointer transition-colors text-left ${
                          active
                            ? "bg-purple-600/25 border-purple-400/70 text-purple-100"
                            : "bg-zinc-950 border-zinc-800/80 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        <span className="truncate">{entry.model}</span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[9px] opacity-60">
                            {entry.type}
                          </span>
                          <span className="text-[9.5px] text-zinc-400">
                            {entry.count}
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <input
                type="text"
                value={filter.cameraQuery}
                onChange={(e) => update({ cameraQuery: e.target.value })}
                placeholder="Contains camera text (e.g. iPhone 15, Hero12)..."
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1 text-[10.5px] font-mono text-zinc-100 focus:outline-none focus:border-purple-500"
              />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MapAdvancedFilterModal;
