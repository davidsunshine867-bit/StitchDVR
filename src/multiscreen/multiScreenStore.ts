import { isTauriDesktop } from "../platformFs";
import { safeLocalStorage } from "../utils";
import {
  DOCKABLE_PANELS,
  DOCKABLE_PANEL_MAP,
  DockablePanelId,
  MonitorInfo,
  MonitorSnapPreset,
  MultiScreenMessage,
  MultiScreenPreferences,
  PanelWindowGeometry,
  WindowLayoutPreset,
} from "./multiScreenTypes";

export const WINDOW_LAYOUTS_STORAGE_KEY = "stitch_dvr_window_layouts_v1";
export const MULTISCREEN_PREFS_STORAGE_KEY = "stitch_dvr_multiscreen_prefs_v1";
export const MULTISCREEN_LAST_SESSION_KEY = "stitch_dvr_multiscreen_last_session_v1";
export const MULTISCREEN_CHANNEL_NAME = "stitchdvr_multiscreen_v1";

export const DEFAULT_MULTISCREEN_PREFS: MultiScreenPreferences = {
  autoRestoreLastLayout: false,
  autoRestoreDefaultLayout: false,
  cascadeOnSecondaryMonitor: true,
  defaultAlwaysOnTop: false,
  closeUndockedWithMain: true,
  showUndockedStrip: true,
  lastActiveLayoutId: null,
};

export const isDockablePanelId = (raw: string | null | undefined): raw is DockablePanelId => {
  if (!raw) return false;
  return raw in DOCKABLE_PANEL_MAP;
};

export function loadMultiScreenPrefs(): MultiScreenPreferences {
  const raw = safeLocalStorage.getItem(MULTISCREEN_PREFS_STORAGE_KEY);
  if (!raw) return { ...DEFAULT_MULTISCREEN_PREFS };
  try {
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_MULTISCREEN_PREFS,
      ...(parsed && typeof parsed === "object" ? parsed : {}),
    };
  } catch {
    return { ...DEFAULT_MULTISCREEN_PREFS };
  }
}

export function saveMultiScreenPrefs(prefs: MultiScreenPreferences): void {
  safeLocalStorage.setItem(MULTISCREEN_PREFS_STORAGE_KEY, JSON.stringify(prefs));
}

export function loadSavedLayouts(): WindowLayoutPreset[] {
  const raw = safeLocalStorage.getItem(WINDOW_LAYOUTS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WindowLayoutPreset =>
        Boolean(item && typeof item.id === "string" && typeof item.name === "string" && item.panels),
    );
  } catch {
    return [];
  }
}

export function saveLayoutsList(layouts: WindowLayoutPreset[]): void {
  safeLocalStorage.setItem(WINDOW_LAYOUTS_STORAGE_KEY, JSON.stringify(layouts));
}

