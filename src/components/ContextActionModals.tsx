import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  Crosshair,
  Database,
  ExternalLink,
  FileVideo,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Info,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Waves,
  X,
} from "lucide-react";
import { Album, VideoFile } from "../types";
import {
  ContextMenuHandlers,
  ContextMenuTarget,
  normalizeContextPathForDisplay,
} from "../contextMenuTypes";
import {
  deleteFsEntry,
  DrivePropertiesInfo,
  getDriveProperties,
  getMediaFileDetails,
  isTauriDesktop,
  MediaFileDetailsInfo,
  PathMediaSummary,
  renameFsEntry,
  scanPathMediaSummary,
} from "../platformFs";
import {
  computeCalculatedGpsForItem,
  formatGpsCoordinates,
  formatGpsForGoogleMaps,
  formatTimeDeltaShort,
  getActiveAlbumVideosForCalculatedGps,
  getCalculatedGpsSettings,
  getGoogleMapsSearchUrl,
  requestOpenLocationOnMap,
  reverseGeocodeCoords,
} from "../gpsUtils";
import {
  getEffectiveGpsCoords,
  getEffectiveLocationLabel,
  requestMediaFileDetails,
} from "../mediaDetailsCache";
import { getCameraTypeBadgeClass, getEffectiveCameraInfo } from "../cameraTypeUtils";
import { formatDuration, formatSize, isPhoto } from "../utils";
import { showAppToast } from "../toastUtils";
import NewFlagModal from "./NewFlagModal";
import {
  addOrUpdateBookmark,
  BOOKMARK_ACCENT_STYLES,
  BookmarkCategory,
  BookmarkItem,
  createBookmarkCategory,
  findBookmarkByPath,
  getBookmarkCategories,
  syncRenamedPathInBookmarks,
} from "../bookmarksUtils";

export type ActiveContextModal =
  | { kind: "addToAlbum"; target: ContextMenuTarget }
  | { kind: "addFlag"; target: ContextMenuTarget }
  | { kind: "driveInfo"; target: ContextMenuTarget }
  | { kind: "mediaInfo"; target: ContextMenuTarget }
  | { kind: "rename"; target: ContextMenuTarget }
  | { kind: "delete"; target: ContextMenuTarget }
  | { kind: "bookmark"; target: ContextMenuTarget; existing?: BookmarkItem };

interface ContextActionModalsProps {
  modal: ActiveContextModal | null;
  onClose: () => void;
  albums: Album[];
  handlers: ContextMenuHandlers;
}

