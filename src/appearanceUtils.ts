import { safeLocalStorage } from "./utils";

export interface FontGroupConfig {
  id: string;
  name: string;
  category: "header" | "player" | "scrub" | "sidebar" | "list_album" | "modals" | "system";
  description: string;
  defaultScale: number;
}

export const FONT_GROUPS: FontGroupConfig[] = [
  // 1. Header & Navigation
  {
    id: "app_title",
    name: "App Title & Diag Badge",
    category: "header",
    description: "Top-left player header brand title, version tag, and diagnostics badge",
    defaultScale: 1.0,
  },
  {
    id: "top_nav",
    name: "Top Navigation Bar",
    category: "header",
    description: "Albums, Player, List, Sessions, Settings, Mobile View, Re-Scan, Unload buttons",
    defaultScale: 1.0,
  },
  {
    id: "status_banner",
    name: "Status / Scan Progress Banner",
    category: "header",
    description: "Filmstrip generation, folder scan progress, and background worker messages",
    defaultScale: 1.0,
  },
  {
    id: "source_folders",
    name: "Source Folders Strip",
    category: "header",
    description: "Horizontal folder directory chips and context tags at the top",
    defaultScale: 1.0,
  },

  // 2. Video Player & Overlays
  {
    id: "hud_datetime",
    name: "Date & Time Clock HUD",
    category: "player",
    description: "Top-left video player date, clock, and millisecond frame overlay",
    defaultScale: 1.0,
  },
  {
    id: "hud_ageclock",
    name: "Age Clock HUD",
    category: "player",
    description: "Top-right video player real-time family age and milestone counters",
    defaultScale: 1.0,
  },
  {
    id: "hud_video_info",
    name: "Video Info & Technical Watermark",
    category: "player",
    description: "Resolution, fps, bitrate, codec, duration watermark overlay on video",
    defaultScale: 1.0,
  },
  {
    id: "player_transport",
    name: "Player Transport & Layout Presets",
    category: "player",
    description: "Transport playback buttons, step controls, volume slider, and BASIC/ADVANCED view modes",
    defaultScale: 1.0,
  },
  {
    id: "player_play_loop",
    name: "Play/Loop & Speed Controls",
    category: "player",
    description: "Bottom-left Play/Loop, Exclude, Scrub/Zoom toggle, speed presets (0.1x to 16x)",
    defaultScale: 1.0,
  },
  {
    id: "player_overlays",
    name: "Player Controls & Pan/Zoom HUD",
    category: "player",
    description: "Pan/zoom percentage badge, full-screen trigger, empty player placeholders",
    defaultScale: 1.0,
  },

  // 3. Scrubbers & Timelines
  {
    id: "scrub_video_header",
    name: "Current Video Scrub Header",
    category: "scrub",
    description: "Current Video Scrub title and playing filename display",
    defaultScale: 1.0,
  },
  {
    id: "scrub_video_badge",
    name: "Current Video Time Badges",
    category: "scrub",
    description: "Elapsed time, duration, date/time and frame indicator pills",
    defaultScale: 1.0,
  },
  {
    id: "scrub_footage_header",
    name: "Footage Scrub Header & Range",
    category: "scrub",
    description: "Footage Scrub (Gaps Removed) title and time range span",
    defaultScale: 1.0,
  },
  {
    id: "scrub_footage_badge",
    name: "Footage Scrub Combined Stats",
    category: "scrub",
    description: "Current footage scrub position and combined video duration badge",
    defaultScale: 1.0,
  },
  {
    id: "scrub_footage_ticks",
    name: "Footage Scrub Timeline Ticks",
    category: "scrub",
    description: "Filmstrip timeline time tick labels (e.g. 8:04 PM, 10:06 PM, 9:34 AM)",
    defaultScale: 1.0,
  },
  {
    id: "scrub_album_header",
    name: "Album View Macro Header",
    category: "scrub",
    description: "Macro date range, Change View buttons, total span stats, and render/save buttons",
    defaultScale: 1.0,
  },
  {
    id: "scrub_album_ticks",
    name: "Macro Timeline Month/Date Ticks",
    category: "scrub",
    description: "Macro scrubber timeline month, year, and date tick markers",
    defaultScale: 1.0,
  },
  {
    id: "scrub_thumbnail_preview",
    name: "Timeline Hover Thumbnail & Tooltip",
    category: "scrub",
    description: "Hover thumbnail preview timecode, frame number, and duration pill",
    defaultScale: 1.0,
  },

  // 4. Sidebar Calendar & Search
  {
    id: "sidebar_album_title",
    name: "Sidebar Album Header",
    category: "sidebar",
    description: "Selected album title display at top of the left sidebar",
    defaultScale: 1.0,
  },
  {
    id: "sidebar_album_stats",
    name: "Sidebar Album Stats & Button",
    category: "sidebar",
    description: "Storage, footage, item count, and View Entire Album Timeline button",
    defaultScale: 1.0,
  },
  {
    id: "sidebar_search",
    name: "Sidebar File Search & Badges",
    category: "sidebar",
    description: "Search input box, clear button, help, and Folders/Files/Filtered scopes",
    defaultScale: 1.0,
  },
  {
    id: "sidebar_nav_tabs",
    name: "Sidebar Navigation & Dimensions",
    category: "sidebar",
    description: "Days/Search/History tabs, Days/Weeks/Months/Years, and 24h/Sources/Sessions",
    defaultScale: 1.0,
  },
  {
    id: "sidebar_activity_bar",
    name: "24h Activity & Daypart Filters",
    category: "sidebar",
    description: "24-hour activity density heatmap and Dawn/Day/Dusk/Night chips",
    defaultScale: 1.0,
  },
  {
    id: "sidebar_list_header",
    name: "Available Days Header",
    category: "sidebar",
    description: "Available items header count label above the sidebar list",
    defaultScale: 1.0,
  },
  {
    id: "sidebar_items",
    name: "Sidebar Calendar Items List",
    category: "sidebar",
    description: "Calendar date group items, file sizes, duration tags, and clip counters",
    defaultScale: 1.0,
  },
  {
    id: "sidebar_filters",
    name: "Sidebar Secondary Filters & Tags",
    category: "sidebar",
    description: "Time filter presets, source directory tags, and empty state notes",
    defaultScale: 1.0,
  },

  // 5. Detailed List View & Albums
  {
    id: "list_table_header",
    name: "List View Table Header",
    category: "list_album",
    description: "Columns: Select, Thumbnail, Name, Date/Time, Duration, Size, Resolution, Controls",
    defaultScale: 1.0,
  },
  {
    id: "list_table_rows",
    name: "List View Row Items & Meta",
    category: "list_album",
    description: "Video filenames, timestamps, file sizes, duration badges, action buttons",
    defaultScale: 1.0,
  },
  {
    id: "list_summary_footer",
    name: "List View Status & Summary Bar",
    category: "list_album",
    description: "Filtered item counts, total album duration, selection counts, pagination controls",
    defaultScale: 1.0,
  },
  {
    id: "album_grid_cards",
    name: "Album Manager Grid Cards",
    category: "list_album",
    description: "Album cards, album titles, directory badges, video counts, time spans, action buttons",
    defaultScale: 1.0,
  },

  // 6. Modals & Dialogs
  {
    id: "modal_headers",
    name: "Modal Dialog Headers & Titles",
    category: "modals",
    description: "Headers of Settings, Diagnostics, Folder Picker, Sessions, Search Help",
    defaultScale: 1.0,
  },
  {
    id: "settings_nav_tabs",
    name: "Settings Navigation Tabs",
    category: "modals",
    description: "Appearance, Playback, Scrubber, Thumbnails, Directories, Keybinds tabs",
    defaultScale: 1.0,
  },
  {
    id: "settings_section_content",
    name: "Settings Content & Option Labels",
    category: "modals",
    description: "Form labels, description paragraphs, switches, input fields, preset pills",
    defaultScale: 1.0,
  },
  {
    id: "settings_appearance_cards",
    name: "Appearance & Theme Preview Cards",
    category: "modals",
    description: "Font size previews, color theme tiles, density toggles, contrast switches",
    defaultScale: 1.0,
  },
  {
    id: "diagnostics_panel",
    name: "Diagnostics & Health Metrics",
    category: "modals",
    description: "Memory usage, cache telemetry, error logs, and frame health counters",
    defaultScale: 1.0,
  },
  {
    id: "folder_picker_tree",
    name: "Folder Picker Explorer & Drives",
    category: "modals",
    description: "Drive selector, folder directory hierarchy, path breadcrumbs, file counts",
    defaultScale: 1.0,
  },
  {
    id: "sessions_panel",
    name: "Sessions & Saved Trips List",
    category: "modals",
    description: "Saved session cards, timestamps, clip bookmarks, notes, restore buttons",
    defaultScale: 1.0,
  },
  {
    id: "search_help_shortcuts",
    name: "Shortcuts Guide & Syntax Tips",
    category: "modals",
    description: "Keycap badges, shortcut tables, search query syntax examples",
    defaultScale: 1.0,
  },

  // 7. System Alerts & Universal Fallback
  {
    id: "toast_notifications",
    name: "Toast Alerts & Context Menus",
    category: "system",
    description: "Right-click context menus, floating notifications, confirmation prompts",
    defaultScale: 1.0,
  },
  {
    id: "general_content",
    name: "General UI & Unclassified Content",
    category: "system",
    description: "Universal fallback for any unclassified text block or container across the applet",
    defaultScale: 1.0,
  },
];