export function createLayoutId(): string {
  return `layout_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function saveNewLayoutPreset(
  name: string,
  mainViewMode: string,
  panels: WindowLayoutPreset["panels"],
  mainWindow?: WindowLayoutPreset["mainWindow"],
  notes?: string,
): WindowLayoutPreset {
  const now = Date.now();
  const preset: WindowLayoutPreset = {
    id: createLayoutId(),
    name: name.trim() || "Untitled Layout",
    notes: notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    isDefault: false,
    mainViewMode,
    mainWindow,
    panels,
  };
  const existing = loadSavedLayouts();
  saveLayoutsList([preset, ...existing]);
  return preset;
}

export function overwriteLayoutPreset(
  layoutId: string,
  mainViewMode: string,
  panels: WindowLayoutPreset["panels"],
  mainWindow?: WindowLayoutPreset["mainWindow"],
): WindowLayoutPreset[] {
  const existing = loadSavedLayouts();
  const next = existing.map((l) =>
    l.id === layoutId
      ? {
          ...l,
          mainViewMode,
          mainWindow,
          panels,
          updatedAt: Date.now(),
        }
      : l,
  );
  saveLayoutsList(next);
  return next;
}

export function renameLayoutPreset(layoutId: string, newName: string): WindowLayoutPreset[] {
  const trimmed = newName.trim();
  if (!trimmed) return loadSavedLayouts();
  const next = loadSavedLayouts().map((l) =>
    l.id === layoutId ? { ...l, name: trimmed, updatedAt: Date.now() } : l,
  );
  saveLayoutsList(next);
  return next;
}

export function duplicateLayoutPreset(layoutId: string): WindowLayoutPreset[] {
  const existing = loadSavedLayouts();
  const src = existing.find((l) => l.id === layoutId);
  if (!src) return existing;
  const now = Date.now();
  const copy: WindowLayoutPreset = {
    ...JSON.parse(JSON.stringify(src)),
    id: createLayoutId(),
    name: `${src.name} (Copy)`,
    isDefault: false,
    createdAt: now,
    updatedAt: now,
  };
  const next = [copy, ...existing];
  saveLayoutsList(next);
  return next;
}

export function deleteLayoutPreset(layoutId: string): WindowLayoutPreset[] {
  const next = loadSavedLayouts().filter((l) => l.id !== layoutId);
  saveLayoutsList(next);
  return next;
}

export function setDefaultLayoutPreset(layoutId: string | null): WindowLayoutPreset[] {
  const next = loadSavedLayouts().map((l) => ({
    ...l,
    isDefault: layoutId !== null && l.id === layoutId,
  }));
  saveLayoutsList(next);
  return next;
}

export function exportLayoutsAsJson(layouts: WindowLayoutPreset[]): string {
  return JSON.stringify(
    {
      format: "stitchdvr-window-layouts",
      version: 1,
      exportedAt: new Date().toISOString(),
      layouts,
    },
    null,
    2,
  );
}

export function importLayoutsFromJson(raw: string): {
  layouts: WindowLayoutPreset[];
  importedCount: number;
} {
  const parsed = JSON.parse(raw);
  const incoming: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.layouts)
      ? parsed.layouts
      : [];
  const valid = incoming.filter(
    (item): item is WindowLayoutPreset =>
      Boolean(
        item &&
          typeof item === "object" &&
          typeof (item as any).name === "string" &&
          (item as any).panels &&
          typeof (item as any).panels === "object",
      ),
  );
  const existing = loadSavedLayouts();
  const existingIds = new Set(existing.map((l) => l.id));
  const now = Date.now();
  const normalized = valid.map((l) => ({
    ...l,
    id: l.id && !existingIds.has(l.id) ? l.id : createLayoutId(),
    isDefault: false,
    createdAt: l.createdAt || now,
    updatedAt: now,
  }));
  const merged = [...normalized, ...existing];
  saveLayoutsList(merged);
  return { layouts: merged, importedCount: normalized.length };
}

export function saveLastSessionLayoutSnapshot(snapshot: {
  mainViewMode: string;
  mainWindow?: WindowLayoutPreset["mainWindow"];
  panels: WindowLayoutPreset["panels"];
}): void {
  safeLocalStorage.setItem(MULTISCREEN_LAST_SESSION_KEY, JSON.stringify(snapshot));
}

export function loadLastSessionLayoutSnapshot(): {
  mainViewMode: string;
  mainWindow?: WindowLayoutPreset["mainWindow"];
  panels: WindowLayoutPreset["panels"];
} | null {
  const raw = safeLocalStorage.getItem(MULTISCREEN_LAST_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.panels && typeof parsed.panels === "object") {
      return parsed;
    }
  } catch {}
  return null;
}

export const BUILT_IN_STARTER_TEMPLATES: Array<{
  id: string;
  name: string;
  description: string;
  build: (monitors: MonitorInfo[]) => {
    mainViewMode: string;
    panels: WindowLayoutPreset["panels"];
  };
}> = [
  {
    id: "tpl_dual_player_map",
    name: "Dual Screen: Player + Map",
    description: "Main Player stays docked on Display 1; World Map fills Display 2.",
    build: (monitors) => ({
      mainViewMode: "player",
      panels: {
        map: {
          undocked: true,
          monitorIndex: monitors.length > 1 ? 1 : 0,
          maximized: monitors.length > 1,
          width: 1280,
          height: 780,
        },
      },
    }),
  },
  {
    id: "tpl_dual_map_mapplayer",
    name: "Dual Screen: Map + Map Player",
    description: "Interactive Map on Display 1 with standalone Map Player on Display 2.",
    build: (monitors) => ({
      mainViewMode: "map",
      panels: {
        "map-player": {
          undocked: true,
          monitorIndex: monitors.length > 1 ? 1 : 0,
          maximized: monitors.length > 1,
          width: 1200,
          height: 740,
        },
      },
    }),
  },
  {
    id: "tpl_triple_director",
    name: "Triple Screen: Player + Map + List",
    description: "Player on Display 1, Map on Display 2, List & Albums on Display 3.",
    build: (monitors) => {
      const m2 = monitors.length > 1 ? 1 : 0;
      const m3 = monitors.length > 2 ? 2 : m2;
      return {
        mainViewMode: "player",
        panels: {
          map: {
            undocked: true,
            monitorIndex: m2,
            maximized: true,
            width: 1280,
            height: 780,
          },
          list: {
            undocked: true,
            monitorIndex: m3,
            maximized: monitors.length > 2,
            width: 1120,
            height: 720,
          },
        },
      };
    },
  },
  {
    id: "tpl_workspace_quad",
    name: "Control Room: Albums, Sessions, Flags & Map",
    description: "Player docked in main window; Map, Sessions, Flags & Bookmarks spread out.",
    build: (monitors) => {
      const m2 = monitors.length > 1 ? 1 : 0;
      return {
        mainViewMode: "player",
        panels: {
          map: { undocked: true, monitorIndex: m2, width: 1200, height: 740 },
          sessions: { undocked: true, monitorIndex: 0, width: 780, height: 640 },
          flags: { undocked: true, monitorIndex: m2, width: 740, height: 640 },
          bookmarks: { undocked: true, monitorIndex: m2, width: 720, height: 620 },
        },
      };
    },
  },
];

// ===== Native Tauri v2 Window Helpers (with safe browser fallback) =====

async function getInvoke() {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke;
}

export async function listAvailableMonitors(): Promise<MonitorInfo[]> {
  if (!isTauriDesktop()) {
    return [
      {
        index: 0,
        name: "Primary Viewport",
        width: typeof window !== "undefined" ? window.innerWidth : 1920,
        height: typeof window !== "undefined" ? window.innerHeight : 1080,
        x: 0,
        y: 0,
        isPrimary: true,
      },
    ];
  }
  try {
    const invoke = await getInvoke();
    const raw = await invoke<any[]>("cast_list_monitors");
    if (!Array.isArray(raw) || raw.length === 0) return [];
    return raw.map((m, idx) => ({
      index: typeof m.index === "number" ? m.index : idx,
      name: m.name || `Display ${idx + 1}`,
      width: m.width || 1920,
      height: m.height || 1080,
      x: m.x || 0,
      y: m.y || 0,
      isPrimary: Boolean(m.isPrimary ?? m.is_primary ?? idx === 0),
    }));
  } catch {
    return [];
  }
}

export async function nativeOpenDetachedPanel(
  panelId: DockablePanelId,
  opts?: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    maximized?: boolean;
    alwaysOnTop?: boolean;
    monitorIndex?: number | null;
  },
): Promise<PanelWindowGeometry | null> {
  if (!isTauriDesktop()) return null;
  const meta = DOCKABLE_PANEL_MAP[panelId];
  const invoke = await getInvoke();
  return await invoke<PanelWindowGeometry>("open_detached_panel_window", {
    panelId,
    title: meta.label,
    x: opts?.x ?? null,
    y: opts?.y ?? null,
    width: opts?.width ?? meta.defaultWidth,
    height: opts?.height ?? meta.defaultHeight,
    maximized: opts?.maximized ?? false,
    alwaysOnTop: opts?.alwaysOnTop ?? false,
    monitorIndex: opts?.monitorIndex ?? null,
  });
}

export async function nativeCloseDetachedPanel(panelId: DockablePanelId): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const invoke = await getInvoke();
    await invoke("close_detached_panel_window", { panelId });
  } catch {}
}

export async function nativeFocusDetachedPanel(panelId: DockablePanelId): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const invoke = await getInvoke();
    return Boolean(await invoke<boolean>("focus_detached_panel_window", { panelId }));
  } catch {
    return false;
  }
}

export async function nativeSetDetachedPanelGeometry(
  panelId: DockablePanelId,
  opts: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    maximized?: boolean;
    alwaysOnTop?: boolean;
  },
): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const invoke = await getInvoke();
    return Boolean(
      await invoke<boolean>("set_detached_panel_geometry", {
        panelId,
        x: opts.x ?? null,
        y: opts.y ?? null,
        width: opts.width ?? null,
        height: opts.height ?? null,
        maximized: opts.maximized ?? null,
        alwaysOnTop: opts.alwaysOnTop ?? null,
      }),
    );
  } catch {
    return false;
  }
}

export async function nativeMovePanelToMonitor(
  panelId: DockablePanelId,
  monitorIndex: number,
  preset: MonitorSnapPreset,
): Promise<PanelWindowGeometry | null> {
  if (!isTauriDesktop()) return null;
  try {
    const invoke = await getInvoke();
    return await invoke<PanelWindowGeometry | null>("move_panel_to_monitor", {
      panelId,
      monitorIndex,
      preset,
    });
  } catch {
    return null;
  }
}

export async function nativeGetDetachedPanelWindows(): Promise<PanelWindowGeometry[]> {
  if (!isTauriDesktop()) return [];
  try {
    const invoke = await getInvoke();
    const list = await invoke<PanelWindowGeometry[]>("get_detached_panel_windows");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function nativeGetMainWindowGeometry(): Promise<PanelWindowGeometry | null> {
  if (!isTauriDesktop()) return null;
  try {
    const invoke = await getInvoke();
    return await invoke<PanelWindowGeometry | null>("get_main_window_geometry");
  } catch {
    return null;
  }
}

export async function nativeSetMainWindowGeometry(opts: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  maximized?: boolean;
}): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const invoke = await getInvoke();
    await invoke("set_main_window_geometry", {
      x: opts.x ?? null,
      y: opts.y ?? null,
      width: opts.width ?? null,
      height: opts.height ?? null,
      maximized: opts.maximized ?? null,
    });
  } catch {}
}

export async function nativeRedockAllPanels(): Promise<number> {
  if (!isTauriDesktop()) return 0;
  try {
    const invoke = await getInvoke();
    return Number(await invoke<number>("redock_all_panels")) || 0;
  } catch {
    return 0;
  }
}

// ===== BroadcastChannel Live Sync Bus =====

export function createMultiScreenChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(MULTISCREEN_CHANNEL_NAME);
  } catch {
    return null;
  }
}

export function postMultiScreenMessage(
  channel: BroadcastChannel | null,
  msg: MultiScreenMessage,
): void {
  if (!channel) return;
  try {
    channel.postMessage(msg);
  } catch {}
}

export function getAllDockablePanelIds(): DockablePanelId[] {
  return DOCKABLE_PANELS.map((p) => p.id);
}
