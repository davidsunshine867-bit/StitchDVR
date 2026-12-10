import React, { useState } from "react";
import {
  X,
  BookOpen,
  Copy,
  Check,
  Code,
  Sparkles,
  Clock,
  Calendar,
  Layers,
  Zap,
} from "lucide-react";
import { safeCopyToClipboard } from "../utils";

interface ClockFormulaHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyPreset: (formula: string) => void;
  currentFormula?: string;
  timestamp?: number;
}

interface TokenDoc {
  token: string;
  label: string;
  example: string;
  description: string;
  category: "date" | "time" | "precision" | "special";
}

const TOKEN_DOCS: TokenDoc[] = [
  // Date Tokens
  { token: "{YYYY}", label: "4-Digit Year", example: "2024", description: "Full four-digit year", category: "date" },
  { token: "{YY}", label: "2-Digit Year", example: "24", description: "Last two digits of year", category: "date" },
  { token: "{MMMM}", label: "Full Month", example: "August", description: "Full month name in English", category: "date" },
  { token: "{MMM}", label: "Short Month", example: "Aug", description: "Three-letter month abbreviation", category: "date" },
  { token: "{MM}", label: "2-Digit Month", example: "08", description: "Zero-padded month (01-12)", category: "date" },
  { token: "{M}", label: "1-Digit Month", example: "8", description: "Unpadded month (1-12)", category: "date" },
  { token: "{DD}", label: "2-Digit Day", example: "05", description: "Zero-padded day of month (01-31)", category: "date" },
  { token: "{D}", label: "1-Digit Day", example: "5", description: "Unpadded day of month (1-31)", category: "date" },
  { token: "{dddd}", label: "Full Weekday", example: "Friday", description: "Full weekday name", category: "date" },
  { token: "{ddd}", label: "Short Weekday", example: "Fri", description: "Three-letter weekday abbreviation", category: "date" },

  // Time Tokens
  { token: "{HH}", label: "24-Hour (Padded)", example: "14", description: "24-hour format zero-padded (00-23)", category: "time" },
  { token: "{H}", label: "24-Hour (Unpadded)", example: "14", description: "24-hour format (0-23)", category: "time" },
  { token: "{hh}", label: "12-Hour (Padded)", example: "02", description: "12-hour format zero-padded (01-12)", category: "time" },
  { token: "{h}", label: "12-Hour (Unpadded)", example: "2", description: "12-hour format (1-12)", category: "time" },
  { token: "{mm}", label: "Minutes (Padded)", example: "07", description: "Zero-padded minutes (00-59)", category: "time" },
  { token: "{m}", label: "Minutes (Unpadded)", example: "7", description: "Unpadded minutes (0-59)", category: "time" },
  { token: "{ss}", label: "Seconds (Padded)", example: "39", description: "Zero-padded seconds (00-59)", category: "time" },
  { token: "{s}", label: "Seconds (Unpadded)", example: "39", description: "Unpadded seconds (0-59)", category: "time" },
  { token: "{A}", label: "AM / PM", example: "PM", description: "Uppercase AM or PM", category: "time" },
  { token: "{a}", label: "am / pm", example: "pm", description: "Lowercase am or pm", category: "time" },

  // Decimal Accuracy & Sub-Seconds
  { token: "{cs}", label: "Centiseconds (1/100s)", example: "45", description: "Centiseconds (00-99) as on Timex digital watches", category: "precision" },
  { token: "{ms}", label: "Milliseconds (1/1000s)", example: "450", description: "Three-digit milliseconds (000-999)", category: "precision" },
  { token: "{d1}", label: "Tenth of Second", example: "4", description: "Single decimal tenth of a second (0-9)", category: "precision" },
  { token: "{frame}", label: "Video Frame", example: "14", description: "Frame number within current second based on video FPS", category: "precision" },

  // Special Tokens
  { token: "{tz}", label: "Timezone", example: "EDT", description: "Timezone short code or offset", category: "special" },
  { token: "{epoch}", label: "Unix Epoch (ms)", example: "1727725839000", description: "Raw milliseconds timestamp", category: "special" },
  { token: "{iso}", label: "ISO 8601", example: "2024-08-25T14:07:39", description: "Standard ISO timestamp", category: "special" },
];