export interface ColorThemeConfig {
  id: string;
  name: string;
  category: "dark" | "light";
  primaryBg: string;
  surfaceBg: string;
  accentColor: string;
  borderCol: string;
  textColor: string;
  description: string;
}

export const COLOR_THEMES: ColorThemeConfig[] = [
  {
    id: "davidsunshine867",
    name: "DavidSunshine867 (Glow)",
    category: "dark",
    primaryBg: "#090d0b",
    surfaceBg: "#121a16",
    accentColor: "#22c55e",
    borderCol: "#1c3328",
    textColor: "#ffffff",
    description: "Special Glow YouTube Edition (@DavidSunshine) with Hover Neon Green, White, Grass Green, Electric Orange & Red accents",
  },
  {
    id: "davidsunshine868",
    name: "DavidSunshine868 (Glow)",
    category: "dark",
    primaryBg: "#090d0b",
    surfaceBg: "#121a16",
    accentColor: "#22c55e",
    borderCol: "#1c3328",
    textColor: "#ffffff",
    description: "Special Glow YouTube Edition (@DavidSunshine868) with Hover Neon Green, White, Grass Green, Electric Orange & Red accents",
  },
  {
    id: "obsidian",
    name: "Obsidian Dark",
    category: "dark",
    primaryBg: "#09090b",
    surfaceBg: "#18181b",
    accentColor: "#3b82f6",
    borderCol: "#27272a",
    textColor: "#fafafa",
    description: "Deep neutral dark with sapphire blue accents (Classic DVR)",
  },
  {
    id: "studio-light",
    name: "Studio Light",
    category: "light",
    primaryBg: "#f8fafc",
    surfaceBg: "#ffffff",
    accentColor: "#2563eb",
    borderCol: "#e2e8f0",
    textColor: "#0f172a",
    description: "Clean Studio Light Mode with medium grey video viewport & slate UI elements",
  },
  {
    id: "nordic-frost",
    name: "Nordic Frost",
    category: "light",
    primaryBg: "#f0f4f8",
    surfaceBg: "#ffffff",
    accentColor: "#0284c7",
    borderCol: "#cbd5e1",
    textColor: "#0f172a",
    description: "Crisp ice slate light mode with cool azure accents & glacier grey canvas",
  },
  {
    id: "warm-sandstone",
    name: "Warm Sandstone",
    category: "light",
    primaryBg: "#fbf9f5",
    surfaceBg: "#ffffff",
    accentColor: "#d97706",
    borderCol: "#e7e5e4",
    textColor: "#1c1917",
    description: "Elegant ivory cream light mode with warm terracotta & amber accents",
  },
  {
    id: "paper-crisp",
    name: "Paper Crisp",
    category: "light",
    primaryBg: "#ffffff",
    surfaceBg: "#f9fafb",
    accentColor: "#1d4ed8",
    borderCol: "#d1d5db",
    textColor: "#000000",
    description: "Stark monochrome document light mode with high-contrast jet black & sapphire accents",
  },
  {
    id: "cyberpunk",
    name: "Cyberpunk 2077",
    category: "dark",
    primaryBg: "#080414",
    surfaceBg: "#140a2e",
    accentColor: "#ff007f",
    borderCol: "#00f3ff",
    textColor: "#e0f7fa",
    description: "Futuristic HUD interface with glowing Neon Magenta, Electric Cyan & dark obsidian grid matrix",
  },
  {
    id: "midnight-navy",
    name: "Midnight Navy",
    category: "dark",
    primaryBg: "#0a0f1d",
    surfaceBg: "#111827",
    accentColor: "#38bdf8",
    borderCol: "#1e293b",
    textColor: "#f1f5f9",
    description: "Deep oceanic midnight blue with electric cyan accents",
  },
  {
    id: "amber-cinema",
    name: "Amber Cinema",
    category: "dark",
    primaryBg: "#12100e",
    surfaceBg: "#1c1815",
    accentColor: "#f59e0b",
    borderCol: "#382e25",
    textColor: "#fef3c7",
    description: "Warm film studio palette with gold amber highlights",
  },
  {
    id: "cyber-matrix",
    name: "Cyber Matrix",
    category: "dark",
    primaryBg: "#040906",
    surfaceBg: "#0b1510",
    accentColor: "#10b981",
    borderCol: "#0d2b1d",
    textColor: "#ecfdf5",
    description: "Tactical dark surveillance aesthetic with emerald phosphor accents",
  },
  {
    id: "crimson-dusk",
    name: "Crimson Dusk",
    category: "dark",
    primaryBg: "#13090c",
    surfaceBg: "#1c0d12",
    accentColor: "#f43f5e",
    borderCol: "#3b1723",
    textColor: "#ffe4e6",
    description: "Atmospheric twilight ruby with crimson red accents",
  },
  {
    id: "monochrome-pro",
    name: "Monochrome Pro",
    category: "dark",
    primaryBg: "#000000",
    surfaceBg: "#121212",
    accentColor: "#e4e4e7",
    borderCol: "#2e2e2e",
    textColor: "#ffffff",
    description: "Pure high-contrast black & white precision master",
  },
];

