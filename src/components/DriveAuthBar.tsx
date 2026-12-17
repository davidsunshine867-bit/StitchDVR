import React, { useMemo, useState } from "react";
import { HardDrive, Plus, Check, X, RefreshCw, Usb } from "lucide-react";
import { Album } from "../types";
import { SystemDriveInfo, isTauriDesktop } from "../platformFs";
import { useContextMenu } from "../context/ContextMenuContext";

interface DriveAuthBarProps {
  authorizedDrives: string[];
  expiredDrives?: string[];
  albums?: Album[];
  extraDrives?: string[];
  requiredDrives?: string[];
  highlight?: boolean;
  onAuthorizeDrive: (letter: string) => void | Promise<any>;
  onOpenDriveExplorer?: (driveRootOrLetter: string) => void;
  isDesktopMode?: boolean;
  systemDrives?: SystemDriveInfo[];
  isScanningDrives?: boolean;
  onRescanDrives?: () => void;
  onInteract?: () => void;
  showHint?: boolean;
  onClearHint?: () => void;
  className?: string;
}

export const DriveAuthBar: React.FC<DriveAuthBarProps> = ({
  authorizedDrives = [],
  expiredDrives = [],
  albums = [],
  extraDrives = [],
  requiredDrives = [],
  highlight = false,
  onAuthorizeDrive,
  onOpenDriveExplorer,
  isDesktopMode,
  systemDrives = [],
  isScanningDrives = false,
  onRescanDrives,
  onInteract,
  className = "",
}) => {
  const [isAddingCustom, setIsAddingCustom] = useState(false);
  const [customLetter, setCustomLetter] = useState("");
  const desktop = isDesktopMode ?? isTauriDesktop();
  const { openContextMenu } = useContextMenu();

  const driveLetters = useMemo(() => {
    const albumDirs = (albums || [])
      .flatMap((a) => a.directories || [])
      .map((d) => d.trim().match(/^([A-Za-z]):/)?.[1]?.toUpperCase())
      .filter(Boolean) as string[];

    return Array.from(
      new Set([
        "C",
        "D",
        "E",
        ...authorizedDrives.map((d) => d.toUpperCase()),
        ...expiredDrives.map((d) => d.toUpperCase()),
        ...extraDrives.map((d) => d.toUpperCase()),
        ...requiredDrives.map((d) => d.toUpperCase()),
        ...albumDirs,
      ]),
    ).sort();
  }, [authorizedDrives, expiredDrives, albums, extraDrives, requiredDrives]);

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const match = customLetter.trim().toUpperCase().match(/^([A-Z])/);
    if (!match) return;
    onInteract?.();
    onAuthorizeDrive(match[1]);
    setCustomLetter("");
    setIsAddingCustom(false);
  };

  if (desktop) {
    return (
      <div
        onClick={() => onInteract?.()}
        className={`flex flex-wrap items-center gap-2 border px-3 py-1.5 rounded-xl transition-all duration-300 ${
          highlight
            ? "border-blue-500 bg-blue-950/20 ring-2 ring-blue-500/50 shadow-[0_0_20px_rgba(59,130,246,0.45)]"
            : "border-zinc-800 bg-zinc-950/40"
        } ${className}`}
      >
        <div className="text-[10px] font-bold text-zinc-400 font-mono uppercase tracking-wider flex items-center gap-1.5 mr-1">
          <HardDrive
            className={`w-3.5 h-3.5 ${highlight ? "text-blue-300" : "text-emerald-400"}`}
          />
          <span>Drives:</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {systemDrives.length === 0 ? (
            <span className="text-[10px] font-mono text-zinc-500">
              {isScanningDrives ? "Scanning Windows drives..." : "No drives found"}
            </span>
          ) : (
            systemDrives.map((drv) => (
              <button
                key={drv.letter}
                type="button"
                onClick={() => {
                  onInteract?.();
                  if (onOpenDriveExplorer) {
                    onOpenDriveExplorer(drv.rootPath);
                  } else {
                    window.dispatchEvent(
                      new CustomEvent("stitch-open-drive-explorer", {
                        detail: { drive: drv.rootPath },
                      }),
                    );
                  }
                }}
                onContextMenu={(e) => {
                  onInteract?.();
                  openContextMenu(e, {
                    type: "drive",
                    path: drv.rootPath,
                    name: drv.label
                      ? `${drv.letter}: (${drv.label})`
                      : `${drv.letter}:`,
                    label: drv.label,
                    driveInfo: drv,
                    sourceView: "drive-auth-bar",
                    onOpenBrowse: () => {
                      if (onOpenDriveExplorer) {
                        onOpenDriveExplorer(drv.rootPath);
                      } else {
                        window.dispatchEvent(
                          new CustomEvent("stitch-open-drive-explorer", {
                            detail: { drive: drv.rootPath },
                          }),
                        );
                      }
                    },
                    onRefreshTarget: onRescanDrives,
                  });
                }}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-mono transition-all cursor-pointer active:scale-95 ${
                  drv.isRemovable
                    ? "bg-emerald-950/40 border-emerald-700/50 text-emerald-300 hover:bg-emerald-900/40"
                    : "bg-zinc-900 border-zinc-800 text-zinc-200 hover:text-white hover:border-zinc-700 hover:bg-zinc-800"
                }`}
                title={`Browse ${drv.rootPath}${drv.label ? ` (${drv.label})` : ""} (${drv.driveType}) · Right-click for drive options`}
              >
                {drv.isRemovable ? (
                  <Usb className="w-3 h-3 text-emerald-400 shrink-0" />
                ) : (
                  <HardDrive className="w-3 h-3 text-blue-400 shrink-0" />
                )}
                <span className="font-bold">{drv.letter}:</span>
                {drv.label && (
                  <span className="text-[9px] text-zinc-400 max-w-[90px] truncate font-sans">
                    {drv.label}
                  </span>
                )}
              </button>
            ))
          )}

          {onRescanDrives && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInteract?.();
                onRescanDrives();
              }}
              disabled={isScanningDrives}
              className="bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white rounded-lg border border-zinc-800 hover:border-zinc-700 px-2.5 py-1 text-[10px] font-mono leading-none transition-colors cursor-pointer active:scale-95 inline-flex items-center gap-1 disabled:opacity-50"
              title="Re-scan connected internal, USB, and SD card drives"
            >
              <RefreshCw
                className={`w-2.5 h-2.5 text-emerald-400 ${isScanningDrives ? "animate-spin" : ""}`}
              />
              <span>Re-Scan Drives</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={() => onInteract?.()}
      className={`flex flex-wrap items-center gap-2 border px-3 py-1.5 rounded-xl transition-all duration-300 ${
        highlight
          ? "border-blue-500 bg-blue-950/20 ring-2 ring-blue-500/50 shadow-[0_0_20px_rgba(59,130,246,0.45)]"
          : "border-zinc-800 bg-zinc-950/40"
      } ${className}`}
    >
      <div className="text-[10px] font-bold text-zinc-400 font-mono uppercase tracking-wider flex items-center gap-1.5 mr-1">
        <HardDrive
          className={`w-3.5 h-3.5 ${highlight ? "text-blue-300" : "text-blue-400"}`}
        />
        <span>Drive:</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {driveLetters.map((letter) => {
          const isAuth = authorizedDrives.some((d) => d.toUpperCase() === letter);
          const isExpired =
            !isAuth && expiredDrives.some((d) => d.toUpperCase() === letter);
          const isRequired =
            !isAuth && requiredDrives.some((d) => d.toUpperCase() === letter);

          return (
            <button
              key={letter}
              type="button"
              onClick={async () => {
                onInteract?.();
                if (isAuth && onOpenDriveExplorer) {
                  onOpenDriveExplorer(letter);
                } else {
                  const res = await onAuthorizeDrive(letter);
                  if (res === true && onOpenDriveExplorer) {
                    onOpenDriveExplorer(letter);
                  }
                }
              }}
              onContextMenu={(e) => {
                onInteract?.();
                openContextMenu(e, {
                  type: "drive",
                  path: `${letter}:\\`,
                  name: `Drive ${letter}:`,
                  sourceView: "drive-auth-bar",
                  onOpenBrowse: async () => {
                    if (isAuth && onOpenDriveExplorer) {
                      onOpenDriveExplorer(letter);
                    } else {
                      const res = await onAuthorizeDrive(letter);
                      if (res === true && onOpenDriveExplorer) {
                        onOpenDriveExplorer(letter);
                      }
                    }
                  },
                });
              }}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-mono transition-all group cursor-pointer active:scale-95 ${
                isAuth
                  ? "bg-emerald-950/40 border-emerald-900/40 text-emerald-400 hover:bg-emerald-900/20"
                  : isRequired || isExpired
                    ? "bg-amber-950/60 border-amber-500/70 text-amber-300 hover:bg-amber-900/40 shadow-[0_0_10px_rgba(245,158,11,0.22)]"
                    : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700 hover:bg-zinc-800"
              }`}
              title={
                isAuth
                  ? `Drive ${letter}: is Authorized. Click to browse folders & media.`
                  : isExpired
                    ? `Drive ${letter}: permission expired after reload/reboot. Click to re-authorize.`
                    : `Authorize local ${letter}: drive.`
              }
            >
              <span className="font-bold">{letter}:</span>
              <span className="text-[9px] opacity-90 font-sans">
                {isAuth ? "✓" : isExpired || isRequired ? "Re-Auth" : "Link"}
              </span>
            </button>
          );
        })}

        {isAddingCustom ? (
          <form
            onSubmit={handleCustomSubmit}
            className="flex items-center gap-1 bg-zinc-900 border border-zinc-700 rounded-lg px-1.5 py-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              maxLength={2}
              autoFocus
              value={customLetter}
              onChange={(e) =>
                setCustomLetter(e.target.value.replace(/[^a-zA-Z]/g, "").slice(0, 1).toUpperCase())
              }
              placeholder="F"
              className="w-6 bg-transparent text-white text-[10px] font-mono text-center uppercase focus:outline-none"
              aria-label="Custom drive letter"
            />
            <button
              type="submit"
              disabled={!/^[A-Z]$/i.test(customLetter.trim())}
              className="text-emerald-400 hover:text-emerald-300 disabled:opacity-30 p-0.5 cursor-pointer"
              title="Authorize drive letter"
            >
              <Check className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAddingCustom(false);
                setCustomLetter("");
              }}
              className="text-zinc-400 hover:text-white p-0.5 cursor-pointer"
              title="Cancel"
            >
              <X className="w-3 h-3" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => {
              onInteract?.();
              setIsAddingCustom(true);
            }}
            className="bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white rounded-lg border border-zinc-800 hover:border-zinc-700 px-2.5 py-1 text-[10px] font-mono leading-none transition-colors cursor-pointer active:scale-95 inline-flex items-center gap-1"
            title="Authorize custom drive letter"
          >
            <Plus className="w-2.5 h-2.5" />
            <span>Custom</span>
          </button>
        )}
      </div>
    </div>
  );
};
