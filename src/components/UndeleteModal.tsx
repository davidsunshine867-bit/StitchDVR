import React, { useState, useEffect } from 'react';
import {
  RotateCcw,
  X,
  History,
  Check,
  ChevronDown,
  ChevronRight,
  CheckSquare,
  Square,
  Clock,
  Calendar,
  Tag,
  FolderOpen,
  Sparkles,
} from 'lucide-react';
import { DeleteRecord } from '../undeleteUtils';
import { formatDuration } from '../utils';

interface UndeleteModalProps<T> {
  isOpen: boolean;
  onClose: () => void;
  domain: 'flag' | 'session';
  history: DeleteRecord<T>[];
  onRecoverAll: (record: DeleteRecord<T>) => void;
  onRecoverSelected: (record: DeleteRecord<T>, selectedIds: Set<string>) => void;
  onUndoLast: () => void;
}

export default function UndeleteModal<T extends { id: string; title: string; category?: string; duration?: number; isPoint?: boolean; startMs?: number; notes?: string }>({
  isOpen,
  onClose,
  domain,
  history,
  onRecoverAll,
  onRecoverSelected,
  onUndoLast,
}: UndeleteModalProps<T>) {
  const [expandedRecordIds, setExpandedRecordIds] = useState<Set<string>>(new Set());
  const [selectedItemIdsByRecord, setSelectedItemIdsByRecord] = useState<Record<string, Set<string>>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const toggleExpand = (recordId: string) => {
    setExpandedRecordIds((prev) => {
      const next = new Set(prev);
      if (next.has(recordId)) next.delete(recordId);
      else next.add(recordId);
      return next;
    });
  };

  const toggleSelectItem = (recordId: string, itemId: string) => {
    setSelectedItemIdsByRecord((prev) => {
      const currentSet = new Set(prev[recordId] || []);
      if (currentSet.has(itemId)) currentSet.delete(itemId);
      else currentSet.add(itemId);
      return { ...prev, [recordId]: currentSet };
    });
  };

  const toggleSelectAllInRecord = (record: DeleteRecord<T>) => {
    setSelectedItemIdsByRecord((prev) => {
      const currentSet = prev[record.id] || new Set();
      if (currentSet.size === record.items.length) {
        return { ...prev, [record.id]: new Set() };
      } else {
        return { ...prev, [record.id]: new Set(record.items.map((i) => i.id)) };
      }
    });
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100060] flex items-center justify-center bg-black/80 p-4 animate-in fade-in duration-150 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] bg-zinc-900 border border-zinc-700/90 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden text-white font-sans animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 bg-zinc-950/90 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)]">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <span>Undelete & Recovery Manager</span>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-amber-950/80 text-amber-400 border border-amber-800">
                  {history.length} / 255 Deletes
                </span>
              </h3>
              <p className="text-xs text-zinc-400">
                Recover deleted {domain === 'flag' ? 'flags' : 'sessions'} in full or restore individual items. History is preserved and exported with config.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Toast */}
        {statusMessage && (
          <div className="bg-emerald-950/90 border-b border-emerald-500/40 text-emerald-300 px-4 py-1.5 text-xs flex items-center gap-2 shrink-0 animate-in fade-in">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Quick Undo Toolbar */}
        {history.length > 0 && (
          <div className="px-4 py-2.5 bg-zinc-950 border-b border-zinc-800/80 flex items-center justify-between shrink-0">
            <span className="text-xs text-zinc-400 flex items-center gap-1.5 font-mono">
              <History className="w-3.5 h-3.5 text-zinc-500" />
              <span>Most Recent: <strong>{history[0].title}</strong></span>
            </span>

            <button
              type="button"
              onClick={() => {
                onUndoLast();
                showStatus('Reversed last delete successfully!');
              }}
              className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <RotateCcw className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Reverse Last Delete</span>
            </button>
          </div>
        )}

        {/* Scrollable Delete Records History */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[58vh]">
          {history.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-zinc-500 space-y-3">
              <div className="p-4 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-600">
                <RotateCcw className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-zinc-300">No Delete History</h4>
                <p className="text-xs text-zinc-600 max-w-sm">
                  You have not deleted any {domain === 'flag' ? 'flags' : 'sessions'} in this session. When you delete items, they will appear here up to 255 commands deep.
                </p>
              </div>
            </div>
          ) : (
            history.map((record, rIdx) => {
              const isExpanded = expandedRecordIds.has(record.id);
              const selectedItemIds = selectedItemIdsByRecord[record.id] || new Set();
              const hasSelection = selectedItemIds.size > 0;
              const dateStr = new Date(record.timestamp).toLocaleDateString();
              const timeStr = new Date(record.timestamp).toLocaleTimeString();

              return (
                <div
                  key={record.id}
                  className="rounded-2xl bg-zinc-950/70 border border-zinc-800/80 overflow-hidden flex flex-col transition-colors hover:border-zinc-700"
                >
                  {/* Command Row Header */}
                  <div className="p-3 bg-zinc-900/60 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => toggleExpand(record.id)}
                        className="p-1 rounded text-zinc-400 hover:text-white cursor-pointer"
                        title={isExpanded ? 'Collapse items' : 'Expand individual items'}
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 truncate">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-amber-400">
                            #{rIdx + 1}
                          </span>
                          <span className="text-xs sm:text-sm font-bold text-white truncate">
                            {record.title}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.2 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700 shrink-0">
                            {record.items.length} {record.items.length === 1 ? 'item' : 'items'}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 flex items-center gap-1.5 mt-0.5">
                          <Calendar className="w-3 h-3 text-zinc-600" />
                          <span>{dateStr}</span>
                          <span>·</span>
                          <Clock className="w-3 h-3 text-zinc-600" />
                          <span>{timeStr}</span>
                        </div>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-2 shrink-0">
                      {isExpanded && hasSelection && (
                        <button
                          type="button"
                          onClick={() => {
                            onRecoverSelected(record, selectedItemIds);
                            showStatus(`Recovered ${selectedItemIds.size} selected items.`);
                          }}
                          className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black font-bold text-xs shadow-sm transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                          <span>Recover Selected ({selectedItemIds.size})</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onRecoverAll(record);
                          showStatus(`Recovered all ${record.items.length} items from command #${rIdx + 1}!`);
                        }}
                        className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 font-semibold text-xs transition-colors flex items-center gap-1 cursor-pointer"
                        title="Recover all items from this delete command"
                      >
                        <RotateCcw className="w-3 h-3 text-amber-400" />
                        <span>Recover All</span>
                      </button>
                    </div>
                  </div>

                  {/* Expanded Item list for individual recovery */}
                  {isExpanded && (
                    <div className="p-3 bg-zinc-950/40 border-t border-zinc-800/60 flex flex-col gap-2">
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 px-1">
                        <button
                          type="button"
                          onClick={() => toggleSelectAllInRecord(record)}
                          className="flex items-center gap-1.5 hover:text-white cursor-pointer font-medium"
                        >
                          {selectedItemIds.size === record.items.length ? (
                            <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-zinc-500" />
                          )}
                          <span>
                            {selectedItemIds.size === record.items.length
                              ? 'Deselect All'
                              : 'Select All in this Delete'}
                          </span>
                        </button>
                        <span>Select individual items to restore</span>
                      </div>

                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {record.items.map((item) => {
                          const isSelected = selectedItemIds.has(item.id);
                          return (
                            <div
                              key={item.id}
                              onClick={() => toggleSelectItem(record.id, item.id)}
                              className={`p-2 rounded-xl border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                                isSelected
                                  ? 'bg-zinc-900 border-emerald-500/70 text-white'
                                  : 'bg-zinc-900/60 border-zinc-800 hover:border-zinc-700 text-zinc-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1 truncate">
                                <div className="shrink-0 text-zinc-400">
                                  {isSelected ? (
                                    <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Square className="w-3.5 h-3.5 text-zinc-600" />
                                  )}
                                </div>
                                <span className="text-xs font-semibold truncate">
                                  {item.title}
                                </span>
                                {item.notes && (
                                  <span className="text-xs text-zinc-400 italic truncate min-w-0">
                                    ({item.notes})
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {item.category && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/60 flex items-center gap-1">
                                    <Tag className="w-2.5 h-2.5 text-emerald-400" />
                                    <span>{item.category}</span>
                                  </span>
                                )}

                                {item.duration !== undefined && (
                                  <span className="text-[10px] font-mono text-zinc-400">
                                    {formatDuration(item.duration)}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-zinc-950 border-t border-zinc-800 flex items-center justify-between shrink-0">
          <span className="text-xs text-zinc-500 font-mono">
            History buffer: Up to 255 commands deep
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
