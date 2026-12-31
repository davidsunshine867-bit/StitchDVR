import { del, get, set } from 'idb-keyval';
import type { MapDataWorkerRequest } from './mapDataWorker';

type WithoutId<T> = T extends { id: number } ? Omit<T, 'id'> : never;

let worker: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const pending = new Map<number, { resolve: (value: any) => void; reject: (err: Error) => void }>();

const getWorker = (): Worker | null => {
  if (worker || workerFailed || typeof Worker === 'undefined') return worker;
  try {
    const w = new Worker(new URL('./mapDataWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const request = pending.get(ev.data.id);
      pending.delete(ev.data.id);
      if (ev.data.error) request?.reject(new Error(ev.data.error));
      else request?.resolve(ev.data.result);
    };
    w.onerror = () => {
      workerFailed = true;
      worker = null;
      pending.forEach((request) => request.reject(new Error('Map data worker stopped')));
      pending.clear();
    };
    worker = w;
  } catch {
    workerFailed = true;
  }
  return worker;
};

const call = <T>(request: WithoutId<MapDataWorkerRequest>): Promise<T> => {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('Map data worker is not available'));
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...request, id });
  });
};

export interface StoredListInfo {
  version: unknown;
  savedAt?: number;
}

/**
 * Hands a stored list over in buckets; the next one is only fetched once onBucket is done with the last.
 * A stored object comes as [key, value] pairs. Returns null if there is no
 * such list or onBucket returned false.
 */
export const readStoredList = async <T>(
  key: string,
  field: string,
  onBucket: (items: T[]) => void | boolean | Promise<void | boolean>,
): Promise<StoredListInfo | null> => {
  let list: (StoredListInfo & { list: number }) | null;
  try {
    list = await call({ type: 'openList', key, field });
  } catch {
    const rec = await get<Record<string, any>>(key);
    const stored = rec?.[field];
    if (!stored || typeof stored !== 'object') return null;
    const items: T[] = Array.isArray(stored) ? stored : (Object.entries(stored) as T[]);
    return (await onBucket(items)) === false ? null : { version: rec.version, savedAt: rec.savedAt };
  }
  if (!list) return null;
  for (;;) {
    const bucket = await call<T[] | null>({ type: 'nextBucket', list: list.list });
    if (!bucket) return list;
    if ((await onBucket(bucket)) === false) {
      void call({ type: 'closeList', list: list.list }).catch(() => undefined);
      return null;
    }
  }
};

/** One field of several big records, without bringing the records themselves to the page. */
export const readStoredFields = <T>(keys: string[], field: string): Promise<(T | null)[]> =>
  call({ type: 'readFields', keys, field });

export const readStored = <T>(key: string): Promise<T | null> =>
  call<T | null>({ type: 'get', key }).catch(async () => (await get<T>(key)) ?? null);

export const writeStored = (key: string, value: unknown): Promise<void> =>
  call<void>({ type: 'set', key, value }).catch(() => set(key, value));

export const deleteStored = (keys: string[]): Promise<void> =>
  call<void>({ type: 'delete', keys }).catch(async () => {
    for (const key of keys) await del(key);
  });
