import { trackLongJob } from "../services/longJobTracker";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Disc3,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Layers,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Shuffle,
  Sliders,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { Album, VideoFile } from "../types";
import {
  createPlayableMediaUrl,
  formatDuration,
  generateThumb,
  isPhoto,
  revokePlayableMediaUrl,
} from "../utils";
import {
  DjScheduledTrack,
  MOVE_TYPE_LABELS,
  PACING_MODE_META,
  RANDOM_TRANSITION_POOL,
  RemixClip,
  RemixMusicTrack,
  RemixPacingMode,
  RemixProject,
  RemixSettings,
  RemixTransitionType,
  TRANSITION_LABELS,
  analyzeAudioTrackBlob,
  computeDjMusicSchedule,
  computeRemixClipsTotalDuration,
  deleteRemixAudioBlob,
  formatMmSs,
  formatRemixCreatedOn,
  generateRemixClips,
  getCombinedBeatGridFromSchedule,
  getNextRemixSequenceNumber,
  getRemixSettings,
  loadAllRemixes,
  loadRemixAudioBlob,
  parseMmSsInput,
  saveAllRemixes,
  saveRemixSettings,
  storeRemixAudioBlob,
} from "../remixUtils";
import { isTauriEnvironment } from "../tauriWindowUtils";
import {
  getEffectiveTargetFps,
  getPerformanceSettings,
  invokeTauriCommand,
  listenTauriEvent,
  pickRifeSavePath,
} from "../performanceSettings";
import { buildSuggestedRifeExportPath, rifeExportQueue } from "../rifeExportQueue";

interface RemixStudioViewProps {
  albums: Album[];
  activeAlbum: Album | null;
  activeAlbumVideos: VideoFile[];
  albumVideosCache: Record<string, VideoFile[]>;
  onEnsureAlbumLoaded: (album: Album) => Promise<VideoFile[]>;
  onBackToPlayer?: () => void;
}

type RemixSubTab = "library" | "studio" | "settings";

interface ClipTimelineSegment {
  clip: RemixClip;
  index: number;
  startSec: number;
  endSec: number;
}

const YOUTUBE_AUDIO_LIBRARY_URL = "https://studio.youtube.com/channel/UC/music";

function getVideoTimestampMs(v: VideoFile): number {
  return v.startTime && v.startTime > 0 ? v.startTime : v.lastModified || 0;
}

function getClipSourcePath(v: VideoFile): string {
  return (
    v.absolutePath ||
    (v.file as any)?.__tauriPath ||
    (v.file as any)?.absolutePath ||
    ""
  );
}

function transitionFilterClass(
  transition: RemixTransitionType,
  inTransitionWindow: boolean,
  progress01: number,
): { opacity: number; filter?: string; transform?: string; flashOpacity: number; dipOpacity: number } {
  if (!inTransitionWindow || transition === "none") {
    return { opacity: 1, flashOpacity: 0, dipOpacity: 0 };
  }
  const p = Math.max(0, Math.min(1, progress01));
  switch (transition) {
    case "crossfade":
      return { opacity: 0.25 + 0.75 * p, flashOpacity: 0, dipOpacity: 0 };
    case "flash_white":
      return { opacity: 1, flashOpacity: (1 - p) * 0.85, dipOpacity: 0 };
    case "dip_black":
      return { opacity: 1, flashOpacity: 0, dipOpacity: (1 - p) * 0.9 };
    case "slide_left":
      return {
        opacity: 0.5 + 0.5 * p,
        transform: `translateX(${((1 - p) * 18).toFixed(2)}%)`,
        flashOpacity: 0,
        dipOpacity: 0,
      };
    case "slide_right":
      return {
        opacity: 0.5 + 0.5 * p,
        transform: `translateX(${(-(1 - p) * 18).toFixed(2)}%)`,
        flashOpacity: 0,
        dipOpacity: 0,
      };
    case "zoom_punch":
      return {
        opacity: 0.7 + 0.3 * p,
        transform: `scale(${(1.16 - 0.16 * p).toFixed(3)})`,
        flashOpacity: 0,
        dipOpacity: 0,
      };
    case "wipe_up":
      return {
        opacity: 0.55 + 0.45 * p,
        transform: `translateY(${((1 - p) * 14).toFixed(2)}%)`,
        flashOpacity: 0,
        dipOpacity: 0,
      };
    case "blur_dissolve":
      return {
        opacity: 0.4 + 0.6 * p,
        filter: `blur(${((1 - p) * 10).toFixed(1)}px)`,
        flashOpacity: 0,
        dipOpacity: 0,
      };
    default:
      return { opacity: 1, flashOpacity: 0, dipOpacity: 0 };
  }
}

function getKenBurnsTransform(
  dir: RemixClip["kenBurnsDirection"],
  clipProgress01: number,
  enabled: boolean,
): string {
  if (!enabled) return "scale(1)";
  const p = Math.max(0, Math.min(1, clipProgress01));
  switch (dir) {
    case "out":
      return `scale(${(1.13 - p * 0.13).toFixed(4)})`;
    case "pan_left":
      return `scale(1.1) translateX(${(3.5 - p * 7).toFixed(2)}%)`;
    case "pan_right":
      return `scale(1.1) translateX(${(-3.5 + p * 7).toFixed(2)}%)`;
    default:
      return `scale(${(1.0 + p * 0.13).toFixed(4)})`;
  }
}

