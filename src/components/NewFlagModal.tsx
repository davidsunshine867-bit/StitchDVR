import React, { useState, useEffect, useRef, useMemo } from 'react';
import { topLayerPortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";
import { createPortal } from 'react-dom';
import { Flag, X, Tag, Plus, Check, Clock, Play, Pause, Film, Image as ImageIcon, Layers, FolderOpen } from 'lucide-react';
import { VideoFile, Album } from '../types';
import { getAlbumsForFlag } from '../flagAlbums';
import { useAllAlbums } from '../context/AlbumsContext';
import { showAppToast } from '../toastUtils';
import {
  SavedFlag,
  getFlagCategories,
  addCustomFlagCategory,
  getMediaFilesForRange,
  addSavedFlag,
} from '../flagsUtils';
import { formatDuration, isPhoto } from '../utils';

interface NewFlagModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTimestamp: number;
  activeVideo: VideoFile | null;
  videos: VideoFile[];
  activeAlbum: Album | null;
  /** Albums known to hold the file, besides the ones its path belongs to. */
  knownAlbumIds?: string[];
  /** The spot that was right-clicked, when it is not the current position. */
  startAt?: { timestampMs: number; videoId: string } | null;
  /** For a file outside the player: the position is set with sliders instead of by playing. */
  isStandalone?: boolean;
  pictureDuration?: number;
  onFlagSaved?: (flag: SavedFlag) => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
}

