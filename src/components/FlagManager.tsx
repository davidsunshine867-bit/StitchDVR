import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Virtuoso } from 'react-virtuoso';
import {
  Flag,
  Search,
  Filter,
  Clock,
  FolderOpen,
  Calendar,
  Play,
  Tag,
  Plus,
  Minus,
  Trash2,
  Edit2,
  X,
  Download,
  Upload,
  Check,
  ChevronRight,
  ChevronDown,
  Layers,
  Sparkles,
  Film,
  Image as ImageIcon,
  CheckSquare,
  Square,
  Repeat,
  Pin,
  RotateCcw,
  Copy,
  AlertTriangle,
  ExternalLink,
  StopCircle,
} from 'lucide-react';
import { VideoFile, Album } from '../types';
import { useAppVersion } from '../config/version';
import {
  SavedFlag,
  getSavedFlags,
  saveFlags,
  deleteSavedFlag,
  updateSavedFlag,
  getFlagCategories,
  addCustomFlagCategory,
  DEFAULT_FLAG_CATEGORIES,
  verifyFlagInCurrentAlbum,
  getMediaFilesForRange,
  resolveFlagParentAlbum,
} from '../flagsUtils';
import {
  recordFlagDelete,
  getFlagDeleteHistory,
  removeFlagDeleteRecord,
  removeItemsFromFlagDeleteRecord,
  DeleteRecord,
} from '../undeleteUtils';
import DeleteConfirmModal, { DeleteItemPreview } from './DeleteConfirmModal';
import UndeleteModal from './UndeleteModal';
import { formatDuration, safeLocalStorage, safeCopyToClipboard } from '../utils';

interface FlagManagerProps {
  isOpen?: boolean;
  onClose: () => void;
  videos: VideoFile[];
  activeAlbum: Album | null;
  allAlbums: Album[];
  albumVideosCache: Record<string, VideoFile[]>;
  onPlaySingleFlag: (flag: SavedFlag, loop?: boolean) => void;
  onPlayStitchedFlags: (flags: SavedFlag[], loop?: boolean) => void;
  onOpenAlbum?: (albumId: string, focusTimeMs?: number) => void;
  onOpenFlagInAlbum?: (flag: SavedFlag) => void;
  onCancelFlagPlayback?: () => void;
  isFlagPlaybackActive?: boolean;
  isPlayerLoopEnabled?: boolean;
  onTogglePlayerLoop?: (loop: boolean) => void;
  onScrubFlag?: (flag: SavedFlag, targetOffsetSec: number) => void;
  timeFormat?: '12h' | '24h';
  isPinned?: boolean;
  onTogglePin?: () => void;
  activePlayingFlagId?: string | null;
  flagPlaybackProgress?: number;
  flagPlaybackElapsedSec?: number;
}

type FlagSortOption =
  | 'created-desc'
  | 'created-asc'
  | 'time-asc'
  | 'time-desc'
  | 'duration-desc'
  | 'duration-asc'
  | 'title-asc'
  | 'album-asc';

const VALID_FLAG_SORT_OPTIONS: readonly FlagSortOption[] = [
  'created-desc',
  'created-asc',
  'time-asc',
  'time-desc',
  'duration-desc',
  'duration-asc',
  'title-asc',
  'album-asc',
];

const FLAG_SORT_STORAGE_KEY = 'stitch_dvr_flag_sort_by';

// Kept strictly in-memory for the active program session: survives closing/reopening Flag Manager
// and resets automatically when closing the program.
let sessionFlagSearchQuery = '';

