import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Usb,
  X,
} from "lucide-react";
import { get, keys } from "idb-keyval";
import { Album } from "../types";
import {
  ExplorerEntry,
  SystemDriveInfo,
  listDirectoryEntries,
} from "../platformFs";
import {
  formatBytes,
  isMedia,
  isPhoto,
  normalizeMediaPathForMatch,
} from "../utils";

export interface SelectedExplorerMedia {
  name: string;
  path: string;
  size: number;
  modifiedMs: number;
  mediaType: "photo" | "video";
  browserFileHandle?: FileSystemFileHandle;
}

interface LeftDriveExplorerProps {
  initialDrive: string | null;
  systemDrives: SystemDriveInfo[];
  isDesktopMode: boolean;
  authorizedDrives: string[];
  expiredDrives?: string[];
  isScanningDrives?: boolean;
  onRescanDrives?: () => void;
  onAuthorizeDrive?: (letter: string) => Promise<boolean> | void;
  albums: Album[];
  onClose: () => void;
  onPlaySingleMedia: (media: SelectedExplorerMedia) => void;
  onAddPathToAlbum: (albumId: string, targetPath: string) => void;
}

interface BrowserExplorerEntry extends ExplorerEntry {
  browserHandle?: FileSystemHandle;
}

const normalizeDriveRoot = (driveOrPath: string): string => {
  const cleaned = driveOrPath.trim().replace(/\//g, "\\");
  const m = cleaned.match(/^([A-Za-z]):?(.*)$/);
  if (m) {
    const letter = m[1].toUpperCase();
    const rest = (m[2] || "").replace(/^\\+/, "");
    return rest ? `${letter}:\\${rest}` : `${letter}:\\`;
  }
  return cleaned || "/";
};

const splitPathSegments = (fullPath: string): { root: string; segments: string[] } => {
  const norm = normalizeDriveRoot(fullPath);
  const winMatch = norm.match(/^([A-Za-z]:\\)(.*)$/);
  if (winMatch) {
    const root = winMatch[1];
    const parts = winMatch[2]
      .split("\\")
      .map((s) => s.trim())
      .filter(Boolean);
    return { root, segments: parts };
  }
  const unixParts = norm
    .split(/[\\/]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return { root: "/", segments: unixParts };
};

export const LeftDriveExplorer: React.FC<LeftDriveExplorerProps> = ({
  initialDrive,
  systemDrives,
  isDesktopMode,
  authorizedDrives,
  isScanningDrives = false,
  onRescanDrives,
  onAuthorizeDrive,
  albums,
  onClose,
  onPlaySingleMedia,
  onAddPathToAlbum,
}) => {
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (initialDrive) return normalizeDriveRoot(initialDrive);
    if (isDesktopMode && systemDrives.length > 0) {
      return normalizeDriveRoot(systemDrives[0].rootPath);
    }
    if (authorizedDrives.length > 0) {
      return normalizeDriveRoot(authorizedDrives[0]);
    }
    return "C:\\";
  });

  const [entries, setEntries] = useState<BrowserExplorerEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsBrowserAuthLetter, setNeedsBrowserAuthLetter] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState("");
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    entry: BrowserExplorerEntry;
    showAlbumSubmenu: boolean;
  } | null>(null);

  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (initialDrive) {
      setCurrentPath(normalizeDriveRoot(initialDrive));
      setFilterQuery("");
    }
  }, [initialDrive]);

  const showTempNotice = useCallback((msg: string) => {
    setFeedbackNotice(msg);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackNotice(null);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const handleDismiss = () => setContextMenu(null);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("click", handleDismiss);
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("click", handleDismiss);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [contextMenu]);

  const loadPathContents = useCallback(
    async (targetPath: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      setNeedsBrowserAuthLetter(null);

      try {
        if (isDesktopMode) {
          const list = await listDirectoryEntries(targetPath);
          setEntries(list);
          return;
        }

        // Browser File System Access API fallback
        const { root, segments } = splitPathSegments(targetPath);
        const driveMatch = root.match(/^([A-Za-z]):/);
        if (!driveMatch) {
          setEntries([]);
          setErrorMsg("Select an authorized drive to browse its folders.");
          return;
        }

        const driveLetter = driveMatch[1].toUpperCase();
        const rootHandle = (await get(`drive_${driveLetter.toLowerCase()}`)) as
          | FileSystemDirectoryHandle
          | undefined;

        if (!rootHandle) {
          setEntries([]);
          setNeedsBrowserAuthLetter(driveLetter);
          setErrorMsg(`Drive ${driveLetter}: is not authorized in this browser yet.`);
          return;
        }

        try {
          if (typeof (rootHandle as any).queryPermission === "function") {
            const perm = await (rootHandle as any).queryPermission({ mode: "read" });
            if (perm !== "granted") {
              setEntries([]);
              setNeedsBrowserAuthLetter(driveLetter);
              setErrorMsg(`Permission expired for Drive ${driveLetter}:.`);
              return;
            }
          }
        } catch {
          // Ignore and try iteration
        }

        let dirHandle: FileSystemDirectoryHandle = rootHandle;
        for (const seg of segments) {
          dirHandle = await dirHandle.getDirectoryHandle(seg);
        }

        const items: BrowserExplorerEntry[] = [];
        for await (const handle of (dirHandle as any).values()) {
          if (handle.kind === "directory") {
            const childPath = targetPath.endsWith("\\")
              ? `${targetPath}${handle.name}`
              : `${targetPath}\\${handle.name}`;
            items.push({
              name: handle.name,
              path: childPath,
              isDir: true,
              size: 0,
              modifiedMs: 0,
              mediaType: "folder",
              browserHandle: handle,
            });
          } else if (handle.kind === "file" && isMedia(handle.name)) {
            const childPath = targetPath.endsWith("\\")
              ? `${targetPath}${handle.name}`
              : `${targetPath}\\${handle.name}`;
            let size = 0;
            let modifiedMs = 0;
            try {
              const f = await (handle as FileSystemFileHandle).getFile();
              size = f.size;
              modifiedMs = f.lastModified;
            } catch {
              // Ignore metadata error
            }
            items.push({
              name: handle.name,
              path: childPath,
              isDir: false,
              size,
              modifiedMs,
              mediaType: isPhoto(handle.name) ? "photo" : "video",
              browserHandle: handle,
            });
          }
        }

        items.sort((a, b) => {
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, {
            numeric: true,
            sensitivity: "base",
          });
        });

        setEntries(items);
      } catch (err: any) {
        const msg =
          typeof err === "string"
            ? err
            : err?.message || "Unable to read directory contents.";
        setErrorMsg(msg);
        setEntries([]);
      } finally {
        setIsLoading(false);
      }
    },
    [isDesktopMode],
  );

  useEffect(() => {
    void loadPathContents(currentPath);
  }, [currentPath, loadPathContents, authorizedDrives]);

  const browserDriveList = useMemo(() => {
    const letters = new Set<string>(["C", "D", "E"]);
    authorizedDrives.forEach((d) => letters.add(d.toUpperCase()));
    albums.forEach((a) =>
      (a.directories || []).forEach((dir) => {
        const m = dir.trim().match(/^([A-Za-z]):/);
        if (m) letters.add(m[1].toUpperCase());
      }),
    );
    return Array.from(letters).sort();
  }, [authorizedDrives, albums]);

  // Also load saved IDB drive_* keys in browser mode
  const [idbDriveLetters, setIdbDriveLetters] = useState<string[]>([]);
  useEffect(() => {
    if (isDesktopMode) return;
    keys()
      .then((ks) => {
        const list = ks
          .filter((k): k is string => typeof k === "string" && k.startsWith("drive_"))
          .map((k) => k.slice(6).toUpperCase());
        setIdbDriveLetters(list);
      })
      .catch(() => {});
  }, [isDesktopMode, authorizedDrives]);

  const effectiveBrowserDrives = useMemo(() => {
    const merged = new Set([...browserDriveList, ...idbDriveLetters]);
    return Array.from(merged).sort();
  }, [browserDriveList, idbDriveLetters]);

  const { root, segments } = useMemo(
    () => splitPathSegments(currentPath),
    [currentPath],
  );

  const canGoUp = segments.length > 0;
  const handleGoUp = () => {
    if (!canGoUp) return;
    const parentSegments = segments.slice(0, -1);
    const parentPath =
      parentSegments.length === 0 ? root : `${root}${parentSegments.join("\\")}`;
    setCurrentPath(parentPath);
    setFilterQuery("");
  };

  const filteredEntries = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [entries, filterQuery]);

  const currentDriveLetter = useMemo(() => {
    const m = currentPath.match(/^([A-Za-z]):/);
    return m ? m[1].toUpperCase() : "";
  }, [currentPath]);

  const handleEntryClick = (entry: BrowserExplorerEntry) => {
    setContextMenu(null);
    if (entry.isDir) {
      setCurrentPath(entry.path);
      setFilterQuery("");
      return;
    }

    const mediaType: "photo" | "video" =
      entry.mediaType === "photo" || isPhoto(entry.name) ? "photo" : "video";

    onPlaySingleMedia({
      name: entry.name,
      path: entry.path,
      size: entry.size,
      modifiedMs: entry.modifiedMs,
      mediaType,
      browserFileHandle:
        !isDesktopMode && entry.browserHandle
          ? (entry.browserHandle as FileSystemFileHandle)
          : undefined,
    });
  };

  const handleEntryContextMenu = (
    e: React.MouseEvent,
    entry: BrowserExplorerEntry,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 220;
    const menuHeight = 140;
    const clampedX = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const clampedY = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({
      x: Math.max(8, clampedX),
      y: Math.max(8, clampedY),
      entry,
      showAlbumSubmenu: true,
    });
  };

  const isPathAlreadyInAlbum = useCallback(
    (album: Album, entryPath: string) => {
      const targetNorm = normalizeMediaPathForMatch(entryPath);
      return (album.directories || []).some(
        (d) => normalizeMediaPathForMatch(d) === targetNorm,
      );
    },
    [],
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-zinc-950 select-none relative">
      {/* Top Explorer Navigation Header */}
      <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold border border-zinc-700 cursor-pointer active:scale-95 transition-all shrink-0"
          title="Return to Calendar & Timeline sidebar"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-blue-400" />
          <span>Back</span>
        </button>

        <div className="text-[11px] font-mono font-bold text-zinc-300 uppercase tracking-wider truncate">
          Drive Explorer
        </div>

        <button
          type="button"
          onClick={() => {
            if (isDesktopMode && onRescanDrives) {
              onRescanDrives();
            }
            void loadPathContents(currentPath);
          }}
          disabled={isLoading || isScanningDrives}
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-[10px] font-mono border border-zinc-700 cursor-pointer active:scale-95 disabled:opacity-50 shrink-0"
          title={isDesktopMode ? "Re-scan Windows drives & refresh folder" : "Refresh folder"}
        >
          <RefreshCw
            className={`w-3 h-3 text-emerald-400 ${isLoading || isScanningDrives ? "animate-spin" : ""}`}
          />
          <span>Re-Scan</span>
        </button>
      </div>

      {/* Drive Switcher Row */}
      <div className="px-2.5 py-2 border-b border-zinc-800/80 bg-zinc-950 flex flex-wrap items-center gap-1 shrink-0">
        {isDesktopMode ? (
          systemDrives.length === 0 ? (
            <span className="text-[11px] font-mono text-zinc-500 px-1">
              Scanning drives...
            </span>
          ) : (
            systemDrives.map((drv) => {
              const isSelected = drv.letter.toUpperCase() === currentDriveLetter;
              return (
                <button
                  key={drv.letter}
                  type="button"
                  onClick={() => {
                    setCurrentPath(normalizeDriveRoot(drv.rootPath));
                    setFilterQuery("");
                  }}
                  className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono border transition-all cursor-pointer active:scale-95 ${
                    isSelected
                      ? "bg-blue-600 border-blue-400 text-white font-bold shadow-sm"
                      : drv.isRemovable
                        ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-300 hover:bg-emerald-900/50"
                        : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-white"
                  }`}
                  title={`${drv.rootPath}${drv.label ? ` (${drv.label})` : ""} • ${drv.driveType}`}
                >
                  {drv.isRemovable ? (
                    <Usb className="w-3 h-3 text-emerald-300 shrink-0" />
                  ) : (
                    <HardDrive className="w-3 h-3 shrink-0" />
                  )}
                  <span>{drv.letter}:</span>
                  {drv.label && (
                    <span className="text-[10px] opacity-80 max-w-[70px] truncate">
                      {drv.label}
                    </span>
                  )}
                </button>
              );
            })
          )
        ) : (
          effectiveBrowserDrives.map((letter) => {
            const isSelected = letter === currentDriveLetter;
            const isAuth = authorizedDrives.some((d) => d.toUpperCase() === letter);
            return (
              <button
                key={letter}
                type="button"
                onClick={() => {
                  setCurrentPath(normalizeDriveRoot(letter));
                  setFilterQuery("");
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono border transition-all cursor-pointer active:scale-95 ${
                  isSelected
                    ? "bg-blue-600 border-blue-400 text-white font-bold"
                    : isAuth
                      ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-300 hover:bg-emerald-900/50"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800"
                }`}
              >
                <HardDrive className="w-3 h-3 shrink-0" />
                <span>{letter}:</span>
              </button>
            );
          })
        )}
      </div>

      {/* Path Breadcrumb & Up Navigation */}
      <div className="px-2.5 py-1.5 border-b border-zinc-800/70 bg-zinc-900/50 flex items-center gap-1.5 shrink-0 min-w-0">
        <button
          type="button"
          onClick={handleGoUp}
          disabled={!canGoUp}
          className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0 border border-zinc-700"
          title="Go to parent folder"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar text-[11px] font-mono text-zinc-300 flex-1 min-w-0">
          <button
            type="button"
            onClick={() => {
              setCurrentPath(root);
              setFilterQuery("");
            }}
            className="px-1.5 py-0.5 rounded hover:bg-zinc-800 text-blue-400 font-bold cursor-pointer shrink-0"
          >
            {root}
          </button>
          {segments.map((seg, idx) => {
            const partial = `${root}${segments.slice(0, idx + 1).join("\\")}`;
            const isLast = idx === segments.length - 1;
            return (
              <React.Fragment key={partial}>
                <ChevronRight className="w-3 h-3 text-zinc-600 shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    if (!isLast) {
                      setCurrentPath(partial);
                      setFilterQuery("");
                    }
                  }}
                  className={`px-1 py-0.5 rounded truncate max-w-[120px] shrink-0 ${
                    isLast
                      ? "text-white font-semibold"
                      : "text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                  }`}
                  title={partial}
                >
                  {seg}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Quick Filter Search */}
      <div className="px-2.5 py-1.5 border-b border-zinc-800/60 bg-zinc-950 shrink-0">
        <div className="relative flex items-center">
          <Search className="w-3 h-3 text-zinc-500 absolute left-2 pointer-events-none" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter folders & media..."
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-6 pr-6 py-1 text-xs font-mono text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-blue-500"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              className="absolute right-1.5 text-zinc-500 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Subtle Toast Banner */}
      {feedbackNotice && (
        <div className="mx-2.5 mt-2 px-2.5 py-1.5 rounded-lg bg-emerald-950/90 border border-emerald-600/60 text-emerald-300 text-[11px] font-mono flex items-center gap-1.5 shrink-0">
          <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
          <span className="truncate">{feedbackNotice}</span>
        </div>
      )}

      {/* Entries List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1 min-h-0">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs font-mono text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
            <span>Reading directory...</span>
          </div>
        ) : errorMsg ? (
          <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-400 space-y-2.5 text-center">
            <p className="text-amber-300 break-words">{errorMsg}</p>
            {needsBrowserAuthLetter && onAuthorizeDrive && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await onAuthorizeDrive(needsBrowserAuthLetter);
                  if (ok) void loadPathContents(currentPath);
                }}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs cursor-pointer inline-flex items-center gap-1.5"
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>Authorize Drive {needsBrowserAuthLetter}:</span>
              </button>
            )}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="py-8 text-center text-xs font-mono text-zinc-500">
            {filterQuery
              ? "No matching folders or media items."
              : "No folders, photos, or videos in this folder."}
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const isPhotoItem = entry.mediaType === "photo";
            return (
              <div
                key={entry.path}
                onClick={() => handleEntryClick(entry)}
                onContextMenu={(e) => handleEntryContextMenu(e, entry)}
                className="group flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-zinc-900/60 hover:bg-zinc-800/90 border border-zinc-800/60 hover:border-zinc-700 cursor-pointer transition-colors"
                title={
                  entry.isDir
                    ? `Click to open folder • Right-click to add to album\n${entry.path}`
                    : `Click to play immediately • Right-click to add to album\n${entry.path}`
                }
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {entry.isDir ? (
                    <Folder className="w-4 h-4 text-amber-400 shrink-0 fill-amber-400/20" />
                  ) : isPhotoItem ? (
                    <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Film className="w-4 h-4 text-blue-400 shrink-0" />
                  )}
                  <span className="text-xs font-mono text-zinc-200 group-hover:text-white truncate">
                    {entry.name}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!entry.isDir && (
                    <>
                      <span className="text-[10px] font-mono text-zinc-500">
                        {formatBytes(entry.size)}
                      </span>
                      <Play className="w-3 h-3 text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity fill-current" />
                    </>
                  )}
                  {entry.isDir && (
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-300" />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Tip */}
      <div className="px-3 py-1.5 border-t border-zinc-800 bg-zinc-950 text-[10px] font-mono text-zinc-500 shrink-0">
        Click media to play • Right-click folder or file to Add to Album
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[160] w-56 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl py-1.5 text-xs font-mono text-zinc-200"
        >
          <div className="px-3 py-1 border-b border-zinc-800 text-[10px] text-zinc-400 truncate">
            {contextMenu.entry.name}
          </div>

          {!contextMenu.entry.isDir && (
            <button
              type="button"
              onClick={() => {
                const target = contextMenu.entry;
                setContextMenu(null);
                handleEntryClick(target);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-blue-600/30 hover:text-white text-left cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-blue-400" />
              <span>Play Now</span>
            </button>
          )}

          {/* Expandable Add to Album Section */}
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setContextMenu((prev) =>
                  prev
                    ? { ...prev, showAlbumSubmenu: !prev.showAlbumSubmenu }
                    : null,
                )
              }
              className="w-full px-3 py-1.5 flex items-center justify-between gap-2 bg-zinc-800/40 hover:bg-zinc-800 text-amber-300 font-semibold cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                <span>Add to Album</span>
              </span>
              <ChevronRight
                className={`w-3.5 h-3.5 transition-transform ${
                  contextMenu.showAlbumSubmenu ? "rotate-90" : ""
                }`}
              />
            </button>

            {contextMenu.showAlbumSubmenu && (
              <div className="max-h-52 overflow-y-auto border-t border-zinc-800 bg-zinc-950/90 py-1">
                {albums.length === 0 ? (
                  <div className="px-3 py-2 text-[11px] text-zinc-500">
                    No albums created yet.
                  </div>
                ) : (
                  albums.map((alb) => {
                    const alreadyAdded = isPathAlreadyInAlbum(
                      alb,
                      contextMenu.entry.path,
                    );
                    return (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => {
                          onAddPathToAlbum(alb.id, contextMenu.entry.path);
                          showTempNotice(
                            `Added "${contextMenu.entry.name}" to ${alb.name}`,
                          );
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-blue-600/30 text-left cursor-pointer"
                      >
                        <span className="truncate text-zinc-200">{alb.name}</span>
                        {alreadyAdded && (
                          <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
export default LeftDriveExplorer;
