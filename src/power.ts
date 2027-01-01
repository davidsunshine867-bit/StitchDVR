import { isTauriDesktop } from "./platformFs";
import { saveStateNow } from "./startup";

export interface PowerOptions {
  /** False where the computer can't be controlled, such as in the browser. */
  available: boolean;
  canSleep: boolean;
  /** False while hibernate is turned off in Windows. */
  canHibernate: boolean;
}

export type PowerAction = "sleep" | "hibernate" | "restart" | "shutdown";

const NO_POWER: PowerOptions = { available: false, canSleep: false, canHibernate: false };

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(command, args);
}

export async function getPowerOptions(): Promise<PowerOptions> {
  if (!isTauriDesktop()) return NO_POWER;
  return invoke<PowerOptions>("get_power_options").catch(() => NO_POWER);
}

/** What is on screen is saved first, so that it is there again afterwards. */
export async function runPowerAction(action: PowerAction): Promise<void> {
  await saveStateNow();
  await invoke("run_power_action", { action });
}

/** Windows asks for administrator rights. */
export const enableHibernate = () => invoke<void>("enable_hibernate");