export default function FlagManager({
  isOpen = true,
  onClose,
  videos,
  activeAlbum,
  allAlbums,
  albumVideosCache,
  onPlaySingleFlag,
  onPlayStitchedFlags,
  onOpenAlbum,
  onOpenFlagInAlbum,
  onCancelFlagPlayback,
  isFlagPlaybackActive = false,
  isPlayerLoopEnabled,
  onTogglePlayerLoop,
  onScrubFlag,
  timeFormat = '12h',
  isPinned = false,
  onTogglePin,
  activePlayingFlagId = null,
  flagPlaybackProgress = 0,
  flagPlaybackElapsedSec = 0,
}: FlagManagerProps) {
  const surfaceWin = useSurfaceWindow();
  const { displayVersion: appDisplayVersion } = useAppVersion();
  // Load saved flags from storage and listen for broadcast updates
  const [flags, setFlags] = useState<SavedFlag[]>(() => getSavedFlags());
  const [isLoopEnabled, setIsLoopEnabled] = useState<boolean>(() => safeLocalStorage.getItem('stitch_dvr_flags_loop') === 'true');
  const effectiveLoop = isFlagPlaybackActive && isPlayerLoopEnabled !== undefined ? isPlayerLoopEnabled : isLoopEnabled;

  useEffect(() => {
    const handleUpdate = (e: any) => {
      if (e.detail) {
        setFlags(e.detail);
      } else {
        setFlags(getSavedFlags());
      }
    };
    window.addEventListener('stitch-flags-updated' as any, handleUpdate);
    return () => window.removeEventListener('stitch-flags-updated' as any, handleUpdate);
  }, []);

  // Multi-selection state
  const [selectedFlagIds, setSelectedFlagIds] = useState<Set<string>>(new Set());

  // Search (preserved in memory until deleted or program closes) & Sort (persisted permanently & exported/imported in config)
  const [searchQuery, setSearchQuery] = useState<string>(() => sessionFlagSearchQuery);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedAlbumFilter, setSelectedAlbumFilter] = useState<string>('all');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<'all' | 'point' | 'range'>('all');
  const [sortBy, setSortBy] = useState<FlagSortOption>(() => {
    const saved = safeLocalStorage.getItem(FLAG_SORT_STORAGE_KEY);
    if (saved && (VALID_FLAG_SORT_OPTIONS as readonly string[]).includes(saved)) {
      return saved as FlagSortOption;
    }
    return 'time-asc';
  });

  useEffect(() => {
    sessionFlagSearchQuery = searchQuery;
  }, [searchQuery]);

  useEffect(() => {
    safeLocalStorage.setItem(FLAG_SORT_STORAGE_KEY, sortBy);
  }, [sortBy]);

  // Categories
  const [categories, setCategories] = useState<string[]>(() => getFlagCategories());
  const sortedCategories = useMemo(() => {
    return [...categories].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [categories]);
  const [showAddCategoryInput, setShowAddCategoryInput] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  // Category layout row state
  const [categoryRows, setCategoryRows] = useState<number>(() => {
    const saved = safeLocalStorage.getItem('stitch_dvr_flag_cat_rows');
    return saved ? Math.max(1, Math.min(5, parseInt(saved, 10))) : 2;
  });
  const [isAutoCategoryHeight, setIsAutoCategoryHeight] = useState<boolean>(() => {
    return safeLocalStorage.getItem('stitch_dvr_flag_cat_auto_height') !== 'false';
  });

  // Edit flag modal state (V22.4e - comprehensive duration, start/end, spanning media)
  const [editingFlag, setEditingFlag] = useState<SavedFlag | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editStartMs, setEditStartMs] = useState<number>(0);
  const [editEndMs, setEditEndMs] = useState<number>(0);
  const [editDurationSec, setEditDurationSec] = useState<number>(3.0);
  const [editIsPoint, setEditIsPoint] = useState<boolean>(true);
  const [editLimitWarning, setEditLimitWarning] = useState<string | null>(null);

  // Delete confirmation popup state
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    items: SavedFlag[];
    customTitle?: string;
  }>({ isOpen: false, items: [] });

  // Undelete modal state
  const [isUndeleteModalOpen, setIsUndeleteModalOpen] = useState(false);
  const [undeleteHistory, setUndeleteHistory] = useState<DeleteRecord<SavedFlag>[]>(() => getFlagDeleteHistory());

  useEffect(() => {
    const handleUndeleteUpdate = (e: any) => {
      setUndeleteHistory(getFlagDeleteHistory());
    };
    window.addEventListener('stitch-flags-undelete-updated' as any, handleUndeleteUpdate);
    return () => window.removeEventListener('stitch-flags-undelete-updated' as any, handleUndeleteUpdate);
  }, []);

  // Right-click context menu state
  const [contextMenu, setContextMenu] = useState<{
    flag: SavedFlag;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    const handleClickOutside = () => setContextMenu(null);
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, []);

  // Import / Export JSON helpers
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3500);
  };

  // Add custom category
  const handleAddCategory = () => {
    const trimmed = newCatName.trim();
    if (trimmed) {
      const updated = addCustomFlagCategory(trimmed);
      setCategories(updated);
      setSelectedCategory(trimmed);
      setNewCatName('');
      setShowAddCategoryInput(false);
      showStatus(`Category "${trimmed}" added.`);
    }
  };

  // Album list options for filtering
  const albumOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    flags.forEach((f) => {
      const id = f.albumId || 'unknown';
      const name = f.albumName || (id === 'unknown' ? 'Unassigned Album' : 'Album');
      if (!map.has(id)) {
        map.set(id, { id, name, count: 0 });
      }
      map.get(id)!.count++;
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [flags]);

  // Filtered & Sorted Flags
  const filteredFlags = useMemo(() => {
    let result = [...flags];

    // Filter by Category
    if (selectedCategory !== 'all') {
      result = result.filter(
        (f) => f.category && f.category.toLowerCase() === selectedCategory.toLowerCase()
      );
    }

    // Filter by Album
    if (selectedAlbumFilter !== 'all') {
      result = result.filter((f) => (f.albumId || 'unknown') === selectedAlbumFilter);
    }

    // Filter by Type (Point vs Range)
    if (selectedTypeFilter === 'point') {
      result = result.filter((f) => f.isPoint);
    } else if (selectedTypeFilter === 'range') {
      result = result.filter((f) => !f.isPoint);
    }

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((f) => {
        const titleMatch = f.title.toLowerCase().includes(q);
        const notesMatch = f.notes ? f.notes.toLowerCase().includes(q) : false;
        const catMatch = f.category.toLowerCase().includes(q);
        const albumMatch = f.albumName ? f.albumName.toLowerCase().includes(q) : false;
        const fileMatch = f.fileNames ? f.fileNames.some((fn) => fn.toLowerCase().includes(q)) : false;
        const dirMatch = f.directoryNames ? f.directoryNames.some((d) => d.toLowerCase().includes(q)) : false;
        return titleMatch || notesMatch || catMatch || albumMatch || fileMatch || dirMatch;
      });
    }

    // Sort
    result.sort((a, b) => {
      switch (sortBy) {
        case 'created-desc':
          return b.createdAt - a.createdAt;
        case 'created-asc':
          return a.createdAt - b.createdAt;
        case 'time-asc':
          return a.startMs - b.startMs;
        case 'time-desc':
          return b.startMs - a.startMs;
        case 'duration-desc':
          return b.duration - a.duration;
        case 'duration-asc':
          return a.duration - b.duration;
        case 'title-asc':
          return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
        case 'album-asc':
          return (a.albumName || '').localeCompare(b.albumName || '');
        default:
          return b.startMs - a.startMs;
      }
    });

    return result;
  }, [flags, selectedCategory, selectedAlbumFilter, selectedTypeFilter, searchQuery, sortBy]);

  // Selected items calculation
  const selectedFlagsList = useMemo(() => {
    return flags.filter((f) => selectedFlagIds.has(f.id));
  }, [flags, selectedFlagIds]);

  const totalSelectedDurationSec = useMemo(() => {
    return selectedFlagsList.reduce((acc, f) => acc + f.duration, 0);
  }, [selectedFlagsList]);

  // Multi-selection helpers
  const handleToggleSelectAll = () => {
    if (selectedFlagIds.size === filteredFlags.length && filteredFlags.length > 0) {
      setSelectedFlagIds(new Set());
    } else {
      setSelectedFlagIds(new Set(filteredFlags.map((f) => f.id)));
    }
  };

  const handleToggleSelectFlag = (id: string) => {
    setSelectedFlagIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Delete initiation (triggers confirm modal with auto-scrolling preview)
  const promptDeleteFlag = (flag: SavedFlag) => {
    setDeleteModalState({
      isOpen: true,
      items: [flag],
      customTitle: `Delete Flag: "${flag.title}"?`,
    });
  };

  const promptDeleteSelected = () => {
    if (selectedFlagIds.size === 0) return;
    setDeleteModalState({
      isOpen: true,
      items: selectedFlagsList,
      customTitle: `Delete ${selectedFlagIds.size} Selected Flags?`,
    });
  };

  // Perform confirmed deletion (adds to 255 undo history)
  const handleConfirmDelete = () => {
    const itemsToDelete = deleteModalState.items;
    if (itemsToDelete.length === 0) return;

    recordFlagDelete(itemsToDelete, deleteModalState.customTitle);

    const idsToDelete = new Set(itemsToDelete.map((f) => f.id));
    const next = flags.filter((f) => !idsToDelete.has(f.id));
    saveFlags(next);
    setFlags(next);

    setSelectedFlagIds((prev) => {
      const updated = new Set(prev);
      idsToDelete.forEach((id) => updated.delete(id));
      return updated;
    });

    setDeleteModalState({ isOpen: false, items: [] });
    showStatus(`Deleted ${itemsToDelete.length} flag(s). Click "Undo" to restore.`);
  };

  // Undelete handlers
  const handleRecoverAll = (record: DeleteRecord<SavedFlag>) => {
    const existingIds = new Set(flags.map((f) => f.id));
    const toRestore = record.items.filter((item) => !existingIds.has(item.id));
    const next = [...toRestore, ...flags];
    saveFlags(next);
    setFlags(next);
    removeFlagDeleteRecord(record.id);
    showStatus(`Restored ${toRestore.length} flag(s) from "${record.title}".`);
  };

  const handleRecoverSelected = (record: DeleteRecord<SavedFlag>, selectedIds: Set<string>) => {
    const existingIds = new Set(flags.map((f) => f.id));
    const toRestore = record.items.filter((item) => selectedIds.has(item.id) && !existingIds.has(item.id));
    const next = [...toRestore, ...flags];
    saveFlags(next);
    setFlags(next);
    removeItemsFromFlagDeleteRecord(record.id, selectedIds);
    showStatus(`Restored ${toRestore.length} selected flag(s).`);
  };

  const handleUndoLast = () => {
    const history = getFlagDeleteHistory();
    if (history.length === 0) {
      showStatus('No delete history available to undo.');
      return;
    }
    const latest = history[0];
    handleRecoverAll(latest);
  };

  // Open Edit Flag dialog
  const handleOpenEdit = (flag: SavedFlag) => {
    setEditingFlag(flag);
    setEditTitle(flag.title);
    setEditCategory(flag.category);
    setEditNotes(flag.notes || '');
    setEditStartMs(flag.startMs);
    setEditEndMs(flag.endMs);
    setEditDurationSec(flag.duration);
    setEditIsPoint(flag.isPoint);
    setEditLimitWarning(null);
  };

  // Live recalculation of spanned media files while editing duration or start/end
  const relevantAlbumVideos = useMemo(() => {
    if (!editingFlag) return videos;
    if (editingFlag.albumId && albumVideosCache[editingFlag.albumId]?.length > 0) {
      return albumVideosCache[editingFlag.albumId];
    }
    return videos;
  }, [editingFlag, albumVideosCache, videos]);

  const editSpannedMedia = useMemo(() => {
    if (!editingFlag) return [];
    return getMediaFilesForRange(relevantAlbumVideos, editStartMs, editEndMs, 3, editingFlag.mediaFiles?.[0]?.id);
  }, [editingFlag, relevantAlbumVideos, editStartMs, editEndMs]);

  // Edit Flag save handler
  const handleSaveEdit = () => {
    if (!editingFlag) return;

    // Guardrail: cannot extend flag beyond 5 minutes into the future
    const maxAllowedEndMs =
      editingFlag.maxExtendableMs ||
      editingFlag.startMs + (editingFlag.duration || 3) * 1000 + 5 * 60 * 1000;

    let finalEndMs = editEndMs;
    let finalDuration = editDurationSec;
    if (finalEndMs > maxAllowedEndMs) {
      finalEndMs = maxAllowedEndMs;
      finalDuration = Math.max(0.1, (finalEndMs - editStartMs) / 1000);
      setEditLimitWarning(
        "Cannot extend flag beyond 5 minutes into future footage (future video data is saved up to 5 minutes). Please open the entire album manually to extend further or recreate the flag."
      );
    }

    const finalMedia = editSpannedMedia.length > 0 ? editSpannedMedia : editingFlag.mediaFiles;
    const finalFileNames = Array.from(new Set(finalMedia.map((m) => m.name)));
    const finalDirNames = Array.from(
      new Set(
        finalMedia
          .map((m) => m.directoryPath || m.folderPath || m.relativePath || '')
          .filter(Boolean)
      )
    );

    const updated: SavedFlag = {
      ...editingFlag,
      title: editTitle.trim() || editingFlag.title,
      category: editCategory || editingFlag.category,
      notes: editNotes.trim() || undefined,
      startMs: editStartMs,
      endMs: finalEndMs,
      duration: parseFloat(finalDuration.toFixed(2)),
      isPoint: editIsPoint,
      mediaFiles: finalMedia,
      fileNames: finalFileNames,
      directoryNames: finalDirNames,
    };

    const next = updateSavedFlag(updated);
    setFlags(next);
    setEditingFlag(null);
    setEditLimitWarning(null);
    showStatus(`Flag "${updated.title}" updated.`);
  };

  // Export Flags JSON
  const handleExportJSON = () => {
    const toExport = selectedFlagIds.size > 0 ? selectedFlagsList : flags;
    if (toExport.length === 0) {
      showStatus('No flags to export.');
      return;
    }
    const dataStr = JSON.stringify(
      {
        app: 'StitchDVR',
        version: appDisplayVersion,
        exportedAt: new Date().toISOString(),
        flagsCount: toExport.length,
        flags: toExport,
      },
      null,
      2
    );
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stitch-saved-flags-${appDisplayVersion}-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showStatus(`Exported ${toExport.length} flags.`);
  };

  // Import Flags JSON
  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);
        const importedList: SavedFlag[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.flags)
          ? parsed.flags
          : [];

        if (importedList.length === 0) {
          showStatus('No valid flags found in file.');
          return;
        }

        const existingIds = new Set(flags.map((f) => f.id));
        const merged = [...flags];
        let addedCount = 0;

        importedList.forEach((f) => {
          if (f.id && f.title && f.startMs !== undefined) {
            if (!existingIds.has(f.id)) {
              merged.push(f);
              existingIds.add(f.id);
              addedCount++;
            }
          }
        });

        saveFlags(merged);
        setFlags(merged);
        showStatus(`Imported ${addedCount} flags successfully!`);
      } catch (err) {
        showStatus('Error reading JSON file.');
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Time formatter helpers
  const formatTimeStr = (ms: number) => {
    const d = new Date(ms);
    if (timeFormat === '24h') {
      return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    return d.toLocaleTimeString([], { hour12: true, hour: 'numeric', minute: '2-digit', second: '2-digit' });
  };

  const formatDateStr = (ms: number) => {
    return new Date(ms).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  if (!isOpen) return null;

  return (
    <div className="flex-1 flex flex-col h-full bg-zinc-950 font-sans text-white select-none overflow-hidden relative">
      {/* Top Header Drawer Bar */}
      <div data-font-group="modal_headers" className="px-4 py-3 bg-zinc-900/90 border-b border-zinc-800 flex items-center justify-between shrink-0 gap-3 font-group-hover-highlight">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.3)] shrink-0">
            <Flag className="w-4 h-4 fill-current" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-white tracking-wide">Flag Manager</h2>
              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800">
                {flags.length} {flags.length === 1 ? 'Flag' : 'Flags'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-normal mt-0.5 break-words">
              Manage saved timeline moments, custom ranges & multi-album flags
            </p>
          </div>
        </div>

        {/* Global Toolbar buttons */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {/* Undo Delete Button */}
          <button
            type="button"
            onClick={() => setIsUndeleteModalOpen(true)}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-amber-400 hover:text-amber-300 border border-zinc-700 transition-colors flex items-center gap-1 text-xs cursor-pointer"
            title="Undo / Undelete Deleted Flags"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px]">Undo</span>
          </button>

          <button
            onClick={handleExportJSON}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700 transition-colors flex items-center gap-1 text-xs cursor-pointer"
            title={`Export Flags JSON (${appDisplayVersion})`}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px]">Export</span>
          </button>

          <label
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700 transition-colors flex items-center gap-1 text-xs cursor-pointer"
            title="Import Flags JSON"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px]">Import</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImportJSON}
              className="hidden"
            />
          </label>

          {/* Close & PIN Action Column */}
          <div className="flex flex-col items-center gap-1 ml-1 shrink-0">
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Close Flags Manager"
            >
              <X className="w-4 h-4" />
            </button>
            {onTogglePin && (
              <button
                type="button"
                onClick={onTogglePin}
                className={`p-1 rounded-lg transition-all cursor-pointer ${
                  isPinned
                    ? 'bg-emerald-500 text-black shadow-[0_0_10px_rgba(16,185,129,0.5)] ring-1 ring-emerald-300'
                    : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                }`}
                title={
                  isPinned
                    ? 'Pinned as permanent panel (resizes center window). Click to unpin.'
                    : 'Pin panel (converts pop-out into permanent docked panel that resizes center window)'
                }
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Notification Toast */}
      {statusMessage && (
        <div className="bg-emerald-950/90 border-b border-emerald-500/40 text-emerald-300 px-4 py-1.5 text-xs flex items-center gap-2 animate-in fade-in shrink-0">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Category Pills & Configuration Bar with Alphabetical Wrap & Manual Row Adjustment */}
      <div className="px-4 py-2.5 bg-zinc-900/60 border-b border-zinc-800/80 flex flex-col gap-2 shrink-0">
        <div className="flex items-center justify-between text-xs flex-wrap gap-2">
          <div className="flex items-center gap-1.5 text-zinc-400 font-semibold text-[11px] uppercase tracking-wider">
            <Tag className="w-3.5 h-3.5 text-emerald-400" />
            <span>Categories (A-Z)</span>
            {selectedCategory !== 'all' && (
              <span className="text-[10px] text-emerald-400 bg-emerald-950/80 px-1.5 py-0.5 rounded border border-emerald-800 normal-case font-normal">
                Filtered: {selectedCategory}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto flex-wrap">
            {/* Manual Row Adjuster Controls & Presets */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-zinc-500">Rows:</span>
              <button
                type="button"
                onClick={() => {
                  setIsAutoCategoryHeight(false);
                  setCategoryRows((r) => {
                    const next = Math.max(1, r - 1);
                    safeLocalStorage.setItem('stitch_dvr_flag_cat_rows', String(next));
                    safeLocalStorage.setItem('stitch_dvr_flag_cat_auto_height', 'false');
                    return next;
                  });
                }}
                disabled={!isAutoCategoryHeight && categoryRows <= 1}
                className="w-5 h-5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 flex items-center justify-center text-xs disabled:opacity-30 cursor-pointer active:scale-90"
                title="Decrease visible category rows (down to 1 row)"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>

              <span className="text-[10px] font-mono font-bold text-zinc-300 min-w-[28px] text-center">
                {isAutoCategoryHeight ? 'Auto' : `${categoryRows} row${categoryRows > 1 ? 's' : ''}`}
              </span>

              <button
                type="button"
                onClick={() => {
                  setIsAutoCategoryHeight(false);
                  setCategoryRows((r) => {
                    const next = Math.min(10, r + 1);
                    safeLocalStorage.setItem('stitch_dvr_flag_cat_rows', String(next));
                    safeLocalStorage.setItem('stitch_dvr_flag_cat_auto_height', 'false');
                    return next;
                  });
                }}
                disabled={!isAutoCategoryHeight && categoryRows >= 10}
                className="w-5 h-5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 flex items-center justify-center text-xs disabled:opacity-30 cursor-pointer active:scale-90"
                title="Increase visible category rows (up to 10 rows)"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !isAutoCategoryHeight;
                  setIsAutoCategoryHeight(next);
                  safeLocalStorage.setItem('stitch_dvr_flag_cat_auto_height', String(next));
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors cursor-pointer ${
                  isAutoCategoryHeight
                    ? 'bg-blue-600/30 border-blue-500 text-blue-300 font-bold shadow-sm'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                }`}
                title="Auto-size category rows (up to max 10 rows before scrolling)"
              >
                Auto (10 max)
              </button>

              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="text-[10px] text-zinc-400 hover:text-white px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 transition-colors cursor-pointer"
                  title="Clear category filter"
                >
                  Clear Filter
                </button>
              )}
            </div>

            <div className="h-3 w-px bg-zinc-800" />

            {!showAddCategoryInput ? (
              <button
                type="button"
                onClick={() => setShowAddCategoryInput(true)}
                className="text-[10px] text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>New</span>
              </button>
            ) : (
              <div className="flex items-center gap-1 animate-in fade-in">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') handleAddCategory();
                  }}
                  placeholder="Category name..."
                  className="bg-zinc-950 border border-zinc-700 rounded px-2 py-0.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddCategoryInput(false)}
                  className="p-1 rounded text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Category Chips Container */}
        <div
          className="flex flex-wrap gap-1.5 overflow-y-auto pr-1 transition-all"
          style={{
            maxHeight: isAutoCategoryHeight ? '260px' : `${categoryRows * 34 + 6}px`,
          }}
        >
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1 cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-emerald-500 text-black font-bold shadow-[0_0_10px_rgba(16,185,129,0.35)]'
                : 'bg-zinc-850 text-zinc-300 hover:bg-zinc-800 hover:text-white border border-zinc-700/60'
            }`}
          >
            <span>All Categories</span>
            <span className="text-[10px] opacity-80">({flags.length})</span>
          </button>

          {sortedCategories.map((cat) => {
            const count = flags.filter((f) => f.category && f.category.toLowerCase() === cat.toLowerCase()).length;
            const isSelected = selectedCategory.toLowerCase() === cat.toLowerCase();
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(isSelected ? 'all' : cat)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1 cursor-pointer ${
                  isSelected
                    ? 'bg-emerald-500 text-black font-bold shadow-[0_0_10px_rgba(16,185,129,0.35)]'
                    : 'bg-zinc-850 text-zinc-300 hover:bg-zinc-800 hover:text-white border border-zinc-700/60'
                }`}
              >
                <span>{cat}</span>
                {count > 0 && <span className="text-[10px] opacity-80 font-mono">({count})</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Album Filter & Search Controls Bar */}
      <div className="px-4 py-2.5 bg-zinc-950 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Album Selector Filter */}
        <div className="flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <select
            value={selectedAlbumFilter}
            onChange={(e) => setSelectedAlbumFilter(e.target.value)}
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs text-zinc-200 focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">All Albums ({flags.length})</option>
            {albumOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.name} ({opt.count})
              </option>
            ))}
          </select>
        </div>

        {/* Flag Type Filter */}
        <div className="flex items-center gap-1 bg-zinc-900 rounded-lg p-0.5 border border-zinc-800">
          <button
            type="button"
            onClick={() => setSelectedTypeFilter('all')}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
              selectedTypeFilter === 'all'
                ? 'bg-zinc-800 text-white font-bold'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setSelectedTypeFilter('point')}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
              selectedTypeFilter === 'point'
                ? 'bg-emerald-950/80 text-emerald-400 font-bold border border-emerald-800'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Point (3s)
          </button>
          <button
            type="button"
            onClick={() => setSelectedTypeFilter('range')}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
              selectedTypeFilter === 'range'
                ? 'bg-blue-950/80 text-blue-400 font-bold border border-blue-800'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Range
          </button>
        </div>

        {/* Search input with quick clear */}
        <div className="relative flex-1 min-w-[140px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Search flags, notes, files..."
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-7 py-1 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Sort selector */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-zinc-500 hidden sm:inline">Sort:</span>
          <select
            value={sortBy}
            onChange={(e) => {
              const next = e.target.value as FlagSortOption;
              setSortBy(next);
              safeLocalStorage.setItem(FLAG_SORT_STORAGE_KEY, next);
            }}
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-zinc-300 focus:outline-none focus:border-zinc-500 cursor-pointer"
          >
            <option value="time-asc">Timeline Date (Oldest First)</option>
            <option value="time-desc">Timeline Date (Newest First)</option>
            <option value="created-desc">Date Created (Newest)</option>
            <option value="created-asc">Date Created (Oldest)</option>
            <option value="duration-desc">Duration (Longest)</option>
            <option value="duration-asc">Duration (Shortest)</option>
            <option value="title-asc">Title (A to Z)</option>
            <option value="album-asc">Album (A to Z)</option>
          </select>
        </div>
      </div>

      {/* Multi-Select & Batch Action Bar */}
      <div className="px-4 py-2 bg-zinc-900/40 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0 flex-wrap">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleSelectAll}
            className="flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white font-medium cursor-pointer"
          >
            {selectedFlagIds.size === filteredFlags.length && filteredFlags.length > 0 ? (
              <CheckSquare className="w-4 h-4 text-emerald-400" />
            ) : (
              <Square className="w-4 h-4 text-zinc-500" />
            )}
            <span>
              {selectedFlagIds.size === filteredFlags.length && filteredFlags.length > 0
                ? 'Deselect All'
                : 'Select All'}
            </span>
          </button>

          {selectedFlagIds.size > 0 && (
            <span className="text-[11px] font-mono text-zinc-400 border-l border-zinc-700 pl-2">
              Selected: <strong className="text-emerald-400">{selectedFlagIds.size}</strong> of {filteredFlags.length}
              {totalSelectedDurationSec > 0 && (
                <span className="text-zinc-500 ml-1">
                  ({formatDuration(totalSelectedDurationSec)})
                </span>
              )}
            </span>
          )}
        </div>

        {/* Stitch & Play Multiple Selected Flags */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Loop Toggle Button */}
          <button
            type="button"
            onClick={() => {
              const next = !effectiveLoop;
              setIsLoopEnabled(next);
              safeLocalStorage.setItem('stitch_dvr_flags_loop', next ? 'true' : 'false');
              if (isFlagPlaybackActive && onTogglePlayerLoop) {
                onTogglePlayerLoop(next);
              }
            }}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              effectiveLoop
                ? 'bg-emerald-950/80 text-emerald-400 border-emerald-600 shadow-[0_0_10px_rgba(16,185,129,0.3)]'
                : 'bg-zinc-850 text-zinc-400 hover:text-zinc-200 border-zinc-750'
            }`}
            title={effectiveLoop ? 'Loop Playback is ON (loops flag or stitched flags)' : 'Loop Playback is OFF (plays once)'}
          >
            <Repeat className={`w-3.5 h-3.5 ${effectiveLoop ? 'text-emerald-400 stroke-[2.5px]' : 'text-zinc-500'}`} />
            <span className="hidden sm:inline">Loop:</span>
            <span>{effectiveLoop ? 'ON' : 'OFF'}</span>
          </button>

          {selectedFlagIds.size > 1 && (
            <button
              type="button"
              onClick={() => onPlayStitchedFlags(selectedFlagsList, effectiveLoop)}
              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-black font-bold text-xs shadow-[0_0_15px_rgba(16,185,129,0.35)] flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
              title="Load and play only the selected flags/ranges sequentially"
            >
              <Layers className="w-3.5 h-3.5 stroke-[2.5px]" />
              <span>Play Selected ({selectedFlagIds.size} • {formatDuration(totalSelectedDurationSec)})</span>
            </button>
          )}

          {selectedFlagIds.size === 1 && (
            <button
              type="button"
              onClick={() => onPlaySingleFlag(selectedFlagsList[0], effectiveLoop)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Play Flag</span>
            </button>
          )}

          {selectedFlagIds.size === 0 && filteredFlags.length > 1 && (
            <button
              type="button"
              onClick={() => onPlayStitchedFlags(filteredFlags, effectiveLoop)}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-emerald-300 border border-emerald-700/60 font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm transition-all"
              title="Play all filtered flags sequentially"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Play Filtered ({filteredFlags.length})</span>
            </button>
          )}

          {isFlagPlaybackActive && onCancelFlagPlayback && (
            <button
              type="button"
              onClick={onCancelFlagPlayback}
              className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95 transition-all"
              title="Stop flag playback and return to previous album view"
            >
              <StopCircle className="w-3.5 h-3.5" />
              <span>Cancel Playback</span>
            </button>
          )}

          {selectedFlagIds.size > 0 && (
            <button
              type="button"
              onClick={promptDeleteSelected}
              className="p-1.5 rounded-lg text-red-400 hover:text-red-300 hover:bg-red-950/40 border border-red-900/50 transition-colors text-xs flex items-center gap-1 cursor-pointer"
              title="Delete Selected Flags"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          )}
        </div>
      </div>

      {/* Active Flag Playback Status Strip */}
      {isFlagPlaybackActive && onCancelFlagPlayback && (
        <div className="px-4 py-2 bg-red-950/60 border-b border-red-700/60 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-xs text-red-100 font-semibold min-w-0">
            <span className="w-2 h-2 rounded-full bg-red-400 animate-ping shrink-0" />
            <span className="truncate">Isolated Flag Playback Active</span>
          </div>
          <button
            type="button"
            onClick={onCancelFlagPlayback}
            className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer shrink-0 shadow"
          >
            <StopCircle className="w-3.5 h-3.5" />
            <span>Stop &amp; Restore Timeline</span>
          </button>
        </div>
      )}

      {/* Flag List View (Virtualized) */}
      <div className="flex-1 min-h-0">
        {filteredFlags.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center text-zinc-500 space-y-3">
            <div className="p-4 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-600">
              <Flag className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-zinc-400">No Flags Found</h3>
              <p className="text-xs text-zinc-600 max-w-sm">
                {searchQuery || selectedCategory !== 'all' || selectedAlbumFilter !== 'all'
                  ? 'No flags match your active filters or search query.'
                  : 'You have not added any flags yet. Click "Add Flag" in the player controls to mark key moments or record flag ranges!'}
              </p>
            </div>
          </div>
        ) : (
          <Virtuoso
            style={{ height: '100%', width: '100%' }}
            data={filteredFlags}
            overscan={300}
            computeItemKey={(_index, flag) => flag.id}
            itemContent={(_index, flag) => {
              const isSelected = selectedFlagIds.has(flag.id);
              const isCurrentlyPlaying = activePlayingFlagId === flag.id;
              const mediaCount = flag.mediaFiles?.length || 0;
              const videoCount = flag.mediaFiles?.filter((m) => !m.isPhoto).length || 0;
              const photoCount = flag.mediaFiles?.filter((m) => m.isPhoto).length || 0;

              const verification = verifyFlagInCurrentAlbum(flag, activeAlbum, videos);
              const isDirectlyPlayableInAlbum = verification.valid;
              const resolvedParentAlbum = resolveFlagParentAlbum(flag, allAlbums);
              const canOpenInAlbum = Boolean(resolvedParentAlbum || flag.albumId);
              const folderDisplayName = flag.albumName || resolvedParentAlbum?.name || (flag.directoryNames && flag.directoryNames[0]) || (flag.mediaFiles && flag.mediaFiles[0]?.folderPath) || 'Loose Files';

              return (
                <div className="px-4 py-1.5">
                  <div
                    onClick={() => onPlaySingleFlag(flag, effectiveLoop)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setContextMenu({
                        flag,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }}
                    className={`group relative rounded-xl border transition-all px-3 py-2.5 flex flex-col gap-1.5 cursor-pointer select-none ${
                      isCurrentlyPlaying
                        ? 'bg-emerald-950/30 border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.3)] ring-1 ring-emerald-500/50'
                        : isSelected
                        ? 'bg-zinc-900/90 border-emerald-500/80 shadow-[0_0_12px_rgba(16,185,129,0.2)] ring-1 ring-emerald-500/30'
                        : 'bg-zinc-900/60 hover:bg-zinc-800/90 hover:border-zinc-700 border-zinc-800/90'
                    }`}
                    title={`${flag.title}${flag.notes ? `\n\nNotes:\n${flag.notes}` : ''}\n\nClick to Play Flag (${flag.isPoint ? '3s Point' : `${flag.duration}s Range`}) • Right-click for options`}
                  >
                    {/* Row 1 (Top): Checkbox, Play/Stop Button, Flag Title + Open in Album + Edit/Delete */}
                    <div className="flex items-center gap-2 min-w-0">
                      {/* Checkbox */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleSelectFlag(flag.id);
                        }}
                        className="text-zinc-500 hover:text-white cursor-pointer shrink-0"
                        title={isSelected ? 'Deselect flag' : 'Select flag for multi-flag playback'}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Square className="w-4 h-4 text-zinc-600" />
                        )}
                      </button>

                      {/* Play Flag / Stop Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isCurrentlyPlaying && onCancelFlagPlayback) {
                            onCancelFlagPlayback();
                          } else {
                            onPlaySingleFlag(flag, effectiveLoop);
                          }
                        }}
                        className={`px-2.5 py-0.5 rounded-lg transition-all flex items-center gap-1 font-bold text-xs cursor-pointer shrink-0 shadow-sm ${
                          isCurrentlyPlaying
                            ? 'bg-red-500 hover:bg-red-400 text-white shadow-[0_0_12px_rgba(239,68,68,0.6)]'
                            : isDirectlyPlayableInAlbum
                            ? 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                            : 'bg-zinc-800 hover:bg-zinc-700 text-emerald-400 border border-zinc-700'
                        }`}
                        title={
                          isCurrentlyPlaying
                            ? 'Stop active flag playback and return to previous view'
                            : `Play strictly this ${flag.isPoint ? '3s point' : `${flag.duration}s`} flag`
                        }
                      >
                        {isCurrentlyPlaying ? (
                          <>
                            <StopCircle className="w-3 h-3" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current" />
                            <span>Play Flag</span>
                          </>
                        )}
                      </button>

                      {/* Flag Title */}
                      <div className="flex-1 min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-white tracking-wide group-hover:text-emerald-300 transition-colors break-words">
                          {flag.title}
                        </span>
                      </div>

                      {/* Direct Action buttons (Open in Album, Edit & Delete) */}
                      <div className="flex items-center gap-1 shrink-0 opacity-85 group-hover:opacity-100 transition-opacity">
                        {canOpenInAlbum && (onOpenFlagInAlbum || onOpenAlbum) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenFlagInAlbum) {
                                onOpenFlagInAlbum(flag);
                              } else if (flag.albumId && onOpenAlbum) {
                                onOpenAlbum(flag.albumId, flag.startMs);
                              }
                            }}
                            className="px-2 py-0.5 rounded-md bg-blue-950/70 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-700/70 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                            title="Load parent album and jump in-place to play full video / album timeline"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="hidden sm:inline">Open in Album</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenEdit(flag);
                          }}
                          className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                          title="Edit flag duration, times, notes"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            promptDeleteFlag(flag);
                          }}
                          className="p-1 rounded text-zinc-400 hover:text-red-400 hover:bg-zinc-800 cursor-pointer"
                          title="Delete flag"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Dedicated description / notes line */}
                    {flag.notes && (
                      <p className="text-xs text-zinc-400 font-mono italic break-words pl-6 mt-0.5">
                        "{flag.notes}"
                      </p>
                    )}

                    {/* Row 2 (Middle): Date & Time Range with Range badge */}
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400 pl-6 flex-wrap">
                      <span className="flex items-center gap-1 font-mono shrink-0 text-zinc-300">
                        <Calendar className="w-3 h-3 text-zinc-500" />
                        <span>{formatDateStr(flag.startMs)}</span>
                      </span>

                      <span className="text-zinc-600">·</span>

                      <span className="flex items-center gap-1 font-mono text-[11px] text-zinc-300 shrink-0">
                        <Clock className="w-3 h-3 text-zinc-500" />
                        <span>
                          {formatTimeStr(flag.startMs)}
                          {!flag.isPoint && ` → ${formatTimeStr(flag.endMs)}`}
                        </span>
                      </span>

                      {/* Range badge */}
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold shrink-0 ${
                          flag.isPoint
                            ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/80'
                            : 'bg-blue-950/80 text-blue-400 border border-blue-800/80'
                        }`}
                      >
                        {flag.isPoint ? 'Point 3s' : `Range ${formatDuration(flag.duration)}`}
                      </span>

                      {isCurrentlyPlaying && (
                        <span className="text-[10px] font-mono text-emerald-400 font-bold ml-auto flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          <span>{flagPlaybackElapsedSec.toFixed(1)}s / {flag.duration.toFixed(1)}s</span>
                        </span>
                      )}
                    </div>

                    {/* Mini Scrub Bar within Flag Item */}
                    {isCurrentlyPlaying && (
                      <div
                        className="pl-6 w-full flex flex-col gap-1 select-none pt-0.5 pb-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div
                          className="relative w-full h-3 bg-zinc-950/90 hover:h-3.5 rounded-full border border-emerald-500/50 hover:border-emerald-400 cursor-pointer overflow-hidden shadow-inner touch-none group/miniscrub transition-all duration-150"
                          title={`Flag Scrub: ${(flagPlaybackElapsedSec || 0).toFixed(1)}s / ${flag.duration.toFixed(1)}s (${Math.round(Math.min(100, Math.max(0, (flagPlaybackProgress || 0) * 100)))}%) • Click anywhere or drag to scrub flag`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            const target = e.currentTarget;
                            target.setPointerCapture(e.pointerId);
                            const rect = target.getBoundingClientRect();
                            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                            if (onScrubFlag) {
                              onScrubFlag(flag, ratio * flag.duration);
                            }
                          }}
                          onPointerMove={(e) => {
                            if (e.buttons === 1) {
                              e.stopPropagation();
                              e.preventDefault();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                              if (onScrubFlag) {
                                onScrubFlag(flag, ratio * flag.duration);
                              }
                            }
                          }}
                          onPointerUp={(e) => {
                            try {
                              e.currentTarget.releasePointerCapture(e.pointerId);
                            } catch {}
                          }}
                        >
                          <div
                            className="h-full bg-gradient-to-r from-emerald-600 via-teal-400 to-emerald-300 transition-all duration-75"
                            style={{ width: `${Math.min(100, Math.max(0, (flagPlaybackProgress || 0) * 100))}%` }}
                          />
                          <div
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white border border-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)] pointer-events-none group-hover/miniscrub:scale-110 transition-transform"
                            style={{ left: `${Math.min(100, Math.max(0, (flagPlaybackProgress || 0) * 100))}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Row 3 (Bottom): Filename(s) -> Folder Box -> Category */}
                    <div className="flex items-center justify-between gap-2 text-[11px] pl-6 pt-1 border-t border-zinc-800/40 min-w-0 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                        {/* Media Filename(s) */}
                        {mediaCount > 0 ? (
                          <span
                            className="flex items-center gap-1 text-[11px] text-zinc-300 truncate max-w-[200px] sm:max-w-[260px] font-mono"
                            title={(flag.fileNames || flag.mediaFiles.map((m) => m.name)).join('\n')}
                          >
                            {videoCount > 0 && <Film className="w-3 h-3 text-blue-400 shrink-0" />}
                            {photoCount > 0 && <ImageIcon className="w-3 h-3 text-pink-400 shrink-0" />}
                            <span className="truncate">
                              {flag.fileNames && flag.fileNames.length === 1
                                ? flag.fileNames[0]
                                : `${mediaCount} files (${videoCount} vids, ${photoCount} pics)`}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[10px] text-zinc-500 italic">No files attached</span>
                        )}

                        {/* Album / Folder Tag */}
                        {canOpenInAlbum && (onOpenFlagInAlbum || onOpenAlbum) ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenFlagInAlbum) {
                                onOpenFlagInAlbum(flag);
                              } else if (flag.albumId && onOpenAlbum) {
                                onOpenAlbum(flag.albumId, flag.startMs);
                              }
                            }}
                            className="px-2 py-0.5 rounded-full bg-zinc-800 hover:bg-blue-950 text-zinc-300 hover:text-blue-300 border border-zinc-700 hover:border-blue-500/60 text-[10px] truncate max-w-[160px] font-mono cursor-pointer transition-all flex items-center gap-1 active:scale-95 group/albumtag shadow-xs"
                            title={`Open in Album: ${folderDisplayName}`}
                          >
                            <FolderOpen className="w-2.5 h-2.5 text-zinc-400 group-hover/albumtag:text-blue-400 shrink-0" />
                            <span className="truncate">{folderDisplayName}</span>
                          </button>
                        ) : (
                          <span
                            className="px-2 py-0.5 rounded-full bg-zinc-850 text-zinc-400 border border-zinc-750 text-[10px] truncate max-w-[150px] font-mono"
                            title={`Album: ${folderDisplayName}`}
                          >
                            {folderDisplayName}
                          </span>
                        )}
                      </div>

                      {/* Category Chip */}
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-zinc-800 text-emerald-400 border border-emerald-900/60 shrink-0">
                        {flag.category}
                      </span>
                    </div>
                  </div>
                </div>
              );
            }}
          />
        )}
      </div>

      {/* Right-Click Context Menu for Flag (Requirement 7) */}
      {contextMenu && (
        <div
          style={{
            top: `${Math.min(surfaceWin.innerHeight - 280, contextMenu.y)}px`,
            left: `${Math.min(surfaceWin.innerWidth - 220, contextMenu.x)}px`,
          }}
          className="fixed z-[100070] w-52 bg-zinc-900 border border-zinc-700 rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.85)] p-1 flex flex-col gap-0.5 text-xs text-zinc-200 animate-in fade-in select-none font-sans"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2.5 py-1.5 border-b border-zinc-800 text-[11px] font-bold text-white truncate flex items-center gap-1.5">
            <Flag className="w-3.5 h-3.5 text-emerald-400 fill-current" />
            <span className="truncate">{contextMenu.flag.title}</span>
          </div>

          <button
            onClick={() => {
              onPlaySingleFlag(contextMenu.flag, false);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer text-left"
          >
            <Play className="w-3.5 h-3.5 text-emerald-400 fill-current" />
            <span>Play Flag (Isolated)</span>
          </button>

          <button
            onClick={() => {
              onPlaySingleFlag(contextMenu.flag, true);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer text-left"
          >
            <Repeat className="w-3.5 h-3.5 text-emerald-400" />
            <span>Loop Play Flag (Isolated)</span>
          </button>

          {(resolveFlagParentAlbum(contextMenu.flag, allAlbums) || contextMenu.flag.albumId) && (onOpenFlagInAlbum || onOpenAlbum) && (
            <button
              onClick={() => {
                const targetFlag = contextMenu.flag;
                setContextMenu(null);
                if (onOpenFlagInAlbum) {
                  onOpenFlagInAlbum(targetFlag);
                } else if (targetFlag.albumId && onOpenAlbum) {
                  onOpenAlbum(targetFlag.albumId, targetFlag.startMs);
                }
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer text-left"
            >
              <ExternalLink className="w-3.5 h-3.5 text-blue-400" />
              <span>Open in Album (Full Video)</span>
            </button>
          )}

          {isFlagPlaybackActive && onCancelFlagPlayback && (
            <button
              onClick={() => {
                setContextMenu(null);
                onCancelFlagPlayback();
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-950/60 text-red-400 hover:text-red-300 transition-colors cursor-pointer text-left"
            >
              <StopCircle className="w-3.5 h-3.5" />
              <span>Stop Flag Playback</span>
            </button>
          )}

          <button
            onClick={() => {
              const flagToEdit = contextMenu.flag;
              setContextMenu(null);
              handleOpenEdit(flagToEdit);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer text-left"
          >
            <Edit2 className="w-3.5 h-3.5 text-blue-400" />
            <span>Edit Flag (Times / Range)</span>
          </button>

          <button
            onClick={() => {
              const src = contextMenu.flag;
              const dup: SavedFlag = {
                ...src,
                id: `flag_${Date.now()}_dup_${Math.random().toString(36).substring(2, 6)}`,
                title: `${src.title} (Copy)`,
                createdAt: Date.now(),
              };
              const updated = [dup, ...flags];
              saveFlags(updated);
              setFlags(updated);
              setContextMenu(null);
              showStatus(`Duplicated flag "${src.title}".`);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer text-left"
          >
            <Copy className="w-3.5 h-3.5 text-purple-400" />
            <span>Duplicate Flag</span>
          </button>

          <button
            onClick={() => {
              const f = contextMenu.flag;
              const textToCopy = `Flag: ${f.title}\nTime: ${new Date(f.startMs).toLocaleString()}${!f.isPoint ? ` → ${new Date(f.endMs).toLocaleString()}` : ''}\nDuration: ${f.duration}s\nCategory: ${f.category || 'Important'}${f.notes ? `\nNotes: ${f.notes}` : ''}`;
              void safeCopyToClipboard(textToCopy);
              setContextMenu(null);
              showStatus(`Copied details for "${f.title}" to clipboard.`);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer text-left"
          >
            <Copy className="w-3.5 h-3.5 text-indigo-400" />
            <span>Copy Flag Details</span>
          </button>

          <button
            onClick={() => {
              handleToggleSelectFlag(contextMenu.flag.id);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer text-left"
          >
            <CheckSquare className="w-3.5 h-3.5 text-teal-400" />
            <span>{selectedFlagIds.has(contextMenu.flag.id) ? 'Deselect Flag' : 'Select Flag'}</span>
          </button>

          <div className="border-t border-zinc-800 my-0.5" />

          <button
            onClick={() => {
              const toExport = [contextMenu.flag];
              const dataStr = JSON.stringify(
                {
                  app: 'StitchDVR',
                  version: appDisplayVersion,
                  exportedAt: new Date().toISOString(),
                  flags: toExport,
                },
                null,
                2
              );
              const blob = new Blob([dataStr], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `flag-${contextMenu.flag.id}.json`;
              a.click();
              URL.revokeObjectURL(url);
              setContextMenu(null);
              showStatus(`Exported flag "${contextMenu.flag.title}".`);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer text-left"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            <span>Export Flag JSON</span>
          </button>

          <button
            onClick={() => {
              const flagToDelete = contextMenu.flag;
              setContextMenu(null);
              promptDeleteFlag(flagToDelete);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-950/60 text-red-400 hover:text-red-300 transition-colors cursor-pointer text-left"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Flag</span>
          </button>
        </div>
      )}

      {/* Edit Flag Dialog (Requirement 5: set duration, point/range, start/end, spanning pictures & videos) */}
      {editingFlag && (
        <div
          className="fixed inset-0 z-[100110] flex items-center justify-center bg-black/80 p-4 animate-in fade-in"
          onClick={() => setEditingFlag(null)}
        >
          <div
            className="w-full max-w-lg bg-zinc-900 border border-zinc-700 rounded-2xl p-5 shadow-[0_20px_60px_rgba(0,0,0,0.9)] flex flex-col gap-4 text-white max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-emerald-400" />
                <span>Edit Flag & Range Settings</span>
              </h3>
              <button
                onClick={() => setEditingFlag(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Title */}
            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-zinc-300">Flag Name:</label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* Category */}
            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-zinc-300">Category:</label>
              <select
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Flag Type Toggle: Point Flag (3s) vs Custom Range */}
            <div className="flex flex-col gap-1.5 bg-zinc-950/80 border border-zinc-800 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-zinc-200">Flag Type & Duration:</label>
                <div className="flex items-center gap-1 bg-zinc-900 rounded-lg p-0.5 border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      setEditIsPoint(true);
                      setEditDurationSec(3.0);
                      setEditEndMs(editStartMs + 3000);
                    }}
                    className={`px-2 py-1 rounded text-xs font-bold transition-all cursor-pointer ${
                      editIsPoint
                        ? 'bg-emerald-500 text-black shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Point (3s)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditIsPoint(false);
                      if (editDurationSec === 3.0) {
                        setEditDurationSec(10.0);
                        setEditEndMs(editStartMs + 10000);
                      }
                    }}
                    className={`px-2 py-1 rounded text-xs font-bold transition-all cursor-pointer ${
                      !editIsPoint
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Range
                  </button>
                </div>
              </div>

              {/* Duration Input in seconds */}
              <div className="flex items-center justify-between gap-3 pt-2">
                <span className="text-xs text-zinc-400">Duration (seconds):</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="86400"
                    value={editDurationSec}
                    onChange={(e) => {
                      const val = Math.max(0.1, parseFloat(e.target.value) || 0.1);
                      const maxAllowedEndMs =
                        editingFlag?.maxExtendableMs ||
                        (editingFlag ? editingFlag.startMs + (editingFlag.duration || 3) * 1000 + 5 * 60 * 1000 : Infinity);
                      let targetEnd = editStartMs + Math.round(val * 1000);
                      let finalVal = val;
                      if (targetEnd > maxAllowedEndMs) {
                        targetEnd = maxAllowedEndMs;
                        finalVal = Math.max(0.1, parseFloat(((targetEnd - editStartMs) / 1000).toFixed(2)));
                        setEditLimitWarning(
                          "Cannot extend flag beyond 5 minutes into future footage (future video data is saved up to 5 minutes). Please open the entire album manually to extend further or recreate the flag."
                        );
                      } else {
                        setEditLimitWarning(null);
                      }
                      setEditDurationSec(finalVal);
                      setEditEndMs(targetEnd);
                      if (finalVal !== 3.0) {
                        setEditIsPoint(false);
                      }
                    }}
                    className="w-24 bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs text-white text-right font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <span className="text-xs text-zinc-500 font-mono">sec</span>
                </div>
              </div>
            </div>

            {/* Start Time & End Time adjustments */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-zinc-950/80 border border-zinc-800 rounded-xl p-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Start Time:</span>
                </label>
                <div className="text-[11px] font-mono text-zinc-400 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5">
                  {new Date(editStartMs).toLocaleString()}
                </div>
                <div className="flex items-center gap-1 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const newStart = editStartMs - 1000;
                      setEditStartMs(newStart);
                      setEditEndMs(newStart + Math.round(editDurationSec * 1000));
                    }}
                    className="flex-1 px-1.5 py-1 bg-zinc-850 hover:bg-zinc-800 rounded text-[10px] text-zinc-300 font-mono border border-zinc-750 cursor-pointer text-center"
                  >
                    -1s
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const newStart = editStartMs + 1000;
                      setEditStartMs(newStart);
                      setEditEndMs(newStart + Math.round(editDurationSec * 1000));
                    }}
                    className="flex-1 px-1.5 py-1 bg-zinc-850 hover:bg-zinc-800 rounded text-[10px] text-zinc-300 font-mono border border-zinc-750 cursor-pointer text-center"
                  >
                    +1s
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-zinc-500" />
                  <span>End Time:</span>
                </label>
                <div className="text-[11px] font-mono text-zinc-400 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5">
                  {new Date(editEndMs).toLocaleString()}
                </div>
                <div className="flex items-center gap-1 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const newEnd = Math.max(editStartMs + 100, editEndMs - 1000);
                      setEditEndMs(newEnd);
                      const dur = (newEnd - editStartMs) / 1000;
                      setEditDurationSec(parseFloat(dur.toFixed(2)));
                      if (dur !== 3.0) setEditIsPoint(false);
                      setEditLimitWarning(null);
                    }}
                    className="flex-1 px-1.5 py-1 bg-zinc-850 hover:bg-zinc-800 rounded text-[10px] text-zinc-300 font-mono border border-zinc-750 cursor-pointer text-center"
                  >
                    -1s
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const maxAllowedEndMs =
                        editingFlag?.maxExtendableMs ||
                        (editingFlag ? editingFlag.startMs + (editingFlag.duration || 3) * 1000 + 5 * 60 * 1000 : Infinity);
                      let newEnd = editEndMs + 1000;
                      if (newEnd > maxAllowedEndMs) {
                        newEnd = maxAllowedEndMs;
                        setEditLimitWarning(
                          "Cannot extend flag beyond 5 minutes into future footage (future video data is saved up to 5 minutes). Please open the entire album manually to extend further or recreate the flag."
                        );
                      } else {
                        setEditLimitWarning(null);
                      }
                      setEditEndMs(newEnd);
                      const dur = (newEnd - editStartMs) / 1000;
                      setEditDurationSec(parseFloat(dur.toFixed(2)));
                      if (dur !== 3.0) setEditIsPoint(false);
                    }}
                    className="flex-1 px-1.5 py-1 bg-zinc-850 hover:bg-zinc-800 rounded text-[10px] text-zinc-300 font-mono border border-zinc-750 cursor-pointer text-center"
                  >
                    +1s
                  </button>
                </div>
              </div>
            </div>

            {/* 5-Minute Extension Guardrail Warning Banner */}
            {editLimitWarning && (
              <div className="p-3 rounded-xl bg-amber-950/80 border border-amber-500/70 text-amber-200 text-xs flex items-start gap-2 shadow-lg animate-in fade-in duration-150">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed font-sans">{editLimitWarning}</span>
              </div>
            )}

            {/* Spanning Media Inspection Preview (Requirement 5) */}
            <div className="flex flex-col gap-1.5 bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 text-xs">
              <div className="flex items-center justify-between text-zinc-300">
                <span className="font-semibold flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-blue-400" />
                  <span>Spanned Playback Media:</span>
                </span>
                <span className="font-mono text-emerald-400 font-bold">
                  {editSpannedMedia.length} file{editSpannedMedia.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-1 pr-1 font-mono text-[11px] text-zinc-400">
                {editSpannedMedia.length === 0 ? (
                  <p className="text-zinc-500 italic">No media items span this time range in the album.</p>
                ) : (
                  editSpannedMedia.map((m, idx) => (
                    <div key={m.id || idx} className="flex items-center justify-between gap-2 p-1 rounded bg-zinc-900 border border-zinc-800">
                      <div className="flex items-center gap-1.5 truncate">
                        {m.isPhoto ? (
                          <ImageIcon className="w-3 h-3 text-pink-400 shrink-0" />
                        ) : (
                          <Film className="w-3 h-3 text-blue-400 shrink-0" />
                        )}
                        <span className="truncate text-zinc-200">{m.name}</span>
                      </div>
                      <span className="text-[10px] text-zinc-500 shrink-0">
                        {m.duration ? `${m.duration.toFixed(1)}s` : ''}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Notes */}
            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-zinc-300">Notes:</label>
              <textarea
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                rows={2}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setEditingFlag(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-black cursor-pointer shadow-sm"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (Requirement 9: big window, auto scroll up/down, undo support) */}
      <DeleteConfirmModal
        isOpen={deleteModalState.isOpen}
        title={deleteModalState.customTitle}
        itemType="flag"
        items={deleteModalState.items.map(
          (f): DeleteItemPreview => ({
            id: f.id,
            title: f.title,
            category: f.category,
            dateStr: formatDateStr(f.startMs),
            timeStr: `${formatTimeStr(f.startMs)}${!f.isPoint ? ` → ${formatTimeStr(f.endMs)}` : ''}`,
            duration: f.duration,
            isPoint: f.isPoint,
            notes: f.notes,
            fileCount: f.mediaFiles?.length || 0,
          })
        )}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteModalState({ isOpen: false, items: [] })}
      />

      {/* Undelete Modal (Requirement 9: recover all or selected items, 255 history) */}
      <UndeleteModal<SavedFlag>
        isOpen={isUndeleteModalOpen}
        onClose={() => setIsUndeleteModalOpen(false)}
        domain="flag"
        history={undeleteHistory}
        onRecoverAll={handleRecoverAll}
        onRecoverSelected={handleRecoverSelected}
        onUndoLast={handleUndoLast}
      />
    </div>
  );
}
