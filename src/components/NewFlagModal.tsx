import React, { useState, useEffect, useRef, useMemo } from 'react';
import { surfacePortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";
import { createPortal } from 'react-dom';
import { Flag, X, Tag, Plus, Check, Clock, Play, Pause, Film, Image as ImageIcon, Layers } from 'lucide-react';
import { VideoFile, Album } from '../types';
import {
  SavedFlag,
  getFlagCategories,
  addCustomFlagCategory,
  getMediaFilesForRange,
  addSavedFlag,
} from '../flagsUtils';
import { isPhoto } from '../utils';

interface NewFlagModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTimestamp: number;
  activeVideo: VideoFile | null;
  videos: VideoFile[];
  activeAlbum: Album | null;
  pictureDuration?: number;
  onFlagSaved?: (flag: SavedFlag) => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
}

export default function NewFlagModal({
  isOpen,
  onClose,
  currentTimestamp,
  activeVideo,
  videos,
  activeAlbum,
  pictureDuration = 3,
  onFlagSaved,
  isPlaying = false,
  onTogglePlay,
}: NewFlagModalProps) {
  const surfaceWin = useSurfaceWindow();
  // Capture frozen start timestamp at modal opening
  const [flagStartMs, setFlagStartMs] = useState<number>(currentTimestamp);

  // Form fields
  const [title, setTitle] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Important');
  const [categories, setCategories] = useState<string[]>(() => getFlagCategories());
  const [showCustomCatInput, setShowCustomCatInput] = useState(false);
  const [customCatName, setCustomCatName] = useState('');
  const [notes, setNotes] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);

  const [flagStartVideoId, setFlagStartVideoId] = useState<string | null>(activeVideo?.id || null);

  // When modal opens, initialize start timestamp to current playback point
  useEffect(() => {
    if (isOpen) {
      setFlagStartMs(currentTimestamp);
      setFlagStartVideoId(activeVideo?.id || null);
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
  }, [isOpen]);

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

  // Auto-pause playback when user focuses text box to prevent accidental time drift while typing description
  const handleInputFocus = () => {
    if (isPlaying && onTogglePlay) {
      onTogglePlay();
    }
  };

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
      albumId: activeAlbum?.id || null,
      albumName: activeAlbum?.name || null,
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
    onClose();
  };

  if (!isOpen) return null;

  const content = (
    <div className="fixed inset-0 z-[100050] pointer-events-none select-none">
      <div
        className="fixed bottom-20 left-4 z-[100050] pointer-events-auto w-[calc(100vw-32px)] sm:w-[420px] max-h-[85vh] overflow-y-auto rounded-2xl bg-zinc-900/95 border border-zinc-700/90 shadow-[0_20px_60px_rgba(0,0,0,0.9)] p-4 text-white flex flex-col gap-3 font-sans animate-in fade-in slide-in-from-bottom-3 duration-150 ring-1 ring-emerald-500/30 backdrop-blur-md"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.3)]">
              <Flag className="w-4 h-4 fill-current" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white tracking-wide flex items-center gap-1.5">
                <span>+ Flag Marker</span>
                {activeAlbum && (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700 truncate max-w-[130px]">
                    {activeAlbum.name}
                  </span>
                )}
              </h2>
              <p className="text-[10px] text-zinc-400">
                Mark 3s point flag or play/scrub to set exact range
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {onTogglePlay && (
              <button
                type="button"
                onClick={onTogglePlay}
                className={`p-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                  isPlaying
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 hover:bg-amber-500/30'
                    : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border-zinc-700'
                }`}
                title={isPlaying ? 'Pause Playback to Type (Space)' : 'Resume Playback'}
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                <span className="text-[10px]">{isPlaying ? 'Playing' : 'Paused'}</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Cancel & Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Current Active Media & Live Scrub Context */}
        <div className="flex flex-col gap-1.5 bg-zinc-950/80 border border-zinc-800 rounded-xl p-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 truncate flex-1 min-w-0">
              {activeVideo && isPhoto(activeVideo.file) ? (
                <ImageIcon className="w-3.5 h-3.5 text-pink-400 shrink-0" />
              ) : (
                <Film className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              )}
              <span className="text-zinc-200 font-medium truncate text-[11px]" title={activeVideo?.name}>
                {activeVideo?.name || 'Active Playback'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0 text-zinc-400 font-mono text-[10px]">
              <Clock className="w-3 h-3 text-zinc-500" />
              <span>Start: {new Date(flagStartMs).toLocaleTimeString()}</span>
            </div>
          </div>

          {/* Range Duration & Spanned Media Info */}
          <div className="flex items-center justify-between pt-1 border-t border-zinc-850/80 text-[10px] font-mono">
            <span className="text-zinc-400 flex items-center gap-1">
              <Layers className="w-3 h-3 text-blue-400" />
              <span>
                {liveSpannedMedia.length} item{liveSpannedMedia.length === 1 ? '' : 's'} (
                {liveVideosCount} vid{liveVideosCount === 1 ? '' : 's'}, {livePhotosCount} pic{livePhotosCount === 1 ? '' : 's'})
              </span>
            </span>
            <div className="flex items-center gap-1">
              <span className="text-zinc-500">Range:</span>
              <span
                className={`font-bold px-1.5 py-0.5 rounded border ${
                  liveRangeDurationSec > 0.1
                    ? 'text-blue-300 bg-blue-950/80 border-blue-700/80 shadow-[0_0_8px_rgba(59,130,246,0.3)]'
                    : 'text-zinc-400 bg-zinc-900 border-zinc-800'
                }`}
              >
                {liveRangeDurationSec > 0.1 ? `${liveRangeDurationSec.toFixed(1)}s` : '3.0s (Point)'}
              </span>
            </div>
          </div>
        </div>

        {/* Title / Name Input */}
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold text-zinc-300 flex items-center justify-between">
            <span>Flag Name:</span>
            <span className="text-[9px] text-zinc-500 font-normal">Press Enter to save default flag</span>
          </label>
          <input
            ref={inputRef}
            type="text"
            value={title}
            onFocus={handleInputFocus}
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
                onFocus={handleInputFocus}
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
          <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pr-1">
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
            onFocus={handleInputFocus}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Add relevant notes..."
            rows={1}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-zinc-600 resize-none"
          />
        </div>

        {/* Action Buttons: Save Flag (Default 3s) vs Save Range */}
        <div className="flex flex-col sm:flex-row items-center gap-2 pt-2 border-t border-zinc-800">
          {/* Primary Default Action: Save Flag (3s Point) */}
          <button
            type="button"
            onClick={() => handleSave(true)}
            className="w-full sm:flex-1 py-2 px-3 rounded-xl font-bold text-xs bg-gradient-to-t from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-black shadow-[0_0_14px_rgba(16,185,129,0.3)] transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer"
            title="Save as 3-second point flag (Default, Press Enter)"
          >
            <Flag className="w-3 h-3 fill-current" />
            <span>Save Flag (3s Point)</span>
          </button>

          {/* Secondary Action: Save Range with Live Timeline/Scrub Duration Counter */}
          <button
            type="button"
            onClick={() => handleSave(false)}
            className="w-full sm:flex-1 py-2 px-3 rounded-xl font-bold text-xs bg-gradient-to-t from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-[0_0_14px_rgba(59,130,246,0.3)] transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer border border-blue-400/30"
            title="Save range from flag start to current playback/scrub point"
          >
            <Clock className="w-3 h-3" />
            <div className="flex items-center gap-1">
              <span>Save Range</span>
              <span className="px-1 py-0.2 rounded bg-black/40 font-mono text-[10px] text-blue-200 border border-blue-400/40">
                {liveRangeDurationSec > 0.1 ? `${liveRangeDurationSec.toFixed(1)}s` : '3.0s'}
              </span>
            </div>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, surfacePortalTarget(surfaceWin)) : null;
}
