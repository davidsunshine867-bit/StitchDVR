import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Bookmark,
  BookmarkMinus,
  CheckSquare,
  Clock,
  Copy,
  Crosshair,
  ExternalLink,
  FileVideo,
  Flag,
  FolderOpen,
  FolderPlus,
  Gauge,
  HardDrive,
  Image as ImageIcon,
  Info,
  ListPlus,
  MapPin,
  MoreHorizontal,
  Pencil,
  Play,
  PlaySquare,
  RefreshCw,
  SkipForward,
  Square,
  Trash2,
} from "lucide-react";
import {
  ContextMenuExtraAction,
  ContextMenuHandlers,
  ContextMenuTarget,
  normalizeContextPathForDisplay,
} from "../contextMenuTypes";
import type { VideoFile } from "../types";
import { isTauriDesktop } from "../platformFs";
import { isPhoto, safeCopyToClipboard } from "../utils";
import { requestOpenLocationOnMap } from "../gpsUtils";
import { getEffectiveGpsCoords } from "../mediaDetailsCache";
import { getAnyCachedGpsCoordsForVideo } from "../gpsIndexStore";
import { showAppToast } from "../toastUtils";
import { showInExplorer } from "../showInExplorer";
import { findBookmarkByPath, removeBookmark } from "../bookmarksUtils";
import { useAllAlbums } from "../context/AlbumsContext";
import { getAlbumsForFlag } from "../flagAlbums";
import { topLayerPortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";
import { ActiveContextModal } from "./ContextActionModals";

interface ContextMenuProps {
  x: number;
  y: number;
  target: ContextMenuTarget;
  onClose: () => void;
  onOpenModal: (modal: ActiveContextModal) => void;
  handlers: ContextMenuHandlers;
}

type BuiltMenuItem =
  | { kind: "separator"; id: string }
  | {
      kind: "action";
      id: string;
      label: string;
      icon: React.ReactNode;
      disabled?: boolean;
      accent?: "default" | "blue" | "emerald" | "amber" | "cyan" | "red";
      shortcut?: string;
      onSelect: () => void;
    };

const renderExtraIcon = (icon?: ContextMenuExtraAction["icon"]) => {
  switch (icon) {
    case "play":
      return <Play className="w-3.5 h-3.5 text-blue-400" />;
    case "folder":
      return <FolderOpen className="w-3.5 h-3.5 text-amber-400" />;
    case "check":
      return <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />;
    case "square":
      return <Square className="w-3.5 h-3.5 text-red-400" />;
    case "clock":
      return <Clock className="w-3.5 h-3.5 text-amber-400" />;
    case "rife":
      return <Gauge className="w-3.5 h-3.5 text-blue-400" />;
    case "copy":
      return <Copy className="w-3.5 h-3.5 text-zinc-400" />;
    case "bookmark":
      return <Bookmark className="w-3.5 h-3.5 text-cyan-400" />;
    default:
      return <Info className="w-3.5 h-3.5 text-zinc-400" />;
  }
};

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  target,
  onClose,
  onOpenModal,
  handlers,
}) => {
  const surfaceWin = useSurfaceWindow();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>({
    left: x,
    top: y,
  });
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isAlbumListOpen, setIsAlbumListOpen] = useState(false);
  const allAlbums = useAllAlbums();
  const ownAlbums = useMemo(() => {
    if (target.type !== "file") return [];
    const video =
      target.video ?? ({ name: target.name, absolutePath: target.path, file: { name: target.name } } as unknown as VideoFile);
    return getAlbumsForFlag(video, allAlbums, null, [...(target.albumIds ?? []), ...(target.albumId ? [target.albumId] : [])]);
  }, [target, allAlbums]);
  const isDesktop = isTauriDesktop();
  const displayPath = normalizeContextPathForDisplay(target.path) || target.name;
  const existingBookmark = findBookmarkByPath(target.path, target.type);

  const items = useMemo<BuiltMenuItem[]>(() => {
    const copyPath = async (text: string, label: string) => {
      const ok = await safeCopyToClipboard(text);
      showAppToast({
        variant: ok ? "success" : "error",
        title: ok ? "Copied to Clipboard" : "Clipboard Error",
        message: ok ? `${label}: ${text}` : "Unable to copy path to clipboard.",
      });
    };

    const list: BuiltMenuItem[] = [];

    if (target.type === "drive") {
      list.push({
        kind: "action",
        id: "drive-open-stitch",
        label: "Browse Drive in StitchDVR",
        icon: <HardDrive className="w-3.5 h-3.5 text-emerald-400" />,
        accent: "emerald",
        onSelect: () => {
          onClose();
          if (target.onOpenBrowse) target.onOpenBrowse();
          else void handlers.onOpenDriveOrFolder(target);
        },
      });
      if (isDesktop) {
        list.push({
          kind: "action",
          id: "drive-explorer",
          label: "Open in Windows Explorer",
          icon: <ExternalLink className="w-3.5 h-3.5 text-zinc-300" />,
          onSelect: () => {
            onClose();
            void showInExplorer(target.path, false);
          },
        });
      }
      list.push({
        kind: "action",
        id: "drive-copy",
        label: "Copy Path",
        icon: <Copy className="w-3.5 h-3.5 text-zinc-400" />,
        onSelect: () => {
          onClose();
          void copyPath(displayPath, "Drive path");
        },
      });
      list.push({ kind: "separator", id: "sep-drive-1" });
      list.push({
        kind: "action",
        id: "drive-album",
        label: "Add to Album…",
        icon: <FolderPlus className="w-3.5 h-3.5 text-blue-400" />,
        onSelect: () => {
          onClose();
          onOpenModal({ kind: "addToAlbum", target });
        },
      });
      if (existingBookmark) {
        list.push({
          kind: "action",
          id: "drive-edit-bm",
          label: "Edit Bookmark…",
          icon: <Bookmark className="w-3.5 h-3.5 text-cyan-400 fill-current" />,
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "bookmark", target, existing: existingBookmark });
          },
        });
        list.push({
          kind: "action",
          id: "drive-remove-bm",
          label: "Remove from Bookmarks",
          icon: <BookmarkMinus className="w-3.5 h-3.5 text-zinc-400" />,
          onSelect: () => {
            onClose();
            removeBookmark(existingBookmark.id);
            showAppToast({
              variant: "info",
              title: "Bookmark Removed",
              message: target.name,
            });
          },
        });
      } else {
        list.push({
          kind: "action",
          id: "drive-add-bm",
          label: "Add to Bookmarks…",
          icon: <Bookmark className="w-3.5 h-3.5 text-cyan-400" />,
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "bookmark", target });
          },
        });
      }
      list.push({ kind: "separator", id: "sep-drive-2" });
      list.push({
        kind: "action",
        id: "drive-refresh",
        label: "Scan / Refresh Drive",
        icon: <RefreshCw className="w-3.5 h-3.5 text-blue-400" />,
        onSelect: () => {
          onClose();
          if (target.onRefreshTarget) void target.onRefreshTarget();
          void handlers.onRescanDriveOrFolder(target);
        },
      });
      list.push({
        kind: "action",
        id: "drive-info",
        label: "Drive Info / Properties",
        icon: <Info className="w-3.5 h-3.5 text-zinc-300" />,
        onSelect: () => {
          onClose();
          onOpenModal({ kind: "driveInfo", target });
        },
      });
    } else if (target.type === "folder") {
      list.push({
        kind: "action",
        id: "folder-open",
        label: "Open / Browse Folder",
        icon: <FolderOpen className="w-3.5 h-3.5 text-amber-400" />,
        accent: "amber",
        onSelect: () => {
          onClose();
          if (target.onOpenBrowse) target.onOpenBrowse();
          else void handlers.onOpenDriveOrFolder(target);
        },
      });
      list.push({
        kind: "action",
        id: "folder-play-all",
        label: "Play All in Folder",
        icon: <PlaySquare className="w-3.5 h-3.5 text-blue-400" />,
        accent: "blue",
        onSelect: () => {
          onClose();
          void handlers.onPlayFolderAll(target);
        },
      });
      if (isDesktop) {
        list.push({
          kind: "action",
          id: "folder-explorer",
          label: "Open in Windows Explorer",
          icon: <ExternalLink className="w-3.5 h-3.5 text-zinc-300" />,
          onSelect: () => {
            onClose();
            void showInExplorer(target.path, false);
          },
        });
      }
      list.push({
        kind: "action",
        id: "folder-copy",
        label: "Copy Path",
        icon: <Copy className="w-3.5 h-3.5 text-zinc-400" />,
        onSelect: () => {
          onClose();
          void copyPath(displayPath, "Folder path");
        },
      });
      list.push({ kind: "separator", id: "sep-folder-1" });
      list.push({
        kind: "action",
        id: "folder-album",
        label: "Add to Album…",
        icon: <FolderPlus className="w-3.5 h-3.5 text-blue-400" />,
        onSelect: () => {
          onClose();
          onOpenModal({ kind: "addToAlbum", target });
        },
      });
      if (existingBookmark) {
        list.push({
          kind: "action",
          id: "folder-edit-bm",
          label: "Edit Bookmark…",
          icon: <Bookmark className="w-3.5 h-3.5 text-cyan-400 fill-current" />,
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "bookmark", target, existing: existingBookmark });
          },
        });
        list.push({
          kind: "action",
          id: "folder-remove-bm",
          label: "Remove from Bookmarks",
          icon: <BookmarkMinus className="w-3.5 h-3.5 text-zinc-400" />,
          onSelect: () => {
            onClose();
            removeBookmark(existingBookmark.id);
            showAppToast({
              variant: "info",
              title: "Bookmark Removed",
              message: target.name,
            });
          },
        });
      } else {
        list.push({
          kind: "action",
          id: "folder-add-bm",
          label: "Add to Bookmarks…",
          icon: <Bookmark className="w-3.5 h-3.5 text-cyan-400" />,
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "bookmark", target });
          },
        });
      }
      list.push({
        kind: "action",
        id: "folder-refresh",
        label: "Scan / Refresh Folder",
        icon: <RefreshCw className="w-3.5 h-3.5 text-blue-400" />,
        onSelect: () => {
          onClose();
          if (target.onRefreshTarget) void target.onRefreshTarget();
          void handlers.onRescanDriveOrFolder(target);
        },
      });

      if (isDesktop) {
        list.push({ kind: "separator", id: "sep-folder-2" });
        list.push({
          kind: "action",
          id: "folder-rename",
          label: "Rename Folder…",
          icon: <Pencil className="w-3.5 h-3.5 text-amber-400" />,
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "rename", target });
          },
        });
        list.push({
          kind: "action",
          id: "folder-delete",
          label: "Delete Folder…",
          icon: <Trash2 className="w-3.5 h-3.5 text-red-400" />,
          accent: "red",
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "delete", target });
          },
        });
      }
    } else {
      const isPic =
        target.mediaType === "photo" ||
        (target.video ? isPhoto(target.video.file as any) : false);

      list.push({
        kind: "action",
        id: "file-play",
        label: isPic ? "Open Photo" : "Play",
        icon: <Play className="w-3.5 h-3.5 text-blue-400 fill-current" />,
        accent: "blue",
        onSelect: () => {
          onClose();
          if (target.onPlayPrimary) target.onPlayPrimary();
          else void handlers.onPlayFile(target);
        },
      });
      if (handlers.onPlayUndocked) {
        list.push({
          kind: "action",
          id: "file-play-undocked",
          label: isPic ? "Open in Undocked Player" : "Play in Undocked Player",
          icon: <ExternalLink className="w-3.5 h-3.5 text-blue-300" />,
          onSelect: () => {
            onClose();
            void handlers.onPlayUndocked?.(target);
          },
        });
      }
      list.push({
        kind: "action",
        id: "file-play-next",
        label: "Play Next",
        icon: <SkipForward className="w-3.5 h-3.5 text-emerald-400" />,
        onSelect: () => {
          onClose();
          handlers.onPlayNext(target);
        },
      });
      list.push({
        kind: "action",
        id: "file-add-queue",
        label: "Add to Queue",
        icon: <ListPlus className="w-3.5 h-3.5 text-emerald-400" />,
        onSelect: () => {
          onClose();
          handlers.onAddToQueue(target);
        },
      });
      list.push({
        kind: "action",
        id: "file-add-flag",
        label: "Add Flag…",
        icon: <Flag className="w-3.5 h-3.5 text-emerald-400 fill-current" />,
        accent: "emerald",
        onSelect: () => {
          onClose();
          onOpenModal({ kind: "addFlag", target });
        },
      });
      list.push({ kind: "separator", id: "sep-file-1" });
      if (ownAlbums.length > 0) {
        const openIn = (album: (typeof ownAlbums)[number]) => {
          onClose();
          void handlers.onOpenInAlbum(target, album);
        };
        list.push({
          kind: "action",
          id: "file-open-album",
          label: ownAlbums.length === 1 ? `Open in Album: ${ownAlbums[0].name}` : `Open in Album (${ownAlbums.length})`,
          icon: <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />,
          accent: "emerald",
          onSelect: () => {
            if (ownAlbums.length === 1) openIn(ownAlbums[0]);
            else setIsAlbumListOpen((prev) => !prev);
          },
        });
        if (isAlbumListOpen && ownAlbums.length > 1) {
          for (const album of ownAlbums) {
            list.push({
              kind: "action",
              id: `file-open-album-${album.id}`,
              label: album.name,
              icon: <FolderOpen className="w-3.5 h-3.5 ml-4 text-zinc-400" />,
              accent: "emerald",
              onSelect: () => openIn(album),
            });
          }
        }
      }
      if (!target.isOnMap) {
        list.push({
          kind: "action",
          id: "file-open-map",
          label: "Open in Map",
          icon: <MapPin className="w-3.5 h-3.5 text-emerald-400" />,
          accent: "emerald",
          onSelect: () => {
            onClose();
            void handlers.onOpenOnMap(target);
          },
        });
      }
      list.push({
        kind: "action",
        id: "file-pick-gps",
        label: "Pick / Move GPS Pin…",
        icon: <Crosshair className="w-3.5 h-3.5 text-sky-400" />,
        accent: "blue",
        onSelect: () => {
          const vid =
            target.video ||
            ({
              id: target.path || target.name,
              name: target.name,
              absolutePath: target.path,
              url: "",
              duration: 0,
              startTime: 0,
              lastModified: 0,
              size: 0,
              gps: null,
            } as any);
          const existingCoords =
            getEffectiveGpsCoords(vid) ||
            getAnyCachedGpsCoordsForVideo(vid)?.coords ||
            null;
          onClose();
          requestOpenLocationOnMap(vid.id || null, existingCoords, {
            pickGps: true,
            video: vid,
          });
        },
      });
      list.push({
        kind: "action",
        id: "file-album",
        label: "Add to Album…",
        icon: <FolderPlus className="w-3.5 h-3.5 text-blue-400" />,
        onSelect: () => {
          onClose();
          onOpenModal({ kind: "addToAlbum", target });
        },
      });
      if (existingBookmark) {
        list.push({
          kind: "action",
          id: "file-edit-bm",
          label: "Edit Bookmark…",
          icon: <Bookmark className="w-3.5 h-3.5 text-cyan-400 fill-current" />,
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "bookmark", target, existing: existingBookmark });
          },
        });
        list.push({
          kind: "action",
          id: "file-remove-bm",
          label: "Remove from Bookmarks",
          icon: <BookmarkMinus className="w-3.5 h-3.5 text-zinc-400" />,
          onSelect: () => {
            onClose();
            removeBookmark(existingBookmark.id);
            showAppToast({
              variant: "info",
              title: "Bookmark Removed",
              message: target.name,
            });
          },
        });
      } else {
        list.push({
          kind: "action",
          id: "file-add-bm",
          label: "Add to Bookmarks…",
          icon: <Bookmark className="w-3.5 h-3.5 text-cyan-400" />,
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "bookmark", target });
          },
        });
      }
      if (isDesktop && target.path) {
        list.push({
          kind: "action",
          id: "file-reveal",
          label: "Reveal in Windows Explorer",
          icon: <FolderOpen className="w-3.5 h-3.5 text-amber-400" />,
          onSelect: () => {
            onClose();
            void showInExplorer(target.path, true);
          },
        });
      }
      list.push({
        kind: "action",
        id: "file-copy",
        label: "Copy Path",
        icon: <Copy className="w-3.5 h-3.5 text-zinc-400" />,
        onSelect: () => {
          onClose();
          void copyPath(displayPath, "File path");
        },
      });
      list.push({ kind: "separator", id: "sep-file-2" });
      if (!isPic && target.video) {
        list.push({
          kind: "action",
          id: "file-rife",
          label: "Export with LiquidFlow (RIFE)…",
          icon: <Gauge className="w-3.5 h-3.5 text-blue-400" />,
          accent: "blue",
          onSelect: () => {
            const vid = target.video!;
            onClose();
            handlers.onOpenRifeExport(vid);
          },
        });
      }
      list.push({
        kind: "action",
        id: "file-info",
        label: "Media Info / Properties",
        icon: <Info className="w-3.5 h-3.5 text-zinc-300" />,
        onSelect: () => {
          onClose();
          onOpenModal({ kind: "mediaInfo", target });
        },
      });

      if (isDesktop && target.path) {
        list.push({ kind: "separator", id: "sep-file-3" });
        list.push({
          kind: "action",
          id: "file-rename",
          label: "Rename File…",
          icon: <Pencil className="w-3.5 h-3.5 text-amber-400" />,
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "rename", target });
          },
        });
        list.push({
          kind: "action",
          id: "file-delete",
          label: "Delete File…",
          icon: <Trash2 className="w-3.5 h-3.5 text-red-400" />,
          accent: "red",
          onSelect: () => {
            onClose();
            onOpenModal({ kind: "delete", target });
          },
        });
      }
    }

    const pushOwnActions = (to: BuiltMenuItem[], actions: ContextMenuExtraAction[]) => {
      for (const extra of actions) {
        if (extra.dividerBefore) {
          to.push({ kind: "separator", id: `sep-extra-${extra.id}` });
        }
        to.push({
          kind: "action",
          id: `extra-${extra.id}`,
          label: extra.label,
          icon: renderExtraIcon(extra.icon),
          accent: extra.accent,
          disabled: extra.disabled,
          onSelect: () => {
            onClose();
            extra.onClick();
          },
        });
      }
    };
    if (target.extraActions && target.extraActions.length > 0) {
      list.push({ kind: "separator", id: "sep-extras" });
      pushOwnActions(list, target.extraActions);
    }

    if (!target.mainActions) return list;
    const switchTo = (isMore: boolean): BuiltMenuItem => ({
      kind: "action",
      id: "more-options",
      label: isMore ? "More Options" : "Back",
      icon: isMore ? <MoreHorizontal className="w-3.5 h-3.5 text-zinc-300" /> : <ArrowLeft className="w-3.5 h-3.5 text-zinc-300" />,
      onSelect: () => {
        setIsMoreOpen(isMore);
        setFocusedIndex(0);
      },
    });
    if (isMoreOpen) return [switchTo(false), { kind: "separator", id: "sep-back" }, ...list];
    const short: BuiltMenuItem[] = [];
    pushOwnActions(short, target.mainActions);
    return [...short, { kind: "separator", id: "sep-more" }, switchTo(true)];
  }, [target, displayPath, existingBookmark, isDesktop, handlers, onClose, onOpenModal, isMoreOpen, ownAlbums, isAlbumListOpen]);

  const actionableIndices = useMemo(
    () =>
      items
        .map((it, idx) => (it.kind === "action" && !it.disabled ? idx : -1))
        .filter((idx) => idx >= 0),
    [items],
  );

  // Measure actual rendered size to clamp away from viewport edges
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    let nextLeft = x;
    let nextTop = y;
    if (nextLeft + rect.width + pad > surfaceWin.innerWidth) {
      nextLeft = Math.max(pad, x - rect.width);
    }
    if (nextLeft + rect.width + pad > surfaceWin.innerWidth) {
      nextLeft = Math.max(pad, surfaceWin.innerWidth - rect.width - pad);
    }
    if (nextTop + rect.height + pad > surfaceWin.innerHeight) {
      nextTop = Math.max(pad, y - rect.height);
    }
    if (nextTop + rect.height + pad > surfaceWin.innerHeight) {
      nextTop = Math.max(pad, surfaceWin.innerHeight - rect.height - pad);
    }
    setCoords({ left: Math.max(pad, nextLeft), top: Math.max(pad, nextTop) });
  }, [x, y, items, surfaceWin]);

  // Not in the effect below, which also runs when the pointer moves over another item.
  useEffect(() => setFocusedIndex(target.mainActions ? 0 : -1), [target]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      onClose();
    };
    const onBlur = () => onClose();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (actionableIndices.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        const curPos = actionableIndices.indexOf(focusedIndex);
        const nextPos = curPos < 0 ? 0 : (curPos + 1) % actionableIndices.length;
        setFocusedIndex(actionableIndices[nextPos]);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        const curPos = actionableIndices.indexOf(focusedIndex);
        const nextPos =
          curPos <= 0 ? actionableIndices.length - 1 : curPos - 1;
        setFocusedIndex(actionableIndices[nextPos]);
      } else if (e.key === "Home") {
        e.preventDefault();
        setFocusedIndex(actionableIndices[0]);
      } else if (e.key === "End") {
        e.preventDefault();
        setFocusedIndex(actionableIndices[actionableIndices.length - 1]);
      } else if (e.key === "Enter" && focusedIndex >= 0) {
        const item = items[focusedIndex];
        if (item && item.kind === "action" && !item.disabled) {
          e.preventDefault();
          e.stopPropagation();
          item.onSelect();
        }
      } else if (e.key === "Backspace" && target.mainActions) {
        e.preventDefault();
        e.stopPropagation();
        if (isMoreOpen) setIsMoreOpen(false);
        else onClose();
      }
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    surfaceWin.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      surfaceWin.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose, actionableIndices, focusedIndex, items, surfaceWin, target, isMoreOpen]);

  const HeaderIcon =
    target.type === "drive" ? (
      <HardDrive className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    ) : target.type === "folder" ? (
      <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
    ) : target.mediaType === "photo" ? (
      <ImageIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    ) : (
      <FileVideo className="w-3.5 h-3.5 text-blue-400 shrink-0" />
    );

  const menuElement = (
    <div
      ref={menuRef}
      role="menu"
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        maxHeight: "calc(100vh - 16px)",
      }}
      data-context-menu
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed z-[250] overflow-y-auto bg-zinc-950/98 backdrop-blur-md border border-zinc-800 rounded-xl shadow-2xl p-1.5 text-xs text-zinc-200 select-none animate-in fade-in duration-75"
    >
      {/* A section: the glow themes outline every div directly inside a fixed one. */}
      <section className="w-60" style={{ zoom: target.menuScale }}>
      <div className="px-2.5 py-1.5 border-b border-zinc-900 mb-1 flex items-center gap-2">
        {HeaderIcon}
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-white truncate text-[11px]" title={target.name}>
            {target.name}
          </div>
          {displayPath !== target.name && !target.mainActions && (
            <div
              className="font-mono text-[10px] text-zinc-500 truncate"
              title={displayPath}
            >
              {displayPath}
            </div>
          )}
        </div>
      </div>

      {items.map((item, idx) => {
        if (item.kind === "separator") {
          return <div key={item.id} className="my-1 border-t border-zinc-900" />;
        }

        const isFocused = focusedIndex === idx;
        const accentHover =
          item.accent === "red"
            ? "hover:bg-red-950/60 hover:text-red-200"
            : item.accent === "blue"
            ? "hover:bg-blue-950/60 hover:text-blue-200"
            : item.accent === "emerald"
            ? "hover:bg-emerald-950/60 hover:text-emerald-200"
            : item.accent === "amber"
            ? "hover:bg-amber-950/50 hover:text-amber-200"
            : "hover:bg-zinc-900 hover:text-white";

        return (
          <button
            key={item.id}
            role="menuitem"
            type="button"
            disabled={item.disabled}
            onMouseEnter={() => setFocusedIndex(idx)}
            onClick={() => {
              if (!item.disabled) item.onSelect();
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${accentHover} ${
              isFocused ? "bg-zinc-800/90 text-white" : ""
            }`}
          >
            <span className="shrink-0">{item.icon}</span>
            <span className="flex-1 truncate" title={item.label}>{item.label}</span>
          </button>
        );
      })}
      </section>
    </div>
  );

  if (typeof document === "undefined") return menuElement;
  return createPortal(menuElement, topLayerPortalTarget(surfaceWin));
};
