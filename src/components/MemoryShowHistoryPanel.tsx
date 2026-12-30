import React, { useEffect, useState } from "react";
import {
  History,
  Play,
  Info,
  List as ListIcon,
  FolderOpen,
  Maximize2,
  X,
  ChevronDown,
  Film,
  Image as ImageIcon,
  Search,
} from "lucide-react";
import { Album } from "../types";
import { PlottedMediaPoint } from "./WorldMapView";
import { getCachedMapThumbUrl, requestMapThumbUrl } from "./mapThumbnailHelper";

export interface MemoryShowHistoryEntry {
  uid: number;
  point: PlottedMediaPoint;
  playedAtMs: number;
}

interface HistoryThumbProps {
  point: PlottedMediaPoint;
  sizeClass?: string;
}

const HistoryThumb: React.FC<HistoryThumbProps> = ({ point, sizeClass = "w-14 h-10" }) => {
  const [url, setUrl] = useState<string>(() => getCachedMapThumbUrl(point.video) || "");

  useEffect(() => {
    const cached = getCachedMapThumbUrl(point.video);
    if (cached) {
      setUrl(cached);
      return;
    }
    let alive = true;
    void requestMapThumbUrl(point.video, { allowWhileBackgroundPaused: true }).then((res) => {
      if (alive && res) setUrl(res);
    });
    return () => {
      alive = false;
    };
  }, [point.video.id]);

  return (
    <div
      className={`${sizeClass} relative shrink-0 rounded-md overflow-hidden bg-zinc-900 border border-zinc-700/80 flex items-center justify-center`}
    >
      {url ? (
        <img
          src={url}
          alt={point.video.name}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ) : point.isPhotoItem ? (
        <ImageIcon className="w-4 h-4 text-zinc-500" />
      ) : (
        <Film className="w-4 h-4 text-zinc-500" />
      )}
      {!point.isPhotoItem && (
        <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-black/80 text-[8px] font-mono text-sky-300">
          VID
        </span>
      )}
    </div>
  );
};

interface HistoryAlbumActionProps {
  matchingAlbums: Album[];
  onPickAlbum: (album: Album) => void;
}

