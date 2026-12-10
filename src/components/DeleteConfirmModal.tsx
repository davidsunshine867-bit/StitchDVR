import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Trash2, X, Calendar, Clock, Film, Image as ImageIcon, Tag, FolderOpen } from 'lucide-react';
import { formatDuration } from '../utils';

export interface DeleteItemPreview {
  id: string;
  title: string;
  category?: string;
  dateStr?: string;
  timeStr?: string;
  duration?: number;
  isPoint?: boolean;
  folderName?: string;
  notes?: string;
  fileCount?: number;
}

interface DeleteConfirmModalProps {
  isOpen: boolean;
  title?: string;
  itemType: 'flag' | 'session';
  items: DeleteItemPreview[];
  onConfirm: () => void;
  onCancel: () => void;
}

export default function DeleteConfirmModal({
  isOpen,
  title,
  itemType,
  items,
  onConfirm,
  onCancel,
}: DeleteConfirmModalProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const scrollDirectionRef = useRef<'down' | 'up'>('down');

  // Slow auto-scroll up and down if there are too many items to show
  useEffect(() => {
    if (!isOpen) return;

    const el = scrollContainerRef.current;
    if (!el) return;

    let animFrame: number;
    let lastTime = performance.now();

    const scrollLoop = (time: number) => {
      const dt = (time - lastTime) / 1000;
      lastTime = time;

      if (!isHovered && el) {
        const maxScroll = el.scrollHeight - el.clientHeight;
        if (maxScroll > 15) {
          // Slow, smooth scroll speed (~24px per second)
          const speed = 24;
          if (scrollDirectionRef.current === 'down') {
            el.scrollTop += speed * dt;
            if (el.scrollTop >= maxScroll - 1) {
              scrollDirectionRef.current = 'up';
            }
          } else {
            el.scrollTop -= speed * dt;
            if (el.scrollTop <= 1) {
              scrollDirectionRef.current = 'down';
            }
          }
        }
      }

      animFrame = requestAnimationFrame(scrollLoop);
    };

    animFrame = requestAnimationFrame(scrollLoop);
    return () => cancelAnimationFrame(animFrame);
  }, [isOpen, isHovered, items.length]);

  if (!isOpen) return null;

  const count = items.length;
  const heading = title || (count === 1 ? `Confirm Deleting ${itemType === 'flag' ? 'Flag' : 'Session'}` : `Confirm Deleting ${count} ${itemType === 'flag' ? 'Flags' : 'Sessions'}`);

  return (
    <div
      className="fixed inset-0 z-[100050] flex items-center justify-center bg-black/80 p-4 animate-in fade-in duration-150 select-none"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-xl max-h-[85vh] bg-zinc-900 border border-zinc-700/90 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden text-white font-sans animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 bg-zinc-950/90 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 shadow-[0_0_12px_rgba(239,68,68,0.25)]">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <span>{heading}</span>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-red-950/80 text-red-400 border border-red-800">
                  {count} {count === 1 ? 'item' : 'items'}
                </span>
              </h3>
              <p className="text-xs text-zinc-400">
                This action will remove the selected {itemType === 'flag' ? 'flag(s)' : 'session(s)'}. You can undo this anytime from the Undelete menu.
              </p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable list of items to be deleted with slow auto-scroll */}
        <div
          ref={scrollContainerRef}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          className="flex-1 overflow-y-auto p-4 space-y-2 max-h-[48vh] bg-zinc-950/40 relative"
          style={{ scrollBehavior: 'auto' }}
        >
          {items.map((item, idx) => (
            <div
              key={item.id || idx}
              className="p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 hover:border-zinc-700 flex flex-col gap-1.5 transition-colors"
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0 flex-1 truncate">
                  <span className="text-xs font-mono font-bold text-zinc-500 w-5 shrink-0">
                    #{idx + 1}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-zinc-100 truncate">
                    {item.title}
                  </span>
                  {item.notes && (
                    <span className="text-xs text-zinc-400 italic truncate min-w-0">
                      ({item.notes})
                    </span>
                  )}
                </div>

                {item.category && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/60 shrink-0 flex items-center gap-1">
                    <Tag className="w-2.5 h-2.5 text-emerald-400" />
                    <span>{item.category}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-zinc-400 flex-wrap pl-7">
                {item.dateStr && (
                  <span className="flex items-center gap-1 font-mono text-zinc-300">
                    <Calendar className="w-3 h-3 text-zinc-500" />
                    <span>{item.dateStr}</span>
                  </span>
                )}

                {item.timeStr && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="flex items-center gap-1 font-mono text-zinc-300">
                      <Clock className="w-3 h-3 text-zinc-500" />
                      <span>{item.timeStr}</span>
                    </span>
                  </>
                )}

                {item.duration !== undefined && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-blue-950/80 text-blue-300 border border-blue-800">
                      {item.isPoint ? 'Point 3s' : `Duration ${formatDuration(item.duration)}`}
                    </span>
                  </>
                )}

                {item.folderName && (
                  <span className="flex items-center gap-1 text-[10px] font-mono px-2 py-0.2 rounded bg-zinc-950 text-blue-300 border border-blue-900/50 truncate max-w-[150px]">
                    <FolderOpen className="w-2.5 h-2.5 text-blue-400" />
                    <span className="truncate">{item.folderName}</span>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Footer controls */}
        <div className="p-4 bg-zinc-950 border-t border-zinc-800 flex items-center justify-between shrink-0">
          <span className="text-xs text-zinc-500 font-mono">
            {isHovered ? 'Auto-scroll paused (hovering)' : 'Auto-scrolling preview list'}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 active:scale-95 text-xs font-bold text-white shadow-[0_0_15px_rgba(239,68,68,0.4)] transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Confirm Delete</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
