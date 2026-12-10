import React, { useState, useMemo, useEffect } from "react";
import {
  X,
  Hourglass,
  Plus,
  Trash2,
  Check,
  RotateCcw,
  Sparkles,
  User,
  Baby,
  Calendar,
  Layers,
  Filter,
  Sliders,
  Clock,
  ChevronRight,
  HelpCircle,
  Tag,
} from "lucide-react";
import {
  AgeClockSubject,
  CustomCategory,
} from "./AgeClockHudOverlay";
import { useAppVersion } from "../config/version";
import {
  AgeSearchConfig,
  AgeRangeCriteria,
  DEFAULT_AGE_RANGE,
  QUICK_AGE_PRESETS,
  getAgeSearchConfig,
  saveAgeSearchConfig,
  getStoredAgeClockSubjects,
  calculateTimeWindowForSubjectAndRange,
  formatAgeRangeCriteriaStr,
} from "../ageSearchUtils";
import { safeLocalStorage } from "../utils";

interface AgeSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (config: AgeSearchConfig) => void;
  onClear: () => void;
  availableSubjects?: AgeClockSubject[];
}

export const AgeSearchModal: React.FC<AgeSearchModalProps> = ({
  isOpen,
  onClose,
  onApply,
  onClear,
  availableSubjects: propSubjects,
}) => {
  const { displayVersion: appDisplayVersion } = useAppVersion();
  // Load subjects from Age Clock storage or props
  const [subjects, setSubjects] = useState<AgeClockSubject[]>(() => {
    if (propSubjects && propSubjects.length > 0) return propSubjects;
    return getStoredAgeClockSubjects();
  });

  useEffect(() => {
    if (isOpen) {
      const stored = getStoredAgeClockSubjects();
      if (stored.length > 0) {
        setSubjects(stored);
      }
    }
  }, [isOpen]);

  // Load custom categories from Age Clock storage
  const [customCategories, setCustomCategories] = useState<CustomCategory[]>(() => {
    try {
      const s = safeLocalStorage.getItem("stitch_dvr_age_clock_custom_categories");
      return s ? JSON.parse(s) : [];
    } catch {
      return [];
    }
  });

  // Active configuration state inside modal
  const [config, setConfig] = useState<AgeSearchConfig>(() => getAgeSearchConfig());
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>("all");
  const [savedMembersFeedback, setSavedMembersFeedback] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setConfig(getAgeSearchConfig());
      setSavedMembersFeedback(false);
    }
  }, [isOpen]);

  const handleSaveMembers = () => {
    // Determine explicit list of selected subject IDs
    let selectedIds: string[];
    if (config.includedSubjectIds.includes("__none__")) {
      selectedIds = ["__none__"];
    } else if (config.includedSubjectIds.length === 0) {
      // Default was all subjects
      selectedIds = subjects.map((s) => s.id);
    } else {
      selectedIds = config.includedSubjectIds;
    }
    const toSave: AgeSearchConfig = {
      ...config,
      includedSubjectIds: selectedIds,
    };
    setConfig(toSave);
    saveAgeSearchConfig(toSave);
    setSavedMembersFeedback(true);
    setTimeout(() => setSavedMembersFeedback(false), 2000);
  };

  // Get distinct categories across all subjects
  const allCategories = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => {
      if (s.category) set.add(s.category);
    });
    return Array.from(set);
  }, [subjects]);

  // Filtered subjects based on category selection tab
  const displayedSubjects = useMemo(() => {
    if (selectedCategoryFilter === "all") return subjects;
    return subjects.filter((s) => s.category === selectedCategoryFilter);
  }, [subjects, selectedCategoryFilter]);

  // Selected subject IDs helper
  const isSubjectSelected = (id: string) => {
    if (config.includedSubjectIds.includes("__none__")) return false;
    if (config.includedSubjectIds.length === 0) return true; // default all
    return config.includedSubjectIds.includes(id);
  };

  const toggleSubject = (id: string) => {
    let next: string[];
    if (config.includedSubjectIds.includes("__none__")) {
      next = [id];
    } else if (config.includedSubjectIds.length === 0) {
      // If was all, select all except this one
      next = subjects.map((s) => s.id).filter((sId) => sId !== id);
      if (next.length === 0) next = ["__none__"];
    } else if (config.includedSubjectIds.includes(id)) {
      next = config.includedSubjectIds.filter((sId) => sId !== id);
      if (next.length === 0) next = ["__none__"];
    } else {
      next = [...config.includedSubjectIds, id];
    }
    const updated = { ...config, includedSubjectIds: next };
    setConfig(updated);
  };

  const selectAllSubjects = () => {
    const updated = { ...config, includedSubjectIds: subjects.map((s) => s.id) };
    setConfig(updated);
  };

  const excludeAllSubjects = () => {
    const updated = { ...config, includedSubjectIds: ["__none__"] };
    setConfig(updated);
  };

  // Add / Edit / Remove age ranges
  const addAgeRange = () => {
    const newId = `range_${Date.now()}`;
    const newRange: AgeRangeCriteria = {
      ...DEFAULT_AGE_RANGE,
      id: newId,
      fromYears: 5,
      toYears: 6,
      label: "5 Years Old (5y 0m - 6y 0m)",
    };
    setConfig({
      ...config,
      ranges: [...config.ranges, newRange],
    });
  };

  const removeAgeRange = (id: string) => {
    if (config.ranges.length <= 1) return;
    setConfig({
      ...config,
      ranges: config.ranges.filter((r) => r.id !== id),
    });
  };

  const updateAgeRange = (id: string, updates: Partial<AgeRangeCriteria>) => {
    setConfig({
      ...config,
      ranges: config.ranges.map((r) => {
        if (r.id !== id) return r;
        const updated = { ...r, ...updates, unitMode: "years_months" as const };
        const fy = updated.fromYears || 0;
        const fm = updated.fromMonths || 0;
        const fd = updated.fromDays || 0;
        const ty = updated.toYears || 0;
        const tm = updated.toMonths || 0;
        const td = updated.toDays || 0;
        
        let fromText = `${fy}y ${fm}m`;
        if (fd > 0) fromText += ` ${fd}d`;
        let toText = `${ty}y ${tm}m`;
        if (td > 0) toText += ` ${td}d`;

        updated.label = `${fromText} to ${toText}`;
        return updated;
      }),
    });
  };

  const applyPresetToRange = (rangeId: string, preset: (typeof QUICK_AGE_PRESETS)[0]) => {
    updateAgeRange(rangeId, {
      ...preset.range,
      unitMode: "years_months",
    });
  };

  // Compute calculated time windows across selected subjects
  const computedWindows = useMemo(() => {
    const selectedSubjs = subjects.filter((s) => isSubjectSelected(s.id));
    const windows: { subjectName: string; rangeLabel: string; startDateStr: string; endDateStr: string }[] = [];

    selectedSubjs.forEach((subj) => {
      config.ranges.forEach((range) => {
        const w = calculateTimeWindowForSubjectAndRange(subj, range);
        if (w) {
          const startDateStr = new Date(w.startMs).toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          });
          const endDateStr = new Date(w.endMs).toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          });
          windows.push({
            subjectName: w.subjectName,
            rangeLabel: formatAgeRangeCriteriaStr(range),
            startDateStr,
            endDateStr,
          });
        }
      });
    });

    return windows;
  }, [subjects, config]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[250] bg-black/80 flex items-center justify-center p-3 sm:p-4 select-none animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-zinc-950 border border-zinc-750 rounded-2xl w-full max-w-4xl max-h-[90vh] shadow-2xl flex flex-col overflow-hidden text-zinc-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-sm">
              <Hourglass className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-white font-mono">
                  Age Search Parameters
                </h2>
                <span className="text-[10px] bg-amber-500/20 text-amber-300 font-mono font-bold px-2 py-0.5 rounded-full border border-amber-500/30">
                  {appDisplayVersion} Multi-Subject
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 font-mono">
                Search media by specific age milestones, date ranges, and member milestones across all recorded footage.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-5">
          {/* SECTION 1: Subject / Member Selection */}
          <div className="bg-zinc-900/60 p-4 rounded-xl border border-zinc-800/80 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <User className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-bold text-white font-mono uppercase tracking-wider">
                  1. Members / Objects to Include
                </span>
                <span className="text-[11px] text-zinc-400 font-mono">
                  ({subjects.filter((s) => isSubjectSelected(s.id)).length} of {subjects.length} selected)
                </span>
                <button
                  type="button"
                  onClick={handleSaveMembers}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer shadow-xs active:scale-95 border ${
                    savedMembersFeedback
                      ? "bg-emerald-500 text-black border-emerald-400 font-bold animate-pulse"
                      : "bg-emerald-600/30 hover:bg-emerald-500/40 text-emerald-300 border-emerald-500/60"
                  }`}
                  title="Save selected members for search results"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>{savedMembersFeedback ? "Saved ✓" : "Save"}</span>
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={selectAllSubjects}
                  className="px-2.5 py-1 rounded bg-zinc-850 hover:bg-zinc-800 text-emerald-300 border border-zinc-750 text-[11px] font-mono font-medium transition-colors cursor-pointer active:scale-95"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={excludeAllSubjects}
                  className="px-2.5 py-1 rounded bg-zinc-850 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-750 text-[11px] font-mono font-medium transition-colors cursor-pointer active:scale-95"
                >
                  Exclude All
                </button>
              </div>
            </div>

            {/* Category Filter Chips */}
            {allCategories.length > 1 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-zinc-850">
                <span className="text-[10px] font-mono text-zinc-500 mr-1">Category:</span>
                <button
                  type="button"
                  onClick={() => setSelectedCategoryFilter("all")}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-all ${
                    selectedCategoryFilter === "all"
                      ? "bg-emerald-600/30 text-emerald-300 border-emerald-500 font-bold"
                      : "bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white"
                  }`}
                >
                  All ({subjects.length})
                </button>
                {allCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategoryFilter(cat)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-all ${
                      selectedCategoryFilter === cat
                        ? "bg-emerald-600/30 text-emerald-300 border-emerald-500 font-bold"
                        : "bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white"
                    }`}
                  >
                    {cat} ({subjects.filter((s) => s.category === cat).length})
                  </button>
                ))}
              </div>
            )}

            {/* Subject Checkbox Grid */}
            {displayedSubjects.length === 0 ? (
              <div className="text-center py-4 text-xs font-mono text-zinc-500 bg-zinc-950/60 rounded-lg border border-zinc-850">
                No subjects registered in this category. Open the Age Clock HUD to add members.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {displayedSubjects.map((subj) => {
                  const isSelected = isSubjectSelected(subj.id);
                  const activeColor = subj.color || "#10B981";
                  return (
                    <div
                      key={subj.id}
                      onClick={() => toggleSubject(subj.id)}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
                        isSelected
                          ? "bg-emerald-950/30 border-emerald-500/70 shadow-sm ring-1 ring-emerald-500/30"
                          : "bg-zinc-950/60 border-zinc-850 opacity-60 hover:opacity-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="w-4 h-4 rounded-full border border-white/20 shrink-0"
                          style={{ backgroundColor: activeColor }}
                        />
                        <div className="min-w-0 truncate">
                          <div className="text-xs font-bold text-white truncate font-mono">
                            {subj.name}
                          </div>
                          <div className="text-[10px] text-zinc-400 font-mono truncate">
                            Born: {subj.birthDate} {subj.category ? `• ${subj.category}` : ""}
                          </div>
                        </div>
                      </div>
                      <div
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? "bg-emerald-500 border-emerald-400 text-black font-bold"
                            : "border-zinc-700 bg-zinc-900"
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 2: Age Ranges Configuration */}
          <div className="bg-zinc-900/60 p-4 rounded-xl border border-zinc-800/80 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Hourglass className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-bold text-white font-mono uppercase tracking-wider">
                  2. Age Range Criteria
                </span>
                <span className="text-[11px] text-zinc-400 font-mono">
                  ({config.ranges.length} active {config.ranges.length === 1 ? "range" : "ranges"})
                </span>
              </div>
              <button
                type="button"
                onClick={addAgeRange}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-mono font-bold transition-all cursor-pointer active:scale-95 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Another Age Range</span>
              </button>
            </div>

            {/* Quick Presets Row */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[10px] font-mono text-zinc-400 block font-semibold">
                Quick Milestone Presets (Click to apply to first range):
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {QUICK_AGE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      if (config.ranges.length > 0) {
                        applyPresetToRange(config.ranges[0].id, p);
                      }
                    }}
                    className="px-2 py-1 rounded bg-zinc-950 hover:bg-zinc-850 border border-zinc-800 hover:border-amber-500/50 text-zinc-300 hover:text-amber-300 text-[11px] font-mono transition-all cursor-pointer active:scale-95 shadow-xs"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Multiple Age Ranges List */}
            <div className="space-y-3 pt-2 border-t border-zinc-850">
              {config.ranges.map((range, index) => (
                <div
                  key={range.id}
                  className="bg-zinc-950/80 p-3.5 rounded-xl border border-zinc-800 space-y-3 relative group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-300 font-mono flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 flex items-center justify-center text-[10px]">
                        {index + 1}
                      </span>
                      <span>Age Range {index + 1}</span>
                    </span>
                    {config.ranges.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeAgeRange(range.id)}
                        className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-red-950/40 transition-colors"
                        title="Remove this age range"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Mode & Stepper Inputs */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                    {/* FROM AGE */}
                    <div className="bg-zinc-900/80 p-2.5 rounded-lg border border-zinc-800/80 space-y-1.5">
                      <span className="text-[11px] font-bold text-emerald-400 font-mono block">
                        FROM Age:
                      </span>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1">
                          <label className="text-[10px] text-zinc-400 font-mono">Years:</label>
                          <input
                            type="number"
                            min="0"
                            max="120"
                            value={range.fromYears}
                            onChange={(e) =>
                              updateAgeRange(range.id, { fromYears: Math.max(0, parseInt(e.target.value, 10) || 0) })
                            }
                            className="w-16 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-white text-center"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <label className="text-[10px] text-zinc-400 font-mono">Months:</label>
                          <input
                            type="number"
                            min="0"
                            max="11"
                            value={range.fromMonths}
                            onChange={(e) =>
                              updateAgeRange(range.id, { fromMonths: Math.max(0, Math.min(11, parseInt(e.target.value, 10) || 0)) })
                            }
                            className="w-14 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-white text-center"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <label className="text-[10px] text-zinc-400 font-mono">Days:</label>
                          <input
                            type="number"
                            min="0"
                            max="31"
                            value={range.fromDays || 0}
                            onChange={(e) =>
                              updateAgeRange(range.id, { fromDays: Math.max(0, Math.min(31, parseInt(e.target.value, 10) || 0)) })
                            }
                            className="w-14 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-white text-center"
                          />
                        </div>
                      </div>
                    </div>

                    {/* TO AGE */}
                    <div className="bg-zinc-900/80 p-2.5 rounded-lg border border-zinc-800/80 space-y-1.5">
                      <span className="text-[11px] font-bold text-amber-400 font-mono block">
                        TO Age (Inclusive):
                      </span>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1">
                          <label className="text-[10px] text-zinc-400 font-mono">Years:</label>
                          <input
                            type="number"
                            min="0"
                            max="120"
                            value={range.toYears}
                            onChange={(e) =>
                              updateAgeRange(range.id, { toYears: Math.max(0, parseInt(e.target.value, 10) || 0) })
                            }
                            className="w-16 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-white text-center"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <label className="text-[10px] text-zinc-400 font-mono">Months:</label>
                          <input
                            type="number"
                            min="0"
                            max="11"
                            value={range.toMonths}
                            onChange={(e) =>
                              updateAgeRange(range.id, { toMonths: Math.max(0, Math.min(11, parseInt(e.target.value, 10) || 0)) })
                            }
                            className="w-14 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-white text-center"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <label className="text-[10px] text-zinc-400 font-mono">Days:</label>
                          <input
                            type="number"
                            min="0"
                            max="31"
                            value={range.toDays || 0}
                            onChange={(e) =>
                              updateAgeRange(range.id, { toDays: Math.max(0, Math.min(31, parseInt(e.target.value, 10) || 0)) })
                            }
                            className="w-14 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-white text-center"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* SECTION 3: Calculated Date Range Preview Summary */}
          {computedWindows.length > 0 && (
            <div className="bg-zinc-900/60 p-4 rounded-xl border border-zinc-800/80 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-300 font-mono">
                <Sparkles className="w-4 h-4 text-blue-400" />
                <span>Computed Calendar Windows ({computedWindows.length} Target Windows)</span>
              </div>
              <p className="text-[11px] text-zinc-400 font-mono">
                Videos recorded within any of the following calendar timeframes will match:
              </p>
              <div className="flex items-center gap-2 flex-wrap max-h-[20vh] overflow-y-auto pr-1">
                {computedWindows.map((w, idx) => (
                  <div
                    key={idx}
                    className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] font-mono flex items-center gap-1.5 shadow-xs"
                  >
                    <span className="font-bold text-emerald-400">{w.subjectName}:</span>
                    <span className="text-zinc-300">{w.startDateStr} &ndash; {w.endDateStr}</span>
                    <span className="text-[10px] text-amber-300/80">({w.rangeLabel})</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClear();
              setConfig({ ...config, enabled: false });
              saveAgeSearchConfig({ ...config, enabled: false });
              onClose();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-red-300 border border-zinc-800 hover:border-red-900/50 text-xs font-mono transition-colors cursor-pointer active:scale-95"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Clear / Disable Age Search</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 text-xs font-mono font-medium transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const applied = { ...config, enabled: true };
                setConfig(applied);
                saveAgeSearchConfig(applied);
                onApply(applied);
                onClose();
              }}
              className="flex items-center gap-1.5 px-5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-mono font-bold text-xs shadow-[0_0_15px_rgba(245,158,11,0.3)] transition-all cursor-pointer active:scale-95"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>Apply Age Search</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
export default AgeSearchModal;
