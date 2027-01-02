export type DockablePanelId =
  | "player"
  | "map"
  | "map-player"
  | "list"
  | "albums"
  | "thumbnails"
  | "sessions"
  | "favorites"
  | "flags"
  | "bookmarks"
  | "remix"
  | "settings"
  | "hotkeys";

/** Windows that are not one of the app's screens, so they are not part of saved layouts. */
export type ToolWindowId = "caption-style" | "audio-eq" | "gps-assignment";

export type MonitorSnapPreset = "center" | "fill" | "left" | "right" | "top" | "bottom";

export interface DockablePanelMeta {
  id: DockablePanelId;
  label: string;
  shortLabel: string;
  description: string;
  accentHex: string;
  accentClass: string;
  defaultWidth: number;
  defaultHeight: number;
  group: "core" | "menus" | "tools";
}

export const DOCKABLE_PANELS: DockablePanelMeta[] = [
  {
    id: "player",
    label: "Main Player",
    shortLabel: "Player",
    description: "Gapless video & photo playback with timeline scrubbing and HUD",
    accentHex: "#38bdf8",
    accentClass: "text-sky-400 border-sky-500/40 bg-sky-500/15",
    defaultWidth: 1280,
    defaultHeight: 760,
    group: "core",
  },
  {
    id: "map",
    label: "World Map",
    shortLabel: "Map",
    description: "Interactive GPS map, pins, area & advanced filters",
    accentHex: "#34d399",
    accentClass: "text-emerald-400 border-emerald-500/40 bg-emerald-500/15",
    defaultWidth: 1280,
    defaultHeight: 780,
    group: "core",
  },
  {
    id: "map-player",
    label: "Map Player",
    shortLabel: "Map Player",
    description: "Plays map pins & selections on any screen",
    accentHex: "#2dd4bf",
    accentClass: "text-teal-400 border-teal-500/40 bg-teal-500/15",
    defaultWidth: 1180,
    defaultHeight: 720,
    group: "core",
  },
  {
    id: "list",
    label: "Folders",
    shortLabel: "Folders",
    description: "Organized folder tree, Explorer selection, filmstrips & batch date tools",
    accentHex: "#60a5fa",
    accentClass: "text-blue-400 border-blue-500/40 bg-blue-500/15",
    defaultWidth: 1120,
    defaultHeight: 720,
    group: "menus",
  },
  {
    id: "albums",
    label: "Albums",
    shortLabel: "Albums",
    description: "Album cards, quick loading & map-filter albums",
    accentHex: "#818cf8",
    accentClass: "text-indigo-400 border-indigo-500/40 bg-indigo-500/15",
    defaultWidth: 1140,
    defaultHeight: 760,
    group: "menus",
  },
  {
    id: "thumbnails",
    label: "Thumbnail Grid",
    shortLabel: "Thumbnails",
    description: "Visual media browser synced to active album",
    accentHex: "#a78bfa",
    accentClass: "text-violet-400 border-violet-500/40 bg-violet-500/15",
    defaultWidth: 1140,
    defaultHeight: 760,
    group: "menus",
  },
  {
    id: "sessions",
    label: "Sessions",
    shortLabel: "Sessions",
    description: "Trip sessions, category filters & session history",
    accentHex: "#fbbf24",
    accentClass: "text-amber-400 border-amber-500/40 bg-amber-500/15",
    defaultWidth: 860,
    defaultHeight: 700,
    group: "menus",
  },
  {
    id: "favorites",
    label: "Favorites",
    shortLabel: "Favorites",
    description: "Pinned favorite trips, clips & saved highlights",
    accentHex: "#facc15",
    accentClass: "text-yellow-300 border-yellow-500/40 bg-yellow-500/15",
    defaultWidth: 780,
    defaultHeight: 680,
    group: "menus",
  },
  {
    id: "flags",
    label: "Flags & Markers",
    shortLabel: "Flags",
    description: "Point flags, ranges & cross-album stitched markers",
    accentHex: "#10b981",
    accentClass: "text-emerald-400 border-emerald-500/40 bg-emerald-500/15",
    defaultWidth: 780,
    defaultHeight: 680,
    group: "menus",
  },
  {
    id: "bookmarks",
    label: "Bookmarks",
    shortLabel: "Bookmarks",
    description: "Saved drives, folders, videos & photos",
    accentHex: "#22d3ee",
    accentClass: "text-cyan-400 border-cyan-500/40 bg-cyan-500/15",
    defaultWidth: 760,
    defaultHeight: 660,
    group: "menus",
  },
  {
    id: "remix",
    label: "Remix Studio",
    shortLabel: "Remix",
    description: "Highlight remix editor & export",
    accentHex: "#e879f9",
    accentClass: "text-fuchsia-400 border-fuchsia-500/40 bg-fuchsia-500/15",
    defaultWidth: 1020,
    defaultHeight: 700,
    group: "tools",
  },
  {
    id: "settings",
    label: "Settings",
    shortLabel: "Settings",
    description: "All settings",
    accentHex: "#94a3b8",
    accentClass: "text-slate-300 border-slate-500/40 bg-slate-500/15",
    defaultWidth: 960,
    defaultHeight: 720,
    group: "tools",
  },
  {
    id: "hotkeys",
    label: "Hot Keys",
    shortLabel: "Hot Keys",
    description: "Keyboard shortcut reference card for player, map & app controls",
    accentHex: "#38bdf8",
    accentClass: "text-sky-400 border-sky-500/40 bg-sky-500/15",
    defaultWidth: 780,
    defaultHeight: 580,
    group: "tools",
  },
];

export const DOCKABLE_PANEL_MAP: Record<DockablePanelId, DockablePanelMeta> = Object.fromEntries(
  DOCKABLE_PANELS.map((p) => [p.id, p]),
) as Record<DockablePanelId, DockablePanelMeta>;

export interface MonitorInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  isPrimary: boolean;
}

export interface PanelWindowGeometry {
  panelId: DockablePanelId | "main";
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  maximized?: boolean;
  fullscreen?: boolean;
  alwaysOnTop?: boolean;
  visible?: boolean;
  monitorIndex?: number | null;
}

export interface SavedPanelLayoutEntry {
  undocked: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  maximized?: boolean;
  fullscreen?: boolean;
  alwaysOnTop?: boolean;
  monitorIndex?: number | null;
}

export interface WindowLayoutPreset {
  id: string;
  name: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  isDefault?: boolean;
  mainViewMode: string;
  mainWindow?: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    maximized?: boolean;
    fullscreen?: boolean;
    monitorIndex?: number | null;
  };
  panels: Partial<Record<DockablePanelId, SavedPanelLayoutEntry>>;
}

export interface MultiScreenPreferences {
  autoRestoreLastLayout: boolean;
  autoRestoreDefaultLayout: boolean;
  /** Where undocked windows open: a display other than the main window's, its own, or a fixed one. */
  openOnDisplay: "other" | "main" | number;
  defaultAlwaysOnTop: boolean;
  showUndockedStrip: boolean;
  lastActiveLayoutId: string | null;
}
