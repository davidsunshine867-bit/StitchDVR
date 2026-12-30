import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Copy, FileWarning, FolderOpen, FolderSearch, RotateCw, X } from "lucide-react";
import { type BrokenFile, dismissAllBrokenFiles, dismissBrokenFile, reviewBrokenFile, useBrokenFiles } from "../brokenFiles";
import { surfacePortalTarget } from "../multiscreen/surfaceContext";
import { showInExplorer } from "../showInExplorer";
import { showAppToast } from "../toastUtils";
import { safeCopyToClipboard } from "../utils";

const BUTTON =
  "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium cursor-pointer whitespace-nowrap";

/** A drive that is unplugged breaks a whole album at once; nobody should close those one by one. */
const MANY_FILES = 5;

const copy = async (text: string, what: string) => {
  const ok = await safeCopyToClipboard(text);
  showAppToast(ok ? { variant: "success", message: `${what} copied` } : { variant: "error", message: `Couldn't copy the ${what.toLowerCase()}` });
};

/** The host has to be inside the full screen element, because nothing outside it is drawn. */
const getHost = (win: Window): HTMLElement => {
  const target = win.closed ? window : win;
  return (target.document.fullscreenElement as HTMLElement | null) ?? surfacePortalTarget(target);
};

/** Warns about files that can't be played. Stays until each one has been opened and then dismissed. */
export const BrokenFileCard: React.FC = () => {
  const files = useBrokenFiles();
  const [index, setIndex] = useState(0);
  const [, redraw] = useState(0);
  const file: BrokenFile | undefined = files[Math.min(index, files.length - 1)];
  const win = file?.win;

  useEffect(() => {
    if (!win) return;
    const update = () => redraw((n) => n + 1);
    win.document.addEventListener("fullscreenchange", update);
    win.addEventListener("pagehide", update);
    return () => {
      win.document.removeEventListener("fullscreenchange", update);
      win.removeEventListener("pagehide", update);
    };
  }, [win]);

  if (!file) return null;
  const at = files.indexOf(file);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return createPortal(
    // The section keeps out the themes' borders for every div directly inside a fixed one
    <div
      className="fixed top-4 right-4 z-[100200] w-[min(440px,calc(100vw-32px))] text-left cursor-default"
      onClick={stop}
      onDoubleClick={stop}
      onMouseDown={stop}
      onPointerDown={stop}
      onWheel={stop}
    >
      <section
        role="alert"
        data-broken-file-card
        className="max-h-[calc(100vh-32px)] overflow-y-auto rounded-xl border border-amber-500/60 bg-zinc-950 shadow-2xl p-3.5 text-zinc-100"
      >
        <div className="flex items-center gap-2">
          <FileWarning className="w-5 h-5 shrink-0 text-amber-400" />
          <h3 className="flex-1 text-[13px] font-semibold text-white">
            {file.isPhoto ? "This picture can't be shown" : "This video can't be played"}
          </h3>
          {files.length > 1 && (
            <div className="flex items-center gap-1 text-[11px] text-zinc-300 tabular-nums">
              <button type="button" className="p-1 rounded hover:bg-zinc-800 cursor-pointer" title="Previous file" onClick={() => setIndex((at - 1 + files.length) % files.length)}>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              {at + 1} of {files.length}
              <button type="button" className="p-1 rounded hover:bg-zinc-800 cursor-pointer" title="Next file" onClick={() => setIndex((at + 1) % files.length)}>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12px] leading-snug select-text">
          <dt className="text-zinc-400">File</dt>
          <dd className="font-medium text-white break-all">{file.name}</dd>
          <dt className="text-zinc-400">Folder</dt>
          <dd className="text-zinc-200 break-words">{file.folder || "Unknown"}</dd>
          <dt className="text-zinc-400">Cause</dt>
          <dd className="text-amber-200 break-words">{file.cause}</dd>
          {file.isReviewed && (
            <>
              <dt className="text-zinc-400">To fix it</dt>
              <dd className="text-zinc-200 break-words">{file.advice}</dd>
            </>
          )}
        </dl>

        {file.isReviewed ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button type="button" className={BUTTON} onClick={() => void showInExplorer(file.path, true)}>
              <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
              Open in Windows Explorer
            </button>
            <button type="button" className={BUTTON} onClick={() => void copy(file.folder, "Folder")}>
              <Copy className="w-3.5 h-3.5" />
              Copy Folder
            </button>
            <button type="button" className={BUTTON} onClick={() => void copy(file.name, "File name")}>
              <Copy className="w-3.5 h-3.5" />
              Copy File Name
            </button>
            {file.onRetry && (
              <button type="button" className={BUTTON} onClick={file.onRetry}>
                <RotateCw className="w-3.5 h-3.5" />
                Try Again
              </button>
            )}
            {file.onLocate && (
              <button type="button" className={BUTTON} onClick={file.onLocate} title="Choose the file, if it was renamed or moved">
                <FolderSearch className="w-3.5 h-3.5" />
                Locate File
              </button>
            )}
            {file.onExclude && (
              <button
                type="button"
                className={BUTTON}
                title="Leave this file out of playback"
                onClick={() => {
                  file.onExclude?.();
                  dismissBrokenFile(file.key);
                }}
              >
                <X className="w-3.5 h-3.5 text-red-400" />
                Exclude File
              </button>
            )}
            {files.length > MANY_FILES && (
              <button type="button" className={BUTTON} onClick={dismissAllBrokenFiles}>
                Dismiss All {files.length}
              </button>
            )}
            <button
              type="button"
              className="ml-auto px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-semibold cursor-pointer"
              onClick={() => dismissBrokenFile(file.key)}
            >
              Dismiss
            </button>
          </div>
        ) : (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-semibold cursor-pointer"
              onClick={() => reviewBrokenFile(file.key)}
            >
              Review
            </button>
          </div>
        )}
      </section>
    </div>,
    getHost(file.win),
  );
};
