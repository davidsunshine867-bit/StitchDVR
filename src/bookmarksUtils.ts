import { safeLocalStorage } from "./utils";
import {
  normalizeContextPathForDisplay,
  normalizeContextPathKey,
} from "./contextMenuTypes";

export type BookmarkItemType = "drive" | "folder" | "file";
export type BookmarkMediaKind = "video" | "photo";

export type BookmarkCategoryAccent =
  | "blue"
  | "emerald"
  | "amber"
  | "indigo"
  | "rose"
  | "cyan"
  | "zinc";

export type BookmarkCategoryIconKey =
  | "bookmark"
  | "folder"
  | "star"
  | "video"
  | "tag"
  | "eye";

export interface BookmarkCategory {
  id: string;
  name: string;
  color: BookmarkCategoryAccent;
  icon?: BookmarkCategoryIconKey;
  isBuiltIn?: boolean;
}

export interface BookmarkItem {
  id: string;
  type: BookmarkItemType;
  mediaKind?: BookmarkMediaKind;
  path: string;
  name: string;
  label?: string;
  note?: string;
  category: string;
  albumId?: string | null;
  thumbnailDataUrl?: string;
  size?: number;
  duration?: number;
  startTime?: number;
  createdAt: number;
  updatedAt: number;
}

export const UNCATEGORIZED_BOOKMARK_CATEGORY: BookmarkCategory = {
  id: "Uncategorized",
  name: "Uncategorized",
  color: "zinc",
  icon: "bookmark",
  isBuiltIn: true,
};

export const DEFAULT_BOOKMARK_CATEGORIES: BookmarkCategory[] = [
  { id: "General", name: "General", color: "blue", icon: "bookmark", isBuiltIn: true },
  { id: "Projects", name: "Projects", color: "indigo", icon: "folder", isBuiltIn: true },
  {
    id: "Dashcam / Footage",
    name: "Dashcam / Footage",
    color: "cyan",
    icon: "video",
    isBuiltIn: true,
  },
  { id: "Reference", name: "Reference", color: "emerald", icon: "tag", isBuiltIn: true },
  { id: "To Review", name: "To Review", color: "amber", icon: "eye", isBuiltIn: true },
  { id: "Favorites", name: "Favorites", color: "rose", icon: "star", isBuiltIn: true },
];

export const BOOKMARK_ACCENT_STYLES: Record<
  BookmarkCategoryAccent,
  { badge: string; dot: string; chipActive: string }
> = {
  blue: {
    badge: "bg-blue-950/70 text-blue-300 border-blue-700/50",
    dot: "bg-blue-400",
    chipActive: "bg-blue-600/90 text-white border-blue-400",
  },
  emerald: {
    badge: "bg-emerald-950/70 text-emerald-300 border-emerald-700/50",
    dot: "bg-emerald-400",
    chipActive: "bg-emerald-600/90 text-white border-emerald-400",
  },
  amber: {
    badge: "bg-amber-950/70 text-amber-300 border-amber-700/50",
    dot: "bg-amber-400",
    chipActive: "bg-amber-500 text-black border-amber-400 font-semibold",
  },
  indigo: {
    badge: "bg-indigo-950/70 text-indigo-300 border-indigo-700/50",
    dot: "bg-indigo-400",
    chipActive: "bg-indigo-600/90 text-white border-indigo-400",
  },
  rose: {
    badge: "bg-rose-950/70 text-rose-300 border-rose-700/50",
    dot: "bg-rose-400",
    chipActive: "bg-rose-600/90 text-white border-rose-400",
  },
  cyan: {
    badge: "bg-cyan-950/70 text-cyan-300 border-cyan-700/50",
    dot: "bg-cyan-400",
    chipActive: "bg-cyan-600/90 text-white border-cyan-400",
  },
  zinc: {
    badge: "bg-zinc-900 text-zinc-300 border-zinc-700/60",
    dot: "bg-zinc-400",
    chipActive: "bg-zinc-700 text-white border-zinc-500",
  },
};