export const FORMULA_PRESETS: { name: string; formula: string; description: string }[] = [
  {
    name: "Classic Broadcast High-Precision",
    formula: "{YYYY}-{MM}-{DD} {HH}:{mm}:{ss}.{cs}",
    description: "ISO date with 24-hour time and Timex centiseconds accuracy",
  },
  {
    name: "Timex Digital 80s Watch",
    formula: "{ddd} {MM}-{DD}  {h}:{mm}:{ss}.{cs} {A}",
    description: "Classic sports watch display with weekday and 1/100s chrono",
  },
  {
    name: "Aviation Telemetry HUD",
    formula: "ZULU {HH}:{mm}:{ss}.{ms}Z  |  {YYYY}.{MM}.{DD}",
    description: "Cockpit military aviation flight timestamp format",
  },
  {
    name: "Cinema Production Slate",
    formula: "{dddd}, {MMMM} {D}, {YYYY} • {HH}:{mm}:{ss}:{frame}",
    description: "Full weekday, written date, and frame-accurate SMPTE code",
  },
  {
    name: "Clean Minimalist 12-Hour",
    formula: "{h}:{mm}:{ss} {A}",
    description: "Simple, ultra-clean clock readout",
  },
  {
    name: "Scientific Lab Timestamp",
    formula: "T+[{YYYY}-{MM}-{DD}] {HH}:{mm}:{ss}.{ms}",
    description: "High-precision millisecond laboratory testbench timestamp",
  },
  {
    name: "European Railway Standard",
    formula: "{DD}.{MM}.{YYYY} - {HH}:{mm}:{ss}",
    description: "Standard continental European railway clock format",
  },
];

