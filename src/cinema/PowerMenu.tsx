import React, { useEffect, useRef, useState } from "react";
import { LogOut, Moon, Power, RotateCcw, Snowflake, ShieldCheck } from "lucide-react";
import { enableHibernate, getPowerOptions, runPowerAction, type PowerAction, type PowerOptions } from "../power";
import { HEADER_BUTTON, NAV_FOCUS } from "./cinemaStyles";

/** The red button at the top right: leaves Cinema, or switches the computer off. */
export const PowerMenu: React.FC<{
  isOpen: boolean;
  onToggle: (isOpen: boolean) => void;
  onExitCinema: () => void;
}> = ({ isOpen, onToggle, onExitCinema }) => {
  const [options, setOptions] = useState<PowerOptions | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asksRestart, setAsksRestart] = useState(false);
  const firstRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setAsksRestart(false);
    void getPowerOptions().then(setOptions);
    firstRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  const run = async (action: PowerAction) => {
    setError(null);
    setBusy(action);
    try {
      await runPowerAction(action);
      onToggle(false);
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setBusy(null);
    }
  };
  const turnOnHibernate = async () => {
    setError(null);
    setBusy("enable");
    try {
      await enableHibernate();
      setOptions(await getPowerOptions());
      setAsksRestart(true);
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setBusy(null);
    }
  };

  const row = (
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    extra: { ref?: React.Ref<HTMLButtonElement>; isBusy?: boolean; isRed?: boolean } = {},
  ) => (
    <button
      ref={extra.ref}
      type="button"
      data-nav
      disabled={busy !== null}
      onClick={onClick}
      className={`flex items-center gap-[0.8em] w-full h-[3.1em] px-[1em] rounded-[0.6em] text-left text-[1.15em] font-bold text-white cursor-pointer disabled:opacity-50 ${
        extra.isRed ? "hover:bg-red-700" : "hover:bg-zinc-700"
      } ${NAV_FOCUS}`}
    >
      {icon}
      {extra.isBusy ? "One moment…" : label}
    </button>
  );
  const icon = "w-[1.4em] h-[1.4em] shrink-0";

  return (
    <div className="relative">
      <button
        type="button"
        data-nav
        aria-expanded={isOpen}
        onClick={() => onToggle(!isOpen)}
        className={`${HEADER_BUTTON} border-[0.14em]`}
        style={{ backgroundColor: "#7f1d1d", borderColor: "#ef4444", boxShadow: "0 0 1em rgba(239,68,68,0.45)" }}
      >
        <Power className="w-[1.3em] h-[1.3em] shrink-0" strokeWidth={2.6} /> POWER / EXIT
      </button>
      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => onToggle(false)} />
          <div className="absolute right-0 top-full mt-[0.6em] z-50 w-[22em] rounded-[0.9em] border-2 border-red-500/70 bg-zinc-900 shadow-2xl p-[0.5em]">
            {asksRestart ? (
              <div className="p-[0.8em] flex flex-col gap-[0.9em]">
                <p className="text-[1.15em] font-bold text-white">Hibernate enabled. Restart PC now?</p>
                <div data-nav-row className="flex gap-[0.7em]">
                  <button type="button" data-nav onClick={() => void run("restart")} className={HEADER_BUTTON} style={{ backgroundColor: "#b91c1c" }}>
                    Restart
                  </button>
                  <button type="button" data-nav onClick={() => setAsksRestart(false)} className={HEADER_BUTTON}>
                    Later
                  </button>
                </div>
              </div>
            ) : (
              <>
                {row("Exit Cinema Mode", <LogOut className={icon} />, () => {
                  onToggle(false);
                  onExitCinema();
                }, { ref: firstRef })}
                {options?.canSleep && row("Sleep / Standby", <Moon className={icon} />, () => void run("sleep"), { isBusy: busy === "sleep" })}
                {options?.available &&
                  (options.canHibernate
                    ? row("Hibernate", <Snowflake className={icon} />, () => void run("hibernate"), { isBusy: busy === "hibernate" })
                    : row("Enable Hibernate (Admin)", <ShieldCheck className={icon} />, () => void turnOnHibernate(), { isBusy: busy === "enable" }))}
                {options?.available && row("Restart PC", <RotateCcw className={icon} />, () => void run("restart"), { isBusy: busy === "restart" })}
                {options?.available &&
                  row("Shut Down PC", <Power className={icon} />, () => void run("shutdown"), { isBusy: busy === "shutdown", isRed: true })}
              </>
            )}
            {error && <p className="px-[1em] py-[0.6em] text-red-300 font-semibold">{error}</p>}
          </div>
        </>
      )}
    </div>
  );
};
