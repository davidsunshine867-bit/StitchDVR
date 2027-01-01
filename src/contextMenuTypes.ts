import { Album, VideoFile } from "./types";
import { SystemDriveInfo } from "./platformFs";

export type ContextMenuTargetType = "drive" | "folder" | "file";

export interface ContextMenuExtraAction {
  id: string;
  label: string;
  icon?:
    | "play"
    | "folder"
    | "check"
    | "square"
    | "clock"
    | "rife"
    | "copy"
    | "bookmark"
    | "info";
  accent?: "default" | "blue" | "emerald" | "amber" | "red";
  disabled?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

export interface ContextMenuTarget {
  type: ContextMenuTargetType;
  path: string;
  name: string;
  label?: string;
  mediaType?: "video" | "photo";
  driveInfo?: SystemDriveInfo;
  video?: VideoFile;
  videosInScope?: VideoFile[];
  albumId?: string;
  /** Albums known to hold this file, also when they hold it at another path. */
  albumIds?: string[];
  selectedCount?: number;
  selectedVideos?: VideoFile[];
  includeSubfoldersDefault?: boolean;
  sourceView?: string;
  browserFolderHandle?: FileSystemDirectoryHandle;
  browserFileHandle?: FileSystemFileHandle;
  onOpenBrowse?: () => void;
  onPlayPrimary?: () => void;
  onRefreshTarget?: () => void | Promise<void>;
  onAfterRename?: (oldPath: string, newPath: string, newName: string) => void;
  onAfterDelete?: (deletedPath: string) => void;
  /** Where in the video a flag starts, when it is playing where it was right-clicked. */
  flagOffsetSec?: number;
  /** The item is already shown on the map. */
  isOnMap?: boolean;
  extraActions?: ContextMenuExtraAction[];
  /** When given, the menu shows only these, with everything else behind "More Options". */
  mainActions?: ContextMenuExtraAction[];
  /** Makes the menu larger, for a TV; 1 is the usual size. */
  menuScale?: number;
}

export interface ContextMenuHandlers {
  onOpenDriveOrFolder: (target: ContextMenuTarget) => void | Promise<void>;
  onPlayFolderAll: (target: ContextMenuTarget) => void | Promise<void>;
  onPlayFile: (target: ContextMenuTarget) => void | Promise<void>;
  /** Plays in the main player, in a window of its own. Missing where there are no such windows. */
  onPlayUndocked?: (target: ContextMenuTarget) => void | Promise<void>;
  onPlayNext: (target: ContextMenuTarget) => void;
  onAddToQueue: (target: ContextMenuTarget) => void;
  onOpenOnMap: (target: ContextMenuTarget) => void | Promise<void>;
  /** Opens the album and plays this file there. */
  onOpenInAlbum: (target: ContextMenuTarget, album: Album) => void | Promise<void>;
  onOpenRifeExport: (video: VideoFile) => void;
  onRescanDriveOrFolder: (target: ContextMenuTarget) => void | Promise<void>;
  onAddTargetToAlbum: (
    target: ContextMenuTarget,
    destination:
      | { mode: "existing"; albumId: string; includeSubfolders: boolean }
      | { mode: "new"; name: string; includeSubfolders: boolean },
  ) => void | Promise<void>;
  onRenameSuccess: (
    target: ContextMenuTarget,
    oldPath: string,
    newPath: string,
    newName: string,
  ) => void;
  onDeleteSuccess: (target: ContextMenuTarget, deletedPath: string) => void;
  resolveVideosForTarget: (target: ContextMenuTarget) => VideoFile[];
  /** Like resolveVideosForTarget, and reads the file when no list has it. */
  loadVideosForTarget: (target: ContextMenuTarget) => Promise<VideoFile[]>;
}

export const normalizeContextPathForDisplay = (raw: string): string => {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (/^[a-zA-Z]:[/\\]?$/.test(trimmed)) {
    return `${trimmed[0].toUpperCase()}:\\`;
  }
  if (/^[a-zA-Z]:[/\\]/.test(trimmed)) {
    return trimmed.replace(/\//g, "\\");
  }
  return trimmed;
};

export const normalizeContextPathKey = (raw: string): string => {
  const clean = normalizeContextPathForDisplay(raw).replace(/\\/g, "/");
  if (/^[a-zA-Z]:\/?$/.test(clean)) {
    return `${clean[0].toLowerCase()}:/`;
  }
  return clean.replace(/\/+$/, "").toLowerCase();
};

export const getVideoAbsoluteOrRelativePath = (video: VideoFile): string => {
  const raw =
    video.absolutePath ||
    (video.file as any)?.__tauriPath ||
    (video.file as any)?.absolutePath ||
    video.file?.webkitRelativePath ||
    video.relativePath ||
    (video.file as any)?.relativePath ||
    video.name ||
    "";
  return normalizeContextPathForDisplay(raw);
};

export const getVideoFolderFromVideo = (video: VideoFile): string => {
  const full = getVideoAbsoluteOrRelativePath(video);
  const slashIdx = Math.max(full.lastIndexOf("/"), full.lastIndexOf("\\"));
  if (slashIdx <= 0) return "";
  const parent = full.slice(0, slashIdx);
  if (/^[a-zA-Z]:$/.test(parent)) return `${parent}\\`;
  return parent;
};
