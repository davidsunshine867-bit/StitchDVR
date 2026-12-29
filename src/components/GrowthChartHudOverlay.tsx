import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import {
  X,
  Move,
  Sliders,
  TrendingUp,
  Calendar,
  Layers,
  Palette,
  Check,
  ChevronDown,
  ArrowUp,
  ArrowDown,
  Sparkles,
  Ruler,
  Scale,
  RotateCcw,
  Eye,
  EyeOff,
  GripVertical,
  ExternalLink,
  Plus,
  Minus,
} from "lucide-react";
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
  Legend,
} from "chart.js";
import { usePlayerConfigStorage } from "../utils/playerConfigStore";
import { OverlayBounds } from "./DateTimeHudOverlay";
import {
  GrowthDataPoint,
  GrowthChartSettings,
  DEFAULT_GROWTH_SETTINGS,
  processAndExtrapolateGrowthData,
  getInterpolatedMeasurementAtTimestamp,
  formatHeight,
  formatWeight,
  formatInchesToUSStandard,
  cmToInches,
  kgToLbs,
  HeightUnit,
  WeightUnit,
} from "../growthTrackingUtils";
import { AgeClockSubject, DEFAULT_SUBJECTS } from "./AgeClockHudOverlay";

// Register Chart.js components
Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
  Legend
);

export interface GrowthChartHudOverlayProps {
  timestamp: number; // Current video playback timestamp (ms)
  isOpen: boolean;
  onClose: () => void;
  activeSubject?: AgeClockSubject | null;
  onBoundsChange?: (bounds: OverlayBounds | null) => void;
  onMenuOpenChange?: (isOpen: boolean) => void;
  isExpandedMode?: boolean;
}

export const GRAPH_STYLE_THEMES: {
  id: GrowthChartSettings["style"];
  label: string;
  bgClass: string;
  gridColor: string;
  textColor: string;
}[] = [
  {
    id: "modern-hud",
    label: "Modern Dark HUD",
    bgClass: "bg-zinc-955/95 border-zinc-700/80 shadow-2xl backdrop-blur-md",
    gridColor: "rgba(255, 255, 255, 0.08)",
    textColor: "#94a3b8",
  },
  {
    id: "cyber-neon",
    label: "Cyber Neon Glow",
    bgClass: "bg-black/95 border-emerald-500/60 shadow-[0_0_25px_rgba(16,185,129,0.25)] backdrop-blur-md",
    gridColor: "rgba(16, 185, 129, 0.15)",
    textColor: "#34d399",
  },
  {
    id: "scientific-grid",
    label: "Scientific Grid",
    bgClass: "bg-slate-950/95 border-cyan-500/50 shadow-2xl backdrop-blur-md",
    gridColor: "rgba(34, 211, 238, 0.15)",
    textColor: "#67e8f9",
  },
  {
    id: "playful-pastel",
    label: "Playful Pastel",
    bgClass: "bg-zinc-900/95 border-pink-500/40 shadow-2xl backdrop-blur-md",
    gridColor: "rgba(244, 114, 182, 0.12)",
    textColor: "#f472b6",
  },
  {
    id: "minimal-clean",
    label: "Minimalist Glass",
    bgClass: "bg-black/75 border-white/20 shadow-xl backdrop-blur-md",
    gridColor: "rgba(255, 255, 255, 0.05)",
    textColor: "#cbd5e1",
  },
];

interface StackGroup {
  id: string;
  memberIds: string[]; // Ordered list of members: top, middle, bottom...
  xPercent: number;
  yPercent: number;
  width?: number;
}

interface LayoutState {
  groups: StackGroup[];
  independentPositions: Record<string, { xPercent: number; yPercent: number }>;
  independentSizes: Record<string, { width: number; height: number }>;
}

/**
 * Single Member Chart Card View
 * Renders graph canvas, status, or (No Data, Note: Add in member edit menu.)
 */
