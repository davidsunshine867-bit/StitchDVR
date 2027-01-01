import type { SubtitleStyleConfig } from "./types";

/**
 * The 99 caption looks. "clean" ones are for videos without captions of their own. "cover" ones also hide
 * captions that are part of the picture: they blur what is behind the box and fade out at its edges, so there
 * is no hard-edged block on the video.
 */
export type CaptionPresetGroup = "clean" | "cover";

export interface CaptionLook {
  id: string;
  name: string;
  group: CaptionPresetGroup;
  look: Partial<SubtitleStyleConfig>;
}

const FONT = {
  ui: '"Inter", "Segoe UI", system-ui, sans-serif',
  bahn: 'Bahnschrift, "Segoe UI", sans-serif',
  georgia: 'Georgia, "Times New Roman", serif',
  palatino: '"Palatino Linotype", Palatino, Georgia, serif',
  cambria: 'Cambria, Georgia, serif',
  candara: 'Candara, "Segoe UI", sans-serif',
  trebuchet: '"Trebuchet MS", sans-serif',
  verdana: 'Verdana, Arial, sans-serif',
  arial: 'Arial, Helvetica, sans-serif',
  impact: 'Impact, "Arial Black", sans-serif',
  franklin: '"Franklin Gothic Medium", "Arial Narrow", Arial, sans-serif',
  mono: '"JetBrains Mono", "Consolas", ui-monospace, monospace',
  ink: '"Ink Free", "Segoe Print", cursive',
  print: '"Segoe Print", "Comic Sans MS", cursive',
  jhenghei: '"Microsoft JhengHei UI", "Microsoft JhengHei", sans-serif',
  ming: 'PMingLiU, MingLiU, MingLiU-ExtB, "Times New Roman", serif',
  kai: 'DFKai-SB, BiauKai, KaiTi, Georgia, serif',
} as const;

export const FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "Inter / Segoe UI", value: FONT.ui },
  { label: "Microsoft JhengHei (繁體中文 黑體)", value: FONT.jhenghei },
  { label: "MingLiU (繁體中文 明體)", value: FONT.ming },
  { label: "Kai (繁體中文 楷體)", value: FONT.kai },
  { label: "Arial", value: FONT.arial },
  { label: "Bahnschrift", value: FONT.bahn },
  { label: "Cambria", value: FONT.cambria },
  { label: "Candara", value: FONT.candara },
  { label: "Franklin Gothic", value: FONT.franklin },
  { label: "Georgia", value: FONT.georgia },
  { label: "Impact", value: FONT.impact },
  { label: "Ink Free (handwriting)", value: FONT.ink },
  { label: "JetBrains Mono / Consolas", value: FONT.mono },
  { label: "Palatino", value: FONT.palatino },
  { label: "Segoe Print (handwriting)", value: FONT.print },
  { label: "Trebuchet MS", value: FONT.trebuchet },
  { label: "Verdana", value: FONT.verdana },
];

type Shade = "none" | "soft" | "deep" | "hard" | "lift";

const SHADES: Record<Shade, Partial<SubtitleStyleConfig>> = {
  none: { shadowEnabled: false },
  soft: { shadowEnabled: true, shadowLayers: 2, shadowOffsetX: 0, shadowOffsetY: 1, shadowBlur: 5 },
  deep: { shadowEnabled: true, shadowLayers: 3, shadowOffsetX: 0, shadowOffsetY: 2, shadowBlur: 8 },
  hard: { shadowEnabled: true, shadowLayers: 1, shadowOffsetX: 2, shadowOffsetY: 2, shadowBlur: 0 },
  lift: { shadowEnabled: true, shadowLayers: 2, shadowOffsetX: 0, shadowOffsetY: 4, shadowBlur: 12 },
};

/** current, history and future line colors */
type Colors = [string, string, string];

