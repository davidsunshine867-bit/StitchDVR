import React, { useState } from "react";
import {
  HelpCircle,
  X,
  Search,
  Check,
  Copy,
  Sparkles,
  Folder,
  FileText,
  Clock,
  HardDrive,
  Calendar,
  Layers,
  Zap,
} from "lucide-react";
import { safeCopyToClipboard } from "../utils";
import { useAppVersion } from "../config/version";

interface SearchHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectQuery?: (query: string) => void;
}

export default function SearchHelpModal({
  isOpen,
  onClose,
  onSelectQuery,
}: SearchHelpModalProps) {
  const { displayVersion: appDisplayVersion } = useAppVersion();
  const [activeTab, setActiveTab] = useState<
    "quick" | "operators" | "explorer" | "wildcards" | "action" | "examples"
  >("quick");
  const [copiedQuery, setCopiedQuery] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCopyOrApply = (queryText: string) => {
    if (onSelectQuery) {
      onSelectQuery(queryText);
      onClose();
    } else {
      void safeCopyToClipboard(queryText);
      setCopiedQuery(queryText);
      setTimeout(() => setCopiedQuery(null), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-zinc-900 border border-zinc-750 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div data-font-group="modal_headers" className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-950/70 font-group-hover-highlight">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-950/80 border border-blue-600/50 flex items-center justify-center text-blue-400">
              <Search className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                File Search Guide & Windows Explorer Operators
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-blue-950 border border-blue-700/60 text-blue-300">
                  {appDisplayVersion}
                </span>
              </h2>
              <p className="text-xs text-zinc-400">
                Master search operators, wildcards, Windows Explorer filters, and Car DVR timestamps.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Close Search Guide"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation & Content */}
        <div data-font-group="search_help_shortcuts" className="flex flex-col flex-1 overflow-hidden font-group-hover-highlight">
          <div className="flex items-center gap-1.5 px-6 pt-3 pb-2 border-b border-zinc-800 bg-zinc-900/90 overflow-x-auto text-xs font-mono">
          {[
            { id: "quick", label: "Quick Reference", icon: Zap },
            { id: "operators", label: "AND / OR / NOT", icon: Layers },
            { id: "wildcards", label: "Wildcards (*, ?)", icon: Sparkles },
            { id: "explorer", label: "Windows Filters", icon: HardDrive },
            { id: "action", label: "Car DVR Timestamps", icon: Clock },
            { id: "examples", label: "Interactive Examples", icon: Search },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                  isActive
                    ? "bg-blue-600 text-white font-medium shadow-sm"
                    : "bg-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-750"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-zinc-300 leading-relaxed font-sans max-h-[60vh]">
          {/* TAB 1: QUICK REFERENCE */}
          {activeTab === "quick" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                      Include ALL Words (AND)
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">Default Mode</span>
                  </div>
                  <p className="text-zinc-400 text-[11px]">
                    To require every word in a file or folder, separate them with spaces or <code className="text-emerald-300 bg-zinc-900 px-1 py-0.5 rounded">AND</code>:
                  </p>
                  <div
                    onClick={() => handleCopyOrApply('crash "gas station"')}
                    className="flex items-center justify-between bg-zinc-900/90 border border-zinc-750 hover:border-blue-500/80 p-2 rounded-lg cursor-pointer transition-colors group"
                  >
                    <code className="text-emerald-400 font-mono text-[11px]">crash &quot;gas station&quot;</code>
                    <span className="text-[10px] text-zinc-500 group-hover:text-blue-400 flex items-center gap-1">
                      <Copy className="w-3 h-3" /> Apply
                    </span>
                  </div>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-400"></span>
                      Match ANY Word (OR)
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">Alternative</span>
                  </div>
                  <p className="text-zinc-400 text-[11px]">
                    To match files with <em>any</em> of the words, use the <code className="text-blue-300 bg-zinc-900 px-1 py-0.5 rounded">OR</code> operator or <code className="text-blue-300 bg-zinc-900 px-1 py-0.5 rounded">|</code>:
                  </p>
                  <div
                    onClick={() => handleCopyOrApply('crash OR gas OR station')}
                    className="flex items-center justify-between bg-zinc-900/90 border border-zinc-750 hover:border-blue-500/80 p-2 rounded-lg cursor-pointer transition-colors group"
                  >
                    <code className="text-blue-400 font-mono text-[11px]">crash OR gas OR station</code>
                    <span className="text-[10px] text-zinc-500 group-hover:text-blue-400 flex items-center gap-1">
                      <Copy className="w-3 h-3" /> Apply
                    </span>
                  </div>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-purple-400"></span>
                      List Everything (Wildcard)
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">Show All</span>
                  </div>
                  <p className="text-zinc-400 text-[11px]">
                    To clear filters and display all files across all loaded folders, enter <code className="text-purple-300 bg-zinc-900 px-1 py-0.5 rounded">*</code> or <code className="text-purple-300 bg-zinc-900 px-1 py-0.5 rounded">*.*</code>:
                  </p>
                  <div
                    onClick={() => handleCopyOrApply('*.*')}
                    className="flex items-center justify-between bg-zinc-900/90 border border-zinc-750 hover:border-blue-500/80 p-2 rounded-lg cursor-pointer transition-colors group"
                  >
                    <code className="text-purple-400 font-mono text-[11px]">*.*</code>
                    <span className="text-[10px] text-zinc-500 group-hover:text-blue-400 flex items-center gap-1">
                      <Copy className="w-3 h-3" /> Apply
                    </span>
                  </div>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-red-400"></span>
                      Exclude Terms (NOT / -)
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">Negative Filter</span>
                  </div>
                  <p className="text-zinc-400 text-[11px]">
                    Exclude files containing specific keywords using <code className="text-red-300 bg-zinc-900 px-1 py-0.5 rounded">-</code> or <code className="text-red-300 bg-zinc-900 px-1 py-0.5 rounded">NOT</code>:
                  </p>
                  <div
                    onClick={() => handleCopyOrApply('incident -rear')}
                    className="flex items-center justify-between bg-zinc-900/90 border border-zinc-750 hover:border-blue-500/80 p-2 rounded-lg cursor-pointer transition-colors group"
                  >
                    <code className="text-red-400 font-mono text-[11px]">incident -rear</code>
                    <span className="text-[10px] text-zinc-500 group-hover:text-blue-400 flex items-center gap-1">
                      <Copy className="w-3 h-3" /> Apply
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-blue-950/40 border border-blue-800/50 rounded-xl p-3 flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <div className="text-[11px] text-blue-200">
                  <strong className="text-white">Pro-tip:</strong> You can mix multiple operators in one query! For example:{" "}
                  <code className="bg-blue-900/60 px-1.5 py-0.5 rounded font-mono text-white">
                    crash AND &quot;gas station&quot; -rear ext:mp4
                  </code>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: BOOLEAN OPERATORS */}
          {activeTab === "operators" && (
            <div className="space-y-4">
              <p className="text-zinc-300">
                You can structure precision queries combining multiple words and boolean logic just like in desktop search utilities:
              </p>

              <div className="space-y-3">
                <div className="bg-zinc-950/80 border border-zinc-800 p-3.5 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-emerald-300 font-mono">1. AND Operator (Must include ALL words)</span>
                    <span className="text-[10px] text-zinc-500">Syntax: AND, &amp;, +, or space</span>
                  </div>
                  <p className="text-zinc-400 text-[11px]">
                    If you want <strong className="text-zinc-200">&ldquo;crash&rdquo;</strong> and <strong className="text-zinc-200">&ldquo;gas&rdquo;</strong> and <strong className="text-zinc-200">&ldquo;station&rdquo;</strong> all included in the matching file or path:
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() => handleCopyOrApply('crash gas station')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-emerald-500 text-emerald-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>crash gas station</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                    <button
                      onClick={() => handleCopyOrApply('crash AND "gas station"')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-emerald-500 text-emerald-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>crash AND &quot;gas station&quot;</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                    <button
                      onClick={() => handleCopyOrApply('crash +gas +station')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-emerald-500 text-emerald-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>crash +gas +station</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                  </div>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800 p-3.5 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-blue-300 font-mono">2. OR Operator (Match ANY of the words)</span>
                    <span className="text-[10px] text-zinc-500">Syntax: OR, |</span>
                  </div>
                  <p className="text-zinc-400 text-[11px]">
                    If you want any file that contains <em>either</em> of those words:
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() => handleCopyOrApply('crash OR gas OR station')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-blue-500 text-blue-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>crash OR gas OR station</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                    <button
                      onClick={() => handleCopyOrApply('front | rear | side')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-blue-500 text-blue-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>front | rear | side</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                  </div>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800 p-3.5 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-red-300 font-mono">3. NOT / Negation (Exclude words)</span>
                    <span className="text-[10px] text-zinc-500">Syntax: NOT, -, !</span>
                  </div>
                  <p className="text-zinc-400 text-[11px]">
                    Exclude certain words or file types:
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() => handleCopyOrApply('crash -rear -parking')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-red-500 text-red-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>crash -rear -parking</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                    <button
                      onClick={() => handleCopyOrApply('incident NOT test')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-red-500 text-red-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>incident NOT test</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                  </div>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800 p-3.5 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-300 font-mono">4. Exact Phrase Quotes</span>
                    <span className="text-[10px] text-zinc-500">Syntax: &quot;exact phrase&quot;</span>
                  </div>
                  <p className="text-zinc-400 text-[11px]">
                    Preserves exact word order and spacing:
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() => handleCopyOrApply('"Shell Gas Station"')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-amber-500 text-amber-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>&quot;Shell Gas Station&quot;</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                    <button
                      onClick={() => handleCopyOrApply('"Red Light Incident"')}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-amber-500 text-amber-400 rounded-lg font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>&quot;Red Light Incident&quot;</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: WILDCARDS */}
          {activeTab === "wildcards" && (
            <div className="space-y-4">
              <p className="text-zinc-300">
                Wildcards allow flexible pattern matching when you only remember partial names, dates, or file extensions:
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-zinc-950/80 border border-zinc-800 p-3 rounded-xl space-y-1">
                  <span className="font-mono text-white font-semibold text-xs">* (Star Wildcard)</span>
                  <p className="text-zinc-400 text-[11px]">Matches zero or more arbitrary characters.</p>
                  <ul className="text-[11px] text-zinc-300 font-mono list-disc list-inside space-y-1 pt-1">
                    <li><code className="text-blue-300">*</code> or <code className="text-blue-300">*.*</code> : Lists all files</li>
                    <li><code className="text-blue-300">*.mp4</code> : All MP4 files</li>
                    <li><code className="text-blue-300">front*</code> : Starts with &quot;front&quot;</li>
                    <li><code className="text-blue-300">*crash*</code> : Contains &quot;crash&quot;</li>
                  </ul>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800 p-3 rounded-xl space-y-1">
                  <span className="font-mono text-white font-semibold text-xs">? (Question Mark Wildcard)</span>
                  <p className="text-zinc-400 text-[11px]">Matches exactly one character.</p>
                  <ul className="text-[11px] text-zinc-300 font-mono list-disc list-inside space-y-1 pt-1">
                    <li><code className="text-emerald-300">cam?_front</code> : Matches cam1, cam2</li>
                    <li><code className="text-emerald-300">2024_0?_*</code> : Matches Jan-Sep 2024</li>
                    <li><code className="text-emerald-300">clip_???</code> : Matches clip_001, etc.</li>
                  </ul>
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Try Wildcard Samples:</span>
                <div className="flex flex-wrap gap-2">
                  {["*.*", "*.mp4", "front*", "cam?_front", "2024_08_??_*"].map((pattern) => (
                    <button
                      key={pattern}
                      onClick={() => handleCopyOrApply(pattern)}
                      className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 hover:border-blue-500 rounded-lg text-blue-400 font-mono text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>{pattern}</span>
                      <Copy className="w-3 h-3 text-zinc-600" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: WINDOWS EXPLORER PROPERTY FILTERS */}
          {activeTab === "explorer" && (
            <div className="space-y-4">
              <p className="text-zinc-300">
                You can filter files by specific Windows Explorer attributes using prefix filters:
              </p>

              <div className="space-y-2.5">
                {[
                  {
                    filter: "name: / filename: / file:",
                    desc: "Restricts search specifically to the file name, ignoring folder names.",
                    example: "name:front*.mp4",
                  },
                  {
                    filter: "folder: / path: / dir:",
                    desc: "Restricts search specifically to the directory/folder path.",
                    example: 'folder:"Road Trip 2024"',
                  },
                  {
                    filter: "ext: / extension:",
                    desc: "Filters by file extension (e.g. mp4, mov, jpg, png).",
                    example: "ext:mp4",
                  },
                  {
                    filter: "kind: / type: / is:",
                    desc: "Filters by media type: video or photo/image.",
                    example: "kind:video",
                  },
                  {
                    filter: "size: / filesize:",
                    desc: "Filter by file size. Supports >, <, >=, <=, or Windows presets (tiny, small, medium, large, huge, gigantic).",
                    example: "size:>100MB",
                  },
                  {
                    filter: "duration: / length: / len:",
                    desc: "Filter by video runtime. Supports >, <, or presets (veryshort, short, medium, long).",
                    example: "duration:>1m",
                  },
                  {
                    filter: "date: / year: / month:",
                    desc: "Filter by recording date. Supports year:2024, date:today, date:thismonth, or date:2024-05-12.",
                    example: "year:2024",
                  },
                ].map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-zinc-950/80 border border-zinc-800 p-3 rounded-xl flex items-center justify-between gap-4"
                  >
                    <div className="space-y-0.5">
                      <code className="text-amber-400 font-mono text-xs font-semibold">{item.filter}</code>
                      <p className="text-zinc-400 text-[11px]">{item.desc}</p>
                    </div>
                    <button
                      onClick={() => handleCopyOrApply(item.example)}
                      className="px-2.5 py-1 bg-zinc-900 border border-zinc-750 hover:border-amber-500 text-amber-300 font-mono text-[11px] rounded-lg shrink-0 flex items-center gap-1.5 cursor-pointer"
                      title="Apply filter to search"
                    >
                      <span>{item.example}</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: CAR DVR TIMESTAMPS */}
          {activeTab === "action" && (
            <div className="space-y-4">
              <div className="bg-zinc-950/80 border border-zinc-800 p-4 rounded-xl space-y-2">
                <span className="font-semibold text-white flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-400" />
                  Car DVR Smart Action Time Capture & Pre-Roll Jump
                </span>
                <p className="text-zinc-400 text-[11px] leading-relaxed">
                  Stitch DVR automatically detects incident timestamps embedded in your filenames, folders, or search query (e.g. <code className="text-emerald-400 font-mono">1m14s</code>, <code className="text-emerald-400 font-mono">1m22s_h265</code>, <code className="text-emerald-400 font-mono">01:14</code>).
                </p>
                <p className="text-zinc-400 text-[11px] leading-relaxed">
                  When clicking a search result with a timestamp, Stitch DVR jumps straight to that moment with an automated <strong>3-second safety pre-roll buffer</strong> so you never miss what happened right before the incident!
                </p>
              </div>

              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Example Action Queries:</span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {[
                    { label: "Crash with timestamp", query: "crash at 1m22s" },
                    { label: "Incident with colon time", query: "incident at 01:14" },
                    { label: "Timestamp with codec tag", query: "1m22s_h265" },
                    { label: "Timestamp with seconds", query: "accident at 45s" },
                  ].map((item, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleCopyOrApply(item.query)}
                      className="p-2.5 bg-zinc-950 border border-zinc-800 hover:border-emerald-500 text-left rounded-xl flex items-center justify-between cursor-pointer group"
                    >
                      <div>
                        <div className="text-[11px] text-zinc-400">{item.label}</div>
                        <div className="text-emerald-400 font-mono text-xs font-medium">{item.query}</div>
                      </div>
                      <span className="text-[10px] text-zinc-600 group-hover:text-emerald-400 flex items-center gap-1 font-mono">
                        <Copy className="w-3 h-3" /> Apply
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: INTERACTIVE EXAMPLES */}
          {activeTab === "examples" && (
            <div className="space-y-3">
              <p className="text-zinc-300">
                Click any recipe below to instantly load and execute it in your search bar:
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {[
                  {
                    title: "List All Media",
                    query: "*.*",
                    desc: "Clear search filters and show all files",
                    color: "text-purple-400",
                  },
                  {
                    title: "All MP4 Video Clips",
                    query: "ext:mp4",
                    desc: "Show only MP4 videos across folders",
                    color: "text-blue-400",
                  },
                  {
                    title: "Crash & Gas Station (ALL words)",
                    query: 'crash AND "gas station"',
                    desc: "Files containing both crash and gas station",
                    color: "text-emerald-400",
                  },
                  {
                    title: "Front OR Rear (ANY word)",
                    query: "front OR rear",
                    desc: "Files containing either front or rear camera",
                    color: "text-blue-400",
                  },
                  {
                    title: "Incident Exclude Rear",
                    query: "incident -rear",
                    desc: "Files with incident but without rear camera",
                    color: "text-red-400",
                  },
                  {
                    title: "Large MP4 Files (>100MB)",
                    query: "ext:mp4 size:>100MB",
                    desc: "Find long or high-bitrate video clips",
                    color: "text-amber-400",
                  },
                  {
                    title: "Videos Longer Than 1 Min",
                    query: "kind:video duration:>1m",
                    desc: "Filter videos longer than 60 seconds",
                    color: "text-emerald-400",
                  },
                  {
                    title: "Files from Year 2024",
                    query: "year:2024",
                    desc: "Clips recorded in the year 2024",
                    color: "text-indigo-400",
                  },
                  {
                    title: "Incident with Action Time",
                    query: "T-Bone at 1m14s",
                    desc: "Seeks to 1m14s with 3-sec safety pre-roll",
                    color: "text-emerald-400",
                  },
                  {
                    title: "Wildcard Camera Multi-Angle",
                    query: "cam?_*.mp4",
                    desc: "Matches cam1_front, cam2_rear, etc.",
                    color: "text-cyan-400",
                  },
                ].map((item, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleCopyOrApply(item.query)}
                    className="p-3 bg-zinc-950 border border-zinc-800 hover:border-blue-500 rounded-xl text-left flex flex-col justify-between gap-2 cursor-pointer transition-all hover:bg-zinc-900/60 group"
                  >
                    <div>
                      <div className="font-semibold text-white text-xs">{item.title}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{item.desc}</div>
                    </div>
                    <div className="flex items-center justify-between border-t border-zinc-850 pt-2 w-full">
                      <code className={`${item.color} font-mono text-[11px]`}>{item.query}</code>
                      <span className="text-[10px] text-zinc-500 group-hover:text-blue-400 font-mono flex items-center gap-1">
                        <Check className="w-3 h-3" /> Apply
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between text-xs text-zinc-400 font-mono">
          <span>StitchDVR Search Engine {appDisplayVersion}</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white transition-colors cursor-pointer font-sans text-xs font-medium"
          >
            Close Guide
          </button>
        </div>
      </div>
    </div>
  );
}