export const BOOKMARKS_UPDATED_EVENT = "stitch-bookmarks-updated";
const STORAGE_KEY_BOOKMARKS = "stitch_dvr_bookmarks_v1";
const STORAGE_KEY_BOOKMARK_CATEGORIES = "stitch_dvr_bookmark_categories_v1";

let cachedOfflineBookmarkPaths: Set<string> = new Set();

export const setCachedOfflineBookmarkPaths = (missingPaths: string[]): void => {
  cachedOfflineBookmarkPaths = new Set(missingPaths.map(normalizeContextPathKey));
};

export function getBookmarks(): BookmarkItem[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEY_BOOKMARKS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
  } catch (err) {
    console.error("Failed to load bookmarks:", err);
  }
  return [];
}

export function saveBookmarks(items: BookmarkItem[]): void {
  try {
    safeLocalStorage.setItem(STORAGE_KEY_BOOKMARKS, JSON.stringify(items));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(BOOKMARKS_UPDATED_EVENT, { detail: items }));
    }
  } catch (err) {
    console.error("Failed to persist bookmarks:", err);
  }
}

export function getBookmarkCategories(): BookmarkCategory[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEY_BOOKMARK_CATEGORIES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const merged = new Map<string, BookmarkCategory>();
        DEFAULT_BOOKMARK_CATEGORIES.forEach((c) => merged.set(c.name.toLowerCase(), c));
        parsed.forEach((c: BookmarkCategory) => {
          if (c && typeof c.name === "string" && c.name.trim()) {
            const key = c.name.trim().toLowerCase();
            if (key === "uncategorized") return;
            merged.set(key, {
              id: c.id || c.name.trim(),
              name: c.name.trim(),
              color: c.color && BOOKMARK_ACCENT_STYLES[c.color] ? c.color : "blue",
              icon: c.icon || "bookmark",
              isBuiltIn: DEFAULT_BOOKMARK_CATEGORIES.some(
                (def) => def.name.toLowerCase() === key,
              ),
            });
          }
        });
        return Array.from(merged.values());
      }
    }
  } catch {}
  return [...DEFAULT_BOOKMARK_CATEGORIES];
}

export function saveBookmarkCategories(categories: BookmarkCategory[]): void {
  try {
    safeLocalStorage.setItem(
      STORAGE_KEY_BOOKMARK_CATEGORIES,
      JSON.stringify(categories),
    );
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(BOOKMARKS_UPDATED_EVENT));
    }
  } catch (err) {
    console.error("Failed to save bookmark categories:", err);
  }
}

export function findBookmarkByPath(
  path: string,
  type?: BookmarkItemType,
): BookmarkItem | undefined {
  const key = normalizeContextPathKey(path);
  if (!key) return undefined;
  return getBookmarks().find(
    (b) => normalizeContextPathKey(b.path) === key && (!type || b.type === type),
  );
}

export function addOrUpdateBookmark(
  input: Omit<BookmarkItem, "id" | "createdAt" | "updatedAt"> & { id?: string },
): { bookmark: BookmarkItem; isNew: boolean; all: BookmarkItem[] } {
  const now = Date.now();
  const displayPath = normalizeContextPathForDisplay(input.path);
  const pathKey = normalizeContextPathKey(displayPath);
  const list = getBookmarks();

  const existingIdx = list.findIndex((b) =>
    input.id
      ? b.id === input.id
      : normalizeContextPathKey(b.path) === pathKey && b.type === input.type,
  );

  if (existingIdx >= 0) {
    const existing = list[existingIdx];
    const updated: BookmarkItem = {
      ...existing,
      ...input,
      path: displayPath,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: now,
    };
    const next = list.map((b, i) => (i === existingIdx ? updated : b));
    saveBookmarks(next);
    return { bookmark: updated, isNew: false, all: next };
  }

  const created: BookmarkItem = {
    ...input,
    path: displayPath,
    id: `bm_${now}_${Math.random().toString(36).slice(2, 8)}`,
    category: input.category || "General",
    createdAt: now,
    updatedAt: now,
  };
  const next = [created, ...list];
  saveBookmarks(next);
  return { bookmark: created, isNew: true, all: next };
}

