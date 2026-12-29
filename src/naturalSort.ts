/**
 * Fast natural-order name sorting for very large albums.
 *
 * `localeCompare` with options costs far too much when it runs ~1.5 million
 * times (one sort of 88k files). For plain ASCII names we build a key once whose
 * ordinary string order is the same as the collator's order, and compare those.
 * Any other name falls back to the collator, so the resulting order is the same.
 */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export const compareNatural = (a: string, b: string): number => collator.compare(a, b);

const DIGIT_BASE = 0x1000;
let charKeys: string[] | null = null;

function getCharKeys(): string[] {
  if (charKeys) return charKeys;
  const chars: string[] = [];
  for (let c = 32; c < 127; c++) {
    if (c < 48 || c > 57) chars.push(String.fromCharCode(c));
  }
  chars.sort(collator.compare);
  const keys: string[] = new Array(127).fill("");
  let rank = 1;
  for (let i = 0; i < chars.length; i++) {
    if (i > 0 && collator.compare(chars[i - 1], chars[i]) !== 0) rank++;
    // Characters that sort after digits go above the digit-run range
    const base = collator.compare(chars[i], "0") > 0 ? 0x4000 : 0;
    keys[chars[i].charCodeAt(0)] = String.fromCharCode(base + rank);
  }
  charKeys = keys;
  return keys;
}

/** Returns null when the name has characters the fast key can't represent. */
export function naturalSortKey(name: string): string | null {
  const keys = getCharKeys();
  let out = "";
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      let start = i;
      while (i + 1 < name.length && name.charCodeAt(i + 1) >= 48 && name.charCodeAt(i + 1) <= 57) i++;
      while (start < i && name.charCodeAt(start) === 48) start++;
      const len = i + 1 - start;
      if (len > 200) return null;
      out += String.fromCharCode(DIGIT_BASE + len) + name.slice(start, i + 1);
    } else if (c >= 32 && c < 127) {
      out += keys[c];
    } else {
      return null;
    }
  }
  return out;
}

const keyCache = new WeakMap<object, { name: string; key: string | null }>();

function getItemKey(item: { name: string }): string | null {
  const hit = keyCache.get(item);
  if (hit && hit.name === item.name) return hit.key;
  const key = naturalSortKey(item.name);
  keyCache.set(item, { name: item.name, key });
  return key;
}

/**
 * Sorts by an optional primary value (computed once per item), then by name.
 * Name ties always ascend; `asc` only flips the primary order, or the name order
 * when there is no primary value.
 */
export function sortMediaList<T extends { name: string }, K = never>(
  items: T[],
  asc: boolean,
  primary?: { value: (item: T) => K; compare: (a: K, b: K) => number },
): T[] {
  const rows = items.map((item) => ({
    item,
    key: getItemKey(item),
    value: primary ? primary.value(item) : undefined,
  }));
  const dir = asc ? 1 : -1;
  rows.sort((a, b) => {
    if (primary) {
      const c = primary.compare(a.value as K, b.value as K);
      if (c !== 0) return c * dir;
    }
    const n =
      a.key !== null && b.key !== null
        ? a.key < b.key ? -1 : a.key > b.key ? 1 : 0
        : collator.compare(a.item.name, b.item.name);
    return primary ? n : n * dir;
  });
  return rows.map((r) => r.item);
}