export interface AccentColorConfig {
  id: string;
  name: string;
  hex: string;
  hover: string;
  glow: string;
}

export const ACCENT_COLORS: AccentColorConfig[] = [
  { id: "blue", name: "Sapphire Blue", hex: "#3b82f6", hover: "#2563eb", glow: "rgba(59,130,246,0.4)" },
  { id: "emerald", name: "Emerald Green", hex: "#10b981", hover: "#059669", glow: "rgba(16,185,129,0.4)" },
  { id: "neon-green", name: "Neon Cyber Green", hex: "#22c55e", hover: "#16a34a", glow: "rgba(34,197,94,0.45)" },
  { id: "amber", name: "Amber Gold", hex: "#f59e0b", hover: "#d97706", glow: "rgba(245,158,11,0.4)" },
  { id: "rose", name: "Crimson Ruby", hex: "#f43f5e", hover: "#e11d48", glow: "rgba(244,63,94,0.4)" },
  { id: "purple", name: "Neon Violet", hex: "#a855f7", hover: "#9333ea", glow: "rgba(168,85,247,0.4)" },
  { id: "cyan", name: "Cyan Ice", hex: "#06b6d4", hover: "#0891b2", glow: "rgba(6,182,212,0.4)" },
  { id: "electric-orange", name: "Electric Orange", hex: "#ff6b00", hover: "#ea580c", glow: "rgba(255,107,0,0.45)" },
];

