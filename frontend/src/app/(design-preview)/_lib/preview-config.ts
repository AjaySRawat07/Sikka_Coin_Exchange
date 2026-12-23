export type PreviewDirectionId = "a" | "b" | "c";
export type PreviewTheme = "dark" | "light";
export type PreviewMode = "DEMO" | "STANDARD";
export type FeedState = "live" | "offline";

export interface PaletteSwatch {
  role: string;
  name: string;
  darkHex: string;
  lightHex: string;
}

export interface ChartPalette {
  bg: string;
  text: string;
  grid: string;
  border: string;
  crosshair: string;
  up: string;
  down: string;
  upVol: string;
  downVol: string;
}

export interface DirectionMeta {
  id: PreviewDirectionId;
  code: "A" | "B" | "C";
  name: string;
  defaultTheme: PreviewTheme;
  intent: string;
  typePairing: { sans: string; numeric: string; weights: string };
  radiusLabel: string;
  density: { label: string; rowPx: number };
  structure: string;
  landingHeadline: string;
  palette: PaletteSwatch[];
  chart: Record<PreviewTheme, ChartPalette>;
}

export const PREVIEW_DIRECTIONS: Record<PreviewDirectionId, DirectionMeta> = {
  a: {
    id: "a",
    code: "A",
    name: "Bullion Terminal",
    defaultTheme: "dark",
    intent:
      "A dense professional desk: flush hairline panels, near-black ink and one disciplined bullion-gold accent.",
    typePairing: { sans: "Inter", numeric: "JetBrains Mono", weights: "400 / 500 / 600" },
    radiusLabel: "4px",
    density: { label: "Compact · 20px rows", rowPx: 20 },
    structure: "Flush 3 columns · trades under ticket on tall screens",
    landingHeadline: "Real books. Paper money.",
    palette: [
      { role: "Canvas", name: "Ink Ground", darkHex: "#0E1015", lightHex: "#F6F5F1" },
      { role: "Surface", name: "Ink Panel", darkHex: "#151821", lightHex: "#FFFFFF" },
      { role: "Elevated", name: "Ink Well", darkHex: "#1D212D", lightHex: "#EFECE6" },
      { role: "Brand", name: "Bullion Gold", darkHex: "#E5A93C", lightHex: "#855600" },
      { role: "Ink", name: "Parchment", darkHex: "#F3F4F6", lightHex: "#14161B" },
    ],
    chart: {
      dark: {
        bg: "#151821",
        text: "#9CA3AF",
        grid: "rgba(243, 244, 246, 0.04)",
        border: "#252A37",
        crosshair: "rgba(229, 169, 60, 0.45)",
        up: "#34D399",
        down: "#F87171",
        upVol: "rgba(52, 211, 153, 0.24)",
        downVol: "rgba(248, 113, 113, 0.24)",
      },
      light: {
        bg: "#FFFFFF",
        text: "#535864",
        grid: "rgba(20, 22, 27, 0.05)",
        border: "#DCD8CE",
        crosshair: "rgba(133, 86, 0, 0.45)",
        up: "#0E6B38",
        down: "#BD1B36",
        upVol: "rgba(14, 107, 56, 0.2)",
        downVol: "rgba(189, 27, 54, 0.2)",
      },
    },
  },
  b: {
    id: "b",
    code: "B",
    name: "Volt Workspace",
    defaultTheme: "dark",
    intent:
      "A roomy modular workspace of floating cards on cool slate, energized by a single electric cobalt accent.",
    typePairing: { sans: "Geist", numeric: "Geist Mono", weights: "400 / 500 / 600" },
    radiusLabel: "10px",
    density: { label: "Comfortable · 24px rows", rowPx: 24 },
    structure: "Floating cards · book and trades side by side ≥ 1600px",
    landingHeadline: "Fast books. Zero risk.",
    palette: [
      { role: "Canvas", name: "Abyss Slate", darkHex: "#0B0F17", lightHex: "#F4F7FB" },
      { role: "Surface", name: "Panel Slate", darkHex: "#121824", lightHex: "#FFFFFF" },
      { role: "Elevated", name: "Raised Slate", darkHex: "#1B2334", lightHex: "#EBF0F7" },
      { role: "Brand", name: "Electric Cobalt", darkHex: "#5892FF", lightHex: "#1D4ED8" },
      { role: "Ink", name: "Ice White", darkHex: "#F1F5F9", lightHex: "#0F172A" },
    ],
    chart: {
      dark: {
        bg: "#121824",
        text: "#94A3B8",
        grid: "rgba(241, 245, 249, 0.04)",
        border: "#222C40",
        crosshair: "rgba(88, 146, 255, 0.5)",
        up: "#2DD49F",
        down: "#FB7185",
        upVol: "rgba(45, 212, 159, 0.24)",
        downVol: "rgba(251, 113, 133, 0.24)",
      },
      light: {
        bg: "#FFFFFF",
        text: "#475569",
        grid: "rgba(15, 23, 42, 0.05)",
        border: "#D4DEEC",
        crosshair: "rgba(29, 78, 216, 0.45)",
        up: "#047253",
        down: "#BE123C",
        upVol: "rgba(4, 114, 83, 0.2)",
        downVol: "rgba(190, 18, 60, 0.2)",
      },
    },
  },
  c: {
    id: "c",
    code: "C",
    name: "Paper Ledger",
    defaultTheme: "light",
    intent:
      "Light-first editorial calm: ruled tables, generous rows and deep pine-teal ink that never reads as a market signal.",
    typePairing: { sans: "Inter", numeric: "IBM Plex Mono", weights: "400 / 500 / 600" },
    radiusLabel: "2px",
    density: { label: "Airy · 28px rows", rowPx: 28 },
    structure: "Chart + ticket on top · side-by-side book and trades below chart",
    landingHeadline: "Calm markets. Paper money.",
    palette: [
      { role: "Canvas", name: "Ledger Paper", darkHex: "#0C110F", lightHex: "#F6F7F5" },
      { role: "Surface", name: "Clean Sheet", darkHex: "#131A17", lightHex: "#FFFFFF" },
      { role: "Elevated", name: "Stone Tint", darkHex: "#1C2622", lightHex: "#ECEEE9" },
      { role: "Brand", name: "Pine Teal", darkHex: "#2CB5A8", lightHex: "#0D6E6E" },
      { role: "Ink", name: "Charcoal", darkHex: "#EFF5F2", lightHex: "#111815" },
    ],
    chart: {
      dark: {
        bg: "#131A17",
        text: "#94A89F",
        grid: "rgba(239, 245, 242, 0.04)",
        border: "#25332D",
        crosshair: "rgba(44, 181, 168, 0.45)",
        up: "#4ADE80",
        down: "#FB7185",
        upVol: "rgba(74, 222, 128, 0.24)",
        downVol: "rgba(251, 113, 133, 0.24)",
      },
      light: {
        bg: "#FFFFFF",
        text: "#4A5751",
        grid: "rgba(17, 24, 21, 0.055)",
        border: "#D2D8D3",
        crosshair: "rgba(13, 110, 110, 0.45)",
        up: "#126E34",
        down: "#BE123C",
        upVol: "rgba(18, 110, 52, 0.2)",
        downVol: "rgba(190, 18, 60, 0.2)",
      },
    },
  },
};

export const DIRECTION_LIST: DirectionMeta[] = [
  PREVIEW_DIRECTIONS.a,
  PREVIEW_DIRECTIONS.b,
  PREVIEW_DIRECTIONS.c,
];

export function parseDirection(raw: string | undefined): PreviewDirectionId | null {
  if (raw === "a" || raw === "b" || raw === "c") return raw;
  return null;
}

export function isDesignPreviewEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PUBLIC_DESIGN_PREVIEW === "true"
  );
}