export function removeBookmark(id: string): BookmarkItem[] {
  const next = getBookmarks().filter((b) => b.id !== id);
  saveBookmarks(next);
  return next;
}

export function removeBookmarkByPath(path: string, type?: BookmarkItemType): BookmarkItem[] {
  const key = normalizeContextPathKey(path);
  const next = getBookmarks().filter(
    (b) => !(normalizeContextPathKey(b.path) === key && (!type || b.type === type)),
  );
  saveBookmarks(next);
  return next;
}

export function createBookmarkCategory(
  name: string,
  color: BookmarkCategoryAccent = "blue",
  icon: BookmarkCategoryIconKey = "bookmark",
): BookmarkCategory[] {
  const clean = name.trim();
  if (!clean) return getBookmarkCategories();
  const current = getBookmarkCategories();
  const exists = current.some((c) => c.name.toLowerCase() === clean.toLowerCase());
  if (exists || clean.toLowerCase() === "uncategorized") return current;
  const next: BookmarkCategory[] = [
    ...current,
    { id: clean, name: clean, color, icon, isBuiltIn: false },
  ];
  saveBookmarkCategories(next);
  return next;
}

export function renameBookmarkCategory(
  oldName: string,
  newName: string,
  nextColor?: BookmarkCategoryAccent,
): { categories: BookmarkCategory[]; bookmarks: BookmarkItem[] } {
  const cleanNew = newName.trim();
  const currentCats = getBookmarkCategories();
  const currentBookmarks = getBookmarks();
  if (!cleanNew) {
    return { categories: currentCats, bookmarks: currentBookmarks };
  }
  const updatedCats = currentCats.map((c) => {
    if (c.name.toLowerCase() === oldName.toLowerCase()) {
      return {
        ...c,
        id: c.isBuiltIn ? c.id : cleanNew,
        name: c.isBuiltIn ? c.name : cleanNew,
        color: nextColor ?? c.color,
      };
    }
    return c;
  });

  const targetCat = currentCats.find(
    (c) => c.name.toLowerCase() === oldName.toLowerCase(),
  );
  const updatedBookmarks =
    targetCat && !targetCat.isBuiltIn && oldName !== cleanNew
      ? currentBookmarks.map((b) =>
          b.category.toLowerCase() === oldName.toLowerCase()
            ? { ...b, category: cleanNew, updatedAt: Date.now() }
            : b,
        )
      : currentBookmarks;

  saveBookmarkCategories(updatedCats);
  if (updatedBookmarks !== currentBookmarks) {
    saveBookmarks(updatedBookmarks);
  }
  return { categories: updatedCats, bookmarks: updatedBookmarks };
}

export function updateBookmarkCategoryAppearance(
  categoryName: string,
  color: BookmarkCategoryAccent,
  icon?: BookmarkCategoryIconKey,
): BookmarkCategory[] {
  const next = getBookmarkCategories().map((c) =>
    c.name.toLowerCase() === categoryName.toLowerCase()
      ? { ...c, color, ...(icon ? { icon } : {}) }
      : c,
  );
  saveBookmarkCategories(next);
  return next;
}