export function parseCustomFormula(
  formula: string,
  timestamp: number,
  fps: number = 30
): string {
  if (!formula) return "";
  if (!timestamp || isNaN(timestamp) || !isFinite(timestamp) || timestamp <= 0) return formula;

  const d = new Date(timestamp);
  const validFps = fps > 0 ? fps : 30;

  const year4 = String(d.getFullYear());
  const year2 = String(d.getFullYear()).slice(-2);
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const monthShorts = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const weekdayShorts = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const monthIdx = d.getMonth();
  const month4 = monthNames[monthIdx];
  const month3 = monthShorts[monthIdx];
  const month2 = String(monthIdx + 1).padStart(2, "0");
  const month1 = String(monthIdx + 1);

  const day2 = String(d.getDate()).padStart(2, "0");
  const day1 = String(d.getDate());

  const dayOfWeek = d.getDay();
  const weekday4 = weekdayNames[dayOfWeek];
  const weekday3 = weekdayShorts[dayOfWeek];

  const rawHours = d.getHours();
  const hour24_2 = String(rawHours).padStart(2, "0");
  const hour24_1 = String(rawHours);

  const rawHour12 = rawHours % 12 || 12;
  const hour12_2 = String(rawHour12).padStart(2, "0");
  const hour12_1 = String(rawHour12);

  const min2 = String(d.getMinutes()).padStart(2, "0");
  const min1 = String(d.getMinutes());

  const sec2 = String(d.getSeconds()).padStart(2, "0");
  const sec1 = String(d.getSeconds());

  const rawMs = d.getMilliseconds();
  const ms3 = String(rawMs).padStart(3, "0");
  const cs2 = String(Math.floor(rawMs / 10)).padStart(2, "0");
  const d1 = String(Math.floor(rawMs / 100));

  const exactMs = Math.max(0, timestamp - Math.floor(timestamp / 1000) * 1000);
  const frameDurationMs = 1000 / validFps;
  const maxFrame = Math.max(1, Math.round(validFps) - 1);
  const frameIndex = Math.min(maxFrame, Math.max(0, Math.floor((exactMs + Math.min(0.05, frameDurationMs * 0.05)) / frameDurationMs)));
  const frameNum = String(frameIndex).padStart(2, "0");
  const ampmUpper = rawHours >= 12 ? "PM" : "AM";
  const ampmLower = rawHours >= 12 ? "pm" : "am";

  // Timezone abbreviation
  let tzStr = "";
  try {
    const tzMatch = d.toLocaleTimeString("en-us", { timeZoneName: "short" }).split(" ");
    tzStr = tzMatch[tzMatch.length - 1] || "";
  } catch {
    tzStr = "UTC";
  }

  let res = formula;
  res = res.replace(/\{YYYY\}/g, year4);
  res = res.replace(/\{YY\}/g, year2);
  res = res.replace(/\{MMMM\}/g, month4);
  res = res.replace(/\{MMM\}/g, month3);
  res = res.replace(/\{MM\}/g, month2);
  res = res.replace(/\{M\}/g, month1);
  res = res.replace(/\{DD\}/g, day2);
  res = res.replace(/\{D\}/g, day1);
  res = res.replace(/\{dddd\}/g, weekday4);
  res = res.replace(/\{ddd\}/g, weekday3);
  res = res.replace(/\{HH\}/g, hour24_2);
  res = res.replace(/\{H\}/g, hour24_1);
  res = res.replace(/\{hh\}/g, hour12_2);
  res = res.replace(/\{h\}/g, hour12_1);
  res = res.replace(/\{mm\}/g, min2);
  res = res.replace(/\{m\}/g, min1);
  res = res.replace(/\{ss\}/g, sec2);
  res = res.replace(/\{s\}/g, sec1);
  res = res.replace(/\{cs\}/g, cs2);
  res = res.replace(/\{ms\}/g, ms3);
  res = res.replace(/\{mmm\}/g, ms3);
  res = res.replace(/\{d1\}/g, d1);
  res = res.replace(/\{frame\}/g, frameNum);
  res = res.replace(/\{fps\}/g, String(validFps));
  res = res.replace(/\{A\}/g, ampmUpper);
  res = res.replace(/\{AA\}/g, ampmUpper);
  res = res.replace(/\{ampm\}/g, ampmUpper);
  res = res.replace(/\{a\}/g, ampmLower);
  res = res.replace(/\{tz\}/g, tzStr);
  res = res.replace(/\{epoch\}/g, String(timestamp));
  res = res.replace(/\{iso\}/g, d.toISOString().replace(/\.\d+Z$/, ""));

  return res;
}

