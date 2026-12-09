// Map style: how features look, kept apart from the map data (PRD: style). Built-in styles: atlas (M1) and
// parchment (M6, E3). A map picks one with `style:` in its frontmatter, else its project's default.
// Sizes marked "px" are screen pixels in the editor; the SVG export converts them to map units.

export interface Style {
  name: string;
  sea: string; land: string; coast: string; water: string; river: string; forest: string; district: string; farmland: string; slums: string;
  road: string; wall: string; mountain: string; building: string; label: string; halo: string; seaLabel: string;
  coastPx: number; riverPx: number; roadPx: number;
  settlementPx: Record<string, number>; // dot diameter by settlement kind
  labelPx: number[];                    // font size by rank 1..5
  areaLabelPx: number;
  /** Zoom (relative to the whole map fitting the view) from which each rank is shown (ranks 1..5). */
  rankZoom: number[];
  /** Labels grow with zoom by 1 + k·log2(zoom), clamped to [1, maxLabelScale] (review feedback, M0). */
  labelGrowth: number; maxLabelScale: number;
  /** Land shading: "biome" colours (atlas), or "sepia" by height only (parchment). */
  relief: "biome" | "sepia";
  /** Lines drawn in the sea along the coast, as on old maps: distance from the coast (px) and opacity. */
  ripples: { px: number; alpha: number }[];
  /** Paper grain over the map, 0 (none) to 1. */
  paper: number;
  font: string;
  /** Opacity of forest areas. */
  forestAlpha: number;
}

export const ATLAS: Style = {
  name: "atlas",
  sea: "#a9c7d9", land: "#ebe2c6", coast: "#5b6b73", water: "#a9c7d9", river: "#4f7fa3", forest: "#6f8f5e", district: "#e0d3ae", farmland: "#dfe0b4", slums: "#d8c9a6",
  road: "#8a6d4b", wall: "#6b5b4b", mountain: "#7a6a58", building: "#c9b48e", label: "#2b2b2b", halo: "#f7f3e6", seaLabel: "#3e6680",
  coastPx: 1, riverPx: 1.4, roadPx: 1.2,
  settlementPx: { capital: 9, city: 7, port: 6, town: 5, fort: 5, village: 4, hamlet: 3 },
  labelPx: [16, 14, 12, 11, 10],
  areaLabelPx: 18,
  rankZoom: [0, 0, 3, 6, 12], // ranks 1-2 at the overview (changed in M1 from the spike's 0, 2, 4, 8, 16)
  labelGrowth: 0.12, maxLabelScale: 1.35,
  relief: "biome", ripples: [], paper: 0, font: "Georgia, serif", forestAlpha: 0.4,
};

/** Sepia ink on old paper (E3): brown inks, relief by height only, ripples along the coast, paper grain. */
export const PARCHMENT: Style = {
  ...ATLAS,
  name: "parchment",
  sea: "#d6c59c", land: "#f1e3bf", coast: "#4a3522", water: "#d6c59c", river: "#6f5c40", forest: "#6d6a3a", district: "#e8d3a4", farmland: "#ebdfb2", slums: "#dcc597",
  road: "#7a5636", wall: "#4a3522", mountain: "#5b4430", building: "#cfb284", label: "#3a2814", halo: "#f4e7c6", seaLabel: "#5a4529",
  coastPx: 1.6, riverPx: 1.3,
  relief: "sepia", ripples: [{ px: 5, alpha: 0.55 }, { px: 11, alpha: 0.35 }, { px: 19, alpha: 0.2 }], paper: 1,
  font: "'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif", forestAlpha: 0.35,
};

export const STYLES: Record<string, Style> = { atlas: ATLAS, parchment: PARCHMENT };
export const STYLE_NAMES = Object.keys(STYLES);
/** The built-in style of that name; atlas for none or an unknown name (the validator warns about those). */
export const styleNamed = (name: string | undefined): Style => STYLES[(name ?? "").trim().toLowerCase()] ?? ATLAS;

