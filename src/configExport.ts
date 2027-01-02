import { isTauriDesktop, saveConfigToDownloads } from "./platformFs";
import { showInExplorer } from "./showInExplorer";
import { showAppToast } from "./toastUtils";

function triggerBrowserDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports a StitchDVR config TXT to the user's Downloads folder and shows a toast
 * notification with an "Open Folder" button that reveals and selects the file in Explorer.
 */
export async function exportConfigTxtWithToast(filename: string, content: string): Promise<void> {
  if (isTauriDesktop()) {
    try {
      const savedPath = await saveConfigToDownloads(filename, content);
      const savedName = savedPath.split(/[\\/]/).pop() || filename;
      showAppToast({
        title: "Config Exported",
        message: `Saved to Downloads: ${savedName}`,
        variant: "success",
        durationMs: 8500,
        actionLabel: "Open Folder",
        onAction: () => {
          void showInExplorer(savedPath, true);
        },
      });
      return;
    } catch {
      // Fall back to standard browser download below if native write fails
    }
  }

  triggerBrowserDownload(filename, content);
  showAppToast({
    title: "Config Exported",
    message: `Exported ${filename} to Downloads.`,
    variant: "success",
    durationMs: 6500,
  });
}
