// Web Worker for offloading large-library (100k-500k+ item) filtering, sorting, and spatial map clustering
// Keeps main UI thread responsive during view switches, searches, sorts, and map zooms.

export interface WorkerThumbItem {
  idx: number;
  name: string;
  folder: string;
  folderLower: string;
  nameLower: string;
  startTime: number;
  size: number;
  duration: number;
  isPic: boolean;
  excluded: boolean;
  hour: number;
}

export interface WorkerThumbQueryRequest {
  type: 'queryThumbs';
  reqId: number;
  datasetKey: string;
  datasetVersion: number;
  showExcluded: boolean;
  mediaType: 'all' | 'videos' | 'photos';
  timeRange: { start: number; end: number } | null;
  daypart: 'all' | 'dawn' | 'day' | 'dusk' | 'night';
  selectedFolder: string | null;
  searchQuery: string;
  includeFiles: boolean;
  includeFolders: boolean;
  sortField: 'date' | 'name' | 'size' | 'duration' | 'folder' | 'type';
  sortDir: 'asc' | 'desc';
  allowedMask?: Uint8Array | null;
  aiConfidenceByIdx?: Float32Array | null;
}

export interface WorkerMapPoint {
  idx: number;
  lat: number;
  lng: number;
  isCalc: boolean;
  isOcean: boolean;
  label: string;
  subLabel: string;
}

export interface WorkerMapClusterOutput {
  key: string;
  lat: number;
  lng: number;
  itemCount: number;
  hasReal: boolean;
  hasCalculated: boolean;
  isOcean: boolean;
  primaryLabel: string;
  primarySubLabel: string;
  memberIndices: number[];
}

export interface WorkerMapClusterRequest {
  type: 'clusterMap';
  reqId: number;
  datasetVersion: number;
  zoom: number;
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number } | null;
  filteredIndices: Int32Array | null; // null means use all stored points
}

type WorkerMessage =
  | {
      type: 'setThumbDataset';
      datasetKey: string;
      datasetVersion: number;
      items: WorkerThumbItem[];
    }
  | WorkerThumbQueryRequest
  | {
      type: 'setMapDataset';
      datasetVersion: number;
      points: WorkerMapPoint[];
    }
  | WorkerMapClusterRequest;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const thumbDatasets = new Map<string, { version: number; items: WorkerThumbItem[] }>();
let mapDataset: { version: number; points: WorkerMapPoint[] } = { version: 0, points: [] };

function matchesDaypartHour(h: number, dp: string): boolean {
  if (dp === 'all') return true;
  if (dp === 'dawn') return h >= 5 && h <= 8;
  if (dp === 'day') return h >= 9 && h <= 16;
  if (dp === 'dusk') return h >= 17 && h <= 20;
  return h >= 21 || h <= 4;
}

function getGridStepForZoom(zoom: number): number {
  if (zoom < 2.8) return 2.5;
  if (zoom < 4.5) return 1.0;
  if (zoom < 6.5) return 0.35;
  if (zoom < 8.5) return 0.1;
  if (zoom < 10.5) return 0.03;
  if (zoom < 12.5) return 0.008;
  if (zoom < 14.5) return 0.0015;
  return 0.00001;
}