/** Relief colour for a height (20 = coast, 100 = highest peaks). */
const RELIEF: [number, number[]][] = [[20, [235, 226, 198]], [32, [226, 216, 176]], [48, [210, 191, 146]], [64, [186, 160, 118]], [80, [156, 132, 102]], [92, [233, 229, 222]]];
export function reliefColor(h: number): number {
  let i = 0; while (i < RELIEF.length - 2 && h > RELIEF[i + 1][0]) i++;
  const [h0, c0] = RELIEF[i], [h1, c1] = RELIEF[i + 1]; const t = Math.max(0, Math.min(1, (h - h0) / (h1 - h0)));
  const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * t));
  return (c[0] << 16) | (c[1] << 8) | c[2];
}
export const hexColor = (n: number) => "#" + n.toString(16).padStart(6, "0");

const SEPIA: [number, number[]][] = [[20, [241, 227, 191]], [34, [236, 218, 178]], [50, [222, 199, 155]], [66, [196, 168, 124]], [82, [160, 130, 94]], [94, [228, 214, 186]]];
/** Colour of a land cell in a style: its biome (atlas) or its height in sepia (parchment). */
export function cellColor(s: Style, biome: number | undefined, h: number): number {
  if (s.relief === "sepia") {
    let i = 0; while (i < SEPIA.length - 2 && h > SEPIA[i + 1][0]) i++;
    const [h0, c0] = SEPIA[i], [h1, c1] = SEPIA[i + 1]; const t = Math.max(0, Math.min(1, (h - h0) / (h1 - h0)));
    const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * t)); return (c[0] << 16) | (c[1] << 8) | c[2];
  }
  return biome !== undefined ? terrainColor(biome, h) : reliefColor(h);
}

/** Biome colours, darker with height, snow on the highest peaks. Same table as engine/generate/biomes.ts. */
const BIOME_RGB = ["#a9c7d9", "#eef1f2", "#cfd2bf", "#d8d4b0", "#a9bb95", "#ecdcaa", "#d9dba4", "#b5c796", "#9fbb8c", "#f0d9a0", "#e2d89c", "#b3c88a", "#94b580", "#b9c9a8", "#d2c7b4"]
  .map((c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]);
export function terrainColor(biome: number, h: number): number {
  const base = BIOME_RGB[biome] ?? BIOME_RGB[6];
  const k = 1 - 0.32 * Math.max(0, Math.min(1, (h - 20) / 60)); // darker uphill
  let c = base.map((v) => v * k);
  if (h > 82) { const t = Math.min(1, (h - 82) / 10); c = c.map((v) => v + (240 - v) * t); } // snow
  return (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2]);
}

/** Width factors along a river, sources to mouth: generated rivers carry their own; hand-drawn ones taper from 0.4 to width= (default 1.2). */
export function riverWidths(f: { points: number[]; widths?: number[]; attrs: Record<string, string> }): number[] {
  if (f.widths && f.widths.length === f.points.length / 2) return f.widths;
  const n = f.points.length / 2, end = f.attrs.width ? +f.attrs.width : 1.2;
  return Array.from({ length: n }, (_, i) => 0.4 + (end - 0.4) * Math.sqrt(i / Math.max(1, n - 1)));
}

