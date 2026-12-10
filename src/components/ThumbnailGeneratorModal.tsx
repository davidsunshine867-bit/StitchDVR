import React, { useState, useEffect, useRef, useCallback } from 'react';
import { VideoFile } from '../types';
import {
  Sparkles,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Check,
  Film,
  Clock,
  HardDrive,
  Sliders,
  Image as ImageIcon
} from 'lucide-react';
import {
  getPlayableFile,
  formatInfoDuration,
  formatInfoSize,
  thumbnailCache,
  thumbnailStageMap,
  thumbnailFailCountMap,
  isPhoto,
  ThumbnailPrioritization
} from '../utils';

interface FrameItem {
  time: number;
  dataUrl: string;
}

interface ThumbnailGeneratorModalProps {
  video: VideoFile | null;
  allVideos?: VideoFile[];
  isOpen: boolean;
  onClose: () => void;
  onApplyThumbnail: (videoId: string, dataUrl: string) => void;
}

export function ThumbnailGeneratorModal({
  video,
  allVideos = [],
  isOpen,
  onClose,
  onApplyThumbnail
}: ThumbnailGeneratorModalProps) {
  const [selectedVideo, setSelectedVideo] = useState<VideoFile | null>(null);
  const activeVideo = selectedVideo || video;
  const [frames, setFrames] = useState<FrameItem[]>([]);
  const [selectedDataUrl, setSelectedDataUrl] = useState<string | null>(null);
  const [selectedTimeSec, setSelectedTimeSec] = useState<number>(0);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('');
  const [isError, setIsError] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const cancelRef = useRef<boolean>(false);
  const generationRunIdRef = useRef<number>(0);

  // Sync state when modal opens or closes or video prop changes
  useEffect(() => {
    if (!isOpen) {
      cancelRef.current = true;
      setSelectedVideo(null);
      setFrames([]);
      setSelectedDataUrl(null);
      setIsGenerating(false);
      setIsError(false);
      setErrorMessage('');
    } else if (video) {
      setSelectedVideo(null);
      // Immediately display cached thumbnail if available for instant visual feedback
      const cached = thumbnailCache.get(video.id);
      if (cached && cached !== 'error') {
        setSelectedDataUrl(cached);
      }
    }
  }, [isOpen, video]);

  // Main Generator Procedure
  const runGeneration = useCallback((targetVid: VideoFile, randomSeedTime?: number) => {
    if (!targetVid || !targetVid.file) {
      setIsError(true);
      setErrorMessage('No video file stream available for thumbnail generation.');
      setIsGenerating(false);
      return;
    }

    try {
      ThumbnailPrioritization.tagPriorityId(targetVid.id);
    } catch (_) {}

    const currentRunId = ++generationRunIdRef.current;
    cancelRef.current = false;

    setIsGenerating(true);
    setIsError(false);
    setErrorMessage('');
    setProgress(5);
    setStatusText('Accessing video file stream...');
    setFrames([]);

    // Keep existing cached thumb as preview if we have one
    const cached = thumbnailCache.get(targetVid.id);
    if (cached && cached !== 'error') {
      setSelectedDataUrl(cached);
    } else {
      setSelectedDataUrl(null);
    }

    // Photo check
    if (isPhoto(targetVid.file as File)) {
      setStatusText('Processing image file...');
      const reader = new FileReader();
      reader.onload = (e) => {
        if (generationRunIdRef.current !== currentRunId) return;
        const url = e.target?.result as string;
        setSelectedDataUrl(url);
        setFrames([{ time: 0, dataUrl: url }]);
        setProgress(100);
        setStatusText('Image thumbnail ready!');
        setIsGenerating(false);
      };
      reader.onerror = () => {
        if (generationRunIdRef.current !== currentRunId) return;
        setIsError(true);
        setErrorMessage('Failed to read image file.');
        setIsGenerating(false);
      };
      reader.readAsDataURL(targetVid.file as File);
      return;
    }

    // 30-Second Timeout Safeguard
    const timeoutId = setTimeout(() => {
      if (generationRunIdRef.current === currentRunId && !cancelRef.current) {
        cancelRef.current = true;
        setIsGenerating(false);
        setIsError(true);
        setErrorMessage(
          'Generation Failed: Process timed out after 30 seconds. The video codec may be unsupported or unreadable.'
        );
      }
    }, 30000);

    const playable = getPlayableFile(targetVid.file as File) || targetVid.file;
    if (!playable) {
      setIsError(true);
      setErrorMessage('No playable video stream found.');
      setIsGenerating(false);
      return;
    }

    let mediaUrl = '';
    try {
      mediaUrl = URL.createObjectURL(playable);
    } catch (err: any) {
      setIsError(true);
      setErrorMessage(`Failed to create object URL: ${err?.message || 'File access error'}`);
      setIsGenerating(false);
      return;
    }

    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = mediaUrl;

    const cleanup = () => {
      clearTimeout(timeoutId);
      v.onerror = null;
      v.onloadedmetadata = null;
      v.onseeked = null;
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch (_) {}
      if (mediaUrl) {
        try {
          URL.revokeObjectURL(mediaUrl);
        } catch (_) {}
      }
    };

    v.onerror = () => {
      if (generationRunIdRef.current !== currentRunId || cancelRef.current) return;
      cleanup();
      setIsGenerating(false);
      setIsError(true);
      setErrorMessage('Generation Failed: Browser was unable to decode this video file.');
    };

    v.onloadedmetadata = async () => {
      if (generationRunIdRef.current !== currentRunId || cancelRef.current) {
        cleanup();
        return;
      }

      const dur = v.duration;
      if (!dur || isNaN(dur) || dur <= 0) {
        cleanup();
        setIsGenerating(false);
        setIsError(true);
        setErrorMessage('Generation Failed: Video duration is invalid or 0 seconds.');
        return;
      }

      setProgress(20);
      setStatusText(`Video metadata loaded (${formatInfoDuration(dur)}). Extracting filmstrip sequence...`);

      const totalFrames = 10;
      const timestamps = Array.from(
        { length: totalFrames },
        (_, i) => (dur / totalFrames) * (i + 0.5)
      );

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const scale = 4.0;
      canvas.width = Math.round(160 * scale);
      canvas.height = (v.videoHeight / v.videoWidth) * canvas.width || Math.round(90 * scale);

      const extractedFrames: FrameItem[] = [];

      for (let i = 0; i < timestamps.length; i++) {
        if (generationRunIdRef.current !== currentRunId || cancelRef.current) {
          cleanup();
          return;
        }

        const t = timestamps[i];
        setStatusText(`Extracting frame ${i + 1} of ${totalFrames} (${formatInfoDuration(t)})...`);
        const p = 20 + Math.round(((i + 1) / totalFrames) * 60);
        setProgress(p);

        await new Promise<void>((resolve) => {
          const frameTimer = setTimeout(() => {
            resolve();
          }, 3500);

          v.onseeked = () => {
            clearTimeout(frameTimer);
            if (ctx && generationRunIdRef.current === currentRunId && !cancelRef.current) {
              try {
                ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
                const url = canvas.toDataURL('image/jpeg', 0.95);
                extractedFrames.push({ time: t, dataUrl: url });
              } catch (e) {
                console.error('Canvas error:', e);
              }
            }
            resolve();
          };
          v.currentTime = Math.min(t, dur - 0.1);
        });
      }

      if (generationRunIdRef.current !== currentRunId || cancelRef.current) {
        cleanup();
        return;
      }

      setFrames(extractedFrames);
      setProgress(90);
      setStatusText('Generating preview thumbnail...');

      let targetTime = randomSeedTime;
      if (targetTime === undefined) {
        if (dur > 5) {
          targetTime = Math.floor(Math.random() * (dur - 2)) + 1;
        } else {
          targetTime = Math.random() * dur;
        }
      }

      const finalTimer = setTimeout(() => {
        cleanup();
        if (generationRunIdRef.current === currentRunId) {
          setProgress(100);
          setStatusText('Filmstrip & Thumbnail ready!');
          setIsGenerating(false);
        }
      }, 4000);

      v.onseeked = () => {
        clearTimeout(finalTimer);
        if (ctx && generationRunIdRef.current === currentRunId && !cancelRef.current) {
          try {
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const highResUrl = canvas.toDataURL('image/jpeg', 0.85);
            setSelectedDataUrl(highResUrl);
            setSelectedTimeSec(targetTime!);
          } catch (e) {
            console.error('Final preview error:', e);
          }
        }
        cleanup();
        if (generationRunIdRef.current === currentRunId) {
          setProgress(100);
          setStatusText('Filmstrip & Thumbnail ready!');
          setIsGenerating(false);
        }
      };
      v.currentTime = Math.min(targetTime, dur - 0.1);
    };
  }, []);

  // Initial trigger when modal opens or video changes
  useEffect(() => {
    if (isOpen && activeVideo) {
      runGeneration(activeVideo);
    }
    return () => {
      cancelRef.current = true;
    };
  }, [isOpen, activeVideo?.id, runGeneration]);

  // Custom timestamp seek handler (when user scrubs range slider)
  const handleCustomSeek = useCallback(
    (seekTimeSec: number) => {
      if (!activeVideo || !activeVideo.file || isGenerating) return;

      setSelectedTimeSec(seekTimeSec);
      setStatusText(`Rendering preview at ${formatInfoDuration(seekTimeSec)}...`);

      const playable = getPlayableFile(activeVideo.file as File) || activeVideo.file;
      if (!playable) return;
      let mediaUrl = '';
      try {
        mediaUrl = URL.createObjectURL(playable);
      } catch (_) {
        return;
      }
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.src = mediaUrl;

      v.onloadedmetadata = () => {
        v.currentTime = Math.min(seekTimeSec, Math.max(0, (v.duration || 10) - 0.1));
      };

      v.onseeked = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const scale = 5.0;
        canvas.width = Math.round(160 * scale);
        canvas.height = (v.videoHeight / v.videoWidth) * canvas.width || Math.round(90 * scale);

        if (ctx) {
          try {
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
            setSelectedDataUrl(dataUrl);
            setStatusText(`Preview updated at ${formatInfoDuration(seekTimeSec)}`);
          } catch (e) {
            console.error(e);
          }
        }
        v.removeAttribute('src');
        v.load();
        URL.revokeObjectURL(mediaUrl);
      };

      v.onerror = () => {
        v.removeAttribute('src');
        v.load();
        URL.revokeObjectURL(mediaUrl);
      };
    },
    [activeVideo, isGenerating]
  );

  // Apply Thumbnail Handler
  const handleApply = () => {
    if (!activeVideo || !selectedDataUrl) return;

    thumbnailCache.set(activeVideo.id, selectedDataUrl);
    thumbnailStageMap.set(activeVideo.id, 3);
    thumbnailFailCountMap.delete(activeVideo.id);

    const origId = (activeVideo as any).originalId;
    if (origId) {
      thumbnailCache.set(origId, selectedDataUrl);
      thumbnailStageMap.set(origId, 3);
      thumbnailFailCountMap.delete(origId);
    }

    onApplyThumbnail(activeVideo.id, selectedDataUrl);

    window.dispatchEvent(
      new CustomEvent('thumb-generated', {
        detail: { id: activeVideo.id, videoId: activeVideo.id, url: selectedDataUrl }
      })
    );
    if (origId && origId !== activeVideo.id) {
      window.dispatchEvent(
        new CustomEvent('thumb-generated', {
          detail: { id: origId, videoId: origId, url: selectedDataUrl }
        })
      );
    }

    onClose();
  };

  // Re-generate button click
  const handleRegenerateRandom = () => {
    if (!activeVideo) return;
    const dur = activeVideo.duration || 30;
    const newRandomTime = Math.random() * (dur * 0.9);
    runGeneration(activeVideo, newRandomTime);
  };

  // Try Nearby Video Clip
  const handleTryNearbyVideo = () => {
    if (!allVideos || allVideos.length <= 1) return;
    const currIdx = allVideos.findIndex((v) => v.id === activeVideo?.id);
    const nextIdx = (currIdx + 1 + Math.floor(Math.random() * (allVideos.length - 1))) % allVideos.length;
    const nextVideo = allVideos[nextIdx];
    setSelectedVideo(nextVideo);
  };

  if (!isOpen || !activeVideo) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-zinc-900 border border-zinc-700/80 p-5 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col gap-4 text-zinc-200 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3.5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white leading-tight">
                Thumbnail & Filmstrip Generator
              </h3>
              <p className="text-xs text-zinc-400 font-mono truncate max-w-[360px]" title={activeVideo.name}>
                {activeVideo.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Video Info Pill */}
        <div className="flex items-center gap-4 px-3 py-2 bg-zinc-950/70 border border-zinc-800/80 rounded-lg text-xs font-mono text-zinc-400">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>Duration: <strong className="text-zinc-200">{formatInfoDuration(activeVideo.duration)}</strong></span>
          </div>
          <div className="flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Size: <strong className="text-zinc-200">{formatInfoSize(activeVideo.size)}</strong></span>
          </div>
        </div>

        {/* Real-time Progress Bar & Status Readout */}
        <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3.5 flex flex-col gap-2.5 shadow-inner">
          <div className="flex items-center justify-between text-xs font-mono">
            <div className="flex items-center gap-2">
              {isGenerating ? (
                <Loader2 className="w-4 h-4 text-blue-400 animate-spin shrink-0" />
              ) : isError ? (
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span className={`font-semibold ${isError ? 'text-red-300' : isGenerating ? 'text-blue-300' : 'text-emerald-300'}`}>
                {statusText || 'Ready'}
              </span>
            </div>
            <span className="text-zinc-400 font-bold">{progress}%</span>
          </div>

          {/* Progress Bar Track */}
          <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 rounded-full ${
                isError ? 'bg-red-500' : progress === 100 ? 'bg-emerald-500' : 'bg-blue-500'
              }`}
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Error State Box */}
        {isError && (
          <div className="bg-red-950/40 border border-red-800/80 rounded-xl p-4 flex flex-col gap-3 text-red-200">
            <div className="flex items-center gap-2 text-sm font-bold text-red-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>Generation Failed</span>
            </div>
            <p className="text-xs text-red-300/90 leading-relaxed font-sans">
              {errorMessage}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => runGeneration(activeVideo)}
                className="px-3.5 py-1.5 bg-red-900/80 hover:bg-red-800 text-white text-xs font-semibold rounded-lg border border-red-700/80 flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Generation</span>
              </button>
              {allVideos.length > 1 && (
                <button
                  type="button"
                  onClick={handleTryNearbyVideo}
                  className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold rounded-lg border border-zinc-700 flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Film className="w-3.5 h-3.5 text-blue-400" />
                  <span>Try Nearby Video Clip</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Filmstrip Bar (Multi-frame Interactive Timeline) */}
        {!isError && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
              <div className="flex items-center gap-1.5 text-zinc-300 font-semibold">
                <Film className="w-4 h-4 text-amber-400" />
                <span>Filmstrip Frames (Click to Select):</span>
              </div>
              <span className="text-[11px] text-zinc-500">{frames.length} frames generated</span>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5 bg-zinc-950/80 p-2 rounded-xl border border-zinc-800/80 overflow-x-auto min-h-[64px] items-center">
              {isGenerating && frames.length === 0 ? (
                <div className="col-span-full py-4 flex items-center justify-center gap-2 text-zinc-500 text-xs font-mono">
                  <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
                  <span>Extracting filmstrip sequence...</span>
                </div>
              ) : frames.length > 0 ? (
                frames.map((frame, idx) => {
                  const isSelected = Math.abs(selectedTimeSec - frame.time) < 1.0;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSelectedDataUrl(frame.dataUrl);
                        setSelectedTimeSec(frame.time);
                      }}
                      className={`relative aspect-video rounded-lg overflow-hidden border transition-all cursor-pointer group ${
                        isSelected
                          ? 'border-emerald-400 ring-2 ring-emerald-400/50 scale-105 z-10'
                          : 'border-zinc-800 hover:border-amber-400/80 hover:scale-102'
                      }`}
                      title={`Select frame at ${formatInfoDuration(frame.time)}`}
                    >
                      <img
                        src={frame.dataUrl}
                        alt={`Frame ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute bottom-0 inset-x-0 bg-black/80 text-[8px] font-mono text-zinc-300 text-center py-0.5 truncate">
                        {formatInfoDuration(frame.time)}
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="col-span-full py-4 text-center text-zinc-500 text-xs font-mono">
                  No filmstrip frames available.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Large Main Thumbnail Preview Box */}
        {!isError && (
          <div className="relative aspect-video bg-black/95 rounded-2xl border border-zinc-800 overflow-hidden flex items-center justify-center shadow-xl group">
            {isGenerating && !selectedDataUrl ? (
              <div className="flex flex-col items-center gap-2 text-zinc-500">
                <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
                <span className="text-xs font-mono">Rendering preview...</span>
              </div>
            ) : selectedDataUrl ? (
              <>
                <img
                  src={selectedDataUrl}
                  alt="Thumbnail Preview"
                  className="w-full h-full object-contain"
                />
                <div className="absolute top-3 left-3 bg-black/85 border border-zinc-700 px-2.5 py-1 rounded-lg text-xs font-mono text-zinc-200 flex items-center gap-1.5 shadow-lg">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Timestamp: <strong className="text-amber-300">{formatInfoDuration(selectedTimeSec)}</strong> ({Math.round(selectedTimeSec)}s)</span>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center gap-2 text-zinc-500 p-4 text-center font-mono text-xs">
                <ImageIcon className="w-8 h-8 text-zinc-600" />
                <span>No thumbnail preview selected.</span>
              </div>
            )}
          </div>
        )}

        {/* Manual Precision Scrubbing Slider & Quick Jumps */}
        {!isError && (
          <div className="flex flex-col gap-2 bg-zinc-950/60 p-3 rounded-xl border border-zinc-800/80">
            <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
              <div className="flex items-center gap-1.5 text-zinc-300 font-semibold">
                <Sliders className="w-3.5 h-3.5 text-blue-400" />
                <span>Scrub Custom Timestamp:</span>
              </div>
              <span className="text-white font-bold">
                {formatInfoDuration(selectedTimeSec)} / {formatInfoDuration(activeVideo.duration)}
              </span>
            </div>

            <input
              type="range"
              min="0"
              max={Math.max(1, activeVideo.duration || 10)}
              step="0.2"
              value={selectedTimeSec}
              disabled={isGenerating}
              onChange={(e) => handleCustomSeek(parseFloat(e.target.value))}
              className="w-full h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
            />

            <div className="flex items-center justify-between gap-1 text-[11px] font-mono pt-1">
              <button
                type="button"
                onClick={() => handleCustomSeek(0.5)}
                disabled={isGenerating}
                className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 rounded text-zinc-300 disabled:opacity-50 cursor-pointer"
              >
                Start (5%)
              </button>
              <button
                type="button"
                onClick={() => handleCustomSeek((activeVideo.duration || 10) * 0.25)}
                disabled={isGenerating}
                className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 rounded text-zinc-300 disabled:opacity-50 cursor-pointer"
              >
                25%
              </button>
              <button
                type="button"
                onClick={() => handleCustomSeek((activeVideo.duration || 10) * 0.5)}
                disabled={isGenerating}
                className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 rounded text-zinc-300 disabled:opacity-50 cursor-pointer"
              >
                Mid (50%)
              </button>
              <button
                type="button"
                onClick={() => handleCustomSeek((activeVideo.duration || 10) * 0.75)}
                disabled={isGenerating}
                className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 rounded text-zinc-300 disabled:opacity-50 cursor-pointer"
              >
                75%
              </button>
              <button
                type="button"
                onClick={handleRegenerateRandom}
                disabled={isGenerating}
                className="px-2.5 py-1 bg-amber-950/60 hover:bg-amber-900/80 text-amber-300 rounded border border-amber-700/50 flex items-center gap-1 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span>Random Offset</span>
              </button>
            </div>
          </div>
        )}

        {/* Modal Action Buttons Footer */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleRegenerateRandom}
            disabled={isGenerating}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-blue-400 border border-zinc-700 flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
            title="Generate a new set of random frame offsets for this video"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
            <span>Re-generate</span>
          </button>

          <button
            type="button"
            onClick={handleApply}
            disabled={!selectedDataUrl || isGenerating}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white flex items-center gap-2 shadow-lg transition-all active:scale-95 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Apply Thumbnail</span>
          </button>
        </div>
      </div>
    </div>
  );
}
