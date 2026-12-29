import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  Bookmark,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Flag,
  LayoutGrid,
  Library,
  List,
  MapPin,
  Monitor,
  Pencil,
  Pin,
  PinOff,
  PlaySquare,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Star,
  Trash2,
  Upload,
  Wand2,
  X,
  Check,
  Clock,
} from "lucide-react";
import {
  BUILT_IN_STARTER_TEMPLATES,
  exportLayoutsAsJson,
  importLayoutsFromJson,
} from "../../multiscreen/multiScreenStore";
import {
  DOCKABLE_PANELS,
  DockablePanelId,
  MonitorInfo,
  MonitorSnapPreset,
  MultiScreenPreferences,
  PanelWindowGeometry,
  WindowLayoutPreset,
} from "../../multiscreen/multiScreenTypes";
import { showAppToast } from "../../toastUtils";

interface LayoutManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  isTauri: boolean;
  monitors: MonitorInfo[];
  onRefreshMonitors: () => void;
  undockedPanels: DockablePanelId[];
  panelGeometries: Record<string, PanelWindowGeometry>;
  mainViewMode: string;
  prefs: MultiScreenPreferences;
  onUpdatePrefs: (next: MultiScreenPreferences) => void;
  layouts: WindowLayoutPreset[];
  onSaveNewLayout: (name: string, notes?: string) => void;
  onOverwriteLayout: (layoutId: string) => void;
  onRenameLayout: (layoutId: string, name: string) => void;
  onDuplicateLayout: (layoutId: string) => void;
  onDeleteLayout: (layoutId: string) => void;
  onSetDefaultLayout: (layoutId: string | null) => void;
  onApplyLayout: (layout: WindowLayoutPreset) => void;
  onApplyTemplate: (name: string, mainViewMode: string, panels: WindowLayoutPreset["panels"]) => void;
  onLayoutsImported: (nextLayouts: WindowLayoutPreset[]) => void;
  onUndockPanel: (panelId: DockablePanelId, opts?: { monitorIndex?: number; preset?: MonitorSnapPreset }) => void;
  onRedockPanel: (panelId: DockablePanelId) => void;
  onFocusPanel: (panelId: DockablePanelId) => void;
  onMovePanelToMonitor: (panelId: DockablePanelId, monitorIndex: number, preset: MonitorSnapPreset) => void;
  onTogglePanelAlwaysOnTop: (panelId: DockablePanelId) => void;
  onUndockAll: () => void;
  onRedockAll: () => void;
}

const getPanelIcon = (id: DockablePanelId) => {
  switch (id) {
    case "player":
      return Clapperboard;
    case "map":
      return MapPin;
    case "map-player":
      return PlaySquare;
    case "list":
      return List;
    case "albums":
      return Library;
    case "thumbnails":
      return LayoutGrid;
    case "sessions":
      return Clock;
    case "favorites":
      return Star;
    case "flags":
      return Flag;
    case "bookmarks":
      return Bookmark;
    case "remix":
      return Wand2;
    case "settings":
      return Settings;
  }
};

