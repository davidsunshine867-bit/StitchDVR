import type {
  YouTubeAlbum,
  YouTubeLinkedSource,
  YouTubeVideoItem,
} from "../types";
import { fetchYouTubePlaylistOrChannel } from "./youtubeService";

export interface SyncSourceStats {
  added: number;
  updated: number;
  removed: number;
  total: number;
}

/**
 * Merges newly fetched items from a single linked source into a YouTubeAlbum's video collection.
 * - Deduplicates automatically by `videoId` across manual items and all linked sources.
 * - `mirror`: adds new items and removes items belonging ONLY to this source if absent upstream (unless pinned or in another source/manual).
 * - `append`: only adds new items or updates metadata; never removes existing entries.
 * - Never touches local per-videoId resume timestamps, Flags, Bookmarks, or Watched flags.
 */
export function mergeSyncedSourceItems(
  album: YouTubeAlbum,
  source: YouTubeLinkedSource,
  fetchedItems: YouTubeVideoItem[],
): { album: YouTubeAlbum; stats: SyncSourceStats } {
  const nowIso = new Date().toISOString();
  const byId = new Map<string, YouTubeVideoItem>();
  for (const existing of album.videos || []) {
    byId.set(existing.videoId, {
      ...existing,
      sourceIds: Array.isArray(existing.sourceIds) ? [...existing.sourceIds] : ["manual"],
    });
  }

  const fetchedIdSet = new Set<string>();
  let added = 0;
  let updated = 0;

  for (const incoming of fetchedItems) {
    fetchedIdSet.add(incoming.videoId);
    const existing = byId.get(incoming.videoId);
    if (existing) {
      const nextSources = existing.sourceIds.includes(source.id)
        ? existing.sourceIds
        : [...existing.sourceIds, source.id];

      byId.set(incoming.videoId, {
        ...existing,
        title: incoming.title || existing.title,
        channelName: incoming.channelName || existing.channelName,
        durationSec:
          incoming.durationSec > 0 ? incoming.durationSec : existing.durationSec,
        thumbnailUrl: incoming.thumbnailUrl || existing.thumbnailUrl,
        publishedAt: incoming.publishedAt || existing.publishedAt,
        sourceIds: nextSources,
      });
      updated++;
    } else {
      byId.set(incoming.videoId, {
        ...incoming,
        addedAt: incoming.addedAt || Date.now(),
        sourceIds: [source.id],
      });
      added++;
    }
  }

  let removed = 0;
  if (source.syncMode === "mirror") {
    for (const [vid, item] of byId.entries()) {
      if (!item.sourceIds.includes(source.id)) continue;
      if (fetchedIdSet.has(vid)) continue;

      const remainingSources = item.sourceIds.filter((id) => id !== source.id);
      if (item.pinned || remainingSources.length > 0) {
        // Keep if pinned or still referenced manually / by another linked playlist
        byId.set(vid, { ...item, sourceIds: remainingSources });
      } else {
        byId.delete(vid);
        removed++;
      }
    }
  }

  const nextSources = (album.linkedSources || []).map((s) =>
    s.id === source.id ? { ...s, lastSyncedAt: nowIso } : s,
  );
  const nextVideos = Array.from(byId.values());

  return {
    album: {
      ...album,
      linkedSources: nextSources,
      videos: nextVideos,
      lastModified: Date.now(),
    },
    stats: {
      added,
      updated,
      removed,
      total: nextVideos.length,
    },
  };
}

export function addManualVideosToYouTubeAlbum(
  album: YouTubeAlbum,
  newItems: YouTubeVideoItem[],
): { album: YouTubeAlbum; addedCount: number; duplicateCount: number } {
  const byId = new Map<string, YouTubeVideoItem>();
  for (const existing of album.videos || []) {
    byId.set(existing.videoId, {
      ...existing,
      sourceIds: Array.isArray(existing.sourceIds) ? [...existing.sourceIds] : ["manual"],
    });
  }

  let addedCount = 0;
  let duplicateCount = 0;

  for (const item of newItems) {
    const existing = byId.get(item.videoId);
    if (existing) {
      duplicateCount++;
      if (!existing.sourceIds.includes("manual")) {
        byId.set(item.videoId, {
          ...existing,
          sourceIds: [...existing.sourceIds, "manual"],
          pinned: true,
        });
      }
    } else {
      byId.set(item.videoId, {
        ...item,
        addedAt: item.addedAt || Date.now(),
        sourceIds: item.sourceIds?.length ? Array.from(new Set([...item.sourceIds, "manual"])) : ["manual"],
        pinned: true,
      });
      addedCount++;
    }
  }

  return {
    album: {
      ...album,
      videos: Array.from(byId.values()),
      lastModified: Date.now(),
    },
    addedCount,
    duplicateCount,
  };
}

export async function syncSingleYouTubeSource(
  album: YouTubeAlbum,
  sourceId: string,
): Promise<{ album: YouTubeAlbum; stats: SyncSourceStats }> {
  const source = (album.linkedSources || []).find((s) => s.id === sourceId);
  if (!source) {
    throw new Error("Linked source not found.");
  }
  const fetched = await fetchYouTubePlaylistOrChannel(source.url);
  const labeledSource: YouTubeLinkedSource =
    !source.label || source.label === source.url
      ? { ...source, label: fetched.title || source.label }
      : source;

  const preparedAlbum: YouTubeAlbum = {
    ...album,
    linkedSources: album.linkedSources.map((s) =>
      s.id === source.id ? labeledSource : s,
    ),
  };

  return mergeSyncedSourceItems(preparedAlbum, labeledSource, fetched.items);
}

export async function syncAllYouTubeSources(
  album: YouTubeAlbum,
): Promise<{ album: YouTubeAlbum; added: number; removed: number; errors: string[] }> {
  let current = album;
  let totalAdded = 0;
  let totalRemoved = 0;
  const errors: string[] = [];

  for (const src of album.linkedSources || []) {
    try {
      const res = await syncSingleYouTubeSource(current, src.id);
      current = res.album;
      totalAdded += res.stats.added;
      totalRemoved += res.stats.removed;
    } catch (err: any) {
      errors.push(`${src.label || src.url}: ${String(err?.message || err)}`);
    }
  }

  return {
    album: current,
    added: totalAdded,
    removed: totalRemoved,
    errors,
  };
}
