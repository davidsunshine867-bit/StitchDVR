import React, { useState } from "react";
import {
  HelpCircle,
  X,
  Code,
  Sparkles,
  Copy,
  Check,
  Clock,
  Zap,
  Info,
  Layers,
  Calendar,
  Eye,
} from "lucide-react";
import {
  CLOCK_FORMULA_TOKENS,
  FORMULA_PRESETS,
  formatWithCustomFormula,
} from "../clockUtils";
import { safeCopyToClipboard } from "../utils";

export interface ClockFormulaGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentFormula: string;
  onApplyFormula: (formula: string) => void;
  fps?: number;
}

export const ClockFormulaGuideModal: React.FC<ClockFormulaGuideModalProps> = ({
  isOpen,
  onClose,
  currentFormula,
  onApplyFormula,
  fps = 30,
}) => {
  const [testFormula, setTestFormula] = useState(currentFormula);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [copiedFormula, setCopiedFormula] = useState(false);

  // Live preview time
  const now = Date.now();
  const livePreview = formatWithCustomFormula(now, testFormula, fps);

  const handleCopyToken = (token: string) => {
    void safeCopyToClipboard(token);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 1500);
  };

  const handleInsertToken = (token: string) => {
    setTestFormula((prev) => `${prev} ${token}`);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[150] bg-black/80 flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="bg-zinc-900 border border-zinc-750 rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden font-sans">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/80">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Code className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                Custom Clock Formula Guide & Tokens
              </h3>
              <p className="text-[11px] text-zinc-400">
                Design custom date, time, millisecond, and centisecond format strings
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Live Interactive Formula Editor & Preview */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono font-bold text-zinc-300">
              <span>LIVE FORMULA TESTER</span>
              <span className="text-emerald-400 font-mono text-[10px]">Active Preview</span>
            </div>

            <input
              type="text"
              value={testFormula}
              onChange={(e) => setTestFormula(e.target.value)}
              placeholder="e.g. {MONTH} {D}, {YYYY} • {hh}:{mm}:{ss}.{cc} {AM/PM}"
              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-blue-500 transition-colors"
            />

            {/* Live Result Box */}
            <div className="p-2.5 rounded-lg bg-blue-950/30 border border-blue-600/40 text-blue-200 font-mono text-sm font-bold truncate flex items-center justify-between">
              <span className="truncate">{livePreview || "(Empty Formula)"}</span>
              <button
                onClick={() => {
                  onApplyFormula(testFormula);
                  setCopiedFormula(true);
                  setTimeout(() => setCopiedFormula(false), 1500);
                }}
                className="ml-2 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer active:scale-95"
              >
                {copiedFormula ? "Applied!" : "Apply to Clock"}
              </button>
            </div>
          </div>

          {/* Preset Formulas */}
          <div>
            <span className="text-zinc-400 font-bold uppercase text-[10px] tracking-wider block mb-2 font-mono">
              Quick Preset Formulas
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {FORMULA_PRESETS.map((p, idx) => (
                <button
                  key={idx}
                  onClick={() => setTestFormula(p.formula)}
                  className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800 hover:border-zinc-700 text-left transition-all hover:bg-zinc-850/80 cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-zinc-200 group-hover:text-blue-300 transition-colors">
                      {p.name}
                    </span>
                    <Sparkles className="w-3 h-3 text-zinc-600 group-hover:text-amber-400" />
                  </div>
                  <div className="text-[10px] text-zinc-400 font-mono truncate">{p.formula}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Tokens Reference Table */}
          <div>
            <span className="text-zinc-400 font-bold uppercase text-[10px] tracking-wider block mb-2 font-mono">
              Available Tokens Reference
            </span>
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 overflow-hidden divide-y divide-zinc-850">
              <div className="grid grid-cols-12 px-3 py-1.5 bg-zinc-900/80 text-[10px] font-mono text-zinc-400 font-bold">
                <div className="col-span-4">Token</div>
                <div className="col-span-5">Meaning</div>
                <div className="col-span-3 text-right">Example</div>
              </div>
              {CLOCK_FORMULA_TOKENS.map((t, idx) => (
                <div
                  key={idx}
                  onClick={() => handleInsertToken(t.token)}
                  className="grid grid-cols-12 px-3 py-1.5 items-center text-[11px] font-mono hover:bg-zinc-900/60 transition-colors cursor-pointer group"
                  title={`Click to insert ${t.token} into formula`}
                >
                  <div className="col-span-4 flex items-center gap-1.5 font-bold text-amber-400 group-hover:text-amber-300">
                    <span>{t.token}</span>
                  </div>
                  <div className="col-span-5 text-zinc-300">{t.label}</div>
                  <div className="col-span-3 text-right text-emerald-400 font-semibold">
                    {t.example}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Tip Note */}
          <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start gap-2.5 text-[11px] text-zinc-400">
            <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <p>
              You can insert any literal text, emojis, dashes, bullets (<code className="text-zinc-300">•</code>),
              brackets, and spaces anywhere in your formula. All token keys wrapped in braces like{" "}
              <code className="text-amber-300">&#123;hh&#125;</code> or{" "}
              <code className="text-amber-300">&#123;cc&#125;</code> are dynamically computed in real-time.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between">
          <button
            onClick={() => setTestFormula("{MONTH} {D}, {YYYY}  •  {hh}:{mm}:{ss}.{cc} {AM/PM}")}
            className="text-zinc-400 hover:text-white text-xs font-mono transition-colors cursor-pointer"
          >
            Reset Default
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-mono transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={() => {
                onApplyFormula(testFormula);
                onClose();
              }}
              className="px-5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-mono font-bold text-xs shadow-md transition-all cursor-pointer active:scale-95 flex items-center gap-1.5"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>Use This Formula</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ClockFormulaGuideModal;
