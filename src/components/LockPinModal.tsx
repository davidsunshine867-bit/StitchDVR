import React, { useState, useEffect, useCallback } from "react";
import { Lock, LockOpen, Eye, EyeOff, Delete, X, ShieldAlert, KeyRound, Check } from "lucide-react";

interface LockPinModalProps {
  isOpen: boolean;
  mode: "lock" | "unlock";
  expectedPin?: string;
  onClose: () => void;
  onLockConfirm?: (pin: string) => void;
  onUnlockSuccess?: () => void;
}

export const LockPinModal: React.FC<LockPinModalProps> = ({
  isOpen,
  mode,
  expectedPin = "",
  onClose,
  onLockConfirm,
  onUnlockSuccess,
}) => {
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isShaking, setIsShaking] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPin("");
      setShowPin(false);
      setErrorMsg(null);
      setIsShaking(false);
    }
  }, [isOpen, mode]);

  const handleDigitClick = (digit: string) => {
    if (pin.length >= 10) return;
    setErrorMsg(null);
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    setErrorMsg(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setErrorMsg(null);
    setPin("");
  };

  const handleSubmit = useCallback(() => {
    if (mode === "lock") {
      if (onLockConfirm) {
        onLockConfirm(pin);
      }
      onClose();
    } else {
      // Unlock mode
      if (pin === expectedPin) {
        if (onUnlockSuccess) {
          onUnlockSuccess();
        }
        onClose();
      } else {
        setErrorMsg("Incorrect PIN. Please try again.");
        setIsShaking(true);
        setTimeout(() => setIsShaking(false), 600);
        setPin("");
      }
    }
  }, [mode, pin, expectedPin, onLockConfirm, onUnlockSuccess, onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= "0" && e.key <= "9") {
        e.preventDefault();
        e.stopPropagation();
        handleDigitClick(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        handleBackspace();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        handleSubmit();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleSubmit, pin]);

  if (!isOpen) return null;

  const keyPadButtons = [
    { num: "1", letters: "" },
    { num: "2", letters: "ABC" },
    { num: "3", letters: "DEF" },
    { num: "4", letters: "GHI" },
    { num: "5", letters: "JKL" },
    { num: "6", letters: "MNO" },
    { num: "7", letters: "PQRS" },
    { num: "8", letters: "TUV" },
    { num: "9", letters: "WXYZ" },
  ];

  return (
    <div
      className="fixed inset-0 z-[999999] flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`bg-zinc-900 border border-zinc-700/80 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden flex flex-col transition-transform ${
          isShaking ? "animate-bounce" : ""
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-zinc-800 bg-zinc-950/60 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-xl ${
                mode === "lock"
                  ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                  : "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
              }`}
            >
              {mode === "lock" ? (
                <Lock className="w-5 h-5" />
              ) : (
                <KeyRound className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-100">
                {mode === "lock" ? "Lock Player Controls" : "Enter PIN to Unlock"}
              </h3>
              <p className="text-xs text-zinc-400">
                {mode === "lock"
                  ? "Optional 1-10 digit passcode"
                  : "Enter passcode to regain player control"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 flex flex-col gap-4">
          {mode === "lock" && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex flex-col gap-1 text-xs text-amber-200/90">
              <div className="flex items-center gap-1.5 font-semibold text-amber-400">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Note: Double-Click to Unlock</span>
              </div>
              <p className="text-[11px] text-zinc-300 leading-normal">
                Double-click the Unlock button or double-press <kbd className="px-1 py-0.5 bg-black/50 border border-amber-500/40 rounded text-amber-300 font-mono text-[10px]">U</kbd> to unlock. No PIN is required if left blank.
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="bg-red-500/15 border border-red-500/40 text-red-300 text-xs px-3 py-2 rounded-xl text-center font-medium animate-in fade-in">
              {errorMsg}
            </div>
          )}

          {/* PIN Display */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-400 px-1 font-mono">
              <span>{mode === "lock" ? "SET PASSCODE PIN (OPTIONAL)" : "ENTER PIN"}</span>
              <span>{pin.length}/10 digits</span>
            </div>
            <div className="relative flex items-center justify-between bg-zinc-950/90 border border-zinc-700/80 rounded-xl px-4 py-3 min-h-[52px]">
              <div className="flex items-center gap-2 overflow-x-auto select-none py-1">
                {pin.length === 0 ? (
                  <span className="text-zinc-500 text-sm italic font-sans">
                    {mode === "lock" ? "No PIN (Direct Unlock)" : "Enter PIN..."}
                  </span>
                ) : (
                  <div className="flex items-center gap-1.5">
                    {pin.split("").map((digit, idx) => (
                      <span
                        key={idx}
                        className="w-6 h-7 flex items-center justify-center text-base font-bold font-mono text-amber-400 bg-zinc-800/80 rounded border border-zinc-700 shadow-inner"
                      >
                        {showPin ? digit : "●"}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {pin.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPin(!showPin)}
                  className="text-zinc-400 hover:text-zinc-200 p-1.5 rounded-lg hover:bg-zinc-800 transition-colors ml-2 cursor-pointer shrink-0"
                  title={showPin ? "Hide PIN" : "Show PIN"}
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>

          {/* Interactive POS Keypad */}
          <div className="grid grid-cols-3 gap-2 select-none pt-1">
            {keyPadButtons.map((btn) => (
              <button
                key={btn.num}
                type="button"
                onClick={() => handleDigitClick(btn.num)}
                className="flex flex-col items-center justify-center py-2.5 bg-zinc-800/80 hover:bg-zinc-700/90 active:bg-amber-600/30 active:scale-95 text-zinc-100 rounded-xl border border-zinc-700/60 transition-all cursor-pointer shadow-sm group"
              >
                <span className="text-xl font-bold font-mono group-hover:text-amber-400 transition-colors">
                  {btn.num}
                </span>
                {btn.letters ? (
                  <span className="text-[9px] tracking-wider text-zinc-400 font-semibold">
                    {btn.letters}
                  </span>
                ) : (
                  <span className="h-[13px]" />
                )}
              </button>
            ))}

            {/* Clear Button */}
            <button
              type="button"
              onClick={handleClear}
              disabled={pin.length === 0}
              className="flex flex-col items-center justify-center py-2.5 bg-zinc-800/50 hover:bg-zinc-700/80 active:scale-95 text-zinc-400 hover:text-zinc-200 disabled:opacity-30 disabled:pointer-events-none rounded-xl border border-zinc-700/40 transition-all cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wider">Clear</span>
            </button>

            {/* 0 Button */}
            <button
              type="button"
              onClick={() => handleDigitClick("0")}
              className="flex flex-col items-center justify-center py-2.5 bg-zinc-800/80 hover:bg-zinc-700/90 active:bg-amber-600/30 active:scale-95 text-zinc-100 rounded-xl border border-zinc-700/60 transition-all cursor-pointer shadow-sm group"
            >
              <span className="text-xl font-bold font-mono group-hover:text-amber-400 transition-colors">
                0
              </span>
              <span className="text-[9px] tracking-wider text-zinc-400 font-semibold">+</span>
            </button>

            {/* Backspace Button */}
            <button
              type="button"
              onClick={handleBackspace}
              disabled={pin.length === 0}
              className="flex flex-col items-center justify-center py-2.5 bg-zinc-800/50 hover:bg-zinc-700/80 active:scale-95 text-zinc-400 hover:text-zinc-200 disabled:opacity-30 disabled:pointer-events-none rounded-xl border border-zinc-700/40 transition-all cursor-pointer"
              title="Backspace"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          {/* Action Footer */}
          <div className="flex items-center gap-2 pt-2 border-t border-zinc-800/80">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-medium text-xs transition-colors cursor-pointer text-center"
            >
              Cancel
            </button>

            {mode === "lock" ? (
              <button
                type="button"
                onClick={handleSubmit}
                className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs shadow-lg shadow-amber-500/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>{pin.length > 0 ? "Lock with PIN" : "Lock Controls"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={pin.length === 0}
                className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:pointer-events-none text-zinc-950 font-bold text-xs shadow-lg shadow-emerald-500/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LockOpen className="w-4 h-4" />
                <span>Unlock</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
