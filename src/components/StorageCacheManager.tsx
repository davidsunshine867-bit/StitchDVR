import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, FolderCog, FolderOpen, HardDrive, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Album } from "../types";
import {
  buildLinkedAlbumsSummary,
  canClear,
  clearStorageBucket,
  formatStorageAuditReport,
  LinkedAlbumStorageRow,
  MemorySnapshot,
  readMemory,
  runFullStorageAudit,
  setCachePlace,
  setThumbsLimitGb,
  STORAGE_GROUPS,
  StorageAuditSnapshot,
  StorageBucket,
  StorageSafetyTag,
} from "../services/storageCacheManager";
import { isTauriDesktop, setSteamDashCacheLimitGb, SteamDashCacheStats } from "../platformFs";
import { pickLiquidFlowCacheFolder, setLiquidFlowCacheDir } from "../performanceSettings";
import { showInExplorer } from "../showInExplorer";
import { refuseWhileLocked } from "../playerLock";
import { openRollingTempFolder, pickRollingTempFolder } from "../diagRollingLog";
import {
  formatDuration,
  formatInfoSize,
  getThumbnailLimit,
  releaseHiddenPictures,
  safeCopyToClipboard,
} from "../utils";

type ManagerTab = "overview" | "caches" | "memory" | "albums" | "records";
type AlbumSortKey = "bytes" | "files" | "videos" | "photos" | "name";

interface StorageCacheManagerProps {
  albums?: Album[];
  onClearAllCaches: () => void;
  steamCacheStats?: SteamDashCacheStats | null;
  onSteamCacheStatsChange?: (stats: SteamDashCacheStats | null) => void;
  onLiquidFlowCacheChanged?: () => void;
}

const SAFETY: Record<StorageSafetyTag, { label: string; cls: string }> = {
  safe: { label: "Safe to clear", cls: "text-emerald-300 border-emerald-500/35 bg-emerald-500/10" },
  download: { label: "Needs a new download", cls: "text-amber-300 border-amber-500/35 bg-amber-500/10" },
  kept: { label: "Kept", cls: "text-zinc-300 border-zinc-600/50 bg-zinc-700/30" },
};

const ONE_COLOR = "#338ced";
const THUMB_LIMITS_GB = [5, 10, 20, 30, 50, 100, 200];
const STEAM_LIMITS_GB = [2, 4, 8, 16, 32, 64, 128];
const CARD = "bg-zinc-950 border border-zinc-800 rounded-xl";
const SMALL_BUTTON =
  "inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-200 cursor-pointer disabled:opacity-40 disabled:cursor-default";

const colorOf = (bucket: StorageBucket) => STORAGE_GROUPS.find((g) => g.id === bucket.group)?.color ?? ONE_COLOR;

/** formatInfoSize shows everything below 1 MB as 0 or a fraction of a MB. */
const size = (bytes: number) =>
  bytes > 0 && bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : formatInfoSize(bytes);
const share = (part: number, whole: number) => {
  const pct = whole > 0 ? (part / whole) * 100 : 0;
  return pct > 0 && pct < 0.1 ? "<0.1%" : `${pct.toFixed(1)}%`;
};
const withOption = (options: number[], current: number) =>
  options.includes(current) ? options : [...options, current].sort((a, b) => a - b);

const Bar: React.FC<{ value: number; max: number; color?: string; title?: string }> = ({
  value,
  max,
  color = ONE_COLOR,
  title,
}) => (
  <div className="h-2 w-full rounded bg-zinc-900 overflow-hidden" title={title}>
    <div
      className="h-full rounded-r"
      style={{ width: `${value > 0 ? Math.max(0.6, Math.min(100, (value / Math.max(1, max)) * 100)) : 0}%`, backgroundColor: color }}
    />
  </div>
);

interface Segment {
  label: string;
  bytes: number;
  color: string;
}