const ILLEGAL_FILENAME_REGEX = /[<>:"/\\|?*\x00-\x1F]/;

export const ContextActionModals: React.FC<ContextActionModalsProps> = ({
  modal,
  onClose,
  albums,
  handlers,
}) => {
  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [modal, onClose]);

  if (!modal) return null;

  if (modal.kind === "addFlag") {
    return (
      <AddFlagForFile
        key={modal.target.path || modal.target.name}
        target={modal.target}
        albums={albums}
        handlers={handlers}
        onClose={onClose}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 z-[260] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-100"
      onClick={onClose}
      onContextMenu={(e) => e.preventDefault()}
    >
      {modal.kind === "addToAlbum" && (
        <AddToAlbumModal
          target={modal.target}
          albums={albums}
          handlers={handlers}
          onClose={onClose}
        />
      )}
      {modal.kind === "driveInfo" && (
        <DriveInfoModal
          target={modal.target}
          handlers={handlers}
          onClose={onClose}
        />
      )}
      {modal.kind === "mediaInfo" && (
        <MediaInfoModal target={modal.target} onClose={onClose} />
      )}
      {modal.kind === "rename" && (
        <RenameEntryModal
          target={modal.target}
          handlers={handlers}
          onClose={onClose}
        />
      )}
      {modal.kind === "delete" && (
        <DeleteConfirmModal
          target={modal.target}
          handlers={handlers}
          onClose={onClose}
        />
      )}
      {modal.kind === "bookmark" && (
        <BookmarkEditorModal
          target={modal.target}
          existing={modal.existing}
          onClose={onClose}
        />
      )}
    </div>
  );
};

const AddToAlbumModal: React.FC<{
  target: ContextMenuTarget;
  albums: Album[];
  handlers: ContextMenuHandlers;
  onClose: () => void;
}> = ({ target, albums, handlers, onClose }) => {
  const [mode, setMode] = useState<"existing" | "new">(
    albums.length > 0 ? "existing" : "new",
  );
  const [selectedAlbumId, setSelectedAlbumId] = useState<string>(
    albums[0]?.id || "",
  );
  const [newAlbumName, setNewAlbumName] = useState<string>(
    target.name || "New Album",
  );
  const [includeSubfolders, setIncludeSubfolders] = useState<boolean>(
    target.includeSubfoldersDefault ?? true,
  );
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (mode === "existing" && !selectedAlbumId) return;
    if (mode === "new" && !newAlbumName.trim()) return;

    setBusy(true);
    try {
      await handlers.onAddTargetToAlbum(
        target,
        mode === "existing"
          ? { mode: "existing", albumId: selectedAlbumId, includeSubfolders }
          : { mode: "new", name: newAlbumName.trim(), includeSubfolders },
      );
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      onClick={(e) => e.stopPropagation()}
      className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-4 text-left"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <FolderPlus className="w-4 h-4 text-blue-400 shrink-0" />
          <h3 className="text-sm font-bold text-white truncate">
            Add {target.type === "drive" ? "Drive" : target.type === "folder" ? "Folder" : "File"} to Album
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono text-zinc-300 truncate">
        {normalizeContextPathForDisplay(target.path) || target.name}
      </div>

      <div className="grid grid-cols-2 gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
        <button
          type="button"
          disabled={albums.length === 0}
          onClick={() => setMode("existing")}
          className={`py-1.5 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 ${
            mode === "existing"
              ? "bg-blue-600 text-white font-semibold"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          Existing Album
        </button>
        <button
          type="button"
          onClick={() => setMode("new")}
          className={`py-1.5 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            mode === "new"
              ? "bg-blue-600 text-white font-semibold"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          Create New Album
        </button>
      </div>

      {mode === "existing" ? (
        <div className="flex flex-col gap-1.5">
          <label className="text-xs text-zinc-400 font-medium">
            Destination Album
          </label>
          <select
            value={selectedAlbumId}
            onChange={(e) => setSelectedAlbumId(e.target.value)}
            className="w-full bg-zinc-950 border border-zinc-700 focus:border-blue-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
          >
            {albums.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.directories?.length || 0} source{(a.directories?.length || 0) === 1 ? "" : "s"})
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label className="text-xs text-zinc-400 font-medium">
            New Album Name
          </label>
          <input
            type="text"
            value={newAlbumName}
            onChange={(e) => setNewAlbumName(e.target.value)}
            placeholder="Enter album name..."
            className="w-full bg-zinc-950 border border-zinc-700 focus:border-blue-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
            autoFocus
          />
        </div>
      )}

      {(target.type === "folder" || target.type === "drive") && (
        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includeSubfolders}
            onChange={(e) => setIncludeSubfolders(e.target.checked)}
            className="accent-blue-500 rounded"
          />
          <span>Include subfolders when scanning media</span>
        </label>
      )}

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || (mode === "new" && !newAlbumName.trim())}
          className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold text-xs cursor-pointer flex items-center gap-1.5"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{mode === "existing" ? "Add to Album" : "Create & Add"}</span>
        </button>
      </div>
    </form>
  );
};

