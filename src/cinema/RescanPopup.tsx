import React, { useEffect, useRef, useState } from "react";
import { Check, FolderSearch } from "lucide-react";

export interface RescanFolder {
  album: string;
  path: string;
}

export interface Rescan {
  id: number;
  folders: RescanFolder[];
  isDone: boolean;
  /** How many files came in. */
  added: number;
}

/** Even a quick scan is shown this long, so that the folders can be read. */
const SHOW_MS = 2000;
const RESULT_MS = 1600;
/** A long scan goes on without the pop-up. */
const MAX_MS = 15000;
const ROWS = 7;

/** Shows the folders that are being scanned, one lighting up after the other. */
export const RescanPopup: React.FC<{ rescan: Rescan; onClose: () => void }> = ({ rescan, onClose }) => {
  const { id, folders, isDone, added } = rescan;
  const [passedMs, setPassedMs] = useState(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    setPassedMs(0);
    const startedAt = Date.now();
    const timer = window.setInterval(() => setPassedMs(Date.now() - startedAt), 50);
    return () => window.clearInterval(timer);
  }, [id]);

  const showMs = Math.max(SHOW_MS, Math.min(5000, folders.length * 160));
  const isResult = isDone && passedMs >= showMs;
  useEffect(() => {
    if (!isResult) return;
    const timer = window.setTimeout(() => onCloseRef.current(), RESULT_MS);
    return () => window.clearTimeout(timer);
  }, [isResult, id]);
  const isTooLong = !isDone && passedMs > MAX_MS;
  useEffect(() => {
    if (isTooLong) onCloseRef.current();
  }, [isTooLong]);

  const count = folders.length;
  const current = count > 0 ? Math.floor((passedMs / showMs) * count) % count : 0;
  const first = Math.max(0, Math.min(count - ROWS, (isResult ? count : current) - Math.floor(ROWS / 2)));
  return (
    <aside
      role="status"
      data-cinema-rescan
      className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none"
    >
      <section
        className="w-[44em] max-w-[90%] p-[1.4em] rounded-[1em] border-[0.15em] bg-zinc-950/95"
        style={{ borderColor: "#4ade80", boxShadow: "0 0 2.5em rgba(74,222,128,0.35)" }}
      >
        <p className="flex items-center gap-[0.6em] text-[1.5em] font-extrabold text-white">
          {isResult ? (
            <Check className="w-[1.2em] h-[1.2em] text-emerald-300" strokeWidth={3} />
          ) : (
            <FolderSearch className="w-[1.2em] h-[1.2em] text-emerald-300 animate-pulse" />
          )}
          {isResult
            ? added > 0
              ? `Done: ${added.toLocaleString()} new ${added === 1 ? "file" : "files"}`
              : "Done: nothing new"
            : `Re-scanning ${count.toLocaleString()} ${count === 1 ? "folder" : "folders"}…`}
        </p>
        <ul className="mt-[0.9em] flex flex-col gap-[0.3em]">
          {folders.slice(first, first + ROWS).map((folder, i) => {
            const isLit = !isResult && first + i === current;
            return (
              <li
                key={`${first + i}`}
                className={`px-[0.8em] py-[0.35em] rounded-[0.5em] truncate transition-colors duration-150 ${
                  isLit ? "font-bold" : "text-zinc-200"
                }`}
                style={isLit ? { backgroundColor: "#4ade80", color: "#052e16" } : undefined}
              >
                {folder.path}
                <span className={isLit ? "" : "text-zinc-500"}> · {folder.album}</span>
              </li>
            );
          })}
        </ul>
        <p className="mt-[1em] h-[0.5em] rounded-full bg-zinc-800 overflow-hidden">
          <span
            className="block h-full"
            style={{ width: `${isResult ? 100 : Math.min(96, (passedMs / showMs) * 100)}%`, backgroundColor: "#4ade80" }}
          />
        </p>
      </section>
    </aside>
  );
};