self.onmessage = (ev: MessageEvent<WorkerMessage>) => {
  const msg = ev.data;
  if (!msg) return;

  if (msg.type === 'setThumbDataset') {
    thumbDatasets.set(msg.datasetKey, { version: msg.datasetVersion, items: msg.items });
    return;
  }

  if (msg.type === 'queryThumbs') {
    const ds = thumbDatasets.get(msg.datasetKey);
    if (!ds || ds.version !== msg.datasetVersion) {
      self.postMessage({ type: 'queryThumbsResult', reqId: msg.reqId, stale: true });
      return;
    }

    const items = ds.items;
    const len = items.length;
    const matchedIdx: number[] = [];
    let totalBytes = 0;
    let totalDuration = 0;

    const qTrim = msg.searchQuery.trim().toLowerCase();
    const qTokens = qTrim ? qTrim.split(/\s+/).filter(Boolean) : [];
    const hasAllowedMask = Boolean(msg.allowedMask && msg.allowedMask.length === len);

    for (let i = 0; i < len; i++) {
      const it = items[i];
      if (!msg.showExcluded && it.excluded) continue;
      if (msg.mediaType === 'videos' && it.isPic) continue;
      if (msg.mediaType === 'photos' && !it.isPic) continue;

      if (msg.timeRange) {
        const vEnd = it.startTime + (it.duration ? it.duration * 1000 : 2000);
        if (it.startTime > msg.timeRange.end || vEnd < msg.timeRange.start) continue;
      }

      if (msg.daypart !== 'all' && !matchesDaypartHour(it.hour, msg.daypart)) continue;
      if (msg.selectedFolder && it.folder !== msg.selectedFolder) continue;

      if (hasAllowedMask) {
        if (!msg.allowedMask![i]) continue;
      } else if (qTokens.length > 0) {
        let ok = true;
        for (let t = 0; t < qTokens.length; t++) {
          const tok = qTokens[t];
          const inFile = msg.includeFiles && it.nameLower.includes(tok);
          const inDir = msg.includeFolders && it.folderLower.includes(tok);
          if (!inFile && !inDir) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }

      matchedIdx.push(it.idx);
      totalBytes += it.size || 0;
      totalDuration += it.duration || 0;
    }

    const dirMult = msg.sortDir === 'asc' ? 1 : -1;
    const aiConf = msg.aiConfidenceByIdx;
    const field = msg.sortField;

    matchedIdx.sort((aIdx, bIdx) => {
      if (aiConf) {
        const ca = aiConf[aIdx] || 0;
        const cb = aiConf[bIdx] || 0;
        if (cb !== ca) return cb - ca;
      }
      const a = items[aIdx];
      const b = items[bIdx];
      let cmp = 0;
      if (field === 'date') {
        cmp = a.startTime - b.startTime;
      } else if (field === 'name') {
        cmp = collator.compare(a.name, b.name);
      } else if (field === 'size') {
        cmp = (a.size || 0) - (b.size || 0);
      } else if (field === 'duration') {
        cmp = (a.duration || 0) - (b.duration || 0);
      } else if (field === 'folder') {
        cmp = collator.compare(a.folder, b.folder);
      } else if (field === 'type') {
        if (a.isPic !== b.isPic) cmp = a.isPic ? -1 : 1;
      }
      if (cmp === 0) cmp = a.startTime - b.startTime;
      return cmp * dirMult;
    });

    const outArr = new Int32Array(matchedIdx);
    (self as unknown as Worker).postMessage(
      {
        type: 'queryThumbsResult',
        reqId: msg.reqId,
        stale: false,
        indices: outArr,
        bytes: totalBytes,
        duration: totalDuration,
      },
      [outArr.buffer],
    );
    return;
  }

  if (msg.type === 'setMapDataset') {
    mapDataset = { version: msg.datasetVersion, points: msg.points };
    return;
  }

  if (msg.type === 'clusterMap') {
    if (mapDataset.version !== msg.datasetVersion) {
      self.postMessage({ type: 'clusterMapResult', reqId: msg.reqId, stale: true });
      return;
    }

    const pts = mapDataset.points;
    const step = getGridStepForZoom(msg.zoom);
    const invStep = 1 / step;
    const bounds = msg.bounds;

    // Filter to viewport (+40% margin) when zoomed in (zoom >= 5.5) so huge collections draw fast
    let minLat = -90;
    let maxLat = 90;
    let minLng = -180;
    let maxLng = 180;
    const applyBoundsCull = Boolean(bounds && msg.zoom >= 5.2);
    if (applyBoundsCull && bounds) {
      const latSpan = Math.max(0.02, bounds.maxLat - bounds.minLat);
      const lngSpan = Math.max(0.02, bounds.maxLng - bounds.minLng);
      minLat = Math.max(-90, bounds.minLat - latSpan * 0.45);
      maxLat = Math.min(90, bounds.maxLat + latSpan * 0.45);
      minLng = Math.max(-180, bounds.minLng - lngSpan * 0.45);
      maxLng = Math.min(180, bounds.maxLng + lngSpan * 0.45);
    }

    const cellMap = new Map<
      string,
      {
        latSum: number;
        lngSum: number;
        count: number;
        hasReal: boolean;
        hasCalculated: boolean;
        oceanCount: number;
        primaryLabel: string;
        primarySubLabel: string;
        memberIndices: number[];
      }
    >();

    const indices = msg.filteredIndices;
    const total = indices ? indices.length : pts.length;

    for (let k = 0; k < total; k++) {
      const pt = indices ? pts[indices[k]] : pts[k];
      if (!pt) continue;
      if (applyBoundsCull) {
        if (pt.lat < minLat || pt.lat > maxLat || pt.lng < minLng || pt.lng > maxLng) {
          continue;
        }
      }

      const gx = step <= 0.00002 ? Math.round(pt.lat * 100000) : Math.floor(pt.lat * invStep);
      const gy = step <= 0.00002 ? Math.round(pt.lng * 100000) : Math.floor(pt.lng * invStep);
      const key = step <= 0.00002 ? `${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}` : `g:${gx}:${gy}`;

      let cell = cellMap.get(key);
      if (!cell) {
        cell = {
          latSum: pt.lat,
          lngSum: pt.lng,
          count: 1,
          hasReal: !pt.isCalc,
          hasCalculated: pt.isCalc,
          oceanCount: pt.isOcean ? 1 : 0,
          primaryLabel: pt.label,
          primarySubLabel: pt.subLabel,
          memberIndices: [pt.idx],
        };
        cellMap.set(key, cell);
      } else {
        cell.latSum += pt.lat;
        cell.lngSum += pt.lng;
        cell.count += 1;
        if (pt.isCalc) cell.hasCalculated = true;
        else cell.hasReal = true;
        if (pt.isOcean) cell.oceanCount += 1;
        const memberCap = step <= 0.00002 ? 2000 : 96;
        if (cell.memberIndices.length < memberCap) {
          cell.memberIndices.push(pt.idx);
        }
      }
    }

    const clusters: WorkerMapClusterOutput[] = [];
    cellMap.forEach((cell, key) => {
      clusters.push({
        key,
        lat: cell.latSum / cell.count,
        lng: cell.lngSum / cell.count,
        itemCount: cell.count,
        hasReal: cell.hasReal,
        hasCalculated: cell.hasCalculated,
        isOcean: cell.oceanCount === cell.count,
        primaryLabel: cell.primaryLabel,
        primarySubLabel: cell.primarySubLabel,
        memberIndices: cell.memberIndices,
      });
    });

    self.postMessage({
      type: 'clusterMapResult',
      reqId: msg.reqId,
      stale: false,
      clusters,
    });
  }
};
