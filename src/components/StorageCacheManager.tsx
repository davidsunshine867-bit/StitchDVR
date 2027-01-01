import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Check,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Film,
  FolderCog,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Album } from "../types";
import {
  clearStorageBucket,
  formatStorageAuditReport,
  LinkedAlbumsSummary,
  runFullStorageAudit,
  StorageAuditSnapshot,
  StorageBucket,
  StorageSafetyTag,
  buildLinkedAlbumsSummary,
} from "../services/storageCacheManager";
import {
  isTauriDesktop,
  SteamDashCacheStats,
  setSteamDashCacheLimitGb,
} from "../platformFs";
import {
  pickLiquidFlowCacheFolder,
  setLiquidFlowCacheDir,
} from "../performanceSettings";
import { showInExplorer } from "../showInExplorer";
import { refuseWhileLocked } from "../playerLock";
import {
  pickRollingTempFolder,
  openRollingTempFolder,
} from "../diagRollingLog";
import { formatDuration, formatInfoSize, safeCopyToClipboard } from "../utils";

type ManagerTab = "overview" | "caches" | "keys" | "albums";
type AlbumSortKey = "bytes" | "files" | "videos" | "photos" | "name";

interface StorageCacheManagerProps {
  albums?: Album[];
  onClearAllCaches: () => void;
  steamCacheStats?: SteamDashCacheStats | null;
  onSteamCacheStatsChange?: (stats: SteamDashCacheStats | null) => void;
  onLiquidFlowCacheChanged?: () => void;
}

const SAFETY_BADGE: Record<StorageSafetyTag, { label: string; cls: string }> = {
  safe: {
    label: "Safe to Clear",
    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
  },
  rebuild: {
    label: "Rebuilds Auto",
    cls: "bg-sky-500/15 text-sky-300 border-sky-500/35",
  },
  config: {
    label: "Kept / Read-Only",
    cls: "bg-zinc-700/40 text-zinc-300 border-zinc-600/50",
  },
  external: {
    label: "External Link",
    cls: "bg-amber-500/15 text-amber-300 border-amber-500/35",
  },
};

const formatDateShort = (ts?: number) => {
  if (!ts || !Number.isFinite(ts)) return "—";
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "—";
  }
};