export const getMinFontPt = (): number => {
  const val = safeLocalStorage.getItem("stitch_dvr_min_font_pt");
  if (!val) return 12; // 12pt default
  const parsed = parseFloat(val);
  return isNaN(parsed) || parsed < 8 ? 12 : parsed;
};

export const setMinFontPt = (pt: number): void => {
  const clamped = Math.max(8, Math.min(28, pt));
  safeLocalStorage.setItem("stitch_dvr_min_font_pt", clamped.toString());
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
};

export const getGlobalFontScale = (): number => {
  const val = safeLocalStorage.getItem("stitch_dvr_font_scale");
  if (!val) return 1.0;
  const parsed = parseFloat(val);
  return isNaN(parsed) || parsed < 0.5 ? 1.0 : parsed;
};

export const setGlobalFontScale = (scale: number): void => {
  const clamped = Math.max(0.5, Math.min(2.5, Math.round(scale * 100) / 100));
  safeLocalStorage.setItem("stitch_dvr_font_scale", clamped.toString());
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
};

export const isWheelFontZoomEnabled = (): boolean => {
  return safeLocalStorage.getItem("stitch_dvr_wheel_font_zoom_enabled") === "true";
};

export const setWheelFontZoomEnabled = (enabled: boolean): void => {
  safeLocalStorage.setItem("stitch_dvr_wheel_font_zoom_enabled", enabled ? "true" : "false");
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
  window.dispatchEvent(new CustomEvent("stitch-wheel-zoom-lock-changed", { detail: { enabled } }));
};

export const getFontGroupScale = (groupId: string): number => {
  const val = safeLocalStorage.getItem(`stitch_dvr_font_scale_${groupId}`);
  if (!val) return 1.0;
  const parsed = parseFloat(val);
  return isNaN(parsed) || parsed < 0.3 ? 1.0 : parsed;
};

export const setFontGroupScale = (groupId: string, scale: number): void => {
  const clamped = Math.max(0.4, Math.min(3.0, Math.round(scale * 100) / 100));
  safeLocalStorage.setItem(`stitch_dvr_font_scale_${groupId}`, clamped.toString());
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
};

export const resetAllFontGroupScales = (): void => {
  FONT_GROUPS.forEach((g) => {
    safeLocalStorage.setItem(`stitch_dvr_font_scale_${g.id}`, "1.0");
  });
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
};

export const getColorTheme = (): string => {
  return safeLocalStorage.getItem("stitch_dvr_theme") || "davidsunshine867";
};

export const setColorTheme = (themeId: string): void => {
  safeLocalStorage.setItem("stitch_dvr_theme", themeId);
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
  window.dispatchEvent(new CustomEvent("stitch-theme-changed", { detail: { themeId } }));
};

export const getAccentColor = (): string => {
  return safeLocalStorage.getItem("stitch_dvr_theme_accent") || "blue";
};

export const setAccentColor = (accentId: string): void => {
  safeLocalStorage.setItem("stitch_dvr_theme_accent", accentId);
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
};

export const isHighContrastEnabled = (): boolean => {
  return safeLocalStorage.getItem("stitch_dvr_high_contrast") === "true";
};

export const setHighContrastEnabled = (enabled: boolean): void => {
  safeLocalStorage.setItem("stitch_dvr_high_contrast", enabled ? "true" : "false");
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
};

export const getUiDensity = (): "compact" | "comfortable" | "spacious" => {
  const val = safeLocalStorage.getItem("stitch_dvr_ui_density");
  if (val === "compact" || val === "spacious") return val;
  return "comfortable";
};

export const setUiDensity = (density: "compact" | "comfortable" | "spacious"): void => {
  safeLocalStorage.setItem("stitch_dvr_ui_density", density);
  applyAllAppearanceSettings();
  window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
};