export const RemixStudioView: React.FC<RemixStudioViewProps> = ({
  albums,
  activeAlbum,
  activeAlbumVideos,
  albumVideosCache,
  onEnsureAlbumLoaded,
  onBackToPlayer,
}) => {
  const [subTab, setSubTab] = useState<RemixSubTab>("library");
  const [settings, setSettings] = useState<RemixSettings>(() => getRemixSettings());

  // Persistent Saved Remixes
  const [remixes, setRemixes] = useState<RemixProject[]>([]);
  const [isLoadedRemixes, setIsLoadedRemixes] = useState(false);
  const [selectedRemixId, setSelectedRemixId] = useState<string | null>(null);

  // Builder State (Left panel in Library tab)
  const [builderAlbumId, setBuilderAlbumId] = useState<string>(
    () => activeAlbum?.id || albums.find((a) => !a.isYouTube)?.id || albums[0]?.id || "",
  );
  const [albumSearch, setAlbumSearch] = useState("");
  const [durationInput, setDurationInput] = useState(() =>
    formatMmSs(getRemixSettings().defaultDurationSec),
  );
  const [durationLockedManually, setDurationLockedManually] = useState(false);
  const [draftAddTransitions, setDraftAddTransitions] = useState(
    () => getRemixSettings().addTransitions,
  );
  const [draftPacingMode, setDraftPacingMode] = useState<RemixPacingMode>(
    () => getRemixSettings().pacingMode,
  );
  const [draftIncludePhotos, setDraftIncludePhotos] = useState(
    () => getRemixSettings().includePhotos,
  );
  const [draftMusicTracks, setDraftMusicTracks] = useState<RemixMusicTrack[]>([]);
  const [isAnalyzingMusic, setIsAnalyzingMusic] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [builderNotice, setBuilderNotice] = useState<{
    type: "info" | "error" | "success";
    text: string;
  } | null>(null);

  // Library Filter / Sort State
  const [remixSearch, setRemixSearch] = useState("");
  const [remixAlbumFilter, setRemixAlbumFilter] = useState<string>("all");
  const [remixMinStars, setRemixMinStars] = useState<number>(0);

  // Inline Editing in Library & Studio
  const [renamingRemixId, setRenamingRemixId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  // Card Scrubber Hover Preview
  const [thumbMap, setThumbMap] = useState<Record<string, string>>({});
  const thumbMapRef = useRef<Record<string, string>>({});
  thumbMapRef.current = thumbMap;

  // Player & Timeline Editor State
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [showAddClipModal, setShowAddClipModal] = useState(false);
  const [addClipSearch, setAddClipSearch] = useState("");
  const [addClipPool, setAddClipPool] = useState<VideoFile[]>([]);
  const [isLoadingClipPool, setIsLoadingClipPool] = useState(false);
  const [studioDurationDraft, setStudioDurationDraft] = useState("");

  // Export State
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{
    stage: string;
    percent: number;
    message: string;
    outputPath: string;
  } | null>(null);
  const [exportResultNotice, setExportResultNotice] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  // Media resolution refs
  const mediaPoolByAlbumRef = useRef<Record<string, VideoFile[]>>({});
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [activeMediaUrl, setActiveMediaUrl] = useState<string | null>(null);
  const activeUrlCacheRef = useRef<Map<string, string>>(new Map());
  const audioBufferCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const activeMusicNodesRef = useRef<Array<{ src: AudioBufferSourceNode; gain: GainNode }>>([]);
  const playLoopRafRef = useRef<number | null>(null);
  const lastRafTsRef = useRef<number>(0);
  const playheadRef = useRef<number>(0);
  playheadRef.current = playheadSec;

  const musicFileInputRef = useRef<HTMLInputElement | null>(null);
  const studioMusicInputRef = useRef<HTMLInputElement | null>(null);

  // Keep synced with passed albumVideosCache
  useEffect(() => {
    for (const [aid, list] of Object.entries(albumVideosCache)) {
      if (Array.isArray(list) && list.length > 0) {
        mediaPoolByAlbumRef.current[aid] = list;
      }
    }
    if (activeAlbum && activeAlbumVideos.length > 0) {
      mediaPoolByAlbumRef.current[activeAlbum.id] = activeAlbumVideos;
    }
  }, [activeAlbum, activeAlbumVideos, albumVideosCache]);

  // Initial load from IndexedDB
  useEffect(() => {
    let alive = true;
    loadAllRemixes().then((list) => {
      if (!alive) return;
      setRemixes(list);
      if (list.length > 0) {
        setSelectedRemixId((prev) => prev || list[0].id);
      }
      setIsLoadedRemixes(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Persist remixes whenever edited
  useEffect(() => {
    if (!isLoadedRemixes) return;
    void saveAllRemixes(remixes);
  }, [remixes, isLoadedRemixes]);

  // Ensure builderAlbumId points to a valid local album if albums change
  useEffect(() => {
    if (!builderAlbumId || !albums.some((a) => a.id === builderAlbumId)) {
      const firstLocal = albums.find((a) => !a.isYouTube) || albums[0];
      if (firstLocal) setBuilderAlbumId(firstLocal.id);
    }
  }, [albums, builderAlbumId]);

  const localAlbums = useMemo(() => {
    const q = albumSearch.trim().toLowerCase();
    return albums
      .filter((a) => !a.isYouTube)
      .filter((a) => {
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          (a.directories || []).some((d) => d.toLowerCase().includes(q))
        );
      });
  }, [albums, albumSearch]);

  const selectedRemix = useMemo(
    () => remixes.find((r) => r.id === selectedRemixId) || null,
    [remixes, selectedRemixId],
  );

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      for (const url of activeUrlCacheRef.current.values()) {
        revokePlayableMediaUrl(url);
      }
      activeUrlCacheRef.current.clear();
    };
  }, []);

  const stopAllMusicPlayback = useCallback(() => {
    for (const node of activeMusicNodesRef.current) {
      try {
        node.src.stop();
        node.src.disconnect();
        node.gain.disconnect();
      } catch {
        // already stopped
      }
    }
    activeMusicNodesRef.current = [];
  }, []);

  const resolveAlbumMedia = useCallback(
    async (albumId: string): Promise<VideoFile[]> => {
      if (activeAlbum?.id === albumId && activeAlbumVideos.length > 0) {
        mediaPoolByAlbumRef.current[albumId] = activeAlbumVideos;
        return activeAlbumVideos;
      }
      const inMemo =
        albumVideosCache[albumId] || mediaPoolByAlbumRef.current[albumId];
      if (inMemo && inMemo.length > 0) {
        mediaPoolByAlbumRef.current[albumId] = inMemo;
        return inMemo;
      }
      const targetAlbum = albums.find((a) => a.id === albumId);
      if (!targetAlbum) return [];
      const loaded = await onEnsureAlbumLoaded(targetAlbum);
      mediaPoolByAlbumRef.current[albumId] = loaded;
      return loaded;
    },
    [activeAlbum, activeAlbumVideos, albumVideosCache, albums, onEnsureAlbumLoaded],
  );

  // Helper: request lazy thumbnails for key clip IDs
  const ensureClipThumbnail = useCallback(
    async (clip: RemixClip, albumId: string) => {
      const key = `${clip.sourceVideoId}`;
      if (thumbMapRef.current[key]) return;
      const pool =
        mediaPoolByAlbumRef.current[albumId] ||
        albumVideosCache[albumId] ||
        (activeAlbum?.id === albumId ? activeAlbumVideos : []);
      const found =
        pool.find((v) => v.id === clip.sourceVideoId) ||
        pool.find(
          (v) =>
            (clip.absolutePath && getClipSourcePath(v) === clip.absolutePath) ||
            v.name === clip.sourceName,
        );
      if (!found?.file) return;
      try {
        const thumbUrl = await generateThumb(
          found.file as unknown as File,
          1,
          clip.isPhoto ? undefined : Math.max(0.2, clip.startOffsetSec),
          "visible",
        );
        if (thumbUrl) {
          setThumbMap((prev) => (prev[key] ? prev : { ...prev, [key]: thumbUrl }));
        }
      } catch {
        // ignore thumbnail fail
      }
    },
    [activeAlbum, activeAlbumVideos, albumVideosCache],
  );

  // Hydrate thumbnails for visible remix cards
  useEffect(() => {
    if (remixes.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const r of remixes.slice(0, 12)) {
        if (cancelled) break;
        const pool =
          mediaPoolByAlbumRef.current[r.albumId] || albumVideosCache[r.albumId];
        if (!pool || pool.length === 0) continue;
        const step = Math.max(1, Math.floor(r.clips.length / 6));
        for (let i = 0; i < r.clips.length; i += step) {
          if (cancelled) break;
          await ensureClipThumbnail(r.clips[i], r.albumId);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [remixes, albumVideosCache, ensureClipThumbnail]);

  // ============================================================================
  // Music File Upload & DJ Schedule Preview (Draft + Active Studio Remix)
  // ============================================================================

  const handleUploadMusicFiles = useCallback(
    async (files: FileList | null, target: "draft" | "studio") => {
      if (!files || files.length === 0) return;
      setIsAnalyzingMusic(true);
      setBuilderNotice(null);
      try {
        const newTracks: RemixMusicTrack[] = [];
        const existingLen =
          target === "draft"
            ? draftMusicTracks.length
            : selectedRemix?.musicTracks.length || 0;

        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const blobId = `aud_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
          await storeRemixAudioBlob(blobId, f);
          const analyzed = await analyzeAudioTrackBlob(f, f.name);
          newTracks.push({
            id: `trk_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
            name: f.name,
            mimeType: f.type || "audio/mpeg",
            size: f.size,
            durationSec: analyzed.durationSec,
            bpm: analyzed.bpm,
            beatTimesSec: analyzed.beatTimesSec,
            firstDownbeatSec: analyzed.firstDownbeatSec,
            customKeepSec: null,
            volume: 1.0,
            blobId,
            order: existingLen + i,
          });
        }

        if (target === "draft") {
          setDraftMusicTracks((prev) => {
            const combined = [...prev, ...newTracks];
            if (settings.autoDurationFromMusic && !durationLockedManually) {
              const dj = computeDjMusicSchedule(
                combined,
                0,
                settings.crossfadeSec,
              );
              setDurationInput(formatMmSs(Math.round(dj.totalDurationSec)));
            }
            return combined;
          });
        } else if (selectedRemix) {
          setRemixes((prev) =>
            prev.map((r) => {
              if (r.id !== selectedRemix.id) return r;
              const combined = [...r.musicTracks, ...newTracks].map((t, idx) => ({
                ...t,
                order: idx,
              }));
              return { ...r, musicTracks: combined, updatedAt: Date.now() };
            }),
          );
        }
      } catch (err: any) {
        setBuilderNotice({
          type: "error",
          text: `Failed loading audio track: ${err?.message || String(err)}`,
        });
      } finally {
        setIsAnalyzingMusic(false);
      }
    },
    [
      draftMusicTracks.length,
      durationLockedManually,
      selectedRemix,
      settings.autoDurationFromMusic,
      settings.crossfadeSec,
    ],
  );

  const draftDjPreview = useMemo(() => {
    const parsedTarget = parseMmSsInput(durationInput);
    const useAuto =
      draftMusicTracks.length > 0 &&
      settings.autoDurationFromMusic &&
      !durationLockedManually;
    return computeDjMusicSchedule(
      draftMusicTracks,
      useAuto ? 0 : parsedTarget || settings.defaultDurationSec,
      settings.crossfadeSec,
    );
  }, [
    draftMusicTracks,
    durationInput,
    durationLockedManually,
    settings.autoDurationFromMusic,
    settings.crossfadeSec,
    settings.defaultDurationSec,
  ]);

  // ============================================================================
  // Generate New Remix
  // ============================================================================

  const handleGenerateRemix = useCallback(
    async (explicitAlbumId?: string, overrideDurationSec?: number) => {
      const targetAlbumId = explicitAlbumId || builderAlbumId;
      const targetAlbum = albums.find((a) => a.id === targetAlbumId);
      if (!targetAlbum) {
        setBuilderNotice({ type: "error", text: "Select an album first." });
        return;
      }

      setIsGenerating(true);
      setBuilderNotice({
        type: "info",
        text: `Scanning "${targetAlbum.name}" media timeline...`,
      });

      try {
        const pool = await resolveAlbumMedia(targetAlbum.id);
        const validMedia = pool.filter((v) => !v.excluded && !v.isYouTube);
        if (validMedia.length === 0) {
          setBuilderNotice({
            type: "error",
            text: `No media files found in "${targetAlbum.name}". Try opening or refreshing the album folder first.`,
          });
          setIsGenerating(false);
          return;
        }

        let targetSec =
          overrideDurationSec ??
          parseMmSsInput(durationInput) ??
          settings.defaultDurationSec;
        if (
          overrideDurationSec === undefined &&
          draftMusicTracks.length > 0 &&
          settings.autoDurationFromMusic &&
          !durationLockedManually
        ) {
          const djNatural = computeDjMusicSchedule(
            draftMusicTracks,
            0,
            settings.crossfadeSec,
          );
          if (djNatural.totalDurationSec >= 5) {
            targetSec = djNatural.totalDurationSec;
          }
        }
        targetSec = Math.max(5, Math.min(7200, targetSec));

        const dj = computeDjMusicSchedule(
          draftMusicTracks,
          targetSec,
          settings.crossfadeSec,
        );

        const effectiveSettings: RemixSettings = {
          ...settings,
          pacingMode: draftPacingMode,
          addTransitions: draftAddTransitions,
          includePhotos: draftIncludePhotos,
        };

        const clips = generateRemixClips({
          sourceVideos: validMedia,
          targetDurationSec: targetSec,
          settings: effectiveSettings,
          djSchedule: dj.schedule,
        });

        if (clips.length === 0) {
          setBuilderNotice({
            type: "error",
            text: `Could not extract clips from "${targetAlbum.name}" (check Photo/Video inclusion toggles).`,
          });
          setIsGenerating(false);
          return;
        }

        const seq = getNextRemixSequenceNumber(remixes);
        const now = Date.now();
        const actualDur = computeRemixClipsTotalDuration(clips);
        const sourceTotalDur = validMedia.reduce(
          (sum, v) => sum + (v.duration || (isPhoto(v.file) ? 2 : 0)),
          0,
        );

        const clonedTracks: RemixMusicTrack[] = [];
        for (let i = 0; i < draftMusicTracks.length; i++) {
          const tr = draftMusicTracks[i];
          const blob = await loadRemixAudioBlob(tr.blobId);
          const clonedBlobId = `${tr.blobId}_r${seq}`;
          if (blob) await storeRemixAudioBlob(clonedBlobId, blob);
          clonedTracks.push({ ...tr, blobId: clonedBlobId, order: i });
        }

        const project: RemixProject = {
          id: `remix_${now}_${Math.random().toString(36).slice(2, 7)}`,
          albumId: targetAlbum.id,
          albumName: targetAlbum.name,
          name: `Remix #${seq}`,
          createdAt: now,
          updatedAt: now,
          rating: 0,
          notes: "",
          targetDurationSec: Number(targetSec.toFixed(2)),
          actualDurationSec: actualDur,
          sourceTotalDurationSec: Number(sourceTotalDur.toFixed(1)),
          sourceItemCount: validMedia.length,
          pacingMode: draftPacingMode,
          addTransitions: draftAddTransitions,
          kenBurnsPhotos: settings.kenBurnsPhotos,
          crossfadeSec: settings.crossfadeSec,
          musicVolume: settings.defaultMusicVolume,
          musicTracks: clonedTracks,
          clips,
        };

        setRemixes((prev) => [project, ...prev]);
        setSelectedRemixId(project.id);
        setSelectedClipId(project.clips[0]?.id || null);
        setStudioDurationDraft(formatMmSs(Math.round(actualDur)));
        setPlayheadSec(0);
        setIsPlaying(false);
        setBuilderNotice({
          type: "success",
          text: `Created "${project.name}" (${formatMmSs(actualDur)} · ${clips.length} chronological cuts).`,
        });
        setSubTab("studio");
      } catch (err: any) {
        setBuilderNotice({
          type: "error",
          text: `Remix generation failed: ${err?.message || String(err)}`,
        });
      } finally {
        setIsGenerating(false);
      }
    },
    [
      albums,
      builderAlbumId,
      draftAddTransitions,
      draftIncludePhotos,
      draftMusicTracks,
      draftPacingMode,
      durationInput,
      durationLockedManually,
      remixes,
      resolveAlbumMedia,
      settings,
    ],
  );

  // ============================================================================
  // Active Remix Timeline Computation & Playback Synchronization
  // ============================================================================

  const studioTimeline = useMemo(() => {
    if (!selectedRemix) {
      return {
        segments: [] as ClipTimelineSegment[],
        totalDurationSec: 0,
        djSchedule: [] as DjScheduledTrack[],
        beatGrid: [] as number[],
      };
    }
    const segments: ClipTimelineSegment[] = [];
    let cursor = 0;
    selectedRemix.clips.forEach((clip, idx) => {
      const dur = Math.max(0.25, clip.durationSec || 1);
      segments.push({
        clip,
        index: idx,
        startSec: cursor,
        endSec: cursor + dur,
      });
      cursor += dur;
    });
    const dj = computeDjMusicSchedule(
      selectedRemix.musicTracks,
      cursor,
      selectedRemix.crossfadeSec,
    );
    const beatGrid = getCombinedBeatGridFromSchedule(
      dj.schedule,
      cursor,
      settings.fallbackBpm,
    );
    return {
      segments,
      totalDurationSec: cursor,
      djSchedule: dj.schedule,
      beatGrid,
    };
  }, [selectedRemix, settings.fallbackBpm]);

  useEffect(() => {
    if (selectedRemix) {
      setStudioDurationDraft(formatMmSs(Math.round(studioTimeline.totalDurationSec)));
    }
  }, [selectedRemix?.id]);

  // Active clip segment at current playhead
  const activeSegment = useMemo(() => {
    const segs = studioTimeline.segments;
    if (segs.length === 0) return null;
    for (let i = 0; i < segs.length; i++) {
      if (playheadSec < segs[i].endSec - 0.001) return segs[i];
    }
    return segs[segs.length - 1];
  }, [playheadSec, studioTimeline.segments]);

  // Resolve playable ObjectURL for active clip (and preload next 2 clips)
  const getPlayableUrlForClip = useCallback(
    async (clip: RemixClip, albumId: string): Promise<string | null> => {
      const cacheKey = `${albumId}:${clip.sourceVideoId}`;
      const existing = activeUrlCacheRef.current.get(cacheKey);
      if (existing) return existing;

      const pool = await resolveAlbumMedia(albumId);
      const found =
        pool.find((v) => v.id === clip.sourceVideoId) ||
        pool.find(
          (v) =>
            (clip.absolutePath && getClipSourcePath(v) === clip.absolutePath) ||
            v.name === clip.sourceName,
        );
      if (!found?.file) return null;
      const url = createPlayableMediaUrl(found.file as unknown as File);
      if (url) {
        if (activeUrlCacheRef.current.size > 40) {
          const firstKey = activeUrlCacheRef.current.keys().next().value;
          if (firstKey) {
            const oldUrl = activeUrlCacheRef.current.get(firstKey);
            if (oldUrl) revokePlayableMediaUrl(oldUrl);
            activeUrlCacheRef.current.delete(firstKey);
          }
        }
        activeUrlCacheRef.current.set(cacheKey, url);
      }
      return url;
    },
    [resolveAlbumMedia],
  );

  // Sync active media URL when active clip changes
  const activeClipKey = activeSegment
    ? `${selectedRemix?.id}:${activeSegment.clip.id}`
    : "";

  useEffect(() => {
    if (!activeSegment || !selectedRemix) {
      setActiveMediaUrl(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const url = await getPlayableUrlForClip(activeSegment.clip, selectedRemix.albumId);
      if (!cancelled) {
        setActiveMediaUrl(url);
      }
      // Pre-warm next 2 segments silently
      const nextSeg1 = studioTimeline.segments[activeSegment.index + 1];
      const nextSeg2 = studioTimeline.segments[activeSegment.index + 2];
      if (nextSeg1) void getPlayableUrlForClip(nextSeg1.clip, selectedRemix.albumId);
      if (nextSeg2) void getPlayableUrlForClip(nextSeg2.clip, selectedRemix.albumId);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeClipKey]);

  // Sync <video> element currentTime & volume
  useEffect(() => {
    const vid = previewVideoRef.current;
    if (!vid || !activeSegment || activeSegment.clip.isPhoto || !activeMediaUrl) return;
    const desiredOffset =
      activeSegment.clip.startOffsetSec +
      Math.max(0, playheadSec - activeSegment.startSec);
    if (Math.abs((vid.currentTime || 0) - desiredOffset) > 0.35 || !isPlaying) {
      try {
        if (Number.isFinite(desiredOffset) && desiredOffset >= 0) {
          vid.currentTime = desiredOffset;
        }
      } catch {
        // wait for metadata
      }
    }
    vid.muted = activeSegment.clip.muted || activeSegment.clip.volume <= 0.01;
    vid.volume = Math.max(0, Math.min(1, activeSegment.clip.volume));
    if (isPlaying) {
      void vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [activeMediaUrl, activeSegment, isPlaying, playheadSec]);

  // Start / stop synchronized Web Audio DJ Crossfade engine
  const startMusicFromPlayhead = useCallback(
    async (startTimelineSec: number) => {
      stopAllMusicPlayback();
      if (!selectedRemix || selectedRemix.musicTracks.length === 0) return;
      if (selectedRemix.musicVolume <= 0.01) return;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx =
        (window as any).__stitchRemixAudioCtx &&
        (window as any).__stitchRemixAudioCtx.state !== "closed"
          ? ((window as any).__stitchRemixAudioCtx as AudioContext)
          : ((window as any).__stitchRemixAudioCtx = new AudioCtx());
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }

      const nowCtx = ctx.currentTime + 0.04;
      const masterGain = selectedRemix.musicVolume;

      for (const seg of studioTimeline.djSchedule) {
        if (seg.timelineEndSec <= startTimelineSec) continue;

        let buf = audioBufferCacheRef.current.get(seg.track.blobId);
        if (!buf) {
          const blob = await loadRemixAudioBlob(seg.track.blobId);
          if (!blob) continue;
          const arr = await blob.arrayBuffer();
          buf = await ctx.decodeAudioData(arr.slice(0));
          audioBufferCacheRef.current.set(seg.track.blobId, buf);
        }

        const src = ctx.createBufferSource();
        src.buffer = buf;
        const rate = seg.playbackRateBeatMatch || 1;
        src.playbackRate.value = rate;

        const gainNode = ctx.createGain();
        const peakGain = Math.max(0, Math.min(1.5, seg.track.volume * masterGain));
        src.connect(gainNode);
        gainNode.connect(ctx.destination);

        const segStartRel = seg.timelineStartSec - startTimelineSec;
        const trackEndRel = seg.timelineEndSec - startTimelineSec;
        const startAtCtx = nowCtx + Math.max(0, segStartRel);
        const offsetInSource =
          segStartRel < 0
            ? Math.max(0, -segStartRel * rate)
            : 0;
        const remainingTimelineDur =
          segStartRel < 0
            ? seg.timelineEndSec - startTimelineSec
            : seg.keepDurationSec;

        if (remainingTimelineDur <= 0.05) continue;

        // Equal-power-feel linear ramp for DJ fade-in & fade-out overlaps
        const cfInEndCtx = nowCtx + (seg.timelineStartSec + seg.crossfadeInSec - startTimelineSec);
        const cfOutStartCtx =
          nowCtx +
          (seg.timelineEndSec - seg.crossfadeOutSec - startTimelineSec);
        const endAtCtx = nowCtx + trackEndRel;

        if (seg.crossfadeInSec > 0.05 && startTimelineSec < seg.timelineStartSec + seg.crossfadeInSec) {
          const initialRatio =
            startTimelineSec <= seg.timelineStartSec
              ? 0
              : Math.min(1, (startTimelineSec - seg.timelineStartSec) / seg.crossfadeInSec);
          gainNode.gain.setValueAtTime(peakGain * initialRatio, startAtCtx);
          gainNode.gain.linearRampToValueAtTime(peakGain, Math.max(startAtCtx + 0.02, cfInEndCtx));
        } else {
          gainNode.gain.setValueAtTime(peakGain, startAtCtx);
        }

        if (seg.crossfadeOutSec > 0.05) {
          const outStart = Math.max(startAtCtx + 0.02, cfOutStartCtx);
          gainNode.gain.setValueAtTime(peakGain, outStart);
          gainNode.gain.linearRampToValueAtTime(0.0001, Math.max(outStart + 0.05, endAtCtx));
        } else if (seg.index === studioTimeline.djSchedule.length - 1 && remainingTimelineDur > 1.8) {
          const tailStart = Math.max(startAtCtx + 0.1, endAtCtx - 1.5);
          gainNode.gain.setValueAtTime(peakGain, tailStart);
          gainNode.gain.linearRampToValueAtTime(0.0001, endAtCtx);
        }

        try {
          src.start(startAtCtx, offsetInSource, remainingTimelineDur * rate + 0.05);
          activeMusicNodesRef.current.push({ src, gain: gainNode });
        } catch {
          // ignore scheduling failure
        }
      }
    },
    [selectedRemix, stopAllMusicPlayback, studioTimeline.djSchedule],
  );

  // Playback RAF Clock
  useEffect(() => {
    if (!isPlaying || !selectedRemix || studioTimeline.totalDurationSec <= 0) {
      if (playLoopRafRef.current) {
        cancelAnimationFrame(playLoopRafRef.current);
        playLoopRafRef.current = null;
      }
      stopAllMusicPlayback();
      return;
    }

    void startMusicFromPlayhead(playheadRef.current);
    lastRafTsRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.12, Math.max(0, (now - lastRafTsRef.current) / 1000));
      lastRafTsRef.current = now;
      setPlayheadSec((prev) => {
        const next = prev + dt;
        if (next >= studioTimeline.totalDurationSec) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
      playLoopRafRef.current = requestAnimationFrame(tick);
    };
    playLoopRafRef.current = requestAnimationFrame(tick);

    return () => {
      if (playLoopRafRef.current) {
        cancelAnimationFrame(playLoopRafRef.current);
        playLoopRafRef.current = null;
      }
      stopAllMusicPlayback();
    };
  }, [isPlaying, selectedRemix?.id, studioTimeline.totalDurationSec]);

  const handleSeekPlayhead = useCallback(
    (targetSec: number) => {
      const clamped = Math.max(
        0,
        Math.min(studioTimeline.totalDurationSec || 0, targetSec),
      );
      setPlayheadSec(clamped);
      if (isPlaying) {
        void startMusicFromPlayhead(clamped);
      }
    },
    [isPlaying, startMusicFromPlayhead, studioTimeline.totalDurationSec],
  );

  // ============================================================================
  // Non-Destructive Remix Editing Helpers
  // ============================================================================

  const updateSelectedRemix = useCallback(
    (updater: (r: RemixProject) => RemixProject) => {
      if (!selectedRemixId) return;
      setRemixes((prev) =>
        prev.map((r) => {
          if (r.id !== selectedRemixId) return r;
          const next = updater(r);
          return {
            ...next,
            actualDurationSec: computeRemixClipsTotalDuration(next.clips),
            updatedAt: Date.now(),
          };
        }),
      );
    },
    [selectedRemixId],
  );

  const selectedClip = useMemo(() => {
    if (!selectedRemix) return null;
    return (
      selectedRemix.clips.find((c) => c.id === selectedClipId) ||
      activeSegment?.clip ||
      selectedRemix.clips[0] ||
      null
    );
  }, [selectedRemix, selectedClipId, activeSegment]);

  const handleOpenAddClipModal = useCallback(async () => {
    if (!selectedRemix) return;
    setShowAddClipModal(true);
    setAddClipSearch("");
    setIsLoadingClipPool(true);
    try {
      const pool = await resolveAlbumMedia(selectedRemix.albumId);
      setAddClipPool(
        pool
          .filter((v) => !v.excluded && !v.isYouTube)
          .sort((a, b) => getVideoTimestampMs(a) - getVideoTimestampMs(b)),
      );
    } finally {
      setIsLoadingClipPool(false);
    }
  }, [resolveAlbumMedia, selectedRemix]);

  const handleInsertMediaFromAlbum = useCallback(
    (item: VideoFile) => {
      if (!selectedRemix) return;
      const photo = isPhoto(item.file as unknown as File);
      const dur = photo ? 2.0 : Math.min(3.0, Math.max(1.0, item.duration || 2.5));
      const newClip: RemixClip = {
        id: `rc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sourceVideoId: item.id,
        sourceName: item.name,
        sourceTimestampMs: getVideoTimestampMs(item),
        sourceDurationSec: item.duration || dur,
        isPhoto: photo,
        startOffsetSec: 0,
        durationSec: Number(dur.toFixed(2)),
        moveType: photo ? "photo_single" : "custom",
        transition: selectedRemix.addTransitions
          ? RANDOM_TRANSITION_POOL[
              Math.floor(Math.random() * RANDOM_TRANSITION_POOL.length)
            ]
          : "none",
        volume: photo ? 0 : settings.defaultClipVolume,
        muted: photo || settings.defaultClipVolume <= 0.01,
        kenBurnsDirection: "in",
        absolutePath: getClipSourcePath(item) || undefined,
        relativePath: item.relativePath || item.file?.webkitRelativePath,
        locationName: item.locationName || null,
      };

      updateSelectedRemix((r) => {
        const nextClips = [...r.clips, newClip].sort(
          (a, b) => a.sourceTimestampMs - b.sourceTimestampMs,
        );
        return { ...r, clips: nextClips };
      });
      setSelectedClipId(newClip.id);
      setShowAddClipModal(false);
    },
    [selectedRemix, settings.defaultClipVolume, updateSelectedRemix],
  );

  const handleResyncRemixToBeat = useCallback(() => {
    if (!selectedRemix) return;
    const total = computeRemixClipsTotalDuration(selectedRemix.clips);
    const dj = computeDjMusicSchedule(
      selectedRemix.musicTracks,
      total,
      selectedRemix.crossfadeSec,
    );
    const beats = getCombinedBeatGridFromSchedule(
      dj.schedule,
      total,
      settings.fallbackBpm,
    );
    if (beats.length < 2) return;

    const stride =
      settings.beatSnapGranularity === "bar"
        ? 4
        : settings.beatSnapGranularity === "half_bar"
          ? 2
          : 1;

    let cursor = 0;
    const snappedClips = selectedRemix.clips.map((c) => {
      const targetEnd = cursor + c.durationSec;
      let bestEnd = targetEnd;
      let bestDist = Infinity;
      for (let i = 0; i < beats.length; i += stride) {
        const b = beats[i];
        const dur = b - cursor;
        if (dur < 0.45) continue;
        const dist = Math.abs(b - targetEnd);
        if (dist < bestDist) {
          bestDist = dist;
          bestEnd = b;
        }
      }
      const nextDur =
        bestDist < 1.5
          ? Math.min(c.isPhoto ? 12 : Math.max(0.5, c.sourceDurationSec - c.startOffsetSec), bestEnd - cursor)
          : c.durationSec;
      cursor += nextDur;
      return {
        ...c,
        durationSec: Number(Math.max(0.45, nextDur).toFixed(2)),
      };
    });

    updateSelectedRemix((r) => ({ ...r, clips: snappedClips }));
    setExportResultNotice({
      type: "info",
      text: `Snapped ${snappedClips.length} clip boundaries cleanly onto detected beat grid.`,
    });
  }, [selectedRemix, settings.beatSnapGranularity, settings.fallbackBpm, updateSelectedRemix]);

  const handleRerollTransitions = useCallback(
    (enabled: boolean) => {
      updateSelectedRemix((r) => ({
        ...r,
        addTransitions: enabled,
        clips: r.clips.map((c) => ({
          ...c,
          transition: enabled
            ? RANDOM_TRANSITION_POOL[
                Math.floor(Math.random() * RANDOM_TRANSITION_POOL.length)
              ]
            : "none",
        })),
      }));
    },
    [updateSelectedRemix],
  );

  const handleRemixChangeTargetDuration = useCallback(
    async (newTargetSec: number) => {
      if (!selectedRemix) return;
      const pool = await resolveAlbumMedia(selectedRemix.albumId);
      const valid = pool.filter((v) => !v.excluded && !v.isYouTube);
      if (valid.length === 0) return;
      const dj = computeDjMusicSchedule(
        selectedRemix.musicTracks,
        newTargetSec,
        selectedRemix.crossfadeSec,
      );
      const nextClips = generateRemixClips({
        sourceVideos: valid,
        targetDurationSec: newTargetSec,
        settings: {
          ...settings,
          pacingMode: selectedRemix.pacingMode,
          addTransitions: selectedRemix.addTransitions,
          kenBurnsPhotos: selectedRemix.kenBurnsPhotos,
        },
        djSchedule: dj.schedule,
      });
      if (nextClips.length > 0) {
        updateSelectedRemix((r) => ({
          ...r,
          targetDurationSec: Number(newTargetSec.toFixed(2)),
          clips: nextClips,
        }));
        setPlayheadSec(0);
      }
    },
    [resolveAlbumMedia, selectedRemix, settings, updateSelectedRemix],
  );

  // ============================================================================
  // Export Pipeline (Desktop FFmpeg MP4 + Web Preview WebM + RIFE AI Queue!)
  // ============================================================================

  const exportRemixDesktopMp4 = useCallback(
    async (project: RemixProject, outputPath: string): Promise<string> => {
      const pool = await resolveAlbumMedia(project.albumId);
      const byId = new Map(pool.map((v) => [v.id, v]));

      const segmentsPayload = project.clips
        .map((c) => {
          const v =
            byId.get(c.sourceVideoId) ||
            pool.find(
              (m) =>
                (c.absolutePath && getClipSourcePath(m) === c.absolutePath) ||
                m.name === c.sourceName,
            );
          const resolvedPath =
            c.absolutePath || (v ? getClipSourcePath(v) : "");
          return {
            sourcePath: resolvedPath,
            isPhoto: c.isPhoto,
            startOffsetSec: c.startOffsetSec,
            durationSec: c.durationSec,
            transition: project.addTransitions ? c.transition : "none",
            volume: c.volume,
            muted: c.muted,
            kenBurnsDirection: c.kenBurnsDirection || "in",
          };
        })
        .filter((s) => !!s.sourcePath);

      if (segmentsPayload.length === 0) {
        throw new Error("Could not resolve native disk paths for remix clips.");
      }

      const dj = computeDjMusicSchedule(
        project.musicTracks,
        computeRemixClipsTotalDuration(project.clips),
        project.crossfadeSec,
      );

      const audioTracksPayload: Array<{
        filePath: string;
        keepDurationSec: number;
        crossfadeOutSec: number;
        volume: number;
        playbackRate: number;
      }> = [];

      for (const seg of dj.schedule) {
        const blob = await loadRemixAudioBlob(seg.track.blobId);
        if (!blob) continue;
        const arrBuf = await blob.arrayBuffer();
        const bytes = Array.from(new Uint8Array(arrBuf));
        const tempPath = await invokeTauriCommand<string>("remix_write_temp_audio", {
          filename: seg.track.name,
          bytes,
        });
        audioTracksPayload.push({
          filePath: tempPath,
          keepDurationSec: seg.keepDurationSec,
          crossfadeOutSec: seg.crossfadeOutSec,
          volume: seg.track.volume,
          playbackRate: seg.playbackRateBeatMatch,
        });
      }

      const unlisten = await listenTauriEvent<{
        stage: string;
        percent: number;
        message: string;
        outputPath: string;
      }>("remix-export-progress", (p) => {
        setExportProgress({
          stage: p.stage,
          percent: p.percent,
          message: p.message,
          outputPath: p.outputPath,
        });
      });

      try {
        const result = await trackLongJob(invokeTauriCommand<{
          outputPath: string;
          durationSec: number;
          clipCount: number;
          encoderUsed: string;
          elapsedMs: number;
        }>("remix_export_video", {
          segments: segmentsPayload,
          audioTracks: audioTracksPayload,
          outputPath,
          musicVolume: project.musicVolume,
          width: 1920,
          height: 1080,
          fps: 30,
        }));
        return result.outputPath;
      } finally {
        unlisten();
      }
    },
    [resolveAlbumMedia],
  );

  // Browser Web Preview Fallback Recorder (Canvas + Web Audio -> Downloadable WebM)
  const exportRemixBrowserWebm = useCallback(async (project: RemixProject) => {
    const pool = await resolveAlbumMedia(project.albumId);
    const totalDur = computeRemixClipsTotalDuration(project.clips);
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) throw new Error("Canvas 2D unsupported");

    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const audioCtx = new AudioCtx();
    const dest = audioCtx.createMediaStreamDestination();
    const videoStream = canvas.captureStream(30);
    const combinedStream = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
      ? "video/webm;codecs=vp9,opus"
      : "video/webm";
    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: 5_000_000,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise<void>((resolve) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${project.name.replace(/[^a-z0-9_-]+/gi, "_")}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
        void audioCtx.close().catch(() => {});
        resolve();
      };
    });

    // Schedule DJ music into MediaStreamAudioDestinationNode
    const dj = computeDjMusicSchedule(
      project.musicTracks,
      totalDur,
      project.crossfadeSec,
    );
    const baseAudioT = audioCtx.currentTime + 0.05;
    for (const seg of dj.schedule) {
      if (project.musicVolume <= 0.01) break;
      const blob = await loadRemixAudioBlob(seg.track.blobId);
      if (!blob) continue;
      const ab = await blob.arrayBuffer();
      const buf = await audioCtx.decodeAudioData(ab.slice(0));
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = seg.playbackRateBeatMatch || 1;
      const gain = audioCtx.createGain();
      const peak = seg.track.volume * project.musicVolume;
      src.connect(gain);
      gain.connect(dest);

      const st = baseAudioT + seg.timelineStartSec;
      const en = baseAudioT + seg.timelineEndSec;
      if (seg.crossfadeInSec > 0.05) {
        gain.gain.setValueAtTime(0, st);
        gain.gain.linearRampToValueAtTime(peak, st + seg.crossfadeInSec);
      } else {
        gain.gain.setValueAtTime(peak, st);
      }
      if (seg.crossfadeOutSec > 0.05) {
        gain.gain.setValueAtTime(peak, Math.max(st, en - seg.crossfadeOutSec));
        gain.gain.linearRampToValueAtTime(0.0001, en);
      }
      src.start(st, 0, seg.keepDurationSec * (seg.playbackRateBeatMatch || 1));
    }

    recorder.start(250);
    const byId = new Map<string, VideoFile>(pool.map((v) => [v.id, v]));

    for (let i = 0; i < project.clips.length; i++) {
      const clip = project.clips[i];
      setExportProgress({
        stage: "render",
        percent: Math.round(((i + 1) / project.clips.length) * 95),
        message: `Recording browser WebM clip ${i + 1}/${project.clips.length}...`,
        outputPath: `${project.name}.webm`,
      });
      const v = byId.get(clip.sourceVideoId);
      const url = v?.file ? createPlayableMediaUrl(v.file as unknown as File) : null;
      if (!url) continue;

      if (clip.isPhoto) {
        await new Promise<void>((res) => {
          const img = new Image();
          img.onload = () => {
            const started = performance.now();
            const durMs = clip.durationSec * 1000;
            const step = () => {
              const elapsed = performance.now() - started;
              ctx2d.fillStyle = "#09090b";
              ctx2d.fillRect(0, 0, canvas.width, canvas.height);
              const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
              const w = img.width * scale;
              const h = img.height * scale;
              ctx2d.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
              if (elapsed < durMs) {
                requestAnimationFrame(step);
              } else {
                res();
              }
            };
            requestAnimationFrame(step);
          };
          img.onerror = () => res();
          img.src = url;
        });
      } else {
        await new Promise<void>((res) => {
          const vid = document.createElement("video");
          vid.src = url;
          vid.muted = true;
          vid.playsInline = true;
          vid.onloadedmetadata = async () => {
            vid.currentTime = Math.max(0, clip.startOffsetSec);
            await vid.play().catch(() => {});
            const started = performance.now();
            const durMs = clip.durationSec * 1000;
            const step = () => {
              const elapsed = performance.now() - started;
              ctx2d.fillStyle = "#09090b";
              ctx2d.fillRect(0, 0, canvas.width, canvas.height);
              if (vid.videoWidth > 0) {
                const scale = Math.min(
                  canvas.width / vid.videoWidth,
                  canvas.height / vid.videoHeight,
                );
                const w = vid.videoWidth * scale;
                const h = vid.videoHeight * scale;
                ctx2d.drawImage(vid, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
              }
              if (elapsed < durMs) {
                requestAnimationFrame(step);
              } else {
                vid.pause();
                res();
              }
            };
            requestAnimationFrame(step);
          };
          vid.onerror = () => res();
        });
      }
      revokePlayableMediaUrl(url);
    }

    recorder.stop();
    await donePromise;
  }, [resolveAlbumMedia]);

  const handleExportProject = useCallback(
    async (project: RemixProject, withRifeAi: boolean) => {
      if (isExporting) return;
      setExportResultNotice(null);

      if (!isTauriEnvironment()) {
        if (withRifeAi) {
          setExportResultNotice({
            type: "error",
            text: "RIFE AI (LiquidFlow) interpolation requires the Windows desktop app. Exporting regular WebM video instead...",
          });
        }
        setIsExporting(true);
        setExportProgress({
          stage: "render",
          percent: 5,
          message: "Preparing browser WebM export...",
          outputPath: `${project.name}.webm`,
        });
        try {
          await exportRemixBrowserWebm(project);
          setExportResultNotice({
            type: "success",
            text: `Downloaded "${project.name}.webm".`,
          });
        } catch (err: any) {
          setExportResultNotice({
            type: "error",
            text: `Export failed: ${err?.message || String(err)}`,
          });
        } finally {
          setIsExporting(false);
          setExportProgress(null);
        }
        return;
      }

      const safeStem = `${project.albumName}_${project.name}`
        .replace(/[^a-z0-9_-]+/gi, "_")
        .replace(/^_+|_+$/g, "");
      const chosenOut = await pickRifeSavePath({
        defaultName: `${safeStem || "StitchDVR_Remix"}.mp4`,
      });
      if (!chosenOut) return;

      const regularMp4Path = chosenOut;
      setIsExporting(true);
      setExportProgress({
        stage: "init",
        percent: 2,
        message: "Preparing native MP4 export...",
        outputPath: regularMp4Path,
      });

      try {
        const finalRegular = await exportRemixDesktopMp4(project, regularMp4Path);

        if (withRifeAi) {
          const perf = getPerformanceSettings();
          const targetFps = Math.max(60, getEffectiveTargetFps(perf, true) || 120);
          const rifeOutPath = buildSuggestedRifeExportPath(finalRegular, targetFps);
          setExportResultNotice({
            type: "info",
            text: `Base Remix MP4 ready -> queued for RIFE ${targetFps} FPS AI smoothing (${rifeOutPath}).`,
          });
          rifeExportQueue.enqueueItems(
            [
              {
                name: `${project.name} (RIFE ${targetFps}fps)`,
                sourcePath: finalRegular,
                outputPath: rifeOutPath,
                targetFps,
                gpuIndex: perf.liquidFlowGpuIndex ?? 0,
                durationSec: project.actualDurationSec,
                sourceFps: 30,
              },
            ],
            { openQueue: true },
          );
        } else {
          setExportResultNotice({
            type: "success",
            text: `Saved Remix MP4 -> ${finalRegular}`,
          });
        }
      } catch (err: any) {
        setExportResultNotice({
          type: "error",
          text: `Export failed: ${err?.message || String(err)}`,
        });
      } finally {
        setIsExporting(false);
        setExportProgress(null);
      }
    },
    [exportRemixBrowserWebm, exportRemixDesktopMp4, isExporting],
  );

  // ============================================================================
  // Filtered Remixes for Library Grid
  // ============================================================================

  const filteredRemixes = useMemo(() => {
    const q = remixSearch.trim().toLowerCase();
    return remixes.filter((r) => {
      if (remixAlbumFilter !== "all" && r.albumId !== remixAlbumFilter) return false;
      if (remixMinStars > 0 && r.rating < remixMinStars) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.albumName.toLowerCase().includes(q) ||
        (r.notes || "").toLowerCase().includes(q) ||
        r.musicTracks.some((t) => t.name.toLowerCase().includes(q))
      );
    });
  }, [remixes, remixAlbumFilter, remixMinStars, remixSearch]);

  const handleDuplicateRemix = useCallback(
    async (src: RemixProject) => {
      const seq = getNextRemixSequenceNumber(remixes);
      const clonedTracks: RemixMusicTrack[] = [];
      for (let i = 0; i < src.musicTracks.length; i++) {
        const t = src.musicTracks[i];
        const b = await loadRemixAudioBlob(t.blobId);
        const nextBlobId = `${t.blobId}_dup${seq}`;
        if (b) await storeRemixAudioBlob(nextBlobId, b);
        clonedTracks.push({ ...t, blobId: nextBlobId });
      }
      const copy: RemixProject = {
        ...src,
        id: `remix_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: `Remix #${seq}`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        musicTracks: clonedTracks,
        clips: src.clips.map((c) => ({ ...c })),
      };
      setRemixes((prev) => [copy, ...prev]);
      setSelectedRemixId(copy.id);
    },
    [remixes],
  );

  const handleDeleteRemix = useCallback(
    async (id: string) => {
      const target = remixes.find((r) => r.id === id);
      if (target) {
        for (const t of target.musicTracks) {
          await deleteRemixAudioBlob(t.blobId);
        }
      }
      setRemixes((prev) => {
        const next = prev.filter((r) => r.id !== id);
        if (selectedRemixId === id) {
          setSelectedRemixId(next[0]?.id || null);
        }
        return next;
      });
    },
    [remixes, selectedRemixId],
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<RemixSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        saveRemixSettings(next);
        return next;
      });
    },
    [],
  );

  // ============================================================================
  // Render Helpers
  // ============================================================================

  const renderStarRating = (
    current: number,
    onChange: (stars: number) => void,
    size: "sm" | "md" = "sm",
  ) => {
    const px = size === "md" ? "w-4 h-4" : "w-3.5 h-3.5";
    return (
      <div className="inline-flex items-center gap-0.5" title="Rate this Remix (click star)">
        {[1, 2, 3, 4, 5].map((n) => {
          const filled = n <= current;
          return (
            <button
              key={n}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange(current === n ? 0 : n);
              }}
              className="p-0.5 rounded hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <Star
                className={`${px} ${
                  filled
                    ? "text-amber-400 fill-amber-400"
                    : "text-zinc-600 hover:text-zinc-400"
                }`}
              />
            </button>
          );
        })}
      </div>
    );
  };

  // Visual transition overlay computation for active playback frame
  const activeVisualState = useMemo(() => {
    if (!activeSegment || !selectedRemix) {
      return {
        clipProgress: 0,
        trStyle: { opacity: 1, flashOpacity: 0, dipOpacity: 0 },
      };
    }
    const elapsedInClip = Math.max(0, playheadSec - activeSegment.startSec);
    const clipDur = Math.max(0.25, activeSegment.clip.durationSec);
    const clipProgress = Math.max(0, Math.min(1, elapsedInClip / clipDur));
    const trWindowSec = Math.min(0.38, clipDur * 0.4);
    const inWindow =
      selectedRemix.addTransitions &&
      activeSegment.index > 0 &&
      elapsedInClip <= trWindowSec;
    const trProgress = trWindowSec > 0 ? elapsedInClip / trWindowSec : 1;
    const trStyle = transitionFilterClass(
      selectedRemix.addTransitions ? activeSegment.clip.transition : "none",
      inWindow,
      trProgress,
    );
    return { clipProgress, trStyle };
  }, [activeSegment, playheadSec, selectedRemix]);

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Top Remix Studio Bar */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-zinc-900/90 border-b border-zinc-800">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-fuchsia-400" />
            <h1 className="text-sm font-bold tracking-tight text-white">
              Remix Studio
            </h1>
          </div>
          <span className="text-xs text-zinc-500 hidden sm:inline">
            Chronological Highlight Reels · DJ Beat Mixer · RIFE Export
          </span>
        </div>

        {/* Sub-navigation */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setSubTab("library")}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                subTab === "library"
                  ? "bg-zinc-800 text-white font-semibold"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-fuchsia-400" />
              <span>Create &amp; Remixes ({remixes.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (selectedRemix) setSubTab("studio");
              }}
              disabled={!selectedRemix}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                !selectedRemix
                  ? "text-zinc-600 cursor-not-allowed"
                  : subTab === "studio"
                    ? "bg-zinc-800 text-white font-semibold cursor-pointer"
                    : "text-zinc-400 hover:text-zinc-200 cursor-pointer"
              }`}
            >
              <Disc3 className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                Player &amp; Editor
                {selectedRemix ? `: ${selectedRemix.name}` : ""}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab("settings")}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                subTab === "settings"
                  ? "bg-zinc-800 text-white font-semibold"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Settings2 className="w-3.5 h-3.5 text-sky-400" />
              <span>Remix Settings</span>
            </button>
          </div>

          {onBackToPlayer && (
            <button
              type="button"
              onClick={onBackToPlayer}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 border border-zinc-700/70 transition-colors cursor-pointer"
            >
              Back to Player
            </button>
          )}
        </div>
      </header>

      {/* Hidden File Pickers */}
      <input
        ref={musicFileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleUploadMusicFiles(e.target.files, "draft");
          e.target.value = "";
        }}
      />
      <input
        ref={studioMusicInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleUploadMusicFiles(e.target.files, "studio");
          e.target.value = "";
        }}
      />

      {/* ================================================================== */}
      {/* TAB 1: CREATE REMIX & SAVED REMIXES LIBRARY                         */}
      {/* ================================================================== */}
      {subTab === "library" && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT: Albums List + Quick 5:00 / Custom Duration & Music Builder */}
          <aside className="lg:col-span-5 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-zinc-800 bg-zinc-900/40 flex flex-col min-h-0 overflow-y-auto p-4 gap-4">
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                  1. Pick Album to Remix
                </h2>
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {localAlbums.length} album{localAlbums.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={albumSearch}
                  onChange={(e) => setAlbumSearch(e.target.value)}
                  placeholder="Filter albums..."
                  className="w-full pl-8 pr-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-fuchsia-500"
                />
              </div>

              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {localAlbums.length === 0 ? (
                  <div className="p-4 text-center text-xs text-zinc-500 bg-zinc-950/60 border border-zinc-800/80 rounded-lg">
                    No local albums matched. Create or load an album in the Albums tab first.
                  </div>
                ) : (
                  localAlbums.map((album) => {
                    const isSelected = builderAlbumId === album.id;
                    const albumRemixCount = remixes.filter((r) => r.albumId === album.id).length;
                    const cachedLen =
                      (activeAlbum?.id === album.id ? activeAlbumVideos.length : 0) ||
                      albumVideosCache[album.id]?.length ||
                      album.cachedTotalFiles ||
                      0;
                    return (
                      <div
                        key={album.id}
                        onClick={() => setBuilderAlbumId(album.id)}
                        className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-fuchsia-950/30 border-fuchsia-500/60"
                            : "bg-zinc-950/60 border-zinc-800/80 hover:border-zinc-700"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-white truncate">
                              {album.name}
                            </span>
                            {album.albumYear && (
                              <span className="text-[11px] text-zinc-500 tabular-nums">
                                {album.albumYear}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400 tabular-nums truncate">
                            {cachedLen > 0 ? `${cachedLen.toLocaleString()} items` : "Ready to scan"}
                            {album.cachedTotalDurationSec
                              ? ` · ${formatDuration(album.cachedTotalDurationSec)} raw`
                              : ""}
                            {albumRemixCount > 0
                              ? ` · ${albumRemixCount} remix${albumRemixCount === 1 ? "" : "es"}`
                              : ""}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isGenerating}
                          onClick={(e) => {
                            e.stopPropagation();
                            setBuilderAlbumId(album.id);
                            void handleGenerateRemix(album.id, 300);
                          }}
                          className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-fuchsia-600/90 hover:bg-fuchsia-500 text-white transition-colors cursor-pointer disabled:opacity-50"
                          title={`Click to instantly remix "${album.name}" into a 5m 00s highlight video`}
                        >
                          <Zap className="w-3 h-3" />
                          <span>5:00</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Duration, Pacing & Transitions */}
            <section className="space-y-3 pt-3 border-t border-zinc-800">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                  2. Duration &amp; Style
                </h2>
                <button
                  type="button"
                  onClick={() => setSubTab("settings")}
                  className="text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  More Remix Settings
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Target Duration (MM:SS)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={durationInput}
                      onChange={(e) => {
                        setDurationInput(e.target.value);
                        setDurationLockedManually(true);
                      }}
                      placeholder="5:00"
                      className="w-full px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-white font-mono tabular-nums focus:outline-none focus:border-fuchsia-500"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {[
                      { label: "1m", sec: 60 },
                      { label: "3m", sec: 180 },
                      { label: "5m", sec: 300 },
                      { label: "10m", sec: 600 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setDurationInput(formatMmSs(preset.sec));
                          setDurationLockedManually(true);
                        }}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-medium text-zinc-300 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                    {draftMusicTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDurationLockedManually(false);
                          const dj = computeDjMusicSchedule(
                            draftMusicTracks,
                            0,
                            settings.crossfadeSec,
                          );
                          setDurationInput(formatMmSs(Math.round(dj.totalDurationSec)));
                        }}
                        className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/50 hover:bg-emerald-900/50 text-[10px] font-medium text-emerald-300 cursor-pointer"
                      >
                        Match Songs
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Pacing Rhythm
                  </label>
                  <select
                    value={draftPacingMode}
                    onChange={(e) => setDraftPacingMode(e.target.value as RemixPacingMode)}
                    className="w-full px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-white focus:outline-none focus:border-fuchsia-500 cursor-pointer"
                  >
                    {(Object.keys(PACING_MODE_META) as RemixPacingMode[]).map((mode) => (
                      <option key={mode} value={mode}>
                        {PACING_MODE_META[mode].label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-zinc-500 mt-1 leading-snug">
                    {PACING_MODE_META[draftPacingMode].shortDesc}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftAddTransitions}
                    onChange={(e) => setDraftAddTransitions(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-950 text-fuchsia-500 focus:ring-0"
                  />
                  <span>Add Transitions (Random Effects)</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftIncludePhotos}
                    onChange={(e) => setDraftIncludePhotos(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-950 text-fuchsia-500 focus:ring-0"
                  />
                  <span>Include Photos</span>
                </label>
              </div>
            </section>

            {/* Soundtrack & DJ Multi-Track Mixer */}
            <section className="space-y-2.5 pt-3 border-t border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                  3. Music Soundtrack &amp; DJ Mix
                </h2>
                <a
                  href={YOUTUBE_AUDIO_LIBRARY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-400 hover:text-rose-300 transition-colors"
                  title="Open YouTube Audio Library in your web browser to download royalty-free music"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Browse YouTube Audio Library</span>
                </a>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isAnalyzingMusic}
                  onClick={() => musicFileInputRef.current?.click()}
                  className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    {isAnalyzingMusic
                      ? "Analyzing BPM & Beats..."
                      : "+ Add MP3 / Audio Tracks"}
                  </span>
                </button>
                {draftMusicTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftMusicTracks([]);
                      if (!durationLockedManually) {
                        setDurationInput(formatMmSs(settings.defaultDurationSec));
                      }
                    }}
                    className="px-2.5 py-2 rounded-lg text-xs text-zinc-400 hover:text-red-400 bg-zinc-950 border border-zinc-800 cursor-pointer"
                    title="Clear all queued songs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {draftMusicTracks.length > 0 && (
                <div className="space-y-1.5 bg-zinc-950/70 border border-zinc-800 rounded-lg p-2.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400 pb-1 border-b border-zinc-800/80">
                    <span>
                      DJ Mix Total:{" "}
                      <strong className="text-emerald-400 tabular-nums">
                        {formatMmSs(draftDjPreview.totalDurationSec)}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      {settings.crossfadeSec.toFixed(1)}s DJ crossfade
                    </span>
                  </div>
                  {draftDjPreview.schedule.map((seg, idx) => (
                    <div
                      key={seg.track.id}
                      className="flex items-center justify-between gap-2 text-[11px] py-1 border-b last:border-b-0 border-zinc-900"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Music className="w-3 h-3 text-emerald-400 shrink-0" />
                          <span className="text-zinc-200 truncate font-medium">
                            {idx + 1}. {seg.track.name}
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-500 tabular-nums pl-4">
                          0:00 → {formatMmSs(seg.keepDurationSec)} kept (of{" "}
                          {formatMmSs(seg.track.durationSec)}) · {seg.track.bpm} BPM
                          {seg.playbackRateBeatMatch !== 1
                            ? ` · sync ${seg.playbackRateBeatMatch}x`
                            : ""}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftMusicTracks((prev) => {
                            const next = prev.filter((t) => t.id !== seg.track.id);
                            if (
                              next.length > 0 &&
                              settings.autoDurationFromMusic &&
                              !durationLockedManually
                            ) {
                              const dj = computeDjMusicSchedule(
                                next,
                                0,
                                settings.crossfadeSec,
                              );
                              setDurationInput(formatMmSs(Math.round(dj.totalDurationSec)));
                            }
                            return next;
                          });
                        }}
                        className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {builderNotice && (
              <div
                className={`p-2.5 rounded-lg text-xs border ${
                  builderNotice.type === "error"
                    ? "bg-red-950/50 border-red-700/60 text-red-200"
                    : builderNotice.type === "success"
                      ? "bg-emerald-950/50 border-emerald-700/60 text-emerald-200"
                      : "bg-sky-950/50 border-sky-700/60 text-sky-200"
                }`}
              >
                {builderNotice.text}
              </div>
            )}

            <button
              type="button"
              disabled={isGenerating || !builderAlbumId}
              onClick={() => void handleGenerateRemix()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-gradient-to-r from-fuchsia-600 to-violet-600 hover:from-fuchsia-500 hover:to-violet-500 text-white text-xs font-bold shadow-lg transition-all cursor-pointer disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Building Chronological Remix...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>
                    Generate Remix ({durationInput || "5:00"})
                  </span>
                </>
              )}
            </button>
          </aside>

          {/* RIGHT: Saved Remixes Library with Scrubbers, Notes, Star Ratings & Rename */}
          <main className="lg:col-span-7 xl:col-span-8 flex flex-col min-h-0 overflow-hidden bg-zinc-950">
            {/* Library Filters */}
            <div className="shrink-0 flex flex-wrap items-center gap-2.5 px-4 py-3 border-b border-zinc-800/80 bg-zinc-900/30">
              <div className="relative flex-1 min-w-48">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={remixSearch}
                  onChange={(e) => setRemixSearch(e.target.value)}
                  placeholder="Search remixes, albums, songs, or notes (e.g. Fried Chicken)..."
                  className="w-full pl-8 pr-3 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-fuchsia-500"
                />
              </div>

              <select
                value={remixAlbumFilter}
                onChange={(e) => setRemixAlbumFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs text-zinc-200 cursor-pointer"
              >
                <option value="all">All Albums</option>
                {Array.from(new Set(remixes.map((r) => r.albumId))).map((aid) => {
                  const name =
                    remixes.find((r) => r.albumId === aid)?.albumName || aid;
                  return (
                    <option key={aid} value={aid}>
                      {name}
                    </option>
                  );
                })}
              </select>

              <select
                value={remixMinStars}
                onChange={(e) => setRemixMinStars(Number(e.target.value))}
                className="px-2.5 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs text-zinc-200 cursor-pointer"
              >
                <option value={0}>Any Rating</option>
                <option value={5}>5 Stars Only</option>
                <option value={4}>4+ Stars</option>
                <option value={3}>3+ Stars</option>
              </select>
            </div>

            {/* Remixes List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {filteredRemixes.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12 px-6">
                  <Wand2 className="w-10 h-10 text-zinc-700 mb-3" />
                  <h3 className="text-sm font-semibold text-zinc-300 mb-1">
                    {remixes.length === 0
                      ? "No Saved Remixes Yet"
                      : "No Remixes Match Your Filter"}
                  </h3>
                  <p className="text-xs text-zinc-500 max-w-md">
                    Pick any album on the left and click <strong className="text-zinc-300">5:00</strong> or{" "}
                    <strong className="text-zinc-300">Generate Remix</strong>. You can make unlimited
                    remixes per album, add MP3 music tracks, rate them, write notes, and save them forever.
                  </p>
                </div>
              ) : (
                filteredRemixes.map((remix) => {
                  const totalDur = computeRemixClipsTotalDuration(remix.clips);
                  const isRenaming = renamingRemixId === remix.id;
                  const sampleCount = Math.min(8, remix.clips.length);
                  const sampleIndices = Array.from({ length: sampleCount }, (_, i) =>
                    Math.min(
                      remix.clips.length - 1,
                      Math.floor((i / Math.max(1, sampleCount)) * remix.clips.length),
                    ),
                  );

                  return (
                    <article
                      key={remix.id}
                      className={`p-3.5 rounded-xl border transition-colors bg-zinc-900/60 ${
                        selectedRemixId === remix.id
                          ? "border-fuchsia-500/50"
                          : "border-zinc-800 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {isRenaming ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  autoFocus
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      const trimmed = renameDraft.trim();
                                      if (trimmed) {
                                        setRemixes((prev) =>
                                          prev.map((x) =>
                                            x.id === remix.id
                                              ? { ...x, name: trimmed, updatedAt: Date.now() }
                                              : x,
                                          ),
                                        );
                                      }
                                      setRenamingRemixId(null);
                                    } else if (e.key === "Escape") {
                                      setRenamingRemixId(null);
                                    }
                                  }}
                                  className="px-2 py-0.5 bg-zinc-950 border border-fuchsia-500 rounded text-sm font-bold text-white focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const trimmed = renameDraft.trim();
                                    if (trimmed) {
                                      setRemixes((prev) =>
                                        prev.map((x) =>
                                          x.id === remix.id
                                            ? { ...x, name: trimmed, updatedAt: Date.now() }
                                            : x,
                                        ),
                                      );
                                    }
                                    setRenamingRemixId(null);
                                  }}
                                  className="p-1 rounded bg-emerald-600 text-white cursor-pointer"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <h3 className="text-sm font-bold text-white">
                                  {remix.name}
                                </h3>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingRemixId(remix.id);
                                    setRenameDraft(remix.name);
                                  }}
                                  className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                                  title="Rename Remix"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              </div>
                            )}

                            {renderStarRating(remix.rating, (stars) => {
                              setRemixes((prev) =>
                                prev.map((x) =>
                                  x.id === remix.id
                                    ? { ...x, rating: stars, updatedAt: Date.now() }
                                    : x,
                                ),
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                            <span className="text-zinc-200 font-medium">
                              {remix.albumName}
                            </span>
                            <span>·</span>
                            <span>{formatRemixCreatedOn(remix.createdAt)}</span>
                            <span>·</span>
                            <span className="text-emerald-400 font-medium">
                              {formatMmSs(totalDur)}
                            </span>
                            <span>·</span>
                            <span>{remix.clips.length} cuts</span>
                            <span>·</span>
                            <span>{PACING_MODE_META[remix.pacingMode]?.label || remix.pacingMode}</span>
                            {remix.musicTracks.length > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-sky-400">
                                  {remix.musicTracks.length} song
                                  {remix.musicTracks.length === 1 ? "" : "s"}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRemixId(remix.id);
                              setSelectedClipId(remix.clips[0]?.id || null);
                              setPlayheadSec(0);
                              setIsPlaying(true);
                              setSubTab("studio");
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Play &amp; Edit</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExporting}
                            onClick={() => void handleExportProject(remix, false)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 cursor-pointer disabled:opacity-50"
                            title="Save Video File"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Save</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleDuplicateRemix(remix)}
                            className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 border border-zinc-800 cursor-pointer"
                            title="Duplicate Remix"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleDeleteRemix(remix.id)}
                            className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-red-950/60 text-zinc-400 hover:text-red-400 border border-zinc-800 cursor-pointer"
                            title="Delete Remix Permanently"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Interactive Remix Card Scrub Bar (Filmstrip + Click to Jump!) */}
                      <div
                        className="relative h-12 rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800 grid cursor-pointer group my-2"
                        style={{
                          gridTemplateColumns: `repeat(${Math.max(1, sampleIndices.length)}, minmax(0, 1fr))`,
                        }}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const frac = Math.max(
                            0,
                            Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)),
                          );
                          setSelectedRemixId(remix.id);
                          setPlayheadSec(frac * totalDur);
                          setIsPlaying(true);
                          setSubTab("studio");
                        }}
                        title="Click anywhere on the scrub bar to play this Remix from that exact moment"
                      >
                        {sampleIndices.map((clipIdx, sIdx) => {
                          const clip = remix.clips[clipIdx];
                          const thumb = clip ? thumbMap[clip.sourceVideoId] : undefined;
                          return (
                            <div
                              key={`${remix.id}_s_${sIdx}`}
                              className="relative h-full overflow-hidden border-r last:border-r-0 border-zinc-900/80 bg-zinc-900"
                            >
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt=""
                                  className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition-opacity"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[10px] text-zinc-600">
                                  {clip?.isPhoto ? (
                                    <ImageIcon className="w-3 h-3" />
                                  ) : (
                                    <Film className="w-3 h-3" />
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        <div className="absolute inset-x-0 bottom-0 px-2 py-0.5 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between text-[10px] text-zinc-300 pointer-events-none tabular-nums">
                          <span>0:00</span>
                          <span className="opacity-0 group-hover:opacity-100 transition-opacity text-fuchsia-300 font-medium">
                            Click to scrub &amp; play
                          </span>
                          <span>{formatMmSs(totalDur)}</span>
                        </div>
                      </div>

                      {/* Persistent Notes Box */}
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={remix.notes}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRemixes((prev) =>
                              prev.map((x) =>
                                x.id === remix.id
                                  ? { ...x, notes: val, updatedAt: Date.now() }
                                  : x,
                              ),
                            );
                          }}
                          placeholder="Add notes about this remix (e.g. 'This one is great, shows the amazing Fried Chicken in Korea!')..."
                          className="w-full px-2.5 py-1 bg-zinc-950/70 border border-zinc-800/80 rounded-md text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-fuchsia-500/70"
                        />
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </main>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2: REMIX PLAYER, SCRUBBER & NON-DESTRUCTIVE TIMELINE EDITOR     */}
      {/* ================================================================== */}
      {subTab === "studio" && selectedRemix && (
        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
          {/* LEFT / CENTER: Video Preview Stage + Transport + Master Scrub Bar */}
          <div className="lg:col-span-7 xl:col-span-8 flex flex-col min-h-0 bg-zinc-950 border-b lg:border-b-0 lg:border-r border-zinc-800">
            {/* Remix Header Metadata */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-zinc-900/50 border-b border-zinc-800/80">
              <div className="min-w-0 flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={selectedRemix.name}
                  onChange={(e) =>
                    updateSelectedRemix((r) => ({ ...r, name: e.target.value }))
                  }
                  className="bg-transparent border-b border-transparent hover:border-zinc-700 focus:border-fuchsia-500 text-sm font-bold text-white focus:outline-none w-44"
                />
                {renderStarRating(
                  selectedRemix.rating,
                  (stars) => updateSelectedRemix((r) => ({ ...r, rating: stars })),
                  "md",
                )}
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  {selectedRemix.albumName} · {formatRemixCreatedOn(selectedRemix.createdAt)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void handleExportProject(selectedRemix, false)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save Video</span>
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void handleExportProject(selectedRemix, true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-fuchsia-600 hover:bg-fuchsia-500 text-white cursor-pointer disabled:opacity-50"
                  title="Render Remix MP4 then interpolate frames cleanly via RIFE AI"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Export with RIFE AI</span>
                </button>
              </div>
            </div>

            {/* Export Progress / Status Banner */}
            {(exportProgress || exportResultNotice) && (
              <div className="shrink-0 px-4 py-2 bg-zinc-900 border-b border-zinc-800 space-y-1.5">
                {exportProgress && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-fuchsia-300 font-medium">
                        {exportProgress.message}
                      </span>
                      <span className="tabular-nums text-zinc-300 font-semibold">
                        {exportProgress.percent}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-fuchsia-500 to-emerald-400 transition-all"
                        style={{ width: `${exportProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}
                {exportResultNotice && (
                  <div
                    className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded-md ${
                      exportResultNotice.type === "error"
                        ? "bg-red-950/60 text-red-200 border border-red-800/60"
                        : exportResultNotice.type === "success"
                          ? "bg-emerald-950/60 text-emerald-200 border border-emerald-800/60"
                          : "bg-sky-950/60 text-sky-200 border border-sky-800/60"
                    }`}
                  >
                    <span className="truncate">{exportResultNotice.text}</span>
                    <button
                      type="button"
                      onClick={() => setExportResultNotice(null)}
                      className="ml-2 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Video / Photo Canvas Stage */}
            <div className="flex-1 min-h-48 relative bg-black flex items-center justify-center overflow-hidden">
              {activeSegment ? (
                <>
                  {activeSegment.clip.isPhoto ? (
                    activeMediaUrl ? (
                      <img
                        src={activeMediaUrl}
                        alt={activeSegment.clip.sourceName}
                        className="max-w-full max-h-full object-contain select-none transition-none"
                        style={{
                          opacity: activeVisualState.trStyle.opacity,
                          filter: activeVisualState.trStyle.filter,
                          transform:
                            activeVisualState.trStyle.transform ||
                            getKenBurnsTransform(
                              activeSegment.clip.kenBurnsDirection,
                              activeVisualState.clipProgress,
                              selectedRemix.kenBurnsPhotos,
                            ),
                        }}
                      />
                    ) : (
                      <div className="text-xs text-zinc-500">
                        Loading photo {activeSegment.clip.sourceName}...
                      </div>
                    )
                  ) : (
                    <video
                      ref={previewVideoRef}
                      src={activeMediaUrl || undefined}
                      playsInline
                      className="max-w-full max-h-full object-contain"
                      style={{
                        opacity: activeVisualState.trStyle.opacity,
                        filter: activeVisualState.trStyle.filter,
                        transform: activeVisualState.trStyle.transform,
                      }}
                    />
                  )}

                  {/* Flash / Dip Transition Overlay */}
                  {activeVisualState.trStyle.flashOpacity > 0.01 && (
                    <div
                      className="absolute inset-0 bg-white pointer-events-none"
                      style={{ opacity: activeVisualState.trStyle.flashOpacity }}
                    />
                  )}
                  {activeVisualState.trStyle.dipOpacity > 0.01 && (
                    <div
                      className="absolute inset-0 bg-black pointer-events-none"
                      style={{ opacity: activeVisualState.trStyle.dipOpacity }}
                    />
                  )}

                  {/* Subtle HUD Overlay */}
                  <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/70 border border-zinc-800/80 text-[11px] text-zinc-200 flex items-center gap-2 pointer-events-none tabular-nums">
                    <span className="font-semibold text-white">
                      Cut #{activeSegment.index + 1}/{studioTimeline.segments.length}
                    </span>
                    <span className="text-zinc-500">·</span>
                    <span className="truncate max-w-48">
                      {activeSegment.clip.sourceName}
                    </span>
                    <span className="text-zinc-500">·</span>
                    <span className="text-fuchsia-300">
                      {MOVE_TYPE_LABELS[activeSegment.clip.moveType]}
                    </span>
                    {selectedRemix.addTransitions &&
                      activeSegment.clip.transition !== "none" && (
                        <>
                          <span className="text-zinc-500">·</span>
                          <span className="text-emerald-300">
                            {TRANSITION_LABELS[activeSegment.clip.transition]}
                          </span>
                        </>
                      )}
                  </div>
                </>
              ) : (
                <div className="text-xs text-zinc-500">No clips in this remix.</div>
              )}
            </div>

            {/* Playback Transport + Interactive Multi-Track Scrubber */}
            <div className="shrink-0 p-3 bg-zinc-900/80 border-t border-zinc-800 space-y-2.5">
              {/* Scrub Timeline Bar */}
              <div
                className="relative h-9 rounded-lg bg-zinc-950 border border-zinc-800 overflow-hidden cursor-pointer select-none"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const frac = Math.max(
                    0,
                    Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)),
                  );
                  handleSeekPlayhead(frac * studioTimeline.totalDurationSec);
                }}
              >
                {/* Color-coded clip blocks */}
                <div className="absolute inset-0 flex">
                  {studioTimeline.segments.map((seg) => {
                    const widthPct =
                      studioTimeline.totalDurationSec > 0
                        ? (seg.clip.durationSec / studioTimeline.totalDurationSec) * 100
                        : 0;
                    const isSel = selectedClip?.id === seg.clip.id;
                    return (
                      <div
                        key={seg.clip.id}
                        style={{ width: `${widthPct}%` }}
                        className={`h-full border-r border-zinc-950/90 ${
                          isSel
                            ? "bg-fuchsia-500/45"
                            : seg.clip.isPhoto
                              ? "bg-amber-500/25 hover:bg-amber-500/40"
                              : "bg-sky-500/25 hover:bg-sky-500/40"
                        }`}
                        title={`${seg.clip.sourceName} (${seg.clip.durationSec}s)`}
                      />
                    );
                  })}
                </div>

                {/* DJ Song Segments along bottom edge */}
                {studioTimeline.djSchedule.map((d) => {
                  const leftPct =
                    studioTimeline.totalDurationSec > 0
                      ? (d.timelineStartSec / studioTimeline.totalDurationSec) * 100
                      : 0;
                  const widthPct =
                    studioTimeline.totalDurationSec > 0
                      ? ((d.timelineEndSec - d.timelineStartSec) /
                          studioTimeline.totalDurationSec) *
                        100
                      : 0;
                  return (
                    <div
                      key={d.track.id}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className="absolute bottom-0 h-2 bg-emerald-500/50 border-r border-zinc-950 pointer-events-none"
                    />
                  );
                })}

                {/* Playhead Needle */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)] pointer-events-none"
                  style={{
                    left: `${
                      studioTimeline.totalDurationSec > 0
                        ? Math.min(
                            100,
                            (playheadSec / studioTimeline.totalDurationSec) * 100,
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>

              {/* Transport & Quick Mix Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-bold cursor-pointer"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Play Remix</span>
                      </>
                    )}
                  </button>

                  <span className="text-xs font-mono tabular-nums text-zinc-300">
                    {formatMmSs(playheadSec)} /{" "}
                    {formatMmSs(studioTimeline.totalDurationSec)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className="flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-zinc-400">Music</span>
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.05}
                      value={selectedRemix.musicVolume}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        updateSelectedRemix((r) => ({ ...r, musicVolume: v }));
                      }}
                      className="w-20 accent-emerald-400 cursor-pointer"
                    />
                  </div>

                  <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedRemix.addTransitions}
                      onChange={(e) => handleRerollTransitions(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-950 text-fuchsia-500"
                    />
                    <span>Transitions</span>
                  </label>

                  {selectedRemix.addTransitions && (
                    <button
                      type="button"
                      onClick={() => handleRerollTransitions(true)}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] cursor-pointer"
                      title="Randomize clip transition effects"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>Re-roll</span>
                    </button>
                  )}

                  {selectedRemix.musicTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={handleResyncRemixToBeat}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-emerald-300 text-[11px] cursor-pointer"
                    >
                      <AudioLines className="w-3 h-3" />
                      <span>Snap to Beat</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Remix Notes */}
              <input
                type="text"
                value={selectedRemix.notes}
                onChange={(e) =>
                  updateSelectedRemix((r) => ({ ...r, notes: e.target.value }))
                }
                placeholder="Write notes for this remix..."
                className="w-full px-2.5 py-1 bg-zinc-950 border border-zinc-800 rounded-md text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-fuchsia-500"
              />
            </div>
          </div>

          {/* RIGHT SIDEBAR: Clip Inspector + Timeline Clips List + DJ Audio Editor */}
          <aside className="lg:col-span-5 xl:col-span-4 flex flex-col min-h-0 overflow-y-auto bg-zinc-900/40 p-3.5 space-y-4">
            {/* Re-generate Length & Pacing Bar */}
            <section className="p-2.5 rounded-lg bg-zinc-950/80 border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-zinc-200">
                <span>Remix Pacing &amp; Length</span>
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {selectedRemix.clips.length} clips
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={studioDurationDraft}
                  onChange={(e) => setStudioDurationDraft(e.target.value)}
                  className="w-20 px-2 py-1 bg-zinc-900 border border-zinc-800 rounded text-xs font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseMmSsInput(studioDurationDraft);
                    if (parsed) void handleRemixChangeTargetDuration(parsed);
                  }}
                  className="px-2.5 py-1 rounded bg-fuchsia-600/80 hover:bg-fuchsia-500 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Re-Remix to Length
                </button>
                <select
                  value={selectedRemix.pacingMode}
                  onChange={(e) => {
                    const mode = e.target.value as RemixPacingMode;
                    updateSelectedRemix((r) => ({ ...r, pacingMode: mode }));
                  }}
                  className="flex-1 min-w-0 px-2 py-1 bg-zinc-900 border border-zinc-800 rounded text-[11px] text-zinc-200 cursor-pointer"
                >
                  {(Object.keys(PACING_MODE_META) as RemixPacingMode[]).map((m) => (
                    <option key={m} value={m}>
                      {PACING_MODE_META[m].label}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            {/* Selected Clip Editor */}
            {selectedClip && (
              <section className="p-3 rounded-lg bg-zinc-950/90 border border-fuchsia-500/40 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      Selected Cut: {selectedClip.sourceName}
                    </div>
                    <div className="text-[11px] text-zinc-400 tabular-nums">
                      {selectedClip.isPhoto ? "Photo Frame" : "Video Clip"} ·{" "}
                      {MOVE_TYPE_LABELS[selectedClip.moveType]} ·{" "}
                      {new Date(selectedClip.sourceTimestampMs).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      updateSelectedRemix((r) => ({
                        ...r,
                        clips: r.clips.filter((c) => c.id !== selectedClip.id),
                      }));
                    }}
                    className="p-1.5 rounded bg-zinc-900 hover:bg-red-950/60 text-zinc-400 hover:text-red-400 border border-zinc-800 cursor-pointer"
                    title="Delete this clip from Remix"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Duration Slider */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400">Cut Duration</span>
                    <span className="font-mono text-emerald-400 font-semibold">
                      {selectedClip.durationSec.toFixed(2)}s
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedRemix((r) => ({
                          ...r,
                          clips: r.clips.map((c) =>
                            c.id === selectedClip.id
                              ? {
                                  ...c,
                                  moveType: "custom",
                                  durationSec: Number(
                                    Math.max(0.4, c.durationSec - 0.5).toFixed(2),
                                  ),
                                }
                              : c,
                          ),
                        }))
                      }
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] cursor-pointer"
                    >
                      -0.5s
                    </button>
                    <input
                      type="range"
                      min={0.4}
                      max={
                        selectedClip.isPhoto
                          ? 12
                          : Math.max(
                              1,
                              selectedClip.sourceDurationSec - selectedClip.startOffsetSec,
                            )
                      }
                      step={0.1}
                      value={selectedClip.durationSec}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateSelectedRemix((r) => ({
                          ...r,
                          clips: r.clips.map((c) =>
                            c.id === selectedClip.id
                              ? { ...c, moveType: "custom", durationSec: val }
                              : c,
                          ),
                        }));
                      }}
                      className="flex-1 accent-fuchsia-500 cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedRemix((r) => ({
                          ...r,
                          clips: r.clips.map((c) =>
                            c.id === selectedClip.id
                              ? {
                                  ...c,
                                  moveType: "custom",
                                  durationSec: Number(
                                    Math.min(
                                      c.isPhoto
                                        ? 12
                                        : Math.max(1, c.sourceDurationSec - c.startOffsetSec),
                                      c.durationSec + 0.5,
                                    ).toFixed(2),
                                  ),
                                }
                              : c,
                          ),
                        }))
                      }
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] cursor-pointer"
                    >
                      +0.5s
                    </button>
                  </div>
                </div>

                {/* Video Start Offset / Spot Picker */}
                {!selectedClip.isPhoto && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">
                        Source In-Point (of {formatMmSs(selectedClip.sourceDurationSec)})
                      </span>
                      <span className="font-mono text-zinc-200">
                        {selectedClip.startOffsetSec.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(
                        0,
                        selectedClip.sourceDurationSec - selectedClip.durationSec,
                      )}
                      step={0.25}
                      value={selectedClip.startOffsetSec}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateSelectedRemix((r) => ({
                          ...r,
                          clips: r.clips.map((c) =>
                            c.id === selectedClip.id
                              ? { ...c, startOffsetSec: val }
                              : c,
                          ),
                        }));
                      }}
                      className="w-full accent-sky-400 cursor-pointer"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedRemix((r) => ({
                            ...r,
                            clips: r.clips.map((c) =>
                              c.id === selectedClip.id
                                ? { ...c, startOffsetSec: 0, moveType: "intro_3s" }
                                : c,
                            ),
                          }))
                        }
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] cursor-pointer"
                      >
                        Intro 0s
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedRemix((r) => ({
                            ...r,
                            clips: r.clips.map((c) =>
                              c.id === selectedClip.id
                                ? {
                                    ...c,
                                    startOffsetSec: Number(
                                      Math.max(
                                        0,
                                        c.sourceDurationSec * 0.5 - c.durationSec * 0.5,
                                      ).toFixed(2),
                                    ),
                                    moveType: "mid_2s",
                                  }
                                : c,
                            ),
                          }))
                        }
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] cursor-pointer"
                      >
                        Middle
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedRemix((r) => ({
                            ...r,
                            clips: r.clips.map((c) =>
                              c.id === selectedClip.id
                                ? {
                                    ...c,
                                    startOffsetSec: Number(
                                      (
                                        Math.random() *
                                        Math.max(0, c.sourceDurationSec - c.durationSec)
                                      ).toFixed(2),
                                    ),
                                    moveType: "random_spot_2s",
                                  }
                                : c,
                            ),
                          }))
                        }
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] cursor-pointer"
                      >
                        Random Spot
                      </button>
                    </div>
                  </div>
                )}

                {/* Transition + Clip Audio */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-0.5">
                      Entry Transition
                    </label>
                    <select
                      value={selectedClip.transition}
                      onChange={(e) => {
                        const tr = e.target.value as RemixTransitionType;
                        updateSelectedRemix((r) => ({
                          ...r,
                          addTransitions: tr !== "none" ? true : r.addTransitions,
                          clips: r.clips.map((c) =>
                            c.id === selectedClip.id ? { ...c, transition: tr } : c,
                          ),
                        }));
                      }}
                      className="w-full px-2 py-1 bg-zinc-900 border border-zinc-800 rounded text-[11px] text-zinc-200 cursor-pointer"
                    >
                      {(Object.keys(TRANSITION_LABELS) as RemixTransitionType[]).map(
                        (tr) => (
                          <option key={tr} value={tr}>
                            {TRANSITION_LABELS[tr]}
                          </option>
                        ),
                      )}
                    </select>
                  </div>

                  {!selectedClip.isPhoto && (
                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-0.5">
                        Clip Audio ({Math.round(selectedClip.volume * 100)}%)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedRemix((r) => ({
                              ...r,
                              clips: r.clips.map((c) =>
                                c.id === selectedClip.id
                                  ? { ...c, muted: !c.muted }
                                  : c,
                              ),
                            }))
                          }
                          className="p-1 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 cursor-pointer"
                        >
                          {selectedClip.muted ? (
                            <VolumeX className="w-3.5 h-3.5 text-red-400" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                        </button>
                        <input
                          type="range"
                          min={0}
                          max={1.2}
                          step={0.05}
                          value={selectedClip.muted ? 0 : selectedClip.volume}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            updateSelectedRemix((r) => ({
                              ...r,
                              clips: r.clips.map((c) =>
                                c.id === selectedClip.id
                                  ? { ...c, volume: val, muted: val <= 0.01 }
                                  : c,
                              ),
                            }));
                          }}
                          className="flex-1 accent-emerald-400 cursor-pointer"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Music / DJ Track Editor */}
            <section className="p-3 rounded-lg bg-zinc-950/80 border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Music &amp; DJ Tracklist</span>
                </h3>
                <div className="flex items-center gap-1.5">
                  <a
                    href={YOUTUBE_AUDIO_LIBRARY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] text-rose-400 hover:text-rose-300 flex items-center gap-0.5"
                  >
                    <ExternalLink className="w-2.5 h-2.5" />
                    <span>YT Library</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => studioMusicInputRef.current?.click()}
                    className="px-2 py-0.5 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    + Add Song
                  </button>
                </div>
              </div>

              {selectedRemix.musicTracks.length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  No music added yet. Add MP3/WAV tracks to sync transitions and DJ crossfades.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {studioTimeline.djSchedule.map((seg, i) => (
                    <div
                      key={seg.track.id}
                      className="p-2 rounded bg-zinc-900 border border-zinc-800/80 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-zinc-200 truncate">
                          {i + 1}. {seg.track.name}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {i > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedRemix((r) => {
                                  const next = [...r.musicTracks];
                                  [next[i - 1], next[i]] = [next[i], next[i - 1]];
                                  return {
                                    ...r,
                                    musicTracks: next.map((t, k) => ({ ...t, order: k })),
                                  };
                                })
                              }
                              className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                            >
                              <ChevronUp className="w-3 h-3" />
                            </button>
                          )}
                          {i < studioTimeline.djSchedule.length - 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedRemix((r) => {
                                  const next = [...r.musicTracks];
                                  [next[i], next[i + 1]] = [next[i + 1], next[i]];
                                  return {
                                    ...r,
                                    musicTracks: next.map((t, k) => ({ ...t, order: k })),
                                  };
                                })
                              }
                              className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                            >
                              <ChevronDown className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              void deleteRemixAudioBlob(seg.track.blobId);
                              updateSelectedRemix((r) => ({
                                ...r,
                                musicTracks: r.musicTracks
                                  .filter((t) => t.id !== seg.track.id)
                                  .map((t, k) => ({ ...t, order: k })),
                              }));
                            }}
                            className="p-0.5 text-zinc-500 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-zinc-400 tabular-nums">
                        <span>
                          0:00 → {formatMmSs(seg.keepDurationSec)} · {seg.track.bpm} BPM
                        </span>
                        <span>Vol {Math.round(seg.track.volume * 100)}%</span>
                      </div>
                    </div>
                  ))}
                  <div className="flex items-center justify-between text-[11px] pt-1">
                    <span className="text-zinc-400">DJ Crossfade Overlap</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={0}
                        max={6}
                        step={0.5}
                        value={selectedRemix.crossfadeSec}
                        onChange={(e) =>
                          updateSelectedRemix((r) => ({
                            ...r,
                            crossfadeSec: parseFloat(e.target.value),
                          }))
                        }
                        className="w-20 accent-emerald-400 cursor-pointer"
                      />
                      <span className="font-mono text-emerald-400 w-8 text-right">
                        {selectedRemix.crossfadeSec.toFixed(1)}s
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Chronological Cuts List + Add Media */}
            <section className="space-y-2 flex-1 min-h-40 flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-zinc-200">
                  Chronological Cuts ({studioTimeline.segments.length})
                </h3>
                <button
                  type="button"
                  onClick={() => void handleOpenAddClipModal()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600/80 hover:bg-sky-500 text-white text-[11px] font-semibold cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Photo / Video</span>
                </button>
              </div>

              <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
                {studioTimeline.segments.map((seg) => {
                  const isActive = activeSegment?.clip.id === seg.clip.id;
                  const isSel = selectedClip?.id === seg.clip.id;
                  return (
                    <div
                      key={seg.clip.id}
                      onClick={() => {
                        setSelectedClipId(seg.clip.id);
                        handleSeekPlayhead(seg.startSec);
                      }}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        isSel
                          ? "bg-fuchsia-950/40 border-fuchsia-500/60 text-white"
                          : isActive
                            ? "bg-zinc-800/80 border-emerald-500/50 text-zinc-100"
                            : "bg-zinc-950/60 border-zinc-800/80 text-zinc-300 hover:border-zinc-700"
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-[10px] font-mono text-zinc-500 w-5">
                          #{seg.index + 1}
                        </span>
                        {seg.clip.isPhoto ? (
                          <ImageIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        ) : (
                          <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {seg.clip.sourceName}
                          </div>
                          <div className="text-[10px] text-zinc-500 tabular-nums">
                            @{formatMmSs(seg.startSec)} · {seg.clip.durationSec.toFixed(1)}s ·{" "}
                            {MOVE_TYPE_LABELS[seg.clip.moveType]}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </aside>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 3: REMIX SETTINGS PAGE                                         */}
      {/* ================================================================== */}
      {subTab === "settings" && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="max-w-3xl mx-auto space-y-6">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-sky-400" />
                <span>Remix Studio Settings</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Configure default pacing rhythms, beat-matching cadence, DJ transition overlaps, and photo motion behavior.
              </p>
            </div>

            {/* Pacing Presets */}
            <section className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                Transition Speed &amp; Rhythm Pacing
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(Object.keys(PACING_MODE_META) as RemixPacingMode[]).map((mode) => {
                  const meta = PACING_MODE_META[mode];
                  const active = settings.pacingMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        handleUpdateSettings({ pacingMode: mode });
                        setDraftPacingMode(mode);
                      }}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? "bg-fuchsia-950/35 border-fuchsia-500/70"
                          : "bg-zinc-950/70 border-zinc-800 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">
                          {meta.label}
                        </span>
                        {active && <Check className="w-3.5 h-3.5 text-fuchsia-400" />}
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1 leading-snug">
                        {meta.shortDesc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Beat, Transitions & Defaults */}
            <section className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Default Remix Duration (seconds)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={15}
                    max={7200}
                    value={settings.defaultDurationSec}
                    onChange={(e) => {
                      const val = Math.max(15, Math.min(7200, Number(e.target.value) || 300));
                      handleUpdateSettings({ defaultDurationSec: val });
                    }}
                    className="w-28 px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-white font-mono"
                  />
                  <span className="text-xs text-zinc-400 tabular-nums">
                    ({formatMmSs(settings.defaultDurationSec)})
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Beat Snap Granularity
                </label>
                <select
                  value={settings.beatSnapGranularity}
                  onChange={(e) =>
                    handleUpdateSettings({
                      beatSnapGranularity: e.target.value as RemixSettings["beatSnapGranularity"],
                    })
                  }
                  className="w-full px-2.5 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-white cursor-pointer"
                >
                  <option value="beat">Every Beat (Snappy / Club)</option>
                  <option value="half_bar">Every 2 Beats (Balanced)</option>
                  <option value="bar">Every 4 Beats / Bar (Cinematic)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  DJ Crossfade Duration: {settings.crossfadeSec.toFixed(1)}s
                </label>
                <input
                  type="range"
                  min={0}
                  max={6}
                  step={0.5}
                  value={settings.crossfadeSec}
                  onChange={(e) =>
                    handleUpdateSettings({ crossfadeSec: parseFloat(e.target.value) })
                  }
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Fallback Beat Tempo (No Music): {settings.fallbackBpm} BPM
                </label>
                <input
                  type="range"
                  min={70}
                  max={160}
                  step={2}
                  value={settings.fallbackBpm}
                  onChange={(e) =>
                    handleUpdateSettings({ fallbackBpm: parseInt(e.target.value, 10) })
                  }
                  className="w-full accent-sky-400 cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Default Music Volume: {Math.round(settings.defaultMusicVolume * 100)}%
                </label>
                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.05}
                  value={settings.defaultMusicVolume}
                  onChange={(e) =>
                    handleUpdateSettings({
                      defaultMusicVolume: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Default Clip Audio Volume: {Math.round(settings.defaultClipVolume * 100)}%
                </label>
                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.05}
                  value={settings.defaultClipVolume}
                  onChange={(e) =>
                    handleUpdateSettings({
                      defaultClipVolume: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-sky-400 cursor-pointer"
                />
              </div>
            </section>

            {/* Toggles */}
            <section className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-2.5">
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Enable Random Visual Transitions by default</span>
                <input
                  type="checkbox"
                  checked={settings.addTransitions}
                  onChange={(e) => {
                    handleUpdateSettings({ addTransitions: e.target.checked });
                    setDraftAddTransitions(e.target.checked);
                  }}
                  className="rounded border-zinc-700 bg-zinc-950 text-fuchsia-500"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Auto-set Remix Duration to Sum of Added Songs</span>
                <input
                  type="checkbox"
                  checked={settings.autoDurationFromMusic}
                  onChange={(e) =>
                    handleUpdateSettings({ autoDurationFromMusic: e.target.checked })
                  }
                  className="rounded border-zinc-700 bg-zinc-950 text-fuchsia-500"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Include Album Photos (with Photo Bursts)</span>
                <input
                  type="checkbox"
                  checked={settings.includePhotos}
                  onChange={(e) => {
                    handleUpdateSettings({ includePhotos: e.target.checked });
                    setDraftIncludePhotos(e.target.checked);
                  }}
                  className="rounded border-zinc-700 bg-zinc-950 text-fuchsia-500"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Animate Photos with Ken Burns Motion</span>
                <input
                  type="checkbox"
                  checked={settings.kenBurnsPhotos}
                  onChange={(e) =>
                    handleUpdateSettings({ kenBurnsPhotos: e.target.checked })
                  }
                  className="rounded border-zinc-700 bg-zinc-950 text-fuchsia-500"
                />
              </label>
            </section>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* ADD CLIP / PHOTO FROM ALBUM MODAL                                  */}
      {/* ================================================================== */}
      {showAddClipModal && selectedRemix && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowAddClipModal(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[80vh] flex flex-col bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Add Photo or Video from &ldquo;{selectedRemix.albumName}&rdquo;
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Inserted automatically in chronological timestamp order.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddClipModal(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-zinc-800">
              <input
                type="text"
                autoFocus
                value={addClipSearch}
                onChange={(e) => setAddClipSearch(e.target.value)}
                placeholder="Search filenames or locations in album..."
                className="w-full px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-lg text-xs text-white focus:outline-none focus:border-fuchsia-500"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {isLoadingClipPool ? (
                <div className="py-10 text-center text-xs text-zinc-400">
                  Loading album media...
                </div>
              ) : (
                addClipPool
                  .filter((v) => {
                    const q = addClipSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      v.name.toLowerCase().includes(q) ||
                      (v.locationName || "").toLowerCase().includes(q) ||
                      (v.relativePath || "").toLowerCase().includes(q)
                    );
                  })
                  .slice(0, 200)
                  .map((item) => {
                    const photo = isPhoto(item.file as unknown as File);
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-zinc-950/70 border border-zinc-800 hover:border-zinc-700 text-xs"
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          {photo ? (
                            <ImageIcon className="w-4 h-4 text-amber-400 shrink-0" />
                          ) : (
                            <Film className="w-4 h-4 text-sky-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-zinc-100 truncate">
                              {item.name}
                            </div>
                            <div className="text-[11px] text-zinc-500 tabular-nums">
                              {new Date(getVideoTimestampMs(item)).toLocaleString()}
                              {!photo && item.duration
                                ? ` · ${formatDuration(item.duration)}`
                                : ""}
                              {item.locationName ? ` · ${item.locationName}` : ""}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleInsertMediaFromAlbum(item)}
                          className="shrink-0 px-2.5 py-1 rounded bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          + Insert
                        </button>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
