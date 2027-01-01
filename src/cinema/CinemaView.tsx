import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  Clapperboard,
  Dices,
  Eye,
  EyeOff,
  Film,
  Home,
  Library,
  Maximize,
  Palmtree,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Tv,
  X,
} from "lucide-react";
import { isYouTubeAlbum, type Album, type VideoFile } from "../types";
import type { ContextMenuExtraAction } from "../contextMenuTypes";
import { normalizeContextPathForDisplay } from "../contextMenuTypes";
import { useContextMenu } from "../context/ContextMenuContext";
import type { PanelPopupHandle } from "../multiscreen/panelPopup";
import { isPanelWindowFullscreen, setPanelWindowFullscreen } from "../multiscreen/panelWindowControls";
import { surfacePortalTarget, useSurfaceWindow } from "../multiscreen/surfaceContext";
import type { AlbumFolderChanges } from "../platformFs";
import { getWatchProgress, setWatchedByHand, subscribeWatchProgress, type WatchProgress } from "../resumePlayback";
import { enterFullscreenNative, exitFullscreenNative, isFullscreenActive } from "../tauriWindowUtils";
import { formatDuration, safeLocalStorage, ThumbnailPrioritization } from "../utils";
import { setMapDataAwaited, useIsFirstMapBuild, useMapBuildProgress, useMapDataset } from "../map/mapDataset";
import { ALBUM_GPS_PROGRESS_EVENT } from "../gpsIndexStore";
import { getStartupInfo, setStartsWithWindows } from "../startup";
import {
  buildCinemaLibrary,
  compareTitles,
  continueWatching,
  EMPTY_LIBRARY,
  episodeLabel,
  episodeToPlay,
  hideFromContinue,
  knownDuration,
  nextUp,
  seasonLabel,
  setCinemaKind,
  SPECIALS,
  videoPath,
  type CinemaEpisode,
  type CinemaLibrary,
  type CinemaMovie,
  type CinemaShow,
  type ContinueItem,
} from "./cinemaLibrary";
import { useAllMedia, type AllMediaSources } from "./allMedia";
import { CinemaHome, type HomeCard, type HomeCategory, type HomeResume } from "./CinemaHome";
import { CinemaLoading } from "./CinemaLoading";
import { CinemaPicture } from "./CinemaPicture";
import {
  isCinemaBig,
  loadCinemaPrefs,
  RESTORE_BIG_EVENT,
  saveCinemaPrefs,
  setCinemaBig,
  takeRestoreCinemaBig,
  type CinemaPlayItem,
  type CinemaPlayRequest,
  type CinemaPrefs,
  type CinemaSort,
} from "./cinemaSession";
import { HEADER_BUTTON, NAV_FOCUS } from "./cinemaStyles";
import { GlidePage, GlideRow } from "./GlideRow";
import { dismissArrivals, NO_ARRIVALS, updateArrivals, type NewArrivals } from "./newArrivals";
import { PowerMenu } from "./PowerMenu";
import { RescanPopup, type Rescan } from "./RescanPopup";
import { isArrow, moveFocus } from "./spatialFocus";
import { useFolderCheck } from "./useFolderCheck";
import {
  datesLabel,
  findTrips,
  getTripProgress,
  isPhotoFile,
  markNotVacation,
  type CinemaTrip,
  type TripItem,
  type TripOptions,
} from "./vacations";

type Tab = "home" | "shows" | "movies" | "trips" | "others";

/** What was on screen, to come back to it after watching something. */
interface Place {
  tab: Tab;
  showId: string | null;
  season: number | null;
  tripId: string | null;
  tripPlace: string | null;
  search: string;
  scrollTop: number;
}

const HOME: Place = { tab: "home", showId: null, season: null, tripId: null, tripPlace: null, search: "", scrollTop: 0 };
const NOTHING_OPEN = { showId: null, season: null, tripId: null, tripPlace: null };

/** Kept for the next start of the program too, to come back to the same place. */
const PLACES_KEY = "stitch_dvr_cinema_places";
const MAX_PLACES = 50;
const places = new Map<string, Place>();
try {
  for (const [id, place] of Object.entries(JSON.parse(safeLocalStorage.getItem(PLACES_KEY) || "{}"))) {
    places.set(id, { ...HOME, ...(place as Partial<Place>) });
  }
} catch {
  // Starts at Home.
}
let placesTimer = 0;
function rememberPlace(albumId: string, place: Place): void {
  if (!albumId) return;
  places.delete(albumId);
  places.set(albumId, place);
  placesTimer ||= window.setTimeout(() => {
    placesTimer = 0;
    safeLocalStorage.setItem(PLACES_KEY, JSON.stringify(Object.fromEntries([...places].slice(-MAX_PLACES))));
  }, 400);
}

/** Stands for all albums together where an album's id is asked for. */
const ALL_ALBUMS = "*all";
/** Whether the loading screen of all albums is over. */
let hasShownAll = false;

let built: { albumId: string; videos: VideoFile[]; kindsVersion: number; library: CinemaLibrary } | null = null;

const SIZES: Record<CinemaPrefs["size"], { px: number; scale: number; label: string }> = {
  s: { px: 13, scale: 0.65, label: "Small" },
  m: { px: 17, scale: 0.82, label: "Medium" },
  l: { px: 23, scale: 1, label: "Large" },
};
const PAGE = 60;

const FOCUS =
  "outline-none focus-visible:ring-[0.22em] focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950";
const PILL = `inline-flex items-center justify-center gap-[0.45em] h-[2.4em] px-[1em] rounded-full font-semibold whitespace-nowrap cursor-pointer transition-colors ${FOCUS}`;
const PRIMARY = `${PILL} bg-blue-600 hover:bg-blue-500 text-white`;
const QUIET = `${PILL} bg-zinc-800/90 hover:bg-zinc-700 text-zinc-100 border border-zinc-700`;
const ICON = "w-[1.15em] h-[1.15em] shrink-0";

const minutesLabel = (seconds: number) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
};

const clockTime = (seconds: number) => {
  const total = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
};

const leftLabel = (video: VideoFile, progress: WatchProgress) => {
  const duration = knownDuration(video, progress);
  return duration > progress.seconds ? `${minutesLabel(duration - progress.seconds)} left` : "";
};

const showItems = (episode: CinemaEpisode, includeFollowing: boolean): CinemaPlayItem[] => {
  const { show } = episode;
  const from = show.episodes.indexOf(episode);
  return show.episodes
    .slice(from, includeFollowing ? undefined : from + 1)
    .filter((e, i) => i === 0 || (e.season === SPECIALS) === (episode.season === SPECIALS))
    .map((e) => ({
      video: e.video,
      title: show.title,
      detail: [episodeLabel(e), e.title].filter(Boolean).join(" · "),
    }));
};

const NO_TRIPS: CinemaTrip[] = [];

/** So few files at once are news from the folders, not an album that is still loading. */
const FEW_FILES = 50;

/**
 * Follows the album. Its list changes all the time while the app reads the files, so a large album
 * is sorted again only now and then, but soon when a few files were added or removed.
 */
function useCinemaLibrary(albumId: string, videos: VideoFile[], kindsVersion: number, isOn: boolean) {
  const [library, setLibrary] = useState<CinemaLibrary | null>(() =>
    built && built.videos === videos ? built.library : null,
  );
  const latestRef = useRef({ albumId, videos, kindsVersion });
  latestRef.current = { albumId, videos, kindsVersion };
  const jobRef = useRef({ isStopped: true, isBusy: false, timer: 0, dueAt: 0, tookMs: 0 });

  const schedule = useCallback(() => {
    const job = jobRef.current;
    const latest = latestRef.current;
    if (job.isStopped || job.isBusy) return;
    if (built?.videos === latest.videos && built.kindsVersion === latest.kindsVersion) {
      setLibrary(built.library);
      return;
    }
    const change = built ? Math.abs(latest.videos.length - built.library.total) : 0;
    let waitMs = Math.max(700, job.tookMs * 20);
    if (built?.albumId !== latest.albumId || built.kindsVersion !== latest.kindsVersion || built.library.total === 0) waitMs = 0;
    else if (change > 0 && change <= FEW_FILES) waitMs = 700;
    const dueAt = Date.now() + waitMs;
    if (job.timer && job.dueAt <= dueAt) return;
    window.clearTimeout(job.timer);
    job.dueAt = dueAt;
    job.timer = window.setTimeout(async () => {
      job.timer = 0;
      job.isBusy = true;
      const source = latestRef.current;
      const started = performance.now();
      const next = await buildCinemaLibrary(source.videos, () => job.isStopped);
      job.isBusy = false;
      if (next && !job.isStopped) {
        job.tookMs = performance.now() - started;
        built = { ...source, library: next };
        setLibrary(next);
      }
      schedule();
    }, waitMs);
  }, []);

  useEffect(() => {
    if (!isOn) return;
    const job = jobRef.current;
    job.isStopped = false;
    schedule();
    return () => {
      job.isStopped = true;
      window.clearTimeout(job.timer);
      job.timer = 0;
    };
  }, [isOn, schedule]);
  useEffect(schedule, [albumId, videos, kindsVersion, schedule]);
  return built?.albumId === albumId ? library : null;
}

let builtTrips: { albumId: string; trips: CinemaTrip[] } | null = null;

/** The vacations of the album; null until they were looked for. `version`: what is known about places. */
function useTrips(library: CinemaLibrary | null, options: TripOptions, version: string, isOn: boolean) {
  const { albumId, isStitched, showVideos, showPhotos } = options;
  const [found, setFound] = useState<{ albumId: string; trips: CinemaTrip[]; version: string } | null>(() =>
    builtTrips ? { ...builtTrips, version: "" } : null,
  );
  const latestRef = useRef({ library, options, version });
  latestRef.current = { library, options, version };
  const jobRef = useRef({ isStopped: true, isBusy: false, isStale: false });
  const run = useCallback(async () => {
    const job = jobRef.current;
    job.isStale = true;
    if (job.isBusy) return;
    job.isBusy = true;
    while (job.isStale && !job.isStopped) {
      job.isStale = false;
      const { library: source, options: how, version: which } = latestRef.current;
      if (!source) break;
      const started = performance.now();
      const trips = await findTrips(source.others, source.photos, how, () => job.isStopped).catch(() => []);
      if (!trips || job.isStopped) break;
      builtTrips = { albumId: how.albumId, trips };
      setFound({ ...builtTrips, version: which });
      // A large album changes all the time while its files are read.
      const restMs = (performance.now() - started) * 8;
      if (job.isStale) await new Promise((resolve) => setTimeout(resolve, Math.min(8000, restMs)));
    }
    job.isBusy = false;
  }, []);
  useEffect(() => {
    if (!isOn || !library) return;
    jobRef.current.isStopped = false;
    void run();
  }, [isOn, library, albumId, isStitched, showVideos, showPhotos, version, run]);
  useEffect(() => {
    if (!isOn) return;
    return () => {
      jobRef.current.isStopped = true;
    };
  }, [isOn]);
  return found?.albumId === albumId ? found : null;
}

