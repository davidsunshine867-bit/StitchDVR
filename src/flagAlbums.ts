import { Album, isYouTubeAlbum, VideoFile } from "./types";
import { CompiledAlbumMatcher, compileAlbumEntryMatcher, doesVideoMatchCompiledEntries } from "./utils";

const isFullPath = (path?: string): boolean => /^(?:[a-zA-Z]:[/\\]|[/\\]{2}|\/)/.test(path || "");

const matcherCache = new WeakMap<string[], { matcher: CompiledAlbumMatcher; hasOnlyFullPaths: boolean }>();

const matcherOf = (directories: string[]) => {
  let cached = matcherCache.get(directories);
  if (!cached) {
    cached = {
      matcher: compileAlbumEntryMatcher(directories),
      hasOnlyFullPaths: directories.every(isFullPath),
    };
    matcherCache.set(directories, cached);
  }
  return cached;
};

const isInAlbum = (video: VideoFile, album: Album): boolean => {
  if ((video as any).albumId === album.id || (video as any).sourceAlbumId === album.id) return true;
  if (isYouTubeAlbum(album)) {
    return Boolean(video.youtubeVideoId) && album.videos.some((v) => v.videoId === video.youtubeVideoId);
  }
  const { matcher, hasOnlyFullPaths } = matcherOf(album.directories || []);
  const fullPath = [
    video.absolutePath,
    (video.file as any)?.__tauriPath,
    (video.file as any)?.absolutePath,
  ].find(isFullPath);
  // With two full paths, a folder that only has the same name is not the same folder.
  return doesVideoMatchCompiledEntries(
    fullPath && hasOnlyFullPaths ? { absolutePath: fullPath } : video,
    matcher,
  );
};

/** The albums a flag on this file can belong to, the one that was made first in front. */
export const getAlbumsForFlag = (
  video: VideoFile | null | undefined,
  albums: Album[],
  openAlbum?: Album | null,
  knownAlbumIds: string[] = [],
): Album[] => {
  // An open album counts even if its files moved, but not the made-up album of the map player.
  const isRealOpenAlbum = Boolean(openAlbum && albums.some((a) => a.id === openAlbum.id));
  return albums
    .filter(
      (a) =>
        (isRealOpenAlbum && a.id === openAlbum!.id) ||
        knownAlbumIds.includes(a.id) ||
        (video && isInAlbum(video, a)),
    )
    .map((album, index) => ({ album, index }))
    .sort((a, b) => (a.album.createdAt ?? 0) - (b.album.createdAt ?? 0) || a.index - b.index)
    .map(({ album }) => album);
};
