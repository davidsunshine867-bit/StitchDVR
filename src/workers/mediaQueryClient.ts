import type {
  WorkerThumbItem,
  WorkerThumbQueryRequest,
  WorkerMapPoints,
  WorkerMapClusterOutput,
} from './mediaQueryWorker';

let sharedWorker: Worker | null = null;
let workerFailed = false;
let nextReqId = 1;

const pendingThumbQueries = new Map<
  number,
  {
    resolve: (res: {
      stale: boolean;
      indices?: Int32Array;
      bytes?: number;
      duration?: number;
    }) => void;
  }
>();

const pendingMapClusters = new Map<
  number,
  {
    resolve: (res: { stale: boolean; clusters?: WorkerMapClusterOutput[]; members?: Int32Array }) => void;
  }
>();

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (sharedWorker) return sharedWorker;
  try {
    const w = new Worker(new URL('./mediaQueryWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<any>) => {
      const data = ev.data;
      if (!data) return;
      if (data.type === 'queryThumbsResult') {
        const entry = pendingThumbQueries.get(data.reqId);
        if (entry) {
          pendingThumbQueries.delete(data.reqId);
          entry.resolve({
            stale: Boolean(data.stale),
            indices: data.indices,
            bytes: data.bytes,
            duration: data.duration,
          });
        }
      } else if (data.type === 'clusterMapResult') {
        const entry = pendingMapClusters.get(data.reqId);
        if (entry) {
          pendingMapClusters.delete(data.reqId);
          entry.resolve({
            stale: Boolean(data.stale),
            clusters: data.clusters,
            members: data.members,
          });
        }
      }
    };
    w.onerror = () => {
      workerFailed = true;
      sharedWorker = null;
      pendingThumbQueries.forEach((p) => p.resolve({ stale: true }));
      pendingThumbQueries.clear();
      pendingMapClusters.forEach((p) => p.resolve({ stale: true }));
      pendingMapClusters.clear();
    };
    sharedWorker = w;
    return sharedWorker;
  } catch {
    workerFailed = true;
    return null;
  }
}

export function uploadThumbDatasetToWorker(
  datasetKey: string,
  datasetVersion: number,
  items: WorkerThumbItem[],
): boolean {
  const w = getWorker();
  if (!w) return false;
  w.postMessage({ type: 'setThumbDataset', datasetKey, datasetVersion, items });
  return true;
}

export function runThumbQueryInWorker(
  req: Omit<WorkerThumbQueryRequest, 'type' | 'reqId'>,
): Promise<{ stale: boolean; indices?: Int32Array; bytes?: number; duration?: number }> {
  const w = getWorker();
  if (!w) return Promise.resolve({ stale: true });
  const reqId = nextReqId++;
  return new Promise((resolve) => {
    pendingThumbQueries.set(reqId, { resolve });
    const transfers: Transferable[] = [];
    if (req.allowedMask) transfers.push(req.allowedMask.buffer);
    if (req.aiConfidenceByIdx) transfers.push(req.aiConfidenceByIdx.buffer);
    w.postMessage({ ...req, type: 'queryThumbs', reqId }, transfers);
  });
}

export function uploadMapDatasetToWorker(
  datasetVersion: number,
  points: WorkerMapPoints,
): boolean {
  const w = getWorker();
  if (!w) return false;
  w.postMessage({ type: 'setMapDataset', datasetVersion, points }, [
    points.lat.buffer,
    points.lng.buffer,
    points.flags.buffer,
  ]);
  return true;
}

export function runMapClusterInWorker(
  datasetVersion: number,
  zoom: number,
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number } | null,
  filteredIndices: Int32Array | null,
): Promise<{ stale: boolean; clusters?: WorkerMapClusterOutput[]; members?: Int32Array }> {
  const w = getWorker();
  if (!w) return Promise.resolve({ stale: true });
  const reqId = nextReqId++;
  return new Promise((resolve) => {
    pendingMapClusters.set(reqId, { resolve });
    const transfers: Transferable[] = [];
    if (filteredIndices) transfers.push(filteredIndices.buffer);
    w.postMessage(
      {
        type: 'clusterMap',
        reqId,
        datasetVersion,
        zoom,
        bounds,
        filteredIndices,
      },
      transfers,
    );
  });
}

export type { WorkerThumbItem, WorkerMapPoints, WorkerMapClusterOutput };
