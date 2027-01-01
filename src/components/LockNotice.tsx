import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lock } from "lucide-react";
import { surfacePortalTarget } from "../multiscreen/surfaceContext";
import { clearLockNotice, LOCK_NOTICE, useLockNotice, type LockNoticeState } from "../playerLock";

const SHOWN_FOR_MS = 3000;
const FADE_MS = 500;
const EDGE_PX = 8;
const BELOW_CURSOR_PX = 24;

const Notice: React.FC<{ notice: LockNoticeState }> = ({ notice }) => {
  const { id, x, y, win } = notice;
  const ref = useRef<HTMLDivElement | null>(null);
  const [isFading, setIsFading] = useState(false);
  const [place, setPlace] = useState({ left: x, top: y + BELOW_CURSOR_PX });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const below = y + BELOW_CURSOR_PX;
    setPlace({
      left: Math.max(EDGE_PX, Math.min(win.innerWidth - w - EDGE_PX, x - w / 2)),
      top: below + h + EDGE_PX > win.innerHeight ? Math.max(EDGE_PX, y - h - EDGE_PX) : below,
    });
  }, [x, y, win]);

  useEffect(() => {
    const fade = window.setTimeout(() => setIsFading(true), SHOWN_FOR_MS);
    const remove = window.setTimeout(() => clearLockNotice(id), SHOWN_FOR_MS + FADE_MS);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(remove);
    };
  }, [id]);

  return createPortal(
    <div
      ref={ref}
      role="status"
      data-lock-notice
      style={{ ...place, transitionDuration: `${FADE_MS}ms` }}
      className={`fixed z-[100000] flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-950/95 border border-amber-400/80 shadow-xl text-sm font-semibold text-amber-100 whitespace-nowrap pointer-events-none select-none transition-opacity ${
        isFading ? "opacity-0" : "opacity-100"
      }`}
    >
      <Lock className="w-4 h-4 text-amber-400" />
      {LOCK_NOTICE}
    </div>,
    surfacePortalTarget(win),
  );
};

/** Says below the mouse that a locked player is in the way of what was just clicked. */
export const LockNotice: React.FC = () => {
  const notice = useLockNotice();
  return notice && !notice.win.closed ? <Notice key={notice.id} notice={notice} /> : null;
};