const DriveInfoModal: React.FC<{
  target: ContextMenuTarget;
  handlers: ContextMenuHandlers;
  onClose: () => void;
}> = ({ target, handlers, onClose }) => {
  const [propsInfo, setPropsInfo] = useState<DrivePropertiesInfo | null>(null);
  const [mediaSummary, setMediaSummary] = useState<PathMediaSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        if (isTauriDesktop()) {
          const info = await getDriveProperties(target.path);
          if (!cancelled && info) setPropsInfo(info);
          const summary = await scanPathMediaSummary(target.path, true);
          if (!cancelled && summary) setMediaSummary(summary);
        } else {
          const fallbackVideos = handlers.resolveVideosForTarget(target);
          const photoCount = fallbackVideos.filter((v) => isPhoto(v.file as any)).length;
          const totalBytes = fallbackVideos.reduce((s, v) => s + (v.size || 0), 0);
          if (!cancelled) {
            setMediaSummary({
              path: target.path,
              videoCount: fallbackVideos.length - photoCount,
              photoCount,
              mediaCount: fallbackVideos.length,
              folderCount: 0,
              totalBytes,
            });
          }
        }
      } catch (err: any) {
        if (!cancelled) setErrorMsg(err?.message || "Failed to read drive properties.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [target, handlers]);

  const totalBytes = propsInfo?.totalBytes ?? 0;
  const freeBytes = propsInfo?.freeBytes ?? 0;
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const usedPct = totalBytes > 0 ? Math.min(100, Math.round((usedBytes / totalBytes) * 100)) : 0;
  const label = propsInfo?.label || target.driveInfo?.label || "Local Disk";

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-4 text-left"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <HardDrive className="w-4 h-4 text-emerald-400 shrink-0" />
          <h3 className="text-sm font-bold text-white truncate">
            Drive Properties: {target.path}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {errorMsg && (
        <div className="bg-red-950/60 border border-red-800/60 rounded-xl px-3 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Volume Label</div>
          <div className="font-mono text-zinc-100 mt-0.5 truncate">{label}</div>
        </div>
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Type & Format</div>
          <div className="font-mono text-zinc-100 mt-0.5 truncate">
            {propsInfo?.driveType || target.driveInfo?.driveType || "Drive"}
            {propsInfo?.fileSystem ? ` · ${propsInfo.fileSystem}` : ""}
          </div>
        </div>
      </div>

      {totalBytes > 0 && (
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-zinc-400">Storage Used</span>
            <span className="text-zinc-200 tabular-nums">{usedPct}%</span>
          </div>
          <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                usedPct > 90 ? "bg-red-500" : usedPct > 75 ? "bg-amber-500" : "bg-emerald-500"
              }`}
              style={{ width: `${usedPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 tabular-nums">
            <span>Free: {formatSize(freeBytes)}</span>
            <span>Total: {formatSize(totalBytes)}</span>
          </div>
        </div>
      )}

      <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-zinc-400 font-medium flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-blue-400" />
            <span>Detected Media</span>
          </span>
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />}
        </div>
        {mediaSummary ? (
          <div className="grid grid-cols-3 gap-2 mt-1 text-center font-mono tabular-nums">
            <div className="bg-zinc-900 border border-zinc-800 rounded-lg py-1.5 px-2">
              <div className="text-sm font-bold text-blue-300">{mediaSummary.videoCount}</div>
              <div className="text-[10px] text-zinc-500">Videos</div>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 rounded-lg py-1.5 px-2">
              <div className="text-sm font-bold text-emerald-300">{mediaSummary.photoCount}</div>
              <div className="text-[10px] text-zinc-500">Photos</div>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 rounded-lg py-1.5 px-2">
              <div className="text-sm font-bold text-zinc-200">{mediaSummary.folderCount}</div>
              <div className="text-[10px] text-zinc-500">Folders</div>
            </div>
          </div>
        ) : (
          <div className="text-[11px] font-mono text-zinc-500">
            {loading ? "Scanning drive media index..." : "No scan data available."}
          </div>
        )}
      </div>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
};

/** The New Flag window for a file outside the player. */
const AddFlagForFile: React.FC<{
  target: ContextMenuTarget;
  albums: Album[];
  handlers: ContextMenuHandlers;
  onClose: () => void;
}> = ({ target, albums, handlers, onClose }) => {
  const [video, setVideo] = useState<VideoFile | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    let isCancelled = false;
    const load = async () => {
      // Without its own video, the target is looked up in the open album and the albums opened before
      const fileOnly: ContextMenuTarget = { ...target, video: undefined, selectedVideos: undefined, videosInScope: undefined };
      const isFromExplorer = Boolean(target.video?.id.startsWith("explorer_"));
      let found: VideoFile | undefined = isFromExplorer
        ? handlersRef.current.resolveVideosForTarget(fileOnly)[0] || target.video
        : target.video;
      if (!found) found = (await handlersRef.current.loadVideosForTarget(fileOnly))[0];
      if (!found) throw new Error("not found");
      // Lengths that were not read yet are missing or a placeholder of one second
      if (!isPhoto(found.file) && !(found.duration > 1)) {
        const details = await requestMediaFileDetails(found, true).catch(() => null);
        if (details?.durationSec) found = { ...found, duration: details.durationSec };
      }
      if (!isCancelled) setVideo(found);
    };
    load().catch(() => {
      if (isCancelled) return;
      showAppToast({
        variant: "error",
        title: "Add Flag",
        message: `Could not open "${target.name}".`,
      });
      closeRef.current();
    });
    return () => {
      isCancelled = true;
    };
  }, [target]);

  const clip = useMemo(() => (video ? [video] : []), [video]);
  if (!video) return null;
  const maxOffsetSec = Math.max(0, (video.duration || 0) - 0.1);
  const offsetSec = Math.max(0, Math.min(maxOffsetSec, target.flagOffsetSec ?? 0));
  return (
    <NewFlagModal
      isOpen
      isStandalone
      onClose={onClose}
      currentTimestamp={video.startTime + offsetSec * 1000}
      activeVideo={video}
      videos={clip}
      activeAlbum={albums.find((a) => a.id === target.albumId) ?? null}
      knownAlbumIds={target.albumIds}
    />
  );
};