/** Parts of a whole next to each other, with the names and sizes below. */
const StackedBar: React.FC<{ parts: Segment[]; total: number }> = ({ parts, total }) => {
  const shown = parts.filter((p) => p.bytes > 0);
  return (
    <div className="space-y-2">
      <div className="h-4 w-full rounded overflow-hidden flex gap-[2px] bg-zinc-900">
        {shown.map((p) => (
          <div
            key={p.label}
            style={{ width: `${(p.bytes / Math.max(1, total)) * 100}%`, minWidth: 2, backgroundColor: p.color }}
            title={`${p.label}: ${size(p.bytes)} (${share(p.bytes, total)})`}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
        {shown.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5 text-zinc-300">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: p.color }} />
            {p.label}
            <span className="font-mono text-zinc-400">{size(p.bytes)}</span>
          </span>
        ))}
      </div>
    </div>
  );
};

const BarRow: React.FC<{ label: string; value: number; max: number; color?: string; note?: string }> = ({
  label,
  value,
  max,
  color,
  note,
}) => (
  <div
    className="grid grid-cols-[minmax(120px,270px)_1fr_150px] items-center gap-2.5 text-[11px]"
    title={`${label}: ${size(value)}${note ? ` (${note})` : ""}`}
  >
    <span className="truncate text-zinc-200">{label}</span>
    <Bar value={value} max={max} color={color} />
    <span className="text-right font-mono tabular-nums text-zinc-300 whitespace-nowrap">
      {size(value)} {note && <span className="text-zinc-500 text-[10px]">{note}</span>}
    </span>
  </div>
);

const Tile: React.FC<{ label: string; value: string; note: string }> = ({ label, value, note }) => (
  <div className={`${CARD} p-3 min-w-0`}>
    <div className="text-[10.5px] text-zinc-400 truncate">{label}</div>
    <div className="text-base font-bold text-white mt-1">{value}</div>
    <div className="text-[10px] text-zinc-500 truncate" title={note}>{note}</div>
  </div>
);

const Title: React.FC<{ children: React.ReactNode; note?: string }> = ({ children, note }) => (
  <div className="flex flex-wrap items-baseline justify-between gap-2">
    <span className="text-xs font-semibold text-zinc-200">{children}</span>
    {note && <span className="text-[11px] text-zinc-500">{note}</span>}
  </div>
);

/** A button that asks once more before it does something. */
const ConfirmButton: React.FC<{
  label: string;
  confirmLabel: string;
  disabled?: boolean;
  onConfirm: () => void;
}> = ({ label, confirmLabel, disabled, onConfirm }) => {
  const [isAsking, setIsAsking] = useState(false);
  if (!isAsking) {
    return (
      <button type="button" disabled={disabled} onClick={() => setIsAsking(true)} className={SMALL_BUTTON}>
        <Trash2 className="w-3 h-3 text-amber-400" />
        {label}
      </button>
    );
  }
  return (
    <span className="inline-flex gap-1">
      <button
        type="button"
        onClick={() => {
          setIsAsking(false);
          onConfirm();
        }}
        className="px-2 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white text-[10px] font-mono font-bold cursor-pointer"
      >
        {confirmLabel}
      </button>
      <button type="button" onClick={() => setIsAsking(false)} className={SMALL_BUTTON}>
        Cancel
      </button>
    </span>
  );
};

const KIND_LABEL: Record<LinkedAlbumStorageRow["kind"], string> = {
  local: "On your drives",
  youtube: "YouTube",
  map_collection: "Map collection",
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
  const [memory, setMemory] = useState<MemorySnapshot | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [busy, setBusy] = useState<{ id: string; text: string } | null>(null);
  const [status, setStatus] = useState<{ text: string; isError: boolean } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [albumSort, setAlbumSort] = useState<AlbumSortKey>("bytes");

  const albumsRef = useRef(albums);
  albumsRef.current = albums;
  const isMountedRef = useRef(true);

  const scan = useCallback(async () => {
    setIsScanning(true);
    try {
      const [nextAudit, nextMemory] = await Promise.all([runFullStorageAudit(albumsRef.current), readMemory()]);
      if (!isMountedRef.current) return;
      setAudit(nextAudit);
      setMemory(nextMemory);
    } catch (err) {
      if (isMountedRef.current) setStatus({ text: `Could not measure the storage: ${String(err)}`, isError: true });
    } finally {
      if (isMountedRef.current) setIsScanning(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void scan();
    return () => {
      isMountedRef.current = false;
    };
  }, [scan]);

  // Memory changes all the time, so it is read again while it is on screen
  useEffect(() => {
    if (activeTab !== "memory") return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void readMemory().then((next) => isMountedRef.current && setMemory(next));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [activeTab]);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let stop: (() => void) | null = null;
    let isGone = false;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const unlisten = await listen<[string, number, number]>("cache-move-progress", ({ payload: [id, done, all] }) =>
        setBusy({ id, text: `Moving ${done.toLocaleString()} of ${all.toLocaleString()} files…` }),
      );
      if (isGone) unlisten();
      else stop = unlisten;
    });
    return () => {
      isGone = true;
      stop?.();
    };
  }, []);

  const linked = useMemo(() => buildLinkedAlbumsSummary(albums, audit?.albumUse), [albums, audit]);
  const sortedAlbums = useMemo(
    () =>
      [...linked.rows].sort((a, b) =>
        albumSort === "name" ? a.name.localeCompare(b.name) : b[albumSort] - a[albumSort] || b.files - a.files,
      ),
    [linked, albumSort],
  );

  /** Does something with one bucket, says how it went, and measures again. */
  const run = useCallback(
    async (id: string, text: string, work: () => Promise<string | null>) => {
      setBusy({ id, text });
      setStatus(null);
      try {
        const done = await work();
        if (done) setStatus({ text: done, isError: false });
        if (done) await scan();
      } catch (err) {
        setStatus({ text: String(err instanceof Error ? err.message : err), isError: true });
      } finally {
        setBusy(null);
      }
    },
    [scan],
  );

  const clear = (bucket: StorageBucket) => {
    if (refuseWhileLocked("any")) return;
    void run(bucket.id, "Clearing…", async () => {
      const { deletedCount, freedBytes } = await clearStorageBucket(bucket);
      if (bucket.id === "steam_dash" && steamCacheStats) {
        onSteamCacheStatsChange?.({ ...steamCacheStats, totalBytes: 0, fileCount: 0 });
      }
      if (bucket.id === "rife_temp") onLiquidFlowCacheChanged?.();
      return deletedCount > 0
        ? `${bucket.label}: ${deletedCount.toLocaleString()} ${bucket.countUnit} cleared, ${size(freedBytes)}.`
        : `${bucket.label}: nothing could be cleared. What is left may be in use.`;
    });
  };

  const choosePlace = (bucket: StorageBucket, useDefault: boolean) => {
    if (refuseWhileLocked("any")) return;
    void run(bucket.id, useDefault ? "Moving back…" : "Choose a folder…", async () => {
      if (bucket.id === "diag_temp") {
        const picked = await pickRollingTempFolder();
        return picked && `Diagnostic logs now go to ${picked}.`;
      }
      const picked = useDefault ? null : await pickLiquidFlowCacheFolder(bucket.path);
      if (!useDefault && !picked) return null;
      if (bucket.id === "rife_temp") {
        const stats = await setLiquidFlowCacheDir(picked);
        onLiquidFlowCacheChanged?.();
        return `RIFE temp files now go to ${stats?.cacheDir ?? picked ?? "the default folder"}.`;
      }
      setBusy({ id: bucket.id, text: "Moving…" });
      const { path, movedFiles, leftFiles } = await setCachePlace(bucket.id, picked);
      const left = leftFiles > 0 ? ` ${leftFiles.toLocaleString()} files were in use and stayed behind.` : "";
      return `${bucket.label} now go to ${path}. ${movedFiles.toLocaleString()} files moved.${left}`;
    });
  };

  const copy = (text: string, id: string) =>
    void safeCopyToClipboard(text).then((ok) => {
      if (!ok) return;
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1600);
    });

  const saveReport = () => {
    if (!audit) return;
    const url = URL.createObjectURL(
      new Blob([formatStorageAuditReport(audit, linked, memory, size)], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `stitchdvr-storage-${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const total = audit?.totalBytes ?? 0;
  const clearable = (audit?.buckets ?? []).filter((b) => b.safety === "safe").reduce((sum, b) => sum + b.bytes, 0);
  const groups = STORAGE_GROUPS.map((g) => {
    const buckets = (audit?.buckets ?? []).filter((b) => b.group === g.id);
    return { ...g, buckets, bytes: buckets.reduce((sum, b) => sum + b.bytes, 0) };
  }).filter((g) => g.buckets.length > 0);
  const gps = audit?.database.find((b) => b.id === "idb_gps_cache");

  const renderBucket = (b: StorageBucket, max: number) => {
    const isBusy = busy?.id === b.id;
    const isDesktop = isTauriDesktop();
    const canChoose = isDesktop && (b.defaultPath !== undefined || b.id === "rife_temp" || b.id === "diag_temp");
    const isMoved = b.defaultPath !== undefined && b.defaultPath !== b.path;
    return (
      <div key={b.id} className={`${CARD} p-3.5 space-y-2`}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-zinc-100">{b.label}</span>
              <span className={`text-[9.5px] px-1.5 py-0.5 rounded border ${SAFETY[b.safety].cls}`}>
                {SAFETY[b.safety].label}
              </span>
              <span className="text-[10px] font-mono text-zinc-500">
                {b.count.toLocaleString()} {b.countUnit}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-snug">{b.description}</p>
            {b.path && <div className="text-[10px] font-mono text-zinc-500 break-all select-text">{b.path}</div>}
          </div>
          <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
            <div className="flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-sm font-bold text-white">{size(b.bytes)}</span>
              {b.group !== "db" && <span className="text-[10px] text-zinc-500">{share(b.bytes, total)}</span>}
            </div>
            {isBusy ? (
              <span className="text-[10.5px] font-mono text-sky-300">{busy?.text}</span>
            ) : (
              <div className="flex flex-wrap sm:justify-end items-center gap-1.5">
                {b.limitGb !== undefined && (
                  <select
                    value={b.limitGb}
                    disabled={Boolean(busy)}
                    onChange={(e) => {
                      const gb = Number(e.target.value);
                      void run(b.id, "Changing the limit…", async () => {
                        await setThumbsLimitGb(gb);
                        return `${b.label}: the limit is now ${gb} GB.`;
                      });
                    }}
                    className={SMALL_BUTTON}
                    title="The longest unused pictures are cleared at this size"
                  >
                    {withOption(THUMB_LIMITS_GB, b.limitGb).map((gb) => (
                      <option key={gb} value={gb}>
                        Up to {gb} GB
                      </option>
                    ))}
                  </select>
                )}
                {b.id === "steam_dash" && steamCacheStats && (
                  <select
                    value={steamCacheStats.limitGb}
                    disabled={Boolean(busy)}
                    onChange={(e) => {
                      const gb = Number(e.target.value);
                      void run(b.id, "Changing the limit…", async () => {
                        const stats = await setSteamDashCacheLimitGb(gb);
                        if (stats) onSteamCacheStatsChange?.(stats);
                        return `${b.label}: the limit is now ${gb} GB.`;
                      });
                    }}
                    className={SMALL_BUTTON}
                    title="The oldest copies are cleared at this size"
                  >
                    {withOption(STEAM_LIMITS_GB, steamCacheStats.limitGb).map((gb) => (
                      <option key={gb} value={gb}>
                        Up to {gb} GB
                      </option>
                    ))}
                  </select>
                )}
                {canChoose && (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => choosePlace(b, false)}
                    className={SMALL_BUTTON}
                    title="Keep this in another folder or on another drive"
                  >
                    <FolderCog className="w-3 h-3 text-sky-400" />
                    Change folder
                  </button>
                )}
                {isDesktop && (isMoved || b.id === "rife_temp") && (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => choosePlace(b, true)}
                    className={SMALL_BUTTON}
                    title="Go back to the default folder"
                  >
                    Default
                  </button>
                )}
                {b.path && isDesktop && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void (b.id === "diag_temp" ? openRollingTempFolder() : showInExplorer(b.path!, false))
                      }
                      className={SMALL_BUTTON}
                      title="Open this folder in Explorer"
                    >
                      <FolderOpen className="w-3 h-3" />
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => copy(b.path!, b.id)}
                      className={SMALL_BUTTON}
                      title="Copy the folder path"
                    >
                      {copiedId === b.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </>
                )}
                {canClear(b) && (
                  <ConfirmButton
                    label="Clear"
                    confirmLabel={b.safety === "download" ? "Delete the videos" : "Clear now"}
                    disabled={Boolean(busy) || b.count === 0}
                    onConfirm={() => clear(b)}
                  />
                )}
              </div>
            )}
          </div>
        </div>
        <Bar value={b.bytes} max={max} color={colorOf(b)} />
      </div>
    );
  };

  const renderDrives = () => {
    const shown = (audit?.drives ?? []).filter((d) => d.totalBytes);
    if (!audit || shown.length === 0) return null;
    return (
      <div className={`${CARD} p-4 space-y-4`}>
        <Title note="Each file counts once, also when it is in several albums">Your drives</Title>
        {shown.map((d) => {
          const all = d.totalBytes!;
          const free = d.freeBytes ?? 0;
          const used = Math.max(0, all - free);
          const inAlbums = Math.min(used, audit.albumDrives[d.root]?.bytes ?? 0);
          const program = Math.min(
            used - inAlbums,
            audit.buckets
              .filter((b) => b.path?.toUpperCase().startsWith(d.root.toUpperCase()))
              .reduce((sum, b) => sum + b.bytes, 0),
          );
          return (
            <div key={d.root} className="space-y-1.5">
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span className="font-semibold">{d.root}</span>
                <span className={free / all < 0.1 ? "text-amber-300" : "text-zinc-400"}>
                  {size(free)} free of {size(all)}
                  {free / all < 0.1 && ", almost full"}
                </span>
              </div>
              <StackedBar
                total={all}
                parts={[
                  { label: "StitchDVR", bytes: program, color: "#338ced" },
                  { label: "Linked albums", bytes: inAlbums, color: "#e76624" },
                  { label: "Other files", bytes: used - inAlbums - program, color: "#71717a" },
                ]}
              />
            </div>
          );
        })}
      </div>
    );
  };

  const tabs: Array<{ id: ManagerTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "caches", label: "Files and caches" },
    { id: "memory", label: "Memory" },
    { id: "albums", label: `Linked Albums (${linked.rows.length})` },
    { id: "records", label: "Largest records" },
  ];
  const maxBucket = Math.max(1, ...(audit?.buckets ?? []).map((b) => b.bytes));
  const maxDb = Math.max(1, ...(audit?.database ?? []).map((b) => b.bytes));
  const maxAlbum = Math.max(1, ...linked.rows.map((r) => r.bytes));
  const programMemory = (memory?.programs ?? []).reduce((sum, p) => sum + p.bytes, 0);

  return (
    <div className="bg-zinc-900/50 p-5 rounded-2xl border border-zinc-800/90 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-sky-400" />
            Memory, Storage and Cache Manager
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            Everything StitchDVR keeps on this computer, how big it is and where it is.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {audit && (
            <span className="text-[10px] text-zinc-500">Measured {new Date(audit.scannedAt).toLocaleTimeString()}</span>
          )}
          <button type="button" disabled={isScanning} onClick={() => void scan()} className={SMALL_BUTTON}>
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${isScanning ? "animate-spin" : ""}`} />
            {isScanning ? "Measuring…" : "Measure again"}
          </button>
          <button type="button" disabled={!audit} onClick={saveReport} className={SMALL_BUTTON}>
            <Download className="w-3.5 h-3.5" />
            Save report
          </button>
        </div>
      </div>

      {status && (
        <div
          role="status"
          className={`px-3 py-2 rounded-lg border text-[11px] break-words ${
            status.isError
              ? "bg-red-500/10 border-red-500/40 text-red-200"
              : "bg-emerald-500/10 border-emerald-500/40 text-emerald-200"
          }`}
        >
          {status.text}
        </div>
      )}
      {audit?.problems.map((problem) => (
        <div key={problem} className="px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-200">
          {problem}
        </div>
      ))}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <Tile
          label="StitchDVR on disk"
          value={audit ? size(total) : "Measuring…"}
          note={audit?.isDesktop === false ? "Browser version" : "Without your linked albums"}
        />
        <Tile label="Can be cleared" value={audit ? size(clearable) : "…"} note="Made again when needed" />
        <Tile
          label="GPS coordinates"
          value={gps ? size(gps.bytes) : "…"}
          note={gps ? `About, albums: ${gps.count}` : "In the app database"}
        />
        <Tile
          label="Memory in use"
          value={memory ? size(programMemory || memory.heapUsedBytes || 0) : "…"}
          note={memory ? `${(memory.thumbnails + memory.filmstrips).toLocaleString()} pictures held` : ""}
        />
        <Tile
          label="Linked albums"
          value={size(linked.bytes)}
          note={`${linked.videos.toLocaleString()} videos, ${linked.photos.toLocaleString()} photos`}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 pb-2.5" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer border ${
              activeTab === tab.id
                ? "bg-sky-500/20 border-sky-400/60 text-sky-100"
                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "overview" && audit && (
        <div className="space-y-4">
          <div className={`${CARD} p-4 space-y-3`}>
            <Title note="Linked albums are not in this">What takes up the {size(total)}</Title>
            <StackedBar total={total} parts={groups.map((g) => ({ label: g.label, bytes: g.bytes, color: g.color }))} />
          </div>
          <div className={`${CARD} p-4 space-y-2`}>
            <Title>Largest first</Title>
            {audit.buckets
              .filter((b) => b.bytes > 0)
              .map((b) => (
                <BarRow
                  key={b.id}
                  label={b.label}
                  value={b.bytes}
                  max={maxBucket}
                  color={colorOf(b)}
                  note={share(b.bytes, total)}
                />
              ))}
          </div>
          <div className={`${CARD} p-4 space-y-2`}>
            <Title note="Estimated before the database packs it">Inside the app database</Title>
            {audit.database.map((b) => (
              <BarRow key={b.id} label={b.label} value={b.bytes} max={maxDb} />
            ))}
          </div>
          {renderDrives()}
          <div className={`${CARD} p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Clear everything that is made again by itself
              </span>
              <p className="text-[11px] text-zinc-400">
                Albums have to be scanned again afterwards. Your photos and videos, albums, flags, settings, remixes,
                places you set by hand, finished RIFE videos and saved YouTube videos stay.
              </p>
            </div>
            <ConfirmButton
              label="Clear all caches"
              confirmLabel="Clear and restart the window"
              disabled={Boolean(busy)}
              onConfirm={onClearAllCaches}
            />
          </div>
        </div>
      )}

      {activeTab === "caches" && audit && (
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.id} className="space-y-2">
              <Title note={size(g.bytes)}>{g.label}</Title>
              {g.buckets.map((b) => renderBucket(b, maxBucket))}
            </div>
          ))}
          <div className="space-y-2">
            <Title note="Estimated. The space is given back to the drive a little later.">Inside the app database</Title>
            {audit.database.map((b) => renderBucket(b, maxDb))}
          </div>
        </div>
      )}

      {activeTab === "memory" && memory && (
        <div className="space-y-4">
          {memory.programs.length > 0 && (
            <div className={`${CARD} p-4 space-y-2`}>
              <Title note={`${size(programMemory)} together`}>StitchDVR and what it started</Title>
              {memory.programs.map((p) => (
                <BarRow
                  key={p.name}
                  label={p.name}
                  value={p.bytes}
                  max={memory.programs[0].bytes}
                  note={p.processes > 1 ? `×${p.processes}` : undefined}
                />
              ))}
            </div>
          )}
          <div className={`${CARD} p-4 space-y-2`}>
            <Title>How full it is</Title>
            {memory.ramTotalBytes !== null && (
              <BarRow
                label="Memory of this computer"
                value={memory.ramUsedBytes ?? 0}
                max={memory.ramTotalBytes}
                note={`/ ${size(memory.ramTotalBytes)}`}
              />
            )}
            {memory.heapLimitBytes !== null && (
              <BarRow
                label="Program window"
                value={memory.heapUsedBytes ?? 0}
                max={memory.heapLimitBytes}
                note={`/ ${size(memory.heapLimitBytes)}`}
              />
            )}
          </div>
          <div className={`${CARD} p-4 space-y-3`}>
            <Title note={`Limit ${getThumbnailLimit().toLocaleString()} pictures, set in Engine Options`}>
              Pictures held in memory
            </Title>
            <BarRow
              label={`${memory.thumbnails.toLocaleString()} thumbnails`}
              value={memory.thumbnailBytes}
              max={Math.max(memory.thumbnailBytes, memory.filmstripBytes)}
            />
            <BarRow
              label={`${memory.filmstrips.toLocaleString()} filmstrips`}
              value={memory.filmstripBytes}
              max={Math.max(memory.thumbnailBytes, memory.filmstripBytes)}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-zinc-400">
                Above the limit, pictures that are not on screen are let go while nothing plays.
              </p>
              <button
                type="button"
                className={SMALL_BUTTON}
                onClick={() => {
                  if (refuseWhileLocked("any")) return;
                  const released = releaseHiddenPictures();
                  setStatus({ text: `${released.toLocaleString()} pictures were let go.`, isError: false });
                  void readMemory().then(setMemory);
                }}
              >
                Let go of hidden pictures now
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === "albums" && (
        <div className="space-y-4">
          <div className="px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-950 text-[11px] text-zinc-300 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            These are your own folders. StitchDVR only links to them, and nothing on this screen can change or delete them.
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <Tile label="Size of all albums" value={size(linked.bytes)} note="A file in two albums counts twice" />
            <Tile
              label="Videos"
              value={linked.videos.toLocaleString()}
              note={linked.durationSec > 0 ? formatDuration(linked.durationSec) : "Length not known yet"}
            />
            <Tile label="Photos" value={linked.photos.toLocaleString()} note={`${linked.files.toLocaleString()} files in all`} />
            <Tile
              label="Albums"
              value={linked.rows.length.toLocaleString()}
              note={linked.unmeasured > 0 ? `${linked.unmeasured} not scanned yet, open them once` : "All measured"}
            />
          </div>
          {renderDrives()}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-200">Size of each album</span>
            <label className="text-[11px] text-zinc-400 flex items-center gap-1.5">
              Sort by
              <select
                value={albumSort}
                onChange={(e) => setAlbumSort(e.target.value as AlbumSortKey)}
                className={SMALL_BUTTON}
              >
                <option value="bytes">Size</option>
                <option value="files">Files</option>
                <option value="videos">Videos</option>
                <option value="photos">Photos</option>
                <option value="name">Name</option>
              </select>
            </label>
          </div>
          <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
            {sortedAlbums.map((row) => (
              <div key={row.id} className={`${CARD} p-3 space-y-1.5`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-100 truncate" title={row.name}>
                      {row.name}
                    </span>
                    <span className="text-[10px] text-zinc-500 whitespace-nowrap">
                      {row.kind === "local" && row.drives.length > 0 ? row.drives.join(", ") : KIND_LABEL[row.kind]}
                    </span>
                  </div>
                  <span className="font-mono text-xs font-bold text-white tabular-nums whitespace-nowrap">
                    {row.bytes > 0 ? size(row.bytes) : row.kind === "youtube" ? "Online" : "Not scanned yet"}
                    {row.bytes > 0 && (
                      <span className="text-[10px] text-zinc-500 font-normal ml-1.5">{share(row.bytes, linked.bytes)}</span>
                    )}
                  </span>
                </div>
                <Bar value={row.bytes} max={maxAlbum} />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-zinc-400">
                  <span>{row.videos.toLocaleString()} videos</span>
                  <span>{row.photos.toLocaleString()} photos</span>
                  {row.durationSec > 0 && <span>{formatDuration(row.durationSec)}</span>}
                  {row.files > 0 && row.bytes > 0 && <span>{size(row.bytes / row.files)} per file</span>}
                  {row.lastScannedTimestamp && (
                    <span>Scanned {new Date(row.lastScannedTimestamp).toLocaleDateString()}</span>
                  )}
                  {row.folders.length > 0 && (
                    <span className="truncate max-w-full" title={row.folders.join("\n")}>
                      {row.folders.length === 1 ? row.folders[0] : `${row.folders.length} folders`}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {sortedAlbums.length === 0 && (
              <div className={`${CARD} p-6 text-center text-xs text-zinc-500`}>No linked albums yet.</div>
            )}
          </div>
        </div>
      )}

      {activeTab === "records" && audit && (
        <div className="space-y-4">
          <div className={`${CARD} p-4 space-y-2`}>
            <Title>Settings by subject</Title>
            {audit.localStorageGroups.map((g) => (
              <BarRow
                key={g.label}
                label={`${g.label} (${g.count})`}
                value={g.bytes}
                max={audit.localStorageGroups[0].bytes}
              />
            ))}
          </div>
          <div className={`${CARD} overflow-auto max-h-[420px]`}>
            <table className="w-full text-left text-[11px]">
              <thead className="bg-zinc-900 text-zinc-400 sticky top-0">
                <tr>
                  <th className="py-1.5 px-3 font-medium">Record</th>
                  <th className="py-1.5 px-3 font-medium">What it is</th>
                  <th className="py-1.5 px-3 font-medium">Stored in</th>
                  <th className="py-1.5 px-3 font-medium text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {audit.topKeys.map((k) => (
                  <tr key={`${k.store}:${k.key}`}>
                    <td className="py-1.5 px-3 font-mono text-zinc-200 max-w-[300px] truncate" title={k.key}>
                      {k.key}
                    </td>
                    <td className="py-1.5 px-3 text-zinc-400">{k.category}</td>
                    <td className="py-1.5 px-3 text-zinc-400">{k.store === "IndexedDB" ? "Database" : "Settings"}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums text-zinc-100 whitespace-nowrap">
                      {size(k.bytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
