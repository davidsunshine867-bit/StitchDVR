import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  Edit2,
  ExternalLink,
  FileVideo,
  Folder,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { Album, VideoFile } from "../types";
import {
  BOOKMARK_ACCENT_STYLES,
  BookmarkCategory,
  BookmarkCategoryAccent,
  BookmarkItem,
  BOOKMARKS_UPDATED_EVENT,
  createBookmarkCategory,
  deleteBookmarkCategory,
  getBookmarkCategories,
  getBookmarks,
  relocateBookmarkPath,
  removeBookmark,
  renameBookmarkCategory,
  setCachedOfflineBookmarkPaths,
  shortenBookmarkPath,
  updateBookmarkCategoryAppearance,
} from "../bookmarksUtils";
import { checkPathsExist, isTauriDesktop, openInExplorer } from "../platformFs";
import { normalizeContextPathKey } from "../contextMenuTypes";
import { useContextMenu } from "../context/ContextMenuContext";
import { showAppToast } from "../toastUtils";
import { formatDuration, formatSize, thumbnailCache } from "../utils";

export interface BookmarkManagerProps {
  isOpen?: boolean;
  onClose: () => void;
  videos: VideoFile[];
  allAlbums: Album[];
  authorizedDrives?: string[];
  isPinned?: boolean;
  onTogglePin?: () => void;
  onOpenDriveOrFolderBookmark: (bookmark: BookmarkItem) => void;
  onPlayFileBookmark: (bookmark: BookmarkItem) => void;
}

type TypeFilter = "all" | "drive" | "folder" | "video" | "photo";
type SortOption = "recent" | "name" | "category" | "type";

