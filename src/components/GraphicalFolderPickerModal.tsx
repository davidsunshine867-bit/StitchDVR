import { eventWindow } from "../multiscreen/surfaceContext";
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { 
  FolderClosed, FolderOpen, HardDrive, ChevronRight, ChevronDown, Check, 
  Minus, Plus, X, Search, Maximize2, Minimize2, MousePointer, BoxSelect, 
  Edit3, Save, HelpCircle, CheckSquare, Square, MinusSquare, Sparkles, 
  RefreshCw, AlertCircle, Filter, CornerDownRight, ListFilter, CheckCircle2,
  FolderPlus, Copy, Layers, CheckCheck, FolderX, FolderCheck, ArrowUpDown
} from 'lucide-react';
import { get, keys, set } from 'idb-keyval';
import { Album } from '../types';
import { safeAlert, safeCopyToClipboard } from '../utils';
import { useAppVersion } from '../config/version';
import { isTauriDesktop, listDirectoryEntries, listSystemDrives } from '../platformFs';

export interface GraphicalFolderPickerModalProps {
  album: Album;
  isOpen: boolean;
  onClose: () => void;
  onSave: (albumId: string, newName: string, newDirectories: string[], extra?: { scrubThumbCount?: number }) => void;
  authorizedDrives?: string[];
  onAuthorizeDrive?: (letter: string) => void;
  onOpenSourceFolderManager?: () => void;
  initialFocusPath?: string | null;
  mode?: 'album' | 'mapFilter';
  initialSelectedPaths?: string[];
  seedPaths?: string[];
  initialViewMode?: 'graphical' | 'text';
  onSaveMapFolders?: (directories: string[]) => void;
  saveButtonLabel?: string;
}

export interface TreeNode {
  id: string; // Normalized path key e.g. "E:\" or "E:\CAMERA\2026"
  name: string; // Folder display name e.g. "CAMERA" or "E: Drive"
  path: string; // Original formatted path
  driveLetter: string; // e.g. "E"
  handle?: FileSystemDirectoryHandle;
  parentPath: string | null;
  children: TreeNode[];
  isExpanded: boolean;
  isLoading: boolean;
  isLoaded: boolean;
  subfolderCount?: number;
  hasSubfolders?: boolean;
}

export interface VisibleFlatNode {
  node: TreeNode;
  depth: number;
  hasChildren: boolean;
  isLastChild?: boolean;
}

interface ContextMenuState {
  x: number;
  y: number;
  node: TreeNode | null; // null if clicked in canvas / empty area
}