const base = (
  font: keyof typeof FONT,
  [current, history, future]: Colors,
  weight: number,
  stroke: [number, string] | null,
  shade: Shade,
): Partial<SubtitleStyleConfig> => ({
  fontFamily: FONT[font],
  chatCurrentColor: current,
  chatHistoryColor: history,
  chatFutureColor: future,
  chatCurrentFontWeight: weight,
  chatHistoryFontWeight: Math.max(400, weight - 200),
  chatFutureFontWeight: Math.max(400, weight - 200),
  chatHistoryOpacity: 0.75,
  chatFutureOpacity: 0.65,
  chatCurrentItalic: false,
  chatHistoryItalic: false,
  chatFutureItalic: false,
  textTransform: "none",
  fauxStrokePx: 0,
  strokeEnabled: Boolean(stroke),
  strokeWidth: stroke?.[0] ?? 1,
  strokeColor: stroke?.[1] ?? "#000000",
  shadowColor: "#000000",
  glowEnabled: false,
  chatBgEnabled: false,
  coverEnabled: false,
  ...SHADES[shade],
});

const glow = (color: string, radius: number, intensity = 0.8): Partial<SubtitleStyleConfig> => ({
  glowEnabled: true,
  glowColor: color,
  glowRadius: radius,
  glowIntensity: intensity,
});

/** A see-through panel behind the lines */
const panel = (color: string, opacity: number, radius: number): Partial<SubtitleStyleConfig> => ({
  chatBgEnabled: true,
  chatBgColor: color,
  chatBgOpacity: opacity,
  chatBorderRadius: radius,
  chatPaddingX: 18,
  chatPaddingY: 10,
  chatBlurEnabled: true,
});

const cover = (
  shape: SubtitleStyleConfig["coverShape"],
  color: string,
  opacity: number,
  blur: number,
  minWidth = 50,
  feather = 26,
): Partial<SubtitleStyleConfig> => ({
  coverEnabled: true,
  coverShape: shape,
  coverColor: color,
  coverOpacity: opacity,
  coverBlurPx: blur,
  coverFeatherPx: feather,
  coverMinWidthPct: minWidth,
  coverPadX: shape === "pill" ? 24 : 40,
  coverPadY: shape === "pill" ? 8 : 18,
});

type Row = [string, Partial<SubtitleStyleConfig>];

const K = "#000000";
const W = "#FFFFFF";