const SingleMemberChartCard: React.FC<{
  subject: AgeClockSubject;
  timestamp: number;
  settings: GrowthChartSettings;
  activeTheme: typeof GRAPH_STYLE_THEMES[0];
  isStacked?: boolean;
  onOpenEditModal: (subjectId: string) => void;
  onCloseMember: (subjectId: string) => void;
  onUnstackMember?: (subjectId: string) => void;
  onMoveUp?: (subjectId: string) => void;
  onMoveDown?: (subjectId: string) => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onStartDragCard?: (e: React.MouseEvent, subjectId: string) => void;
}> = ({
  subject,
  timestamp,
  settings,
  activeTheme,
  isStacked = false,
  onOpenEditModal,
  onCloseMember,
  onUnstackMember,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  onStartDragCard,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartInstanceRef = useRef<Chart | null>(null);

  const hasData = Boolean(subject.growthData && subject.growthData.length > 0);
  const userGrowthPoints: GrowthDataPoint[] = subject.growthData || [];
  const birthDateStr = subject.birthDate || "";

  // Units
  const heightUnit: HeightUnit = subject.heightUnit || settings.heightUnit || (settings.unitSystem === "metric" ? "cm" : "in");
  const weightUnit: WeightUnit = subject.weightUnit || settings.weightUnit || (settings.unitSystem === "metric" ? "kg" : "lbs");
  const isHeightInches = heightUnit === "in";
  const isWeightLbs = weightUnit === "lbs";
  const heightUnitLabel = isHeightInches ? "in" : "cm";
  const weightUnitLabel = isWeightLbs ? "lbs" : "kg";

  // WHO Gender Selection: Boys (Male) vs Girls (Female)
  const whoGender = subject.whoGender || settings.whoCurveSelection || "female";

  // Font Size Selection
  const defaultSizes: Record<string, number> = { small: 8, medium: 10, large: 12, xlarge: 14 };
  const tickFontSize = typeof settings.numericFontSize === "number" && settings.numericFontSize > 0
    ? settings.numericFontSize
    : (defaultSizes[settings.fontSize || "medium"] ?? 10);

  const customRange = useMemo(() => {
    if (settings.dateRangeMode === "custom") {
      const startTs = settings.customStartDate ? new Date(`${settings.customStartDate}T00:00:00`).getTime() : undefined;
      const endTs = settings.customEndDate ? new Date(`${settings.customEndDate}T23:59:59`).getTime() : undefined;
      return { startTs, endTs };
    }
    return undefined;
  }, [settings.dateRangeMode, settings.customStartDate, settings.customEndDate]);

  const timelineData = useMemo(() => {
    if (!birthDateStr || !hasData) return null;
    return processAndExtrapolateGrowthData(birthDateStr, userGrowthPoints, Date.now(), customRange, whoGender);
  }, [birthDateStr, userGrowthPoints, customRange, hasData, whoGender]);

  const currentInterpolation = useMemo(() => {
    if (!birthDateStr) {
      return { status: "pre-birth" as const, ageMonths: 0, heightCm: 0, weightKg: 0, percentileHeight: 50, percentileWeight: 50 };
    }
    const birthTs = new Date(`${birthDateStr}T00:00:00`).getTime();
    if (timestamp < birthTs) {
      return { status: "pre-birth" as const, ageMonths: 0, heightCm: 0, weightKg: 0, percentileHeight: 50, percentileWeight: 50 };
    }
    if (customRange?.endTs && timestamp > customRange.endTs) {
      return { status: "out-of-range" as const, ageMonths: 0, heightCm: 0, weightKg: 0, percentileHeight: 50, percentileWeight: 50 };
    }
    if (customRange?.startTs && timestamp < customRange.startTs) {
      return { status: "pre-birth" as const, ageMonths: 0, heightCm: 0, weightKg: 0, percentileHeight: 50, percentileWeight: 50 };
    }
    return getInterpolatedMeasurementAtTimestamp(birthDateStr, userGrowthPoints, timestamp, whoGender);
  }, [birthDateStr, userGrowthPoints, timestamp, customRange, whoGender]);

  // Chart Rendering
  useEffect(() => {
    if (!canvasRef.current || !timelineData || !hasData) return;
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;

    const labels = timelineData.curvePoints.map((p) => {
      const y = Math.floor(p.ageMonths / 12);
      const m = Math.floor(p.ageMonths % 12);
      return y > 0 ? `${y}y${m > 0 ? ` ${m}m` : ""}` : `${m}m`;
    });

    const heightValues = timelineData.curvePoints.map((p) =>
      isHeightInches ? cmToInches(p.heightCm) : p.heightCm
    );
    const weightValues = timelineData.curvePoints.map((p) =>
      isWeightLbs ? kgToLbs(p.weightKg) : p.weightKg
    );

    const whoHeightP50 = timelineData.curvePoints.map((p) =>
      isHeightInches ? cmToInches(p.heightP50) : p.heightP50
    );
    const whoWeightP50 = timelineData.curvePoints.map((p) =>
      isWeightLbs ? kgToLbs(p.weightP50) : p.weightP50
    );

    let activeHighlightIdx = -1;
    let minDiff = Infinity;
    for (let i = 0; i < timelineData.curvePoints.length; i++) {
      const diff = Math.abs(timelineData.curvePoints[i].timestamp - timestamp);
      if (diff < minDiff) {
        minDiff = diff;
        activeHighlightIdx = i;
      }
    }

    const datasets: any[] = [];

    if (settings.showPercentiles) {
      if (settings.showHeight) {
        datasets.push({
          label: `WHO Height P50 (${heightUnitLabel})`,
          data: whoHeightP50,
          borderColor: "rgba(56, 189, 248, 0.25)",
          borderWidth: 1.5,
          borderDash: [4, 4],
          pointRadius: 0,
          fill: false,
          yAxisID: "yHeight",
          tension: 0.3,
        });
      }
      if (settings.showWeight) {
        datasets.push({
          label: `WHO Weight P50 (${weightUnitLabel})`,
          data: whoWeightP50,
          borderColor: "rgba(236, 72, 153, 0.25)",
          borderWidth: 1.5,
          borderDash: [4, 4],
          pointRadius: 0,
          fill: false,
          yAxisID: "yWeight",
          tension: 0.3,
        });
      }
    }

    if (settings.showHeight) {
      datasets.push({
        label: `Height (${heightUnitLabel})`,
        data: heightValues,
        borderColor: settings.heightCurveColor,
        backgroundColor: `${settings.heightCurveColor}22`,
        borderWidth: 2.5,
        fill: false,
        pointRadius: (ctxPt: any) => (ctxPt.dataIndex === activeHighlightIdx ? 5 : 0),
        pointBackgroundColor: "#ffffff",
        pointBorderColor: settings.heightCurveColor,
        pointBorderWidth: 2.5,
        yAxisID: "yHeight",
        tension: 0.35,
      });
    }

    if (settings.showWeight) {
      datasets.push({
        label: `Weight (${weightUnitLabel})`,
        data: weightValues,
        borderColor: settings.weightCurveColor,
        backgroundColor: `${settings.weightCurveColor}22`,
        borderWidth: 2.5,
        fill: false,
        pointRadius: (ctxPt: any) => (ctxPt.dataIndex === activeHighlightIdx ? 5 : 0),
        pointBackgroundColor: "#ffffff",
        pointBorderColor: settings.weightCurveColor,
        pointBorderWidth: 2.5,
        yAxisID: "yWeight",
        tension: 0.35,
      });
    }

    const highlightCrosshairPlugin = {
      id: "growthCrosshairPlugin",
      afterDraw: (chart: any) => {
        if (activeHighlightIdx === -1) return;
        const meta = chart.getDatasetMeta(datasets.length - 1);
        if (!meta || !meta.data || !meta.data[activeHighlightIdx]) return;

        const pt = meta.data[activeHighlightIdx];
        const { x, y } = pt;
        const chartCtx = chart.ctx;
        const { top, bottom } = chart.chartArea;

        chartCtx.save();
        chartCtx.beginPath();
        chartCtx.setLineDash([3, 3]);
        chartCtx.strokeStyle = "rgba(255, 255, 255, 0.4)";
        chartCtx.lineWidth = 1;
        chartCtx.moveTo(x, top);
        chartCtx.lineTo(x, bottom);
        chartCtx.stroke();

        chartCtx.beginPath();
        chartCtx.setLineDash([]);
        chartCtx.arc(x, y, 7, 0, Math.PI * 2);
        chartCtx.fillStyle = "rgba(255, 255, 255, 0.25)";
        chartCtx.fill();
        chartCtx.strokeStyle = "#ffffff";
        chartCtx.lineWidth = 1.5;
        chartCtx.stroke();
        chartCtx.restore();
      },
    };

    if (chartInstanceRef.current) {
      chartInstanceRef.current.destroy();
    }

    chartInstanceRef.current = new Chart(ctx, {
      type: "line",
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 0 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: true,
            backgroundColor: "rgba(9, 9, 11, 0.95)",
            titleColor: "#ffffff",
            bodyColor: "#e4e4e7",
            borderColor: "rgba(255, 255, 255, 0.15)",
            borderWidth: 1,
            padding: 6,
            titleFont: { size: tickFontSize, family: "monospace" },
            bodyFont: { size: tickFontSize, family: "monospace" },
            callbacks: {
              label: (context: any) => {
                const dataset = context.dataset;
                const value = context.parsed.y;
                if (dataset.yAxisID === "yHeight") {
                  const formatted = isHeightInches
                    ? value >= 24
                      ? `${formatInchesToUSStandard(value)} (${value.toFixed(1)} in)`
                      : `${formatInchesToUSStandard(value)}`
                    : `${value.toFixed(1)} cm`;
                  return `${dataset.label || "Height"}: ${formatted}`;
                }
                if (dataset.yAxisID === "yWeight") {
                  const unit = isWeightLbs ? "lbs" : "kg";
                  return `${dataset.label || "Weight"}: ${value.toFixed(1)} ${unit}`;
                }
                return `${dataset.label || ""}: ${value}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { color: activeTheme.gridColor },
            ticks: {
              color: settings.ageAxisTextColor || activeTheme.textColor,
              font: { size: tickFontSize, family: "monospace" },
              maxTicksLimit: 6,
            },
          },
          yHeight: {
            type: "linear",
            display: settings.showHeight,
            position: "left",
            grid: { color: activeTheme.gridColor },
            ticks: {
              color: settings.heightCurveColor,
              font: { size: tickFontSize, family: "monospace" },
              maxTicksLimit: 4,
              callback: (value: any) => {
                if (isHeightInches) {
                  return formatInchesToUSStandard(Number(value));
                }
                return `${value} cm`;
              },
            },
          },
          yWeight: {
            type: "linear",
            display: settings.showWeight,
            position: "right",
            grid: {
              drawOnChartArea: !settings.showHeight,
              color: activeTheme.gridColor,
            },
            ticks: {
              color: settings.weightCurveColor,
              font: { size: tickFontSize, family: "monospace" },
              maxTicksLimit: 4,
              callback: (value: any) => `${value} ${weightUnitLabel}`,
            },
          },
        },
      },
      plugins: [highlightCrosshairPlugin],
    });

    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
        chartInstanceRef.current = null;
      }
    };
  }, [
    timelineData,
    hasData,
    timestamp,
    settings.style,
    settings.showHeight,
    settings.showWeight,
    settings.showPercentiles,
    settings.heightCurveColor,
    settings.weightCurveColor,
    settings.ageAxisTextColor,
    heightUnit,
    weightUnit,
    whoGender,
    tickFontSize,
    activeTheme,
  ]);

  return (
    <div className={`flex flex-col flex-1 min-h-0 ${isStacked ? "border-b border-white/10 pb-2 mb-2 last:border-b-0 last:pb-0 last:mb-0" : ""}`}>
      {/* Sub-header inside stacked item */}
      {isStacked && (
        <div className="flex items-center justify-between gap-1.5 pb-1 mb-1 shrink-0 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            {/* Grab handle to re-order or drag OUT to unstack */}
            {onStartDragCard && (
              <div
                onMouseDown={(e) => onStartDragCard(e, subject.id)}
                className="cursor-grab active:cursor-grabbing p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white transition-colors shrink-0"
                title="Grab to re-order in stack, or drag OUT to unstack into independent window"
              >
                <GripVertical className="w-3.5 h-3.5 text-pink-400" />
              </div>
            )}

            {/* Subject Name & Category */}
            <div className="flex items-center gap-1 min-w-0 font-bold truncate text-white">
              {subject.color && (
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: subject.color }}
                />
              )}
              <span className="truncate">{subject.name}</span>
            </div>

            <span className="text-[9px] font-mono text-zinc-300 bg-black/40 px-1 rounded border border-white/10 shrink-0">
              WHO: {whoGender === "male" ? "Male" : "Female"}
            </span>

            <span className="text-[9px] font-mono text-zinc-400 bg-black/40 px-1 rounded border border-white/10 shrink-0">
              {heightUnit} &bull; {weightUnit}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Order Shift buttons */}
            {onMoveUp && (
              <button
                type="button"
                onClick={() => onMoveUp(subject.id)}
                disabled={!canMoveUp}
                className={`p-1 rounded transition-colors ${
                  canMoveUp ? "text-zinc-300 hover:text-white hover:bg-white/10" : "text-zinc-600 opacity-40 cursor-not-allowed"
                }`}
                title="Move up in stack"
              >
                <ArrowUp className="w-3 h-3" />
              </button>
            )}
            {onMoveDown && (
              <button
                type="button"
                onClick={() => onMoveDown(subject.id)}
                disabled={!canMoveDown}
                className={`p-1 rounded transition-colors ${
                  canMoveDown ? "text-zinc-300 hover:text-white hover:bg-white/10" : "text-zinc-600 opacity-40 cursor-not-allowed"
                }`}
                title="Move down in stack"
              >
                <ArrowDown className="w-3 h-3" />
              </button>
            )}

            {/* Unstack button */}
            {onUnstackMember && (
              <button
                type="button"
                onClick={() => onUnstackMember(subject.id)}
                className="p-1 text-zinc-400 hover:text-pink-300 hover:bg-white/10 rounded transition-colors"
                title="Detach graph to independent window (or drag out)"
              >
                <ExternalLink className="w-3 h-3" />
              </button>
            )}

            {/* Close button for this member */}
            <button
              type="button"
              onClick={() => onCloseMember(subject.id)}
              className="p-1 text-zinc-400 hover:text-rose-400 hover:bg-white/10 rounded transition-colors"
              title="Close chart for this member"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Realtime Values Strip */}
      {hasData && (
        <div className="flex items-center justify-between text-[10px] font-mono py-1 px-1.5 mb-1 bg-black/30 rounded border border-white/5 shrink-0">
          <div className="flex items-center gap-2">
            {currentInterpolation.status === "valid" ? (
              <>
                {settings.showHeight && (
                  <span className="text-sky-400 font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                    <span>H: {formatHeight(currentInterpolation.heightCm, heightUnit)}</span>
                  </span>
                )}
                {settings.showWeight && (
                  <span className="text-pink-400 font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-pink-400" />
                    <span>W: {formatWeight(currentInterpolation.weightKg, weightUnit)}</span>
                  </span>
                )}
              </>
            ) : currentInterpolation.status === "pre-birth" ? (
              <span className="text-amber-400 font-semibold text-[9px]">Pre-Birth (Before birth date)</span>
            ) : (
              <span className="text-zinc-400 text-[9px]">Out of range</span>
            )}
          </div>

          {currentInterpolation.status === "valid" && (
            <span className="text-zinc-400 text-[9px]">
              ~{currentInterpolation.percentileHeight}th %tile ({whoGender === "male" ? "Boys" : "Girls"})
            </span>
          )}
        </div>
      )}

      {/* Main Canvas or (No Data, Note: Add in member edit menu.) */}
      <div className={`relative w-full ${isStacked ? "h-36 min-h-[120px]" : "flex-1 min-h-[140px]"}`}>
        {!hasData ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 border border-dashed border-zinc-700/80 rounded-xl p-3 text-center">
            <TrendingUp className="w-5 h-5 text-zinc-500 mb-1.5 stroke-[1.5]" />
            <span className="text-xs font-mono font-semibold text-zinc-300">
              (No Data, Note: Add in member edit menu.)
            </span>
            <p className="text-[10px] text-zinc-400 mt-1 max-w-xs font-sans">
              No height or weight checkpoints recorded yet for {subject.name}.
            </p>
            <button
              type="button"
              onClick={() => onOpenEditModal(subject.id)}
              className="mt-2.5 px-3 py-1 bg-pink-600/80 hover:bg-pink-500 text-white rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add in Member Edit Menu</span>
            </button>
          </div>
        ) : (
          <>
            {currentInterpolation.status === "pre-birth" && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/50 backdrop-blur-xs rounded-lg text-center p-2">
                <span className="text-[11px] font-bold text-amber-300 uppercase tracking-widest font-mono">
                  Pre-Birth
                </span>
                <span className="text-[9px] text-zinc-400 mt-0.5">
                  Recorded before {subject.name}'s birth date ({subject.birthDate})
                </span>
              </div>
            )}
            <canvas ref={canvasRef} className="w-full h-full" />
          </>
        )}
      </div>
    </div>
  );
};

export const GrowthChartHudOverlay: React.FC<GrowthChartHudOverlayProps> = ({
  timestamp,
  isOpen,
  onClose,
  activeSubject,
  onBoundsChange,
  onMenuOpenChange,
  isExpandedMode,
}) => {
  const surfaceWin = useSurfaceWindow();
  const cfgStorage = usePlayerConfigStorage();
  const didMountPersistRef = useRef(false);

  // Global settings
  const [settings, setSettings] = useState<GrowthChartSettings>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_growth_chart_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_GROWTH_SETTINGS,
          ...parsed,
          heightUnit: parsed.heightUnit || (parsed.unitSystem === "metric" ? "cm" : "in"),
          weightUnit: parsed.weightUnit || (parsed.unitSystem === "metric" ? "kg" : "lbs"),
          whoCurveSelection: parsed.whoCurveSelection || "female",
          fontSize: parsed.fontSize || "medium",
          numericFontSize: typeof parsed.numericFontSize === "number" ? parsed.numericFontSize : 10,
        };
      }
    } catch {}
    return DEFAULT_GROWTH_SETTINGS;
  });

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(settings));
  }, [settings, cfgStorage]);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail) {
        const srcNs = e.detail.sourceNamespace;
        const myNs = cfgStorage.namespace || "main";
        if (srcNs && srcNs !== myNs && !(cfgStorage.isMapPlayer && cfgStorage.syncWithMain && srcNs === "main")) {
          return;
        }
        const { sourceNamespace: _ignored, ...rest } = e.detail;
        setSettings((prev) => ({
          ...prev,
          ...rest,
          heightUnit: rest.heightUnit || prev.heightUnit || "in",
          weightUnit: rest.weightUnit || prev.weightUnit || "lbs",
          whoCurveSelection: rest.whoCurveSelection || prev.whoCurveSelection || "female",
          fontSize: rest.fontSize || prev.fontSize || "medium",
          numericFontSize: typeof rest.numericFontSize === "number" ? rest.numericFontSize : prev.numericFontSize,
        }));
      }
    };
    window.addEventListener("stitch-growth-settings-updated", handler);
    return () => window.removeEventListener("stitch-growth-settings-updated", handler);
  }, [cfgStorage]);

  // Age clock members list
  const [subjects, setSubjects] = useState<AgeClockSubject[]>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_age_clock_members");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_SUBJECTS;
  });

  const syncSubjects = useCallback(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_age_clock_members");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSubjects(parsed);
          return;
        }
      }
      setSubjects(DEFAULT_SUBJECTS);
    } catch {}
  }, [cfgStorage]);

  useEffect(() => {
    syncSubjects();
    window.addEventListener("stitch-dvr-age-clock-updated", syncSubjects);
    window.addEventListener("storage", syncSubjects);
    return () => {
      window.removeEventListener("stitch-dvr-age-clock-updated", syncSubjects);
      window.removeEventListener("storage", syncSubjects);
    };
  }, [syncSubjects]);

  // Re-sync whenever the overlay is opened so we never have stale members
  useEffect(() => {
    if (isOpen) {
      syncSubjects();
    }
  }, [isOpen, syncSubjects]);

  // Synchronize when members are enabled/disabled from Member List or Edit Member Modal
  useEffect(() => {
    const handleOverlayToggled = (e: any) => {
      syncSubjects();
      const memberId = e?.detail?.memberId;
      if (memberId) {
        // If a member was specifically enabled, ensure it is unstacked and positioned in clear view
        setLayout((prev) => {
          const newGroups = prev.groups
            .map((g) => ({ ...g, memberIds: g.memberIds.filter((id) => id !== memberId) }))
            .filter((g) => g.memberIds.length > 1);

          const defaultQuadrants = [
            { xPercent: 55, yPercent: 12 }, // Top-Right
            { xPercent: 10, yPercent: 12 }, // Top-Left
            { xPercent: 55, yPercent: 52 }, // Bottom-Right
            { xPercent: 10, yPercent: 52 }, // Bottom-Left
          ];

          // Other active positions
          const otherPositions = (Object.entries(prev.independentPositions) as [string, { xPercent: number; yPercent: number }][])
            .filter(([id]) => id !== memberId)
            .map(([, pos]) => pos);

          const existing = prev.independentPositions[memberId];
          const hasCollision = existing && otherPositions.some(
            (op) => Math.abs(op.xPercent - existing.xPercent) < 15 && Math.abs(op.yPercent - existing.yPercent) < 15
          );

          const freeQuadrant = defaultQuadrants.find(
            (dq) => !otherPositions.some((op) => Math.abs(op.xPercent - dq.xPercent) < 15 && Math.abs(op.yPercent - dq.yPercent) < 15)
          ) || defaultQuadrants[0];

          return {
            ...prev,
            groups: newGroups,
            independentPositions: {
              ...prev.independentPositions,
              [memberId]: (existing && !hasCollision) ? existing : freeQuadrant,
            },
          };
        });
      }

      const removedMemberId = e?.detail?.removedMemberId;
      if (removedMemberId) {
        setLayout((prev) => {
          const newIndep = { ...prev.independentPositions };
          delete newIndep[removedMemberId];
          const newGroups = prev.groups
            .map((g) => ({ ...g, memberIds: g.memberIds.filter((id) => id !== removedMemberId) }))
            .filter((g) => g.memberIds.length > 1);
          return {
            ...prev,
            groups: newGroups,
            independentPositions: newIndep,
          };
        });
      }
    };
    window.addEventListener("stitch-growth-overlay-toggled", handleOverlayToggled);
    return () => window.removeEventListener("stitch-growth-overlay-toggled", handleOverlayToggled);
  }, [syncSubjects]);

  // Determine enabled members: accurately respect each member's showGrowthChart setting
  const enabledSubjects = useMemo(() => {
    const eligible = subjects.filter((s) => s.category === "person" || s.category === "child");
    const explicitlyChecked = eligible.filter((s) => Boolean(s.showGrowthChart));
    if (explicitlyChecked.length > 0) {
      return explicitlyChecked;
    }
    // If none are explicitly enabled, check if ANY member has showGrowthChart explicitly defined
    const hasAnyExplicit = eligible.some((s) => s.showGrowthChart !== undefined);
    if (hasAnyExplicit) {
      // User explicitly turned off all members
      return [];
    }
    // Fallback on fresh first-run before any user choice:
    if (activeSubject && (activeSubject.category === "person" || activeSubject.category === "child")) {
      return [activeSubject];
    }
    const withData = eligible.filter((s) => s.growthData && s.growthData.length > 0);
    if (withData.length > 0) return [withData[0]];
    return eligible.slice(0, 1);
  }, [subjects, activeSubject]);

  // Layout State: Stacks & Positions
  const [layout, setLayout] = useState<LayoutState>(() => {
    try {
      const saved = cfgStorage.getItem("stitch_dvr_growth_charts_layout");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.groups && parsed.independentPositions) {
          return parsed;
        }
      }
    } catch {}
    return {
      groups: [],
      independentPositions: {},
      independentSizes: {},
    };
  });

  useEffect(() => {
    if (!didMountPersistRef.current) return;
    cfgStorage.setItem("stitch_dvr_growth_charts_layout", JSON.stringify(layout));
  }, [layout, cfgStorage]);

  useEffect(() => {
    didMountPersistRef.current = true;
  }, []);

  // Active theme style
  const activeTheme = GRAPH_STYLE_THEMES.find((t) => t.id === settings.style) || GRAPH_STYLE_THEMES[0];

  // Dragging & Stacking State
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState(false);
  const [dragHoverTarget, setDragHoverTarget] = useState<{ type: "independent" | "group"; targetId: string } | null>(null);

  // Notify parent UnifiedPlayer so viewport unclips (z-[160] overflow-visible)
  useEffect(() => {
    onMenuOpenChange?.(isSettingsMenuOpen);
  }, [isSettingsMenuOpen, onMenuOpenChange]);

  // Close Growth Graph Settings on Escape key
  useEffect(() => {
    if (!isSettingsMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsSettingsMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSettingsMenuOpen]);

  // Overlay Bounds & Autohide
  const containerRef = useRef<HTMLDivElement>(null);
  const [isMousedOver, setIsMousedOver] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);

  const resetIdleTimer = () => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (isSettingsMenuOpen) return;
    idleTimerRef.current = setTimeout(() => {
      setIsIdle(true);
    }, 2800);
  };

  const reportBounds = useCallback(() => {
    if (!containerRef.current || !isOpen) {
      onBoundsChange?.(null);
      return;
    }
    const elem = containerRef.current;
    const parent = elem.offsetParent as HTMLElement;
    if (!parent) return;

    const chartElems = elem.querySelectorAll('[id^="growth-chart-"]');
    if (chartElems.length === 0) {
      onBoundsChange?.(null);
      return;
    }

    const parentRect = parent.getBoundingClientRect();
    let minTop = Infinity, maxBottom = -Infinity, minLeft = Infinity, maxRight = -Infinity;

    chartElems.forEach((child) => {
      const r = child.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        minTop = Math.min(minTop, r.top);
        maxBottom = Math.max(maxBottom, r.bottom);
        minLeft = Math.min(minLeft, r.left);
        maxRight = Math.max(maxRight, r.right);
      }
    });

    if (minTop === Infinity) {
      onBoundsChange?.(null);
      return;
    }

    const top = minTop - parentRect.top;
    const bottom = maxBottom - parentRect.top;
    const left = minLeft - parentRect.left;
    const right = parentRect.width - (maxRight - parentRect.left);
    const isRightSide = (left + (parentRect.width - right - left) / 2) > parentRect.width / 2;

    onBoundsChange?.({
      isOpen: true,
      top,
      bottom,
      left,
      right,
      isRightSide,
    });
  }, [isOpen, onBoundsChange]);

  useEffect(() => {
    reportBounds();
  }, [reportBounds, layout]);

  // Helper to get position of an independent chart (guarantees non-overlapping layout)
  const getIndependentPosition = (subjectId: string, idx: number) => {
    const defaultPositions = [
      { xPercent: 55, yPercent: 12 }, // Top-Right (1st member)
      { xPercent: 10, yPercent: 12 }, // Top-Left (2nd member)
      { xPercent: 55, yPercent: 52 }, // Bottom-Right (3rd member)
      { xPercent: 10, yPercent: 52 }, // Bottom-Left (4th member)
      { xPercent: 32, yPercent: 32 }, // Center (5th member)
    ];

    const savedPos = layout.independentPositions[subjectId];
    if (savedPos && savedPos.xPercent !== undefined && savedPos.yPercent !== undefined) {
      // Check collision with any prior member in independentSubjects list
      const previousSubjs = independentSubjects.slice(0, idx);
      const collides = previousSubjs.some((other) => {
        const otherPos = layout.independentPositions[other.id];
        if (!otherPos) return false;
        return (
          Math.abs(savedPos.xPercent - otherPos.xPercent) < 15 &&
          Math.abs(savedPos.yPercent - otherPos.yPercent) < 15
        );
      });
      if (!collides) {
        return savedPos;
      }
    }

    return defaultPositions[idx % defaultPositions.length] || {
      xPercent: Math.min(80, 10 + (idx * 20) % 65),
      yPercent: Math.min(75, 12 + (idx * 15) % 55),
    };
  };

  // Helper to get size of an independent chart
  const getIndependentSize = (subjectId: string) => {
    return layout.independentSizes[subjectId] || { width: 460, height: 280 };
  };

  // Turn off Growth Chart for a member
  const handleCloseMember = (subjectId: string) => {
    const updated = subjects.map((s) => (s.id === subjectId ? { ...s, showGrowthChart: false } : s));
    setSubjects(updated);
    cfgStorage.setItem("stitch_dvr_age_clock_members", JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent("stitch-dvr-age-clock-updated"));

    // Remove from any stack group
    setLayout((prev) => ({
      ...prev,
      groups: prev.groups
        .map((g) => ({ ...g, memberIds: g.memberIds.filter((id) => id !== subjectId) }))
        .filter((g) => g.memberIds.length > 1),
    }));

    const remaining = updated.filter((s) => (s.category === "person" || s.category === "child") && s.showGrowthChart);
    if (remaining.length === 0) {
      onClose();
    }
  };

  const handleOpenEditModal = (subjectId: string) => {
    window.dispatchEvent(new CustomEvent("stitch-open-member-edit", { detail: { memberId: subjectId } }));
  };

  // Drag handler for an Independent Chart
  const handleDragIndependentStart = (
    e: React.MouseEvent,
    subjectId: string,
    currentPos: { xPercent: number; yPercent: number },
    elementRef: HTMLElement | null
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (!elementRef) return;
    const parent = elementRef.offsetParent as HTMLElement;
    if (!parent) return;

    const parentRect = parent.getBoundingClientRect();
    const elemRect = elementRef.getBoundingClientRect();
    const grabOffsetX = e.clientX - elemRect.left;
    const grabOffsetY = e.clientY - elemRect.top;

    let latestXPercent = currentPos.xPercent;
    let latestYPercent = currentPos.yPercent;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const newLeftPx = Math.max(0, Math.min(parentRect.width - elemRect.width, moveEvent.clientX - parentRect.left - grabOffsetX));
      const newTopPx = Math.max(0, Math.min(parentRect.height - elemRect.height, moveEvent.clientY - parentRect.top - grabOffsetY));

      latestXPercent = Math.max(1, Math.min(99, Number(((newLeftPx / parentRect.width) * 100).toFixed(2))));
      latestYPercent = Math.max(1, Math.min(99, Number(((newTopPx / parentRect.height) * 100).toFixed(2))));

      setLayout((prev) => ({
        ...prev,
        independentPositions: {
          ...prev.independentPositions,
          [subjectId]: { xPercent: latestXPercent, yPercent: latestYPercent },
        },
      }));

      // Check collision with other independent charts or groups
      const currentCenterX = newLeftPx + elemRect.width / 2;
      const currentCenterY = newTopPx + elemRect.height / 2;

      let foundTarget: { type: "independent" | "group"; targetId: string } | null = null;

      const otherIndependents = enabledSubjects.filter((s) => {
        if (s.id === subjectId) return false;
        return !layout.groups.some((g) => g.memberIds.includes(s.id));
      });

      for (const other of otherIndependents) {
        const otherEl = surfaceWin.document.getElementById(`growth-chart-indep-${other.id}`);
        if (otherEl) {
          const otherRect = otherEl.getBoundingClientRect();
          const otherLeft = otherRect.left - parentRect.left;
          const otherTop = otherRect.top - parentRect.top;
          if (
            currentCenterX >= otherLeft &&
            currentCenterX <= otherLeft + otherRect.width &&
            currentCenterY >= otherTop &&
            currentCenterY <= otherTop + otherRect.height
          ) {
            foundTarget = { type: "independent", targetId: other.id };
            break;
          }
        }
      }

      if (!foundTarget) {
        for (const grp of layout.groups) {
          const grpEl = surfaceWin.document.getElementById(`growth-chart-group-${grp.id}`);
          if (grpEl) {
            const grpRect = grpEl.getBoundingClientRect();
            const grpLeft = grpRect.left - parentRect.left;
            const grpTop = grpRect.top - parentRect.top;
            if (
              currentCenterX >= grpLeft &&
              currentCenterX <= grpLeft + grpRect.width &&
              currentCenterY >= grpTop &&
              currentCenterY <= grpTop + grpRect.height
            ) {
              foundTarget = { type: "group", targetId: grp.id };
              break;
            }
          }
        }
      }

      setDragHoverTarget(foundTarget);
      resetIdleTimer();
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);

      setDragHoverTarget((currentTarget) => {
        if (currentTarget) {
          if (currentTarget.type === "independent") {
            const targetSubjectId = currentTarget.targetId;
            const targetPos = layout.independentPositions[targetSubjectId] || { xPercent: latestXPercent, yPercent: latestYPercent };
            const newGroupId = `stack_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            setLayout((prev) => {
              const newGroups = [
                ...prev.groups,
                {
                  id: newGroupId,
                  memberIds: [targetSubjectId, subjectId],
                  xPercent: targetPos.xPercent,
                  yPercent: targetPos.yPercent,
                  width: 500,
                },
              ];
              return { ...prev, groups: newGroups };
            });
          } else if (currentTarget.type === "group") {
            const groupId = currentTarget.targetId;
            setLayout((prev) => ({
              ...prev,
              groups: prev.groups.map((g) =>
                g.id === groupId
                  ? { ...g, memberIds: [...g.memberIds.filter((id) => id !== subjectId), subjectId] }
                  : g
              ),
            }));
          }
        }
        return null;
      });

      reportBounds();
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Resize handler for Independent Chart
  const handleResizeIndependentStart = (
    e: React.MouseEvent,
    subjectId: string,
    startSize: { width: number; height: number },
    elementRef: HTMLElement | null
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      const newWidth = Math.max(200, Math.min(2400, startSize.width + dx));
      const newHeight = Math.max(120, Math.min(1800, startSize.height + dy));

      setLayout((prev) => ({
        ...prev,
        independentSizes: {
          ...prev.independentSizes,
          [subjectId]: { width: newWidth, height: newHeight },
        },
      }));
      resetIdleTimer();
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      reportBounds();
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Drag handler for an Entire Stack Group
  const handleDragGroupStart = (e: React.MouseEvent, groupId: string, elementRef: HTMLElement | null) => {
    e.preventDefault();
    e.stopPropagation();

    if (!elementRef) return;
    const parent = elementRef.offsetParent as HTMLElement;
    if (!parent) return;

    const parentRect = parent.getBoundingClientRect();
    const elemRect = elementRef.getBoundingClientRect();
    const grabOffsetX = e.clientX - elemRect.left;
    const grabOffsetY = e.clientY - elemRect.top;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const newLeftPx = Math.max(0, Math.min(parentRect.width - elemRect.width, moveEvent.clientX - parentRect.left - grabOffsetX));
      const newTopPx = Math.max(0, Math.min(parentRect.height - elemRect.height, moveEvent.clientY - parentRect.top - grabOffsetY));

      const newXPercent = Math.max(1, Math.min(99, Number(((newLeftPx / parentRect.width) * 100).toFixed(2))));
      const newYPercent = Math.max(1, Math.min(99, Number(((newTopPx / parentRect.height) * 100).toFixed(2))));

      setLayout((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === groupId ? { ...g, xPercent: newXPercent, yPercent: newYPercent } : g
        ),
      }));
      resetIdleTimer();
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      reportBounds();
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Resize handler for Stacked Group
  const handleResizeGroupStart = (
    e: React.MouseEvent,
    groupId: string,
    startWidth: number,
    elementRef: HTMLElement | null
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const newWidth = Math.max(260, Math.min(2400, startWidth + dx));

      setLayout((prev) => ({
        ...prev,
        groups: prev.groups.map((g) => (g.id === groupId ? { ...g, width: newWidth } : g)),
      }));
      resetIdleTimer();
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      reportBounds();
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Grab a stacked card to re-order within the group OR drag OUT to unstack
  const handleStartDragStackedCard = (
    e: React.MouseEvent,
    subjectId: string,
    groupId: string
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const groupEl = surfaceWin.document.getElementById(`growth-chart-group-${groupId}`);
    if (!groupEl) return;
    const parent = groupEl.offsetParent as HTMLElement;
    if (!parent) return;

    const parentRect = parent.getBoundingClientRect();
    let isDraggedOut = false;
    let latestDropPos = { xPercent: 50, yPercent: 50 };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const groupRect = groupEl.getBoundingClientRect();
      const cursorX = moveEvent.clientX;
      const cursorY = moveEvent.clientY;

      const isOutside =
        cursorX < groupRect.left - 30 ||
        cursorX > groupRect.right + 30 ||
        cursorY < groupRect.top - 30 ||
        cursorY > groupRect.bottom + 30;

      isDraggedOut = isOutside;

      const newXPercent = Math.max(5, Math.min(95, Number((((cursorX - parentRect.left - 150) / parentRect.width) * 100).toFixed(2))));
      const newYPercent = Math.max(5, Math.min(95, Number((((cursorY - parentRect.top - 50) / parentRect.height) * 100).toFixed(2))));
      latestDropPos = { xPercent: newXPercent, yPercent: newYPercent };
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);

      if (isDraggedOut) {
        setLayout((prev) => {
          const targetGroup = prev.groups.find((g) => g.id === groupId);
          if (!targetGroup) return prev;

          const remainingMembers = targetGroup.memberIds.filter((id) => id !== subjectId);
          let newGroups: StackGroup[];

          if (remainingMembers.length <= 1) {
            newGroups = prev.groups.filter((g) => g.id !== groupId);
            const dissolvedIndepPositions = { ...prev.independentPositions };
            if (remainingMembers[0]) {
              dissolvedIndepPositions[remainingMembers[0]] = {
                xPercent: targetGroup.xPercent,
                yPercent: targetGroup.yPercent,
              };
            }
            dissolvedIndepPositions[subjectId] = latestDropPos;
            return {
              ...prev,
              groups: newGroups,
              independentPositions: dissolvedIndepPositions,
            };
          } else {
            newGroups = prev.groups.map((g) =>
              g.id === groupId ? { ...g, memberIds: remainingMembers } : g
            );
            return {
              ...prev,
              groups: newGroups,
              independentPositions: {
                ...prev.independentPositions,
                [subjectId]: latestDropPos,
              },
            };
          }
        });
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  const handleMoveUpInStack = (groupId: string, subjectId: string) => {
    setLayout((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => {
        if (g.id !== groupId) return g;
        const idx = g.memberIds.indexOf(subjectId);
        if (idx <= 0) return g;
        const newOrder = [...g.memberIds];
        const temp = newOrder[idx - 1];
        newOrder[idx - 1] = newOrder[idx];
        newOrder[idx] = temp;
        return { ...g, memberIds: newOrder };
      }),
    }));
  };

  const handleMoveDownInStack = (groupId: string, subjectId: string) => {
    setLayout((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => {
        if (g.id !== groupId) return g;
        const idx = g.memberIds.indexOf(subjectId);
        if (idx === -1 || idx >= g.memberIds.length - 1) return g;
        const newOrder = [...g.memberIds];
        const temp = newOrder[idx + 1];
        newOrder[idx + 1] = newOrder[idx];
        newOrder[idx] = temp;
        return { ...g, memberIds: newOrder };
      }),
    }));
  };

  const handleUnstackMember = (groupId: string, subjectId: string) => {
    setLayout((prev) => {
      const targetGroup = prev.groups.find((g) => g.id === groupId);
      if (!targetGroup) return prev;

      const remaining = targetGroup.memberIds.filter((id) => id !== subjectId);
      const newIndepPositions = {
        ...prev.independentPositions,
        [subjectId]: {
          xPercent: Math.min(85, targetGroup.xPercent + 6),
          yPercent: Math.min(85, targetGroup.yPercent + 8),
        },
      };

      if (remaining.length <= 1) {
        if (remaining[0]) {
          newIndepPositions[remaining[0]] = {
            xPercent: targetGroup.xPercent,
            yPercent: targetGroup.yPercent,
          };
        }
        return {
          ...prev,
          groups: prev.groups.filter((g) => g.id !== groupId),
          independentPositions: newIndepPositions,
        };
      }

      return {
        ...prev,
        groups: prev.groups.map((g) => (g.id === groupId ? { ...g, memberIds: remaining } : g)),
        independentPositions: newIndepPositions,
      };
    });
  };

  const handleUnstackAll = (groupId: string) => {
    setLayout((prev) => {
      const targetGroup = prev.groups.find((g) => g.id === groupId);
      if (!targetGroup) return prev;

      const newIndepPositions = { ...prev.independentPositions };
      targetGroup.memberIds.forEach((id, idx) => {
        newIndepPositions[id] = {
          xPercent: Math.min(85, targetGroup.xPercent + idx * 6),
          yPercent: Math.min(85, targetGroup.yPercent + idx * 8),
        };
      });

      return {
        ...prev,
        groups: prev.groups.filter((g) => g.id !== groupId),
        independentPositions: newIndepPositions,
      };
    });
  };

  const groupedMemberIdSet = useMemo(() => {
    const s = new Set<string>();
    layout.groups.forEach((g) => {
      const activeInGroup = g.memberIds.filter((id) => enabledSubjects.some((subj) => subj.id === id));
      if (activeInGroup.length >= 2) {
        activeInGroup.forEach((id) => s.add(id));
      }
    });
    return s;
  }, [layout.groups, enabledSubjects]);

  const independentSubjects = useMemo(() => {
    return enabledSubjects.filter((s) => !groupedMemberIdSet.has(s.id));
  }, [enabledSubjects, groupedMemberIdSet]);

  if (!isOpen || enabledSubjects.length === 0) return null;

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => {
        setIsMousedOver(true);
        setIsIdle(false);
        resetIdleTimer();
      }}
      onMouseMove={() => {
        setIsMousedOver(true);
        setIsIdle(false);
        resetIdleTimer();
        window.dispatchEvent(new CustomEvent("stitch-player-activity"));
      }}
      onMouseLeave={() => {
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        if (!isSettingsMenuOpen) setIsIdle(true);
        setIsMousedOver(false);
      }}
      className={`absolute inset-0 pointer-events-none ${isSettingsMenuOpen ? "z-[99999]" : "z-30"} select-none overflow-visible`}
    >
      {/* 1. RENDER INDEPENDENT CHARTS */}
      {independentSubjects.map((subj, idx) => {
        const pos = getIndependentPosition(subj.id, idx);
        const size = getIndependentSize(subj.id);
        const isHoverTarget = dragHoverTarget?.type === "independent" && dragHoverTarget.targetId === subj.id;

        return (
          <div
            key={`indep_chart_${subj.id}`}
            id={`growth-chart-indep-${subj.id}`}
            className={`growth-hud group/card absolute pointer-events-auto rounded-2xl p-3 flex flex-col transition-all duration-150 z-30 hover:z-[80] focus-within:z-[80] ${
              settings.showBackground
                ? activeTheme.bgClass
                : "bg-black/90 border border-white/15 hover:border-pink-500/40 backdrop-blur-xl shadow-2xl"
            } ${
              isHoverTarget
                ? "ring-2 ring-pink-500 shadow-[0_0_25px_rgba(236,72,153,0.7)] border-pink-400"
                : "shadow-2xl"
            }`}
            style={{
              left: `${pos.xPercent}%`,
              top: `${pos.yPercent}%`,
              width: `${size.width}px`,
              height: `${size.height}px`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Hover Target Overlay Badge */}
            {isHoverTarget && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-pink-950/70 rounded-2xl backdrop-blur-xs border-2 border-pink-500 text-white font-mono text-xs font-bold gap-1.5 animate-pulse">
                <Layers className="w-4 h-4 text-pink-400" />
                <span>Drop to auto-combine & stack</span>
              </div>
            )}

            {/* Header Bar - High z-index (z-40) */}
            <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-white/10 shrink-0 relative z-40">
              {/* Drag Handle & Subject Label */}
              <div
                onMouseDown={(e) => {
                  const el = surfaceWin.document.getElementById(`growth-chart-indep-${subj.id}`);
                  handleDragIndependentStart(e, subj.id, pos, el);
                }}
                className="flex items-center gap-1.5 cursor-move flex-1 min-w-0"
                title="Drag to reposition (drag on top of another chart to auto-combine & stack)"
              >
                <Move className="w-3.5 h-3.5 text-pink-400 shrink-0 opacity-70 hover:opacity-100" />
                <div className="flex items-center gap-1.5 min-w-0 font-bold text-xs truncate text-white">
                  {subj.color && (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: subj.color }}
                    />
                  )}
                  <span className="truncate">{subj.name}</span>
                </div>

                <span className="text-[9px] font-mono text-emerald-300 bg-emerald-950/80 px-1 py-0.2 rounded border border-emerald-800/60 shrink-0">
                  WHO: {subj.whoGender === "male" ? "Male" : "Female"}
                </span>

                <span className="text-[9px] font-mono text-pink-300 bg-pink-950/80 px-1.5 py-0.5 rounded border border-pink-800/60 shrink-0">
                  {subj.heightUnit || settings.heightUnit || "in"} &bull; {subj.weightUnit || settings.weightUnit || "lbs"}
                </span>
              </div>

              {/* Action Buttons - Highest z-index (z-50) so they always render ON TOP and are easily clickable */}
              <div className="flex items-center gap-1 shrink-0 relative z-50 pointer-events-auto" data-growth-interactive="true">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsSettingsMenuOpen(!isSettingsMenuOpen);
                  }}
                  className={`p-1.5 rounded-lg transition-all cursor-pointer shadow-sm ${
                    isSettingsMenuOpen
                      ? "text-pink-300 bg-pink-950/80 border border-pink-500/70"
                      : "text-zinc-300 hover:text-white bg-zinc-900/80 hover:bg-zinc-800 border border-white/15 hover:border-pink-500/40"
                  }`}
                  title="Growth Graph Settings (Styles, Units, Curves, Fonts, Timeline)"
                >
                  <Sliders className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseMember(subj.id);
                  }}
                  className="p-1.5 rounded-lg text-zinc-300 hover:text-rose-300 bg-zinc-900/80 hover:bg-rose-950/60 border border-white/15 hover:border-rose-500/50 transition-all cursor-pointer shadow-sm"
                  title="Close Chart"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Content: Single Member Chart Card */}
            <SingleMemberChartCard
              subject={subj}
              timestamp={timestamp}
              settings={settings}
              activeTheme={activeTheme}
              onOpenEditModal={handleOpenEditModal}
              onCloseMember={handleCloseMember}
            />

            {/* Bottom-Right Corner Resize Handle - Prominent & freely resizable */}
            <div
              onMouseDown={(e) =>
                handleResizeIndependentStart(e, subj.id, size, surfaceWin.document.getElementById(`growth-chart-indep-${subj.id}`))
              }
              className="absolute bottom-1 right-1 w-5 h-5 cursor-se-resize flex items-center justify-center text-zinc-400 hover:text-pink-400 transition-colors z-40 select-none group/resize"
              title="Drag to resize graph width & height freely"
            >
              <svg className="w-3.5 h-3.5 text-zinc-400 group-hover/resize:text-pink-400 transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M21 15v6h-6M21 9v12H9" />
              </svg>
            </div>
          </div>
        );
      })}

      {/* 2. RENDER STACKED GROUPS */}
      {layout.groups.map((group, gIdx) => {
        const groupMembers = group.memberIds
          .map((id) => enabledSubjects.find((s) => s.id === id))
          .filter(Boolean) as AgeClockSubject[];

        if (groupMembers.length < 2) return null;

        const isHoverTarget = dragHoverTarget?.type === "group" && dragHoverTarget.targetId === group.id;
        const groupUniqueKey = `stack_group_${group.id}_${gIdx}`;

        return (
          <div
            key={groupUniqueKey}
            id={`growth-chart-group-${group.id}`}
            className={`growth-hud group/card absolute pointer-events-auto rounded-2xl p-3 flex flex-col transition-shadow duration-150 z-30 hover:z-[80] focus-within:z-[80] ${
              settings.showBackground
                ? activeTheme.bgClass
                : "bg-black/90 border border-pink-500/30 backdrop-blur-md"
            } ${
              isHoverTarget
                ? "ring-2 ring-pink-500 shadow-[0_0_25px_rgba(236,72,153,0.7)] border-pink-400"
                : "shadow-2xl"
            }`}
            style={{
              left: `${group.xPercent}%`,
              top: `${group.yPercent}%`,
              width: `${group.width || 500}px`,
              maxHeight: "85vh",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Hover Target Overlay Badge */}
            {isHoverTarget && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-pink-950/70 rounded-2xl backdrop-blur-xs border-2 border-pink-500 text-white font-mono text-xs font-bold gap-1.5 animate-pulse">
                <Layers className="w-4 h-4 text-pink-400" />
                <span>Drop into stack ({groupMembers.length + 1} charts)</span>
              </div>
            )}

            {/* Stack Group Header */}
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-pink-500/30 shrink-0">
              <div
                onMouseDown={(e) => {
                  const el = surfaceWin.document.getElementById(`growth-chart-group-${group.id}`);
                  handleDragGroupStart(e, group.id, el);
                }}
                className="flex items-center gap-1.5 cursor-move flex-1 min-w-0"
                title="Drag to reposition entire stacked group"
              >
                <Move className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                <span className="font-mono font-bold text-xs text-pink-300 flex items-center gap-1 truncate">
                  <Layers className="w-3.5 h-3.5 text-pink-400" />
                  <span>Stacked Growth Charts</span>
                </span>
                <span className="text-[10px] font-mono text-pink-400 bg-pink-950/80 px-1.5 py-0.2 rounded border border-pink-800/60 font-semibold shrink-0">
                  {groupMembers.length} Charts
                </span>
              </div>

              {/* Stack Actions */}
              <div className="flex items-center gap-1 shrink-0 relative z-50 pointer-events-auto" data-growth-interactive="true">
                <button
                  type="button"
                  onClick={() => handleUnstackAll(group.id)}
                  className="px-2 py-1 rounded-lg text-[10px] font-mono text-zinc-300 hover:text-white bg-zinc-900/80 hover:bg-zinc-800 border border-white/15 transition-colors cursor-pointer shadow-sm"
                  title="Unstack all into independent charts"
                >
                  Unstack All
                </button>

                <button
                  type="button"
                  onClick={() => setIsSettingsMenuOpen(!isSettingsMenuOpen)}
                  className={`p-1.5 rounded-lg transition-all cursor-pointer shadow-sm ${
                    isSettingsMenuOpen
                      ? "text-pink-300 bg-pink-950/80 border border-pink-500/70"
                      : "text-zinc-300 hover:text-white bg-zinc-900/80 hover:bg-zinc-800 border border-white/15 hover:border-pink-500/40"
                  }`}
                  title="Growth Graph Settings"
                >
                  <Sliders className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    groupMembers.forEach((m) => handleCloseMember(m.id));
                  }}
                  className="p-1.5 rounded-lg text-zinc-300 hover:text-rose-300 bg-zinc-900/80 hover:bg-rose-950/60 border border-white/15 hover:border-rose-500/50 transition-all cursor-pointer shadow-sm"
                  title="Close Stack"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Stacked Member Cards (Ordered: Top to Bottom) */}
            <div className="flex flex-col overflow-y-auto space-y-2 pr-0.5 max-h-[70vh]">
              {groupMembers.map((member, mIdx) => (
                <SingleMemberChartCard
                  key={`stacked_card_${group.id}_${member.id}_${mIdx}`}
                  subject={member}
                  timestamp={timestamp}
                  settings={settings}
                  activeTheme={activeTheme}
                  isStacked={true}
                  onOpenEditModal={handleOpenEditModal}
                  onCloseMember={handleCloseMember}
                  onUnstackMember={(id) => handleUnstackMember(group.id, id)}
                  onMoveUp={(id) => handleMoveUpInStack(group.id, id)}
                  onMoveDown={(id) => handleMoveDownInStack(group.id, id)}
                  canMoveUp={mIdx > 0}
                  canMoveDown={mIdx < groupMembers.length - 1}
                  onStartDragCard={(e, id) => handleStartDragStackedCard(e, id, group.id)}
                />
              ))}
            </div>

            {/* Bottom-Right Corner Resize Handle for Stacked Group */}
            <div
              onMouseDown={(e) =>
                handleResizeGroupStart(e, group.id, group.width || 500, surfaceWin.document.getElementById(`growth-chart-group-${group.id}`))
              }
              className="absolute bottom-1 right-1 w-5 h-5 cursor-se-resize flex items-center justify-center text-zinc-400 hover:text-pink-400 transition-colors z-40 select-none group/resize"
              title="Drag to resize stacked group width freely"
            >
              <svg className="w-3.5 h-3.5 text-zinc-400 group-hover/resize:text-pink-400 transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M21 15v6h-6M21 9v12H9" />
              </svg>
            </div>
          </div>
        );
      })}

      {/* 3. SETTINGS POPOVER MENU - FIXED ABOVE ALL WITH VERTICAL SCROLLBAR & DONE BUTTON */}
      {isSettingsMenuOpen && (
        <div
          className="fixed z-[99999] top-4 sm:top-8 right-2 sm:right-6 md:right-8 w-96 max-w-[95vw] max-h-[calc(100vh-2rem)] sm:max-h-[calc(100vh-4rem)] bg-zinc-955/98 border border-zinc-700/90 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.95),0_0_30px_rgba(236,72,153,0.25)] text-white flex flex-col pointer-events-auto backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-150 select-none overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header - Always Fixed at Top */}
          <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-pink-500/20 border border-pink-500/40 flex items-center justify-center text-pink-400 shadow-sm shrink-0">
                <Sliders className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-mono font-bold text-pink-300 block leading-tight">
                  Growth Graph Settings
                </span>
                <span className="text-[10px] text-zinc-400 font-sans block leading-tight">
                  Units: {(settings.heightUnit || "in")} &bull; {(settings.weightUnit || "lbs")}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsSettingsMenuOpen(false)}
              className="p-1 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Body - Ensures full visibility and vertical scrolling */}
          <div className="p-4 flex-1 overflow-y-auto space-y-3.5 min-h-0 text-xs scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-zinc-900/60">
            {/* WHO Curve Selection: Female (Girls) vs Male (Boys) */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block font-bold">
                WHO Reference Standard Curve
              </span>
              <div className="grid grid-cols-2 gap-1.5 bg-zinc-900 p-2 rounded-xl border border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...settings, whoCurveSelection: "female" as const };
                    setSettings(updated);
                    window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                  }}
                  className={`py-1.5 rounded-lg text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    (settings.whoCurveSelection || "female") === "female"
                      ? "bg-pink-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Female (Girls)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...settings, whoCurveSelection: "male" as const };
                    setSettings(updated);
                    window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                  }}
                  className={`py-1.5 rounded-lg text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    (settings.whoCurveSelection || "female") === "male"
                      ? "bg-sky-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Male (Boys)
                </button>
              </div>
            </div>

            {/* Dynamic Font Size Selection with [-], [+], and Numerical Input */}
            <div className="space-y-2 bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider font-bold">
                  Graph Font Size
                </span>
                <span className="text-[10px] font-mono text-pink-400 font-bold bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800">
                  {typeof settings.numericFontSize === "number" && settings.numericFontSize > 0
                    ? settings.numericFontSize
                    : settings.fontSize === "small"
                    ? 8
                    : settings.fontSize === "large"
                    ? 12
                    : settings.fontSize === "xlarge"
                    ? 14
                    : 10}px
                </span>
              </div>

              {/* Preset Buttons */}
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { id: "small", label: "Small", px: 8 },
                  { id: "medium", label: "Medium", px: 10 },
                  { id: "large", label: "Large", px: 12 },
                  { id: "xlarge", label: "XL", px: 14 },
                ].map((sizeOpt) => {
                  const currentPx = typeof settings.numericFontSize === "number" && settings.numericFontSize > 0
                    ? settings.numericFontSize
                    : settings.fontSize === "small"
                    ? 8
                    : settings.fontSize === "large"
                    ? 12
                    : settings.fontSize === "xlarge"
                    ? 14
                    : 10;
                  const isSelected = currentPx === sizeOpt.px || (settings.fontSize === sizeOpt.id && !settings.numericFontSize);
                  return (
                    <button
                      key={sizeOpt.id}
                      type="button"
                      onClick={() => {
                        const updated: GrowthChartSettings = {
                          ...settings,
                          fontSize: sizeOpt.id as any,
                          numericFontSize: sizeOpt.px,
                        };
                        setSettings(updated);
                        cfgStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(updated));
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className={`py-1 rounded-lg text-[9.5px] font-mono font-bold capitalize transition-all cursor-pointer ${
                        isSelected
                          ? "bg-pink-600 text-white shadow-sm"
                          : "bg-zinc-950 text-zinc-400 hover:text-white border border-zinc-800"
                      }`}
                    >
                      {sizeOpt.label}
                    </button>
                  );
                })}
              </div>

              {/* Numerical Stepper: [-] [ Input ] [+] */}
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-zinc-800/80">
                <span className="text-[9.5px] font-mono text-zinc-400">Numerical Size:</span>
                <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      const currentPx = typeof settings.numericFontSize === "number" && settings.numericFontSize > 0
                        ? settings.numericFontSize
                        : settings.fontSize === "small"
                        ? 8
                        : settings.fontSize === "large"
                        ? 12
                        : settings.fontSize === "xlarge"
                        ? 14
                        : 10;
                      const nextSize = Math.max(6, currentPx - 1);
                      const updated: GrowthChartSettings = {
                        ...settings,
                        fontSize: nextSize === 8 ? "small" : nextSize === 10 ? "medium" : nextSize === 12 ? "large" : nextSize === 14 ? "xlarge" : "custom",
                        numericFontSize: nextSize,
                      };
                      setSettings(updated);
                      cfgStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(updated));
                      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                    }}
                    className="w-6 h-6 rounded flex items-center justify-center bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors cursor-pointer text-xs font-bold"
                    title="Decrease font size (-1px)"
                  >
                    <Minus className="w-3 h-3" />
                  </button>

                  <div className="flex items-center px-1">
                    <input
                      type="number"
                      min={6}
                      max={32}
                      value={
                        typeof settings.numericFontSize === "number" && settings.numericFontSize > 0
                          ? settings.numericFontSize
                          : settings.fontSize === "small"
                          ? 8
                          : settings.fontSize === "large"
                          ? 12
                          : settings.fontSize === "xlarge"
                          ? 14
                          : 10
                      }
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (!isNaN(val)) {
                          const clamped = Math.max(6, Math.min(32, val));
                          const updated: GrowthChartSettings = {
                            ...settings,
                            fontSize: clamped === 8 ? "small" : clamped === 10 ? "medium" : clamped === 12 ? "large" : clamped === 14 ? "xlarge" : "custom",
                            numericFontSize: clamped,
                          };
                          setSettings(updated);
                          cfgStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(updated));
                          window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                        }
                      }}
                      className="w-10 text-center bg-transparent border-0 text-white font-mono text-xs font-bold focus:outline-none"
                    />
                    <span className="text-[9px] font-mono text-zinc-500">px</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const currentPx = typeof settings.numericFontSize === "number" && settings.numericFontSize > 0
                        ? settings.numericFontSize
                        : settings.fontSize === "small"
                        ? 8
                        : settings.fontSize === "large"
                        ? 12
                        : settings.fontSize === "xlarge"
                        ? 14
                        : 10;
                      const nextSize = Math.min(32, currentPx + 1);
                      const updated: GrowthChartSettings = {
                        ...settings,
                        fontSize: nextSize === 8 ? "small" : nextSize === 10 ? "medium" : nextSize === 12 ? "large" : nextSize === 14 ? "xlarge" : "custom",
                        numericFontSize: nextSize,
                      };
                      setSettings(updated);
                      cfgStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(updated));
                      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                    }}
                    className="w-6 h-6 rounded flex items-center justify-center bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors cursor-pointer text-xs font-bold"
                    title="Increase font size (+1px)"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            {/* Independent Units Selection */}
            <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
              <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block font-bold">
                Measurement Units
              </span>
              <div className="grid grid-cols-2 gap-2 bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
                <div className="space-y-1">
                  <span className="text-[9.5px] font-mono text-sky-400 font-bold flex items-center gap-1">
                    <Ruler className="w-3 h-3" />
                    <span>Height Unit</span>
                  </span>
                  <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-800">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = { ...settings, heightUnit: "in" as const };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className={`flex-1 py-1 rounded text-[9.5px] font-mono font-bold transition-all cursor-pointer ${
                        (settings.heightUnit || "in") === "in"
                          ? "bg-sky-600 text-white shadow-xs"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      Inches (in)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = { ...settings, heightUnit: "cm" as const };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className={`flex-1 py-1 rounded text-[9.5px] font-mono font-bold transition-all cursor-pointer ${
                        (settings.heightUnit || "in") === "cm"
                          ? "bg-sky-600 text-white shadow-xs"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      cm
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[9.5px] font-mono text-pink-400 font-bold flex items-center gap-1">
                    <Scale className="w-3 h-3" />
                    <span>Weight Unit</span>
                  </span>
                  <div className="flex items-center gap-1 bg-zinc-950 p-0.5 rounded-lg border border-zinc-800">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = { ...settings, weightUnit: "lbs" as const };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className={`flex-1 py-1 rounded text-[9.5px] font-mono font-bold transition-all cursor-pointer ${
                        (settings.weightUnit || "lbs") === "lbs"
                          ? "bg-pink-600 text-white shadow-xs"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      lbs
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = { ...settings, weightUnit: "kg" as const };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className={`flex-1 py-1 rounded text-[9.5px] font-mono font-bold transition-all cursor-pointer ${
                        (settings.weightUnit || "lbs") === "kg"
                          ? "bg-pink-600 text-white shadow-xs"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      kg
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Curves & Axis Colors */}
            <div className="space-y-2">
              <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block font-bold">
                Curves & Axis Colors
              </span>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-xl p-2.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.showHeight}
                      onChange={(e) => {
                        const updated = { ...settings, showHeight: e.target.checked };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className="rounded border-zinc-700 text-sky-500 focus:ring-0 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span className="text-[11px] font-bold text-sky-300">Height (Y-Axis)</span>
                  </label>
                  <input
                    type="color"
                    value={settings.heightCurveColor}
                    onChange={(e) => {
                      const updated = { ...settings, heightCurveColor: e.target.value };
                      setSettings(updated);
                      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                    }}
                    className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
                    title="Height Curve & Y-Axis Color"
                  />
                </div>

                <div className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-xl p-2.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.showWeight}
                      onChange={(e) => {
                        const updated = { ...settings, showWeight: e.target.checked };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className="rounded border-zinc-700 text-pink-500 focus:ring-0 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span className="text-[11px] font-bold text-pink-300">Weight (Y-Axis)</span>
                  </label>
                  <input
                    type="color"
                    value={settings.weightCurveColor}
                    onChange={(e) => {
                      const updated = { ...settings, weightCurveColor: e.target.value };
                      setSettings(updated);
                      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                    }}
                    className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
                    title="Weight Curve & Y-Axis Color"
                  />
                </div>
              </div>

              {/* Age (X-Axis) Text Color Option */}
              <div className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-xl p-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-amber-300">Age Axis Text (X-Axis)</span>
                </div>
                <div className="flex items-center gap-2">
                  {settings.ageAxisTextColor && (
                    <button
                      type="button"
                      onClick={() => {
                        const updated = { ...settings, ageAxisTextColor: undefined };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className="text-[9px] text-zinc-500 hover:text-zinc-300 underline cursor-pointer"
                      title="Reset Age axis color to theme default"
                    >
                      Reset Default
                    </button>
                  )}
                  <input
                    type="color"
                    value={settings.ageAxisTextColor || activeTheme.textColor || "#a1a1aa"}
                    onChange={(e) => {
                      const updated = { ...settings, ageAxisTextColor: e.target.value };
                      setSettings(updated);
                      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                    }}
                    className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
                    title="Age (X-Axis) Text Color"
                  />
                </div>
              </div>
            </div>

            {/* Theme Style */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block font-bold">
                Visual Flavor Style
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {GRAPH_STYLE_THEMES.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => {
                      const updated = { ...settings, style: theme.id };
                      setSettings(updated);
                      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-mono truncate transition-colors text-center cursor-pointer ${
                      settings.style === theme.id
                        ? "bg-pink-600 text-white font-bold shadow-xs"
                        : "bg-zinc-900 hover:bg-zinc-850 text-zinc-300 border border-zinc-800"
                    }`}
                  >
                    {theme.label.split(" ")[0]}
                  </button>
                ))}
              </div>
            </div>

            {/* Card Background Toggle */}
            <div className="pt-2 border-t border-zinc-800">
              <label className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 cursor-pointer">
                <span className="text-xs text-zinc-300 font-medium">Growth Card Background:</span>
                <input
                  type="checkbox"
                  checked={settings.showBackground}
                  onChange={(e) => {
                    const updated = { ...settings, showBackground: e.target.checked };
                    setSettings(updated);
                    window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                  }}
                  className="rounded border-zinc-700 text-pink-500 focus:ring-0 w-4 h-4 cursor-pointer"
                />
              </label>
            </div>

            {/* WHO Percentiles Reference Bands */}
            <div>
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 cursor-pointer text-xs font-mono text-zinc-300">
                <input
                  type="checkbox"
                  checked={settings.showPercentiles}
                  onChange={(e) => {
                    const updated = { ...settings, showPercentiles: e.target.checked };
                    setSettings(updated);
                    window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                  }}
                  className="rounded border-zinc-700 text-pink-500 focus:ring-0 w-4 h-4 cursor-pointer"
                />
                <span>Show WHO 50th Percentile Guideline</span>
              </label>
            </div>

            {/* Date Range Mode */}
            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-zinc-400 font-bold uppercase tracking-wider">
                  Timeline Date Range
                </span>
                <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      const updated = { ...settings, dateRangeMode: "auto" as const };
                      setSettings(updated);
                      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                    }}
                    className={`px-2 py-0.5 rounded text-[9.5px] font-mono cursor-pointer ${
                      settings.dateRangeMode === "auto"
                        ? "bg-pink-600 text-white font-bold"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const updated = { ...settings, dateRangeMode: "custom" as const };
                      setSettings(updated);
                      window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                    }}
                    className={`px-2 py-0.5 rounded text-[9.5px] font-mono cursor-pointer ${
                      settings.dateRangeMode === "custom"
                        ? "bg-pink-600 text-white font-bold"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Custom
                  </button>
                </div>
              </div>

              {settings.dateRangeMode === "custom" && (
                <div className="grid grid-cols-2 gap-2 bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
                  <div className="space-y-1">
                    <span className="text-[9px] font-mono text-zinc-400 block">Start Date:</span>
                    <input
                      type="date"
                      value={settings.customStartDate || ""}
                      onChange={(e) => {
                        const updated = { ...settings, customStartDate: e.target.value };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className="w-full bg-zinc-950 border border-zinc-750 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-pink-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[9px] font-mono text-zinc-400 block">End Date:</span>
                    <input
                      type="date"
                      value={settings.customEndDate || new Date().toISOString().slice(0, 10)}
                      onChange={(e) => {
                        const updated = { ...settings, customEndDate: e.target.value };
                        setSettings(updated);
                        window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: updated }));
                      }}
                      className="w-full bg-zinc-950 border border-zinc-750 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-pink-500"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Footer - Always Visible at Bottom with Save & Done */}
          <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-900/95 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSettings(DEFAULT_GROWTH_SETTINGS);
                cfgStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(DEFAULT_GROWTH_SETTINGS));
                window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: DEFAULT_GROWTH_SETTINGS }));
              }}
              className="px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 font-mono text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
              title="Reset all growth graph settings to default"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsSettingsMenuOpen(false);
                cfgStorage.setItem("stitch_dvr_growth_chart_settings", JSON.stringify(settings));
                window.dispatchEvent(new CustomEvent("stitch-growth-settings-updated", { detail: settings }));
              }}
              className="px-4 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-mono text-xs font-bold shadow-lg shadow-pink-600/30 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Done & Save</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
