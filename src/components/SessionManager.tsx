import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Virtuoso } from 'react-virtuoso';
import { SessionsPhotosIcon } from './SessionsPhotosIcon';
import {
  Activity,
  Star,
  Search,
  Filter,
  Clock,
  HardDrive,
  FolderOpen,
  Calendar,
  Play,
  List as ListIcon,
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
  ChevronUp,
  SlidersHorizontal,
  Pin,
  RotateCcw,
} from 'lucide-react';
import { VideoFile } from '../types';
import { useAppVersion } from '../config/version';
import {
  formatBytes,
  formatDuration,
  formatWindowsPath,
  formatFolderDisplay,
  getStartOfDay,
  getEndOfDay,
  safeLocalStorage,
} from '../utils';
import {
  recordSessionDelete,
  getSessionDeleteHistory,
  removeSessionDeleteRecord,
  removeItemsFromSessionDeleteRecord,
  DeleteRecord,
} from '../undeleteUtils';
import DeleteConfirmModal, { DeleteItemPreview } from './DeleteConfirmModal';
import UndeleteModal from './UndeleteModal';

export interface FavoriteSession {
  id: string;
  sessionKey: string;
  title: string;
  category: string;
  notes?: string;
  startMs: number;
  endMs: number;
  duration: number;
  size: number;
  clipCount: number;
  createdAt: number;
  folderPath?: string;
}

export const DEFAULT_SESSION_CATEGORIES = [
  'Vacation',
  'Car DVR',
  'Baby',
  'Road Trip',
  'Commute',
  'Family',
  'Events',
  'Scenic Drive',
  'Security',
  'Work',
  'Accident / Incident',
  'Daily Drive',
];

interface SessionManagerProps {
  videos: VideoFile[];
  onSelectRange: (start: number, end: number, targetView?: 'player' | 'list') => void;
  onClose?: () => void;
  timeFormat?: '12h' | '24h';
  isPinned?: boolean;
  onTogglePin?: () => void;
  /** Opens with the Favorites filter on. */
  initialFavoritesOnly?: boolean;
  activeAlbum?: any;
  allAlbums?: any[];
}