/** City and district maps (G5): rivers have a width in map units, not screen px. */
export const isTown = (level: string | undefined) => level === "city" || level === "district";
/** A river's full width on a city or district map, in map units: width= (default 1.2) x 2 % of the map's shorter side. */
export function townRiverWidth(m: { width: number; height: number }, f: { attrs: Record<string, string> }): number {
  const k = Number(f.attrs.width ?? 1.2); return Math.min(m.width, m.height) * 0.02 * (Number.isFinite(k) && k > 0 ? k : 1.2);
}
/** Widths along a river as the renderers draw it, in map units (px = map units per screen px). */
export function riverDrawWidths(s: Style, m: { width: number; height: number; level: string }, f: { points: number[]; widths?: number[]; mapWidths?: boolean; attrs: Record<string, string> }, px: number): number[] {
  if (isTown(m.level)) { const w = townRiverWidth(m, f); return Array.from({ length: f.points.length / 2 }, () => w); }
  // a random world's rivers (issue #9): their own widths in map units, never thinner than half a pixel at the overview
  if (f.mapWidths && f.widths && f.widths.length === f.points.length / 2) return f.widths.map((v) => Math.max(v, 0.5 * px));
  return riverWidths(f).map((v) => v * s.riverPx * px);
}
/** Width of a road, wall or route line, in map units. */
export function lineDrawWidth(s: Style, type: string, kind: string | undefined, px: number): number {
  return s.roadPx * px * (type === "road" ? ROAD_WIDTH[kind ?? "road"] ?? 1 : type === "wall" ? 3 : 1);
}

/** Road width factor by kind (x roadPx). */
export const ROAD_WIDTH: Record<string, number> = { highway: 1.6, road: 1.1, trail: 0.8, path: 0.7, street: 1, alley: 0.6, "sea-route": 0.8 };
/** Roads drawn dashed, and their dash in screen px at the overview: [dash, gap] (issue #9) */
export const ROAD_DASH: Record<string, [number, number]> = { trail: [4, 2.5], path: [3, 2.5], "sea-route": [5, 4] };
/** Sea routes are drawn in a blue of the style's river, roads in its road colour */
export const roadColor = (s: Style, kind: string | undefined) => (kind === "sea-route" ? s.river : s.road);

