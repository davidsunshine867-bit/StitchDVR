// Reads and writes the big stored lists (albums, GPS index, saved map) away from the page. Reading a
// list of 200,000 files in one go would hold the page up for a second, so it hands them over in buckets.
import { del, get, set } from 'idb-keyval';

const BUCKET = 2000;

type Request =
  | { id: number; type: 'openList'; key: string; field: string }
  | { id: number; type: 'nextBucket'; list: number }
  | { id: number; type: 'closeList'; list: number }
  | { id: number; type: 'readFields'; keys: string[]; field: string }
  | { id: number; type: 'get'; key: string }
  | { id: number; type: 'set'; key: string; value: unknown }
  | { id: number; type: 'delete'; keys: string[] };

export type MapDataWorkerRequest = Request;

const openLists = new Map<number, { items: unknown[]; next: number }>();

const handle = async (msg: Request): Promise<unknown> => {
  if (msg.type === 'openList') {
    const rec = await get<Record<string, unknown>>(msg.key);
    const field = rec?.[msg.field];
    if (!field || typeof field !== 'object') return null;
    const items = Array.isArray(field) ? field : Object.entries(field);
    openLists.set(msg.id, { items, next: 0 });
    return { list: msg.id, version: rec.version, savedAt: rec.savedAt };
  }
  if (msg.type === 'nextBucket') {
    const list = openLists.get(msg.list);
    if (!list || list.next >= list.items.length) {
      openLists.delete(msg.list);
      return null;
    }
    const bucket = list.items.slice(list.next, list.next + BUCKET);
    list.next += BUCKET;
    return bucket;
  }
  if (msg.type === 'closeList') return void openLists.delete(msg.list);
  if (msg.type === 'readFields') {
    const out: unknown[] = [];
    for (const key of msg.keys) out.push((await get<Record<string, unknown>>(key))?.[msg.field] ?? null);
    return out;
  }
  if (msg.type === 'get') return (await get(msg.key)) ?? null;
  if (msg.type === 'set') return void (await set(msg.key, msg.value));
  for (const key of msg.keys) await del(key);
  return null;
};

self.onmessage = (ev: MessageEvent<Request>) => {
  const { id } = ev.data;
  handle(ev.data).then(
    (result) => self.postMessage({ id, result }),
    (err) => self.postMessage({ id, error: String(err) }),
  );
};