export default function SessionManager({
  videos,
  onSelectRange,
  onClose,
  timeFormat = '12h',
  isPinned = false,
  onTogglePin,
  initialFavoritesOnly = false,
  activeAlbum,
  allAlbums = [],
}: SessionManagerProps) {
  const { displayVersion: appDisplayVersion } = useAppVersion();
  // Delete confirm modal state
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    items: FavoriteSession[];
    customTitle?: string;
  }>({ isOpen: false, items: [] });

  // Undelete modal state
  const [isUndeleteModalOpen, setIsUndeleteModalOpen] = useState(false);
  const [undeleteHistory, setUndeleteHistory] = useState<DeleteRecord<FavoriteSession>[]>(() => getSessionDeleteHistory());

  useEffect(() => {
    const handleUndeleteUpdate = () => {
      setUndeleteHistory(getSessionDeleteHistory());
    };
    window.addEventListener('stitch-sessions-undelete-updated' as any, handleUndeleteUpdate);
    return () => window.removeEventListener('stitch-sessions-undelete-updated' as any, handleUndeleteUpdate);
  }, []);

  // Load favorite sessions from localStorage
  const [favorites, setFavorites] = useState<FavoriteSession[]>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_dvr_favorite_sessions');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Another window may show this list too (Sessions and Favorites can both be undocked)
  useEffect(() => {
    const onUpdated = (e: Event) => {
      const favs = (e as CustomEvent<FavoriteSession[]>).detail;
      if (Array.isArray(favs)) setFavorites(favs);
    };
    window.addEventListener('stitch-favorites-updated', onUpdated);
    return () => window.removeEventListener('stitch-favorites-updated', onUpdated);
  }, []);

  // Save favorites to localStorage
  const saveFavorites = (favs: FavoriteSession[]) => {
    setFavorites(favs);
    safeLocalStorage.setItem('stitch_dvr_favorite_sessions', JSON.stringify(favs));
    window.dispatchEvent(new CustomEvent('stitch-favorites-updated', { detail: favs }));
  };

  // Categories state
  const [categories, setCategories] = useState<string[]>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_dvr_session_categories');
      if (saved) {
        const parsed = JSON.parse(saved);
        return Array.from(new Set([...DEFAULT_SESSION_CATEGORIES, ...parsed]));
      }
    } catch {}
    return DEFAULT_SESSION_CATEGORIES;
  });

  // MRU categories (max 20)
  const [mruCategories, setMruCategories] = useState<string[]>(() => {
    try {
      const saved = safeLocalStorage.getItem('stitch_dvr_mru_session_categories');
      if (saved) return JSON.parse(saved);
    } catch {}
    return DEFAULT_SESSION_CATEGORIES.slice(0, 10);
  });

  // Filters and search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [filterMode, setFilterMode] = useState<'all' | 'favorites'>(
    initialFavoritesOnly ? 'favorites' : 'all',
  );
  const [selectedAlbumFilter, setSelectedAlbumFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<string>('time-desc');
  const [showAddCategoryInput, setShowAddCategoryInput] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  // Category layout row state & import status
  const [categoryRows, setCategoryRows] = useState<number>(() => {
    const saved = safeLocalStorage.getItem('stitch_dvr_session_cat_rows');
    return saved ? Math.max(1, Math.min(10, parseInt(saved, 10))) : 3;
  });
  const [isAutoCategoryHeight, setIsAutoCategoryHeight] = useState<boolean>(() => {
    return safeLocalStorage.getItem('stitch_dvr_session_cat_auto_height') !== 'false';
  });
  const [importStatusMessage, setImportStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddCategory = () => {
    if (!newCatName.trim()) return;
    const trimmed = newCatName.trim();
    if (!categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      const updated = [...categories, trimmed];
      setCategories(updated);
      safeLocalStorage.setItem('stitch_dvr_session_categories', JSON.stringify(updated));
    }
    setSelectedCategory(trimmed);
    setNewCatName('');
    setShowAddCategoryInput(false);
  };

  // Categories sorted alphabetically A to Z like a book
  const sortedCategories = useMemo(() => {
    return [...categories].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [categories]);

  // Modal state for adding/editing a favorite
  const [editingSession, setEditingSession] = useState<{
    sessionKey: string;
    startMs: number;
    endMs: number;
    duration: number;
    size: number;
    clipCount: number;
    initialTitle: string;
    existingFavorite?: FavoriteSession;
  } | null>(null);

  const [modalTitle, setModalTitle] = useState('');
  const [modalCategory, setModalCategory] = useState('');
  const [modalNotes, setModalNotes] = useState('');
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);

  // Helper to format timestamps according to 12h/24h
  const formatTimeStr = (ts: number) => {
    const d = new Date(ts);
    if (timeFormat === '24h') {
      return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
    }
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  };

  const formatDateStr = (ts: number) => {
    const d = new Date(ts);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  // Compute continuous sessions from active dataset (gaps > 20 min)
  const detectedSessions = useMemo(() => {
    const chronological = [...videos].sort((a, b) => a.startTime - b.startTime);
    if (chronological.length === 0) return [];

    const list: Array<{
      key: string;
      title: string;
      startMs: number;
      endMs: number;
      size: number;
      duration: number;
      count: number;
      videos: VideoFile[];
    }> = [];

    let cur: VideoFile[] = [];
    for (let i = 0; i < chronological.length; i++) {
      const v = chronological[i];
      if (cur.length === 0) {
        cur.push(v);
      } else {
        const prev = cur[cur.length - 1];
        const prevEnd = prev.startTime + (prev.duration ? prev.duration * 1000 : 2000);
        if (v.startTime - prevEnd <= 20 * 60 * 1000) {
          cur.push(v);
        } else {
          const startMs = cur[0].startTime;
          const last = cur[cur.length - 1];
          const endMs = Math.max(startMs + 1000, last.startTime + (last.duration ? last.duration * 1000 : 2000));
          const size = cur.reduce((sum, item) => sum + item.size, 0);
          const duration = cur.reduce((sum, item) => sum + item.duration, 0);
          const num = list.length + 1;
          const sDate = formatDateStr(startMs);
          const sTime = formatTimeStr(startMs);
          const eTime = formatTimeStr(endMs);
          list.push({
            key: `session-${num}`,
            title: `Session #${num}: ${sDate} (${sTime} - ${eTime})`,
            startMs,
            endMs,
            size,
            duration,
            count: cur.length,
            videos: cur,
          });
          cur = [v];
        }
      }
    }
    if (cur.length > 0) {
      const startMs = cur[0].startTime;
      const last = cur[cur.length - 1];
      const endMs = Math.max(startMs + 1000, last.startTime + (last.duration ? last.duration * 1000 : 2000));
      const size = cur.reduce((sum, item) => sum + item.size, 0);
      const duration = cur.reduce((sum, item) => sum + item.duration, 0);
      const num = list.length + 1;
      const sDate = formatDateStr(startMs);
      const sTime = formatTimeStr(startMs);
      const eTime = formatTimeStr(endMs);
      list.push({
        key: `session-${num}`,
        title: `Session #${num}: ${sDate} (${sTime} - ${eTime})`,
        startMs,
        endMs,
        size,
        duration,
        count: cur.length,
        videos: cur,
      });
    }

    return list.reverse();
  }, [videos, timeFormat]);

  // Combine detected sessions with favorite sessions
  const unifiedSessions = useMemo(() => {
    const favMap = new Map<string, FavoriteSession>();
    favorites.forEach((f) => {
      favMap.set(f.sessionKey, f);
      favMap.set(`${f.startMs}-${f.endMs}`, f);
    });

    const items = detectedSessions.map((ds) => {
      const matchedFav = favMap.get(ds.key) || favMap.get(`${ds.startMs}-${ds.endMs}`);
      return {
        key: ds.key,
        title: matchedFav ? matchedFav.title : ds.title,
        category: matchedFav?.category,
        notes: matchedFav?.notes,
        isFavorite: !!matchedFav,
        favoriteId: matchedFav?.id,
        startMs: ds.startMs,
        endMs: ds.endMs,
        size: ds.size,
        duration: ds.duration,
        clipCount: ds.count,
        videos: ds.videos,
      };
    });

    // Also include any standalone favorites whose videos might be outside current slice
    favorites.forEach((fav) => {
      const alreadyIncluded = items.some(
        (it) => it.key === fav.sessionKey || (it.startMs === fav.startMs && it.endMs === fav.endMs)
      );
      if (!alreadyIncluded) {
        items.push({
          key: fav.sessionKey,
          title: fav.title,
          category: fav.category,
          notes: fav.notes,
          isFavorite: true,
          favoriteId: fav.id,
          startMs: fav.startMs,
          endMs: fav.endMs,
          size: fav.size,
          duration: fav.duration,
          clipCount: fav.clipCount,
          videos: [],
        });
      }
    });

    return items;
  }, [detectedSessions, favorites]);

  // Precompute category counts in O(S)
  const categoryCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < unifiedSessions.length; i++) {
      const cat = unifiedSessions[i].category?.toLowerCase();
      if (cat) map.set(cat, (map.get(cat) || 0) + 1);
    }
    return map;
  }, [unifiedSessions]);

  // Precompute Set<videoId> per album so albumOptions & filters are O(1) per video check
  const albumVideoIdSets = useMemo(() => {
    const map = new Map<string, Set<string>>();
    if (!allAlbums) return map;
    for (const alb of allAlbums) {
      if (alb.videoIds && alb.videoIds.length > 0) {
        map.set(alb.id, new Set(alb.videoIds));
      }
    }
    return map;
  }, [allAlbums]);

  // Compute Album Filter Options
  const albumOptions = useMemo(() => {
    if (!allAlbums || allAlbums.length === 0) return [];
    return allAlbums.map((alb) => {
      const idSet = albumVideoIdSets.get(alb.id);
      const count = unifiedSessions.filter((s) => {
        if (!s.videos || s.videos.length === 0) return false;
        return s.videos.some((v) => {
          if (idSet && idSet.has(v.id)) return true;
          if (alb.folderPath && v.fullPath && v.fullPath.startsWith(alb.folderPath)) return true;
          return false;
        });
      }).length;
      return { id: alb.id, name: alb.name, count };
    });
  }, [allAlbums, albumVideoIdSets, unifiedSessions]);

  // Filtered & Sorted Sessions
  const filteredSessions = useMemo(() => {
    const selectedAlb =
      selectedAlbumFilter !== 'all' ? allAlbums?.find((a) => a.id === selectedAlbumFilter) : null;
    const selectedAlbSet = selectedAlb ? albumVideoIdSets.get(selectedAlb.id) : undefined;
    const q = searchQuery.trim().toLowerCase();

    return unifiedSessions
      .filter((s) => {
        if (filterMode === 'favorites' && !s.isFavorite) return false;
        if (selectedCategory !== 'all' && s.category !== selectedCategory) return false;
        if (selectedAlb) {
          const hasAlbVideo = s.videos?.some((v) => {
            if (selectedAlbSet && selectedAlbSet.has(v.id)) return true;
            if (selectedAlb.folderPath && v.fullPath && v.fullPath.startsWith(selectedAlb.folderPath)) return true;
            return false;
          });
          if (!hasAlbVideo) return false;
        }
        if (q !== '') {
          const matchTitle = s.title.toLowerCase().includes(q);
          const matchCat = s.category ? s.category.toLowerCase().includes(q) : false;
          const matchNotes = s.notes ? s.notes.toLowerCase().includes(q) : false;
          return matchTitle || matchCat || matchNotes;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'time-desc' || sortBy === 'date-desc') return b.startMs - a.startMs;
        if (sortBy === 'time-asc' || sortBy === 'date-asc') return a.startMs - b.startMs;
        if (sortBy === 'duration-desc') return b.duration - a.duration;
        if (sortBy === 'duration-asc') return a.duration - b.duration;
        if (sortBy === 'title-asc') return a.title.localeCompare(b.title);
        if (sortBy === 'size-desc') return b.size - a.size;
        return 0;
      });
  }, [unifiedSessions, filterMode, selectedCategory, selectedAlbumFilter, allAlbums, albumVideoIdSets, searchQuery, sortBy]);

  // Open Favorite modal
  const handleOpenFavoriteModal = (session: {
    key: string;
    title: string;
    category?: string;
    notes?: string;
    isFavorite: boolean;
    favoriteId?: string;
    startMs: number;
    endMs: number;
    size: number;
    duration: number;
    clipCount: number;
  }) => {
    const existing = favorites.find(
      (f) => f.sessionKey === session.key || (f.startMs === session.startMs && f.endMs === session.endMs)
    );

    const lastCategory = safeLocalStorage.getItem('stitch_dvr_last_session_category') || 'Car DVR';

    setEditingSession({
      sessionKey: session.key,
      startMs: session.startMs,
      endMs: session.endMs,
      duration: session.duration,
      size: session.size,
      clipCount: session.clipCount,
      initialTitle: session.title,
      existingFavorite: existing,
    });

    setModalTitle(existing ? existing.title : session.title);
    setModalCategory(existing ? existing.category : lastCategory);
    setModalNotes(existing?.notes || '');
    setShowCustomInput(false);
    setCustomCategoryInput('');
  };

  // Save Favorite
  const handleSaveFavorite = () => {
    if (!editingSession) return;
    const cat = modalCategory.trim() || 'General';

    // Update MRU categories
    const nextMru = [cat, ...mruCategories.filter((c) => c !== cat)].slice(0, 20);
    setMruCategories(nextMru);
    safeLocalStorage.setItem('stitch_dvr_mru_session_categories', JSON.stringify(nextMru));

    // Update all categories
    if (!categories.includes(cat)) {
      const nextCats = [...categories, cat];
      setCategories(nextCats);
      safeLocalStorage.setItem('stitch_dvr_session_categories', JSON.stringify(nextCats));
    }

    // Save last used category for future defaults
    safeLocalStorage.setItem('stitch_dvr_last_session_category', cat);

    let updated: FavoriteSession[];
    if (editingSession.existingFavorite) {
      updated = favorites.map((f) =>
        f.id === editingSession.existingFavorite!.id
          ? {
              ...f,
              title: modalTitle.trim() || editingSession.initialTitle,
              category: cat,
              notes: modalNotes.trim(),
            }
          : f
      );
    } else {
      const newFav: FavoriteSession = {
        id: `fav-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        sessionKey: editingSession.sessionKey,
        title: modalTitle.trim() || editingSession.initialTitle,
        category: cat,
        notes: modalNotes.trim(),
        startMs: editingSession.startMs,
        endMs: editingSession.endMs,
        duration: editingSession.duration,
        size: editingSession.size,
        clipCount: editingSession.clipCount,
        createdAt: Date.now(),
      };
      updated = [newFav, ...favorites];
    }

    saveFavorites(updated);
    setEditingSession(null);
  };

  // Delete favorite session with confirm popup and 255 undo history
  const promptRemoveFavorite = (favId: string) => {
    const target = favorites.find((f) => f.id === favId);
    if (!target) return;
    setDeleteModalState({
      isOpen: true,
      items: [target],
      customTitle: `Delete Favorite Session: "${target.title}"?`,
    });
  };

  const handleConfirmDeleteFavorite = () => {
    const itemsToDelete = deleteModalState.items;
    if (itemsToDelete.length === 0) return;

    recordSessionDelete(itemsToDelete, deleteModalState.customTitle);

    const idsToDelete = new Set(itemsToDelete.map((f) => f.id));
    const next = favorites.filter((f) => !idsToDelete.has(f.id));
    saveFavorites(next);

    setDeleteModalState({ isOpen: false, items: [] });
    setImportStatusMessage(`Deleted "${itemsToDelete[0].title}". You can Undo anytime.`);
    setTimeout(() => setImportStatusMessage(null), 3500);
  };

  // Undelete handlers for sessions (255 history)
  const handleRecoverAllSessions = (record: DeleteRecord<FavoriteSession>) => {
    const existingIds = new Set(favorites.map((f) => f.id));
    const toRestore = record.items.filter((item) => !existingIds.has(item.id));
    const next = [...toRestore, ...favorites];
    saveFavorites(next);
    removeSessionDeleteRecord(record.id);
    setImportStatusMessage(`Restored ${toRestore.length} session(s) from "${record.title}".`);
    setTimeout(() => setImportStatusMessage(null), 3500);
  };

  const handleRecoverSelectedSessions = (record: DeleteRecord<FavoriteSession>, selectedIds: Set<string>) => {
    const existingIds = new Set(favorites.map((f) => f.id));
    const toRestore = record.items.filter((item) => selectedIds.has(item.id) && !existingIds.has(item.id));
    const next = [...toRestore, ...favorites];
    saveFavorites(next);
    removeItemsFromSessionDeleteRecord(record.id, selectedIds);
    setImportStatusMessage(`Restored ${toRestore.length} selected session(s).`);
    setTimeout(() => setImportStatusMessage(null), 3500);
  };

  const handleUndoLastSession = () => {
    const history = getSessionDeleteHistory();
    if (history.length === 0) {
      setImportStatusMessage('No session delete history to undo.');
      setTimeout(() => setImportStatusMessage(null), 3000);
      return;
    }
    handleRecoverAllSessions(history[0]);
  };

  // Export Favorites JSON
  const handleExportFavorites = () => {
    const data = {
      app: 'StitchDVR',
      version: appDisplayVersion,
      exportTime: new Date().toISOString(),
      favoriteSessions: favorites,
      categories,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stitch-favorite-sessions-${appDisplayVersion}-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Import Favorites JSON
  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);

        let importedList: any[] = [];
        let importedCategories: string[] = [];

        if (Array.isArray(parsed)) {
          importedList = parsed;
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.favoriteSessions)) {
            importedList = parsed.favoriteSessions;
          } else if (Array.isArray(parsed.favorites)) {
            importedList = parsed.favorites;
          }
          if (Array.isArray(parsed.categories)) {
            importedCategories = parsed.categories.filter((c: any) => typeof c === 'string');
          }
        }

        if (importedList.length === 0 && importedCategories.length === 0) {
          setImportStatusMessage('No valid favourites found in selected JSON file.');
          setTimeout(() => setImportStatusMessage(null), 4000);
          return;
        }

        const existingKeys = new Set(
          favorites.map((f) => f.sessionKey || f.id || `${f.startMs}-${f.endMs}`)
        );

        const newlyAdded: FavoriteSession[] = [];
        const discoveredCategories = new Set<string>([...categories, ...importedCategories]);

        for (const item of importedList) {
          if (!item || typeof item !== 'object') continue;
          const key = item.sessionKey || item.id || `${item.startMs}-${item.endMs}`;
          if (!key) continue;

          if (item.category && typeof item.category === 'string') {
            discoveredCategories.add(item.category.trim());
          }

          if (!existingKeys.has(key)) {
            existingKeys.add(key);
            newlyAdded.push({
              id: item.id || `fav-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
              sessionKey: item.sessionKey || key,
              title: item.title || `Session (${new Date(item.startMs || Date.now()).toLocaleDateString()})`,
              category: item.category || 'General',
              notes: item.notes || '',
              startMs: item.startMs || 0,
              endMs: item.endMs || (item.startMs ? item.startMs + 1000 : 1000),
              duration: item.duration || 0,
              size: item.size || 0,
              clipCount: item.clipCount || 1,
              createdAt: item.createdAt || Date.now(),
              folderPath: item.folderPath,
            });
          }
        }

        const mergedFavorites = [...newlyAdded, ...favorites];
        saveFavorites(mergedFavorites);

        const mergedCategories = Array.from(discoveredCategories).filter(Boolean);
        setCategories(mergedCategories);
        safeLocalStorage.setItem('stitch_dvr_session_categories', JSON.stringify(mergedCategories));

        setImportStatusMessage(
          `Imported ${newlyAdded.length} new favourite(s) (${mergedFavorites.length} total)`
        );
        setTimeout(() => setImportStatusMessage(null), 4500);
      } catch (err) {
        setImportStatusMessage('Failed to parse JSON file. Please check file format.');
        setTimeout(() => setImportStatusMessage(null), 4000);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col h-full bg-zinc-950 text-zinc-100 overflow-hidden select-none">
      {/* Top Header Drawer Bar (Unified with FlagManager) */}
      <div data-font-group="modal_headers" className="px-4 py-3 bg-zinc-900/90 border-b border-zinc-800 flex items-center justify-between shrink-0 gap-3 font-group-hover-highlight">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.3)] shrink-0">
            <SessionsPhotosIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <h2 className="text-sm font-bold text-white tracking-wide shrink-0 whitespace-nowrap" title="Continuous Session Manager">
                Session Manager
              </h2>
              {/* Total Sessions in Green Box */}
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-emerald-950 text-emerald-200 border-emerald-500 ring-1 ring-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.35)]'
                    : 'bg-emerald-950/80 text-emerald-300 border-emerald-800 hover:bg-emerald-900/90 hover:text-emerald-100'
                }`}
                title="View All Sessions"
              >
                {detectedSessions.length} Total Sessions
              </button>
              {/* Favourites in Green Box */}
              <button
                type="button"
                onClick={() => setFilterMode(filterMode === 'favorites' ? 'all' : 'favorites')}
                className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 transition-all cursor-pointer flex items-center gap-1 ${
                  filterMode === 'favorites'
                    ? 'bg-emerald-950 text-emerald-200 border-emerald-500 ring-1 ring-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.4)]'
                    : 'bg-emerald-950/80 text-emerald-300 border-emerald-800 hover:bg-emerald-900/90 hover:text-emerald-100'
                }`}
                title="Filter by Favourites"
              >
                <Star className={`w-3 h-3 ${filterMode === 'favorites' ? 'text-amber-400 fill-amber-400' : 'text-emerald-400 fill-emerald-400/40'}`} />
                <span>{favorites.length} {favorites.length === 1 ? 'Favourite' : 'Favourites'}</span>
              </button>
            </div>
            <p className="text-xs text-zinc-400 leading-normal mt-0.5 break-words">
              Continuous recording trips & custom tagged favourite sessions
            </p>
          </div>
        </div>

        {/* Global Toolbar buttons matching FlagManager layout */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {/* Undo Delete Button */}
          <button
            type="button"
            onClick={() => setIsUndeleteModalOpen(true)}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-amber-400 hover:text-amber-300 border border-zinc-700 transition-colors flex items-center gap-1 text-xs cursor-pointer active:scale-95"
            title="Undo / Undelete Deleted Sessions"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px]">Undo</span>
          </button>

          {/* Export Button */}
          <button
            type="button"
            onClick={handleExportFavorites}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700 transition-colors flex items-center gap-1 text-xs cursor-pointer active:scale-95"
            title={`Export Favourites JSON (${appDisplayVersion})`}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px]">Export</span>
          </button>

          {/* Import Button */}
          <label
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700 transition-colors flex items-center gap-1 text-xs cursor-pointer active:scale-95"
            title="Import Favourites JSON"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px]">Import</span>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImportFile}
              accept=".json,application/json,text/plain"
              className="hidden"
            />
          </label>

          {/* Close & PIN Action Column */}
          <div className="flex flex-col items-center gap-1 ml-1 shrink-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Close Session Manager"
              >
                <X className="w-4 h-4" />
              </button>
            )}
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

      {/* Import Status Toast Banner */}
      {importStatusMessage && (
        <div className="bg-emerald-950/90 border-b border-emerald-800/80 px-4 py-2 text-xs font-mono text-emerald-200 flex items-center justify-between animate-in fade-in shrink-0">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{importStatusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportStatusMessage(null)}
            className="text-emerald-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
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
                    safeLocalStorage.setItem('stitch_dvr_session_cat_rows', String(next));
                    safeLocalStorage.setItem('stitch_dvr_session_cat_auto_height', 'false');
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
                    safeLocalStorage.setItem('stitch_dvr_session_cat_rows', String(next));
                    safeLocalStorage.setItem('stitch_dvr_session_cat_auto_height', 'false');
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
                  safeLocalStorage.setItem('stitch_dvr_session_cat_auto_height', String(next));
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
          {/* All Categories Button at Top Left */}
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
            <span className="text-[10px] opacity-80 font-mono">({unifiedSessions.length})</span>
          </button>

          {/* Alphabetical A to Z Category Buttons */}
          {sortedCategories.map((cat) => {
            const count = categoryCountMap.get(cat.toLowerCase()) || 0;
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

      {/* Album Filter, Mode & Search Controls Bar (Unified with FlagManager) */}
      <div className="px-4 py-2.5 bg-zinc-950 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Album Selector Filter */}
        <div className="flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <select
            value={selectedAlbumFilter}
            onChange={(e) => setSelectedAlbumFilter(e.target.value)}
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs text-zinc-200 focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">All Albums ({unifiedSessions.length})</option>
            {albumOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.name} ({opt.count})
              </option>
            ))}
          </select>
        </div>

        {/* Search input with quick clear */}
        <div className="relative flex-1 min-w-[160px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Search sessions, notes..."
            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-7 py-1 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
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
            onChange={(e: any) => setSortBy(e.target.value)}
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-zinc-300 focus:outline-none focus:border-zinc-500 cursor-pointer"
          >
            <option value="time-desc">Timeline Date (Newest First)</option>
            <option value="time-asc">Timeline Date (Oldest First)</option>
            <option value="duration-desc">Duration (Longest)</option>
            <option value="duration-asc">Duration (Shortest)</option>
            <option value="title-asc">Title (A to Z)</option>
            <option value="size-desc">Largest Size</option>
          </select>
        </div>
      </div>

      {/* Session Cards List (Virtualized) */}
      <div data-font-group="sessions_panel" className="flex-1 min-h-0 font-group-hover-highlight">
        {filteredSessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 p-4 text-center text-zinc-500 font-mono space-y-2">
            <SessionsPhotosIcon className="w-8 h-8 opacity-40 text-zinc-600" />
            <p className="text-xs">No matching sessions found</p>
            {filterMode === 'favorites' && (
              <p className="text-[11px] text-zinc-600">
                Click the Star icon on any session to add it to your Favourites!
              </p>
            )}
          </div>
        ) : (
          <Virtuoso
            style={{ height: '100%', width: '100%' }}
            data={filteredSessions}
            overscan={300}
            computeItemKey={(_index, session) => session.key}
            itemContent={(_index, session) => (
              <div className="px-4 py-1.5">
                <div
                  className={`rounded-xl border p-3.5 transition-all group flex flex-col gap-2.5 ${
                    session.isFavorite
                      ? 'bg-zinc-900/90 border-amber-500/50 shadow-[0_0_15px_rgba(245,158,11,0.12)]'
                      : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    {/* Left: Title & Badges */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-white group-hover:text-blue-400 transition-colors">
                          {session.title}
                        </span>
                        {session.category && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-950 border border-emerald-700 text-emerald-300 font-semibold">
                            <Tag className="w-2.5 h-2.5" />
                            {session.category}
                          </span>
                        )}
                        {session.isFavorite && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-950 border border-amber-700 text-amber-300 font-semibold">
                            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                            Favourite
                          </span>
                        )}
                      </div>

                      {session.notes && (
                        <p className="text-xs text-zinc-400 font-mono mt-1 italic">
                          "{session.notes}"
                        </p>
                      )}
                    </div>

                    {/* Right: Favourite Star Button */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenFavoriteModal(session)}
                        className={`p-1.5 rounded-lg border transition-all cursor-pointer active:scale-90 flex items-center gap-1 text-xs font-mono ${
                          session.isFavorite
                            ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-bold hover:bg-amber-500/30'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-amber-300 hover:border-amber-500/50'
                        }`}
                        title={session.isFavorite ? 'Edit Favourite Title/Category' : 'Add to Favourites'}
                      >
                        <Star
                          className={`w-4 h-4 ${
                            session.isFavorite ? 'fill-amber-400 text-amber-400' : 'text-zinc-400'
                          }`}
                        />
                        <span>{session.isFavorite ? 'Edit' : 'Favourite'}</span>
                      </button>

                      {session.isFavorite && session.favoriteId && (
                        <button
                          type="button"
                          onClick={() => promptRemoveFavorite(session.favoriteId!)}
                          className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:bg-rose-950 hover:border-rose-700 text-zinc-500 hover:text-rose-300 transition-colors cursor-pointer"
                          title="Delete / Unfavourite session"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Stats Bar & Play Action */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80 text-xs font-mono">
                    <div className="flex items-center gap-3 text-zinc-400">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-blue-400" />
                        <span>
                          {formatDateStr(session.startMs)} ({formatTimeStr(session.startMs)} - {formatTimeStr(session.endMs)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-zinc-500" />
                        <span>{formatDuration(session.duration)}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <HardDrive className="w-3.5 h-3.5 text-zinc-500" />
                        <span>{formatBytes(session.size)}</span>
                      </div>
                      <span className="text-zinc-500">({session.clipCount} clips)</span>
                    </div>

                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => {
                          window.dispatchEvent(
                            new CustomEvent('stitch-filter-origin-changed', {
                              detail: { origin: 'session' },
                            })
                          );
                          onSelectRange(session.startMs, session.endMs, 'player');
                        }}
                        className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs transition-colors cursor-pointer shadow-sm active:scale-95"
                        title="Play Session in Player Timeline"
                      >
                        <Play className="w-3.5 h-3.5 fill-white" />
                        <span>Play Timeline</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          window.dispatchEvent(
                            new CustomEvent('stitch-filter-origin-changed', {
                              detail: { origin: 'session' },
                            })
                          );
                          onSelectRange(session.startMs, session.endMs, 'list');
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-xs transition-colors cursor-pointer"
                        title="View Clips in Folders View"
                      >
                        <ListIcon className="w-3 h-3" />
                        <span>Folders</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          />
        )}
      </div>

      {/* Favourite Configuration Modal */}
      {editingSession && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-750 rounded-2xl p-5 max-w-lg w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                <h3 className="text-sm font-bold text-white">
                  {editingSession.existingFavorite ? 'Edit Favourite Session' : 'Favourite This Session'}
                </h3>
              </div>
              <button
                onClick={() => setEditingSession(null)}
                className="text-zinc-500 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Title Input */}
            <div className="space-y-1">
              <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
                Session Title
              </label>
              <input
                type="text"
                value={modalTitle}
                onChange={(e) => setModalTitle(e.target.value)}
                placeholder="e.g., Trip to Yosemite / Incident at Main St"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
              />
            </div>

            {/* Category Selection */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
                  Category (Quick Select or Choose)
                </label>
                <button
                  type="button"
                  onClick={() => setShowCustomInput(!showCustomInput)}
                  className="text-[11px] font-mono text-blue-400 hover:text-blue-300 flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Custom Category</span>
                </button>
              </div>

              {/* Custom Category Input */}
              {showCustomInput && (
                <div className="flex items-center gap-2 bg-zinc-950 p-2 rounded-lg border border-zinc-800">
                  <input
                    type="text"
                    value={customCategoryInput}
                    onChange={(e) => setCustomCategoryInput(e.target.value)}
                    placeholder="Enter new custom category name..."
                    className="flex-1 bg-transparent text-xs text-white placeholder-zinc-500 focus:outline-none font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customCategoryInput.trim()) {
                        const newCat = customCategoryInput.trim();
                        if (!categories.includes(newCat)) {
                          setCategories([...categories, newCat]);
                        }
                        setModalCategory(newCat);
                        setCustomCategoryInput('');
                        setShowCustomInput(false);
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-mono font-medium"
                  >
                    Add & Select
                  </button>
                </div>
              )}

              {/* Quick Select Buttons (MRU top max 20) */}
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto no-scrollbar p-1 bg-zinc-950 rounded-lg border border-zinc-800">
                {mruCategories.slice(0, 20).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setModalCategory(cat)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono transition-all cursor-pointer border ${
                      modalCategory === cat
                        ? 'bg-amber-500 border-amber-400 text-black font-bold shadow-sm'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Alphabetical Category Dropdown */}
              <div className="space-y-1 pt-1">
                <label className="text-[10px] font-mono text-zinc-500 uppercase tracking-wider block">
                  Or select from alphabetical list:
                </label>
                <select
                  value={modalCategory}
                  onChange={(e) => setModalCategory(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-amber-500 font-mono cursor-pointer"
                >
                  {[...categories].sort().map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Notes Input */}
            <div className="space-y-1">
              <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider block">
                Notes (Optional)
              </label>
              <textarea
                value={modalNotes}
                onChange={(e) => setModalNotes(e.target.value)}
                placeholder="Add any tags or details for this session..."
                rows={2}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500 font-mono resize-none"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setEditingSession(null)}
                className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-mono cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveFavorite}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs font-mono cursor-pointer shadow-md active:scale-95"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Favourite</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal for Sessions */}
      <DeleteConfirmModal
        isOpen={deleteModalState.isOpen}
        title={deleteModalState.customTitle}
        itemType="session"
        items={deleteModalState.items.map(
          (s): DeleteItemPreview => ({
            id: s.id,
            title: s.title,
            category: s.category,
            dateStr: formatDateStr(s.startMs),
            timeStr: `${formatTimeStr(s.startMs)} - ${formatTimeStr(s.endMs)}`,
            duration: s.duration,
            notes: s.notes,
            fileCount: s.clipCount,
          })
        )}
        onConfirm={handleConfirmDeleteFavorite}
        onCancel={() => setDeleteModalState({ isOpen: false, items: [] })}
      />

      {/* Undelete Modal for Sessions */}
      <UndeleteModal<FavoriteSession>
        isOpen={isUndeleteModalOpen}
        onClose={() => setIsUndeleteModalOpen(false)}
        domain="session"
        history={undeleteHistory}
        onRecoverAll={handleRecoverAllSessions}
        onRecoverSelected={handleRecoverSelectedSessions}
        onUndoLast={handleUndoLastSession}
      />
    </div>
  );
}