/** A colour made darker (k < 1) or lighter (k > 1), as #rrggbb */
export function shade(hex: string, k: number): string {
  const c = [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** How a realm is drawn (issue #9, as Azgaar draws them): a fill, and an edge (solid when dash is null). Hand-drawn
 * regions keep their light tint and dashed edge (D5) */
export interface RealmLook { fill: string; fillAlpha: number; edge: string; edgePx: number; dash: [number, number] | null; clipToLand: boolean }
export function realmLook(f: { type: string; id: string; attrs: Record<string, string> }): RealmLook {
  const c = regionColor(f);
  switch (f.type) {
    case "state": return { fill: c, fillAlpha: 0.32, edge: shade(c, 0.55), edgePx: 1.3, dash: null, clipToLand: true };
    case "province": return { fill: c, fillAlpha: 0.24, edge: shade(c, 0.5), edgePx: 0.8, dash: [1.5, 2], clipToLand: true };
    case "culture": case "religion": return { fill: c, fillAlpha: 0.3, edge: shade(c, 0.6), edgePx: 0.8, dash: null, clipToLand: true };
    default: return { fill: c, fillAlpha: 0.16, edge: c, edgePx: 1.6, dash: borderDash(f.attrs.kind ?? "regional"), clipToLand: false };
  }
}

/** Each marker kind's symbol (Azgaar's marker icons), and one for each of the icons drawn by hand */
export const MARKER_SYMBOL: Record<string, string> = {
  volcano: "🌋", "hot-spring": "♨️", "water-source": "💧", bridge: "🌉", inn: "🍻", lighthouse: "🚨", waterfall: "💦",
  battlefield: "⚔️", dungeon: "🗝️", "lake-monster": "🐉", "sea-monster": "🦑", "hill-monster": "👹", "sacred-mountain": "🗻",
  "sacred-forest": "🌳", "sacred-pinery": "🌲", "sacred-palm-grove": "🌴", brigands: "💰", pirates: "🏴‍☠️", statue: "🗿",
  ruins: "🏺", library: "📚", circus: "🎪", joust: "🤺", fair: "🎠", canoe: "🛶", migration: "🐗", dance: "💃", mirage: "🏜️",
  cave: "🦇", portal: "🌀", rift: "🎆", "disturbed-burial": "💀", necropolis: "🪦", encounter: "🧙",
  pin: "📍", star: "⭐", flag: "🚩", skull: "💀", chest: "💰", camp: "⛺", ruin: "🏛️", tower: "🗼"
};
/** The symbol a marker is drawn with: its kind's, else its icon's, else a pin */
export const markerSymbol = (attrs: Record<string, string>) => MARKER_SYMBOL[attrs.kind ?? ""] ?? MARKER_SYMBOL[attrs.icon ?? ""] ?? MARKER_SYMBOL.pin;

export const AREA_ORDER = ["landmass", "sea", "forest", "culture", "religion", "state", "province", "region", "district", "building"];
/** Areas drawn as a tint with a dashed edge: hand-drawn regions (D5) and generated realms (ADR 0010) */
export const REALM_TYPES = new Set(["region", "state", "province", "culture", "religion"]);
/** The dash of a realm's edge: a state's is national, a province's, culture's and religion's regional */
export const realmDash = (f: { type: string; attrs: Record<string, string> }) => borderDash(f.type === "region" ? (f.attrs.kind ?? "regional") : f.type === "state" ? "national" : "regional");
/** Every part of an area (ADR 0010): an area in parts, or its one ring */
export const areaParts = (f: { points: number[]; parts?: number[][] }) => f.parts ?? [f.points];
export const LINE_ORDER = ["border", "wall", "road", "river", "mountain-range", "route"];

/** Regions (D5) are tinted from this palette, picked by their id, unless they give color="#rrggbb". */
const REGION_COLORS = ["#c0504d", "#4f81bd", "#9bbb59", "#8064a2", "#f79646", "#4bacc6", "#b9925a", "#c35c9c"];
export function regionColor(f: { id: string; attrs: Record<string, string> }): string {
  if (/^#[0-9a-fA-F]{6}$/.test(f.attrs.color ?? "")) return f.attrs.color;
  let h = 0; for (const ch of f.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return REGION_COLORS[h % REGION_COLORS.length];
}
export const BORDER_COLOR = "#8a3b3b";
/** Dash pattern of region edges and borders, in screen px at the overview: [dash, gap]. */
export function borderDash(kind?: string): [number, number] { return kind === "disputed" ? [2, 4] : kind === "regional" ? [5, 3] : [9, 3]; }

export function areaFill(s: Style, type: string, kind?: string) {
  if (type === "landmass") return s.land;
  if (type === "sea") return kind === "ocean" ? s.sea : s.water;
  if (type === "forest") return s.forest;
  if (type === "district") return kind === "farmland" ? s.farmland : kind === "slums" ? s.slums : s.district;
  if (REALM_TYPES.has(type)) return "#c0504d"; // replaced per region by regionColor
  return s.building;
}
export function lineColor(s: Style, type: string) {
  return type === "river" ? s.river : type === "wall" ? s.wall : type === "mountain-range" ? s.mountain : s.road;
}
export function labelScale(s: Style, zoom: number) {
  return Math.min(s.maxLabelScale, Math.max(1, 1 + s.labelGrowth * Math.log2(Math.max(zoom, 1e-6))));
}
/** Mountain symbols along a polyline: triangles every `step` map units, `size` map units tall. Flat triples [x, y, size]. */
export function mountainMarks(points: number[], step: number, size: number): number[] {
  const out: number[] = []; let carry = step / 2;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const x0 = points[i], y0 = points[i + 1], dx = points[i + 2] - x0, dy = points[i + 3] - y0;
    const L = Math.hypot(dx, dy); let t = carry;
    while (t < L) { const j = ((out.length / 3) % 3) - 1; out.push(x0 + (dx * t) / L, y0 + (dy * t) / L + j * size * 0.15, size * (1 - 0.15 * Math.abs(j))); t += step; }
    carry = t - L;
  }
  return out;
}