const HistoryAlbumAction: React.FC<HistoryAlbumActionProps> = ({
  matchingAlbums,
  onPickAlbum,
}) => {
  const [open, setOpen] = useState(false);
  if (matchingAlbums.length === 0) return null;

  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => {
          if (matchingAlbums.length === 1) {
            onPickAlbum(matchingAlbums[0]);
          } else {
            setOpen((v) => !v);
          }
        }}
        className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200 text-[10px] font-medium cursor-pointer transition-colors"
        title={
          matchingAlbums.length > 1
            ? `In ${matchingAlbums.length} albums, click to choose`
            : `Open in album: ${matchingAlbums[0].name}`
        }
      >
        <FolderOpen className="w-3 h-3 shrink-0" />
        <span className="hidden sm:inline">
          Album{matchingAlbums.length > 1 ? ` (${matchingAlbums.length})` : ""}
        </span>
        {matchingAlbums.length > 1 && <ChevronDown className="w-2.5 h-2.5" />}
      </button>
      {open && matchingAlbums.length > 1 && (
        <div
          className="absolute right-0 top-full mt-1 w-52 bg-zinc-950 border border-zinc-700 rounded-lg shadow-2xl overflow-hidden z-[280]"
          onMouseLeave={() => setOpen(false)}
        >
          <div className="px-2.5 py-1 text-[9.5px] font-mono uppercase tracking-wider text-zinc-400 border-b border-zinc-800">
            Open in Album
          </div>
          <div className="max-h-44 overflow-y-auto divide-y divide-zinc-800/70">
            {matchingAlbums.map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onPickAlbum(alb);
                }}
                className="w-full text-left px-2.5 py-1.5 text-[11px] text-zinc-100 hover:bg-emerald-600/25 flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3 h-3 text-emerald-400 shrink-0" />
                <span className="truncate">{alb.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface MemoryShowHistoryRowProps {
  entry: MemoryShowHistoryEntry;
  isCurrent: boolean;
  matchingAlbums: Album[];
  onOpenInList: (pt: PlottedMediaPoint) => void;
  onOpenInAlbum: (album: Album, pt: PlottedMediaPoint) => void;
  onPlay: (pt: PlottedMediaPoint) => void;
  onInfo: (pt: PlottedMediaPoint) => void;
  onItemContextMenu?: (e: React.MouseEvent, pt: PlottedMediaPoint) => void;
}

const MemoryShowHistoryRow: React.FC<MemoryShowHistoryRowProps> = ({
  entry,
  isCurrent,
  matchingAlbums,
  onOpenInList,
  onOpenInAlbum,
  onPlay,
  onInfo,
  onItemContextMenu,
}) => {
  const { point } = entry;
  const dateText =
    point.timestampMs > 0 ? new Date(point.timestampMs).toLocaleDateString() : "";

  return (
    <div
      onContextMenu={(e) => onItemContextMenu?.(e, point)}
      className={`p-2 rounded-lg border transition-colors ${
        isCurrent
          ? "bg-emerald-950/35 border-emerald-500/50"
          : "bg-zinc-900/75 border-zinc-800/90 hover:border-zinc-700"
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => onPlay(point)}
          className="cursor-pointer rounded-md focus:outline-none focus:ring-1 focus:ring-sky-400"
          title="Play video or view photo"
        >
          <HistoryThumb point={point} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            {isCurrent && (
              <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-600/35 border border-emerald-400/50 text-[9px] font-mono uppercase tracking-wider text-emerald-200">
                Current
              </span>
            )}
            <span className="text-[11px] font-semibold text-white truncate">
              {point.locationLabel || "Memory Location"}
            </span>
          </div>
          <div className="text-[10px] font-mono text-zinc-400 truncate mt-0.5">
            {dateText ? `${dateText} · ` : ""}
            {point.video.name}
          </div>
          <div className="flex flex-wrap items-center gap-1 mt-1.5">
            <button
              type="button"
              onClick={() => onOpenInList(point)}
              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/80 text-zinc-200 text-[10px] font-medium cursor-pointer transition-colors"
              title="Open and highlight this item in Folders View"
            >
              <ListIcon className="w-3 h-3 shrink-0 text-sky-300" />
              <span className="hidden sm:inline">Folders</span>
            </button>
            <HistoryAlbumAction
              matchingAlbums={matchingAlbums}
              onPickAlbum={(alb) => onOpenInAlbum(alb, point)}
            />
            <button
              type="button"
              onClick={() => onPlay(point)}
              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded bg-blue-600/25 hover:bg-blue-600/45 border border-blue-500/40 text-blue-200 text-[10px] font-medium cursor-pointer transition-colors"
              title="Play full video or view full picture"
            >
              <Play className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Play</span>
            </button>
            <button
              type="button"
              onClick={() => onInfo(point)}
              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/40 text-amber-200 text-[10px] font-medium cursor-pointer transition-colors"
              title="Open advanced Media Info"
            >
              <Info className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Info</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface MemoryShowHistoryPanelProps {
  entries: MemoryShowHistoryEntry[];
  expanded: boolean;
  onToggleExpand: (expanded: boolean) => void;
  onClose: () => void;
  resolveMatchingAlbums: (pt: PlottedMediaPoint) => Album[];
  onOpenInList: (pt: PlottedMediaPoint) => void;
  onOpenInAlbum: (album: Album, pt: PlottedMediaPoint) => void;
  onPlay: (pt: PlottedMediaPoint) => void;
  onInfo: (pt: PlottedMediaPoint) => void;
  onItemContextMenu?: (e: React.MouseEvent, pt: PlottedMediaPoint) => void;
  anchorClassName?: string;
}

export const MemoryShowHistoryPanel: React.FC<MemoryShowHistoryPanelProps> = ({
  entries,
  expanded,
  onToggleExpand,
  onClose,
  resolveMatchingAlbums,
  onOpenInList,
  onOpenInAlbum,
  onPlay,
  onInfo,
  onItemContextMenu,
  anchorClassName = "top-16 right-4",
}) => {
  const [filterText, setFilterText] = useState("");
  const recentSix = entries.slice(0, 6);

  if (expanded) {
    const q = filterText.trim().toLowerCase();
    const visibleAll = q
      ? entries.filter((e) => {
          const hay = `${e.point.locationLabel} ${e.point.video.name}`.toLowerCase();
          return hay.includes(q);
        })
      : entries;

    return (
      <div
        className="fixed inset-0 z-[245] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={() => onToggleExpand(false)}
      >
        <div
          className="w-full max-w-3xl max-h-[84vh] bg-zinc-950 border border-zinc-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-3 bg-zinc-900/90">
            <div className="flex items-center gap-2 min-w-0">
              <History className="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 className="text-sm font-bold text-white truncate">
                Memory Show History ({entries.length.toLocaleString()})
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter history..."
                  className="pl-8 pr-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-emerald-500 w-44"
                />
              </div>
              <button
                type="button"
                onClick={() => onToggleExpand(false)}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs cursor-pointer"
                title="Collapse back to recent 6"
              >
                Compact
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
                title="Close history"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {visibleAll.length === 0 ? (
              <div className="text-center text-xs text-zinc-500 py-10">
                No memories match your filter.
              </div>
            ) : (
              visibleAll.map((entry, idx) => (
                <MemoryShowHistoryRow
                  key={entry.uid}
                  entry={entry}
                  isCurrent={entries[0]?.uid === entry.uid && idx === 0 && !q}
                  matchingAlbums={resolveMatchingAlbums(entry.point)}
                  onOpenInList={onOpenInList}
                  onOpenInAlbum={onOpenInAlbum}
                  onPlay={onPlay}
                  onInfo={onInfo}
                  onItemContextMenu={onItemContextMenu}
                />
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`fixed ${anchorClassName} z-[240] w-[360px] max-w-[92vw] max-h-[78vh] bg-zinc-950/94 border border-zinc-700/90 rounded-2xl shadow-2xl backdrop-blur-md flex flex-col overflow-hidden`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between gap-2 bg-zinc-900/90">
        <div className="flex items-center gap-1.5 min-w-0">
          <History className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="text-xs font-semibold text-white truncate">
            Recent Memories
          </span>
          <span className="text-[10px] font-mono text-zinc-400">
            ({entries.length.toLocaleString()})
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleExpand(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[10px] font-medium cursor-pointer"
            title="Expand full playback history"
          >
            <Maximize2 className="w-3 h-3 text-sky-300" />
            <span>Expand</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            title="Close history"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-2 space-y-1.5 overflow-y-auto">
        {recentSix.length === 0 ? (
          <div className="text-center text-[11px] text-zinc-500 py-6">
            Memories played during the show will appear here.
          </div>
        ) : (
          recentSix.map((entry, idx) => (
            <MemoryShowHistoryRow
              key={entry.uid}
              entry={entry}
              isCurrent={idx === 0}
              matchingAlbums={resolveMatchingAlbums(entry.point)}
              onOpenInList={onOpenInList}
              onOpenInAlbum={onOpenInAlbum}
              onPlay={onPlay}
              onInfo={onInfo}
              onItemContextMenu={onItemContextMenu}
            />
          ))
        )}
      </div>
    </div>
  );
};