export function deleteBookmarkCategory(
  categoryName: string,
): { categories: BookmarkCategory[]; bookmarks: BookmarkItem[]; reassignedCount: number } {
  const currentCats = getBookmarkCategories();
  const target = currentCats.find(
    (c) => c.name.toLowerCase() === categoryName.toLowerCase(),
  );
  if (!target || target.isBuiltIn) {
    return {
      categories: currentCats,
      bookmarks: getBookmarks(),
      reassignedCount: 0,
    };
  }

  const nextCats = currentCats.filter(
    (c) => c.name.toLowerCase() !== categoryName.toLowerCase(),
  );
  let reassignedCount = 0;
  const currentBookmarks = getBookmarks();
  const nextBookmarks = currentBookmarks.map((b) => {
    if (b.category.toLowerCase() === categoryName.toLowerCase()) {
      reassignedCount++;
      return { ...b, category: "Uncategorized", updatedAt: Date.now() };
    }
    return b;
  });

  saveBookmarkCategories(nextCats);
  if (reassignedCount > 0) {
    saveBookmarks(nextBookmarks);
  }
  return {
    categories: nextCats,
    bookmarks: nextBookmarks,
    reassignedCount,
  };
}

export function syncRenamedPathInBookmarks(
  oldPath: string,
  newPath: string,
  newName: string,
  isDir: boolean,
): void {
  const oldKey = normalizeContextPathKey(oldPath);
  const displayNew = normalizeContextPathForDisplay(newPath);
  const list = getBookmarks();
  let changed = false;

  const updated = list.map((b) => {
    const bKey = normalizeContextPathKey(b.path);
    if (bKey === oldKey) {
      changed = true;
      return { ...b, path: displayNew, name: newName, updatedAt: Date.now() };
    }
    if (isDir && bKey.startsWith(`${oldKey}/`)) {
      const suffix = b.path.slice(oldPath.replace(/[\\/]+$/, "").length);
      const nextSub = normalizeContextPathForDisplay(`${displayNew.replace(/[\\/]+$/, "")}${suffix}`);
      changed = true;
      return { ...b, path: nextSub, updatedAt: Date.now() };
    }
    return b;
  });

  if (changed) {
    saveBookmarks(updated);
  }
}

export function relocateBookmarkPath(
  bookmarkId: string,
  newPath: string,
  newName?: string,
): BookmarkItem[] {
  const clean = normalizeContextPathForDisplay(newPath);
  const inferredName =
    newName || clean.split(/[/\\]/).filter(Boolean).pop() || clean;
  const next = getBookmarks().map((b) =>
    b.id === bookmarkId
      ? { ...b, path: clean, name: inferredName, updatedAt: Date.now() }
      : b,
  );
  saveBookmarks(next);
  return next;
}

export function shortenBookmarkPath(fullPath: string): string {
  const clean = normalizeContextPathForDisplay(fullPath);
  if (clean.length <= 54) return clean;
  const sep = clean.includes("\\") ? "\\" : "/";
  const parts = clean.split(/[/\\]/).filter(Boolean);
  if (parts.length <= 3) return clean;
  return `${parts[0]}${sep}…${sep}${parts.slice(-2).join(sep)}`;
}

export function getBookmarkDiagnosticsSummary(): {
  total: number;
  drives: number;
  folders: number;
  videos: number;
  photos: number;
  categoriesCount: number;
  unavailableCount: number;
  byCategory: Record<string, number>;
} {
  const items = getBookmarks();
  const cats = getBookmarkCategories();
  const byCategory: Record<string, number> = {};
  let drives = 0;
  let folders = 0;
  let videos = 0;
  let photos = 0;
  let unavailableCount = 0;

  for (const b of items) {
    if (b.type === "drive") drives++;
    else if (b.type === "folder") folders++;
    else if (b.type === "file") {
      if (b.mediaKind === "photo") photos++;
      else videos++;
    }
    const cat = b.category || "Uncategorized";
    byCategory[cat] = (byCategory[cat] || 0) + 1;
    if (cachedOfflineBookmarkPaths.has(normalizeContextPathKey(b.path))) {
      unavailableCount++;
    }
  }

  return {
    total: items.length,
    drives,
    folders,
    videos,
    photos,
    categoriesCount: cats.length,
    unavailableCount,
    byCategory,
  };
}