const CLEAN: Row[] = [
  // Everyday
  ["Pure White", base("ui", [W, "#D4D4D8", "#A1A1AA"], 700, [1.4, K], "deep")],
  ["Streaming Night", base("ui", [W, "#CBD5E1", "#94A3B8"], 600, null, "deep")],
  ["Soft Ivory", base("candara", ["#FFF8E7", "#E7DCC3", "#BFB59E"], 700, [1.2, "#1C1917"], "soft")],
  ["Movie Yellow", base("arial", ["#FFE94A", "#E5CF3C", "#BFAE4A"], 700, [1.6, K], "soft")],
  ["Theater Gold", base("georgia", ["#FFD98A", "#D9B36A", "#A88C58"], 700, [1.2, "#1A0F00"], "deep")],
  ["Bold Outline", base("arial", [W, "#E4E4E7", "#D4D4D8"], 900, [3, K], "none")],
  ["Thin Line", base("ui", [W, "#E2E8F0", "#CBD5E1"], 400, [0.8, K], "soft")],
  ["Hard Shadow", base("franklin", [W, "#E5E5E5", "#BDBDBD"], 700, [1, K], "hard")],
  ["Floating Letters", base("bahn", [W, "#D6E4F0", "#A9BCCD"], 700, null, "lift")],
  ["Easy Read", base("verdana", [W, "#FDE68A", "#93C5FD"], 700, [2.2, K], "soft")],
  // Color sets
  ["Sunset Trio", base("ui", ["#FFF1E6", "#FB923C", "#F472B6"], 700, [1.4, "#1F0A05"], "deep")],
  ["Ocean Trio", base("ui", ["#F0FDFF", "#22D3EE", "#60A5FA"], 700, [1.4, "#03131F"], "deep")],
  ["Forest Trio", base("candara", ["#F7FEE7", "#86EFAC", "#5EEAD4"], 700, [1.4, "#052E16"], "deep")],
  ["Lavender Dusk", base("ui", ["#FAF5FF", "#C4B5FD", "#F0ABFC"], 700, [1.4, "#1E1036"], "deep")],
  ["Cherry Blossom", base("candara", ["#FFF1F5", "#F9A8D4", "#FBCFE8"], 700, [1.4, "#3B0A1E"], "soft")],
  ["Mint Cream", base("bahn", ["#ECFDF5", "#6EE7B7", "#A7F3D0"], 600, [1.2, "#022C22"], "soft")],
  ["Peach Soda", base("trebuchet", ["#FFEDD5", "#FDBA74", "#FDA4AF"], 700, [1.6, "#431407"], "soft")],
  ["Ice Blue", base("bahn", ["#E0F2FE", "#7DD3FC", "#BAE6FD"], 600, [1.2, "#082F49"], "deep")],
  ["Ruby", base("georgia", ["#FFE4E6", "#FB7185", "#FDA4AF"], 700, [1.4, "#4C0519"], "deep")],
  ["Emerald", base("ui", ["#6EE7B7", "#34D399", "#A7F3D0"], 800, [1.8, "#022C22"], "soft")],
  ["Sapphire", base("ui", ["#BFDBFE", "#60A5FA", "#93C5FD"], 800, [1.8, "#0B1B46"], "soft")],
  ["Amber Terminal", base("mono", ["#FCD34D", "#D9A441", "#A37B2C"], 600, [1.2, "#1C1000"], "soft")],
  ["Silver Screen", base("palatino", ["#F1F5F9", "#CBD5E1", "#94A3B8"], 700, [1, "#0F172A"], "lift")],
  ["Copper", base("cambria", ["#FBD5B5", "#D9925B", "#B87A4B"], 700, [1.4, "#2A1206"], "deep")],
  // Glow
  ["Neon Pink", { ...base("bahn", ["#FFE4F3", "#F9A8D4", "#F0ABFC"], 700, null, "soft"), ...glow("#EC4899", 16) }],
  ["Neon Lime", { ...base("bahn", ["#F7FEE7", "#BEF264", "#86EFAC"], 700, null, "soft"), ...glow("#84CC16", 16) }],
  ["Neon Violet", { ...base("bahn", ["#F5F3FF", "#C4B5FD", "#A5B4FC"], 700, null, "soft"), ...glow("#8B5CF6", 18) }],
  ["Neon Orange", { ...base("bahn", ["#FFF7ED", "#FDBA74", "#FCD34D"], 700, null, "soft"), ...glow("#F97316", 16) }],
  ["Arcade", { ...base("mono", ["#A5F3FC", "#F0ABFC", "#FDE047"], 700, [1, "#0B0326"], "none"), ...glow("#D946EF", 14, 0.9) }],
  ["Moonlight", { ...base("georgia", ["#F8FAFC", "#CBD5E1", "#A5B4FC"], 600, null, "soft"), ...glow("#93C5FD", 20, 0.5) }],
  ["Candlelight", { ...base("palatino", ["#FFF7D6", "#FCD9A0", "#E8B57A"], 600, null, "deep"), ...glow("#F59E0B", 18, 0.5) }],
  ["Aurora", { ...base("ui", ["#D1FAE5", "#67E8F9", "#C4B5FD"], 700, null, "deep"), ...glow("#2DD4BF", 20, 0.6) }],
  ["Hot Ember", { ...base("impact", ["#FFEDD5", "#FB923C", "#F87171"], 400, [1.4, "#450A0A"], "none"), ...glow("#DC2626", 18) }],
  ["Halo White", { ...base("ui", ["#111827", "#374151", "#4B5563"], 800, [2.4, W], "none"), ...glow(W, 12, 0.8) }],
  // Character
  ["Comic Pop", base("print", [W, "#FDE047", "#7DD3FC"], 700, [2.6, "#111827"], "hard")],
  ["Handwritten", base("ink", ["#FEFCE8", "#FDE68A", "#D9F99D"], 700, [1.4, "#1C1917"], "deep")],
  ["Headline", { ...base("impact", [W, "#E5E7EB", "#9CA3AF"], 400, [2, K], "soft"), textTransform: "uppercase" }],
  ["Sports Bar", { ...base("franklin", ["#FEF08A", W, "#BAE6FD"], 700, [2, "#172554"], "hard"), textTransform: "uppercase" }],
  ["Typewriter", base("mono", ["#FAFAF9", "#D6D3D1", "#A8A29E"], 500, [1.2, "#0C0A09"], "soft")],
  ["Storybook", base("palatino", ["#FFFBEB", "#FCD34D", "#FDBA74"], 700, [1.4, "#3F1D0B"], "lift")],
  ["Romance", base("georgia", ["#FFF1F2", "#FDA4AF", "#F9A8D4"], 600, null, "lift")],
  ["Noir", base("cambria", ["#F5F5F5", "#A3A3A3", "#737373"], 700, [1.2, K], "lift")],
  ["Sci-Fi", { ...base("bahn", ["#CFFAFE", "#22D3EE", "#0EA5E9"], 500, [0.8, "#083344"], "none"), ...glow("#06B6D4", 12, 0.6) }],
  ["Documentary", base("franklin", ["#FAFAFA", "#D4D4D4", "#A3A3A3"], 500, null, "deep")],
  // Chinese fonts
  ["JhengHei Clear (黑體)", base("jhenghei", [W, "#FDE68A", "#BAE6FD"], 700, [1.8, K], "soft")],
  ["Ming Classic (明體)", base("ming", ["#FFFDF5", "#E7D9B8", "#B8C7D9"], 700, [1.4, "#1C1917"], "deep")],
  ["Kai Brush (楷體)", base("kai", ["#FFF8E1", "#FBBF77", "#A7C7E7"], 700, [1.4, "#27140A"], "deep")],
  ["Hong Kong Cinema", base("jhenghei", ["#FFF36B", W, "#C7F9FF"], 700, [2.4, "#0A1A5C"], "soft")],
  // Light see-through panels
  ["Glass Dark", { ...base("ui", [W, "#D4D4D8", "#A1A1AA"], 600, null, "soft"), ...panel("#0B0F19", 0.42, 14) }],
  ["Glass Light", { ...base("ui", ["#0F172A", "#334155", "#475569"], 700, null, "none"), ...panel("#F8FAFC", 0.62, 14) }],
  ["Glass Blue", { ...base("bahn", ["#EFF6FF", "#93C5FD", "#BFDBFE"], 600, null, "soft"), ...panel("#1E3A8A", 0.42, 18) }],
  ["Glass Rose", { ...base("candara", ["#FFF1F2", "#FDA4AF", "#FECDD3"], 700, null, "soft"), ...panel("#881337", 0.4, 18) }],
  ["Chalkboard", { ...base("print", ["#F0FDF4", "#BBF7D0", "#FEF9C3"], 600, null, "none"), ...panel("#14342B", 0.7, 8) }],
  ["News Ticker", { ...base("franklin", [W, "#FEE2E2", "#FECACA"], 700, null, "none"), ...panel("#991B1B", 0.82, 4) }],
];

