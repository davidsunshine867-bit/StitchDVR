import React, { useEffect, useState, useRef } from 'react';
import { repairPreview } from "../videoRepair";
import {
  X,
  Play,
  MapPin,
  Copy,
  Check,
  FolderOpen,
  Waves,
  ExternalLink,
  ChevronDown,
  Image as ImageIcon,
  Video as VideoIcon,
} from 'lucide-react';
import { Album, VideoFile } from '../types';
import { GpsCoordinates, formatGpsForGoogleMaps, getGoogleMapsSearchUrl } from '../gpsUtils';
import {
  createPlayableMediaUrl,
  revokePlayableMediaUrl,
  applyMediaCorsForUrl,
} from '../utils';
import { reportBrokenFileCard } from "../brokenFiles";
import { checkPhotoFile, checkVideoFile } from "../mediaFileCheck";
import { useSurfaceWindow } from "../multiscreen/surfaceContext";
import { usePlayerAudioSync } from '../utils/playerAudioSync';

interface MapMediaPopupModalProps {
  video: VideoFile | null;
  isPhotoItem: boolean;
  coords: GpsCoordinates;
  locationLabel: string;
  isOcean?: boolean;
  isCalculated?: boolean;
  timestampMs?: number;
  startOffsetSec?: number;
  matchingAlbums: Album[];
  onClose: () => void;
  onOpenInAlbum: (album: Album, video: VideoFile, startOffsetSec?: number) => void;
  onItemContextMenu?: (e: React.MouseEvent, offsetSec?: number) => void;
}