export const LayoutManagerModal: React.FC<LayoutManagerModalProps> = ({
  isOpen,
  onClose,
  isTauri,
  monitors,
  onRefreshMonitors,
  undockedPanels,
  panelGeometries,
  mainViewMode,
  prefs,
  onUpdatePrefs,
  layouts,
  onSaveNewLayout,
  onOverwriteLayout,
  onRenameLayout,
  onDuplicateLayout,
  onDeleteLayout,
  onSetDefaultLayout,
  onApplyLayout,
  onApplyTemplate,
  onLayoutsImported,
  onUndockPanel,
  onRedockPanel,
  onFocusPanel,
  onMovePanelToMonitor,
  onTogglePanelAlwaysOnTop,
  onUndockAll,
  onRedockAll,
}) => {
  const [newLayoutName, setNewLayoutName] = useState("");
  const [newLayoutNotes, setNewLayoutNotes] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [activeTab, setActiveTab] = useState<"panels" | "layouts" | "options">("panels");
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      onRefreshMonitors();
    } else {
      setRenamingId(null);
      setConfirmOverwriteId(null);
      setConfirmDeleteId(null);
    }
  }, [isOpen, onRefreshMonitors]);

  const monitorBounds = useMemo(() => {
    if (monitors.length === 0) return { minX: 0, minY: 0, maxX: 1920, maxY: 1080, width: 1920, height: 1080 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const m of monitors) {
      minX = Math.min(minX, m.x);
      minY = Math.min(minY, m.y);
      maxX = Math.max(maxX, m.x + m.width);
      maxY = Math.max(maxY, m.y + m.height);
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    };
  }, [monitors]);

  if (!isOpen) return null;

  const undockedSet = new Set(undockedPanels);

  const handleSaveNew = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLayoutName.trim();
    if (!trimmed) {
      showAppToast("Please enter a name for this layout.", "warning");
      return;
    }
    onSaveNewLayout(trimmed, newLayoutNotes.trim() || undefined);
    setNewLayoutName("");
    setNewLayoutNotes("");
    setActiveTab("layouts");
  };

  const handleExport = () => {
    try {
      const json = exportLayoutsAsJson(layouts);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `stitchdvr-layouts-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showAppToast(`Exported ${layouts.length} layout(s).`, "success");
    } catch {
      showAppToast("Failed to export layouts.", "error");
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const res = importLayoutsFromJson(text);
      onLayoutsImported(res.layouts);
      showAppToast(`Imported ${res.importedCount} layout(s).`, "success");
    } catch {
      showAppToast("Invalid layout JSON file.", "error");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-3.5 bg-zinc-900/95 border-b border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center shrink-0">
              <Monitor className="w-4.5 h-4.5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-white tracking-tight">
                  Multi-Screen &amp; Layout Manager
                </h2>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300">
                  {monitors.length} Display{monitors.length === 1 ? "" : "s"}
                </span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                    undockedPanels.length > 0
                      ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400"
                  }`}
                >
                  {undockedPanels.length} Undocked
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 truncate">
                {isTauri
                  ? "Native OS windows — drag, snap, and resize freely across all monitors."
                  : "Floating window mode active in browser preview; becomes native OS multi-monitor windows on desktop."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={onUndockAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/50 text-sky-200 text-xs font-semibold cursor-pointer transition-colors"
              title="Pop out all panels into separate windows"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Undock All</span>
            </button>
            <button
              type="button"
              onClick={onRedockAll}
              disabled={undockedPanels.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed border border-zinc-700 text-zinc-100 text-xs font-semibold cursor-pointer transition-colors"
              title="Return all undocked windows back into the main StitchDVR window"
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>Redock All</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
              title="Close Layout Manager"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Multi-Monitor Visual Map */}
        <div className="shrink-0 px-5 py-3 bg-zinc-950 border-b border-zinc-800/80">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-zinc-400">
              Detected Displays &amp; Active Window Map
            </span>
            <button
              type="button"
              onClick={onRefreshMonitors}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] text-zinc-300 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Detect Displays</span>
            </button>
          </div>
          <div className="relative h-24 w-full rounded-xl bg-zinc-900/70 border border-zinc-800 overflow-hidden flex items-center justify-center p-2">
            <div className="relative w-full h-full">
              {monitors.map((m) => {
                const leftPct = ((m.x - monitorBounds.minX) / monitorBounds.width) * 100;
                const topPct = ((m.y - monitorBounds.minY) / monitorBounds.height) * 100;
                const wPct = (m.width / monitorBounds.width) * 100;
                const hPct = (m.height / monitorBounds.height) * 100;
                const panelsHere = undockedPanels.filter((pid) => {
                  const geo = panelGeometries[pid];
                  return (geo?.monitorIndex ?? 0) === m.index;
                });
                return (
                  <div
                    key={`${m.index}-${m.name}`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      width: `calc(${wPct}% - 4px)`,
                      height: `calc(${hPct}% - 4px)`,
                    }}
                    className={`absolute m-0.5 rounded-lg border px-2 py-1 flex flex-col justify-between overflow-hidden ${
                      m.isPrimary
                        ? "bg-blue-950/35 border-blue-500/50"
                        : "bg-zinc-950/80 border-zinc-700/80"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                      <span className="font-bold text-zinc-100 truncate">
                        Display {m.index + 1}
                        {m.isPrimary ? " ★" : ""}
                      </span>
                      <span className="text-zinc-400 shrink-0">
                        {m.width}×{m.height}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap overflow-hidden">
                      {m.isPrimary && (
                        <span className="px-1.5 py-0.2 rounded bg-blue-500/20 border border-blue-400/40 text-[9px] text-blue-200 font-mono">
                          Main ({mainViewMode})
                        </span>
                      )}
                      {panelsHere.map((pid) => {
                        const meta = DOCKABLE_PANELS.find((p) => p.id === pid);
                        if (!meta) return null;
                        return (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => onFocusPanel(pid)}
                            className="px-1.5 py-0.2 rounded border text-[9px] font-mono cursor-pointer hover:brightness-125"
                            style={{
                              borderColor: `${meta.accentHex}80`,
                              backgroundColor: `${meta.accentHex}22`,
                              color: meta.accentHex,
                            }}
                            title={`Focus ${meta.label}`}
                          >
                            {meta.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Save Current Layout Quick Form */}
          <form onSubmit={handleSaveNew} className="mt-3 flex items-center gap-2 flex-wrap">
            <input
              type="text"
              value={newLayoutName}
              onChange={(e) => setNewLayoutName(e.target.value)}
              placeholder="Name current multi-screen layout (e.g. Dual Monitor Map + Player)..."
              className="flex-1 min-w-[220px] bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-sky-500"
            />
            <input
              type="text"
              value={newLayoutNotes}
              onChange={(e) => setNewLayoutNotes(e.target.value)}
              placeholder="Optional note..."
              className="w-44 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-sky-500 hidden md:block"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save Layout</span>
            </button>
          </form>
        </div>

        {/* Tabs */}
        <div className="shrink-0 px-5 pt-2.5 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {[
              { id: "panels" as const, label: `Panels (${DOCKABLE_PANELS.length})` },
              { id: "layouts" as const, label: `Saved Layouts (${layouts.length})` },
              { id: "options" as const, label: "Window Options" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  activeTab === t.id
                    ? "border-sky-400 text-white"
                    : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pb-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleImportFile}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10.5px] text-zinc-300 cursor-pointer"
              title="Import saved layouts from JSON"
            >
              <Upload className="w-3 h-3" />
              <span>Import</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={layouts.length === 0}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 text-[10.5px] text-zinc-300 cursor-pointer"
              title="Export all saved layouts to JSON"
            >
              <Download className="w-3 h-3" />
              <span>Export</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {activeTab === "panels" && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {DOCKABLE_PANELS.map((panel) => {
                const Icon = getPanelIcon(panel.id);
                const isUndocked = undockedSet.has(panel.id);
                const geo = panelGeometries[panel.id];
                const isAot = Boolean(geo?.alwaysOnTop);
                const monIdx = geo?.monitorIndex ?? 0;
                return (
                  <div
                    key={panel.id}
                    className={`rounded-xl border p-3 flex flex-col gap-2.5 transition-colors ${
                      isUndocked
                        ? "bg-zinc-900/95 border-emerald-500/45"
                        : "bg-zinc-900/50 border-zinc-800 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${panel.accentClass}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{panel.label}</div>
                          <div className="text-[10.5px] text-zinc-400 leading-snug line-clamp-2">
                            {panel.description}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0 uppercase ${
                          isUndocked
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                            : "bg-zinc-950 text-zinc-500 border border-zinc-800"
                        }`}
                      >
                        {isUndocked ? `Disp ${monIdx + 1}` : "Docked"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!isUndocked ? (
                        <button
                          type="button"
                          onClick={() =>
                            onUndockPanel(panel.id, {
                              monitorIndex:
                                prefs.cascadeOnSecondaryMonitor && monitors.length > 1 ? 1 : 0,
                            })
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600/85 hover:bg-sky-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Undock</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onFocusPanel(panel.id)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium cursor-pointer"
                          >
                            <Monitor className="w-3 h-3" />
                            <span>Focus</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onTogglePanelAlwaysOnTop(panel.id)}
                            className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                              isAot
                                ? "bg-amber-500/25 border-amber-500/50 text-amber-300"
                                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white"
                            }`}
                            title={isAot ? "Unpin Always on Top" : "Pin Always on Top"}
                          >
                            {isAot ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onRedockPanel(panel.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/60 text-rose-200 text-[11px] font-medium cursor-pointer"
                          >
                            <ArrowDownLeft className="w-3 h-3" />
                            <span>Redock</span>
                          </button>
                        </>
                      )}
                    </div>

                    {monitors.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap pt-1 border-t border-zinc-800/70">
                        <span className="text-[9.5px] font-mono text-zinc-500 mr-0.5">Snap:</span>
                        {monitors.map((m) => (
                          <div key={m.index} className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                isUndocked
                                  ? onMovePanelToMonitor(panel.id, m.index, "fill")
                                  : onUndockPanel(panel.id, { monitorIndex: m.index, preset: "fill" })
                              }
                              className="px-1.5 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-mono text-zinc-300 cursor-pointer"
                              title={`Open/Move ${panel.label} full screen on Display ${m.index + 1}`}
                            >
                              D{m.index + 1} Full
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isUndocked
                                  ? onMovePanelToMonitor(panel.id, m.index, "left")
                                  : onUndockPanel(panel.id, { monitorIndex: m.index, preset: "left" })
                              }
                              className="px-1 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-mono text-zinc-400 cursor-pointer"
                              title={`Snap ${panel.label} to left half of Display ${m.index + 1}`}
                            >
                              L
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isUndocked
                                  ? onMovePanelToMonitor(panel.id, m.index, "right")
                                  : onUndockPanel(panel.id, { monitorIndex: m.index, preset: "right" })
                              }
                              className="px-1 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-mono text-zinc-400 cursor-pointer"
                              title={`Snap ${panel.label} to right half of Display ${m.index + 1}`}
                            >
                              R
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === "layouts" && (
            <div className="space-y-5">
              {/* Saved User Layouts */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                    Your Saved Layouts ({layouts.length})
                  </h3>
                  <span className="text-[10.5px] text-zinc-500">
                    Save unlimited custom multi-monitor arrangements
                  </span>
                </div>

                {layouts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center text-xs text-zinc-500">
                    No saved layouts yet. Arrange your panels across your monitors, then type a name above and click <strong className="text-zinc-300">Save Layout</strong>.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {layouts.map((layout) => {
                      const undockedList = (
                        Object.entries(layout.panels) as Array<
                          [DockablePanelId, WindowLayoutPreset["panels"][DockablePanelId]]
                        >
                      ).filter(([, cfg]) => Boolean(cfg?.undocked));
                      const isRenaming = renamingId === layout.id;
                      return (
                        <div
                          key={layout.id}
                          className={`rounded-xl border p-3 flex flex-col gap-2 transition-colors ${
                            layout.isDefault
                              ? "bg-amber-950/15 border-amber-500/45"
                              : "bg-zinc-900/60 border-zinc-800 hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 flex-wrap">
                            <div className="min-w-0 flex-1">
                              {isRenaming ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={renameDraft}
                                    onChange={(e) => setRenameDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        onRenameLayout(layout.id, renameDraft);
                                        setRenamingId(null);
                                      } else if (e.key === "Escape") {
                                        setRenamingId(null);
                                      }
                                    }}
                                    autoFocus
                                    className="bg-zinc-950 border border-sky-500 rounded px-2 py-0.5 text-xs text-white focus:outline-none min-w-[200px]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onRenameLayout(layout.id, renameDraft);
                                      setRenamingId(null);
                                    }}
                                    className="p-1 rounded bg-emerald-600 text-white cursor-pointer"
                                    title="Confirm rename"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setRenamingId(null)}
                                    className="p-1 rounded bg-zinc-800 text-zinc-300 cursor-pointer"
                                    title="Cancel"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-bold text-white">{layout.name}</span>
                                  {layout.isDefault && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[9.5px] font-mono uppercase">
                                      Default Startup
                                    </span>
                                  )}
                                  <span className="text-[10px] font-mono text-zinc-500">
                                    Main: {layout.mainViewMode} • {undockedList.length} undocked
                                  </span>
                                </div>
                              )}
                              {layout.notes && (
                                <p className="text-[11px] text-zinc-400 mt-0.5">{layout.notes}</p>
                              )}
                              <div className="flex items-center gap-1 flex-wrap mt-1.5">
                                {undockedList.map(([pid, cfg]) => {
                                  const meta = DOCKABLE_PANELS.find((p) => p.id === pid);
                                  if (!meta) return null;
                                  return (
                                    <span
                                      key={pid}
                                      className="px-1.5 py-0.5 rounded border text-[9.5px] font-mono"
                                      style={{
                                        borderColor: `${meta.accentHex}55`,
                                        backgroundColor: `${meta.accentHex}18`,
                                        color: meta.accentHex,
                                      }}
                                    >
                                      {meta.shortLabel}
                                      {typeof cfg?.monitorIndex === "number"
                                        ? ` (D${cfg.monitorIndex + 1})`
                                        : ""}
                                    </span>
                                  );
                                })}
                                <span className="text-[9.5px] text-zinc-500 ml-1">
                                  Updated {new Date(layout.updatedAt).toLocaleString()}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => onApplyLayout(layout)}
                                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
                              >
                                Load
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirmOverwriteId === layout.id) {
                                    onOverwriteLayout(layout.id);
                                    setConfirmOverwriteId(null);
                                  } else {
                                    setConfirmOverwriteId(layout.id);
                                    setTimeout(() => setConfirmOverwriteId((cur) => (cur === layout.id ? null : cur)), 3500);
                                  }
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                                  confirmOverwriteId === layout.id
                                    ? "bg-emerald-600 border-emerald-400 text-white"
                                    : "bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200"
                                }`}
                                title="Overwrite this saved layout with your current window positions"
                              >
                                <Save className="w-3.5 h-3.5" />
                                <span>{confirmOverwriteId === layout.id ? "Confirm?" : "Save Over"}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(layout.id);
                                  setRenameDraft(layout.name);
                                }}
                                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 cursor-pointer"
                                title="Rename layout"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDuplicateLayout(layout.id)}
                                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 cursor-pointer"
                                title="Duplicate layout"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetDefaultLayout(layout.isDefault ? null : layout.id)}
                                className={`p-1.5 rounded-lg border cursor-pointer ${
                                  layout.isDefault
                                    ? "bg-amber-500/25 border-amber-500/50 text-amber-300"
                                    : "bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-400 hover:text-amber-300"
                                }`}
                                title={layout.isDefault ? "Clear default startup layout" : "Set as default startup layout"}
                              >
                                <Star className={`w-3.5 h-3.5 ${layout.isDefault ? "fill-current" : ""}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirmDeleteId === layout.id) {
                                    onDeleteLayout(layout.id);
                                    setConfirmDeleteId(null);
                                  } else {
                                    setConfirmDeleteId(layout.id);
                                    setTimeout(() => setConfirmDeleteId((cur) => (cur === layout.id ? null : cur)), 3500);
                                  }
                                }}
                                className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                                  confirmDeleteId === layout.id
                                    ? "bg-red-600 border-red-400 text-white"
                                    : "bg-zinc-800 hover:bg-red-950/60 border-zinc-700 text-zinc-400 hover:text-red-300"
                                }`}
                                title={confirmDeleteId === layout.id ? "Click again to confirm delete" : "Delete layout"}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Starter Templates */}
              <div className="space-y-2.5 pt-3 border-t border-zinc-800/80">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                  Quick Starter Presets
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {BUILT_IN_STARTER_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        const built = tpl.build(monitors);
                        onApplyTemplate(tpl.name, built.mainViewMode, built.panels);
                      }}
                      className="text-left rounded-xl bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800 hover:border-sky-500/50 p-3 cursor-pointer transition-colors"
                    >
                      <div className="text-xs font-bold text-white">{tpl.name}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{tpl.description}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "options" && (
            <div className="space-y-3 max-w-2xl">
              {[
                {
                  key: "cascadeOnSecondaryMonitor" as const,
                  title: "Open new undocked windows on Display 2 automatically",
                  desc: "When multiple monitors are detected, newly undocked panels open cleanly on your secondary display instead of covering the main window.",
                },
                {
                  key: "autoRestoreDefaultLayout" as const,
                  title: "Auto-restore Default Startup layout on launch",
                  desc: "Reopens your starred Default layout automatically every time StitchDVR starts.",
                },
                {
                  key: "autoRestoreLastLayout" as const,
                  title: "Auto-restore last active multi-screen setup on launch",
                  desc: "If no default layout is forced, restores whichever panels were undocked the last time you closed StitchDVR.",
                },
                {
                  key: "defaultAlwaysOnTop" as const,
                  title: "Pin newly undocked windows Always on Top",
                  desc: "Keeps popped-out players, maps, or tool windows floating above other desktop apps by default.",
                },
                {
                  key: "closeUndockedWithMain" as const,
                  title: "Close all undocked windows when Main window exits",
                  desc: "Prevents leftover detached windows from staying open after quitting StitchDVR.",
                },
                {
                  key: "showUndockedStrip" as const,
                  title: "Show active undocked windows bar in Main window",
                  desc: "Displays a slim chip bar in the main header whenever panels are popped out so you can focus or redock them in one click.",
                },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-start justify-between gap-4 rounded-xl bg-zinc-900/60 border border-zinc-800 p-3.5 cursor-pointer hover:border-zinc-700"
                >
                  <div>
                    <div className="text-xs font-bold text-white">{opt.title}</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">{opt.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[opt.key])}
                    onChange={(e) => onUpdatePrefs({ ...prefs, [opt.key]: e.target.checked })}
                    className="w-4 h-4 mt-0.5 rounded accent-sky-500 cursor-pointer shrink-0"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