/**
 * Applies all appearance settings to documentElement styles, attributes, and class lists.
 */
export const applyAllAppearanceSettings = (): void => {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const body = document.body;

  const minFontPt = getMinFontPt();
  const globalScale = getGlobalFontScale();
  const wheelZoomEnabled = isWheelFontZoomEnabled();
  const theme = getColorTheme();
  const accent = getAccentColor();
  const highContrast = isHighContrastEnabled();
  const density = getUiDensity();

  // 12pt is equivalent to 16px at 96dpi (1pt = 1.3333px)
  const minFontPx = Math.round(minFontPt * 1.3333 * 10) / 10;
  root.style.setProperty("--stitch-min-font-pt", `${minFontPt}pt`);
  root.style.setProperty("--stitch-min-font-px", `${minFontPx}px`);
  root.style.setProperty("--stitch-font-scale", `${globalScale}`);

  // Base root font size scales gracefully so that even smallest text-xs (0.75rem)
  // meets or exceeds the minimum font size (e.g. 12pt = 16px at default),
  // and all higher text sizes (text-sm, text-base, text-lg, text-xl) scale up proportionately and stylishly.
  const computedRootPx = Math.round((minFontPx / 0.75) * globalScale * 10) / 10;
  root.style.setProperty("--stitch-root-font-size", `${computedRootPx}px`);
  root.style.fontSize = `${computedRootPx}px`;

  // Set CSS variables for all 22 independent font groups
  FONT_GROUPS.forEach((group) => {
    const scale = getFontGroupScale(group.id);
    root.style.setProperty(`--font-group-scale-${group.id}`, `${scale}`);
  });

  // Apply theme attribute
  root.setAttribute("data-theme", theme);

  // Apply accent color
  const accentObj = ACCENT_COLORS.find((a) => a.id === accent) || ACCENT_COLORS[0];
  root.setAttribute("data-accent", accent);
  body.setAttribute("data-accent", accent);
  root.style.setProperty("--stitch-accent-color", accentObj.hex);
  root.style.setProperty("--stitch-accent-glow", accentObj.glow);
  root.style.setProperty("--stitch-accent-hover", accentObj.hover || accentObj.hex);

  // Apply density
  root.setAttribute("data-density", density);
  body.setAttribute("data-density", density);
  body.classList.remove("density-compact", "density-comfortable", "density-spacious");
  body.classList.add(`density-${density}`);

  // Toggle class for wheel zoom unlocked
  if (wheelZoomEnabled) {
    body.classList.add("font-zoom-unlocked");
  } else {
    body.classList.remove("font-zoom-unlocked");
  }

  // Toggle high contrast class
  if (highContrast) {
    body.classList.add("stitch-high-contrast");
  } else {
    body.classList.remove("stitch-high-contrast");
  }

  // Set theme class on body for complete style coverage
  COLOR_THEMES.forEach((t) => {
    body.classList.remove(`theme-${t.id}`);
  });
  body.classList.add(`theme-${theme}`);
};

/**
 * Global wheel listener for Font Wheel Zoom feature.
 * When enabled (unlocked), mouseover on [data-font-group] and wheeling up/down
 * increases/decreases font size for that group independently and displays a floating indicator.
 */
// ============================================================
// Fine-Grained Element Font Scaling Engine (Smooth 1px Steps & Exact Sizing)
// ============================================================

export interface ElementFontSizeMap {
  [elementKey: string]: number; // key -> exact font size in px (e.g. 10, 11, 12, 13)
}

export interface ElementFontScaleMap {
  [elementKey: string]: number;
}

/**
 * Retrieves the stored element-level exact font sizes.
 */
