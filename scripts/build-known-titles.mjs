/**
 * Makes public/known-titles.txt, the movies and TV shows that Cinema knows, from the title database
 * of https://github.com/juusimaa/watchspan-title (Wikidata, CC0). Needs Node 22.5 or newer.
 *
 *   node scripts/build-known-titles.mjs titles.sqlite
 *
 * Each line is a title and its works, such as "heat<TAB>m1995.170.60": movie or TV show, year,
 * minutes, and the number of Wikimedia sites as a measure of fame. Sorted, so that it can be
 * searched without reading it into a map. Keep `titleKey` the same as in src/cinema/knownTitles.ts.
 */
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";

const titleKey = (title) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(?:the|a|an) (?=.)/, "");

const db = new DatabaseSync(process.argv[2], { readOnly: true });
const works = new Map();
for (const row of db.prepare("SELECT kind, en, original, year, minutes, popularity FROM titles").all()) {
  const work = `${row.kind === 1 ? "t" : "m"}${row.year ?? ""}.${row.minutes ?? ""}.${row.popularity}`;
  for (const title of new Set([row.en, row.original])) {
    const key = title ? titleKey(title) : "";
    if (!key) continue;
    if (!works.has(key)) works.set(key, new Set());
    works.get(key).add(work);
  }
}
const lines = [...works].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, list]) => `${key}\t${[...list].join(",")}`);
writeFileSync("public/known-titles.txt", lines.join("\n") + "\n");
console.log(`${lines.length} titles`);