// Utility to normalize path separators to Windows backslashes
const normPath = (p: string): string => {
  let cleaned = p.trim().replace(/\//g, '\\');
  if (/^[a-zA-Z]$/.test(cleaned)) {
    cleaned = cleaned.toUpperCase() + ":\\";
  } else if (/^[a-zA-Z]:$/.test(cleaned)) {
    cleaned = cleaned.toUpperCase() + "\\";
  } else if (/^[a-zA-Z]:[^\\]/.test(cleaned)) {
    cleaned = cleaned[0].toUpperCase() + ":\\" + cleaned.slice(2);
  } else if (/^[a-zA-Z]:\\/.test(cleaned)) {
    cleaned = cleaned[0].toUpperCase() + cleaned.slice(1);
  }
  // Trim trailing backslash unless it's root drive like E:\
  if (cleaned.length > 3 && cleaned.endsWith('\\')) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned;
};

export const GraphicalFolderPickerModal: React.FC<GraphicalFolderPickerModalProps> = ({
  album,
  isOpen,
  onClose,
  onSave,
  authorizedDrives = [],
  onAuthorizeDrive,
  onOpenSourceFolderManager,
  initialFocusPath = null,
  mode = 'album',
  initialSelectedPaths,
  seedPaths = [],
  initialViewMode = 'graphical',
  onSaveMapFolders,
  saveButtonLabel,
}) => {
  const isMapFilterMode = mode === 'mapFilter';
  const { displayVersion: appDisplayVersion } = useAppVersion();
  const [albumName, setAlbumName] = useState(album.name);
  const [pickerViewMode, setPickerViewMode] = useState<'graphical' | 'text'>(initialViewMode);
  const [textDraft, setTextDraft] = useState<string>('');
  const [scrubThumbCountInput, setScrubThumbCountInput] = useState<string>(() =>
    String(
      typeof album.scrubThumbCount === 'number' && Number.isFinite(album.scrubThumbCount) && album.scrubThumbCount >= 1
        ? Math.floor(album.scrubThumbCount)
        : 12
    )
  );
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => {
    const base = initialSelectedPaths ?? album.directories;
    return new Set(base.map(normPath).filter(Boolean));
  });

  // Highlighted focus selection set for range/multi-select
  const [highlightedPaths, setHighlightedPaths] = useState<Set<string>>(new Set());
  const [lastFocusedPath, setLastFocusedPath] = useState<string | null>(null);

  // Drag marquee box selection mode: 'include' (+) vs 'exclude' (-)
  const [dragMode, setDragMode] = useState<'include' | 'exclude'>('include');

  // Search filter query
  const [searchQuery, setSearchQuery] = useState('');

  // Tree root nodes by drive letter or session root
  const [treeRoots, setTreeRoots] = useState<TreeNode[]>([]);
  const [loadedDriveHandles, setLoadedDriveHandles] = useState<Record<string, FileSystemDirectoryHandle>>({});
  const [isScanningTree, setIsScanningTree] = useState(false);
  const [treeLoadDone, setTreeLoadDone] = useState(false);
  const [scanStatusText, setScanStatusText] = useState<string>('');
  const [focusPulsePath, setFocusPulsePath] = useState<string | null>(null);
  const hasAutoScrolledRef = useRef(false);
  const focusPulseTimerRef = useRef<number | null>(null);

  // Drag selection state
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);

  // Right-Click Context Menu State
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Toast feedback state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<any>(null);

  const listContainerRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  }, []);

  // Close context menu on global click or escape
  useEffect(() => {
    const handleGlobalClick = () => {
      if (contextMenu) setContextMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
        } else if (isOpen) {
          onClose();
        }
      }
    };

    window.addEventListener('click', handleGlobalClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleGlobalClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu, isOpen, onClose]);

  // Synchronize initial state when modal opens or album changes
  useEffect(() => {
    if (isOpen) {
      setAlbumName(album.name);
      const base = initialSelectedPaths ?? album.directories;
      const normalized = base.map(normPath).filter(Boolean);
      setSelectedPaths(new Set(normalized));
      setTextDraft(normalized.join('\n'));
      setPickerViewMode(initialViewMode || 'graphical');
      setHighlightedPaths(new Set());
      setLastFocusedPath(null);
      setSearchQuery('');
      setContextMenu(null);
      hasAutoScrolledRef.current = false;
      setTreeLoadDone(false);
      setFocusPulsePath(null);
    } else {
      hasAutoScrolledRef.current = false;
      setTreeLoadDone(false);
      setFocusPulsePath(null);
      if (focusPulseTimerRef.current) {
        window.clearTimeout(focusPulseTimerRef.current);
        focusPulseTimerRef.current = null;
      }
    }
  }, [isOpen, album, initialFocusPath, initialSelectedPaths, initialViewMode]);

  // Helper to read subdirectories from a FileSystemDirectoryHandle or native Windows Tauri filesystem
  const scanDirectoryChildren = useCallback(async (node: TreeNode): Promise<TreeNode[]> => {
    if (isTauriDesktop()) {
      try {
        const entries = await listDirectoryEntries(node.path);
        return entries
          .filter((entry) => entry.isDir)
          .map((entry) => ({
            id: entry.path,
            name: entry.name,
            path: entry.path,
            driveLetter: node.driveLetter,
            parentPath: node.path,
            children: [],
            isExpanded: false,
            isLoading: false,
            isLoaded: false,
            hasSubfolders: undefined,
          }));
      } catch (e) {
        console.warn("Native directory scan failed for:", node.path, e);
        return [];
      }
    }

    if (!node.handle) return [];

    // Check query read permission
    try {
      if (typeof (node.handle as any).queryPermission === 'function') {
        const perm = await (node.handle as any).queryPermission({ mode: 'read' });
        if (perm !== 'granted') {
          const req = await (node.handle as any).requestPermission({ mode: 'read' });
          if (req !== 'granted') return [];
        }
      }
    } catch (e) {
      console.warn("Permission check error:", e);
    }

    const children: TreeNode[] = [];
    try {
      for await (const entry of (node.handle as any).values()) {
        if (entry.kind === 'directory') {
          const childPath = node.path.endsWith('\\') 
            ? `${node.path}${entry.name}` 
            : `${node.path}\\${entry.name}`;

          children.push({
            id: childPath,
            name: entry.name,
            path: childPath,
            driveLetter: node.driveLetter,
            handle: entry as FileSystemDirectoryHandle,
            parentPath: node.path,
            children: [],
            isExpanded: false,
            isLoading: false,
            isLoaded: false,
            hasSubfolders: undefined
          });
        }
      }
    } catch (e) {
      console.warn("Failed reading directory children for:", node.path, e);
    }

    return children.sort((a, b) => 
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, []);

  // Helper to pre-seed subfolders for paths in album.directories AND resolve valid handles & sibling branches
  const seedKnownPaths = useCallback(async (
    roots: TreeNode[], 
    directories: string[], 
    handles: Record<string, FileSystemDirectoryHandle>
  ): Promise<TreeNode[]> => {
    const rootMap = new Map<string, TreeNode>();
    roots.forEach(r => rootMap.set(r.driveLetter, { ...r, children: [...r.children] }));
    const nativeMode = isTauriDesktop();

    // 1. Initial scan of root drives that have handles or native access
    for (const [letter, rootNode] of rootMap.entries()) {
      if (rootNode.handle || nativeMode) {
        try {
          const topChildren = await scanDirectoryChildren(rootNode);
          rootNode.children = topChildren;
          rootNode.isLoaded = true;
          rootNode.subfolderCount = topChildren.length;
        } catch (e) {
          console.warn(`Could not scan root for Drive ${letter}:`, e);
        }
      }
    }

    // 2. For each path in album directories, navigate step-by-step to attach real handles and load sibling folders at each level
    for (const rawPath of directories) {
      const np = normPath(rawPath);
      const match = np.match(/^([A-Z]):\\?(.*)/);
      if (!match) continue;

      const letter = match[1];
      let rootNode = rootMap.get(letter);
      if (!rootNode) {
        const drivePath = `${letter}:\\`;
        rootNode = {
          id: drivePath,
          name: `${letter}: Drive`,
          path: drivePath,
          driveLetter: letter,
          handle: handles[letter],
          parentPath: null,
          children: [],
          isExpanded: true,
          isLoading: false,
          isLoaded: false
        };
        rootMap.set(letter, rootNode);
      }

      const subPath = match[2];
      if (!subPath) continue;

      const parts = subPath.split('\\').filter(Boolean);
      let currentPath = `${letter}:\\`;
      let parentNode = rootNode;

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const nextPath = currentPath === `${letter}:\\` ? `${currentPath}${part}` : `${currentPath}\\${part}`;
        currentPath = nextPath;

        // If parent is loaded but child not found, or parent not loaded, scan parent
        if ((parentNode.handle || nativeMode) && (!parentNode.isLoaded || parentNode.children.length === 0)) {
          try {
            const scanned = await scanDirectoryChildren(parentNode);
            // Merge scanned with any existing children
            const childMap = new Map<string, TreeNode>();
            parentNode.children.forEach(c => childMap.set(normPath(c.path), c));
            scanned.forEach(s => {
              const k = normPath(s.path);
              if (!childMap.has(k)) {
                childMap.set(k, s);
              } else {
                const existing = childMap.get(k)!;
                childMap.set(k, { ...s, children: existing.children, isExpanded: existing.isExpanded, isLoaded: existing.isLoaded });
              }
            });
            parentNode.children = Array.from(childMap.values()).sort((a, b) =>
              a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
            );
            parentNode.isLoaded = true;
            parentNode.subfolderCount = parentNode.children.length;
          } catch (e) {
            console.warn("Could not scan directory parent in seed:", parentNode.path, e);
          }
        }

        let childNode = parentNode.children.find(c => normPath(c.path) === normPath(nextPath));
        if (!childNode) {
          // If childNode wasn't in children yet, try to obtain its directory handle directly
          let childHandle: FileSystemDirectoryHandle | undefined;
          if (parentNode.handle) {
            try {
              childHandle = await (parentNode.handle as any).getDirectoryHandle(part, { create: false });
            } catch (e) {}
          }

          childNode = {
            id: nextPath,
            name: part,
            path: nextPath,
            driveLetter: letter,
            handle: childHandle,
            parentPath: parentNode.path,
            children: [],
            isExpanded: true,
            isLoading: false,
            isLoaded: false,
            hasSubfolders: undefined
          };
          parentNode.children.push(childNode);
          parentNode.children.sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
          );
        } else if (!childNode.handle && parentNode.handle) {
          try {
            childNode.handle = await (parentNode.handle as any).getDirectoryHandle(part, { create: false });
          } catch (e) {}
        }

        parentNode.isExpanded = true;
        parentNode = childNode;
      }
    }

    return Array.from(rootMap.values());
  }, [scanDirectoryChildren]);

  // Load drive handles (Browser IDB) or Windows native system drives (Tauri EXE)
  const reloadDriveHandles = useCallback(async (customDirectories?: string[]) => {
    setIsScanningTree(true);
    setScanStatusText(
      isTauriDesktop()
        ? 'Scanning connected Windows drives & folders...'
        : 'Scanning authorized drives & folders...'
    );
    try {
      const handlesMap: Record<string, FileSystemDirectoryHandle> = {};
      const nativeDrives = isTauriDesktop() ? await listSystemDrives() : [];
      if (!isTauriDesktop()) {
        const allKeys = await keys();
        for (const k of allKeys) {
          if (typeof k === 'string' && k.startsWith('drive_')) {
            const letter = k.substring(6).toUpperCase();
            const handle = await get(k) as FileSystemDirectoryHandle | undefined;
            if (handle) {
              handlesMap[letter] = handle;
            }
          }
        }
      }

      setLoadedDriveHandles(handlesMap);

      // Collect all drive letters
      const driveSet = new Set<string>();
      nativeDrives.forEach(d => driveSet.add(d.letter.toUpperCase()));
      Object.keys(handlesMap).forEach(d => driveSet.add(d));
      authorizedDrives.forEach(d => driveSet.add(d.toUpperCase()));

      const baseDirs = customDirectories || initialSelectedPaths || album.directories;
      const seedSet = new Set<string>();
      [...baseDirs, ...seedPaths, ...(initialFocusPath ? [initialFocusPath] : [])].forEach(d => {
        if (!d || !String(d).trim()) return;
        const np = normPath(String(d));
        if (np) seedSet.add(np);
      });
      const dirsToSeed = Array.from(seedSet);
      dirsToSeed.forEach(d => {
        const m = normPath(d).match(/^([A-Z]):/);
        if (m) driveSet.add(m[1]);
      });

      // Default fallback drives if none exist
      if (driveSet.size === 0) {
        driveSet.add('E');
        driveSet.add('C');
      }

      const sortedDrives = Array.from(driveSet).sort();

      // Build initial tree roots
      const roots: TreeNode[] = [];
      for (const letter of sortedDrives) {
        const drivePath = `${letter}:\\`;
        const handle = handlesMap[letter];

        roots.push({
          id: drivePath,
          name: `${letter}: Drive`,
          path: drivePath,
          driveLetter: letter,
          handle,
          parentPath: null,
          children: [],
          isExpanded: true,
          isLoading: false,
          isLoaded: false
        });
      }

      // Pre-seed and populate complete directory tree
      const newRoots = await seedKnownPaths(roots, dirsToSeed, handlesMap);
      setTreeRoots(newRoots);
    } catch (err) {
      console.warn("Error scanning drive handles for tree:", err);
    } finally {
      setIsScanningTree(false);
      setScanStatusText('');
      setTreeLoadDone(true);
    }
  }, [authorizedDrives, album.directories, initialSelectedPaths, seedPaths, initialFocusPath, seedKnownPaths]);

  useEffect(() => {
    if (isOpen) {
      reloadDriveHandles();
    }
  }, [isOpen, reloadDriveHandles]);

  // Toggle node expansion and lazily fetch children if needed
  const handleToggleExpand = async (targetNodePath: string) => {
    const targetNorm = normPath(targetNodePath);

    const updateNodes = async (nodes: TreeNode[]): Promise<TreeNode[]> => {
      const nextNodes: TreeNode[] = [];
      for (const node of nodes) {
        if (normPath(node.path) === targetNorm) {
          const willExpand = !node.isExpanded;
          let updatedChildren = node.children;
          let isLoaded = node.isLoaded;

          if (willExpand && (node.handle || isTauriDesktop()) && !node.isLoaded) {
            // Lazy load children
            const scanned = await scanDirectoryChildren(node);
            const existingMap = new Map<string, TreeNode>();
            node.children.forEach(c => existingMap.set(normPath(c.path), c));

            scanned.forEach(sc => {
              const k = normPath(sc.path);
              if (!existingMap.has(k)) {
                existingMap.set(k, sc);
              } else {
                const existing = childMapGet(existingMap, k)!;
                existingMap.set(k, { ...sc, children: existing.children, isExpanded: existing.isExpanded, isLoaded: existing.isLoaded });
              }
            });

            updatedChildren = Array.from(existingMap.values()).sort((a, b) =>
              a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
            );
            isLoaded = true;
          }

          nextNodes.push({
            ...node,
            isExpanded: willExpand,
            isLoaded,
            subfolderCount: updatedChildren.length,
            children: updatedChildren
          });
        } else if (node.children.length > 0) {
          nextNodes.push({
            ...node,
            children: await updateNodes(node.children)
          });
        } else {
          nextNodes.push(node);
        }
      }
      return nextNodes;
    };

    const childMapGet = (map: Map<string, TreeNode>, key: string) => map.get(key);

    const newRoots = await updateNodes(treeRoots);
    setTreeRoots(newRoots);
  };

  // Deep recursive helper to scan and expand all subfolders
  const expandNodeRecursively = useCallback(async (node: TreeNode, maxDepth: number = 10): Promise<TreeNode> => {
    if (maxDepth <= 0) return { ...node, isExpanded: true };

    let children = node.children;
    let isLoaded = node.isLoaded;

    if ((node.handle || isTauriDesktop()) && (!isLoaded || children.length === 0)) {
      try {
        const scanned = await scanDirectoryChildren(node);
        const existingMap = new Map<string, TreeNode>();
        node.children.forEach(c => existingMap.set(normPath(c.path), c));

        scanned.forEach(sc => {
          const k = normPath(sc.path);
          if (!existingMap.has(k)) {
            existingMap.set(k, sc);
          } else {
            const existing = existingMap.get(k)!;
            existingMap.set(k, { ...sc, children: existing.children, isExpanded: existing.isExpanded, isLoaded: existing.isLoaded });
          }
        });

        children = Array.from(existingMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
        );
        isLoaded = true;
      } catch (e) {
        console.warn("Recursive expand error on node:", node.path, e);
      }
    }

    const expandedChildren: TreeNode[] = [];
    for (const child of children) {
      expandedChildren.push(await expandNodeRecursively(child, maxDepth - 1));
    }

    return {
      ...node,
      isExpanded: true,
      isLoaded: true,
      subfolderCount: expandedChildren.length,
      children: expandedChildren
    };
  }, [scanDirectoryChildren]);

  // Expand All (Deep recursive scan across all drives and subfolders)
  const handleExpandAll = async () => {
    setIsScanningTree(true);
    setScanStatusText('Scanning and opening all subfolders in drives...');
    try {
      const updatedRoots: TreeNode[] = [];
      for (const root of treeRoots) {
        const expandedRoot = await expandNodeRecursively(root, 10);
        updatedRoots.push(expandedRoot);
      }
      setTreeRoots(updatedRoots);
      showToast('All subfolders expanded across drives');
    } catch (e) {
      console.warn("Expand all failed:", e);
    } finally {
      setIsScanningTree(false);
      setScanStatusText('');
    }
  };

  // Collapse All
  const handleCollapseAll = () => {
    const collapseNodes = (nodes: TreeNode[]): TreeNode[] => {
      return nodes.map(n => ({
        ...n,
        isExpanded: false,
        children: collapseNodes(n.children)
      }));
    };
    setTreeRoots(collapseNodes(treeRoots));
    showToast('All folders collapsed');
  };

  // Expand / Collapse specific subtree
  const handleToggleSubtreeExpand = async (targetNodePath: string, expand: boolean) => {
    const targetNorm = normPath(targetNodePath);
    setIsScanningTree(true);
    setScanStatusText(expand ? `Expanding subfolders under ${targetNodePath}...` : 'Collapsing...');

    try {
      const updateNodes = async (nodes: TreeNode[]): Promise<TreeNode[]> => {
        const result: TreeNode[] = [];
        for (const n of nodes) {
          if (normPath(n.path) === targetNorm) {
            if (expand) {
              const expanded = await expandNodeRecursively(n, 10);
              result.push(expanded);
            } else {
              const collapse = (curr: TreeNode): TreeNode => ({
                ...curr,
                isExpanded: false,
                children: curr.children.map(collapse)
              });
              result.push(collapse(n));
            }
          } else if (n.children.length > 0) {
            result.push({
              ...n,
              children: await updateNodes(n.children)
            });
          } else {
            result.push(n);
          }
        }
        return result;
      };

      const newRoots = await updateNodes(treeRoots);
      setTreeRoots(newRoots);
      showToast(expand ? `Expanded all subfolders for "${targetNodePath}"` : `Collapsed "${targetNodePath}"`);
    } catch (e) {
      console.warn("Subtree expand/collapse error:", e);
    } finally {
      setIsScanningTree(false);
      setScanStatusText('');
    }
  };

  // Authorize Drive Root Handler
  const handleAuthorizeDriveClick = async (letter?: string) => {
    if (!("showDirectoryPicker" in window)) {
      safeAlert("Directory Picker API is not supported in this browser. Please use Google Chrome, Microsoft Edge, or Opera.");
      return;
    }

    try {
      const handle = await (window as any).showDirectoryPicker({ mode: 'read' });
      if (!handle) return;

      // Detect letter from handle name or letter parameter
      let targetLetter = letter ? letter.toUpperCase() : 'E';
      if (handle.name && /^[a-zA-Z]$/.test(handle.name)) {
        targetLetter = handle.name.toUpperCase();
      }

      const dbKey = `drive_${targetLetter.toLowerCase()}`;
      await set(dbKey, handle);

      if (onAuthorizeDrive) {
        onAuthorizeDrive(targetLetter);
      }

      showToast(`Drive ${targetLetter}: successfully authorized`);
      await reloadDriveHandles();
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.warn("Drive authorization failed:", err);
      }
    }
  };

  // Traverse tree to get flat list of visible nodes for rendering and selection calculations
  const getFlatVisibleNodes = useCallback((): VisibleFlatNode[] => {
    const list: VisibleFlatNode[] = [];

    const traverse = (nodes: TreeNode[], depth: number) => {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        
        // Filter check
        const matchesQuery = !searchQuery || 
          node.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
          node.path.toLowerCase().includes(searchQuery.toLowerCase());

        const hasMatchingChild = (n: TreeNode): boolean => {
          if (n.name.toLowerCase().includes(searchQuery.toLowerCase()) || n.path.toLowerCase().includes(searchQuery.toLowerCase())) return true;
          return n.children.some(hasMatchingChild);
        };

        if (matchesQuery || (searchQuery && hasMatchingChild(node))) {
          list.push({
            node,
            depth,
            hasChildren: node.children.length > 0 || (!!node.handle && !node.isLoaded && node.hasSubfolders !== false),
            isLastChild: i === nodes.length - 1
          });

          if ((node.isExpanded || searchQuery) && node.children.length > 0) {
            traverse(node.children, depth + 1);
          }
        }
      }
    };

    traverse(treeRoots, 0);
    return list;
  }, [treeRoots, searchQuery]);

  const flatVisibleNodes = useMemo(() => getFlatVisibleNodes(), [getFlatVisibleNodes]);

  // Wait until folder list has finished loading & rendering before scrolling to the target/majority of album folders
  useEffect(() => {
    if (!isOpen || !initialFocusPath || !treeLoadDone || isScanningTree || hasAutoScrolledRef.current) return;
    if (flatVisibleNodes.length === 0) return;

    const cleanFocusRaw = initialFocusPath.replace(/^file:/i, '').trim();
    const targetNorm = normPath(cleanFocusRaw).toLowerCase();
    const allAlbumNorms = new Set(
      album.directories
        .map((d) => normPath(d.replace(/^file:/i, '').trim()).toLowerCase())
        .filter(Boolean)
    );
    if (targetNorm) allAlbumNorms.add(targetNorm);

    const resolveClosestVisibleKey = (rawNormLower: string): string | null => {
      let cur = rawNormLower;
      for (let guard = 0; guard < 16; guard++) {
        const exact = flatVisibleNodes.find((item) => normPath(item.node.path).toLowerCase() === cur);
        if (exact) return normPath(exact.node.path);
        const lastSlash = cur.lastIndexOf('\\');
        if (lastSlash <= 2) {
          // Try drive root e.g. "e:\"
          const root = cur.slice(0, 2) + '\\';
          const rootHit = flatVisibleNodes.find((item) => normPath(item.node.path).toLowerCase() === root);
          return rootHit ? normPath(rootHit.node.path) : null;
        }
        cur = cur.slice(0, lastSlash);
      }
      return null;
    };

    const matchedKeys: string[] = [];
    const seen = new Set<string>();
    for (const item of flatVisibleNodes) {
      const np = normPath(item.node.path);
      if (allAlbumNorms.has(np.toLowerCase()) && !seen.has(np)) {
        seen.add(np);
        matchedKeys.push(np);
      }
    }

    const primaryKey =
      resolveClosestVisibleKey(targetNorm) ||
      (matchedKeys.length > 0 ? matchedKeys[0] : null);
    if (!primaryKey) return;

    let cancelled = false;
    let attempts = 0;
    const timers: number[] = [];

    const tryScroll = () => {
      if (cancelled || hasAutoScrolledRef.current) return;
      const container = listContainerRef.current;
      const primaryEl = rowRefs.current[primaryKey];
      if (!container || !primaryEl) {
        if (attempts < 12) {
          attempts++;
          const t = window.setTimeout(() => {
            requestAnimationFrame(tryScroll);
          }, 80);
          timers.push(t);
        }
        return;
      }

      hasAutoScrolledRef.current = true;

      // Measure full span of matched album folders so we frame the majority of them
      const containerRect = container.getBoundingClientRect();
      const scrollBase = container.scrollTop;
      const getTop = (el: HTMLElement) => el.getBoundingClientRect().top - containerRect.top + scrollBase;
      const getBottom = (el: HTMLElement) => el.getBoundingClientRect().bottom - containerRect.top + scrollBase;

      let firstTop = getTop(primaryEl);
      let lastBottom = getBottom(primaryEl);

      const matchedEls = matchedKeys
        .map((k) => rowRefs.current[k])
        .filter((el): el is HTMLDivElement => Boolean(el));

      if (matchedEls.length > 1) {
        let minTop = Infinity;
        let maxBottom = -Infinity;
        for (const el of matchedEls) {
          const t = getTop(el);
          const b = getBottom(el);
          if (t < minTop) minTop = t;
          if (b > maxBottom) maxBottom = b;
        }
        if (Number.isFinite(minTop) && Number.isFinite(maxBottom)) {
          firstTop = minTop;
          lastBottom = maxBottom;
        }
      }

      const viewH = container.clientHeight;
      const spanH = lastBottom - firstTop;
      let targetScrollTop: number;
      if (matchedEls.length > 1 && spanH <= viewH * 0.9) {
        // Majority (all!) of album folders fit — center the whole group nicely
        targetScrollTop = (firstTop + lastBottom) / 2 - viewH / 2;
      } else {
        // Span is larger than viewport — show the clicked folder near upper 22% so it and following folders are visible
        targetScrollTop = getTop(primaryEl) - viewH * 0.22;
      }

      const maxScroll = Math.max(0, container.scrollHeight - viewH);
      const clampedTop = Math.max(0, Math.min(maxScroll, targetScrollTop));
      container.scrollTo({ top: clampedTop, behavior: 'smooth' });

      setFocusPulsePath(primaryKey);
      setHighlightedPaths(new Set([primaryKey]));
      setLastFocusedPath(primaryKey);
      if (focusPulseTimerRef.current) window.clearTimeout(focusPulseTimerRef.current);
      focusPulseTimerRef.current = window.setTimeout(() => {
        setFocusPulsePath((cur) => (cur === primaryKey ? null : cur));
      }, 2800);
    };

    // Wait two frames after treeLoadDone flips true so all rows are laid out
    const raf1 = requestAnimationFrame(() => {
      const raf2 = requestAnimationFrame(tryScroll);
      timers.push(raf2);
    });
    timers.push(raf1);

    return () => {
      cancelled = true;
      timers.forEach((id) => {
        cancelAnimationFrame(id);
        clearTimeout(id);
      });
    };
  }, [isOpen, initialFocusPath, treeLoadDone, isScanningTree, flatVisibleNodes, album.directories]);

  // Set to track paths currently queued/scanning in background to avoid duplicate background checks
  const scanningSubfolderPaths = useRef<Set<string>>(new Set());

  // Real-time background subfolder scanner (non-blocking)
  const checkSubfoldersBackground = useCallback(async (nodesToCheck: TreeNode[]) => {
    // Filter nodes that need scanning
    const pendingNodes = nodesToCheck.filter(n =>
      n.handle &&
      !n.isLoaded &&
      n.hasSubfolders === undefined &&
      !scanningSubfolderPaths.current.has(normPath(n.path))
    );

    if (pendingNodes.length === 0) return;

    // Mark as scanning
    pendingNodes.forEach(n => scanningSubfolderPaths.current.add(normPath(n.path)));

    // Process in batches of 10 for fast concurrent background checks
    const batchSize = 10;
    for (let i = 0; i < pendingNodes.length; i += batchSize) {
      const chunk = pendingNodes.slice(i, i + batchSize);

      const results = await Promise.all(
        chunk.map(async (n) => {
          let hasSub = false;
          try {
            for await (const entry of (n.handle as any).values()) {
              if (entry.kind === 'directory') {
                hasSub = true;
                break;
              }
            }
          } catch (e) {
            hasSub = false;
          }
          return { path: normPath(n.path), hasSub };
        })
      );

      // Update tree state in real-time as each batch completes
      const resultMap = new Map<string, boolean>();
      results.forEach(r => resultMap.set(r.path, r.hasSub));

      setTreeRoots(prevRoots => {
        const updateNode = (n: TreeNode): TreeNode => {
          const np = normPath(n.path);
          if (resultMap.has(np)) {
            const hasSub = resultMap.get(np)!;
            return {
              ...n,
              hasSubfolders: hasSub,
              isLoaded: !hasSub ? true : n.isLoaded,
              children: n.children.map(updateNode)
            };
          }
          if (n.children.length === 0) return n;
          return { ...n, children: n.children.map(updateNode) };
        };
        return prevRoots.map(updateNode);
      });
    }
  }, []);

  // Automatically trigger real-time background subfolder scanning for visible nodes first
  useEffect(() => {
    if (!isOpen || flatVisibleNodes.length === 0) return;

    const visibleUncheckedNodes = flatVisibleNodes
      .map(vn => vn.node)
      .filter(n => n.handle && !n.isLoaded && n.hasSubfolders === undefined);

    if (visibleUncheckedNodes.length > 0) {
      checkSubfoldersBackground(visibleUncheckedNodes);
    }
  }, [isOpen, flatVisibleNodes, checkSubfoldersBackground]);

  // Collect all descendant paths for a node from tree
  const collectSubtreePaths = useCallback((node: TreeNode): string[] => {
    const result: string[] = [normPath(node.path)];
    const traverse = (n: TreeNode) => {
      for (const child of n.children) {
        result.push(normPath(child.path));
        traverse(child);
      }
    };
    traverse(node);
    return result;
  }, []);

  // Collect all paths in current tree
  const collectAllTreePaths = useCallback((): string[] => {
    const result: string[] = [];
    const traverse = (nodes: TreeNode[]) => {
      for (const n of nodes) {
        result.push(normPath(n.path));
        traverse(n.children);
      }
    };
    traverse(treeRoots);
    return result;
  }, [treeRoots]);

  // Checkbox state calculation for a node: 'checked' | 'unchecked' | 'indeterminate'
  const getNodeCheckState = useCallback((nodePath: string): 'checked' | 'unchecked' | 'indeterminate' => {
    const np = normPath(nodePath);
    if (selectedPaths.has(np)) return 'checked';

    // Check if any ancestor is explicitly selected
    const parts = np.split('\\');
    for (let i = 1; i < parts.length; i++) {
      const ancestorPath = parts.slice(0, i).join('\\') + (i === 1 ? '\\' : '');
      if (selectedPaths.has(normPath(ancestorPath))) {
        return 'checked';
      }
    }

    // Check if any descendant is selected
    const prefix = np.endsWith('\\') ? np : `${np}\\`;
    for (const sp of selectedPaths) {
      if (sp.startsWith(prefix)) {
        return 'indeterminate';
      }
    }

    return 'unchecked';
  }, [selectedPaths]);

  // Helper to find all subfolder paths in tree under a target path
  const getSubtreePathsForTarget = useCallback((targetPath: string): string[] => {
    const targetNorm = normPath(targetPath);
    const prefix = targetNorm.endsWith('\\') ? targetNorm : `${targetNorm}\\`;
    const paths: string[] = [targetNorm];

    const traverse = (nodes: TreeNode[]) => {
      for (const n of nodes) {
        const nNorm = normPath(n.path);
        if (nNorm === targetNorm || nNorm.startsWith(prefix)) {
          paths.push(nNorm);
          const collect = (child: TreeNode) => {
            paths.push(normPath(child.path));
            child.children.forEach(collect);
          };
          n.children.forEach(collect);
        } else if (n.children.length > 0) {
          traverse(n.children);
        }
      }
    };

    traverse(treeRoots);

    for (const sp of selectedPaths) {
      if (sp.startsWith(prefix)) {
        paths.push(sp);
      }
    }

    return Array.from(new Set(paths));
  }, [treeRoots, selectedPaths]);

  // Single or batch checkbox toggle action (including all subfolders)
  const handleTogglePathSelection = (targetPath: string, isShiftOrCtrlAction = false) => {
    const np = normPath(targetPath);

    setSelectedPaths(prev => {
      const next = new Set<string>(prev);

      const toggleSingle = (path: string) => {
        const pNorm = normPath(path);
        const pPrefix = pNorm.endsWith('\\') ? pNorm : `${pNorm}\\`;
        const subPaths = getSubtreePathsForTarget(pNorm);

        const currentState = getNodeCheckState(pNorm);
        const shouldSelect = currentState !== 'checked';

        if (shouldSelect) {
          subPaths.forEach(sp => next.add(sp));
        } else {
          subPaths.forEach(sp => next.delete(sp));
          next.forEach((sp: string) => {
            if (sp.startsWith(pPrefix)) {
              next.delete(sp);
            }
          });
        }
      };

      if (isShiftOrCtrlAction || (highlightedPaths.size > 1 && highlightedPaths.has(np))) {
        const targets: string[] = highlightedPaths.has(np) ? Array.from(highlightedPaths) : [np];
        const allChecked = targets.every(t => getNodeCheckState(t) === 'checked');

        targets.forEach(t => {
          const tNorm = normPath(t);
          const tPrefix = tNorm.endsWith('\\') ? tNorm : `${tNorm}\\`;
          const subPaths = getSubtreePathsForTarget(tNorm);

          if (allChecked) {
            subPaths.forEach(sp => next.delete(sp));
            next.forEach((sp: string) => {
              if (sp.startsWith(tPrefix)) next.delete(sp);
            });
          } else {
            subPaths.forEach(sp => next.add(sp));
          }
        });
      } else {
        toggleSingle(np);
      }

      return next;
    });
  };

  // Row selection focus handler (Explorer Ctrl/Shift click shortcuts)
  const handleRowClick = (e: React.MouseEvent, nodePath: string) => {
    const np = normPath(nodePath);

    if (e.ctrlKey || e.metaKey) {
      // Ctrl + Click: Toggle item in multi-select highlight
      setHighlightedPaths(prev => {
        const next = new Set(prev);
        if (next.has(np)) next.delete(np);
        else next.add(np);
        return next;
      });
      setLastFocusedPath(np);
    } else if (e.shiftKey && lastFocusedPath) {
      // Shift + Click: Select range of visible items between lastFocusedPath and current
      const idx1 = flatVisibleNodes.findIndex(item => normPath(item.node.path) === normPath(lastFocusedPath));
      const idx2 = flatVisibleNodes.findIndex(item => normPath(item.node.path) === np);

      if (idx1 !== -1 && idx2 !== -1) {
        const start = Math.min(idx1, idx2);
        const end = Math.max(idx1, idx2);

        const rangePaths = flatVisibleNodes.slice(start, end + 1).map(item => normPath(item.node.path));
        setHighlightedPaths(new Set(rangePaths));
      } else {
        setHighlightedPaths(new Set([np]));
        setLastFocusedPath(np);
      }
    } else {
      // Normal Click: Highlight single row
      setHighlightedPaths(new Set([np]));
      setLastFocusedPath(np);
    }
  };

  // Row double-click handler: Expands or collapses the folder and its subdirectories
  const handleRowDoubleClick = (e: React.MouseEvent, node: TreeNode) => {
    e.preventDefault();
    e.stopPropagation();

    // If Shift or Alt key is held during double-click, recursively expand/collapse all subfolders
    if (e.shiftKey || e.altKey) {
      handleToggleSubtreeExpand(node.path, !node.isExpanded);
    } else {
      handleToggleExpand(node.path);
    }
  };

  // Right-Click Context Menu Trigger
  const handleContextMenu = (e: React.MouseEvent, node: TreeNode | null) => {
    e.preventDefault();
    e.stopPropagation();

    // Position menu with boundary safeguards
    const menuWidth = 260;
    const menuHeight = 360;
    const padding = 12;

    const x = Math.min(eventWindow(e).innerWidth - menuWidth - padding, Math.max(padding, e.clientX));
    const y = Math.min(eventWindow(e).innerHeight - menuHeight - padding, Math.max(padding, e.clientY));

    setContextMenu({ x, y, node });

    if (node) {
      const np = normPath(node.path);
      if (!highlightedPaths.has(np)) {
        setHighlightedPaths(new Set([np]));
        setLastFocusedPath(np);
      }
    }
  };

  // Mouse Drag Box Marquee Selection Handlers
  const handleMouseDownList = (e: React.MouseEvent) => {
    // Only left click initiates drag marquee
    if (e.button !== 0) return;

    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('.context-menu-box')) return;

    if (!listContainerRef.current) return;

    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
    setDragCurrent({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMoveList = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setDragCurrent({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUpList = () => {
    if (!isDragging || !dragStart || !dragCurrent) {
      setIsDragging(false);
      setDragStart(null);
      setDragCurrent(null);
      return;
    }

    // Calculate marquee bounding box coordinates
    const minX = Math.min(dragStart.x, dragCurrent.x);
    const maxX = Math.max(dragStart.x, dragCurrent.x);
    const minY = Math.min(dragStart.y, dragCurrent.y);
    const maxY = Math.max(dragStart.y, dragCurrent.y);

    const dragWidth = maxX - minX;
    const dragHeight = maxY - minY;

    // Only trigger if dragged box is larger than a minimal threshold (5px)
    if (dragWidth > 5 || dragHeight > 5) {
      const encapsulatedPaths: string[] = [];

      flatVisibleNodes.forEach(item => {
        const np = normPath(item.node.path);
        const el = rowRefs.current[np];
        if (el) {
          const r = el.getBoundingClientRect();
          const intersects = !(r.right < minX || r.left > maxX || r.bottom < minY || r.top > maxY);
          if (intersects) {
            encapsulatedPaths.push(np);
          }
        }
      });

      if (encapsulatedPaths.length > 0) {
        setSelectedPaths(prev => {
          const next = new Set(prev);
          if (dragMode === 'include') {
            encapsulatedPaths.forEach(p => next.add(p));
          } else {
            encapsulatedPaths.forEach(p => next.delete(p));
          }
          return next;
        });

        setHighlightedPaths(new Set(encapsulatedPaths));
        showToast(
          dragMode === 'include'
            ? `Selected ${encapsulatedPaths.length} folders with marquee`
            : `Deselected ${encapsulatedPaths.length} folders with marquee`
        );
      }
    }

    setIsDragging(false);
    setDragStart(null);
    setDragCurrent(null);
  };

  // Quick helper to select/deselect all subfolders for a parent node
  const handleSelectSubtreeAction = async (node: TreeNode, include: boolean) => {
    // If node has unloaded children, scan first
    let targetNode = node;
    if (node.handle && (!node.isLoaded || node.children.length === 0)) {
      targetNode = await expandNodeRecursively(node, 6);
    }

    const subtreePaths = collectSubtreePaths(targetNode);
    setSelectedPaths(prev => {
      const next = new Set(prev);
      subtreePaths.forEach(p => {
        if (include) next.add(p);
        else next.delete(p);
      });
      return next;
    });

    showToast(
      include 
        ? `Selected "${targetNode.name}" and all ${subtreePaths.length} subfolders`
        : `Deselected "${targetNode.name}" and all subfolders`
    );
  };

  // Invert selection under a subtree
  const handleInvertSubtreeAction = (node: TreeNode) => {
    const subtreePaths = collectSubtreePaths(node);
    setSelectedPaths(prev => {
      const next = new Set(prev);
      subtreePaths.forEach(p => {
        if (next.has(p)) next.delete(p);
        else next.add(p);
      });
      return next;
    });
    showToast(`Inverted selection for "${node.name}" subtree`);
  };

  // Select / Deselect all in a drive
  const handleDriveBulkSelect = (driveLetter: string, include: boolean) => {
    const root = treeRoots.find(r => r.driveLetter.toUpperCase() === driveLetter.toUpperCase());
    if (!root) return;

    const paths = collectSubtreePaths(root);
    setSelectedPaths(prev => {
      const next = new Set(prev);
      paths.forEach(p => {
        if (include) next.add(p);
        else next.delete(p);
      });
      return next;
    });

    showToast(include ? `Selected all folders on Drive ${driveLetter}:` : `Deselected all folders on Drive ${driveLetter}:`);
  };

  // Select All Discovered / Visible Folders
  const handleSelectAllVisible = () => {
    const allPaths = flatVisibleNodes.map(item => normPath(item.node.path));
    setSelectedPaths(prev => {
      const next = new Set(prev);
      allPaths.forEach(p => next.add(p));
      return next;
    });
    showToast(`Selected all ${allPaths.length} visible folders`);
  };

  // Deselect All Folders
  const handleDeselectAll = () => {
    setSelectedPaths(new Set());
    showToast('Cleared all folder selections');
  };

  // Copy to clipboard helper
  const handleCopyPath = (text: string, label = 'Path') => {
    void safeCopyToClipboard(text).then((copied) => {
      if (copied) showToast(`Copied ${label} "${text}" to clipboard`);
    });
  };

  const syncTextDraftToSelected = useCallback((rawText: string): string[] => {
    const parsed = Array.from(
      new Set(
        rawText
          .split(/\r?\n/)
          .map((line) => normPath(line))
          .filter(Boolean),
      ),
    );
    setSelectedPaths(new Set(parsed));
    return parsed;
  }, []);

  const handleSwitchPickerViewMode = (nextMode: 'graphical' | 'text') => {
    if (nextMode === pickerViewMode) return;
    if (nextMode === 'text') {
      const sorted = (Array.from(selectedPaths) as string[]).sort((a, b) => a.localeCompare(b));
      setTextDraft(sorted.join('\n'));
    } else {
      syncTextDraftToSelected(textDraft);
    }
    setPickerViewMode(nextMode);
  };

  // Final Save Handler
  const handleConfirmSave = () => {
    const sourceList: string[] =
      isMapFilterMode && pickerViewMode === 'text'
        ? syncTextDraftToSelected(textDraft)
        : (Array.from(selectedPaths) as string[]);

    const finalDirectories: string[] = sourceList
      .map((p: string) => normPath(p))
      .filter(Boolean)
      .sort((a: string, b: string) => b.localeCompare(a));

    if (isMapFilterMode && onSaveMapFolders) {
      onSaveMapFolders(finalDirectories);
      onClose();
      return;
    }

    const parsedThumbCount = Math.floor(Number(scrubThumbCountInput.trim()));
    const validThumbCount =
      Number.isFinite(parsedThumbCount) && parsedThumbCount >= 1 ? parsedThumbCount : 12;

    onSave(album.id, albumName.trim() || album.name, finalDirectories, {
      scrubThumbCount: validThumbCount,
    });
    onClose();
  };

  if (!isOpen) return null;

  // Calculation for marquee box CSS overlay
  const getMarqueeStyle = () => {
    if (!dragStart || !dragCurrent || !listContainerRef.current) return {};
    const containerRect = listContainerRef.current.getBoundingClientRect();

    const minX = Math.min(dragStart.x, dragCurrent.x) - containerRect.left + listContainerRef.current.scrollLeft;
    const maxX = Math.max(dragStart.x, dragCurrent.x) - containerRect.left + listContainerRef.current.scrollLeft;
    const minY = Math.min(dragStart.y, dragCurrent.y) - containerRect.top + listContainerRef.current.scrollTop;
    const maxY = Math.max(dragStart.y, dragCurrent.y) - containerRect.top + listContainerRef.current.scrollTop;

    return {
      left: `${minX}px`,
      top: `${minY}px`,
      width: `${maxX - minX}px`,
      height: `${maxY - minY}px`,
    };
  };

  const totalDiscoveredCount = flatVisibleNodes.length;

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-5 bg-black/80 animate-fade-in select-none">
      <div 
        className={`bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col w-full max-w-5xl h-[92vh] overflow-hidden relative ${
          isScanningTree ? "ds-processing-modal" : ""
        }`}
        onClick={(e) => {
          e.stopPropagation();
          if (contextMenu) setContextMenu(null);
        }}
      >
        {/* Toast Feedback Notification Banner */}
        {toastMessage && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-zinc-950/95 border border-blue-500/80 text-white px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2 font-mono text-xs animate-in fade-in slide-in-from-top-2 duration-150">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Top Modal Header */}
        <div data-font-group="modal_headers" className="flex items-center justify-between px-5 py-4 bg-zinc-950 border-b border-zinc-800 shrink-0 font-group-hover-highlight">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-white text-base font-bold font-mono uppercase tracking-wider">
                  {isMapFilterMode ? 'Map Folder Filter — Graphical Folder Selection' : 'Graphical Folder Selection'}
                </h3>
                <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded-full font-mono font-bold">
                  {isMapFilterMode ? 'Map Filter' : `${appDisplayVersion} Multi-Level Tree`}
                </span>
              </div>
              <p className="text-xs text-zinc-400 font-mono mt-0.5">
                {isMapFilterMode
                  ? 'Select a folder or click a higher-level parent folder to filter Map pins (or switch to Text Mode)'
                  : 'Visually explore, expand all subfolders, right-click, and select directories for album matching'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isMapFilterMode ? (
              <div className="flex items-center bg-zinc-900 border border-zinc-700 rounded-xl p-0.5">
                <button
                  type="button"
                  onClick={() => handleSwitchPickerViewMode('graphical')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold cursor-pointer transition-colors ${
                    pickerViewMode === 'graphical'
                      ? 'bg-emerald-600 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Graphical</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchPickerViewMode('text')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold cursor-pointer transition-colors ${
                    pickerViewMode === 'text'
                      ? 'bg-blue-600 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Text Mode</span>
                </button>
              </div>
            ) : onOpenSourceFolderManager ? (
              <button
                onClick={() => {
                  onClose();
                  onOpenSourceFolderManager();
                }}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-750 text-zinc-300 text-xs font-mono transition-colors cursor-pointer"
                title="Switch to raw text list editor"
              >
                <Edit3 className="w-3.5 h-3.5 text-blue-400" />
                <span>Text Mode</span>
              </button>
            ) : null}
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Controls Bar */}
        <div data-font-group="folder_picker_tree" className="p-4 bg-zinc-900/90 border-b border-zinc-800/80 space-y-3 shrink-0 font-group-hover-highlight">
          {/* Album Name Row (Album mode only) */}
          {!isMapFilterMode && (
          <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
            <label className="text-xs font-bold text-zinc-400 font-mono uppercase tracking-wider shrink-0 w-24">
              Album Name:
            </label>
            <input
              type="text"
              value={albumName}
              onChange={(e) => setAlbumName(e.target.value)}
              className="flex-1 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-sm font-semibold text-white focus:outline-none focus:border-blue-500 transition-colors"
              placeholder="Album Title..."
            />
            <div className="flex items-center gap-2 shrink-0 bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-1">
              <label
                htmlFor="album-scrub-thumb-count"
                className="text-[10px] font-bold text-zinc-400 font-mono uppercase tracking-wider whitespace-nowrap"
                title="Number of thumbnails shown along this album's Detailed View scrub bar (default: 12)"
              >
                Thumbnails:
              </label>
              <input
                id="album-scrub-thumb-count"
                type="number"
                min={1}
                step={1}
                value={scrubThumbCountInput}
                onChange={(e) => setScrubThumbCountInput(e.target.value)}
                onBlur={() => {
                  const parsed = Math.floor(Number(scrubThumbCountInput.trim()));
                  setScrubThumbCountInput(
                    Number.isFinite(parsed) && parsed >= 1 ? String(parsed) : '12'
                  );
                }}
                className="w-16 bg-transparent text-xs text-blue-400 font-mono font-bold text-right focus:outline-none"
                placeholder="12"
                title="Number of thumbnails on this album's scrub bar (default: 12)"
              />
            </div>
          </div>
          )}

          {/* Drive Authorization Row */}
          <div className="flex items-center justify-between gap-3 flex-wrap bg-zinc-950/60 p-2.5 rounded-xl border border-zinc-800/60">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-blue-400" />
                Authorized Drives:
              </span>

              {treeRoots.map(root => {
                const isAuthorized = !!root.handle;
                return (
                  <div
                    key={root.driveLetter}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono font-bold transition-all ${
                      isAuthorized
                        ? 'bg-emerald-950/30 text-emerald-300 border-emerald-800/50'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                    }`}
                  >
                    <HardDrive className={`w-3 h-3 ${isAuthorized ? 'text-emerald-400' : 'text-zinc-500'}`} />
                    <span>Drive {root.driveLetter}: {isAuthorized ? '(Authorized)' : '(Needs Auth)'}</span>
                    {!isAuthorized && (
                      <button
                        onClick={() => handleAuthorizeDriveClick(root.driveLetter)}
                        className="ml-1 px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold uppercase transition-colors cursor-pointer"
                        title={`Authorize access to Drive ${root.driveLetter}: root`}
                      >
                        Auth
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                onClick={() => reloadDriveHandles()}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-mono font-bold flex items-center gap-1.5 border border-zinc-700 transition-colors cursor-pointer"
                title="Rescan drives and refresh folder structure"
              >
                <RefreshCw className={`w-3 h-3 ${isScanningTree ? 'animate-spin text-blue-400' : ''}`} />
                <span>Rescan Tree</span>
              </button>
              <button
                onClick={() => handleAuthorizeDriveClick()}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold font-mono flex items-center gap-1.5 shadow-md shadow-blue-900/20 transition-all cursor-pointer active:scale-95"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Authorize Drive Root (+)</span>
              </button>
            </div>
          </div>

          {/* Tree Action Toolbar & Drag Mode Toggle */}
          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500 font-mono"
                placeholder="Search folders by name or path..."
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-2 text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Drag Box Mode Selector */}
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-1 gap-1">
              <span className="text-[10px] font-mono text-zinc-400 px-2 font-bold uppercase">
                Mouse Drag Mode:
              </span>
              <button
                onClick={() => setDragMode('include')}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  dragMode === 'include'
                    ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Drawing a box selects encapsulated folders"
              >
                <Plus className="w-3 h-3" />
                <span>Select (+)</span>
              </button>
              <button
                onClick={() => setDragMode('exclude')}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  dragMode === 'exclude'
                    ? 'bg-rose-600 text-white shadow-sm shadow-rose-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="Drawing a box deselects encapsulated folders"
              >
                <Minus className="w-3 h-3" />
                <span>Deselect (-)</span>
              </button>
            </div>

            {/* Tree Deep Expand All / Collapse All */}
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleExpandAll}
                disabled={isScanningTree}
                className="px-2.5 py-1.5 rounded-lg bg-blue-900/30 hover:bg-blue-900/50 text-blue-300 text-xs font-mono font-bold border border-blue-700/60 transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                title="Recursively discover and expand all subfolders across all authorized drives"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Expand All Drives</span>
              </button>
              <button
                onClick={handleCollapseAll}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-750 text-zinc-300 text-xs font-mono font-semibold border border-zinc-700 transition-colors cursor-pointer flex items-center gap-1.5"
                title="Collapse all subfolders to root level"
              >
                <Minimize2 className="w-3 h-3" />
                <span>Collapse All</span>
              </button>
            </div>
          </div>
        </div>

        {/* Shortcuts Guidance & Stats Banner */}
        <div className="px-5 py-2 bg-zinc-950/80 border-b border-zinc-850 flex items-center justify-between text-[11px] font-mono text-zinc-400 shrink-0 gap-3 overflow-x-auto">
          <div className="flex items-center gap-3 whitespace-nowrap">
            <span className="flex items-center gap-1 text-amber-400 font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Right-Click Menu Enabled</span>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1 text-blue-400 font-semibold">
              <BoxSelect className="w-3.5 h-3.5" />
              <span>Box Marquee Drag</span>
            </span>
            <span>•</span>
            <span><code className="text-zinc-200 bg-zinc-800 px-1 py-0.5 rounded">Shift + Click</code> Range</span>
            <span>•</span>
            <span><code className="text-zinc-200 bg-zinc-800 px-1 py-0.5 rounded">Ctrl + Click</code> Multi-Select</span>
            <span>•</span>
            <span><code className="text-zinc-200 bg-zinc-800 px-1 py-0.5 rounded">Double-Click</code> Expand Subdirectories</span>
          </div>

          <div className="flex items-center gap-3 shrink-0 font-bold">
            {isScanningTree && (
              <span className="text-blue-400 flex items-center gap-1.5 animate-pulse">
                <RefreshCw className="w-3 h-3 animate-spin" />
                {scanStatusText || 'Scanning...'}
              </span>
            )}
            <span className="text-zinc-400">
              Discovered: <span className="text-zinc-200">{totalDiscoveredCount}</span>
            </span>
            <span>•</span>
            <span>
              Selected: <span className="text-emerald-400 font-bold">{selectedPaths.size}</span>
            </span>
          </div>
        </div>

        {/* Inline Text Mode Editor (Map Folder Filter mode) */}
        {isMapFilterMode && pickerViewMode === 'text' ? (
          <div className="flex-1 min-h-0 flex flex-col p-4 gap-3 bg-zinc-950/60 overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-mono text-zinc-300">
                Enter one folder path per line (subfolders inside each folder are included automatically):
              </div>
              <button
                type="button"
                onClick={() => {
                  setTextDraft('');
                  setSelectedPaths(new Set());
                }}
                className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-mono cursor-pointer"
              >
                Clear Text
              </button>
            </div>
            <textarea
              value={textDraft}
              onChange={(e) => {
                setTextDraft(e.target.value);
                syncTextDraftToSelected(e.target.value);
              }}
              placeholder={`E:\\Trips\\2024\\Japan\nD:\\Camera\\Hawaii`}
              className="flex-1 min-h-[260px] w-full bg-zinc-950 border border-zinc-700 rounded-xl p-3 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-blue-500 resize-none"
            />
            {initialFocusPath && (
              <div className="text-[11px] font-mono text-amber-300/90 flex items-center gap-2 flex-wrap">
                <span>Source folder:</span>
                <code className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-amber-200 select-all">
                  {normPath(initialFocusPath)}
                </code>
              </div>
            )}
          </div>
        ) : (
        <div 
          ref={listContainerRef}
          onMouseDown={handleMouseDownList}
          onMouseMove={handleMouseMoveList}
          onMouseUp={handleMouseUpList}
          onContextMenu={(e) => handleContextMenu(e, null)}
          className="flex-1 overflow-y-auto p-4 space-y-1 bg-zinc-950/40 relative min-h-0 select-none cursor-default"
        >
          {/* Marquee Drag Box Overlay */}
          {isDragging && dragStart && dragCurrent && (
            <div 
              className={`absolute pointer-events-none z-30 border rounded-lg transition-all ${
                dragMode === 'include'
                  ? 'bg-emerald-500/20 border-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                  : 'bg-rose-500/20 border-rose-400 shadow-[0_0_15px_rgba(244,63,94,0.3)]'
              }`}
              style={getMarqueeStyle()}
            >
              <div className={`p-1 text-[9px] font-mono font-bold text-white uppercase tracking-wider flex items-center gap-1 ${
                dragMode === 'include' ? 'bg-emerald-600/80' : 'bg-rose-600/80'
              }`}>
                {dragMode === 'include' ? <Plus className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                <span>{dragMode === 'include' ? 'Select Mode' : 'Deselect Mode'}</span>
              </div>
            </div>
          )}

          {isScanningTree && treeRoots.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-zinc-500 py-12">
              <RefreshCw className="w-8 h-8 animate-spin text-blue-500 mb-2" />
              <span className="font-mono text-sm text-zinc-300 font-bold">Scanning hard drive directory handles...</span>
              <p className="text-xs text-zinc-500 font-mono mt-1">Discovering complete directory trees</p>
            </div>
          ) : flatVisibleNodes.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-zinc-500 py-12 space-y-2">
              <FolderClosed className="w-10 h-10 text-zinc-700" />
              <span className="font-mono text-sm text-zinc-400 font-bold">No directories found matching filter</span>
              <p className="text-xs text-zinc-600 font-mono">
                Authorize a drive above, click "Rescan Tree", or adjust search query to browse folders
              </p>
            </div>
          ) : (
            flatVisibleNodes.map((item) => {
              const { node, depth, hasChildren } = item;
              const np = normPath(node.path);
              const checkState = getNodeCheckState(node.path);
              const isHighlighted = highlightedPaths.has(np);
              const isFocusPulse = focusPulsePath === np;

              return (
                <div
                  key={np}
                  ref={(el) => { rowRefs.current[np] = el; }}
                  onClick={(e) => handleRowClick(e, node.path)}
                  onDoubleClick={(e) => handleRowDoubleClick(e, node)}
                  onContextMenu={(e) => handleContextMenu(e, node)}
                  className={`group relative flex items-center justify-between py-1.5 px-3 rounded-xl border transition-all duration-150 cursor-pointer ${
                    isFocusPulse
                      ? 'bg-blue-900/55 border-amber-400/90 shadow-md shadow-amber-950/40 ring-2 ring-amber-400/70'
                      : isHighlighted
                      ? 'bg-blue-900/40 border-blue-500/70 shadow-sm shadow-blue-950 ring-1 ring-blue-500/30'
                      : checkState === 'checked'
                      ? 'bg-zinc-900/90 border-emerald-500/40 hover:border-emerald-500/70'
                      : checkState === 'indeterminate'
                      ? 'bg-zinc-900/60 border-amber-500/30 hover:border-amber-500/60'
                      : 'bg-zinc-900/40 border-zinc-850 hover:border-zinc-750 hover:bg-zinc-900/80'
                  }`}
                  style={{
                    paddingLeft: `${Math.max(12, depth * 28 + 12)}px`
                  }}
                >
                  {/* Tree Indentation Visual Connector Arrows */}
                  {depth > 0 && (
                    <div 
                      className="absolute left-0 top-0 bottom-0 pointer-events-none flex items-center text-zinc-700"
                      style={{ left: `${(depth - 1) * 28 + 16}px` }}
                    >
                      <CornerDownRight className="w-3.5 h-3.5 text-zinc-700/80" />
                    </div>
                  )}

                  {/* Left Column: Expand Arrow, Checkbox, Icon, Folder Name */}
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {/* Expand / Collapse Chevron */}
                    {hasChildren ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleExpand(node.path);
                        }}
                        className="w-5 h-5 rounded hover:bg-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
                        title={node.isExpanded ? "Collapse Folder" : "Expand Folder"}
                      >
                        {node.isLoading ? (
                          <RefreshCw className="w-3 h-3 animate-spin text-blue-400" />
                        ) : node.isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-zinc-300" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-white" />
                        )}
                      </button>
                    ) : (
                      <div className="w-5 h-5 shrink-0" />
                    )}

                    {/* Interactive Checkbox */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePathSelection(node.path, e.shiftKey || e.ctrlKey || e.metaKey);
                      }}
                      className="shrink-0 cursor-pointer focus:outline-none"
                      title={
                        checkState === 'checked' 
                          ? 'Included in Album (Click to Exclude)' 
                          : checkState === 'indeterminate' 
                          ? 'Subfolders Included (Click to Toggle)' 
                          : 'Excluded from Album (Click to Include)'
                      }
                    >
                      {checkState === 'checked' ? (
                        <div className="w-4 h-4 rounded bg-emerald-500 border border-emerald-400 flex items-center justify-center text-black shadow-sm">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                      ) : checkState === 'indeterminate' ? (
                        <div className="w-4 h-4 rounded bg-amber-500/20 border border-amber-500 flex items-center justify-center text-amber-400">
                          <Minus className="w-3 h-3 stroke-[3]" />
                        </div>
                      ) : (
                        <div className="w-4 h-4 rounded bg-zinc-950 border border-zinc-700 group-hover:border-zinc-500 hover:bg-zinc-800 transition-colors" />
                      )}
                    </button>

                    {/* Folder Icon */}
                    <div className="shrink-0">
                      {depth === 0 ? (
                        <HardDrive className={`w-4 h-4 ${node.handle ? 'text-emerald-400' : 'text-blue-400'}`} />
                      ) : node.isExpanded ? (
                        <FolderOpen className="w-4 h-4 text-amber-400" />
                      ) : (
                        <FolderClosed className="w-4 h-4 text-amber-400/80" />
                      )}
                    </div>

                    {/* Folder Label and Path */}
                    <div className="min-w-0 flex-1 truncate font-mono text-xs flex items-center gap-1.5">
                      <span className={`font-bold tracking-tight ${checkState === 'checked' ? 'text-white' : 'text-zinc-300'}`}>
                        {node.name}
                      </span>
                      {node.children && node.children.length > 0 && (
                        <span className="text-[9px] bg-zinc-800 text-zinc-400 px-1 rounded-sm border border-zinc-700/60 font-mono">
                          {node.children.length} sub
                        </span>
                      )}
                      <span className="text-[10px] text-zinc-500 truncate font-normal">
                        ({node.path})
                      </span>
                    </div>
                  </div>

                  {/* Right Column: Quick Subfolder Controls */}
                  <div className="flex items-center gap-2 shrink-0 opacity-80 group-hover:opacity-100 transition-opacity">
                    {hasChildren && (
                      <div className="flex items-center gap-1 bg-zinc-950/80 p-0.5 rounded-lg border border-zinc-800">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSubtreeAction(node, true);
                          }}
                          className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/60 border border-emerald-800/40 transition-colors cursor-pointer"
                          title="Select all subfolders under this folder"
                        >
                          + All Sub
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSubtreeAction(node, false);
                          }}
                          className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-rose-950/40 text-rose-300 hover:bg-rose-900/60 border border-rose-800/40 transition-colors cursor-pointer"
                          title="Deselect all subfolders under this folder"
                        >
                          - All Sub
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
        )}

        {/* Custom Context Menu Overlay */}
        {contextMenu && (
          <div
            className="context-menu-box fixed z-[200] bg-zinc-950 border border-zinc-750 shadow-2xl rounded-2xl py-1.5 w-64 text-xs font-mono text-zinc-300 animate-in fade-in zoom-in-95 duration-100 divide-y divide-zinc-850 select-none"
            style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Context Header */}
            {contextMenu.node ? (
              <div className="px-3 py-2 bg-zinc-900/90 rounded-t-xl mb-1 flex items-center gap-2 border-b border-zinc-800">
                {contextMenu.node.parentPath === null ? (
                  <HardDrive className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-white truncate text-[11px]">
                    {contextMenu.node.name}
                  </div>
                  <div className="text-[9px] text-zinc-400 truncate">
                    {contextMenu.node.path}
                  </div>
                </div>
              </div>
            ) : (
              <div className="px-3 py-1.5 font-bold text-zinc-400 text-[10px] uppercase tracking-wider">
                Directory Tree Actions
              </div>
            )}

            {/* Target Folder Actions (if right-clicked a node) */}
            {contextMenu.node && (
              <div className="py-1 space-y-0.5">
                {/* Select / Deselect Single */}
                <button
                  onClick={() => {
                    handleTogglePathSelection(contextMenu.node!.path);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 hover:text-white flex items-center justify-between transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    {selectedPaths.has(normPath(contextMenu.node.path)) ? (
                      <FolderX className="w-3.5 h-3.5 text-rose-400" />
                    ) : (
                      <FolderCheck className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    <span>{selectedPaths.has(normPath(contextMenu.node.path)) ? 'Deselect Folder' : 'Select Folder'}</span>
                  </span>
                  <span className="text-[9px] text-zinc-500 font-sans">Space</span>
                </button>

                {/* Select Folder & All Subfolders */}
                <button
                  onClick={() => {
                    handleSelectSubtreeAction(contextMenu.node!, true);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-emerald-300 hover:text-emerald-200 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Select Folder & All Subfolders</span>
                </button>

                {/* Deselect Folder & All Subfolders */}
                <button
                  onClick={() => {
                    handleSelectSubtreeAction(contextMenu.node!, false);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-rose-300 hover:text-rose-200 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <MinusSquare className="w-3.5 h-3.5 text-rose-400" />
                  <span>Deselect Folder & Subfolders</span>
                </button>

                {/* Invert Selection in Subtree */}
                <button
                  onClick={() => {
                    handleInvertSubtreeAction(contextMenu.node!);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-amber-300 hover:text-amber-200 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-amber-400" />
                  <span>Invert Selection in Subfolder</span>
                </button>
              </div>
            )}

            {/* Folder Subtree Expansion Actions */}
            {contextMenu.node && (
              <div className="py-1 space-y-0.5">
                <button
                  onClick={() => {
                    handleToggleSubtreeExpand(contextMenu.node!.path, true);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
                  <span>Expand Folder & Subfolders</span>
                </button>
                <button
                  onClick={() => {
                    handleToggleSubtreeExpand(contextMenu.node!.path, false);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Collapse Folder & Subfolders</span>
                </button>
              </div>
            )}

            {/* Drive Level Bulk Actions (if right-clicked node) */}
            {contextMenu.node && (
              <div className="py-1 space-y-0.5">
                <button
                  onClick={() => {
                    handleDriveBulkSelect(contextMenu.node!.driveLetter, true);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-emerald-300 hover:text-emerald-200 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Select All on Drive {contextMenu.node.driveLetter}:</span>
                </button>
                <button
                  onClick={() => {
                    handleDriveBulkSelect(contextMenu.node!.driveLetter, false);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-rose-300 hover:text-rose-200 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <FolderX className="w-3.5 h-3.5 text-rose-400" />
                  <span>Deselect All on Drive {contextMenu.node.driveLetter}:</span>
                </button>
              </div>
            )}

            {/* Path & Clipboard Actions */}
            {contextMenu.node && (
              <div className="py-1 space-y-0.5">
                <button
                  onClick={() => {
                    handleCopyPath(contextMenu.node!.path, 'Path');
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-blue-400" />
                  <span>Copy Full Path</span>
                </button>
                <button
                  onClick={() => {
                    handleCopyPath(contextMenu.node!.name, 'Folder Name');
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Copy Folder Name</span>
                </button>
              </div>
            )}

            {/* Global Tree Actions */}
            <div className="py-1 space-y-0.5">
              <button
                onClick={() => {
                  handleSelectAllVisible();
                  setContextMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-emerald-400 hover:text-emerald-300 flex items-center gap-2 transition-colors cursor-pointer font-semibold"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Select All Visible Folders</span>
              </button>
              <button
                onClick={() => {
                  handleDeselectAll();
                  setContextMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-rose-400 hover:text-rose-300 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Deselect All Folders</span>
              </button>
              <button
                onClick={() => {
                  handleExpandAll();
                  setContextMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-blue-300 hover:text-blue-200 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Expand All Drives & Folders</span>
              </button>
              <button
                onClick={() => {
                  handleCollapseAll();
                  setContextMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-zinc-400 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Collapse All</span>
              </button>
              <button
                onClick={() => {
                  reloadDriveHandles();
                  setContextMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-zinc-850 text-zinc-300 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-blue-400" />
                <span>Rescan / Refresh Entire Tree</span>
              </button>
            </div>
          </div>
        )}

        {/* Bottom Modal Actions Footer */}
        <div className="px-5 py-4 bg-zinc-950 border-t border-zinc-800 flex items-center justify-between gap-4 shrink-0 flex-wrap">
          <div className="flex items-center gap-3">
            <button
              onClick={handleDeselectAll}
              className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs font-mono font-semibold border border-zinc-800 transition-colors cursor-pointer"
            >
              Clear All Selection
            </button>
            <span className="text-xs font-mono text-zinc-400">
              <span className="text-emerald-400 font-bold">{selectedPaths.size}</span> directories mapped
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={handleConfirmSave}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold uppercase tracking-wider shadow-lg shadow-emerald-900/20 flex items-center gap-2 transition-all cursor-pointer active:scale-95"
            >
              <Save className="w-4 h-4" />
              <span>
                {saveButtonLabel ||
                  (isMapFilterMode
                    ? 'Save & Apply Map Folder Filter'
                    : 'Save & Apply Album Folders')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GraphicalFolderPickerModal;