export const ClockFormulaHelpModal: React.FC<ClockFormulaHelpModalProps> = ({
  isOpen,
  onClose,
  onApplyPreset,
  currentFormula = "{YYYY}-{MM}-{DD} {HH}:{mm}:{ss}.{cs}",
  timestamp = Date.now(),
}) => {
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"presets" | "tokens" | "tester">("presets");
  const [testFormula, setTestFormula] = useState(currentFormula);

  const handleCopy = (token: string) => {
    void safeCopyToClipboard(token);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 1500);
  };

  if (!isOpen) return null;

  const testEvaluated = parseCustomFormula(testFormula, timestamp);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[250] bg-black/80 flex items-center justify-center p-4"
    >
      <div className="bg-zinc-900 border border-zinc-750 rounded-2xl max-w-2xl w-full shadow-2xl flex flex-col max-h-[85vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150 font-sans text-xs">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 bg-zinc-950 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold text-white">
              Clock Formula Guide & Token Reference
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-5 pt-3 bg-zinc-950/60 border-b border-zinc-800 shrink-0">
          {[
            { id: "presets", label: "Popular Formula Presets", icon: Sparkles },
            { id: "tokens", label: "All Format Tokens (Reference)", icon: Code },
            { id: "tester", label: "Live Interactive Formula Tester", icon: Zap },
          ].map((t) => {
            const Icon = t.icon;
            const isSel = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as any)}
                className={`flex items-center gap-1.5 px-3 py-2 border-b-2 font-medium transition-all cursor-pointer ${
                  isSel
                    ? "border-amber-400 text-amber-300 font-bold"
                    : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Modal Content */}
        <div className="p-5 overflow-y-auto space-y-4 text-zinc-300 flex-1">
          {activeTab === "presets" && (
            <div className="space-y-3">
              <p className="text-zinc-400 leading-relaxed text-[11px]">
                Click <b>Apply</b> on any preset below to immediately set it as your video clock formula. You can also customize tokens or add custom text/brackets.
              </p>

              <div className="grid grid-cols-1 gap-2.5">
                {FORMULA_PRESETS.map((preset, idx) => {
                  const preview = parseCustomFormula(preset.formula, timestamp);
                  return (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 hover:border-amber-500/50 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 group"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white text-xs">{preset.name}</span>
                          <code className="text-[10px] font-mono text-amber-400/90 bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-800/40">
                            {preset.formula}
                          </code>
                        </div>
                        <div className="text-[11px] font-mono text-emerald-400 font-semibold truncate">
                          Preview: {preview}
                        </div>
                        <div className="text-[10px] text-zinc-500">{preset.description}</div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => {
                            onApplyPreset(preset.formula);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-mono font-bold text-xs shadow-md transition-all cursor-pointer active:scale-95 flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Apply</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "tokens" && (
            <div className="space-y-4">
              <p className="text-zinc-400 leading-relaxed text-[11px]">
                Combine any tokens in curly braces <code>{`{...}`}</code> with your own text, separators, colons, slashes, or brackets. Click any token pill to copy it.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TOKEN_DOCS.map((doc, idx) => (
                  <div
                    key={idx}
                    onClick={() => handleCopy(doc.token)}
                    className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800 hover:border-zinc-700 hover:bg-zinc-850/70 transition-all cursor-pointer flex items-center justify-between gap-2 group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <code className="font-mono font-bold text-amber-400 text-xs bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-800/40 group-hover:text-amber-300">
                          {doc.token}
                        </code>
                        <span className="font-semibold text-white text-[11px] truncate">
                          {doc.label}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 mt-0.5 truncate">
                        {doc.description}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[11px] font-mono text-emerald-400 block font-bold">
                        {doc.example}
                      </span>
                      <span className="text-[9px] text-zinc-500 group-hover:text-zinc-300">
                        {copiedToken === doc.token ? "Copied!" : "Click to copy"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "tester" && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-mono font-semibold text-zinc-300 block">
                  Interactive Formula String:
                </label>
                <input
                  type="text"
                  value={testFormula}
                  onChange={(e) => setTestFormula(e.target.value)}
                  placeholder="e.g. {YYYY}-{MM}-{DD} {HH}:{mm}:{ss}.{cs}"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              {/* Live Preview Box */}
              <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 block">
                  Live Evaluated Output:
                </span>
                <div className="text-lg font-mono font-bold text-amber-400 break-all">
                  {testEvaluated || <span className="text-zinc-600 italic">Empty output</span>}
                </div>
              </div>

              {/* Quick token insert buttons */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-mono text-zinc-400 block">
                  Click to insert format token into formula:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {["{YYYY}", "{MM}", "{DD}", "{dddd}", "{HH}", "{mm}", "{ss}", "{cs}", "{ms}", "{A}", "{frame}"].map((tok) => (
                    <button
                      key={tok}
                      type="button"
                      onClick={() => setTestFormula((prev) => `${prev} ${tok}`.trim())}
                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white font-mono text-[11px] transition-colors cursor-pointer border border-zinc-700"
                    >
                      +{tok}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    onApplyPreset(testFormula);
                    onClose();
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold font-mono text-xs shadow-md transition-all cursor-pointer active:scale-95"
                >
                  Apply This Formula to Clock
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between shrink-0 text-zinc-400 text-[11px]">
          <span>Centiseconds ({`{cs}`}) provides 1/100s precision as found on Timex sports watches.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default ClockFormulaHelpModal;