const MediaInfoModal: React.FC<{
  target: ContextMenuTarget;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const [details, setDetails] = useState<MediaFileDetailsInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const v: VideoFile | undefined = target.video;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        if (v) {
          const info = await requestMediaFileDetails(v, true);
          if (!cancelled && info) setDetails(info);
        } else if (isTauriDesktop() && target.path) {
          const info = await getMediaFileDetails(target.path);
          if (!cancelled && info) setDetails(info);
        }
      } catch {
        // Fallback smoothly to in-memory VideoFile fields
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [target.path, v]);

  const sizeBytes = details?.sizeBytes ?? v?.size ?? 0;
  const durationSec = details?.durationSec ?? v?.duration ?? null;
  const fpsVal = details?.fps ?? v?.fps ?? null;
  const validGpsCoords = v
    ? getEffectiveGpsCoords(v, details)
    : details?.gpsCoordinates
      ? getEffectiveGpsCoords(
          {
            id: target.path,
            file: null as any,
            name: target.name,
            size: 0,
            lastModified: 0,
            startTime: 0,
            duration: 0,
          },
          details,
        )
      : null;
  const gpsStr = formatGpsCoordinates(validGpsCoords, 6);
  const geoInfo = useMemo(
    () => (validGpsCoords ? reverseGeocodeCoords(validGpsCoords) : null),
    [validGpsCoords?.lat, validGpsCoords?.lng],
  );
  const cityLabel = geoInfo?.isOcean
    ? geoInfo.label
    : v
      ? getEffectiveLocationLabel(v, details)
      : validGpsCoords
        ? geoInfo?.label || null
        : null;
  const googleMapsUrl = useMemo(
    () => getGoogleMapsSearchUrl(validGpsCoords),
    [validGpsCoords?.lat, validGpsCoords?.lng],
  );
  const calculatedGps = useMemo(() => {
    if (!v || validGpsCoords) return null;
    const settings = getCalculatedGpsSettings();
    if (!settings.enabled) return null;
    const pool = getActiveAlbumVideosForCalculatedGps();
    if (!pool || pool.length === 0) return null;
    return computeCalculatedGpsForItem(v, pool, settings, (item) =>
      getEffectiveGpsCoords(item as VideoFile),
    );
  }, [v, validGpsCoords]);
  const copyCoords = (coords: { lat: number; lng: number }, key: string) => {
    const str = formatGpsForGoogleMaps(coords);
    if (!str) return;
    navigator.clipboard?.writeText(str).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };
  const cameraModel = details?.cameraModel ?? v?.cameraModel ?? null;
  const cameraInfo = useMemo(
    () =>
      getEffectiveCameraInfo(
        v || {
          name: target.name,
          absolutePath: target.path,
          cameraModel: cameraModel || undefined,
        },
        details,
      ),
    [v, target.name, target.path, cameraModel, details],
  );
  const modifiedMs = details?.modifiedMs ?? v?.lastModified ?? 0;
  const createdMs = details?.createdMs ?? v?.startTime ?? modifiedMs;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-lg w-full shadow-2xl flex flex-col gap-3.5 text-left"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {target.mediaType === "photo" || details?.isPhoto ? (
            <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <FileVideo className="w-4 h-4 text-blue-400 shrink-0" />
          )}
          <h3 className="text-sm font-bold text-white truncate" title={target.name}>
            Media Info: {target.name}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-[11px] font-mono text-zinc-400 break-all">
        {normalizeContextPathForDisplay(target.path) || target.name}
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs font-mono text-blue-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Probing stream codecs & metadata...</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono tabular-nums">
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
          <div className="text-[10px] text-zinc-500 uppercase">Resolution</div>
          <div className="text-zinc-100 mt-0.5">
            {details?.width && details?.height ? `${details.width} × ${details.height}` : "--"}
          </div>
        </div>
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
          <div className="text-[10px] text-zinc-500 uppercase">Frame Rate</div>
          <div className="text-zinc-100 mt-0.5">
            {fpsVal ? `${fpsVal.toFixed(fpsVal % 1 === 0 ? 0 : 2)} fps` : "--"}
          </div>
        </div>
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
          <div className="text-[10px] text-zinc-500 uppercase">Codec</div>
          <div className="text-zinc-100 mt-0.5 truncate">{details?.codec || "--"}</div>
        </div>
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
          <div className="text-[10px] text-zinc-500 uppercase">Bitrate</div>
          <div className="text-zinc-100 mt-0.5">
            {details?.bitrateKbps ? `${details.bitrateKbps.toLocaleString()} kb/s` : "--"}
          </div>
        </div>
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
          <div className="text-[10px] text-zinc-500 uppercase">Duration</div>
          <div className="text-zinc-100 mt-0.5">
            {durationSec && durationSec > 0 ? formatDuration(durationSec) : "--"}
          </div>
        </div>
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
          <div className="text-[10px] text-zinc-500 uppercase">File Size</div>
          <div className="text-zinc-100 mt-0.5">{sizeBytes > 0 ? formatSize(sizeBytes) : "--"}</div>
        </div>
      </div>

      <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col gap-1.5 text-xs font-mono">
        <div className="flex justify-between gap-3">
          <span className="text-zinc-500">Captured / Created</span>
          <span className="text-zinc-200 text-right">
            {details?.creationTimeTag || (createdMs ? new Date(createdMs).toLocaleString() : "--")}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-zinc-500">Modified</span>
          <span className="text-zinc-200 text-right">
            {modifiedMs ? new Date(modifiedMs).toLocaleString() : "--"}
          </span>
        </div>
        {cameraInfo && (cameraInfo.model || cameraInfo.type !== "Unknown") && (
          <>
            <div className="flex justify-between gap-3 items-center">
              <span className="text-zinc-500">Camera Type</span>
              <span
                className={`px-1.5 py-0.5 rounded border text-[10.5px] font-mono font-semibold ${getCameraTypeBadgeClass(
                  cameraInfo.type,
                )}`}
              >
                {cameraInfo.type}
              </span>
            </div>
            {cameraInfo.model && (
              <div className="flex justify-between gap-3">
                <span className="text-zinc-500">Camera / Device</span>
                <span className="text-zinc-200 text-right truncate">{cameraInfo.model}</span>
              </div>
            )}
          </>
        )}
        <div className="flex justify-between gap-3 items-start">
          <span className="text-zinc-500 flex items-center gap-1 shrink-0">
            {geoInfo?.isOcean ? (
              <Waves className="w-3 h-3 text-cyan-400" />
            ) : (
              <MapPin className="w-3 h-3 text-emerald-400" />
            )}
            <span>{geoInfo?.isOcean ? "Ocean / Nearest City" : "Location / City"}</span>
          </span>
          <span
            className={`text-right break-words ${
              cityLabel
                ? geoInfo?.isOcean
                  ? "text-cyan-300"
                  : "text-zinc-200"
                : "text-zinc-500"
            }`}
          >
            {cityLabel || "N/A"}
          </span>
        </div>
        <div className="flex justify-between gap-3 items-center">
          <span className="text-zinc-500 flex items-center gap-1">
            <MapPin className="w-3 h-3 text-emerald-400" />
            <span>GPS Metadata</span>
          </span>
          <span className={`text-right truncate ${gpsStr ? "text-emerald-300" : "text-zinc-500"}`}>
            {gpsStr || "N/A"}
          </span>
        </div>
        {validGpsCoords && (
          <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => copyCoords(validGpsCoords, "real")}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-mono cursor-pointer"
              title="Copy coordinates for Google Maps"
            >
              {copiedKey === "real" ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy GPS</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                requestOpenLocationOnMap(v?.id || null, validGpsCoords, { video: v });
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-700/60 text-emerald-200 text-[11px] font-mono cursor-pointer"
            >
              <MapPin className="w-3 h-3" />
              <span>Open Map</span>
            </button>
            <button
              type="button"
              onClick={() => {
                requestOpenLocationOnMap(v?.id || null, validGpsCoords, {
                  pickGps: true,
                  video: v || {
                    id: target.path || target.name,
                    name: target.name,
                    absolutePath: target.path,
                    startTime: 0,
                    lastModified: 0,
                    gps: validGpsCoords,
                  },
                });
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-950/70 hover:bg-sky-900/80 border border-sky-700/60 text-sky-200 text-[11px] font-mono cursor-pointer"
            >
              <Crosshair className="w-3 h-3" />
              <span>Move Pin</span>
            </button>
            {googleMapsUrl && (
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] font-mono"
                title="Open in Google Maps"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Google Maps</span>
              </a>
            )}
          </div>
        )}
        {!validGpsCoords && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => {
                requestOpenLocationOnMap(
                  v?.id || null,
                  calculatedGps?.coords || null,
                  {
                    pickGps: true,
                    video: v || {
                      id: target.path || target.name,
                      name: target.name,
                      absolutePath: target.path,
                      startTime: 0,
                      lastModified: 0,
                      gps: null,
                    },
                  },
                );
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-950/70 hover:bg-sky-900/80 border border-sky-700/60 text-sky-200 text-[11px] font-mono cursor-pointer"
            >
              <Crosshair className="w-3 h-3" />
              <span>Pick / Move GPS Pin on Map</span>
            </button>
          </div>
        )}
        {!validGpsCoords && calculatedGps && (
          <div className="mt-1.5 p-2.5 rounded-lg bg-amber-950/35 border border-amber-700/45 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase font-bold text-amber-400">
                Calculated GPS Location
              </span>
              <span className="text-[10px] text-amber-300/80">
                {calculatedGps.folderSteps} step{calculatedGps.folderSteps === 1 ? "" : "s"} ·{" "}
                {formatTimeDeltaShort(calculatedGps.timeDiffMs)}
              </span>
            </div>
            <div className="text-amber-100 break-words flex items-start gap-1">
              {calculatedGps.geo.isOcean && (
                <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
              )}
              <span>{calculatedGps.locationLabel}</span>
            </div>
            <div className="text-amber-300 text-[11px]">
              {formatGpsForGoogleMaps(calculatedGps.coords)}
            </div>
            <div className="text-[10px] text-amber-300/80 break-words">
              Source: {calculatedGps.sourceVideoName}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => copyCoords(calculatedGps.coords, "calc")}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-mono cursor-pointer"
              >
                {copiedKey === "calc" ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy GPS</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  requestOpenLocationOnMap(v?.id || null, calculatedGps.coords, { video: v });
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-900/60 hover:bg-amber-800/70 border border-amber-600/60 text-amber-100 text-[11px] font-mono cursor-pointer"
              >
                <MapPin className="w-3 h-3" />
                <span>Open Map</span>
              </button>
              {(() => {
                const calcUrl = getGoogleMapsSearchUrl(calculatedGps.coords);
                if (!calcUrl) return null;
                return (
                  <a
                    href={calcUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] font-mono"
                    title="Open in Google Maps"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Google Maps</span>
                  </a>
                );
              })()}
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
};

const RenameEntryModal: React.FC<{
  target: ContextMenuTarget;
  handlers: ContextMenuHandlers;
  onClose: () => void;
}> = ({ target, handlers, onClose }) => {
  const isFile = target.type === "file";
  const lastDot = isFile ? target.name.lastIndexOf(".") : -1;
  const originalBase = lastDot > 0 ? target.name.slice(0, lastDot) : target.name;
  const originalExt = lastDot > 0 ? target.name.slice(lastDot) : "";

  const [editExtension, setEditExtension] = useState(false);
  const [nameInput, setNameInput] = useState<string>(
    isFile && originalExt ? originalBase : target.name,
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const computedNewName = useMemo(() => {
    const trimmed = nameInput.trim();
    if (!isFile || !originalExt || editExtension) return trimmed;
    return `${trimmed}${originalExt}`;
  }, [nameInput, isFile, originalExt, editExtension]);

  const handleToggleEditExt = (checked: boolean) => {
    setEditExtension(checked);
    if (checked) {
      setNameInput(computedNewName);
    } else if (originalExt && nameInput.toLowerCase().endsWith(originalExt.toLowerCase())) {
      setNameInput(nameInput.slice(0, nameInput.length - originalExt.length));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!nameInput.trim()) {
      setErrorMsg("Name cannot be empty.");
      return;
    }
    if (ILLEGAL_FILENAME_REGEX.test(computedNewName)) {
      setErrorMsg('Cannot include < > : " / \\ | ? * characters.');
      return;
    }
    if (computedNewName.endsWith(".") || computedNewName.endsWith(" ")) {
      setErrorMsg("Name cannot end with a period or space.");
      return;
    }
    if (computedNewName === target.name) {
      onClose();
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await renameFsEntry(target.path, computedNewName);
      syncRenamedPathInBookmarks(res.oldPath, res.newPath, res.newName, res.isDir);
      target.onAfterRename?.(res.oldPath, res.newPath, res.newName);
      handlers.onRenameSuccess(target, res.oldPath, res.newPath, res.newName);
      showAppToast({
        variant: "success",
        title: target.type === "folder" ? "Folder Renamed" : "File Renamed",
        message: `Renamed to "${res.newName}"`,
      });
      onClose();
    } catch (err: any) {
      const msg = err?.message || String(err);
      setErrorMsg(msg);
      showAppToast({ variant: "error", title: "Rename Failed", message: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      onClick={(e) => e.stopPropagation()}
      className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-4 text-left"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Pencil className="w-4 h-4 text-amber-400 shrink-0" />
          <h3 className="text-sm font-bold text-white">
            Rename {target.type === "folder" ? "Folder" : "File"}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-zinc-400 font-medium">New Name</label>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              setErrorMsg(null);
            }}
            className="flex-1 bg-zinc-950 border border-zinc-700 focus:border-amber-500 rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
            autoFocus
          />
          {isFile && originalExt && !editExtension && (
            <span className="px-2.5 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-400 shrink-0">
              {originalExt}
            </span>
          )}
        </div>
        {isFile && originalExt && (
          <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer select-none mt-1">
            <input
              type="checkbox"
              checked={editExtension}
              onChange={(e) => handleToggleEditExt(e.target.checked)}
              className="accent-amber-500 rounded"
            />
            <span>Edit file extension ({originalExt})</span>
          </label>
        )}
      </div>

      {errorMsg && (
        <div className="bg-red-950/60 border border-red-800/60 rounded-lg px-3 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !nameInput.trim()}
          className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-semibold text-xs cursor-pointer flex items-center gap-1.5"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Rename</span>
        </button>
      </div>
    </form>
  );
};

const DeleteConfirmModal: React.FC<{
  target: ContextMenuTarget;
  handlers: ContextMenuHandlers;
  onClose: () => void;
}> = ({ target, handlers, onClose }) => {
  const [useRecycleBin, setUseRecycleBin] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await deleteFsEntry(target.path, useRecycleBin);
      target.onAfterDelete?.(target.path);
      handlers.onDeleteSuccess(target, target.path);
      showAppToast({
        variant: "success",
        title: useRecycleBin ? "Moved to Recycle Bin" : "Deleted",
        message: `${target.name} removed${useRecycleBin ? " to Recycle Bin" : " permanently"}.`,
      });
      onClose();
    } catch (err: any) {
      const msg = err?.message || String(err);
      setErrorMsg(msg);
      showAppToast({ variant: "error", title: "Delete Failed", message: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="bg-zinc-900 border border-red-800/60 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-4 text-left"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <h3 className="text-sm font-bold text-white">
            Delete {target.type === "folder" ? "Folder" : "File"}?
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-xs text-zinc-300 leading-relaxed">
        Are you sure you want to {useRecycleBin ? "move this item to the Recycle Bin" : "permanently delete this item"}?
        {target.type === "folder" && " All files and subfolders inside it will be affected."}
      </p>

      <div className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-[11px] font-mono text-zinc-300 break-all">
        {normalizeContextPathForDisplay(target.path)}
      </div>

      <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={useRecycleBin}
          onChange={(e) => setUseRecycleBin(e.target.checked)}
          className="accent-red-500 rounded"
        />
        <span>Move to Windows Recycle Bin (recommended)</span>
      </label>

      {errorMsg && (
        <div className="bg-red-950/60 border border-red-800/60 rounded-lg px-3 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={handleConfirmDelete}
          className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold text-xs cursor-pointer flex items-center gap-1.5"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
          <span>{useRecycleBin ? "Move to Recycle Bin" : "Delete Permanently"}</span>
        </button>
      </div>
    </div>
  );
};

const BookmarkEditorModal: React.FC<{
  target: ContextMenuTarget;
  existing?: BookmarkItem;
  onClose: () => void;
}> = ({ target, existing, onClose }) => {
  const initialExisting = existing || findBookmarkByPath(target.path, target.type);
  const [categories, setCategories] = useState<BookmarkCategory[]>(() =>
    getBookmarkCategories(),
  );
  const [category, setCategory] = useState<string>(
    initialExisting?.category || "General",
  );
  const [label, setLabel] = useState<string>(
    initialExisting?.label || target.name || "",
  );
  const [note, setNote] = useState<string>(initialExisting?.note || "");
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatColor, setNewCatColor] = useState<BookmarkCategory["color"]>("blue");

  const handleCreateCategory = () => {
    const clean = newCatName.trim();
    if (!clean) return;
    const next = createBookmarkCategory(clean, newCatColor);
    setCategories(next);
    setCategory(clean);
    setNewCatName("");
    setShowNewCat(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addOrUpdateBookmark({
      id: initialExisting?.id,
      type: target.type,
      mediaKind: target.type === "file" ? target.mediaType || "video" : undefined,
      path: target.path,
      name: target.name,
      label: label.trim() || target.name,
      note: note.trim() || undefined,
      category: category || "General",
      albumId: target.albumId ?? initialExisting?.albumId ?? null,
      size: target.video?.size ?? initialExisting?.size,
      duration: target.video?.duration ?? initialExisting?.duration,
      startTime: target.video?.startTime ?? initialExisting?.startTime,
    });
    showAppToast({
      variant: "success",
      title: res.isNew ? "Bookmark Added" : "Bookmark Updated",
      message: `${res.bookmark.label || res.bookmark.name} (${res.bookmark.category})`,
    });
    onClose();
  };

  return (
    <form
      onSubmit={handleSubmit}
      onClick={(e) => e.stopPropagation()}
      className="bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-3.5 text-left"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Bookmark className="w-4 h-4 text-cyan-400 shrink-0 fill-current" />
          <h3 className="text-sm font-bold text-white">
            {initialExisting ? "Edit Bookmark" : "Add to Bookmarks"}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-400 hover:text-white p-1 rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 flex items-center gap-2">
        {target.type === "drive" ? (
          <HardDrive className="w-4 h-4 text-emerald-400 shrink-0" />
        ) : target.type === "folder" ? (
          <Folder className="w-4 h-4 text-amber-400 shrink-0" />
        ) : target.mediaType === "photo" ? (
          <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
        ) : (
          <FileVideo className="w-4 h-4 text-blue-400 shrink-0" />
        )}
        <span className="text-[11px] font-mono text-zinc-300 truncate" title={target.path}>
          {normalizeContextPathForDisplay(target.path) || target.name}
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-zinc-400 font-medium">Label</label>
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Bookmark title or label..."
          className="w-full bg-zinc-950 border border-zinc-700 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
          autoFocus
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label className="text-xs text-zinc-400 font-medium">Category</label>
          <button
            type="button"
            onClick={() => setShowNewCat((v) => !v)}
            className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>{showNewCat ? "Cancel new" : "New Category"}</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => {
            const active = category.toLowerCase() === cat.name.toLowerCase();
            const styles = BOOKMARK_ACCENT_STYLES[cat.color] || BOOKMARK_ACCENT_STYLES.blue;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.name)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? styles.chipActive
                    : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
                <span>{cat.name}</span>
              </button>
            );
          })}
        </div>

        {showNewCat && (
          <div className="mt-1 p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Category name..."
                className="flex-1 bg-zinc-900 border border-zinc-700 focus:border-cyan-500 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
              />
              <button
                type="button"
                onClick={handleCreateCategory}
                disabled={!newCatName.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              {(Object.keys(BOOKMARK_ACCENT_STYLES) as BookmarkCategory["color"][]).map(
                (col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setNewCatColor(col)}
                    className={`w-5 h-5 rounded-full border flex items-center justify-center cursor-pointer ${
                      newCatColor === col ? "border-white scale-110" : "border-zinc-700"
                    }`}
                  >
                    <span className={`w-3 h-3 rounded-full ${BOOKMARK_ACCENT_STYLES[col].dot}`} />
                  </button>
                ),
              )}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-zinc-400 font-medium">
          Note <span className="text-zinc-500">(optional)</span>
        </label>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder="Add context or reminder note..."
          className="w-full bg-zinc-950 border border-zinc-700 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none resize-none"
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-black font-semibold text-xs cursor-pointer flex items-center gap-1.5"
        >
          <Bookmark className="w-3.5 h-3.5 fill-current" />
          <span>{initialExisting ? "Save Bookmark" : "Add Bookmark"}</span>
        </button>
      </div>
    </form>
  );
};
