import React, { useRef } from "react";

/**
 * Keeps a screen in the page while another one is shown, so that it opens at once.
 *
 * While it is not in use it holds on to what it drew last: the program redraws all the time during
 * playback, and a hidden screen must not cost anything then. It is brought up to date when it is
 * opened, or when `version` changes.
 */
export const ReadyView: React.FC<{
  /** On screen, here or in its own window. */
  isInUse: boolean;
  /** Shown in the main window. */
  isShown: boolean;
  /** Being made ready: it is laid out at its real size, unseen, so that pictures load too. */
  isPreparing: boolean;
  version: string | number;
  /** For the time that it is shown. */
  className: string;
  children: React.ReactNode;
}> = ({ isInUse, isShown, isPreparing, version, className, children }) => {
  const key = `${version}|${isInUse}|${isPreparing}`;
  const keptRef = useRef<{ key: string; node: React.ReactNode } | null>(null);
  if (isInUse || keptRef.current?.key !== key) keptRef.current = { key, node: children };
  // Fully hidden afterwards: even an unseen screen over the video could take it off its own graphics layer.
  return (
    <div className={isShown ? className : isPreparing ? "ready-view-preparing flex flex-col" : "hidden"}>
      {keptRef.current!.node}
    </div>
  );
};