export const MapMediaPopupModal: React.FC<MapMediaPopupModalProps> = ({
  video,
  isPhotoItem,
  coords,
  locationLabel,
  isOcean,
  isCalculated,
  timestampMs,
  startOffsetSec = 0,
  matchingAlbums,
  onClose,
  onOpenInAlbum,
  onItemContextMenu,
}) => {
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const surfaceWin = useSurfaceWindow();
  const [loadError, setLoadError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerAudio = usePlayerAudioSync();
  const syncingAudioRef = useRef(false);

  const handleLoadError = () => {
    setLoadError(true);
    if (!video.file || video.isYouTube) return;
    void (isPhotoItem ? checkPhotoFile(video.file) : checkVideoFile(video.file)).then((problem) => {
      if (problem) reportBrokenFileCard({ video, ...problem, isPhoto: isPhotoItem, win: surfaceWin });
    });
  };

  useEffect(() => {
    setLoadError(false);
    setAlbumMenuOpen(false);
    if (!video?.file) {
      setMediaUrl(null);
      return;
    }
    const url = createPlayableMediaUrl(video.file);
    setMediaUrl(url || null);
    return () => {
      if (url && url.startsWith('blob:')) {
        revokePlayableMediaUrl(url);
      }
    };
  }, [video]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !mediaUrl || isPhotoItem) return;
    applyMediaCorsForUrl(el, mediaUrl);
    syncingAudioRef.current = true;
    try {
      el.volume = playerAudio.volume;
      el.muted = playerAudio.muted;
    } finally {
      window.setTimeout(() => {
        syncingAudioRef.current = false;
      }, 0);
    }
    if (startOffsetSec > 0) {
      const applySeek = () => {
        try {
          if (isFinite(el.duration) && el.duration > 0) {
            el.currentTime = Math.min(Math.max(0, el.duration - 0.1), startOffsetSec);
          } else {
            el.currentTime = startOffsetSec;
          }
        } catch {}
      };
      if (el.readyState >= 1) applySeek();
      else {
        el.addEventListener('loadedmetadata', applySeek, { once: true });
        return () => el.removeEventListener('loadedmetadata', applySeek);
      }
    }
  }, [mediaUrl, isPhotoItem, startOffsetSec]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !mediaUrl || isPhotoItem) return;
    syncingAudioRef.current = true;
    try {
      if (Math.abs(el.volume - playerAudio.volume) > 0.002) {
        el.volume = playerAudio.volume;
      }
      if (el.muted !== playerAudio.muted) {
        el.muted = playerAudio.muted;
      }
    } finally {
      window.setTimeout(() => {
        syncingAudioRef.current = false;
      }, 0);
    }
  }, [mediaUrl, isPhotoItem, playerAudio.volume, playerAudio.muted]);

  if (!video) return null;

  const coordText = formatGpsForGoogleMaps(coords) || '';
  const gmUrl = getGoogleMapsSearchUrl(coords);

  const handleCopy = () => {
    if (!coordText) return;
    navigator.clipboard?.writeText(coordText).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleOpenAlbumClick = () => {
    if (matchingAlbums.length === 1) {
      onOpenInAlbum(matchingAlbums[0], video, startOffsetSec);
      onClose();
    } else if (matchingAlbums.length > 1) {
      setAlbumMenuOpen((o) => !o);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] bg-zinc-950 border border-zinc-700/80 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-zinc-900/90 border-b border-zinc-800">
          <div className="flex items-center gap-2 min-w-0">
            {isPhotoItem ? (
              <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <VideoIcon className="w-4 h-4 text-blue-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate" title={video.name}>
                {video.name}
              </div>
              <div className="flex items-center gap-2 text-[10.5px] font-mono text-zinc-400 truncate">
                <span className={isCalculated ? 'text-amber-400' : 'text-emerald-400'}>
                  {isCalculated ? 'Calculated GPS' : 'Real GPS'}
                </span>
                {timestampMs && timestampMs > 0 ? (
                  <>
                    <span>•</span>
                    <span>{new Date(timestampMs).toLocaleString()}</span>
                  </>
                ) : null}
                {locationLabel && (
                  <>
                    <span>•</span>
                    <span className="truncate inline-flex items-center gap-1 text-zinc-300">
                      {isOcean ? (
                        <Waves className="w-3 h-3 text-cyan-400 shrink-0" />
                      ) : (
                        <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                      )}
                      {locationLabel}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white cursor-pointer transition-colors shrink-0"
            title="Close popup viewer (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Media Viewport */}
        <div
          className="flex-1 min-h-[280px] bg-black flex items-center justify-center relative overflow-hidden"
          onContextMenu={(e) => onItemContextMenu?.(e, e.currentTarget.querySelector("video")?.currentTime)}
        >
          {!mediaUrl || loadError ? (
            <div className="text-center p-8 text-zinc-400 space-y-2">
              <Play className="w-8 h-8 mx-auto text-zinc-600" />
              <div className="text-sm font-medium text-zinc-300">
                Unable to preview this file directly in the popup.
              </div>
              <div className="text-xs text-zinc-500">
                Use &ldquo;Open in Album&rdquo; below to load it in the full player.
              </div>
            </div>
          ) : isPhotoItem ? (
            <img
              src={mediaUrl}
              alt={video.name}
              onError={handleLoadError}
              className="max-w-full max-h-[65vh] object-contain"
            />
          ) : (
            <video
              ref={videoRef}
              src={mediaUrl}
              controls
              autoPlay
              playsInline
              muted={playerAudio.muted}
              onVolumeChange={(e) => {
                if (syncingAudioRef.current) return;
                const el = e.currentTarget;
                if (el.muted !== playerAudio.muted) {
                  playerAudio.setMuted(el.muted);
                }
                if (Math.abs(el.volume - playerAudio.volume) > 0.005) {
                  playerAudio.setVolume(el.volume);
                }
              }}
              onError={(e) => {
                void repairPreview(e.currentTarget, video.file as File).then((plays) => {
                  if (!plays) handleLoadError();
                });
              }}
              className="w-full max-h-[65vh] bg-black"
            />
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-4 py-3 bg-zinc-900/90 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400 min-w-0">
            <span className="tabular-nums truncate">{coordText}</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10.5px] cursor-pointer"
              title="Copy coordinates"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            {gmUrl && (
              <a
                href={gmUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10.5px]"
                title="Open coordinates in external web map"
              >
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <div className="relative flex items-center gap-2">
            {matchingAlbums.length > 0 ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={handleOpenAlbumClick}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                  title={
                    matchingAlbums.length > 1
                      ? `Found in ${matchingAlbums.length} albums, choose which album to open`
                      : `Open in ${matchingAlbums[0].name}`
                  }
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>
                    {matchingAlbums.length === 1
                      ? `Open in Album (${matchingAlbums[0].name})`
                      : `Open in Album (${matchingAlbums.length})`}
                  </span>
                  {matchingAlbums.length > 1 && <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {albumMenuOpen && matchingAlbums.length > 1 && (
                  <div className="absolute right-0 bottom-full mb-1.5 w-60 bg-zinc-950 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden z-50">
                    <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-zinc-400 border-b border-zinc-800">
                      Choose Album
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-zinc-800/70">
                      {matchingAlbums.map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => {
                            setAlbumMenuOpen(false);
                            onOpenInAlbum(alb, video, startOffsetSec);
                            onClose();
                          }}
                          className="w-full text-left px-3 py-2 text-xs text-zinc-100 hover:bg-emerald-600/20 hover:text-emerald-200 flex items-center gap-2 cursor-pointer transition-colors"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="truncate">{alb.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <span className="text-[11px] font-mono text-zinc-500">
                No matching album
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
