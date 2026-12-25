import React, { useState, useEffect } from "react";
import {
  X,
  Plus,
  Trash2,
  Download,
  Upload,
  Calendar,
  Ruler,
  Scale,
  Sparkles,
  FileSpreadsheet,
  FileText,
  AlertCircle,
  TrendingUp,
} from "lucide-react";
import {
  GrowthDataPoint,
  HeightUnit,
  WeightUnit,
  cmToInches,
  inchesToCm,
  kgToLbs,
  lbsToKg,
  formatHeight,
  formatWeight,
  exportGrowthDataToCsv,
  parseGrowthDataFromCsv,
  parseGrowthDataFromJson,
  getAgeMonths,
  getWHOReferenceAtAge,
} from "../growthTrackingUtils";
import { safeLocalStorage, safeAlert } from "../utils";

interface GrowthDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  memberName: string;
  birthDate: string; // YYYY-MM-DD
  growthData: GrowthDataPoint[];
  onSaveGrowthData: (updatedPoints: GrowthDataPoint[]) => void;
  initialHeightUnit?: HeightUnit;
  initialWeightUnit?: WeightUnit;
  onHeightUnitChange?: (unit: HeightUnit) => void;
  onWeightUnitChange?: (unit: WeightUnit) => void;
}

export const GrowthDataModal: React.FC<GrowthDataModalProps> = ({
  isOpen,
  onClose,
  memberName,
  birthDate,
  growthData,
  onSaveGrowthData,
  initialHeightUnit,
  initialWeightUnit,
  onHeightUnitChange,
  onWeightUnitChange,
}) => {
  const [points, setPoints] = useState<GrowthDataPoint[]>(() => [...(growthData || [])]);

  // Independent Height and Weight Units
  const [heightUnit, setHeightUnit] = useState<HeightUnit>(() => {
    if (initialHeightUnit) return initialHeightUnit;
    try {
      const saved = safeLocalStorage.getItem("stitch_dvr_growth_chart_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.heightUnit === "in" || parsed.heightUnit === "cm") return parsed.heightUnit;
        if (parsed.unitSystem === "metric") return "cm";
      }
    } catch {}
    return "in";
  });

  const [weightUnit, setWeightUnit] = useState<WeightUnit>(() => {
    if (initialWeightUnit) return initialWeightUnit;
    try {
      const saved = safeLocalStorage.getItem("stitch_dvr_growth_chart_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.weightUnit === "lbs" || parsed.weightUnit === "kg") return parsed.weightUnit;
        if (parsed.unitSystem === "metric") return "kg";
      }
    } catch {}
    return "lbs";
  });

  const handleUpdateHeightUnit = (unit: HeightUnit) => {
    setHeightUnit(unit);
    onHeightUnitChange?.(unit);
    try {
      const saved = safeLocalStorage.getItem("stitch_dvr_growth_chart_settings");
      const parsed = saved ? JSON.parse(saved) : {};
      const updated = { ...parsed, heightUnit: unit };
      safeLocalStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
    } catch {}
  };

  const handleUpdateWeightUnit = (unit: WeightUnit) => {
    setWeightUnit(unit);
    onWeightUnitChange?.(unit);
    try {
      const saved = safeLocalStorage.getItem("stitch_dvr_growth_chart_settings");
      const parsed = saved ? JSON.parse(saved) : {};
      const updated = { ...parsed, weightUnit: unit };
      safeLocalStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
    } catch {}
  };

  // WHO Curve Selection: Female (Girls) vs Male (Boys)
  const [whoGender, setWhoGender] = useState<"female" | "male">("female");

  useEffect(() => {
    try {
      const saved = safeLocalStorage.getItem("stitch_dvr_growth_chart_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.whoCurveSelection === "male" || parsed.whoCurveSelection === "female") {
          setWhoGender(parsed.whoCurveSelection);
        }
      }
    } catch {}
  }, []);

  const handleUpdateWhoGender = (gender: "female" | "male") => {
    setWhoGender(gender);
    try {
      const saved = safeLocalStorage.getItem("stitch_dvr_growth_chart_settings");
      const parsed = saved ? JSON.parse(saved) : {};
      const updated = { ...parsed, whoCurveSelection: gender };
      safeLocalStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
    } catch {}
  };

  // Manual entry form state
  const [newDate, setNewDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [newHeight, setNewHeight] = useState<string>("");
  const [newWeight, setNewWeight] = useState<string>("");
  const [newNotes, setNewNotes] = useState<string>("");

  // Bulk import state
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importPasteText, setImportPasteText] = useState("");
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAddDataPoint = (e?: React.FormEvent) => {
    e?.preventDefault();
    const hVal = parseFloat(newHeight);
    const wVal = parseFloat(newWeight);

    if (!newDate) {
      safeAlert("Please select a date for the measurement.");
      return;
    }
    if (isNaN(hVal) || hVal <= 0) {
      safeAlert("Please enter a valid height measurement.");
      return;
    }
    if (isNaN(wVal) || wVal <= 0) {
      safeAlert("Please enter a valid weight measurement.");
      return;
    }

    // Convert to canonical metric storage (cm, kg) based on independent units
    const heightCm = heightUnit === "in" ? inchesToCm(hVal) : hVal;
    const weightKg = weightUnit === "lbs" ? lbsToKg(wVal) : wVal;

    const newPoint: GrowthDataPoint = {
      id: `gp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      date: newDate,
      heightCm: Number(heightCm.toFixed(1)),
      weightKg: Number(weightKg.toFixed(1)),
      notes: newNotes.trim() || undefined,
    };

    const updated = [...points, newPoint].sort((a, b) => a.date.localeCompare(b.date));
    setPoints(updated);
    onSaveGrowthData(updated);

    // Reset inputs
    setNewHeight("");
    setNewWeight("");
    setNewNotes("");
  };

  const handleDeletePoint = (id: string) => {
    const updated = points.filter((p) => p.id !== id);
    setPoints(updated);
    onSaveGrowthData(updated);
  };

  const handleClearAll = () => {
    if (points.length === 0) return;
    if (window.confirm("Are you sure you want to clear all recorded measurements for this member?")) {
      setPoints([]);
      onSaveGrowthData([]);
    }
  };

  const handleExportClick = () => {
    if (points.length === 0) {
      // Export template file with current units
      exportGrowthDataToCsv([], true, heightUnit, weightUnit);
    } else {
      // Export actual recorded measurements with current units
      exportGrowthDataToCsv(points, false, heightUnit, weightUnit);
    }
  };


  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (!content) return;

      let parsed: GrowthDataPoint[] = [];
      if (file.name.endsWith(".json")) {
        parsed = parseGrowthDataFromJson(content);
      } else {
        parsed = parseGrowthDataFromCsv(content);
      }

      if (parsed.length > 0) {
        // Merge or replace
        const combined = [...points];
        parsed.forEach((p) => {
          // If a point with exact date already exists, update it, otherwise append
          const existingIdx = combined.findIndex((cp) => cp.date === p.date);
          if (existingIdx !== -1) {
            combined[existingIdx] = p;
          } else {
            combined.push(p);
          }
        });
        const sorted = combined.sort((a, b) => a.date.localeCompare(b.date));
        setPoints(sorted);
        onSaveGrowthData(sorted);
        setImportFeedback(`✅ Successfully imported ${parsed.length} measurement points!`);
        setTimeout(() => {
          setImportFeedback(null);
          setIsImportModalOpen(false);
        }, 1200);
      } else {
        setImportFeedback("⚠️ Could not parse valid rows. Please check headers and date format.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleApplyPasteImport = () => {
    if (!importPasteText.trim()) return;

    let parsed: GrowthDataPoint[] = [];
    if (importPasteText.trim().startsWith("[") || importPasteText.trim().startsWith("{")) {
      parsed = parseGrowthDataFromJson(importPasteText);
    } else {
      parsed = parseGrowthDataFromCsv(importPasteText);
    }

    if (parsed.length > 0) {
      const combined = [...points];
      parsed.forEach((p) => {
        const existingIdx = combined.findIndex((cp) => cp.date === p.date);
        if (existingIdx !== -1) {
          combined[existingIdx] = p;
        } else {
          combined.push(p);
        }
      });
      const sorted = combined.sort((a, b) => a.date.localeCompare(b.date));
      setPoints(sorted);
      onSaveGrowthData(sorted);
      setImportFeedback(`✅ Successfully imported ${parsed.length} measurement points!`);
      setTimeout(() => {
        setImportFeedback(null);
        setIsImportModalOpen(false);
        setImportPasteText("");
      }, 1200);
    } else {
      setImportFeedback("⚠️ Could not parse valid rows from text. Check date & number formatting.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[400] bg-black/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 select-none animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-zinc-950 border border-zinc-750 rounded-2xl w-full max-w-2xl max-h-[90vh] shadow-2xl flex flex-col overflow-hidden text-zinc-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-pink-500/20 border border-pink-500/40 flex items-center justify-center text-pink-400 shadow-sm">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-white">
                  Growth Tracking: {memberName || "Child"}
                </h3>
                <span className="text-[10px] bg-pink-950/70 text-pink-300 font-mono font-bold px-2 py-0.5 rounded-full border border-pink-700/60">
                  {points.length} {points.length === 1 ? "Record" : "Records"}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 font-sans">
                Record height and weight checkpoints. Stitch DVR compares data with WHO/CDC curves to extrapolate growth.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs">
          {/* Action Ribbon: Independent Unit Switchers (Height & Weight) + Import + Export */}
          <div className="flex items-center justify-between flex-wrap gap-2.5 pb-2.5 border-b border-zinc-800/80">
            {/* Independent Unit Switchers */}
            <div className="flex items-center flex-wrap gap-2">
              {/* Height Unit Selection */}
              <div className="flex items-center gap-1 bg-zinc-900 px-1.5 py-1 rounded-lg border border-zinc-800 shadow-xs">
                <span className="text-[10px] font-mono text-sky-400 font-bold flex items-center gap-1 pr-1">
                  <Ruler className="w-3 h-3 text-sky-400" />
                  <span>Height:</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleUpdateHeightUnit("in")}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    heightUnit === "in"
                      ? "bg-sky-600 text-white shadow-xs"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  in
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateHeightUnit("cm")}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    heightUnit === "cm"
                      ? "bg-sky-600 text-white shadow-xs"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  cm
                </button>
              </div>

              {/* Weight Unit Selection */}
              <div className="flex items-center gap-1 bg-zinc-900 px-1.5 py-1 rounded-lg border border-zinc-800 shadow-xs">
                <span className="text-[10px] font-mono text-pink-400 font-bold flex items-center gap-1 pr-1">
                  <Scale className="w-3 h-3 text-pink-400" />
                  <span>Weight:</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleUpdateWeightUnit("lbs")}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    weightUnit === "lbs"
                      ? "bg-pink-600 text-white shadow-xs"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  lbs
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateWeightUnit("kg")}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    weightUnit === "kg"
                      ? "bg-pink-600 text-white shadow-xs"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  kg
                </button>
              </div>

              {/* WHO Curve Selection: Male / Female */}
              <div className="flex items-center gap-1 bg-zinc-900 px-1.5 py-1 rounded-lg border border-zinc-800 shadow-xs">
                <span className="text-[10px] font-mono text-emerald-400 font-bold flex items-center gap-1 pr-1">
                  <span>WHO Curve:</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleUpdateWhoGender("female")}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    whoGender === "female"
                      ? "bg-pink-600 text-white shadow-xs"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Female (Girls)
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateWhoGender("male")}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    whoGender === "male"
                      ? "bg-sky-600 text-white shadow-xs"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Male (Boys)
                </button>
              </div>
            </div>

            {/* Import & Export buttons */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-750 text-zinc-300 hover:text-white text-[11px] font-mono font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Bulk import CSV or JSON data"
              >
                <Upload className="w-3.5 h-3.5 text-blue-400" />
                <span>Bulk Import</span>
              </button>

              <button
                type="button"
                onClick={handleExportClick}
                className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-750 text-zinc-300 hover:text-white text-[11px] font-mono font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                title={
                  points.length === 0
                    ? `Download template CSV file in ${heightUnit} and ${weightUnit}`
                    : `Export recorded data in ${heightUnit} & ${weightUnit}`
                }
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>{points.length === 0 ? "Export (Template)" : "Export CSV"}</span>
              </button>

              {points.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="p-1 rounded-lg bg-zinc-900 hover:bg-red-950/60 border border-zinc-800 hover:border-red-800/80 text-zinc-400 hover:text-red-300 transition-colors cursor-pointer"
                  title="Clear all records"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Add Data Point Form */}
          <form
            onSubmit={handleAddDataPoint}
            className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between text-[11px] font-mono text-pink-300 font-bold uppercase tracking-wider">
              <span className="flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-pink-400" />
                <span>Add Growth Checkpoint</span>
              </span>
              <span className="text-[10px] text-zinc-400 font-normal">
                Units: <strong className="text-sky-300">{heightUnit === "in" ? "Inches (in)" : "Centimeters (cm)"}</strong> &bull; <strong className="text-pink-300">{weightUnit === "lbs" ? "Pounds (lbs)" : "Kilograms (kg)"}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              {/* Date */}
              <div className="space-y-1">
                <label className="text-[10px] font-mono text-zinc-400 block font-semibold">
                  Date Measured
                </label>
                <div className="relative">
                  <input
                    type="date"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-pink-500"
                    required
                  />
                </div>
              </div>

              {/* Height */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <label className="text-zinc-400 font-semibold flex items-center gap-1">
                    <span>Height</span>
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleUpdateHeightUnit("in")}
                      className={`text-[9px] px-1 py-0.2 rounded font-bold cursor-pointer ${
                        heightUnit === "in" ? "bg-sky-500/30 text-sky-300 border border-sky-500/50" : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      in
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateHeightUnit("cm")}
                      className={`text-[9px] px-1 py-0.2 rounded font-bold cursor-pointer ${
                        heightUnit === "cm" ? "bg-sky-500/30 text-sky-300 border border-sky-500/50" : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      cm
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  step="0.1"
                  min="5"
                  max="250"
                  placeholder={heightUnit === "in" ? "e.g. 32.5" : "e.g. 82.5"}
                  value={newHeight}
                  onChange={(e) => setNewHeight(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-sky-500"
                  required
                />
              </div>

              {/* Weight */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <label className="text-zinc-400 font-semibold flex items-center gap-1">
                    <span>Weight</span>
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleUpdateWeightUnit("lbs")}
                      className={`text-[9px] px-1 py-0.2 rounded font-bold cursor-pointer ${
                        weightUnit === "lbs" ? "bg-pink-500/30 text-pink-300 border border-pink-500/50" : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      lbs
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateWeightUnit("kg")}
                      className={`text-[9px] px-1 py-0.2 rounded font-bold cursor-pointer ${
                        weightUnit === "kg" ? "bg-pink-500/30 text-pink-300 border border-pink-500/50" : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      kg
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="200"
                  placeholder={weightUnit === "lbs" ? "e.g. 24.5" : "e.g. 11.1"}
                  value={newWeight}
                  onChange={(e) => setNewWeight(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-pink-500"
                  required
                />
              </div>

              {/* Notes / Action */}
              <div className="space-y-1 sm:col-span-1 flex flex-col justify-end">
                <button
                  type="submit"
                  className="w-full py-1.5 px-3 bg-pink-600 hover:bg-pink-500 active:scale-95 text-white font-bold font-mono text-xs rounded-lg transition-all shadow-md shadow-pink-600/20 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Point</span>
                </button>
              </div>
            </div>

            {/* Optional Notes */}
            <div className="pt-0.5">
              <input
                type="text"
                placeholder="Optional notes (e.g. 18-month pediatrician checkup, summer vacation weigh-in)"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="w-full bg-zinc-950/80 border border-zinc-800 rounded-lg px-2.5 py-1 text-[11px] font-sans text-zinc-300 focus:outline-none focus:border-zinc-600"
              />
            </div>
          </form>

          {/* Measurements List Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
              <span className="font-semibold uppercase tracking-wider">Recorded History ({points.length})</span>
              {points.length > 0 && (
                <span className="text-[10px] text-zinc-500">
                  Sorted chronologically from birth date ({birthDate || "unspecified"})
                </span>
              )}
            </div>

            {points.length === 0 ? (
              <div className="bg-zinc-900/30 border border-dashed border-zinc-800 rounded-xl p-8 text-center flex flex-col items-center justify-center gap-2">
                <FileSpreadsheet className="w-8 h-8 text-zinc-600 mb-1" />
                <span className="text-zinc-300 font-medium">No growth data recorded yet</span>
                <p className="text-zinc-500 text-[11px] max-w-sm leading-relaxed">
                  Add height and weight measurements above or click{" "}
                  <strong className="text-zinc-400">Export (Template)</strong> to download a sample CSV file, fill it
                  in, and import it here.
                </p>
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={handleExportClick}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-mono font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Download Template CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsImportModalOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-pink-950/60 hover:bg-pink-900/70 text-pink-300 border border-pink-700/60 text-xs font-mono font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-pink-400" />
                    <span>Bulk Import CSV / JSON</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="border border-zinc-800 rounded-xl overflow-hidden bg-zinc-950/60 max-h-60 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 bg-zinc-900/90 font-mono text-[10px] text-zinc-400 uppercase tracking-wider">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Age</th>
                      <th className="py-2 px-3">Height ({heightUnit})</th>
                      <th className="py-2 px-3">Weight ({weightUnit})</th>
                      <th className="py-2 px-3">Notes</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-850 font-mono text-[11px]">
                    {points.map((pt) => {
                      const ageMonths = birthDate ? Math.max(0, getAgeMonths(birthDate, pt.date)) : 0;
                      const ageYears = Math.floor(ageMonths / 12);
                      const remMonths = Math.floor(ageMonths % 12);
                      const ageLabel =
                        ageYears > 0 ? `${ageYears}y ${remMonths}m` : `${remMonths} mos`;

                      return (
                        <tr key={pt.id} className="hover:bg-zinc-900/50 transition-colors">
                          <td className="py-2 px-3 text-white font-bold">{pt.date}</td>
                          <td className="py-2 px-3 text-zinc-400">{ageLabel}</td>
                          <td className="py-2 px-3 text-sky-300">
                            {formatHeight(pt.heightCm, heightUnit)}
                          </td>
                          <td className="py-2 px-3 text-pink-300">
                            {formatWeight(pt.weightKg, weightUnit)}
                          </td>
                          <td className="py-2 px-3 text-zinc-400 font-sans truncate max-w-[150px]">
                            {pt.notes || "N/A"}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeletePoint(pt.id)}
                              className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-red-950/40 transition-colors cursor-pointer"
                              title="Delete measurement"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <Sparkles className="w-3.5 h-3.5 text-pink-400" />
            <span>Extrapolates using WHO & CDC percentile standards</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>

      {/* Bulk Import Submodal */}
      {isImportModalOpen && (
        <div
          className="fixed inset-0 z-[450] bg-black/80 flex items-center justify-center p-3 animate-in fade-in duration-100"
          onClick={() => setIsImportModalOpen(false)}
        >
          <div
            className="bg-zinc-950 border border-zinc-700 rounded-2xl w-full max-w-lg p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-pink-400" />
                <h4 className="text-sm font-bold text-white">Bulk Import Growth Checkpoints</h4>
              </div>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {importFeedback && (
              <div className="p-2.5 rounded-lg bg-pink-950/60 border border-pink-800/80 text-pink-200 text-xs font-mono">
                {importFeedback}
              </div>
            )}

            <div className="space-y-3 text-xs text-zinc-300">
              <div>
                <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block font-bold mb-1">
                  Option 1: Upload CSV or JSON File
                </label>
                <label className="border border-dashed border-zinc-700 hover:border-pink-500 rounded-xl p-4 flex flex-col items-center justify-center gap-1.5 cursor-pointer bg-zinc-900/50 hover:bg-zinc-900 transition-colors">
                  <FileText className="w-6 h-6 text-pink-400" />
                  <span className="text-zinc-200 font-medium">Click to select .CSV or .JSON file</span>
                  <span className="text-[10px] text-zinc-500 font-mono">Accepts Date, Height, Weight columns</span>
                  <input
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block font-bold mb-1">
                  Option 2: Paste CSV or JSON Text
                </label>
                <textarea
                  rows={4}
                  value={importPasteText}
                  onChange={(e) => setImportPasteText(e.target.value)}
                  placeholder={`Date,Height,Weight\n2022-01-15,75.5,9.8\n2022-07-15,82.0,11.2\n2023-01-15,87.5,12.5`}
                  className="w-full bg-zinc-900 border border-zinc-750 rounded-lg p-2.5 font-mono text-[11px] text-zinc-200 focus:outline-none focus:border-pink-500"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleExportClick}
                  className="text-pink-400 hover:underline text-[11px] font-mono flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  <span>Download Sample Template</span>
                </button>
                <button
                  type="button"
                  onClick={handleApplyPasteImport}
                  className="px-4 py-1.5 bg-pink-600 hover:bg-pink-500 text-white rounded-lg font-bold text-xs font-mono transition-colors cursor-pointer"
                >
                  Parse & Import
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