const COVER: Row[] = [
  // Soft: blurred with edges that fade away
  ["Vanish", { ...base("ui", [W, "#E4E4E7", "#A1A1AA"], 700, [1.6, K], "deep"), ...cover("soft", K, 0.28, 26) }],
  ["Vanish Wide", { ...base("ui", [W, "#E4E4E7", "#A1A1AA"], 700, [1.6, K], "deep"), ...cover("soft", K, 0.28, 26, 80, 40) }],
  ["Vanish Strong", { ...base("ui", [W, "#D4D4D8", "#A1A1AA"], 700, [1.6, K], "soft"), ...cover("soft", K, 0.55, 36, 60, 34) }],
  ["Pure Blur", { ...base("ui", [W, "#F4F4F5", "#D4D4D8"], 800, [2.2, K], "deep"), ...cover("soft", K, 0.08, 40, 55, 34) }],
  ["Pure Blur Yellow", { ...base("arial", ["#FFE94A", W, "#D4D4D8"], 800, [2.2, K], "deep"), ...cover("soft", K, 0.1, 40, 55, 34) }],
  ["Smoke", { ...base("bahn", ["#F4F4F5", "#C4C4CC", "#92929C"], 600, [1, K], "soft"), ...cover("soft", "#27272A", 0.5, 28) }],
  ["Midnight Mist", { ...base("ui", ["#E0F2FE", "#93C5FD", "#64748B"], 700, [1.2, "#020617"], "soft"), ...cover("soft", "#0B1B3A", 0.5, 28) }],
  ["Plum Mist", { ...base("candara", ["#FAF5FF", "#D8B4FE", "#A78BFA"], 700, [1.2, "#1E1036"], "soft"), ...cover("soft", "#2E1065", 0.45, 28) }],
  ["Forest Mist", { ...base("candara", ["#F0FDF4", "#86EFAC", "#5EEAD4"], 700, [1.2, "#052E16"], "soft"), ...cover("soft", "#052E1C", 0.5, 28) }],
  ["Warm Haze", { ...base("georgia", ["#FFF7ED", "#FDBA74", "#D6A77A"], 700, [1.2, "#1C0D02"], "soft"), ...cover("soft", "#2B1608", 0.5, 28) }],
  ["Rose Haze", { ...base("georgia", ["#FFF1F2", "#FDA4AF", "#E29AAE"], 600, [1.2, "#3B0A1E"], "soft"), ...cover("soft", "#3F0D22", 0.45, 28) }],
  ["White Fog", { ...base("ui", ["#0F172A", "#334155", "#64748B"], 800, [1.6, W], "none"), ...cover("soft", W, 0.55, 30) }],
  ["Cream Fog", { ...base("palatino", ["#292524", "#57534E", "#78716C"], 700, [1.4, "#FFFBEB"], "none"), ...cover("soft", "#FEF3C7", 0.55, 30) }],
  ["Sky Fog", { ...base("bahn", ["#0C4A6E", "#0369A1", "#38719B"], 700, [1.4, "#F0F9FF"], "none"), ...cover("soft", "#E0F2FE", 0.55, 30) }],
  ["Gold on Shadow", { ...base("palatino", ["#FFD98A", "#D9B36A", "#A88C58"], 700, [1.2, K], "deep"), ...cover("soft", K, 0.45, 30) }],
  ["Neon Veil", { ...base("bahn", ["#CFFAFE", "#F0ABFC", "#A5B4FC"], 700, null, "soft"), ...glow("#06B6D4", 14, 0.7), ...cover("soft", "#050816", 0.5, 30) }],
  ["Chinese Drama (黑體)", { ...base("jhenghei", [W, "#FDE68A", "#BAE6FD"], 700, [1.8, K], "deep"), ...cover("soft", K, 0.35, 32, 60, 34) }],
  ["Classic Ming Veil (明體)", { ...base("ming", ["#FFFDF5", "#E7D9B8", "#B8C7D9"], 700, [1.4, K], "deep"), ...cover("soft", "#14100A", 0.45, 30, 60, 34) }],
  // Band: a strip across the whole picture that fades out above and below
  ["Cinema Fade", { ...base("ui", [W, "#D4D4D8", "#A1A1AA"], 700, [1.2, K], "deep"), ...cover("band", K, 0.5, 22, 100, 30) }],
  ["Cinema Fade Light", { ...base("ui", [W, "#E4E4E7", "#D4D4D8"], 700, [1.8, K], "deep"), ...cover("band", K, 0.25, 26, 100, 34) }],
  ["Letterbox", { ...base("franklin", ["#FAFAFA", "#BDBDBD", "#8A8A8A"], 600, null, "none"), ...cover("band", K, 0.92, 20, 100, 10) }],
  ["Letterbox Yellow", { ...base("arial", ["#FFE94A", "#C9B93B", "#8F8535"], 700, null, "none"), ...cover("band", K, 0.92, 20, 100, 10) }],
  ["Blur Strip", { ...base("ui", [W, "#F4F4F5", "#D4D4D8"], 800, [2.2, K], "deep"), ...cover("band", K, 0.06, 40, 100, 30) }],
  ["Navy Strip", { ...base("bahn", ["#EFF6FF", "#93C5FD", "#6B8FC7"], 600, null, "soft"), ...cover("band", "#0A1A3F", 0.6, 26, 100, 28) }],
  ["Wine Strip", { ...base("georgia", ["#FFE4E6", "#FDA4AF", "#C98A97"], 600, null, "soft"), ...cover("band", "#3B0716", 0.6, 26, 100, 28) }],
  ["Teal Strip", { ...base("candara", ["#F0FDFA", "#5EEAD4", "#74B5AE"], 700, null, "soft"), ...cover("band", "#042F2E", 0.6, 26, 100, 28) }],
  ["Morning Strip", { ...base("ui", ["#1E293B", "#475569", "#64748B"], 700, null, "none"), ...cover("band", "#F8FAFC", 0.7, 28, 100, 28) }],
  ["Festival Strip", { ...base("jhenghei", ["#FFE08A", "#FFFFFF", "#F5B5A8"], 700, [1.4, "#4A0707"], "soft"), ...cover("band", "#6B0F0F", 0.6, 26, 100, 28) }],
  // Pill: rounded frosted glass
  ["Frosted Pill", { ...base("ui", [W, "#E4E4E7", "#A1A1AA"], 600, null, "soft"), ...cover("pill", "#18181B", 0.45, 30) }],
  ["Frosted Pill Wide", { ...base("ui", [W, "#E4E4E7", "#A1A1AA"], 600, null, "soft"), ...cover("pill", "#18181B", 0.45, 30, 75) }],
  ["Frosted Snow", { ...base("ui", ["#111827", "#4B5563", "#6B7280"], 700, null, "none"), ...cover("pill", "#F9FAFB", 0.68, 32) }],
  ["Frosted Ocean", { ...base("bahn", ["#ECFEFF", "#67E8F9", "#7FB6C6"], 600, null, "soft"), ...cover("pill", "#083344", 0.55, 30) }],
  ["Frosted Grape", { ...base("candara", ["#FAF5FF", "#D8B4FE", "#A78BFA"], 700, null, "soft"), ...cover("pill", "#3B0764", 0.5, 30) }],
  ["Frosted Honey", { ...base("trebuchet", ["#FFFBEB", "#FCD34D", "#D6B25E"], 700, null, "soft"), ...cover("pill", "#451A03", 0.55, 30) }],
  ["Frosted Leaf", { ...base("candara", ["#F7FEE7", "#BEF264", "#9BBF6A"], 700, null, "soft"), ...cover("pill", "#1A2E05", 0.55, 30) }],
  ["Black Capsule", { ...base("ui", [W, "#D4D4D8", "#8E8E98"], 700, null, "none"), ...cover("pill", K, 0.8, 26) }],
  ["Amber Capsule", { ...base("ui", ["#FDE047", "#EAB308", "#A68A2E"], 800, null, "none"), ...cover("pill", K, 0.8, 26) }],
  ["Paper Label", { ...base("cambria", ["#292524", "#57534E", "#78716C"], 700, null, "none"), ...cover("pill", "#FAF5E6", 0.88, 24) }],
  ["Studio Glass", { ...base("bahn", ["#F8FAFC", "#CBD5E1", "#94A3B8"], 500, null, "soft"), ...cover("pill", "#1E293B", 0.38, 40, 55) }],
  ["Taipei Night (黑體)", { ...base("jhenghei", ["#FFF6D6", "#F9A8D4", "#A5F3FC"], 700, [1, "#1A0B2E"], "soft"), ...cover("pill", "#1A0B2E", 0.55, 32, 55) }],
];

const toLooks = (rows: Row[], group: CaptionPresetGroup): CaptionLook[] =>
  rows.map(([name, look]) => ({
    id: `${group}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`,
    name,
    group,
    look,
  }));

export const CLEAN_LOOKS = toLooks(CLEAN, "clean");
export const COVER_LOOKS = toLooks(COVER, "cover");