export const getElementFontSizes = (): ElementFontSizeMap => {
  try {
    const raw = safeLocalStorage.getItem("stitch_dvr_element_font_sizes");
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
};

/**
 * Saves all element font sizes to storage and updates dynamic stylesheet.
 */
export const saveElementFontSizes = (sizes: ElementFontSizeMap): void => {
  safeLocalStorage.setItem("stitch_dvr_element_font_sizes", JSON.stringify(sizes));
  updateElementFontStylesheet(sizes);
};

export const getElementFontScales = (): ElementFontScaleMap => {
  try {
    const raw = safeLocalStorage.getItem("stitch_dvr_element_font_scales");
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
};

export const saveElementFontScales = (scales: ElementFontScaleMap): void => {
  safeLocalStorage.setItem("stitch_dvr_element_font_scales", JSON.stringify(scales));
};

/**
 * Clears all individual element font adjustments and restores clean defaults.
 */
export const resetAllElementFontScales = (): void => {
  safeLocalStorage.setItem("stitch_dvr_element_font_sizes", "{}");
  safeLocalStorage.setItem("stitch_dvr_element_font_scales", "{}");
  updateElementFontStylesheet({});

  if (typeof document !== "undefined") {
    const taggedEls = document.querySelectorAll("[data-font-key], [data-font-size-px]");
    taggedEls.forEach((el) => {
      const htmlEl = el as HTMLElement;
      htmlEl.style.fontSize = "";
      htmlEl.style.lineHeight = "";
      htmlEl.removeAttribute("data-font-size-px");
      htmlEl.removeAttribute("data-base-font-size-px");
      htmlEl.removeAttribute("data-font-key");
    });
  }
};

/**
 * Computes a deterministic, stable identifier for an individual text leaf element.
 */
export const getElementFontKey = (el: HTMLElement): string => {
  // 1. Explicit data-font-id attribute
  const explicitId = el.getAttribute("data-font-id");
  if (explicitId) return explicitId;

  // 2. Already tagged key
  const taggedKey = el.getAttribute("data-font-key");
  if (taggedKey) return taggedKey;

  // 3. Element ID
  if (el.id) return `id_${el.id}`;

  // 4. Semantic text fingerprint
  const tag = el.tagName.toLowerCase();
  const rawText = (el.textContent || "")
    .trim()
    .substring(0, 36)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");

  if (rawText.length >= 2) {
    const scopeEl = el.closest("[data-font-group], [data-section], [id]");
    const scopeId = scopeEl?.getAttribute("data-font-group") || scopeEl?.getAttribute("data-section") || scopeEl?.id || "";
    return scopeId ? `${scopeId}_${tag}_${rawText}` : `${tag}_${rawText}`;
  }

  // 5. Positional fallback
  const parent = el.parentElement;
  const idx = parent ? Array.from(parent.children).indexOf(el) : 0;
  return `${tag}_pos_${idx}`;
};

/**
 * Determines whether an element is a specific text leaf target suitable for individual font resizing.
 */
const findTextLeafElement = (el: HTMLElement | null): HTMLElement | null => {
  if (!el) return null;

  // Ignore interactive controls that handle their own wheel events or inputs
  const tag = el.tagName.toLowerCase();
  if (["input", "textarea", "select", "video", "canvas"].includes(tag)) {
    return null;
  }

  // If explicit data-font-id is set on this element
  if (el.hasAttribute("data-font-id") || el.hasAttribute("data-font-key")) {
    return el;
  }

  // Check if this element is a typical text container
  const isTextElement = ["span", "p", "label", "b", "strong", "em", "i", "small", "code", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th", "li"].includes(tag);

  let hasDirectText = false;
  for (let i = 0; i < el.childNodes.length; i++) {
    const node = el.childNodes[i];
    if (node.nodeType === Node.TEXT_NODE && (node.textContent || "").trim().length > 0) {
      hasDirectText = true;
      break;
    }
  }

  if (isTextElement && hasDirectText) {
    return el;
  }

  // If el wraps a single text leaf child
  if (el.children.length === 1) {
    const child = el.children[0] as HTMLElement;
    return findTextLeafElement(child);
  }

  // If element has direct text nodes
  if (hasDirectText) {
    return el;
  }

  return null;
};

/**
 * Injects dynamic CSS rules into a dedicated stylesheet with exact pixel values.
 * Never uses calc(1em * scale) to eliminate parent font-size inheritance jumps!
 */
const updateElementFontStylesheet = (sizes: ElementFontSizeMap): void => {
  if (typeof document === "undefined") return;

  let styleTag = document.getElementById("stitch-custom-font-styles") as HTMLStyleElement | null;
  if (!styleTag) {
    styleTag = document.createElement("style");
    styleTag.id = "stitch-custom-font-styles";
    document.head.appendChild(styleTag);
  }

  const keys = Object.keys(sizes);
  if (keys.length === 0) {
    styleTag.textContent = "";
    return;
  }

  let css = "";
  keys.forEach((key) => {
    const px = sizes[key];
    if (px && px > 0) {
      css += `
        [data-font-key="${key}"],
        [data-font-id="${key}"] {
          font-size: ${px}px !important;
          line-height: 1.35 !important;
        }
      `;
    }
  });

  styleTag.textContent = css;
};

let lastElementFontCssHash = "";

const applyFontScalesToSubtree = (
  root: Document | HTMLElement,
  sizes: ElementFontSizeMap,
): void => {
  if (root instanceof HTMLElement) {
    const explicitKey = root.getAttribute("data-font-id");
    if (explicitKey && sizes[explicitKey] !== undefined) {
      const px = sizes[explicitKey];
      root.setAttribute("data-font-key", explicitKey);
      root.setAttribute("data-font-size-px", String(px));
      root.style.fontSize = `${px}px`;
    } else if (
      !root.hasAttribute("data-font-key") &&
      root.matches("span, p, small, code, strong, label, h1, h2, h3, h4")
    ) {
      const generatedKey = getElementFontKey(root);
      if (sizes[generatedKey] !== undefined) {
        const px = sizes[generatedKey];
        root.setAttribute("data-font-key", generatedKey);
        root.setAttribute("data-font-size-px", String(px));
        root.style.fontSize = `${px}px`;
      }
    }
  }

  const explicitEls = root.querySelectorAll("[data-font-id]");
  explicitEls.forEach((el) => {
    const htmlEl = el as HTMLElement;
    const key = htmlEl.getAttribute("data-font-id");
    if (key && sizes[key] !== undefined) {
      const px = sizes[key];
      htmlEl.setAttribute("data-font-key", key);
      htmlEl.setAttribute("data-font-size-px", String(px));
      htmlEl.style.fontSize = `${px}px`;
    }
  });

  const textCandidates = root.querySelectorAll(
    "span, p, small, code, strong, label, h1, h2, h3, h4",
  );
  textCandidates.forEach((cand) => {
    const el = cand as HTMLElement;
    if (!el.hasAttribute("data-font-key")) {
      const generatedKey = getElementFontKey(el);
      if (sizes[generatedKey] !== undefined) {
        el.setAttribute("data-font-key", generatedKey);
        el.setAttribute("data-font-size-px", String(sizes[generatedKey]));
        el.style.fontSize = `${sizes[generatedKey]}px`;
      }
    }
  });
};

/**
 * Scans the active DOM tree (or newly mounted subtrees) and ensures elements matching stored keys receive their attribute tags and exact sizes.
 */
export const applyAllElementFontScales = (): void => {
  if (typeof document === "undefined") return;

  const sizes = getElementFontSizes();
  const hash = JSON.stringify(sizes);
  if (hash !== lastElementFontCssHash) {
    lastElementFontCssHash = hash;
    updateElementFontStylesheet(sizes);
  }

  if (Object.keys(sizes).length === 0) return;
  applyFontScalesToSubtree(document, sizes);
};

let wheelHandlerInstalled = false;
let mutationObserver: MutationObserver | null = null;
let lastWheelTimestamp = 0;
let lastTargetElement: HTMLElement | null = null;

export const initAppearanceEngine = (): (() => void) => {
  applyAllAppearanceSettings();
  applyAllElementFontScales();

  // Set up throttled MutationObserver that only inspects newly added subtrees and no-ops when no custom element font sizes exist
  if (typeof MutationObserver !== "undefined" && !mutationObserver) {
    let mutTimeout: any = null;
    const pendingRoots = new Set<HTMLElement>();

    mutationObserver = new MutationObserver((mutations) => {
      const sizes = getElementFontSizes();
      if (Object.keys(sizes).length === 0) {
        pendingRoots.clear();
        return;
      }

      for (let i = 0; i < mutations.length; i++) {
        const added = mutations[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node instanceof HTMLElement && node.isConnected) {
            pendingRoots.add(node);
          }
        }
      }

      if (pendingRoots.size === 0) return;

      if (mutTimeout) clearTimeout(mutTimeout);
      mutTimeout = setTimeout(() => {
        const latestSizes = getElementFontSizes();
        if (Object.keys(latestSizes).length > 0) {
          pendingRoots.forEach((rootEl) => {
            if (rootEl.isConnected) {
              applyFontScalesToSubtree(rootEl, latestSizes);
            }
          });
        }
        pendingRoots.clear();
      }, 150);
    });
    mutationObserver.observe(document.body, { childList: true, subtree: true });
  }

  if (typeof window === "undefined" || wheelHandlerInstalled) return () => {};

  const handleWheel = (e: WheelEvent) => {
    if (!isWheelFontZoomEnabled()) return;

    const rawTarget = e.target as HTMLElement | null;
    if (!rawTarget) return;

    // Direct leaf text element targeting for ultra-fine granularity
    const textLeaf = findTextLeafElement(rawTarget);
    if (!textLeaf) {
      // Not over an individual text item: allow natural page scrolling
      return;
    }

    // Intercept wheel scroll specifically over this text item
    e.preventDefault();
    e.stopPropagation();

    // Wheel event throttling: prevent multiple events from a single physical notch from jumping
    const now = Date.now();
    if (lastTargetElement === textLeaf && now - lastWheelTimestamp < 35) {
      return;
    }
    lastWheelTimestamp = now;
    lastTargetElement = textLeaf;

    const sizes = getElementFontSizes();
    const key = getElementFontKey(textLeaf);

    // 1. Accurately detect the element's current font size
    let currentPx = sizes[key];
    if (!currentPx || isNaN(currentPx)) {
      const attrSize = parseFloat(textLeaf.getAttribute("data-font-size-px") || "");
      if (!isNaN(attrSize) && attrSize > 0) {
        currentPx = attrSize;
      } else {
        // Read true computed font size directly from the element
        const computed = window.getComputedStyle(textLeaf).fontSize;
        currentPx = Math.round(parseFloat(computed)) || 12;
      }
      textLeaf.setAttribute("data-base-font-size-px", String(currentPx));
    }

    // 2. Step smoothly by exactly 1 pixel (or 1 pt equivalent):
    // deltaY < 0 is scroll up (+1px), deltaY > 0 is scroll down (-1px)
    const step = e.deltaY < 0 ? 1 : -1;
    const currentMinPt = getMinFontPt();
    const currentMinPx = Math.round(currentMinPt * 1.3333);
    const nextPx = Math.max(currentMinPx, Math.min(64, currentPx + step));

    // 3. Immediately apply exact pixel size directly to the element
    textLeaf.style.fontSize = `${nextPx}px`;
    textLeaf.style.lineHeight = "1.35";
    textLeaf.setAttribute("data-font-size-px", String(nextPx));
    textLeaf.setAttribute("data-font-key", key);

    // 4. Save to persistent storage and update CSS stylesheet
    sizes[key] = nextPx;
    saveElementFontSizes(sizes);
  };

  window.addEventListener("wheel", handleWheel, { passive: false });
  wheelHandlerInstalled = true;

  return () => {
    window.removeEventListener("wheel", handleWheel);
    wheelHandlerInstalled = false;
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
  };
};

export type PlayheadStyle = "diamond" | "circle" | "arrow" | "pill" | "wedge" | "line";

export interface PlayheadConfig {
  style: PlayheadStyle;
  customColor: string;
  useCustomColor: boolean;
  glowColor: string;
  glowSize: number;
  pulseEnabled: boolean;
  pulseSpeed: number;
  showTopCap?: boolean;
  showBottomCap?: boolean;
}

export const DEFAULT_PLAYHEAD_CONFIG: PlayheadConfig = {
  style: "diamond",
  customColor: "#FACC15",
  useCustomColor: false,
  glowColor: "#FACC15",
  glowSize: 10,
  pulseEnabled: false,
  pulseSpeed: 1.5,
  showTopCap: true,
  showBottomCap: true,
};

export const getPlayheadConfig = (): PlayheadConfig => {
  try {
    const saved = safeLocalStorage.getItem("stitch_dvr_playhead_config");
    if (saved) {
      const parsed = JSON.parse(saved);
      return { ...DEFAULT_PLAYHEAD_CONFIG, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_PLAYHEAD_CONFIG };
};

export const savePlayheadConfig = (config: PlayheadConfig): void => {
  try {
    safeLocalStorage.setItem("stitch_dvr_playhead_config", JSON.stringify(config));
    window.dispatchEvent(new CustomEvent("stitch-playhead-config-changed", { detail: config }));
    window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
  } catch {}
};

export const resetPlayheadConfig = (): PlayheadConfig => {
  savePlayheadConfig(DEFAULT_PLAYHEAD_CONFIG);
  return { ...DEFAULT_PLAYHEAD_CONFIG };
};

export interface ScrubHudConfig {
  opacity: number; // 0.0 to 1.0 (default 0.25 = 25%)
  blur: number; // 0 to 30px (default 12 = 12px)
  showLargeHud: boolean; // Large Scrubbing HUD with mode & guidance (default true)
  showCompactRateHud: boolean; // Compact Scrubbing Speed Rate HUD (default true)
  hudUserLatched: boolean; // True if user manually toggled HUD settings in Settings Menu
  hudVisibleDurationMs: number; // Cumulative visible time in milliseconds
}

export const DEFAULT_SCRUB_HUD_CONFIG: ScrubHudConfig = {
  opacity: 0.25,
  blur: 12,
  showLargeHud: true,
  showCompactRateHud: true,
  hudUserLatched: false,
  hudVisibleDurationMs: 0,
};

export const getScrubHudConfig = (): ScrubHudConfig => {
  try {
    const saved = safeLocalStorage.getItem("stitch_dvr_scrub_hud_config");
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        opacity: typeof parsed.opacity === "number" ? Math.max(0, Math.min(1, parsed.opacity)) : 0.25,
        blur: typeof parsed.blur === "number" ? Math.max(0, Math.min(30, parsed.blur)) : 12,
        showLargeHud: typeof parsed.showLargeHud === "boolean" ? parsed.showLargeHud : true,
        showCompactRateHud: typeof parsed.showCompactRateHud === "boolean" ? parsed.showCompactRateHud : true,
        hudUserLatched: typeof parsed.hudUserLatched === "boolean" ? parsed.hudUserLatched : false,
        hudVisibleDurationMs: typeof parsed.hudVisibleDurationMs === "number" ? Math.max(0, parsed.hudVisibleDurationMs) : 0,
      };
    }
  } catch {}
  return { ...DEFAULT_SCRUB_HUD_CONFIG };
};

export const saveScrubHudConfig = (config: ScrubHudConfig): void => {
  try {
    safeLocalStorage.setItem("stitch_dvr_scrub_hud_config", JSON.stringify(config));
    window.dispatchEvent(new CustomEvent("stitch-scrub-hud-config-changed", { detail: config }));
    window.dispatchEvent(new CustomEvent("stitch-appearance-changed"));
  } catch {}
};

export const resetScrubHudConfig = (): ScrubHudConfig => {
  saveScrubHudConfig(DEFAULT_SCRUB_HUD_CONFIG);
  return { ...DEFAULT_SCRUB_HUD_CONFIG };
};
