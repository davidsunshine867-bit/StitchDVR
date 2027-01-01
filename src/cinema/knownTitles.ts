/**
 * The movies and TV shows that Cinema knows: 187,000 of them, from Wikidata (CC0). The list comes
 * with the program, made by scripts/build-known-titles.mjs; nothing is looked up online.
 */

export interface KnownWork {
  isShow: boolean;
  year: number | null;
  minutes: number | null;
  /** On how many Wikimedia sites it has a page. */
  fame: number;
}

let list = "";
let loading: Promise<void> | null = null;

/** Without the list, the names of the files have to do. */
export function loadKnownTitles(): Promise<void> {
  loading ??= fetch(`${import.meta.env.BASE_URL || "/"}known-titles.txt`)
    .then(async (res) => {
      const text = res.ok ? await res.text() : "";
      // A server can answer with a page instead of the file.
      if (text.includes("\t")) list = text;
    })
    .catch((err) => console.warn("[Cinema] Could not read the list of known titles:", err));
  return loading;
}

export const hasKnownTitles = () => list !== "";

/** The same as in scripts/build-known-titles.mjs. */
const titleKey = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(?:the|a|an) (?=.)/, "");

const cache = new Map<string, KnownWork[]>();

export function findKnownWorks(title: string): KnownWork[] {
  const key = titleKey(title);
  if (!key || !list) return [];
  let works = cache.get(key);
  if (works) return works;
  works = [];
  // The lines are in order, so half of the rest is left out every time.
  let from = 0;
  let to = list.length;
  while (from < to) {
    const middle = (from + to) >> 1;
    const start = list.lastIndexOf("\n", middle - 1) + 1;
    let end = list.indexOf("\n", start);
    if (end < 0) end = list.length;
    const tab = list.indexOf("\t", start);
    const found = list.slice(start, tab);
    if (found === key) {
      works = list.slice(tab + 1, end).split(",").map((work) => {
        const [year, minutes, fame] = work.slice(1).split(".");
        return {
          isShow: work[0] === "t",
          year: Number(year) || null,
          minutes: Number(minutes) || null,
          fame: Number(fame) || 0,
        };
      });
      break;
    }
    if (found < key) from = end + 1;
    else to = start;
  }
  if (cache.size > 20000) cache.clear();
  cache.set(key, works);
  return works;
}
