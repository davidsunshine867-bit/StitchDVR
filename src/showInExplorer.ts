import { isTauriDesktop, openInExplorer } from "./platformFs";
import { showAppToast } from "./toastUtils";

/**
 * Opens Windows Explorer in front of the app. A file is selected and scrolled to, a folder is opened.
 * Every button and menu goes through here, so they all behave the same and all say what went wrong.
 */
export const showInExplorer = async (path: string, select: boolean): Promise<void> => {
  const say = (message: string, variant: "info" | "warning" | "error") =>
    showAppToast({ title: "Windows Explorer", message, variant, durationMs: 6000 });
  if (!isTauriDesktop()) return say("This only works in the StitchDVR desktop app.", "info");
  if (!path) return say("This item has no file path.", "error");
  try {
    const { missing, selected, folder } = await openInExplorer(path, select);
    if (missing) say(`This is no longer there: ${path}. Showing ${folder} instead.`, "warning");
    else if (select && !selected) say("The folder is open, but Windows did not select the file.", "warning");
  } catch (err: any) {
    // Errors of the desktop side arrive as plain text
    say(String(err?.message || err || "Explorer could not be opened."), "error");
  }
};