/** Goes up now and then while the app finds out where more files were made. */
function usePlacesTick(isOn: boolean): number {
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!isOn) return;
    let timer = 0;
    const onProgress = () => {
      timer ||= window.setTimeout(() => {
        timer = 0;
        bump();
      }, 15000);
    };
    window.addEventListener(ALBUM_GPS_PROGRESS_EVENT, onProgress);
    return () => {
      window.removeEventListener(ALBUM_GPS_PROGRESS_EVENT, onProgress);
      window.clearTimeout(timer);
    };
  }, [isOn]);
  return tick;
}

/** Changes when something was watched, but not on every second of playback. */
function useWatchTick(isOn: boolean): number {
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  const hasMissedRef = useRef(false);
  useEffect(() => {
    if (!isOn) {
      hasMissedRef.current = true;
      return;
    }
    if (hasMissedRef.current) bump();
    hasMissedRef.current = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWatchProgress(() => {
      timer ??= setTimeout(
        () => {
          timer = null;
          bump();
        },
        ThumbnailPrioritization.isPlaying ? 5000 : 60,
      );
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [isOn]);
  return tick;
}

// ----- Building blocks -----

const Card: React.FC<{
  picture: React.ReactNode;
  title: string;
  detail?: string;
  note?: string;
  /** 0 to 1; leave out when there is nothing to show. */
  progress?: number;
  badge?: string;
  isWatched?: boolean;
  action: string;
  onOpen: () => void;
  onMenu?: (e: React.MouseEvent) => void;
  onRemove?: () => void;
  isFirst?: boolean;
  isWide?: boolean;
}> = ({ picture, title, detail, note, progress, badge, isWatched, action, onOpen, onMenu, onRemove, isFirst, isWide }) => (
  <div className={`relative group shrink-0 ${isWide ? "w-[21em]" : "w-[16em]"}`}>
    <button
      type="button"
      data-nav
      data-nav-first={isFirst || undefined}
      data-cinema-card
      onClick={onOpen}
      onContextMenu={onMenu}
      title={`${action}: ${title}${detail ? `, ${detail}` : ""}`}
      className={`block w-full text-left rounded-[0.8em] cursor-pointer transition-transform duration-150 hover:scale-[1.03] focus-visible:scale-[1.03] ${FOCUS}`}
    >
      <div className="relative aspect-video rounded-[0.8em] overflow-hidden border border-zinc-800 group-hover:border-blue-400">
        <div className={`w-full h-full ${isWatched ? "grayscale opacity-40" : ""}`}>{picture}</div>
        <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
          <span className="inline-flex items-center gap-[0.4em] px-[0.9em] py-[0.45em] rounded-full bg-blue-600 text-white font-semibold">
            {action === "Watch again" ? <RotateCcw className={ICON} /> : <Play className={`${ICON} fill-current`} />}
            {action}
          </span>
        </div>
        {isWatched && (
          <span className="absolute inset-0 m-auto w-fit h-fit inline-flex items-center gap-[0.35em] px-[0.9em] py-[0.4em] rounded-full bg-zinc-950/85 border border-emerald-400/60 text-emerald-200 text-[0.85em] font-semibold group-hover:hidden group-focus-within:hidden">
            <Check className="w-[1.1em] h-[1.1em]" strokeWidth={3} /> Watched
          </span>
        )}
        {badge && (
          <span className="absolute top-[0.5em] left-[0.5em] px-[0.6em] py-[0.15em] rounded-full bg-emerald-500 text-black text-[0.8em] font-bold">
            {badge}
          </span>
        )}
        {note && (
          <span className="absolute bottom-[0.6em] right-[0.5em] px-[0.5em] py-[0.1em] rounded bg-black/80 text-zinc-100 text-[0.75em] font-semibold tabular-nums">
            {note}
          </span>
        )}
        {progress !== undefined && progress > 0 && (
          <span className="absolute inset-x-0 bottom-0 h-[0.35em] bg-black/60">
            <span className="block h-full bg-fuchsia-500" style={{ width: `${Math.min(100, Math.max(3, progress * 100))}%` }} />
          </span>
        )}
      </div>
      <div className="px-[0.15em] pt-[0.45em] leading-snug">
        <div className={`font-semibold line-clamp-2 [overflow-wrap:anywhere] ${isWatched ? "text-zinc-500" : "text-zinc-100"}`}>
          {title}
        </div>
        {detail && <div className="text-[0.85em] text-zinc-400 line-clamp-2 [overflow-wrap:anywhere]">{detail}</div>}
      </div>
    </button>
    {onRemove && (
      <button
        type="button"
        onClick={onRemove}
        title="Take this off the list until you watch it again"
        className="absolute top-[0.4em] right-[0.4em] p-[0.35em] rounded-full bg-black/75 text-zinc-300 hover:text-white hover:bg-zinc-700 opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity"
      >
        <X className={ICON} />
      </button>
    )}
  </div>
);

const Shelf: React.FC<{
  title: string;
  icon?: React.ReactNode;
  extra?: React.ReactNode;
  isHighlighted?: boolean;
  children: React.ReactNode;
}> = ({ title, icon, extra, isHighlighted, children }) => (
  <section
    data-cinema-shelf={title}
    className={isHighlighted ? "rounded-[1em] border border-emerald-500/40 bg-emerald-950/25 px-[1em] pt-[0.8em]" : ""}
  >
    <div className="flex items-center gap-[0.6em] mb-[0.3em]">
      {icon}
      <h3 className="text-[1.3em] font-bold text-white">{title}</h3>
      <div className="ml-auto flex items-center gap-[0.5em]">{extra}</div>
    </div>
    <div className="-mx-[0.6em]">
      <GlideRow className="gap-[1em] px-[0.6em] pt-[0.6em] pb-[1.2em]">{children}</GlideRow>
    </div>
  </section>
);

/** Adds more cards as the end comes near, so that a long list opens at once. */
function PagedGrid<T>({ items, render }: { items: T[]; render: (item: T, index: number) => React.ReactNode }) {
  const [shown, setShown] = useState(PAGE);
  const endRef = useRef<HTMLDivElement>(null);
  const hasMore = shown < items.length;
  useEffect(() => {
    const el = endRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setShown((n) => n + PAGE);
      },
      // The cards below are there before the page gets to them.
      { root: el.closest("[data-cinema-scroll]"), rootMargin: "1800px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, shown]);
  return (
    <>
      <div className="flex flex-wrap gap-x-[1em] gap-y-[1.4em]">{items.slice(0, shown).map(render)}</div>
      {hasMore && <div ref={endRef} className="h-[4em]" />}
    </>
  );
}

const Empty: React.FC<{ title: string; children?: React.ReactNode }> = ({ title, children }) => (
  <div className="flex flex-col items-center justify-center text-center gap-[0.6em] py-[5em] text-zinc-400">
    <Clapperboard className="w-[3em] h-[3em] text-zinc-600" />
    <div className="text-[1.2em] font-semibold text-zinc-200">{title}</div>
    <div className="max-w-[36em]">{children}</div>
  </div>
);

const Clock: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 5000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="pl-[0.3em] text-[1.3em] font-extrabold text-white whitespace-nowrap tabular-nums">
      {now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
    </span>
  );
};

// ----- The view -----

export interface CinemaViewProps {
  album: Album | null;
  videos: VideoFile[];
  isActive: boolean;
  /** Gets everything ready in the background, before it is opened. */
  isPreparing?: boolean;
  /** All of it is there, except for pictures. */
  onPrepared?: () => void;
  onPlay: (request: CinemaPlayRequest) => void;
  /** How long the player shows a photo, in seconds. */
  photoSec: number;
  /** Puts new files into the album and takes removed ones out. */
  onFolderChanges: (album: Album, changes: AlbumFolderChanges) => Promise<void> | void;
  /** The album is still being read for the first time. */
  isAlbumLoading: boolean;
  /** Looks through all folders of these albums. Gives the number of new files. */
  onRescan: (albums: Album[]) => Promise<number>;
  /** All albums, for "Include All Albums". */
  library: Pick<AllMediaSources, "albums" | "albumVideos" | "calc" | "canUseMap">;
  /** Album Cinema: only ever the open album. */
  isAlbumOnly?: boolean;
  /** Out of Cinema, to the rest of the program. */
  onExit: () => void;
}

export const CinemaView: React.FC<CinemaViewProps> = ({ album, videos: openVideos, isActive, isPreparing = false, onPrepared, onPlay, photoSec, onFolderChanges, isAlbumLoading, onRescan, library: sources, isAlbumOnly = false, onExit }) => {
  const surfaceWin = useSurfaceWindow();
  const { openContextMenu } = useContextMenu();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [savedPrefs, setPrefs] = useState(loadCinemaPrefs);
  const prefs = isAlbumOnly ? { ...savedPrefs, loadEntireAlbum: false } : savedPrefs;
  const changePrefs = (change: Partial<CinemaPrefs>) => {
    // Cinema and Album Cinema can be open at the same time.
    const next = { ...loadCinemaPrefs(), ...change };
    setPrefs(next);
    saveCinemaPrefs(next);
  };
  // ----- One album, or all of them -----
  const isAll = prefs.loadEntireAlbum;
  const albumId = isAll ? ALL_ALBUMS : album?.id ?? "";
  const isWorking = isActive || isPreparing;
  const all = useAllMedia(isAll && isWorking, {
    ...sources,
    videos: openVideos,
    openAlbumId: album?.id ?? "",
    isAlbumLoading,
  });
  const videos = isAll ? all.videos : openVideos;
  const isComplete = isAll ? all.videos.length > 0 : !isAlbumLoading;
  const albumsById = useMemo(() => new Map(sources.albums.map((a) => [a.id, a])), [sources.albums]);
  const albumOf = (video: VideoFile): Album | null =>
    (isAll ? albumsById.get(all.media?.albumOf.get(video.id) ?? "") : null) ?? album;

  const [place, setPlace] = useState<Place>(() => places.get(albumId) ?? { ...HOME });
  const placeRef = useRef(place);
  placeRef.current = place;
  const goTo = useCallback(
    (change: Partial<Place>) => {
      const next = { ...placeRef.current, scrollTop: 0, ...change };
      rememberPlace(albumId, next);
      setPlace(next);
      const el = scrollRef.current;
      if (el && change.scrollTop === undefined) el.scrollTop = 0;
    },
    [albumId],
  );
  useEffect(() => setPlace(places.get(albumId) ?? { ...HOME }), [albumId]);

  const [kindsVersion, bumpKinds] = useReducer((n: number) => n + 1, 0);
  const [listVersion, bumpList] = useReducer((n: number) => n + 1, 0);
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [isPowerOpen, setIsPowerOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const openSearch = () => {
    setIsSearching(true);
    window.setTimeout(() => searchRef.current?.focus(), 0);
  };
  const [rescan, setRescan] = useState<Rescan | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isBig, setIsBigState] = useState(isCinemaBig);
  // The view stays in the page between two visits. Each visit starts with what is true by then.
  useLayoutEffect(() => {
    if (!isActive) return;
    setPrefs(loadCinemaPrefs());
    setIsBigState(isCinemaBig());
    return () => {
      setIsOptionsOpen(false);
      setIsPowerOpen(false);
      setIsSearching(false);
      setAnnounced(null);
    };
  }, [isActive]);
  useLayoutEffect(() => {
    if (isActive) setPlace(places.get(albumId) ?? { ...HOME });
  }, [isActive, albumId]);
  const loaded = useCinemaLibrary(albumId, videos, kindsVersion, isWorking);
  const library = loaded ?? EMPTY_LIBRARY;
  const watchTick = useWatchTick(isActive);
  // With all albums, the ones with shows and movies are watched for new files too.
  const watchedAlbums = useMemo(() => {
    const list = new Map<string, Album>();
    if (album) list.set(album.id, album);
    if (isAll) {
      for (const video of [...library.shows.flatMap((s) => s.episodes.map((e) => e.video)), ...library.movies.map((m) => m.video)]) {
        const owner = albumsById.get(all.media?.albumOf.get(video.id) ?? "");
        if (owner) list.set(owner.id, owner);
      }
    }
    return [...list.values()];
  }, [album, isAll, library, albumsById, all.media]);
  const { busyCount } = useFolderCheck(watchedAlbums, isActive, surfaceWin, async (changed, changes) => {
    await onFolderChanges(changed, changes);
    if (isAll && changed.id !== album?.id && !changes.isFirst) all.refresh();
  });

  const arrivals: NewArrivals = useMemo(
    () =>
      albumId && loaded && isComplete ? updateArrivals(albumId, loaded, loaded.total === videos.length) : NO_ARRIVALS,
    [albumId, loaded, isComplete, videos.length, watchTick, listVersion],
  );
  const newVideoIds = useMemo(
    () =>
      new Set([
        ...arrivals.shows.flatMap((s) => s.episodes.map((e) => e.video.id)),
        ...arrivals.movies.map((m) => m.movie.video.id),
      ]),
    [arrivals],
  );

  // ----- Vacations -----
  const [startsWithWindows, setStartsWithWindowsState] = useState<boolean | null>(null);
  useEffect(() => {
    void getStartupInfo().then((info) => setStartsWithWindowsState(info.startsWithWindows));
  }, []);
  const showVideos = prefs.loadVideos;
  const showPhotos = prefs.loadPhotos;
  const mapVersion = useMapDataset().datasetVersion;
  const isFirstMapBuild = useIsFirstMapBuild();
  const mapProgress = useMapBuildProgress();
  const placesTick = usePlacesTick(isActive);
  const tripsVersion = `${placesTick}|${kindsVersion}|${listVersion}|${isAll ? `${mapVersion}:${loaded?.total}` : ""}`;
  const foundTrips = useTrips(
    loaded,
    {
      albumId,
      albumIds: isAll ? sources.albums.map((a) => a.id) : albumId ? [albumId] : [],
      isStitched: !isAll && album?.stitch !== false,
      showVideos,
      showPhotos,
    },
    tripsVersion,
    isWorking,
  );
  const trips = foundTrips?.trips ?? NO_TRIPS;
  const openTrip = place.tripId ? trips.find((trip) => trip.id === place.tripId) ?? null : null;
  const otherFiles = useMemo(() => {
    const inTrips = new Set(trips.flatMap((trip) => trip.items.map((item) => item.video.id)));
    const files = showPhotos ? [...library.others, ...library.photos] : library.others;
    const rest = files.filter((video) => !inTrips.has(video.id));
    return showPhotos ? rest.sort((a, b) => (b.startTime || 0) - (a.startTime || 0)) : rest;
  }, [library, trips, showPhotos]);

  // The first time, a loading screen stays until the vacations are there too, or the user goes on.
  const [, skipLoading] = useReducer((n: number) => n + 1, 0);
  const isLibraryReady = loaded !== null && isComplete && loaded.total > 0;
  const loadingStep = !isLibraryReady ? 0 : isFirstMapBuild ? 1 : 2;
  const isLoadingAll =
    isAll && !hasShownAll && (sources.albums.length > 0 || openVideos.length > 0) && !(all.media && all.videos.length === 0) &&
    !(loadingStep === 2 && foundTrips !== null && foundTrips.version === tripsVersion);
  useEffect(() => {
    if (isAll && isWorking && isLibraryReady && !isLoadingAll) hasShownAll = true;
  }, [isAll, isWorking, isLibraryReady, isLoadingAll]);
  const isPrepared = isAll
    ? !isLoadingAll && (isLibraryReady || (all.media !== null && all.videos.length === 0))
    : loaded !== null && isComplete && foundTrips !== null;
  useEffect(() => {
    if (isPreparing && isPrepared) onPrepared?.();
  }, [isPreparing, isPrepared, onPrepared]);
  useEffect(() => {
    if (!isLoadingAll || !isActive) return;
    setMapDataAwaited(true);
    return () => setMapDataAwaited(false);
  }, [isLoadingAll, isActive]);
  const albumsShare = all.progress ? all.progress.albumsDone / Math.max(1, all.progress.albumsTotal) : all.media ? 1 : 0;
  const loadingPercent = Math.round(
    loadingStep === 0 ? albumsShare * 60 : loadingStep === 1 ? 60 + (mapProgress?.percent ?? 0) * 0.35 : 97,
  );

  const continueList = useMemo(() => continueWatching(library, trips), [library, trips, watchTick, listVersion]);
  const showsById = useMemo(() => new Map(library.shows.map((s) => [s.id, s])), [library]);
  const openShow = place.showId ? showsById.get(place.showId) ?? null : null;

  // What just arrived while Cinema was open.
  const [announced, setAnnounced] = useState<{ text: string; play: () => void } | null>(null);
  const announcedMsRef = useRef(Date.now());
  useEffect(() => {
    if (!isActive) return;
    const movie = arrivals.movies.find((m) => m.arrivedMs > announcedMsRef.current);
    const show = arrivals.shows.find((s) => s.arrivedMs > announcedMsRef.current);
    if (!movie && !show) return;
    announcedMsRef.current = Date.now();
    if (show) {
      const count = show.episodes.length;
      setAnnounced({
        text: count === 1 ? `New episode: ${show.show.title}, ${episodeLabel(show.episodes[0])}` : `${count} new episodes of ${show.show.title}`,
        play: () => playEpisode(show.episodes[0]),
      });
    } else if (movie) {
      setAnnounced({ text: `New movie: ${movie.movie.title}`, play: () => playMovie(movie.movie) });
    }
  }, [arrivals, isActive]);
  useEffect(() => {
    if (!announced) return;
    const timer = setTimeout(() => setAnnounced(null), 15000);
    return () => clearTimeout(timer);
  }, [announced]);

  // Come back to the same spot in the list.
  const isReady = loaded !== null;
  useLayoutEffect(() => {
    if (isReady && scrollRef.current) scrollRef.current.scrollTop = placeRef.current.scrollTop;
  }, [isReady, isBig, isLoadingAll, isActive]);
  const wasActiveRef = useRef(false);
  useEffect(() => {
    if (isActive && isReady && !wasActiveRef.current) rootRef.current?.focus({ preventScroll: true });
    wasActiveRef.current = isActive && isReady;
  }, [isActive, isReady]);

  const setIsBig = (next: boolean) => {
    setCinemaBig(next);
    setIsBigState(next);
  };
  const toggleBig = async () => {
    if (surfaceWin !== window) {
      // An undocked window has its own full screen.
      const panel = { panelId: "list", win: surfaceWin } as PanelPopupHandle;
      await setPanelWindowFullscreen(panel, !(await isPanelWindowFullscreen(panel)));
      return;
    }
    if (isBig) await exitFullscreenNative();
    else await enterFullscreenNative();
    setIsBig(!isBig);
  };
  useEffect(() => {
    if (!isActive || surfaceWin !== window) return;
    const restore = () => {
      if (takeRestoreCinemaBig()) void enterFullscreenNative().then(() => setIsBig(true));
    };
    restore();
    window.addEventListener(RESTORE_BIG_EVENT, restore);
    return () => window.removeEventListener(RESTORE_BIG_EVENT, restore);
  }, [isActive, surfaceWin]);
  useEffect(() => {
    // Full screen can also end with Escape or F11.
    if (!isBig || !isActive) return;
    const onChange = async () => {
      if (!(await isFullscreenActive())) setIsBig(false);
    };
    window.addEventListener("stitch-fullscreen-change", onChange);
    window.document.addEventListener("fullscreenchange", onChange);
    void onChange();
    return () => {
      window.removeEventListener("stitch-fullscreen-change", onChange);
      window.document.removeEventListener("fullscreenchange", onChange);
    };
  }, [isBig, isActive]);

  const exitCinema = async () => {
    if (surfaceWin === window && isBig) {
      await exitFullscreenNative();
      setIsBig(false);
    }
    onExit();
  };

  // ----- Size -----
  /** One em at the design size, a window of 80 by 45 em. So everything fits every screen. */
  const [unitPx, setUnitPx] = useState(16);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setUnitPx(Math.round(Math.max(9, Math.min(el.clientWidth / 80, el.clientHeight / 45)) * 10) / 10);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isBig, isActive, surfaceWin]);
  /** The other pages scroll, so there the chosen size counts. */
  const pagePx = Math.max(SIZES.s.px, unitPx * SIZES[prefs.size].scale);

  // ----- Playing -----
  const playItems = (items: CinemaPlayItem[], fromStart = false) =>
{
    if (isSurpriseRef.current) surprisedRef.current = [...surprisedRef.current, items[0].video.id].slice(-30);
    onPlay({ items, fromStart, surprise: isSurpriseRef.current ? () => surpriseRef.current() : undefined });
  };
  // The button for another pick is on the player, while this view may have changed.
  const isSurpriseRef = useRef(false);
  const surpriseRef = useRef<() => void>(() => {});
  /** Picked lately, so that "Surprise me again" gives something else. */
  const surprisedRef = useRef<string[]>([]);
  const playEpisode = (episode: CinemaEpisode, fromStart = false) =>
    playItems(showItems(episode, true), fromStart);
  const playMovie = (movie: CinemaMovie, fromStart = false) =>
    playItems([{ video: movie.video, title: movie.title, detail: movie.year ? String(movie.year) : "" }], fromStart);
  const playOther = (video: VideoFile, fromStart = false) =>
    playItems([{ video, title: video.name, detail: "" }], fromStart);
  /** The whole vacation as one timeline, starting with this one. */
  const playTrip = (trip: CinemaTrip, from: TripItem, fromStart = false) => {
    const names = new Map(trip.places.map((p) => [p.id, p.name]));
    onPlay({
      items: trip.items.map(({ video, placeId }) => ({
        video,
        title: trip.title,
        detail: [
          names.get(placeId),
          new Date(video.startTime).toLocaleDateString([], { month: "short", day: "numeric" }),
        ].filter(Boolean).join(" · "),
      })),
      fromStart,
      tripStart: Math.max(0, trip.items.indexOf(from)),
    });
  };

  const surprise = () => {
    const pickFrom = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
    const isNew = (video: VideoFile) =>
      getWatchProgress(video).status === "new" && !surprisedRef.current.includes(video.id);
    const movies = library.movies.filter((m) => isNew(m.video));
    const shows = library.shows.filter((s) => s.episodes.some((e) => getWatchProgress(e.video).status !== "watched") && !surprisedRef.current.includes(episodeToPlay(s).video.id));
    isSurpriseRef.current = true;
    const wantsShow = place.tab === "shows" || (place.tab !== "movies" && Math.random() * (movies.length + shows.length) >= movies.length);
    if (wantsShow && shows.length + library.shows.length > 0) {
      playEpisode(episodeToPlay(pickFrom(shows.length > 0 ? shows : library.shows)));
    } else if (library.movies.length > 0) {
      playMovie(pickFrom(movies.length > 0 ? movies : library.movies));
    }
    isSurpriseRef.current = false;
  };
  surpriseRef.current = surprise;

  const checkNow = async () => {
    const albums = (isAll ? sources.albums : album ? [album] : []).filter((a) => !isYouTubeAlbum(a) && a.directories?.length);
    if (albums.length === 0) return;
    // The open album first.
    albums.sort((a, b) => Number(b.id === album?.id) - Number(a.id === album?.id));
    const id = Date.now();
    setIsOptionsOpen(false);
    setIsChecking(true);
    setRescan({
      id,
      folders: albums.flatMap((a) =>
        a.directories.map((dir) => ({ album: a.name, path: normalizeContextPathForDisplay(dir) || dir })),
      ),
      isDone: false,
      added: 0,
    });
    const added = await onRescan(albums).catch((err) => {
      console.warn("Cinema re-scan failed:", err);
      return 0;
    });
    if (isAll) all.refresh();
    setRescan((prev) => (prev?.id === id ? { ...prev, isDone: true, added } : prev));
    setIsChecking(false);
  };

  // ----- Right-click menus -----
  /** Few and useful, for a TV. Everything else is behind More Options. */
  const openMenu = (
    e: React.MouseEvent,
    video: VideoFile,
    options: {
      play: () => void;
      playFromStart: () => void;
      all?: VideoFile[];
      kind: "movie" | "episode" | "show" | "trip" | "other";
      /** The episode or place, when the item is more than this one video. */
      what?: string;
      onHide?: () => void;
      onNotVacation?: () => void;
    },
  ) => {
    e.preventDefault();
    const isPhoto = isPhotoFile(video);
    const all = options.all ?? [video];
    const isWatched = all.length > 0 && all.every((v) => getWatchProgress(v).status === "watched");
    const count = all.length > 1 ? ` (${all.length})` : "";
    const { seconds, status } = getWatchProgress(video);
    const what = options.what ? `${options.what} ` : "";
    const mainActions: ContextMenuExtraAction[] = [
      {
        id: "cinema-play",
        label: isPhoto
          ? "Show"
          : seconds > 0
            ? `Resume ${what}at ${clockTime(seconds)}`
            : status === "watched"
              ? `Watch ${what}Again`
              : `Play ${what}`.trim(),
        icon: "play",
        accent: "blue",
        onClick: options.play,
      },
    ];
    if (seconds > 0 || options.kind === "show" || options.kind === "trip") {
      mainActions.push({
        id: "cinema-start",
        label: options.kind === "show" ? "Play from the First Episode" : "Play from the Beginning",
        icon: "clock",
        onClick: options.playFromStart,
      });
    }
    if (all.length > 0) {
      mainActions.push({
        id: "cinema-watched",
        label: `${isWatched ? "Mark as Unwatched" : "Mark as Watched"}${count}`,
        icon: isWatched ? "square" : "check",
        accent: isWatched ? "default" : "emerald",
        onClick: () => setWatchedByHand(all, !isWatched),
      });
    }
    if (options.onHide) {
      mainActions.push({ id: "cinema-hide", label: "Remove from Continue Watching", icon: "info", onClick: options.onHide });
    }
    const setKind = (list: VideoFile[], kind: "movie" | "other") => () => {
      setCinemaKind(list, kind);
      bumpKinds();
    };
    if (options.kind === "movie" || options.kind === "episode" || options.kind === "show") {
      mainActions.push({
        id: "cinema-not-movie",
        label:
          options.kind === "movie"
            ? "This Is Not a Movie"
            : options.kind === "show"
              ? "This Is Not a TV Show"
              : "This Is Not a TV Episode",
        icon: "info",
        dividerBefore: true,
        onClick: setKind(all, "other"),
      });
    }
    if (options.onNotVacation) {
      mainActions.push({
        id: "cinema-not-trip",
        label: "This Is Not a Vacation",
        icon: "info",
        dividerBefore: true,
        onClick: options.onNotVacation,
      });
    }
    if ((options.kind === "other" || options.kind === "episode") && !isPhoto) {
      mainActions.push({
        id: "cinema-is-movie",
        label: "This Is a Movie",
        icon: "info",
        dividerBefore: options.kind === "other",
        onClick: setKind([video], "movie"),
      });
    }
    openContextMenu(e, {
      type: "file",
      path: normalizeContextPathForDisplay(videoPath(video)),
      name: video.name,
      mediaType: isPhoto ? "photo" : "video",
      video,
      albumId: albumOf(video)?.id,
      sourceView: "cinema",
      onPlayPrimary: options.play,
      mainActions,
      menuScale: Math.max(1, pagePx / 13),
    });
  };

  // ----- Keyboard -----
  const goBack = () => {
    const { showId, tripId, search, tab } = placeRef.current;
    if (search) goTo({ search: "" });
    else if (showId || tripId) goTo(NOTHING_OPEN);
    else if (tab !== "home") goTo({ tab: "home" });
    else return false;
    rootRef.current?.focus({ preventScroll: true });
    return true;
  };
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  onKeyRef.current = (e) => {
    const root = rootRef.current;
    const target = e.target as HTMLElement | null;
    if (!root || !isActive || e.ctrlKey || e.altKey || e.metaKey) return;
    if (target && target !== surfaceWin.document.body && !root.contains(target)) return;
    // An open right-click menu takes the keys.
    if (surfaceWin.document.querySelector("[data-context-menu]")) return;
    const isTyping = target?.tagName === "INPUT";
    const isDone = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Escape" || e.key === "BrowserBack" || (e.key === "Backspace" && !isTyping)) {
      if (isOptionsOpen || isPowerOpen) {
        setIsOptionsOpen(false);
        setIsPowerOpen(false);
        isDone();
      } else if (isSearching && !placeRef.current.search) {
        setIsSearching(false);
        rootRef.current?.focus({ preventScroll: true });
        isDone();
      } else if (goBack()) isDone();
    } else if (isArrow(e.key)) {
      if (isTyping && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
      if (target?.tagName === "SELECT") return;
      isDone();
      moveFocus(root, e.key);
    } else if (e.key === "/" && !isTyping) {
      isDone();
      openSearch();
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
    surfaceWin.addEventListener("keydown", onKey, true);
    return () => surfaceWin.removeEventListener("keydown", onKey, true);
  }, [surfaceWin]);

  // ----- Cards -----
  /** Only for what is on that list now. */
  const hideAction = (kind: ContinueItem["kind"], id: string) => {
    const item = continueList.find((other) => other.kind === kind && other.id === id);
    return item && (() => {
      hideFromContinue(item);
      bumpList();
    });
  };
  const movieMenu = (e: React.MouseEvent, movie: CinemaMovie) =>
    openMenu(e, movie.video, {
      play: () => playMovie(movie, getWatchProgress(movie.video).status === "watched"),
      playFromStart: () => playMovie(movie, true),
      kind: "movie",
      onHide: hideAction("movie", movie.id),
    });
  const showMenu = (e: React.MouseEvent, show: CinemaShow) =>
    openMenu(e, episodeToPlay(show).video, {
      play: () => playEpisode(episodeToPlay(show)),
      playFromStart: () => playEpisode(show.episodes[0], true),
      all: show.episodes.map((ep) => ep.video),
      kind: "show",
      what: episodeLabel(episodeToPlay(show)),
    });
  const movieCard = (movie: CinemaMovie, isFirst = false) => {
    const progress = getWatchProgress(movie.video);
    const duration = knownDuration(movie.video, progress);
    const isWatched = progress.status === "watched";
    const play = () => playMovie(movie, isWatched);
    return (
      <Card
        key={`m:${movie.id}`}
        isFirst={isFirst}
        picture={<CinemaPicture video={movie.video} title={movie.title} posterFolders={movie.folders} className="w-full h-full" />}
        title={movie.title}
        detail={[movie.year, duration > 0 && minutesLabel(duration), movie.quality].filter(Boolean).join(" · ")}
        note={progress.seconds > 0 ? leftLabel(movie.video, progress) : undefined}
        progress={duration > 0 ? progress.seconds / duration : undefined}
        badge={newVideoIds.has(movie.video.id) ? "New" : undefined}
        isWatched={isWatched}
        action={isWatched ? "Watch again" : progress.seconds > 0 ? "Resume" : "Play"}
        onOpen={play}
        onMenu={(e) => movieMenu(e, movie)}
      />
    );
  };

  const showCard = (show: CinemaShow, isFirst = false, badge?: string) => {
    const watched = show.episodes.filter((e) => getWatchProgress(e.video).status === "watched").length;
    const newCount = show.episodes.filter((e) => newVideoIds.has(e.video.id)).length;
    const seasons = show.seasons.filter((s) => s !== SPECIALS).length;
    const total = show.episodes.length;
    return (
      <Card
        key={`s:${show.id}`}
        isFirst={isFirst}
        picture={<CinemaPicture video={show.episodes[0].video} title={show.title} posterFolders={show.folders} className="w-full h-full" />}
        title={show.title}
        detail={[
          show.year,
          seasons > 1 && `${seasons} seasons`,
          `${total} ${total === 1 ? "episode" : "episodes"}`,
        ].filter(Boolean).join(" · ")}
        note={watched > 0 && watched < total ? `${total - watched} left` : undefined}
        progress={watched > 0 && watched < total ? watched / total : undefined}
        badge={badge ?? (newCount > 0 ? `${newCount} new` : undefined)}
        isWatched={watched === total}
        action="Open"
        onOpen={() => goTo({ ...NOTHING_OPEN, tab: "shows", showId: show.id, search: "" })}
        onMenu={(e) => showMenu(e, show)}
      />
    );
  };

  const episodeCard = (episode: CinemaEpisode, options: { isFirst?: boolean; showTitle?: boolean } = {}) => {
    const progress = getWatchProgress(episode.video);
    const duration = knownDuration(episode.video, progress);
    const isWatched = progress.status === "watched";
    const play = () => playEpisode(episode, isWatched);
    const label = episodeLabel(episode);
    return (
      <Card
        key={`e:${episode.video.id}`}
        isFirst={options.isFirst}
        picture={<CinemaPicture video={episode.video} title={label} className="w-full h-full" />}
        title={options.showTitle ? episode.show.title : episode.title || label}
        detail={[
          (options.showTitle || episode.title) && label,
          options.showTitle && episode.title,
          duration > 0 && minutesLabel(duration),
        ].filter(Boolean).join(" · ")}
        note={progress.seconds > 0 ? leftLabel(episode.video, progress) : undefined}
        progress={duration > 0 ? progress.seconds / duration : undefined}
        badge={newVideoIds.has(episode.video.id) ? "New" : undefined}
        isWatched={isWatched}
        action={isWatched ? "Watch again" : progress.seconds > 0 ? "Resume" : "Play"}
        onOpen={play}
        onMenu={(e) =>
          openMenu(e, episode.video, {
            play,
            playFromStart: () => playEpisode(episode, true),
            kind: "episode",
            onHide: progress.seconds > 0 ? hideAction("show", episode.show.id) : undefined,
          })
        }
      />
    );
  };

  /** A video or photo without a show or movie; `trip` when it belongs to a vacation. */
  const otherCard = (video: VideoFile, trip?: CinemaTrip, item?: TripItem) => {
    const isPhoto = isPhotoFile(video);
    const progress = getWatchProgress(video);
    const duration = isPhoto ? 0 : knownDuration(video, progress);
    const isWatched = progress.status === "watched";
    const start = (fromStart: boolean) => (trip && item ? playTrip(trip, item, fromStart) : playOther(video, fromStart));
    const play = () => start(isWatched);
    const made = video.startTime > 0 ? new Date(video.startTime) : null;
    const name = video.name.replace(/\.[a-z0-9]{2,4}$/i, "");
    return (
      <Card
        key={`o:${video.id}`}
        picture={<CinemaPicture video={video} title={name} className="w-full h-full" />}
        title={trip && made ? made.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) : name}
        detail={[
          trip && item ? trip.places.find((p) => p.id === item.placeId)?.name : made?.toLocaleDateString(),
          trip && made?.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
          isPhoto ? "Photo" : duration > 0 && formatDuration(duration),
        ].filter(Boolean).join(" · ")}
        progress={duration > 0 ? progress.seconds / duration : undefined}
        isWatched={isWatched}
        action={isPhoto ? "Show" : isWatched ? "Watch again" : progress.seconds > 0 ? "Resume" : "Play"}
        onOpen={play}
        onMenu={(e) => openMenu(e, video, { play, playFromStart: () => start(true), kind: "other" })}
      />
    );
  };

  const tripMenu = (e: React.MouseEvent, trip: CinemaTrip) => {
    const from = getTripProgress(trip).next ?? trip.items[0];
    openMenu(e, from.video, {
      play: () => playTrip(trip, from),
      playFromStart: () => playTrip(trip, trip.items[0], true),
      all: trip.items.map((item) => item.video),
      kind: "trip",
      onHide: continueList.some((item) => item.kind === "trip" && item.id === trip.id) ? hideAction("trip", trip.id) : undefined,
      onNotVacation: () => {
        markNotVacation(trip);
        bumpList();
      },
    });
  };

  /** How long it takes to watch, photos included. */
  const durationOf = (trip: CinemaTrip): string => {
    let known = 0;
    let knownCount = 0;
    for (const { video, isPhoto } of trip.items) {
      const length = isPhoto ? 0 : knownDuration(video, getWatchProgress(video));
      if (length <= 0) continue;
      known += length;
      knownCount++;
    }
    const photosSec = (trip.items.length - trip.videoCount) * photoSec;
    if (trip.videoCount === 0) return minutesLabel(photosSec);
    if (knownCount === 0) return "";
    // Lengths that were not read yet are guessed from the others.
    const total = (known / knownCount) * trip.videoCount + photosSec;
    return `${knownCount < trip.videoCount ? "about " : ""}${minutesLabel(total)}`;
  };

  const countLabel = (trip: CinemaTrip) => {
    const photoCount = trip.items.length - trip.videoCount;
    return [
      trip.videoCount > 0 && `${trip.videoCount.toLocaleString()} ${trip.videoCount === 1 ? "video" : "videos"}`,
      photoCount > 0 && `${photoCount.toLocaleString()} ${photoCount === 1 ? "photo" : "photos"}`,
    ].filter(Boolean).join(" · ");
  };

  const tripCard = (trip: CinemaTrip, isFirst = false) => {
    const { watched, isWatched } = getTripProgress(trip);
    const cover = trip.items[Math.floor(trip.items.length / 3)].video;
    return (
      <Card
        key={`t:${trip.id}`}
        isFirst={isFirst}
        picture={<CinemaPicture video={cover} title={trip.title} className="w-full h-full" />}
        title={trip.title}
        detail={[
          datesLabel(trip),
          trip.places.length > 1 ? `${trip.places.length} places` : trip.places[0]?.name,
          countLabel(trip),
        ].filter(Boolean).join(" · ")}
        note={[durationOf(trip), watched > 0 && !isWatched && `${trip.items.length - watched} left`].filter(Boolean).join(" · ")}
        progress={watched > 0 && !isWatched ? watched / trip.items.length : undefined}
        isWatched={isWatched}
        action="Open"
        onOpen={() => goTo({ ...NOTHING_OPEN, tab: "trips", tripId: trip.id, search: "" })}
        onMenu={(e) => tripMenu(e, trip)}
      />
    );
  };

  /** What a Continue Watching item plays and says. */
  const describe = (item: ContinueItem) => {
    const { video, title, detail, folders, play } =
      item.kind === "show"
        ? {
            video: item.next.episode.video,
            title: item.next.episode.show.title,
            detail: [episodeLabel(item.next.episode), item.next.episode.title].filter(Boolean).join(" · "),
            folders: item.next.episode.show.folders,
            play: (fromStart?: boolean) => playEpisode(item.next.episode, fromStart),
          }
        : item.kind === "movie"
          ? {
              video: item.movie.video,
              title: item.movie.title,
              detail: item.movie.year ? String(item.movie.year) : "",
              folders: item.movie.folders,
              play: (fromStart?: boolean) => playMovie(item.movie, fromStart),
            }
          : {
              video: item.next.video,
              title: item.trip.title,
              detail: item.trip.places.find((p) => p.id === item.next.placeId)?.name ?? "",
              folders: undefined,
              play: (fromStart?: boolean) => playTrip(item.trip, item.next, fromStart),
            };
    const progress = getWatchProgress(video);
    return {
      video,
      progress,
      duration: knownDuration(video, progress),
      title,
      detail,
      folders,
      action: progress.seconds > 0 ? "Resume" : item.kind === "movie" ? "Play" : "Play next",
      play: () => play(),
      playFromStart: () => play(true),
      hide: () => {
        hideFromContinue(item);
        bumpList();
      },
    };
  };

  const continueMenu = (e: React.MouseEvent, item: ContinueItem) => {
    if (item.kind === "trip") {
      tripMenu(e, item.trip);
      return;
    }
    const d = describe(item);
    openMenu(e, d.video, {
      play: d.play,
      playFromStart: d.playFromStart,
      onHide: d.hide,
      kind: item.kind === "show" ? "episode" : "movie",
    });
  };

  // ----- Screens -----
  const dismissButton = (all: VideoFile[]) => (
    <button
      type="button"
      data-nav
      onClick={() => {
        dismissArrivals(albumId, all);
        bumpList();
      }}
      className={`${QUIET} text-[0.85em]`}
      title="Take these off the list of new ones. They stay in the album."
    >
      <Check className={ICON} /> Got it
    </button>
  );

  const byWatched = (video: VideoFile) => getWatchProgress(video).lastWatchedMs;
  const showWatchedMs = (show: CinemaShow) => show.episodes.reduce((max, e) => Math.max(max, byWatched(e.video)), 0);

  const isHidden = (video: VideoFile) => prefs.hideWatched && getWatchProgress(video).status === "watched";
  const hideWatchedButton = (
    <button
      type="button"
      data-nav
      data-cinema-hide-watched
      aria-pressed={prefs.hideWatched}
      onClick={() => changePrefs({ hideWatched: !prefs.hideWatched })}
      className={prefs.hideWatched ? PRIMARY : QUIET}
      title={prefs.hideWatched ? "Show what you have watched too" : "Leave out what you have watched"}
    >
      {prefs.hideWatched ? <Eye className={ICON} /> : <EyeOff className={ICON} />}
      {prefs.hideWatched ? "Show watched" : "Hide watched"}
    </button>
  );
  const loadAllButton = (
    <button type="button" data-nav onClick={() => changePrefs({ loadEntireAlbum: true })} className={PRIMARY}>
      <Library className={ICON} /> Include All Albums
    </button>
  );

  const homeCard = (
    key: string,
    video: VideoFile,
    rest: Pick<HomeCard, "title" | "detail" | "onOpen" | "onMenu"> & { folders?: string[]; badge?: string; isWatched?: boolean },
  ): HomeCard => {
    const { folders, ...card } = rest;
    return { key, ...card, picture: { video, folders } };
  };
  const homeShow = (show: CinemaShow): HomeCard => {
    const newCount = show.episodes.filter((e) => newVideoIds.has(e.video.id)).length;
    const seasons = show.seasons.filter((season) => season !== SPECIALS).length;
    const total = show.episodes.length;
    return homeCard(`s:${show.id}`, show.episodes[0].video, {
      title: show.title,
      detail: [seasons > 1 && `${seasons} seasons`, `${total} ${total === 1 ? "episode" : "episodes"}`].filter(Boolean).join(" · "),
      folders: show.folders,
      badge: newCount > 0 ? `${newCount} NEW` : undefined,
      isWatched: show.episodes.every((e) => getWatchProgress(e.video).status === "watched"),
      onOpen: () => goTo({ ...NOTHING_OPEN, tab: "shows", showId: show.id, search: "" }),
      onMenu: (e) => showMenu(e, show),
    });
  };
  const homeMovie = (movie: CinemaMovie): HomeCard =>
    homeCard(`m:${movie.id}`, movie.video, {
      title: movie.title,
      detail: [movie.year, "Movie"].filter(Boolean).join(" · "),
      folders: movie.folders,
      badge: newVideoIds.has(movie.video.id) ? "NEW" : undefined,
      isWatched: getWatchProgress(movie.video).status === "watched",
      onOpen: () => playMovie(movie, getWatchProgress(movie.video).status === "watched"),
      onMenu: (e) => movieMenu(e, movie),
    });
  const homeTrip = (trip: CinemaTrip): HomeCard =>
    homeCard(`t:${trip.id}`, trip.items[Math.floor(trip.items.length / 3)].video, {
      title: trip.title,
      detail: [datesLabel(trip), durationOf(trip)].filter(Boolean).join(" · "),
      isWatched: getTripProgress(trip).isWatched,
      onOpen: () => goTo({ ...NOTHING_OPEN, tab: "trips", tripId: trip.id, search: "" }),
      onMenu: (e) => tripMenu(e, trip),
    });
  const homeContinue = (item: ContinueItem): HomeCard => {
    const d = describe(item);
    return {
      key: `c:${item.kind}:${item.id}`,
      title: d.title,
      detail: [
        item.kind === "movie" && d.progress.seconds > 0 ? "" : d.detail.split(" · ")[0],
        d.progress.seconds > 0 ? leftLabel(d.video, d.progress) : item.kind === "show" ? "Next episode" : "Up next",
      ].filter(Boolean).join(" · "),
      picture: {
        video: d.video,
        folders: d.progress.seconds > 0 ? undefined : d.folders,
        atSeconds: d.progress.seconds || undefined,
      },
      progress: d.duration > 0 ? d.progress.seconds / d.duration : undefined,
      onOpen: d.play,
      onMenu: (e) => continueMenu(e, item),
    };
  };

  const homeScreen = () => {
    const newest = <T extends { addedMs: number }>(list: T[]) => [...list].sort((a, b) => b.addedMs - a.addedMs);
    const unwatched = library.movies.filter((m) => getWatchProgress(m.video).status === "new");
    const movies = newest(unwatched.length > 0 ? unwatched : library.movies.filter((m) => !isHidden(m.video)));
    const shows = library.shows
      .filter((s) => s.episodes.some((e) => !isHidden(e.video)))
      .map((show) => ({ show, watchedMs: showWatchedMs(show) }))
      .sort((a, b) => b.watchedMs - a.watchedMs || b.show.addedMs - a.show.addedMs)
      .map(({ show }) => show);
    const shownTrips = trips.filter((trip) => !prefs.hideWatched || !getTripProgress(trip).isWatched);
    const others = otherFiles.filter((video) => !isPhotoFile(video) && !isHidden(video));

    // What just arrived comes first, and then shows and movies in turn.
    const shelfCards: HomeCard[] = [];
    const isPlaced = new Set<string>();
    const addCard = (card: HomeCard) => {
      if (isPlaced.has(card.key)) return;
      isPlaced.add(card.key);
      shelfCards.push(card);
    };
    arrivals.shows.forEach(({ show }) => addCard(homeShow(show)));
    arrivals.movies.forEach(({ movie }) => addCard(homeMovie(movie)));
    for (let i = 0; i < Math.max(shows.length, movies.length) && shelfCards.length < 40; i++) {
      if (shows[i]) addCard(homeShow(shows[i]));
      if (movies[i]) addCard(homeMovie(movies[i]));
    }
    let shelfTitle = "POPULAR TV & MOVIES";
    if (shelfCards.length === 0 && shownTrips.length > 0) {
      shelfTitle = "YOUR VACATIONS";
      shownTrips.slice(0, 40).forEach((trip) => addCard(homeTrip(trip)));
    } else if (shelfCards.length === 0) {
      shelfTitle = othersLabel.toUpperCase();
      others.slice(0, 40).forEach((video) =>
        addCard(
          homeCard(`o:${video.id}`, video, {
            title: video.name.replace(/\.[a-z0-9]{2,4}$/i, ""),
            detail: video.startTime > 0 ? new Date(video.startTime).toLocaleDateString() : "",
            isWatched: getWatchProgress(video).status === "watched",
            onOpen: () => playOther(video, getWatchProgress(video).status === "watched"),
            onMenu: (e) =>
              openMenu(e, video, { play: () => playOther(video), playFromStart: () => playOther(video, true), kind: "other" }),
          }),
        ),
      );
    }

    const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
    const episodeCount = library.shows.reduce((sum, show) => sum + show.episodes.length, 0);
    const open = (tab: Tab) => () => goTo({ ...NOTHING_OPEN, tab, search: "" });
    const coverShow = shows[0] ?? library.shows[0];
    const coverMovie = movies[0] ?? library.movies[0];
    const coverTrip = trips[0];
    const categories: HomeCategory[] = [
      {
        tab: "shows",
        title: "TV SHOWS",
        count: `${plural(library.shows.length, "SHOW", "SHOWS")} · ${plural(episodeCount, "EPISODE", "EPISODES")}`,
        newCount: arrivals.shows.length,
        picture: coverShow ? { video: coverShow.episodes[0].video, folders: coverShow.folders } : null,
        onOpen: open("shows"),
      },
      {
        tab: "movies",
        title: "MOVIES",
        count: plural(library.movies.length, "MOVIE", "MOVIES"),
        newCount: arrivals.movies.length,
        picture: coverMovie ? { video: coverMovie.video, folders: coverMovie.folders } : null,
        onOpen: open("movies"),
      },
      {
        tab: "trips",
        title: "VACATIONS",
        count: foundTrips ? plural(trips.length, "TRIP", "TRIPS") : "LOOKING…",
        picture: coverTrip ? { video: coverTrip.items[Math.floor(coverTrip.items.length / 3)].video } : null,
        onOpen: open("trips"),
      },
      {
        tab: "others",
        title: showPhotos ? "OTHER MEDIA" : "OTHER VIDEOS",
        count: showPhotos ? plural(otherFiles.length, "FILE", "FILES") : plural(otherFiles.length, "CLIP", "CLIPS"),
        picture: others[0] ? { video: others[0] } : null,
        onOpen: open("others"),
      },
    ];

    const first = continueList[0];
    const d = first && describe(first);
    const resume: HomeResume | null = d
      ? {
          ...homeContinue(first),
          label: d.progress.seconds > 0 ? "RESUME WATCHING" : "UP NEXT",
          detail: [
            first.kind === "show"
              ? first.next.episode.season !== SPECIALS && first.next.episode.episode !== null
                ? `${seasonLabel(first.next.episode.season)}, Ep ${first.next.episode.episode}`
                : episodeLabel(first.next.episode)
              : d.detail,
            d.progress.seconds > 0 && leftLabel(d.video, d.progress),
          ].filter(Boolean).join(" · "),
          button: d.progress.seconds > 0 ? `RESUME AT ${clockTime(d.progress.seconds)}` : "PLAY",
          onFromStart: d.progress.seconds > 0 ? d.playFromStart : undefined,
          more:
            first.kind === "show"
              ? { label: "All Episodes", onOpen: () => goTo({ ...NOTHING_OPEN, tab: "shows", showId: first.id }) }
              : first.kind === "trip"
                ? { label: "Whole Vacation", onOpen: () => goTo({ ...NOTHING_OPEN, tab: "trips", tripId: first.id }) }
                : undefined,
        }
      : null;
    const newVideos = [
      ...arrivals.shows.flatMap((s) => s.episodes.map((e) => e.video)),
      ...arrivals.movies.map((m) => m.movie.video),
    ];
    return (
      <CinemaHome
        categories={categories}
        resume={resume}
        continueCards={continueList.slice(1, 31).map(homeContinue)}
        shelf={
          shelfCards.length > 0
            ? {
                title: shelfTitle,
                cards: shelfCards,
                extra: (
                  <>
                    {newVideos.length > 0 && dismissButton(newVideos)}
                    <span className="text-[0.85em]">{hideWatchedButton}</span>
                  </>
                ),
              }
            : null
        }
      >
        {shelfCards.length === 0 ? (
          <Empty title={!album && !isAll ? "No album is open" : "Nothing to show here yet"}>
            {!album && !isAll
              ? "Include all albums to see everything you have, or open one album to see only that one here."
              : "Add folders with TV shows, movies or your own videos to this album, and they appear here."}
            {!isAlbumOnly && !isAll && <span className="block pt-[1.2em]">{loadAllButton}</span>}
            {prefs.hideWatched && <span className="block pt-[1.2em]">{hideWatchedButton}</span>}
          </Empty>
        ) : undefined}
      </CinemaHome>
    );
  };

  const sortSelect = (value: CinemaSort, onChange: (sort: CinemaSort) => void, hasYear: boolean) => (
    <label className="inline-flex items-center gap-[0.5em] text-zinc-400">
      Sort by
      <select
        data-nav
        value={value}
        onChange={(e) => onChange(e.target.value as CinemaSort)}
        className={`h-[2.4em] px-[0.8em] rounded-full bg-zinc-800 border border-zinc-700 text-zinc-100 cursor-pointer ${FOCUS}`}
      >
        <option value="title">Name</option>
        <option value="added">Newest file</option>
        <option value="watched">Last watched</option>
        {hasYear && <option value="year">Year</option>}
      </select>
    </label>
  );
  const showsScreen = () => {
    const list = library.shows
      .filter((s) => !prefs.hideWatched || s.episodes.some((e) => getWatchProgress(e.video).status !== "watched"))
      .sort((a, b) =>
        prefs.showSort === "added"
          ? b.addedMs - a.addedMs
          : prefs.showSort === "watched"
            ? showWatchedMs(b) - showWatchedMs(a) || compareTitles(a.title, b.title)
            : compareTitles(a.title, b.title),
      );
    return (
      <div className="flex flex-col gap-[1.2em]">
        <div className="flex flex-wrap items-center gap-[0.8em]">
          <h2 className="text-[1.6em] font-bold text-white mr-auto">TV Shows</h2>
          {hideWatchedButton}
          {sortSelect(prefs.showSort === "year" ? "title" : prefs.showSort, (showSort) => changePrefs({ showSort }), false)}
        </div>
        {list.length === 0 ? (
          <Empty title={library.shows.length > 0 ? "You have watched every show" : "No TV shows found"}>
            Shows are found by names such as &quot;Show Name S01E02&quot; or folders such as &quot;Show Name\Season 1&quot;.
          </Empty>
        ) : (
          <PagedGrid key={`shows-${prefs.showSort}`} items={list} render={(show, i) => showCard(show, i === 0)} />
        )}
      </div>
    );
  };

  const moviesScreen = () => {
    const list = library.movies
      .filter((m) => !prefs.hideWatched || getWatchProgress(m.video).status !== "watched")
      .sort((a, b) =>
        prefs.movieSort === "added"
          ? b.addedMs - a.addedMs
          : prefs.movieSort === "watched"
            ? byWatched(b.video) - byWatched(a.video) || compareTitles(a.title, b.title)
            : prefs.movieSort === "year"
              ? (b.year ?? 0) - (a.year ?? 0) || compareTitles(a.title, b.title)
              : compareTitles(a.title, b.title),
      );
    return (
      <div className="flex flex-col gap-[1.2em]">
        <div className="flex flex-wrap items-center gap-[0.8em]">
          <h2 className="text-[1.6em] font-bold text-white mr-auto">Movies</h2>
          {hideWatchedButton}
          {sortSelect(prefs.movieSort, (movieSort) => changePrefs({ movieSort }), true)}
        </div>
        {list.length === 0 ? (
          <Empty title={library.movies.length > 0 ? "You have watched every movie" : "No movies found"}>
            Movies are found by names such as &quot;Movie Name (2010)&quot;, or by being in a folder named Movies. For
            anything else, right-click it under Other Videos and pick &quot;This Is a Movie&quot;.
          </Empty>
        ) : (
          <PagedGrid key={`movies-${prefs.movieSort}`} items={list} render={(movie, i) => movieCard(movie, i === 0)} />
        )}
      </div>
    );
  };

  const showScreen = (show: CinemaShow) => {
    const next = nextUp(show);
    const start = episodeToPlay(show);
    const startProgress = getWatchProgress(start.video);
    const season = place.season !== null && show.seasons.includes(place.season) ? place.season : start.season;
    const episodes = show.episodes.filter((e) => e.season === season);
    const shown = episodes.filter((e) => !isHidden(e.video));
    const watched = show.episodes.filter((e) => getWatchProgress(e.video).status === "watched").length;
    const isSeasonWatched = episodes.every((e) => getWatchProgress(e.video).status === "watched");
    return (
      <div className="flex flex-col gap-[1.4em]" data-cinema-show>
        <div className="flex gap-[1.6em] items-end flex-wrap">
          <CinemaPicture
            video={show.episodes[0].video}
            title={show.title}
            posterFolders={show.folders}
            className="w-[24em] max-w-full aspect-video rounded-[1em] border border-zinc-800"
          />
          <div className="flex flex-col gap-[0.6em] min-w-[18em] flex-1">
            <h2 className="text-[2.3em] leading-tight font-bold text-white">{show.title}</h2>
            <div className="text-zinc-300">
              {[
                show.year,
                `${show.episodes.length} ${show.episodes.length === 1 ? "episode" : "episodes"}`,
                watched > 0 && `${watched} watched`,
              ].filter(Boolean).join(" · ")}
            </div>
            <div className="flex flex-wrap gap-[0.7em]">
              <button type="button" data-nav data-nav-first onClick={() => playEpisode(start)} className={`${PRIMARY} text-[1.15em]`}>
                <Play className={`${ICON} fill-current`} />
                {startProgress.seconds > 0 ? "Resume" : next ? "Play next:" : "Play"} {episodeLabel(start)}
              </button>
              <button
                type="button"
                data-nav
                onClick={() => setWatchedByHand(episodes.map((e) => e.video), !isSeasonWatched)}
                className={`${QUIET} text-[1.15em]`}
              >
                <Check className={ICON} />
                {isSeasonWatched ? "Mark" : "Mark all of"} {seasonLabel(season)} as {isSeasonWatched ? "unwatched" : "watched"}
              </button>
              <span className="text-[1.15em]">{hideWatchedButton}</span>
            </div>
          </div>
        </div>
        {show.seasons.length > 1 && (
          <div data-nav-row className="flex flex-wrap gap-[0.6em]">
            {show.seasons.map((s) => (
              <button
                key={s}
                type="button"
                data-nav
                onClick={() => goTo({ season: s, scrollTop: scrollRef.current?.scrollTop ?? 0 })}
                className={s === season ? PRIMARY : QUIET}
              >
                {seasonLabel(s)}
              </button>
            ))}
          </div>
        )}
        {shown.length === 0 ? (
          <Empty title={`You have watched all of ${seasonLabel(season)}`}>Watched episodes are hidden.</Empty>
        ) : (
          <PagedGrid key={`${show.id}-${season}`} items={shown} render={(episode) => episodeCard(episode)} />
        )}
      </div>
    );
  };

  const tripsScreen = () => {
    const list = trips.filter((trip) => !prefs.hideWatched || !getTripProgress(trip).isWatched);
    return (
      <div className="flex flex-col gap-[1.2em]">
        <div className="flex flex-wrap items-center gap-[0.8em]">
          <h2 className="text-[1.6em] font-bold text-white mr-auto">Vacations</h2>
          {!isAlbumOnly && !isAll && trips.length > 0 && loadAllButton}
          {hideWatchedButton}
        </div>
        {list.length > 0 ? (
          <PagedGrid items={list} render={(trip, i) => tripCard(trip, i === 0)} />
        ) : foundTrips === null ? (
          <Empty title="Looking for vacations…" />
        ) : trips.length > 0 ? (
          <Empty title="You have watched every vacation" />
        ) : (
          <Empty title="No vacations found yet">
            A vacation is a group of videos made far from home, found by the GPS position in the files.
            {!isAlbumOnly && !isAll && <span className="block pt-[1.2em]">{loadAllButton}</span>}
          </Empty>
        )}
      </div>
    );
  };

  const tripScreen = (trip: CinemaTrip) => {
    const { watched, isWatched, next } = getTripProgress(trip);
    const from = next ?? trip.items[0];
    const { seconds } = getWatchProgress(from.video);
    const placeId = trip.places.some((p) => p.id === place.tripPlace) ? place.tripPlace : null;
    const items = trip.items.filter((item) => placeId === null || item.placeId === placeId);
    const shown = items.filter((item) => !isHidden(item.video));
    const itemVideos = items.map((item) => item.video);
    const duration = durationOf(trip);
    const isPlaceWatched = itemVideos.every((video) => getWatchProgress(video).status === "watched");
    const placeName = trip.places.find((p) => p.id === placeId)?.name;
    const pill = (id: string | null, label: string) => (
      <button
        key={id ?? "all"}
        type="button"
        data-nav
        onClick={() => goTo({ tripPlace: id, scrollTop: scrollRef.current?.scrollTop ?? 0 })}
        className={id === placeId ? PRIMARY : QUIET}
      >
        {label}
      </button>
    );
    return (
      <div className="flex flex-col gap-[1.4em]" data-cinema-trip>
        <div className="flex gap-[1.6em] items-end flex-wrap">
          <CinemaPicture
            video={trip.items[Math.floor(trip.items.length / 3)].video}
            title={trip.title}
            className="w-[24em] max-w-full aspect-video rounded-[1em] border border-zinc-800"
          />
          <div className="flex flex-col gap-[0.6em] min-w-[18em] flex-1">
            <h2 className="text-[2.3em] leading-tight font-bold text-white">{trip.title}</h2>
            <div className="text-zinc-300">
              {[datesLabel(trip), countLabel(trip), watched > 0 && `${watched} watched`].filter(Boolean).join(" · ")}
            </div>
            <div className="flex flex-wrap items-start gap-[0.7em]">
              <div className="flex flex-col items-center gap-[0.35em]">
                <button type="button" data-nav data-nav-first onClick={() => playTrip(trip, from, isWatched)} className={`${PRIMARY} text-[1.15em]`}>
                  <Play className={`${ICON} fill-current`} />
                  {seconds > 0 ? `Resume at ${clockTime(seconds)}` : next ? "Go on watching" : isWatched ? "Watch it again" : "Play the whole vacation"}
                </button>
                {duration && <span className="text-zinc-300 tabular-nums">Whole vacation: {duration}</span>}
              </div>
              {(next || seconds > 0) && (
                <button type="button" data-nav onClick={() => playTrip(trip, trip.items[0], true)} className={`${QUIET} text-[1.15em]`}>
                  <RotateCcw className={ICON} /> Start from Beginning
                </button>
              )}
              {placeName && (
                <button type="button" data-nav onClick={() => playTrip(trip, items[0], isPlaceWatched)} className={`${QUIET} text-[1.15em]`}>
                  <Play className={ICON} /> Play from {placeName}
                </button>
              )}
              {itemVideos.length > 0 && (
                <button
                  type="button"
                  data-nav
                  onClick={() => setWatchedByHand(itemVideos, !isPlaceWatched)}
                  className={`${QUIET} text-[1.15em]`}
                >
                  <Check className={ICON} /> Mark {placeName ?? "all"} as {isPlaceWatched ? "unwatched" : "watched"}
                </button>
              )}
              <span className="text-[1.15em]">{hideWatchedButton}</span>
            </div>
          </div>
        </div>
        {trip.places.length > 1 && (
          <div data-nav-row className="flex flex-wrap gap-[0.6em]">
            {pill(null, "Everywhere")}
            {trip.places.map((p) => pill(p.id, p.name))}
          </div>
        )}
        {shown.length === 0 ? (
          <Empty title="You have watched all of it">Watched videos are hidden.</Empty>
        ) : (
          <PagedGrid key={`${trip.id}-${placeId}`} items={shown} render={(item) => otherCard(item.video, trip, item)} />
        )}
      </div>
    );
  };

  const othersScreen = () => {
    const list = otherFiles.filter((video) => !isHidden(video));
    return (
      <div className="flex flex-col gap-[1.2em]">
        <div className="flex flex-wrap items-center gap-[0.8em]">
          <div className="mr-auto">
            <h2 className="text-[1.6em] font-bold text-white">{othersLabel}</h2>
            <p className="text-zinc-400">
              Everything in this album that isn&apos;t a TV episode, a movie or a vacation. Right-click a video to list it as a movie.
            </p>
          </div>
          {hideWatchedButton}
        </div>
        {list.length === 0 ? (
          <Empty title={otherFiles.length > 0 ? "You have watched all of them" : "Nothing else in this album"} />
        ) : (
          <PagedGrid items={list} render={(video) => otherCard(video)} />
        )}
      </div>
    );
  };

  const searchScreen = (query: string) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (text: string) => {
      const lower = text.toLowerCase();
      return words.every((word) => lower.includes(word));
    };
    const shows = library.shows.filter((s) => matches(`${s.title} ${s.year ?? ""}`));
    const movies = library.movies.filter((m) => matches(`${m.title} ${m.year ?? ""} ${m.video.name}`));
    const episodes: CinemaEpisode[] = [];
    for (const show of library.shows) {
      for (const e of show.episodes) {
        if (episodes.length < 60 && e.title && !matches(show.title) && matches(`${show.title} ${episodeLabel(e)} ${e.title}`)) {
          episodes.push(e);
        }
      }
    }
    const others: VideoFile[] = [];
    const foundVacations = trips.filter((trip) => matches(`${trip.title} ${trip.places.map((p) => p.name).join(" ")}`));
    for (const video of showPhotos ? [...library.others, ...library.photos] : library.others) {
      if (others.length >= 60) break;
      if (matches(video.name)) others.push(video);
    }
    if (shows.length + movies.length + episodes.length + foundVacations.length + others.length === 0) {
      return <Empty title={`Nothing found for "${query}"`} />;
    }
    return (
      <div className="flex flex-col gap-[1.6em]">
        {shows.length > 0 && <Shelf title="TV Shows">{shows.map((s, i) => showCard(s, i === 0))}</Shelf>}
        {movies.length > 0 && <Shelf title="Movies">{movies.map((m, i) => movieCard(m, i === 0 && shows.length === 0))}</Shelf>}
        {episodes.length > 0 && <Shelf title="Episodes">{episodes.map((e) => episodeCard(e, { showTitle: true }))}</Shelf>}
        {foundVacations.length > 0 && <Shelf title="Vacations">{foundVacations.map((trip) => tripCard(trip))}</Shelf>}
        {others.length > 0 && <Shelf title={othersLabel}>{others.map((video) => otherCard(video))}</Shelf>}
      </div>
    );
  };

  const othersLabel = showPhotos ? "Other Videos and Photos" : "Other Videos";
  const tabButton = (tab: Tab, label: string, icon: React.ReactNode, count: number | null, newCount = 0) => {
    const isCurrent = place.tab === tab && !place.search;
    return (
      <button
        type="button"
        data-nav
        data-cinema-tab={tab}
        aria-current={isCurrent || undefined}
        onClick={() => goTo({ ...NOTHING_OPEN, tab, search: "" })}
        className={`${PILL} text-[1.05em] ${isCurrent ? "bg-white text-zinc-950" : "text-zinc-300 hover:text-white hover:bg-zinc-800"}`}
      >
        {icon}
        {label}
        {count !== null && <span className={`text-[0.8em] tabular-nums ${isCurrent ? "text-zinc-600" : "text-zinc-500"}`}>{count.toLocaleString()}</span>}
        {newCount > 0 && (
          <span className="px-[0.5em] rounded-full bg-emerald-500 text-black text-[0.75em] font-bold">{newCount} new</span>
        )}
      </button>
    );
  };

  const optionRow = (label: string, hint: string, isOn: boolean, onToggle: () => void) => (
    <button
      type="button"
      data-nav
      role="switch"
      aria-checked={isOn}
      onClick={onToggle}
      className={`flex items-center gap-[1em] w-full text-left rounded-[0.6em] p-[0.6em] hover:bg-zinc-800 cursor-pointer ${FOCUS}`}
    >
      <span className="flex-1">
        <span className="block font-semibold text-zinc-100">{label}</span>
        <span className="block text-[0.85em] text-zinc-400">{hint}</span>
      </span>
      <span className={`w-[2.8em] h-[1.5em] rounded-full p-[0.2em] transition-colors ${isOn ? "bg-blue-600" : "bg-zinc-700"}`}>
        <span className={`block w-[1.1em] h-[1.1em] rounded-full bg-white transition-transform ${isOn ? "translate-x-[1.3em]" : ""}`} />
      </span>
    </button>
  );

  const isHome = place.tab === "home" && !openShow && !openTrip && !place.search.trim();
  const isHomeShown = isHome && loaded !== null && !isLoadingAll;
  const content = (
    <div
      ref={rootRef}
      tabIndex={-1}
      data-cinema
      style={{
        fontSize: `${unitPx}px`,
        background:
          "radial-gradient(ellipse at 0% 0%, rgba(20,83,45,0.5), transparent 42%), radial-gradient(ellipse at 100% 100%, rgba(59,7,100,0.45), transparent 48%), #07090f",
      }}
      className={`flex flex-col min-h-0 overflow-hidden text-zinc-100 select-none outline-none ${
        isBig && isActive ? "fixed inset-0 z-[66]" : "relative flex-1 h-full"
      }`}
    >
      <header className="relative z-20 shrink-0 flex items-center gap-[0.7em] px-[2em] pt-[1em] pb-[0.7em]">
        <button
          type="button"
          onClick={() => goTo({ ...NOTHING_OPEN, tab: "home", search: "" })}
          title="Home"
          className="mr-auto min-w-0 flex items-center gap-[0.9em] cursor-pointer"
        >
          <span className="text-[2em] leading-none font-extrabold text-white whitespace-nowrap">StitchDVR</span>
          <span
            className="px-[0.9em] py-[0.3em] rounded-full font-extrabold whitespace-nowrap"
            style={{ backgroundColor: "#4ade80", color: "#052e16", boxShadow: "0 0 1em rgba(74,222,128,0.5)" }}
          >
            {isAlbumOnly ? "ALBUM CINEMA" : "CINEMA MODE"}
          </span>
          {!isAll && album && (
            <span className="min-w-0 truncate font-semibold text-zinc-300" title={album.name}>
              {album.name}
            </span>
          )}
        </button>
        <div data-nav-row className="shrink-0 flex items-center gap-[0.7em]">
          {!isAlbumOnly && !isAll && (
            <button
              type="button"
              data-nav
              onClick={() => changePrefs({ loadEntireAlbum: true })}
              className={HEADER_BUTTON}
              title="Show everything in all your albums. Turn it off again in Settings."
            >
              <Library className="w-[1.3em] h-[1.3em]" /> ALL ALBUMS
            </button>
          )}
          {library.shows.length + library.movies.length > 1 && !isSearching && !place.search && (
            <button type="button" data-nav onClick={surprise} className={HEADER_BUTTON} title="Plays something you haven't watched yet">
              <Dices className="w-[1.3em] h-[1.3em]" /> SURPRISE ME
            </button>
          )}
          {isSearching || place.search ? (
            <div className="relative">
              <Search className={`${ICON} absolute left-[0.8em] top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none`} />
              <input
                ref={searchRef}
                type="text"
                data-nav
                data-cinema-search
                value={place.search}
                onChange={(e) => goTo({ search: e.target.value })}
                onBlur={() => !placeRef.current.search && setIsSearching(false)}
                placeholder="Search"
                className={`w-[18em] h-[2.7em] pl-[2.5em] pr-[2.4em] rounded-[0.6em] bg-zinc-900 border border-zinc-500 font-bold text-white placeholder:text-zinc-400 ${NAV_FOCUS}`}
              />
              {place.search && (
                <span className="absolute right-[0.5em] inset-y-0 flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      goTo({ search: "" });
                      setIsSearching(false);
                    }}
                    title="Clear search"
                    className="p-[0.3em] text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-[1.3em] h-[1.3em]" />
                  </button>
                </span>
              )}
            </div>
          ) : (
            <button type="button" data-nav onClick={openSearch} className={HEADER_BUTTON}>
              <Search className="w-[1.3em] h-[1.3em]" /> SEARCH
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              data-nav
              onClick={() => {
                setIsPowerOpen(false);
                setIsOptionsOpen((open) => !open);
              }}
              aria-expanded={isOptionsOpen}
              className={HEADER_BUTTON}
            >
              <Settings className="w-[1.3em] h-[1.3em]" /> SETTINGS
            </button>
            {isOptionsOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setIsOptionsOpen(false)} />
                <div className="absolute right-0 top-full mt-[0.5em] z-50 w-[28em] max-h-[36em] overflow-y-auto rounded-[1em] border border-zinc-700 bg-zinc-900 shadow-2xl p-[0.7em]">
                  <div className="flex items-center gap-[0.4em] p-[0.6em]">
                    <span className="mr-auto font-semibold">Size</span>
                    {(Object.keys(SIZES) as CinemaPrefs["size"][]).map((size) => (
                      <button
                        key={size}
                        type="button"
                        data-nav
                        onClick={() => changePrefs({ size })}
                        className={`${size === prefs.size ? PRIMARY : QUIET} text-[0.9em]`}
                      >
                        {SIZES[size].label}
                      </button>
                    ))}
                  </div>
                  {surfaceWin === window &&
                    optionRow("Full screen", "Cinema fills the whole screen.", isBig, () => void toggleBig())}
                  {optionRow("Hide watched", "Leaves out what you have watched.", prefs.hideWatched, () =>
                    changePrefs({ hideWatched: !prefs.hideWatched }),
                  )}
                  {optionRow("Play in full screen", "Starting something here fills the whole screen.", prefs.playFullScreen, () =>
                    changePrefs({ playFullScreen: !prefs.playFullScreen }),
                  )}
                  {optionRow("Play the next episode", "Goes on by itself when an episode ends.", prefs.playNextEpisode, () =>
                    changePrefs({ playNextEpisode: !prefs.playNextEpisode }),
                  )}
                  {!isAlbumOnly && optionRow(
                    "Include All Albums",
                    "Everything in all your albums, with the places the map already knows. Off: only the open album.",
                    prefs.loadEntireAlbum,
                    () => changePrefs({ loadEntireAlbum: !prefs.loadEntireAlbum }),
                  )}
                    <div>
                      {/* One of the two stays on. */}
                      {optionRow("Videos", "Your own videos, next to the shows and movies.", prefs.loadVideos, () =>
                        changePrefs(prefs.loadVideos ? { loadVideos: false, loadPhotos: true } : { loadVideos: true }),
                      )}
                      {optionRow("Photos", "Shown between the videos of a vacation.", prefs.loadPhotos, () =>
                        changePrefs(prefs.loadPhotos ? { loadPhotos: false, loadVideos: true } : { loadPhotos: true }),
                      )}
                    </div>
                  {startsWithWindows !== null &&
                    optionRow("Start with Windows", "Comes back to exactly where you were.", startsWithWindows, () => {
                      setStartsWithWindowsState(!startsWithWindows);
                      setStartsWithWindows(!startsWithWindows).catch(() => setStartsWithWindowsState(startsWithWindows));
                    })}
                  <button
                    type="button"
                    data-nav
                    disabled={isChecking}
                    onClick={() => void checkNow()}
                    className={`flex items-center gap-[0.7em] w-full text-left rounded-[0.6em] p-[0.6em] hover:bg-zinc-800 cursor-pointer ${FOCUS}`}
                  >
                    <RefreshCw className={`${ICON} ${isChecking ? "animate-spin" : ""}`} />
                    <span className="font-semibold">{isAll ? "Re-scan folders" : "Re-scan folder"}</span>
                  </button>
                </div>
              </>
            )}
          </div>
          {!isBig && (
            <button type="button" data-nav data-cinema-big onClick={() => void toggleBig()} className={HEADER_BUTTON} title="Full screen">
              <Maximize className="w-[1.3em] h-[1.3em]" />
            </button>
          )}
          <PowerMenu
            isOpen={isPowerOpen}
            onToggle={(isOpen) => {
              setIsOptionsOpen(false);
              setIsPowerOpen(isOpen);
            }}
            onExitCinema={() => void exitCinema()}
          />
          <Clock />
        </div>
      </header>

      {!isHome && (
        <nav data-nav-row className="shrink-0 flex flex-wrap items-center gap-[0.4em] px-[2em] pb-[0.7em]">
          {tabButton("home", "Home", <Home className={ICON} />, null, arrivals.shows.length + arrivals.movies.length)}
          {tabButton("shows", "TV Shows", <Tv className={ICON} />, library.shows.length, arrivals.shows.length)}
          {tabButton("movies", "Movies", <Film className={ICON} />, library.movies.length, arrivals.movies.length)}
          {tabButton("trips", "Vacations", <Palmtree className={ICON} />, foundTrips ? trips.length : null)}
          {tabButton("others", othersLabel, <Clapperboard className={ICON} />, otherFiles.length)}
        </nav>
      )}

      {(announced || busyCount > 0) && (
        <div className="shrink-0 flex flex-wrap items-center gap-[1em] px-[1.4em] py-[0.6em] bg-emerald-950/70 border-b border-emerald-700/60 text-emerald-100" data-cinema-news>
          <Sparkles className={`${ICON} text-emerald-300`} />
          {announced ? (
            <>
              <span className="font-semibold">{announced.text}</span>
              <button type="button" data-nav onClick={announced.play} className={`${PRIMARY} text-[0.9em]`}>
                <Play className={`${ICON} fill-current`} /> Play
              </button>
              <button type="button" onClick={() => setAnnounced(null)} title="Close" className="ml-auto p-[0.3em] hover:text-white cursor-pointer">
                <X className={ICON} />
              </button>
            </>
          ) : (
            <span>
              {busyCount === 1 ? "A new file is" : `${busyCount} new files are`} still being copied. It appears here
              when it is ready.
            </span>
          )}
        </div>
      )}

      {isHomeShown ? (
        <main className="flex-1 min-h-0">{homeScreen()}</main>
      ) : (
      <GlidePage
        scrollRef={scrollRef}
        fontSize={`${pagePx}px`}
        onScroll={(scrollTop) => {
          if (!isActive) return;
          placeRef.current.scrollTop = scrollTop;
          rememberPlace(albumId, placeRef.current);
        }}
        className="px-[2em] pt-[1.2em] pb-[3em]"
      >
        {(openShow || openTrip) && !place.search && !isLoadingAll && (
          <button type="button" data-nav onClick={goBack} className={`${QUIET} mb-[1em]`}>
            <ArrowLeft className={ICON} /> {openShow ? "All TV shows" : "All vacations"}
          </button>
        )}
        {isLoadingAll ? (
          <CinemaLoading
            step={loadingStep}
            percent={loadingPercent}
            albumName={all.progress?.albumName ?? ""}
            albumsDone={all.progress?.albumsDone ?? (all.media ? sources.albums.length : 0)}
            albumsTotal={sources.albums.length}
            files={all.progress?.files ?? all.videos.length}
            onContinue={
              isLibraryReady
                ? () => {
                    hasShownAll = true;
                    skipLoading();
                  }
                : undefined
            }
            buttonClass={PRIMARY}
          />
        ) : !loaded ? (
          <div className="flex items-center justify-center gap-[0.6em] py-[5em] text-zinc-400">
            <RefreshCw className={`${ICON} animate-spin`} /> Looking for TV shows and movies…
          </div>
        ) : place.search.trim() ? (
          searchScreen(place.search.trim())
        ) : openShow ? (
          showScreen(openShow)
        ) : openTrip ? (
          tripScreen(openTrip)
        ) : place.tab === "trips" ? (
          tripsScreen()
        ) : place.tab === "shows" ? (
          showsScreen()
        ) : place.tab === "movies" ? (
          moviesScreen()
        ) : place.tab === "others" ? (
          othersScreen()
        ) : null}
      </GlidePage>
      )}
      {rescan && <RescanPopup rescan={rescan} onClose={() => setRescan(null)} />}
    </div>
  );

  return isBig && isActive && surfaceWin === window ? createPortal(content, surfacePortalTarget(surfaceWin)) : content;
};