export const BookmarkManager: React.FC<BookmarkManagerProps> = ({
  isOpen = true,
  onClose,
  videos,
  authorizedDrives = [],
  isPinned = false,
  onTogglePin,
  onOpenDriveOrFolderBookmark,
  onPlayFileBookmark,
}) => {
  const { openContextMenu, openModalForTarget } = useContextMenu();
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() => getBookmarks());
  const [categories, setCategories] = useState<BookmarkCategory[]>(() =>
    getBookmarkCategories(),
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("recent");
  const [missingPathKeys, setMissingPathKeys] = useState<Set<string>>(new Set());
  const [isCheckingAvailability, setIsCheckingAvailability] = useState(false);

  // Manage Categories modal
  const [isManageCatsOpen, setIsManageCatsOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatColor, setNewCatColor] = useState<BookmarkCategoryAccent>("blue");
  const [editingCatName, setEditingCatName] = useState<string | null>(null);
  const [editingCatDraft, setEditingCatDraft] = useState("");
  const [editingCatColor, setEditingCatColor] =
    useState<BookmarkCategoryAccent>("blue");

  // Re-locate offline bookmark modal
  const [relocatingBookmark, setRelocatingBookmark] =
    useState<BookmarkItem | null>(null);
  const [relocateInput, setRelocateInput] = useState("");

  const isDesktop = isTauriDesktop();

  useEffect(() => {
    const sync = () => {
      setBookmarks(getBookmarks());
      setCategories(getBookmarkCategories());
    };
    window.addEventListener(BOOKMARKS_UPDATED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(BOOKMARKS_UPDATED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const verifyAvailability = useCallback(async () => {
    if (bookmarks.length === 0) {
      setMissingPathKeys(new Set());
      setCachedOfflineBookmarkPaths([]);
      return;
    }

    setIsCheckingAvailability(true);
    try {
      const missing: string[] = [];
      if (isDesktop) {
        const results = await checkPathsExist(bookmarks.map((b) => b.path));
        bookmarks.forEach((b, idx) => {
          if (results[idx] === false) {
            missing.push(b.path);
          }
        });
      } else {
        const authSet = new Set(authorizedDrives.map((d) => d.toUpperCase()));
        bookmarks.forEach((b) => {
          const m = b.path.match(/^([a-zA-Z]):/);
          if (m && authSet.size > 0 && !authSet.has(m[1].toUpperCase())) {
            missing.push(b.path);
          }
        });
      }
      setMissingPathKeys(new Set(missing.map(normalizeContextPathKey)));
      setCachedOfflineBookmarkPaths(missing);
    } finally {
      setIsCheckingAvailability(false);
    }
  }, [bookmarks, isDesktop, authorizedDrives]);

  useEffect(() => {
    if (!isOpen) return;
    void verifyAvailability();
  }, [isOpen, verifyAvailability]);

  const categoryColorMap = useMemo(() => {
    const map = new Map<string, BookmarkCategory>();
    categories.forEach((c) => map.set(c.name.toLowerCase(), c));
    return map;
  }, [categories]);

  const hasUncategorized = useMemo(
    () =>
      bookmarks.some(
        (b) => !b.category || b.category.toLowerCase() === "uncategorized",
      ),
    [bookmarks],
  );

  const filteredBookmarks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = bookmarks.filter((b) => {
      if (selectedCategory !== "all") {
        if ((b.category || "Uncategorized").toLowerCase() !== selectedCategory.toLowerCase()) {
          return false;
        }
      }
      if (typeFilter === "drive" && b.type !== "drive") return false;
      if (typeFilter === "folder" && b.type !== "folder") return false;
      if (typeFilter === "video" && (b.type !== "file" || b.mediaKind === "photo"))
        return false;
      if (typeFilter === "photo" && (b.type !== "file" || b.mediaKind !== "photo"))
        return false;

      if (q) {
        const hay = `${b.label || ""} ${b.name} ${b.path} ${b.note || ""} ${b.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const typeRank = (b: BookmarkItem) =>
      b.type === "drive"
        ? 0
        : b.type === "folder"
        ? 1
        : b.mediaKind === "photo"
        ? 3
        : 2;

    list = [...list].sort((a, b) => {
      if (sortBy === "name") {
        return (a.label || a.name).localeCompare(b.label || b.name, undefined, {
          sensitivity: "base",
        });
      }
      if (sortBy === "category") {
        const cmp = (a.category || "Uncategorized").localeCompare(
          b.category || "Uncategorized",
        );
        return cmp !== 0 ? cmp : b.createdAt - a.createdAt;
      }
      if (sortBy === "type") {
        const cmp = typeRank(a) - typeRank(b);
        return cmp !== 0
          ? cmp
          : (a.label || a.name).localeCompare(b.label || b.name);
      }
      return b.updatedAt - a.updatedAt;
    });

    return list;
  }, [bookmarks, searchQuery, selectedCategory, typeFilter, sortBy]);

  const videoLookupByPath = useMemo(() => {
    const map = new Map<string, VideoFile>();
    for (const v of videos) {
      const p =
        v.absolutePath ||
        (v.file as any)?.__tauriPath ||
        v.relativePath ||
        v.file?.webkitRelativePath;
      if (p) map.set(normalizeContextPathKey(p), v);
    }
    return map;
  }, [videos]);

  const buildTargetForBookmark = (b: BookmarkItem) => {
    const matchedVideo =
      b.type === "file"
        ? videoLookupByPath.get(normalizeContextPathKey(b.path))
        : undefined;
    return {
      type: b.type,
      path: b.path,
      name: b.label || b.name,
      mediaType: b.mediaKind,
      video: matchedVideo,
      albumId: b.albumId || undefined,
      sourceView: "bookmarks",
      onOpenBrowse: () => onOpenDriveOrFolderBookmark(b),
      onPlayPrimary: () => onPlayFileBookmark(b),
    };
  };

  const handleRevealBookmark = async (b: BookmarkItem) => {
    try {
      await openInExplorer(b.path, b.type === "file");
    } catch (err: any) {
      showAppToast({
        variant: "error",
        title: "Explorer Error",
        message: err?.message || "Path is currently unavailable.",
      });
    }
  };

  if (!isOpen) return null;

  return (
    <div className="flex flex-col h-full bg-zinc-950 text-zinc-100 select-none overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Bookmark className="w-4 h-4 text-cyan-400 fill-current shrink-0" />
          <h2 className="text-sm font-bold text-white truncate">Bookmarks</h2>
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 tabular-nums shrink-0">
            {bookmarks.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void verifyAvailability()}
            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
            title="Re-check drive & file path availability"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isCheckingAvailability ? "animate-spin text-cyan-400" : ""}`}
            />
          </button>
          <button
            type="button"
            onClick={() => setIsManageCatsOpen(true)}
            className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 hover:text-white text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap"
            title="Create, rename, color, or remove bookmark categories"
          >
            <SlidersHorizontal className="w-3 h-3 text-cyan-400" />
            <span>Manage Categories</span>
          </button>
          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isPinned
                  ? "bg-cyan-500/20 border-cyan-500/60 text-cyan-300"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800"
              }`}
              title={isPinned ? "Unpin Bookmarks panel" : "Pin Bookmarks panel side-by-side"}
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Close Bookmarks"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="p-3 border-b border-zinc-900 flex flex-col gap-2.5 bg-zinc-950 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search bookmarks by name, path, note, or category..."
            className="w-full bg-zinc-900 border border-zinc-800 focus:border-cyan-500 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Category Filter Chips */}
        <div className="flex items-center gap-1.5 flex-wrap max-h-20 overflow-y-auto">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors cursor-pointer ${
              selectedCategory === "all"
                ? "bg-cyan-500 text-black border-cyan-400 font-semibold"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
            }`}
          >
            All ({bookmarks.length})
          </button>
          {categories.map((cat) => {
            const count = bookmarks.filter(
              (b) => (b.category || "").toLowerCase() === cat.name.toLowerCase(),
            ).length;
            const active =
              selectedCategory.toLowerCase() === cat.name.toLowerCase();
            const styles =
              BOOKMARK_ACCENT_STYLES[cat.color] || BOOKMARK_ACCENT_STYLES.blue;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() =>
                  setSelectedCategory(active ? "all" : cat.name)
                }
                className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? styles.chipActive
                    : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
                <span>{cat.name}</span>
                {count > 0 && (
                  <span className="opacity-70 font-mono text-[10px]">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
          {hasUncategorized && (
            <button
              type="button"
              onClick={() =>
                setSelectedCategory(
                  selectedCategory === "Uncategorized" ? "all" : "Uncategorized",
                )
              }
              className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors cursor-pointer ${
                selectedCategory === "Uncategorized"
                  ? "bg-zinc-700 text-white border-zinc-500"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
              }`}
            >
              Uncategorized
            </button>
          )}
        </div>

        {/* Type Filter & Sort */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "drive", label: "Drives" },
                { id: "folder", label: "Folders" },
                { id: "video", label: "Videos" },
                { id: "photo", label: "Photos" },
              ] as { id: TypeFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                className={`px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer ${
                  typeFilter === opt.id
                    ? "bg-zinc-800 text-white font-semibold"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-[11px] text-zinc-300 outline-none focus:border-cyan-500 cursor-pointer"
            title="Sort Bookmarks"
          >
            <option value="recent">Recently Added</option>
            <option value="name">Name A to Z</option>
            <option value="category">Category</option>
            <option value="type">Type</option>
          </select>
        </div>
      </div>

      {/* Bookmarks List */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2 min-h-0">
        {filteredBookmarks.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12 text-zinc-500 gap-2">
            <Bookmark className="w-8 h-8 text-zinc-700" />
            <div className="text-xs font-medium text-zinc-400">
              {bookmarks.length === 0
                ? "No bookmarks saved yet"
                : "No bookmarks match the current filter"}
            </div>
            <p className="text-[11px] text-zinc-500 max-w-xs leading-relaxed">
              Right-click any Drive, Folder, Video, or Photo in StitchDVR and select{" "}
              <span className="text-cyan-400 font-medium">Add to Bookmarks…</span> to pin quick access shortcuts here.
            </p>
          </div>
        ) : (
          filteredBookmarks.map((b) => {
            const key = normalizeContextPathKey(b.path);
            const isOffline = missingPathKeys.has(key);
            const matchedVideo =
              b.type === "file" ? videoLookupByPath.get(key) : undefined;
            const thumbSrc =
              b.thumbnailDataUrl ||
              (matchedVideo ? thumbnailCache.get(matchedVideo.id) : undefined);

            const catObj = categoryColorMap.get(
              (b.category || "Uncategorized").toLowerCase(),
            );
            const catStyle =
              BOOKMARK_ACCENT_STYLES[catObj?.color || "zinc"] ||
              BOOKMARK_ACCENT_STYLES.zinc;

            const typeBadgeLabel =
              b.type === "drive"
                ? "Drive"
                : b.type === "folder"
                ? "Folder"
                : b.mediaKind === "photo"
                ? "Photo"
                : "Video";

            return (
              <div
                key={b.id}
                onClick={() => {
                  if (isOffline) {
                    setRelocatingBookmark(b);
                    setRelocateInput(b.path);
                    return;
                  }
                  if (b.type === "file") onPlayFileBookmark(b);
                  else onOpenDriveOrFolderBookmark(b);
                }}
                onContextMenu={(e) => {
                  openContextMenu(e, buildTargetForBookmark(b));
                }}
                className={`group rounded-xl border p-2.5 flex items-start gap-3 transition-colors cursor-pointer ${
                  isOffline
                    ? "bg-zinc-950/70 border-amber-900/50 hover:border-amber-700/70"
                    : "bg-zinc-900/60 border-zinc-800/90 hover:border-cyan-600/50 hover:bg-zinc-900"
                }`}
              >
                {/* Thumbnail / Type Icon Box */}
                <div className="w-12 h-12 rounded-lg bg-zinc-950 border border-zinc-800 shrink-0 overflow-hidden flex items-center justify-center relative">
                  {thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt={b.label || b.name}
                      className="w-full h-full object-cover"
                    />
                  ) : b.type === "drive" ? (
                    <HardDrive className="w-5 h-5 text-emerald-400" />
                  ) : b.type === "folder" ? (
                    <Folder className="w-5 h-5 text-amber-400 fill-amber-400/20" />
                  ) : b.mediaKind === "photo" ? (
                    <ImageIcon className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <FileVideo className="w-5 h-5 text-blue-400" />
                  )}
                </div>

                {/* Details */}
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-white truncate max-w-[190px]">
                      {b.label || b.name}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-zinc-950 border border-zinc-800 text-zinc-400">
                      {typeBadgeLabel}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded border flex items-center gap-1 ${catStyle.badge}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${catStyle.dot}`} />
                      <span>{b.category || "Uncategorized"}</span>
                    </span>
                    {isOffline && (
                      <span
                        className="text-[10px] px-1.5 py-0.2 rounded border bg-amber-950/70 text-amber-300 border-amber-700/60 flex items-center gap-1"
                        title="Path not found on mounted drives. Click to locate manually."
                      >
                        <AlertTriangle className="w-2.5 h-2.5" />
                        <span>Unavailable / Drive Offline</span>
                      </span>
                    )}
                  </div>

                  <div
                    className="text-[11px] font-mono text-zinc-400 truncate"
                    title={b.path}
                  >
                    {shortenBookmarkPath(b.path)}
                  </div>

                  {(b.note || b.duration || b.size) && (
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400 flex-wrap">
                      {b.note && (
                        <span className="text-zinc-300 italic truncate max-w-[230px]">
                          “{b.note}”
                        </span>
                      )}
                      {b.duration && b.duration > 0 ? (
                        <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                          {formatDuration(b.duration)}
                        </span>
                      ) : null}
                      {b.size && b.size > 0 ? (
                        <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                          {formatSize(b.size)}
                        </span>
                      ) : null}
                    </div>
                  )}

                  {/* Quick Action Row */}
                  <div
                    className="flex items-center gap-1.5 pt-1 flex-wrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!isOffline ? (
                      <button
                        type="button"
                        onClick={() =>
                          b.type === "file"
                            ? onPlayFileBookmark(b)
                            : onOpenDriveOrFolderBookmark(b)
                        }
                        className="px-2 py-0.5 rounded bg-blue-600/90 hover:bg-blue-500 text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        {b.type === "file" ? (
                          <>
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>Play</span>
                          </>
                        ) : (
                          <>
                            <FolderOpen className="w-2.5 h-2.5" />
                            <span>Open</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setRelocatingBookmark(b);
                          setRelocateInput(b.path);
                        }}
                        className="px-2 py-0.5 rounded bg-amber-600/80 hover:bg-amber-500 text-white text-[10px] font-semibold cursor-pointer transition-colors"
                      >
                        Re-locate…
                      </button>
                    )}

                    {isDesktop && !isOffline && (
                      <button
                        type="button"
                        onClick={() => void handleRevealBookmark(b)}
                        className="px-2 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-[10px] flex items-center gap-1 cursor-pointer transition-colors"
                        title="Reveal in Windows Explorer"
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        <span>Explorer</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        openModalForTarget({
                          kind: "bookmark",
                          target: buildTargetForBookmark(b),
                          existing: b,
                        })
                      }
                      className="px-2 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-[10px] flex items-center gap-1 cursor-pointer transition-colors"
                      title="Edit label, note, or category"
                    >
                      <Edit2 className="w-2.5 h-2.5" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        removeBookmark(b.id);
                        showAppToast({
                          variant: "info",
                          title: "Bookmark Removed",
                          message: b.label || b.name,
                        });
                      }}
                      className="px-2 py-0.5 rounded bg-zinc-950 hover:bg-red-950/60 hover:text-red-300 border border-zinc-800 text-zinc-400 text-[10px] flex items-center gap-1 cursor-pointer transition-colors ml-auto"
                      title="Remove bookmark"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Manage Categories Modal */}
      {isManageCatsOpen && (
        <div
          className="fixed inset-0 z-[265] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsManageCatsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-white">
                  Manage Bookmark Categories
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsManageCatsOpen(false)}
                className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Create new category */}
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Create custom category..."
                  className="flex-1 bg-zinc-900 border border-zinc-700 focus:border-cyan-500 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <button
                  type="button"
                  disabled={!newCatName.trim()}
                  onClick={() => {
                    const clean = newCatName.trim();
                    if (!clean) return;
                    const updated = createBookmarkCategory(clean, newCatColor);
                    setCategories(updated);
                    setNewCatName("");
                    showAppToast({
                      variant: "success",
                      title: "Category Created",
                      message: clean,
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {(Object.keys(BOOKMARK_ACCENT_STYLES) as BookmarkCategoryAccent[]).map(
                  (col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setNewCatColor(col)}
                      className={`w-5 h-5 rounded-full border flex items-center justify-center cursor-pointer ${
                        newCatColor === col ? "border-white scale-110" : "border-zinc-700"
                      }`}
                    >
                      <span
                        className={`w-3 h-3 rounded-full ${BOOKMARK_ACCENT_STYLES[col].dot}`}
                      />
                    </button>
                  ),
                )}
              </div>
            </div>

            {/* Category list */}
            <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
              {categories.map((cat) => {
                const isEditing = editingCatName === cat.name;
                const styles =
                  BOOKMARK_ACCENT_STYLES[cat.color] || BOOKMARK_ACCENT_STYLES.blue;
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs"
                  >
                    {isEditing ? (
                      <div className="flex-1 flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            disabled={cat.isBuiltIn}
                            value={editingCatDraft}
                            onChange={(e) => setEditingCatDraft(e.target.value)}
                            className="flex-1 bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-white outline-none disabled:opacity-50"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (cat.isBuiltIn) {
                                const updated = updateBookmarkCategoryAppearance(
                                  cat.name,
                                  editingCatColor,
                                );
                                setCategories(updated);
                              } else {
                                const res = renameBookmarkCategory(
                                  cat.name,
                                  editingCatDraft,
                                  editingCatColor,
                                );
                                setCategories(res.categories);
                                setBookmarks(res.bookmarks);
                              }
                              setEditingCatName(null);
                            }}
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            <span>Save</span>
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(
                            Object.keys(
                              BOOKMARK_ACCENT_STYLES,
                            ) as BookmarkCategoryAccent[]
                          ).map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => setEditingCatColor(col)}
                              className={`w-4 h-4 rounded-full border flex items-center justify-center cursor-pointer ${
                                editingCatColor === col
                                  ? "border-white scale-110"
                                  : "border-zinc-700"
                              }`}
                            >
                              <span
                                className={`w-2.5 h-2.5 rounded-full ${BOOKMARK_ACCENT_STYLES[col].dot}`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${styles.dot}`} />
                          <span className="font-medium text-zinc-100 truncate">
                            {cat.name}
                          </span>
                          {cat.isBuiltIn && (
                            <span className="text-[10px] text-zinc-500 font-mono">
                              Built-in
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatName(cat.name);
                              setEditingCatDraft(cat.name);
                              setEditingCatColor(cat.color);
                            }}
                            className="p-1 text-zinc-400 hover:text-white rounded cursor-pointer"
                            title={cat.isBuiltIn ? "Change accent color" : "Rename / recolor category"}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {!cat.isBuiltIn && (
                            <button
                              type="button"
                              onClick={() => {
                                const res = deleteBookmarkCategory(cat.name);
                                setCategories(res.categories);
                                setBookmarks(res.bookmarks);
                                if (
                                  selectedCategory.toLowerCase() ===
                                  cat.name.toLowerCase()
                                ) {
                                  setSelectedCategory("all");
                                }
                                showAppToast({
                                  variant: "info",
                                  title: "Category Removed",
                                  message:
                                    res.reassignedCount > 0
                                      ? `Moved ${res.reassignedCount} bookmark(s) to Uncategorized.`
                                      : `Deleted category "${cat.name}".`,
                                });
                              }}
                              className="p-1 text-zinc-400 hover:text-red-400 rounded cursor-pointer"
                              title="Delete category (bookmarks move to Uncategorized)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end pt-1 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setIsManageCatsOpen(false)}
                className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Re-locate Offline Path Modal */}
      {relocatingBookmark && (
        <div
          className="fixed inset-0 z-[265] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRelocatingBookmark(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!relocateInput.trim()) return;
              const next = relocateBookmarkPath(
                relocatingBookmark.id,
                relocateInput.trim(),
              );
              setBookmarks(next);
              setRelocatingBookmark(null);
              showAppToast({
                variant: "success",
                title: "Bookmark Updated",
                message: "Updated bookmark target path.",
              });
            }}
            onClick={(e) => e.stopPropagation()}
            className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <h3 className="text-sm font-bold text-white">Re-locate Bookmark Path</h3>
              <button
                type="button"
                onClick={() => setRelocatingBookmark(null)}
                className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-400">
              Target not currently accessible. Enter the updated path or remove the bookmark.
            </p>
            <input
              type="text"
              value={relocateInput}
              onChange={(e) => setRelocateInput(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
              autoFocus
            />
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  removeBookmark(relocatingBookmark.id);
                  setRelocatingBookmark(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-red-950/60 hover:bg-red-900/70 text-red-300 text-xs cursor-pointer"
              >
                Remove Bookmark
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRelocatingBookmark(null)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-black font-semibold text-xs cursor-pointer"
                >
                  Save Path
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default BookmarkManager;