export const StorageCacheManager: React.FC<StorageCacheManagerProps> = ({
  albums,
  onClearAllCaches,
  steamCacheStats,
  onSteamCacheStatsChange,
  onLiquidFlowCacheChanged,
}) => {
  const [activeTab, setActiveTab] = useState<ManagerTab>("overview");
  const [audit, setAudit] = useState<StorageAuditSnapshot | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busyBucketId, setBusyBucketId] = useState<string | null>(null);
  const [confirmBucketId, setConfirmBucketId] = useState<string | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [albumSort, setAlbumSort] = useState<AlbumSortKey>("bytes");
  const [keyFilter, setKeyFilter] = useState<"all" | "localStorage" | "IndexedDB">("all");

  const runScan = useCallback(async () => {
    setScanning(true);
    try {
      const snap = await runFullStorageAudit();
      setAudit(snap);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void runScan();
  }, [runScan]);

  const linkedSummary: LinkedAlbumsSummary = useMemo(
    () => buildLinkedAlbumsSummary(albums),
    [albums],
  );

  const sortedBuckets = useMemo(() => {
    if (!audit) return [];
    return [...audit.buckets].sort((a, b) => b.bytes - a.bytes);
  }, [audit]);

  const maxBucketBytes = useMemo(() => {
    if (sortedBuckets.length === 0) return 1;
    return Math.max(1, sortedBuckets[0].bytes);
  }, [sortedBuckets]);

  const sortedAlbums = useMemo(() => {
    const arr = [...linkedSummary.rows];
    switch (albumSort) {
      case "files":
        return arr.sort((a, b) => b.totalFiles - a.totalFiles);
      case "videos":
        return arr.sort((a, b) => b.totalVideos - a.totalVideos);
      case "photos":
        return arr.sort((a, b) => b.totalPhotos - a.totalPhotos);
      case "name":
        return arr.sort((a, b) => a.name.localeCompare(b.name));
      case "bytes":
      default:
        return arr.sort((a, b) => b.totalBytes - a.totalBytes || b.totalFiles - a.totalFiles);
    }
  }, [linkedSummary.rows, albumSort]);

  const maxAlbumBytes = useMemo(
    () => Math.max(1, ...linkedSummary.rows.map((r) => r.totalBytes)),
    [linkedSummary.rows],
  );

  const flashStatus = useCallback((msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((cur) => (cur === msg ? null : cur));
    }, 3800);
  }, []);

  const handleCopy = useCallback((text: string, id: string) => {
    void safeCopyToClipboard(text).then((ok) => {
      if (ok) {
        setCopiedKey(id);
        window.setTimeout(() => setCopiedKey((c) => (c === id ? null : c)), 1600);
      }
    });
  }, []);

  const handleClearBucket = useCallback(
    async (bucket: StorageBucket) => {
      if (refuseWhileLocked("any")) return;
      setBusyBucketId(bucket.id);
      setConfirmBucketId(null);
      try {
        const res = await clearStorageBucket(bucket.id);
        flashStatus(
          `Cleared ${bucket.label}: ${res.deletedCount} item(s) removed${
            res.freedBytes > 0 ? ` (~${formatInfoSize(res.freedBytes)} freed)` : ""
          }.`,
        );
        if (bucket.id === "steam_remux" && onSteamCacheStatsChange && steamCacheStats) {
          onSteamCacheStatsChange({ ...steamCacheStats, totalBytes: 0, fileCount: 0 });
        }
        if (bucket.id === "rife_temp") {
          onLiquidFlowCacheChanged?.();
        }
        await runScan();
      } catch (err) {
        flashStatus(`Failed clearing ${bucket.label}: ${String(err)}`);
      } finally {
        setBusyBucketId(null);
      }
    },
    [flashStatus, runScan, onSteamCacheStatsChange, steamCacheStats, onLiquidFlowCacheChanged],
  );

  const handleChangeBucketLocation = useCallback(
    async (bucket: StorageBucket) => {
      if (!isTauriDesktop()) return;
      try {
        if (bucket.id === "rife_temp") {
          const picked = await pickLiquidFlowCacheFolder(bucket.path);
          if (!picked) return;
          await setLiquidFlowCacheDir(picked);
          onLiquidFlowCacheChanged?.();
          flashStatus(`RIFE temp cache location updated to: ${picked}`);
          await runScan();
        } else if (bucket.id === "diag_temp") {
          const picked = await pickRollingTempFolder();
          if (!picked) return;
          flashStatus(`Diagnostics rolling log folder updated to: ${picked}`);
          await runScan();
        }
      } catch (err) {
        flashStatus(`Could not change folder: ${String(err)}`);
      }
    },
    [flashStatus, runScan, onLiquidFlowCacheChanged],
  );

  const handleResetRifeLocation = useCallback(async () => {
    try {
      await setLiquidFlowCacheDir(null);
      onLiquidFlowCacheChanged?.();
      flashStatus("RIFE temp cache folder reset to default location.");
      await runScan();
    } catch (err) {
      flashStatus(`Could not reset RIFE folder: ${String(err)}`);
    }
  }, [flashStatus, runScan, onLiquidFlowCacheChanged]);

  const handleOpenBucketFolder = useCallback(async (bucket: StorageBucket) => {
    if (bucket.id === "diag_temp") {
      await openRollingTempFolder().catch((err) => flashStatus(`Could not open the folder: ${String(err)}`));
      return;
    }
    if (bucket.path) {
      await showInExplorer(bucket.path, false);
    }
  }, [flashStatus]);

  const handleExportReport = useCallback(() => {
    if (!audit) return;
    const text = formatStorageAuditReport(audit, linkedSummary, formatInfoSize);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stitchdvr-storage-audit-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    flashStatus("Storage audit report downloaded.");
  }, [audit, linkedSummary, flashStatus]);

  const filteredTopKeys = useMemo(() => {
    if (!audit) return [];
    if (keyFilter === "all") return audit.topKeys;
    return audit.topKeys.filter((k) => k.store === keyFilter);
  }, [audit, keyFilter]);

  const clearableTotalBytes = useMemo(() => {
    if (!audit) return 0;
    return audit.buckets.filter((b) => b.clearable).reduce((s, b) => s + b.bytes, 0);
  }, [audit]);

  const diskBuckets = useMemo(
    () => (audit ? audit.buckets.filter((b) => b.category === "disk" || b.category === "temp" || b.category === "install") : []),
    [audit],
  );
  const browserBuckets = useMemo(
    () => (audit ? audit.buckets.filter((b) => b.category === "idb" || b.category === "localstorage" || b.category === "cache_api") : []),
    [audit],
  );

  const renderDriveGauge = (label: string, freeBytes: number | null, totalBytes: number | null) => {
    if (!totalBytes || totalBytes <= 0 || freeBytes === null) return null;
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const pct = Math.min(100, (usedBytes / totalBytes) * 100);
    const barColor = pct > 90 ? "bg-red-500" : pct > 75 ? "bg-amber-500" : "bg-emerald-500";
    return (
      <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-mono">
          <span className="text-zinc-300 font-semibold flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-zinc-400" />
            {label}
          </span>
          <span className="text-zinc-400">
            <strong className="text-emerald-300">{formatInfoSize(freeBytes)}</strong> free / {formatInfoSize(totalBytes)}
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
          <div className={`h-full ${barColor} transition-all duration-300`} style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  };

  const renderBucketRow = (b: StorageBucket) => {
    const badge = SAFETY_BADGE[b.safety];
    const barPct = maxBucketBytes > 0 ? Math.max(b.bytes > 0 ? 1.5 : 0, (b.bytes / maxBucketBytes) * 100) : 0;
    const sharePct = audit && audit.totalProgramBytes > 0 ? (b.bytes / audit.totalProgramBytes) * 100 : 0;
    const isBusy = busyBucketId === b.id;
    const isConfirming = confirmBucketId === b.id;

    return (
      <div
        key={b.id}
        className="bg-zinc-950/90 border border-zinc-800/90 hover:border-zinc-700 rounded-xl p-3.5 space-y-2 transition-colors"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: b.color }}
              />
              <span className="text-xs font-semibold text-zinc-100">{b.label}</span>
              <span className={`text-[9.5px] font-mono px-1.5 py-0.5 rounded border ${badge.cls}`}>
                {badge.label}
              </span>
              <span className="text-[10px] font-mono text-zinc-500">
                {b.count.toLocaleString()} {b.countUnit}
              </span>
            </div>
            {b.description && (
              <p className="text-[11px] text-zinc-400 leading-snug">{b.description}</p>
            )}
            {b.path && (
              <div className="text-[10px] font-mono text-zinc-500 break-all pt-0.5 select-text">
                {b.path}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
            <div className="flex items-baseline gap-2 font-mono">
              <span className="text-sm font-bold text-white tabular-nums">
                {formatInfoSize(b.bytes)}
              </span>
              <span className="text-[10px] text-zinc-500 tabular-nums">
                {sharePct >= 0.1 ? `${sharePct.toFixed(1)}%` : "<0.1%"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {b.id === "steam_remux" && isTauriDesktop() && steamCacheStats && (
                <select
                  value={steamCacheStats.limitGb ?? 4}
                  onChange={(e) => {
                    const nextGb = Number(e.target.value);
                    setBusyBucketId("steam_remux");
                    void setSteamDashCacheLimitGb(nextGb)
                      .then((stats) => {
                        if (stats) onSteamCacheStatsChange?.(stats);
                        return runScan();
                      })
                      .finally(() => setBusyBucketId(null));
                  }}
                  className="bg-zinc-900 border border-zinc-700 rounded-md px-2 py-1 text-[10px] font-mono text-zinc-200 cursor-pointer"
                  title="Maximum Steam remux cache size"
                >
                  {[2, 4, 8, 16, 32].map((gb) => (
                    <option key={gb} value={gb}>
                      Cap {gb} GB
                    </option>
                  ))}
                </select>
              )}

              {b.configurableLocation && isTauriDesktop() && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleChangeBucketLocation(b)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-200 cursor-pointer"
                    title="Change cache folder location"
                  >
                    <FolderCog className="w-3 h-3 text-sky-400" />
                    <span>Set Path</span>
                  </button>
                  {b.id === "rife_temp" && (
                    <button
                      type="button"
                      onClick={() => void handleResetRifeLocation()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-400 hover:text-zinc-200 cursor-pointer"
                      title="Reset RIFE cache folder to default"
                    >
                      Default
                    </button>
                  )}
                </>
              )}

              {b.path && isTauriDesktop() && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleOpenBucketFolder(b)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-300 cursor-pointer"
                    title="Open folder in Explorer"
                  >
                    <FolderOpen className="w-3 h-3" />
                    <span>Open</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(b.path!, `path_${b.id}`)}
                    className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-300 cursor-pointer"
                    title="Copy folder path"
                  >
                    {copiedKey === `path_${b.id}` ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </>
              )}

              {b.clearable && (
                isConfirming ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleClearBucket(b)}
                      className="px-2 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white text-[10px] font-mono font-bold cursor-pointer"
                    >
                      {isBusy ? "Clearing…" : "Confirm"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBucketId(null)}
                      className="px-2 py-1 rounded-md bg-zinc-800 text-zinc-300 text-[10px] font-mono cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy || (b.bytes === 0 && b.count === 0)}
                    onClick={() => setConfirmBucketId(b.id)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-red-950/70 disabled:opacity-40 border border-zinc-700 hover:border-red-600/60 text-[10px] font-mono text-amber-400 hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        {/* Relative size bar */}
        <div className="h-1.5 w-full rounded-full bg-zinc-800/80 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${barPct}%`, backgroundColor: b.color }}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="bg-zinc-900/50 p-5 rounded-2xl border border-zinc-800/90 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-sky-400" />
            <span>Memory, Storage &amp; Cache Manager</span>
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Complete breakdown of program footprint, GPS &amp; map caches, thumbnails, temp workspaces, downloaded binaries, browser storage, and external linked albums.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {audit && (
            <span className="text-[10px] font-mono text-zinc-500">
              Scanned {new Date(audit.scannedAt).toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            disabled={scanning}
            onClick={() => void runScan()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-zinc-200 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${scanning ? "animate-spin" : ""}`} />
            <span>{scanning ? "Scanning…" : "Rescan"}</span>
          </button>
          <button
            type="button"
            disabled={!audit}
            onClick={handleExportReport}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-zinc-200 cursor-pointer disabled:opacity-50"
            title="Download full storage & cache audit report (.txt)"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export Audit</span>
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="px-3 py-2 rounded-lg bg-emerald-500/12 border border-emerald-500/40 text-[11px] font-mono text-emerald-200">
          {statusBanner}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
          <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
            <Database className="w-3 h-3 text-sky-400" />
            Program Total
          </div>
          <div className="text-base font-bold font-mono text-white mt-1 tabular-nums">
            {audit ? formatInfoSize(audit.totalProgramBytes) : "…"}
          </div>
          <div className="text-[10px] font-mono text-zinc-500">
            {audit ? `${formatInfoSize(clearableTotalBytes)} clearable` : "Calculating"}
          </div>
        </div>

        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
          <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
            <HardDrive className="w-3 h-3 text-orange-400" />
            Disk / Temp
          </div>
          <div className="text-base font-bold font-mono text-white mt-1 tabular-nums">
            {audit
              ? audit.isDesktop
                ? formatInfoSize(audit.totalDiskInternalBytes)
                : "Web Mode"
              : "…"}
          </div>
          <div className="text-[10px] font-mono text-zinc-500">
            {audit?.isDesktop ? `${diskBuckets.length} disk buckets` : "Desktop only"}
          </div>
        </div>

        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
          <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
            <Layers className="w-3 h-3 text-emerald-400" />
            Browser Store
          </div>
          <div className="text-base font-bold font-mono text-white mt-1 tabular-nums">
            {audit ? formatInfoSize(audit.totalBrowserBytes) : "…"}
          </div>
          <div className="text-[10px] font-mono text-zinc-500 truncate">
            {audit?.quotaLimitBytes
              ? `Quota ${formatInfoSize(audit.quotaLimitBytes)}`
              : `IDB + LocalStorage`}
          </div>
        </div>

        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
          <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
            <Cpu className="w-3 h-3 text-violet-400" />
            JS Heap RAM
          </div>
          <div className="text-base font-bold font-mono text-white mt-1 tabular-nums">
            {audit?.jsMemory ? formatInfoSize(audit.jsMemory.usedJSHeapSize) : "N/A"}
          </div>
          <div className="text-[10px] font-mono text-zinc-500 truncate">
            {audit?.jsMemory
              ? `Limit ${formatInfoSize(audit.jsMemory.jsHeapSizeLimit)}`
              : "Browser restricted"}
          </div>
        </div>

        <div className="bg-zinc-950 border border-amber-500/35 rounded-xl p-3 col-span-2 lg:col-span-1">
          <div className="text-[10px] font-mono uppercase text-amber-400 flex items-center gap-1">
            <ExternalLink className="w-3 h-3" />
            Linked Media
          </div>
          <div className="text-base font-bold font-mono text-amber-100 mt-1 tabular-nums">
            {formatInfoSize(linkedSummary.totalBytes)}
          </div>
          <div className="text-[10px] font-mono text-zinc-400">
            {linkedSummary.totalAlbums} albums · Read-only
          </div>
        </div>
      </div>

      {/* Tab Strip */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 pb-2.5">
        {(
          [
            { id: "overview", label: "Overview & Charts", icon: BarChart3 },
            { id: "caches", label: `Caches & Temp (${audit?.buckets.length ?? 0})`, icon: HardDrive },
            { id: "keys", label: `Browser & Keys (${audit?.topKeys.length ?? 0})`, icon: Activity },
            { id: "albums", label: `Linked Albums (${linkedSummary.totalAlbums})`, icon: ExternalLink },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors border ${
                active
                  ? "bg-sky-500/20 border-sky-400/60 text-sky-100"
                  : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview & Bar Charts */}
      {activeTab === "overview" && (
        <div className="space-y-4">
          {/* Segmented Proportional Distribution Bar */}
          {audit && audit.totalProgramBytes > 0 && (
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-200">
                  Relative Internal Footprint Distribution
                </span>
                <span className="text-[11px] font-mono text-zinc-400">
                  Total {formatInfoSize(audit.totalProgramBytes)} (excludes external linked albums)
                </span>
              </div>
              <div className="h-5 w-full rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden flex">
                {sortedBuckets
                  .filter((b) => b.bytes > 0)
                  .map((b) => {
                    const pct = (b.bytes / audit.totalProgramBytes) * 100;
                    if (pct < 0.35) return null;
                    return (
                      <div
                        key={b.id}
                        className="h-full transition-all duration-300 border-r border-black/30 last:border-r-0"
                        style={{ width: `${pct}%`, backgroundColor: b.color }}
                        title={`${b.label}: ${formatInfoSize(b.bytes)} (${pct.toFixed(1)}%)`}
                      />
                    );
                  })}
              </div>

              {/* Ranked Bar Chart */}
              <div className="space-y-2 pt-1">
                {sortedBuckets.slice(0, 12).map((b) => {
                  const widthPct = Math.max(b.bytes > 0 ? 1.2 : 0, (b.bytes / maxBucketBytes) * 100);
                  const sharePct = (b.bytes / audit.totalProgramBytes) * 100;
                  return (
                    <div key={b.id} className="grid grid-cols-[minmax(140px,220px)_1fr_108px] items-center gap-2.5 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: b.color }} />
                        <span className="truncate text-zinc-200">{b.label}</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-zinc-900 border border-zinc-800/80 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${widthPct}%`, backgroundColor: b.color }}
                        />
                      </div>
                      <div className="text-right font-mono tabular-nums text-zinc-300">
                        {formatInfoSize(b.bytes)}{" "}
                        <span className="text-zinc-500 text-[10px]">
                          {sharePct >= 0.1 ? `${sharePct.toFixed(1)}%` : "<0.1%"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Disk Free Space Gauges (Desktop) */}
          {audit?.isDesktop && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {renderDriveGauge("App Cache Drive Space", audit.appCacheFreeBytes, audit.appCacheTotalBytes)}
              {renderDriveGauge("RIFE Workspace Drive Space", audit.rifeFreeBytes, audit.rifeTotalBytes)}
            </div>
          )}

          {/* Browser Quota & JS Heap Bars */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {audit?.quotaLimitBytes && (
              <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-zinc-300 font-semibold">Browser Storage Quota</span>
                  <span className="text-zinc-400">
                    {formatInfoSize(audit.quotaUsedBytes ?? 0)} / {formatInfoSize(audit.quotaLimitBytes)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-500 transition-all duration-300"
                    style={{
                      width: `${Math.min(100, ((audit.quotaUsedBytes ?? 0) / audit.quotaLimitBytes) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}
            {audit?.jsMemory && (
              <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-zinc-300 font-semibold">Live Runtime JS Heap</span>
                  <span className="text-zinc-400">
                    {formatInfoSize(audit.jsMemory.usedJSHeapSize)} / {formatInfoSize(audit.jsMemory.jsHeapSizeLimit)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-violet-500 transition-all duration-300"
                    style={{
                      width: `${Math.min(100, (audit.jsMemory.usedJSHeapSize / audit.jsMemory.jsHeapSizeLimit) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Full Clear Action */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-zinc-950 p-4 rounded-xl border border-zinc-800">
            <div className="text-left space-y-0.5">
              <span className="text-xs font-bold text-zinc-200 font-mono flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Full Flush: Scrubber Filmstrips, IndexedDB Caches &amp; Memory
              </span>
              <span className="text-[10.5px] text-zinc-500 block">
                Clears all cached thumbnails, filmstrips, GPS index cache, and memory queues. Your linked albums and external media folders are never deleted.
              </span>
            </div>
            {showClearAllConfirm ? (
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onClearAllCaches();
                    setShowClearAllConfirm(false);
                    window.setTimeout(() => void runScan(), 450);
                  }}
                  className="bg-red-600 hover:bg-red-500 text-white font-mono text-[10px] font-bold px-3 py-1.5 rounded-lg border border-red-500 cursor-pointer"
                >
                  Confirm Purge
                </button>
                <button
                  type="button"
                  onClick={() => setShowClearAllConfirm(false)}
                  className="bg-zinc-800 text-zinc-300 hover:text-white font-mono text-[10px] px-3 py-1.5 rounded-lg border border-zinc-700 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowClearAllConfirm(true)}
                className="shrink-0 bg-zinc-900 hover:bg-zinc-800 text-amber-400 hover:text-amber-300 font-mono text-[10px] font-bold px-3 py-1.5 rounded-lg border border-amber-500/40 cursor-pointer"
              >
                Clear All Caches &amp; Memory
              </button>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Detailed Caches, Temp Files & Configurable Locations */}
      {activeTab === "caches" && (
        <div className="space-y-4">
          {audit?.isDesktop && diskBuckets.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-orange-400" />
                Desktop Disk, Temp Workspaces, Installers &amp; Binaries
              </div>
              <div className="space-y-2">
                {[...diskBuckets].sort((a, b) => b.bytes - a.bytes).map(renderBucketRow)}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-400" />
              Browser / WebView Caches (GPS Index, Albums, Thumbnails &amp; Config)
            </div>
            <div className="space-y-2">
              {[...browserBuckets].sort((a, b) => b.bytes - a.bytes).map(renderBucketRow)}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: IT Breakdown of LocalStorage & Largest Keys */}
      {activeTab === "keys" && audit && (
        <div className="space-y-4">
          {/* LocalStorage Groups Bar Chart */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-200">LocalStorage Breakdown by Category</span>
              <span className="font-mono text-[11px] text-zinc-400">
                {formatInfoSize(audit.totalLocalStorageBytes)} total
              </span>
            </div>
            <div className="space-y-1.5">
              {audit.localStorageGroups.map((g) => {
                const maxG = Math.max(1, audit.localStorageGroups[0]?.bytes || 1);
                return (
                  <div key={g.label} className="grid grid-cols-[170px_1fr_92px] items-center gap-2 text-[11px]">
                    <span className="truncate text-zinc-300">{g.label} ({g.count})</span>
                    <div className="h-2 rounded-full bg-zinc-900 overflow-hidden">
                      <div
                        className="h-full bg-indigo-500 rounded-full"
                        style={{ width: `${Math.max(2, (g.bytes / maxG) * 100)}%` }}
                      />
                    </div>
                    <span className="text-right font-mono text-zinc-300 tabular-nums">
                      {formatInfoSize(g.bytes)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Top Keys Table */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-zinc-800">
              <span className="text-xs font-semibold text-zinc-200">Top Largest Storage Keys</span>
              <div className="flex items-center gap-1 text-[10px] font-mono">
                {(["all", "IndexedDB", "localStorage"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setKeyFilter(f)}
                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                      keyFilter === f
                        ? "bg-sky-500/20 border-sky-400/60 text-sky-200"
                        : "bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {f === "all" ? "All" : f}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
              <table className="w-full text-left text-[11px] font-mono">
                <thead className="bg-zinc-900/90 text-zinc-400 sticky top-0">
                  <tr>
                    <th className="py-1.5 px-3 font-medium">Store</th>
                    <th className="py-1.5 px-3 font-medium">Key Name</th>
                    <th className="py-1.5 px-3 font-medium">Category</th>
                    <th className="py-1.5 px-3 font-medium text-right">Size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {filteredTopKeys.map((k) => (
                    <tr key={`${k.store}:${k.key}`} className="hover:bg-zinc-900/60">
                      <td className="py-1.5 px-3 whitespace-nowrap">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] ${
                            k.store === "IndexedDB"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-indigo-500/15 text-indigo-300"
                          }`}
                        >
                          {k.store}
                        </span>
                      </td>
                      <td className="py-1.5 px-3 text-zinc-200 max-w-[300px] truncate" title={k.key}>
                        {k.key}
                      </td>
                      <td className="py-1.5 px-3 text-zinc-400 whitespace-nowrap">{k.category}</td>
                      <td className="py-1.5 px-3 text-right text-zinc-100 tabular-nums whitespace-nowrap">
                        {formatInfoSize(k.bytes)}
                      </td>
                    </tr>
                  ))}
                  {filteredTopKeys.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-zinc-500">
                        No keys found for this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Separate External Linked Albums Section */}
      {activeTab === "albums" && (
        <div className="space-y-4">
          <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong>External Linked Albums (Read-Only):</strong> These folders stay on your hard drives and are only linked by StitchDVR. Clearing program caches, temp files, or browser storage <strong>never</strong> modifies or deletes your album media.
            </span>
          </div>

          {/* Linked Media Totals */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
              <div className="text-[10px] font-mono uppercase text-zinc-500">Total Size on Drive</div>
              <div className="text-base font-bold font-mono text-amber-200 mt-1 tabular-nums">
                {formatInfoSize(linkedSummary.totalBytes)}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">
                {linkedSummary.totalAlbums} linked album(s)
              </div>
            </div>
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
              <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
                <Film className="w-3 h-3 text-sky-400" />
                Total Videos
              </div>
              <div className="text-base font-bold font-mono text-white mt-1 tabular-nums">
                {linkedSummary.totalVideos.toLocaleString()}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">
                {linkedSummary.totalDurationSec > 0 ? formatDuration(linkedSummary.totalDurationSec) : "—"}
              </div>
            </div>
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
              <div className="text-[10px] font-mono uppercase text-zinc-500 flex items-center gap-1">
                <ImageIcon className="w-3 h-3 text-emerald-400" />
                Total Photos
              </div>
              <div className="text-base font-bold font-mono text-white mt-1 tabular-nums">
                {linkedSummary.totalPhotos.toLocaleString()}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">
                {linkedSummary.totalFiles.toLocaleString()} total files
              </div>
            </div>
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
              <div className="text-[10px] font-mono uppercase text-zinc-500">Album Sources</div>
              <div className="text-base font-bold font-mono text-white mt-1 tabular-nums">
                {linkedSummary.localAlbums} Local / {linkedSummary.youtubeAlbums} YT
              </div>
              <div className="text-[10px] font-mono text-zinc-500">
                {linkedSummary.missingStatsCount > 0
                  ? `${linkedSummary.missingStatsCount} need scan for size`
                  : "All sizes scanned"}
              </div>
            </div>
          </div>

          {/* Sort Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-200">Per-Album Drive Usage Comparison</span>
            <div className="flex items-center gap-1 text-[10px] font-mono">
              <span className="text-zinc-500 mr-1">Sort:</span>
              {(
                [
                  { id: "bytes", label: "Size" },
                  { id: "videos", label: "Videos" },
                  { id: "photos", label: "Photos" },
                  { id: "files", label: "Files" },
                  { id: "name", label: "Name" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setAlbumSort(s.id)}
                  className={`px-2 py-0.5 rounded border cursor-pointer ${
                    albumSort === s.id
                      ? "bg-amber-500/20 border-amber-400/60 text-amber-200"
                      : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Stacked Relative Album Bars & Details */}
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {sortedAlbums.map((row) => {
              const barPct = row.totalBytes > 0 ? Math.max(1.5, (row.totalBytes / maxAlbumBytes) * 100) : 0;
              return (
                <div
                  key={row.id}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="text-xs font-semibold text-zinc-100 truncate max-w-[260px]" title={row.name}>
                        {row.name}
                      </span>
                      <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
                        {row.kind === "youtube" ? "YouTube" : row.kind === "map_collection" ? "Map Set" : "Local Drive"}
                      </span>
                    </div>
                    <div className="font-mono text-xs font-bold text-amber-200 tabular-nums">
                      {row.hasStats ? formatInfoSize(row.totalBytes) : "Not scanned"}
                      {row.hasStats && linkedSummary.totalBytes > 0 && (
                        <span className="text-[10px] text-zinc-500 font-normal ml-1.5">
                          ({row.sharePct.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-300"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-zinc-400">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="text-sky-300">{row.totalVideos.toLocaleString()} videos</span>
                      <span className="text-emerald-300">{row.totalPhotos.toLocaleString()} photos</span>
                      <span>{row.totalFiles.toLocaleString()} total files</span>
                      {row.totalDurationSec > 0 && <span>{formatDuration(row.totalDurationSec)}</span>}
                      <span>{row.totalFolders} folder(s)</span>
                    </div>
                    <span>Scanned: {formatDateShort(row.lastScannedTimestamp)}</span>
                  </div>
                </div>
              );
            })}
            {sortedAlbums.length === 0 && (
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-6 text-center text-xs text-zinc-500">
                No linked albums yet.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