export default function NewFlagModal({
  isOpen,
  onClose,
  currentTimestamp: playheadMs,
  activeVideo,
  videos,
  activeAlbum,
  knownAlbumIds,
  startAt = null,
  isStandalone = false,
  pictureDuration = 3,
  onFlagSaved,
  isPlaying = false,
  onTogglePlay,
}: NewFlagModalProps) {
  const surfaceWin = useSurfaceWindow();
  const albums = useAllAlbums();
  // Capture frozen start timestamp at modal opening
  const [flagStartMs, setFlagStartMs] = useState<number>(playheadMs);
  const [standaloneEndMs, setStandaloneEndMs] = useState<number>(playheadMs);
  const currentTimestamp = isStandalone ? standaloneEndMs : playheadMs;

  // Form fields
  const [title, setTitle] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Important');
  const [categories, setCategories] = useState<string[]>(() => getFlagCategories());
  const [showCustomCatInput, setShowCustomCatInput] = useState(false);
  const [customCatName, setCustomCatName] = useState('');
  const [notes, setNotes] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);

  const [flagStartVideoId, setFlagStartVideoId] = useState<string | null>(activeVideo?.id || null);

  // The album is worked out once, so that it does not change while the range is played
  const [albumChoices, setAlbumChoices] = useState<Album[]>([]);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const flagAlbum =
    albumChoices.find((a) => a.id === selectedAlbumId) ?? albumChoices[0] ?? null;

  // When modal opens, initialize start timestamp to current playback point
  useEffect(() => {
    if (isOpen) {
      const startMs = startAt?.timestampMs ?? playheadMs;
      const startVideo =
        (startAt && videos.find((v) => v.id === startAt.videoId)) || activeVideo;
      setFlagStartMs(startMs);
      setStandaloneEndMs(startMs);
      setFlagStartVideoId(startVideo?.id || null);
      setAlbumChoices(getAlbumsForFlag(startVideo, albums, activeAlbum, knownAlbumIds));
      setSelectedAlbumId(activeAlbum?.id ?? (startVideo as any)?.sourceAlbumId ?? null);
      setTitle('');
      setNotes('');
      setShowCustomCatInput(false);
      setCustomCatName('');
      setCategories(getFlagCategories());

      // Focus title input on next tick
      setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
    }
  }, [isOpen, startAt]);

  // Compute live range duration based on actual playback/scrub timestamp displacement
  const rawDisplacementSec = (currentTimestamp - flagStartMs) / 1000;
  const liveRangeDurationSec = Math.abs(rawDisplacementSec);

  // Spanned media files in current scrub/playback range
  const rangeStart = Math.min(flagStartMs, currentTimestamp);
  const rangeEnd = Math.max(flagStartMs, currentTimestamp);
  const liveSpannedMedia = useMemo(() => {
    if (!isOpen || !videos || videos.length === 0) return [];
    const effEnd = rangeStart === rangeEnd ? rangeStart + 3000 : rangeEnd;
    return getMediaFilesForRange(videos, rangeStart, effEnd, pictureDuration, flagStartVideoId || activeVideo?.id);
  }, [isOpen, videos, rangeStart, rangeEnd, pictureDuration, flagStartVideoId, activeVideo?.id]);

  const liveVideosCount = useMemo(() => liveSpannedMedia.filter(m => !m.isPhoto).length, [liveSpannedMedia]);
  const livePhotosCount = useMemo(() => liveSpannedMedia.filter(m => m.isPhoto).length, [liveSpannedMedia]);

  // Categories helper
  const handleAddCustomCategory = () => {
    const trimmed = customCatName.trim();
    if (trimmed) {
      const updated = addCustomFlagCategory(trimmed);
      setCategories(updated);
      setSelectedCategory(trimmed);
      setCustomCatName('');
      setShowCustomCatInput(false);
    }
  };

  // Save flag implementation
  const handleSave = (isPointFlag: boolean) => {
    const finalTitle = title.trim() || `Flag (${new Date(flagStartMs).toLocaleTimeString()})`;
    const finalCategory = selectedCategory || 'Important';

    let finalStartMs = flagStartMs;
    let finalEndMs = flagStartMs + 3000; // Default 3s for point flag
    let finalDurSec = 3.0;

    if (!isPointFlag) {
      // Range flag from user-playback / scrubbed displacement
      finalStartMs = Math.min(flagStartMs, currentTimestamp);
      finalEndMs = Math.max(flagStartMs, currentTimestamp);
      finalDurSec = Math.max(0.1, (finalEndMs - finalStartMs) / 1000);
      if (finalEndMs === finalStartMs) {
        finalEndMs = finalStartMs + 3000;
        finalDurSec = 3.0;
      }
    }

    // Inspect media files playing in this flag's time window
    const mediaFiles = getMediaFilesForRange(
      videos,
      finalStartMs,
      finalEndMs,
      pictureDuration,
      flagStartVideoId || activeVideo?.id
    );
    const fileNames = Array.from(new Set(mediaFiles.map((m) => m.name)));
    const directoryNames = Array.from(
      new Set(
        mediaFiles
          .map((m) => m.directoryPath || m.folderPath || m.relativePath || '')
          .filter(Boolean)
      )
    );

    // Save up to 5 minutes into the future in case user extends flag duration
    const futureEndMs = finalEndMs + 5 * 60 * 1000;
    const futureMediaFiles = getMediaFilesForRange(videos, finalEndMs, futureEndMs, pictureDuration);
    const futureFileNames = Array.from(new Set(futureMediaFiles.map((m) => m.name)));
    const futureDirNames = Array.from(
      new Set(
        futureMediaFiles
          .map((m) => m.directoryPath || m.folderPath || m.relativePath || '')
          .filter(Boolean)
      )
    );
    const allDirectoryPaths = Array.from(new Set([...directoryNames, ...futureDirNames]));

    const newFlag: SavedFlag = {
      id: `flag_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
      title: finalTitle,
      category: finalCategory,
      notes: notes.trim() || undefined,
      startMs: finalStartMs,
      endMs: finalEndMs,
      duration: parseFloat(finalDurSec.toFixed(2)),
      isPoint: isPointFlag,
      createdAt: Date.now(),
      albumId: flagAlbum?.id || null,
      albumName: flagAlbum?.name || null,
      mediaFiles,
      fileNames,
      directoryNames,
      directoryPaths: allDirectoryPaths,
      futureMediaFiles,
      futureFileNames,
      maxExtendableMs: futureEndMs,
    };

    addSavedFlag(newFlag);
    onFlagSaved?.(newFlag);
    if (isStandalone) {
      showAppToast({
        variant: 'success',
        title: 'Flag Added',
        message: flagAlbum ? `"${finalTitle}" in album "${flagAlbum.name}"` : `"${finalTitle}"`,
      });
    }
    onClose();
  };

  if (!isOpen) return null;

  const isStandalonePhoto = Boolean(isStandalone && activeVideo && isPhoto(activeVideo.file));
  const clipStartMs = activeVideo?.startTime ?? 0;
  const clipDurationMs = Math.max(0, activeVideo?.duration ?? 0) * 1000;
  const positionLabel = (ms: number) =>
    isStandalone && !isStandalonePhoto
      ? formatDuration((ms - clipStartMs) / 1000)
      : new Date(ms).toLocaleTimeString();

  const content = (
    <div className="fixed inset-0 z-[100050] pointer-events-none select-none">
      <div
        className="fixed bottom-20 left-4 z-[100050] pointer-events-auto w-[calc(100vw-32px)] sm:w-[550px] max-h-[min(85vh,calc(100vh-88px))] overflow-hidden rounded-2xl bg-zinc-900/95 border border-zinc-700/90 shadow-[0_20px_60px_rgba(0,0,0,0.9)] text-white flex flex-col font-sans animate-in fade-in slide-in-from-bottom-3 duration-150 ring-1 ring-emerald-500/30 backdrop-blur-md"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 pb-3 flex flex-col gap-3">
        {/* Header */}
        <div className="flex items-center gap-2.5 border-b border-zinc-800 pb-2.5">
          <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.3)] shrink-0">
            <Flag className="w-4 h-4 fill-current" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white tracking-wide">New Flag</h2>
            <p className="text-[10px] text-zinc-400">
              {isStandalonePhoto
                ? "Save this picture as a flag"
                : isStandalone
                  ? "Save this point, or move End to save a range"
                  : "Save this point, or play or scrub to where the range should end"}
            </p>
          </div>
        </div>

        {/* Album the flag belongs to, always with its full name */}
        <div
          data-flag-album
          className="flex items-start gap-2 bg-emerald-950/40 border border-emerald-700/50 rounded-xl px-2.5 py-2"
        >
          <FolderOpen className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] text-emerald-300/90">
              {flagAlbum
                ? albumChoices.length > 1
                  ? `This file is in ${albumChoices.length} albums. The flag opens in:`
                  : "This flag opens in album:"
                : "This flag is not in an album"}
            </div>
            {albumChoices.length > 1 ? (
              <select
                data-flag-album-select
                value={flagAlbum?.id}
                onChange={(e) => setSelectedAlbumId(e.target.value)}
                className="mt-1 w-full bg-zinc-950 border border-emerald-700/70 rounded-lg px-2 py-1.5 text-sm font-bold text-white cursor-pointer focus:outline-none focus:border-emerald-400"
              >
                {albumChoices.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            ) : (
              flagAlbum && (
                <div className="text-sm font-bold text-white leading-snug [overflow-wrap:anywhere]">
                  {flagAlbum.name}
                </div>
              )
            )}
          </div>
        </div>

        {/* Range: what is playing, and the play control that sets the end of the range */}
        <div className="flex flex-col gap-2 bg-zinc-950/80 border border-zinc-800 rounded-xl p-2.5 text-xs">
          <div className="flex items-start gap-1.5 min-w-0">
            {activeVideo && isPhoto(activeVideo.file) ? (
              <ImageIcon className="w-3.5 h-3.5 text-pink-400 shrink-0 mt-0.5" />
            ) : (
              <Film className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
            )}
            <span className="text-zinc-200 font-medium text-[11px] min-w-0 [overflow-wrap:anywhere]">
              {activeVideo?.name || 'Active Playback'}
            </span>
          </div>

          <div className="flex items-center flex-wrap gap-x-3 gap-y-2 pt-2 border-t border-zinc-800">
            {onTogglePlay && (
              <button
                type="button"
                data-flag-play
                onClick={onTogglePlay}
                className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  isPlaying
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-200 hover:bg-amber-500/30'
                    : 'bg-zinc-800 hover:bg-zinc-700 text-white border-zinc-600'
                }`}
                title={isPlaying ? 'Pause the video' : 'Play the video'}
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
            )}
            <div className="flex items-center gap-1.5 text-zinc-300 font-mono text-[11px] tabular-nums">
              <Clock className="w-3 h-3 text-zinc-500" />
              <span>
                {positionLabel(rangeStart)}
                {liveRangeDurationSec > 0.1 && ` to ${positionLabel(rangeEnd)}`}
              </span>
            </div>
            <div className="flex items-center gap-1.5 ml-auto text-[11px] font-mono">
              <span className="text-zinc-400">Range:</span>
              <span
                className={`font-bold px-1.5 py-0.5 rounded border tabular-nums ${
                  liveRangeDurationSec > 0.1
                    ? 'text-blue-300 bg-blue-950/80 border-blue-700/80 shadow-[0_0_8px_rgba(59,130,246,0.3)]'
                    : 'text-zinc-400 bg-zinc-900 border-zinc-800'
                }`}
              >
                {liveRangeDurationSec > 0.1 ? `${liveRangeDurationSec.toFixed(1)}s` : '3.0s (Point)'}
              </span>
            </div>
          </div>

          {isStandalone && !isStandalonePhoto && clipDurationMs > 1000 && (
            <div className="flex flex-col gap-1.5 pt-2 border-t border-zinc-800">
              {(["Start", "End"] as const).map((edge) => {
                const valueMs = edge === "Start" ? flagStartMs : standaloneEndMs;
                return (
                  <label key={edge} className="flex items-center gap-2 text-[11px] text-zinc-300">
                    <span className="w-8 shrink-0">{edge}</span>
                    <input
                      type="range"
                      data-flag-edge={edge}
                      min={0}
                      max={clipDurationMs}
                      step={100}
                      value={valueMs - clipStartMs}
                      onChange={(e) => {
                        const next = clipStartMs + Number(e.target.value);
                        if (edge === "Start") {
                          setFlagStartMs(next);
                          // End follows a point, and never comes before the start
                          setStandaloneEndMs((end) => (end === flagStartMs ? next : Math.max(end, next)));
                        } else {
                          setStandaloneEndMs(Math.max(next, flagStartMs));
                        }
                      }}
                      className="flex-1 min-w-0 accent-emerald-500 cursor-pointer"
                    />
                    <span className="w-14 text-right font-mono tabular-nums">
                      {formatDuration((valueMs - clipStartMs) / 1000)}
                    </span>
                  </label>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setFlagStartMs(clipStartMs);
                  setStandaloneEndMs(clipStartMs + clipDurationMs);
                }}
                className="self-end px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] text-zinc-200 cursor-pointer"
              >
                Whole video
              </button>
            </div>
          )}

          <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-1">
            <Layers className="w-3 h-3 text-blue-400 shrink-0" />
            <span>
              {liveSpannedMedia.length} item{liveSpannedMedia.length === 1 ? '' : 's'} (
              {liveVideosCount} vid{liveVideosCount === 1 ? '' : 's'}, {livePhotosCount} pic{livePhotosCount === 1 ? '' : 's'})
            </span>
          </div>
        </div>

        {/* Title / Name Input */}
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold text-zinc-300 flex items-center justify-between">
            <span>Flag Name:</span>
            <span className="text-[9px] text-zinc-500 font-normal">{isStandalonePhoto ? "Enter saves the flag" : "Enter saves a 3s point"}</span>
          </label>
          <input
            ref={inputRef}
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSave(true);
              }
            }}
            placeholder={`e.g. Flag @ ${new Date(flagStartMs).toLocaleTimeString()}`}
            className="w-full bg-zinc-950 border border-zinc-700/80 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all"
          />
        </div>

        {/* Category Selection */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1">
              <Tag className="w-3 h-3 text-emerald-400" />
              <span>Category:</span>
            </label>
            {!showCustomCatInput ? (
              <button
                type="button"
                onClick={() => setShowCustomCatInput(true)}
                className="text-[10px] text-emerald-400 hover:text-emerald-300 flex items-center gap-0.5 font-medium cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Category</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowCustomCatInput(false)}
                className="text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>

          {/* Custom Category Input (if open) */}
          {showCustomCatInput && (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customCatName}
                onChange={(e) => setCustomCatName(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomCategory();
                  }
                }}
                placeholder="New category..."
                className="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                autoFocus
              />
              <button
                type="button"
                onClick={handleAddCustomCategory}
                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors cursor-pointer"
              >
                Add
              </button>
            </div>
          )}

          {/* Category Chips */}
          <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto pr-1">
            {categories.map((cat) => {
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all flex items-center gap-1 cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-500 text-black font-bold shadow-[0_0_8px_rgba(16,185,129,0.35)]'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white border border-zinc-700/50'
                  }`}
                >
                  {isSelected && <Check className="w-2.5 h-2.5 stroke-[3px]" />}
                  <span>{cat}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Notes */}
        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-semibold text-zinc-400">
            Notes / Observations (Optional):
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Add relevant notes..."
            rows={1}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-600 resize-none"
          />
        </div>

        </div>

        {/* Action Buttons, always in view */}
        <div className="shrink-0 flex flex-wrap items-stretch gap-2 px-4 pt-3 pb-4 border-t border-zinc-800">
          <button
            type="button"
            onClick={() => handleSave(true)}
            className="flex-1 whitespace-nowrap py-2 px-2 rounded-xl font-bold text-xs bg-gradient-to-t from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-black shadow-[0_0_14px_rgba(16,185,129,0.3)] transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer"
            title="Save as 3-second point flag (Default, Press Enter)"
          >
            <Flag className="w-3 h-3 fill-current shrink-0" />
            <span>{isStandalonePhoto ? "Save Flag" : "Save Point (3s)"}</span>
          </button>
          <button
            type="button"
            hidden={isStandalonePhoto}
            onClick={() => handleSave(false)}
            className="flex-1 whitespace-nowrap py-2 px-2 rounded-xl font-bold text-xs bg-gradient-to-t from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-[0_0_14px_rgba(59,130,246,0.3)] transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer border border-blue-400/30"
            title="Save range from flag start to current playback/scrub point"
          >
            <Clock className="w-3 h-3 shrink-0" />
            <span>Save Range</span>
            <span className="px-1 rounded bg-black/40 font-mono text-[10px] text-blue-200 border border-blue-400/40 tabular-nums">
              {liveRangeDurationSec > 0.1 ? `${liveRangeDurationSec.toFixed(1)}s` : '3.0s'}
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 whitespace-nowrap py-2 px-2 rounded-xl font-bold text-xs bg-red-600 hover:bg-red-500 text-white transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer"
            title="Close without saving (Esc)"
          >
            <X className="w-3.5 h-3.5 shrink-0" />
            <span>Cancel</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, topLayerPortalTarget(surfaceWin)) : null;
}
