// Ours, not adapted (ADR 0009): turns the world made by the adapted Azgaar steps into what the rest of the
// engine uses, until those steps are adapted too (#6, #7): the packed graph as our CellGraph, its heights,
// the climate, water (lakes and rivers with widths, with their names) and biomes in our types, the outlines
// of land and lakes with their names for features, the cultures (issue #5), and the towns, states and provinces
// (issue #6), and the roads, sea routes and markers (issue #7).
import type { CellGraph } from "../graph.ts";
import type { Climate } from "../climate.ts";
import type { River as EngineRiver, Water } from "../rivers.ts";
import type { Cultures } from "../cultures.ts";
import { BIOME, type Biomes } from "../biomes.ts";
import type { World } from "./context.ts";
import { MIN_FLUX_TO_FORM_RIVER, Rivers } from "./rivers.ts";
import { clipPoly, type Point } from "./utils.ts";

/** Azgaar's biome ids (biomes.ts) to ours (../biomes.ts). */
const BIOME_OF: number[] = [
  BIOME.water, // Marine
  BIOME["hot-desert"], // Hot desert
  BIOME.desert, // Cold desert
  BIOME.savanna, // Savanna
  BIOME.grassland, // Grassland
  BIOME["tropical-forest"], // Tropical seasonal forest
  BIOME["temperate-forest"], // Temperate deciduous forest
  BIOME.rainforest, // Tropical rainforest
  BIOME["temperate-rainforest"], // Temperate rainforest
  BIOME.taiga, // Taiga
  BIOME.tundra, // Tundra
  BIOME.glacier, // Glacier
  BIOME.wetland // Wetland
];

export interface Outline {
  /** flat x,y ring, clipped to the map */
  points: number[];
  /** Azgaar's subtype: continent, island, isle, lake_island; freshwater, salt, dry, frozen… */
  subtype: string;
  cells: number;
  /** Azgaar's name for it (toponyms.ts) */
  name?: string;
}

export interface EngineWorld {
  graph: CellGraph;
  h: Float32Array;
  climate: Climate;
  water: Water;
  biomes: Biomes;
  lands: Outline[];
  lakes: Outline[];
  /** the cultures: list without Azgaar's wildlands (culture 0); `of` is -1 on water and in the wildlands */
  cultures: Cultures;
  /** Azgaar's towns (burgs), at their positions (ports at the water's edge) */
  towns: Town[];
  /** states (without Azgaar's neutral lands, state 0) and the state of each cell, 0 for none */
  states: Realm[];
  stateOf: Uint16Array;
  /** provinces and the province of each cell, 0 for none */
  provinces: Realm[];
  provinceOf: Uint16Array;
  /** roads, trails and sea routes */
  routes: { kind: string; name?: string; points: number[] }[];
  /** points of interest, with Azgaar's type, name and legend */
  markers: { type: string; icon: string; name: string; note: string; x: number; y: number }[];
}

/** Our road kind for Azgaar's route group */
const ROAD_KIND: Record<string, string> = { roads: "road", trails: "path", searoutes: "sea-route" };

/** Our marker icon for Azgaar's marker type: the nearest of the few our format has (issue #8 adds more) */
const MARKER_ICON: Record<string, string> = {
  inns: "camp", canoes: "camp", lighthouses: "tower", libraries: "tower", battlefields: "flag", circuses: "flag",
  jousts: "flag", fairs: "flag", dances: "flag", dungeons: "skull", "lake-monsters": "skull", "sea-monsters": "skull",
  "hill-monsters": "skull", brigands: "skull", pirates: "skull", "disturbed-burials": "skull", necropolises: "skull",
  "sacred-mountains": "star", "sacred-forests": "star", "sacred-pineries": "star", "sacred-palm-groves": "star",
  mirage: "star", portals: "star", rifts: "star", statues: "ruin", ruins: "ruin", caves: "chest"
};

export interface Town {
  cell: number; x: number; y: number; name: string;
  /** our settlement kind: capital, city, town, village, hamlet, fort or port */
  kind: string;
  /** Azgaar's burg group: capital, city, fort, monastery, caravanserai, trading_post, village, hamlet, town */
  group: string;
  /** people (Azgaar's population points times 1,000) */
  population: number;
  culture: string;
}

export interface Realm {
  id: number; name: string; fullName: string;
  /** our region kind: empire, kingdom, duchy, realm or province */
  kind: string;
}

/** Our settlement kind for Azgaar's burg group: groups our format has no kind for yet (issue #8) take the nearest */
const KIND_OF_GROUP: Record<string, string> = { capital: "capital", city: "city", town: "town", village: "village", hamlet: "hamlet", fort: "fort", monastery: "village", caravanserai: "town", trading_post: "town" };

/** Our region kind for a state's form name */
function realmKind(formName = ""): string {
  if (/Empire|Caliphate|Khaganate/.test(formName)) return "empire";
  if (/Kingdom|Tsardom|Khanate|Shogunate|Sultanate/.test(formName)) return "kingdom";
  if (/Duchy|Principality|Emirate|Despotate|Ulus|Horde|Satrapy|Beylik|Marches/.test(formName)) return "duchy";
  return "realm";
}

/** The packed graph as our CellGraph: cell polygons turned the same way round as ours, with the
 * neighbour across each polygon edge. */
function packGraph(w: World): CellGraph {
  const { cells, vertices } = w.pack;
  const n = cells.i.length;
  const x = new Float64Array(n), y = new Float64Array(n);
  const nbrStart = new Int32Array(n + 1), cellStart = new Int32Array(n + 1);
  const nbr: number[] = [], verts: number[] = [], edgeNbr: number[] = [];
  const border = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = cells.p[i][0]; y[i] = cells.p[i][1];
    border[i] = cells.b[i] ? 1 : 0;
    nbrStart[i] = nbr.length; nbr.push(...cells.c[i]);
    let v = cells.v[i];
    let area = 0;
    for (let k = 0; k < v.length; k++) { const a = vertices.p[v[k]], b = vertices.p[v[(k + 1) % v.length]]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) v = v.slice().reverse(); // ours run with a positive shoelace area
    cellStart[i] = verts.length;
    for (let k = 0; k < v.length; k++) {
      verts.push(v[k]);
      const a = vertices.c[v[k]], b = vertices.c[v[(k + 1) % v.length]];
      const across = a.find((c) => c !== i && b.includes(c));
      edgeNbr.push(across !== undefined && across < n ? across : -1);
    }
  }
  nbrStart[n] = nbr.length; cellStart[n] = verts.length;
  const vx = new Float64Array(vertices.p.length), vy = new Float64Array(vertices.p.length);
  vertices.p.forEach((p, k) => { if (p) { vx[k] = p[0]; vy[k] = p[1]; } });
  const spacing = w.grid.spacing;
  return { width: w.options.width, height: w.options.height, n, spacing, x, y, nbrStart, nbr: Int32Array.from(nbr), border, vx, vy, cellStart, cellVerts: Int32Array.from(verts), cellEdgeNbr: Int32Array.from(edgeNbr) };
}

const ring = (w: World, vs: number[]): number[] =>
  clipPoly(vs.map((v) => w.pack.vertices.p[v] as Point), w.options.width, w.options.height).flat();

export function toEngine(w: World): EngineWorld {
  const { pack, grid, options } = w;
  const { cells, features } = pack;
  const graph = packGraph(w);
  const n = graph.n;
  const h = Float32Array.from(cells.h);

  // climate, per pack cell from its grid cell. Azgaar's precipitation (0–255, about 5–30 on wet land)
  // to ours (about 0–3, 1 normal)
  const coords = options.geography.coordinates;
  const lat = new Float32Array(n), temp = new Float32Array(n), prec = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const gi = cells.g[i];
    lat[i] = coords.latN - (cells.p[i][1] / options.height) * coords.latT;
    temp[i] = grid.cells.temp[gi];
    prec[i] = grid.cells.prec[gi] / 12;
  }

  // water: lakes, flux, and the rivers with their meandered courses and widths
  const lake = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (h[i] < 20 && features[cells.f[i]]?.type === "lake") lake[i] = 1;
  const rivers: EngineRiver[] = [];
  for (const r of pack.rivers) {
    const pts = Rivers.addMeandering(w, r.cells);
    if (pts.length < 2) continue;
    const offsets = Rivers.getOffsets(pts, r.widthFactor, r.sourceWidth);
    const end = r.cells.at(-1)!;
    const endFeature = end >= 0 && h[end] < 20 ? features[cells.f[end]] : undefined;
    rivers.push({
      cells: r.cells.filter((c) => c >= 0),
      points: pts.flatMap(([px, py]) => [px, py]),
      // Azgaar's half-width (in map pixels of a ~10-unit cell) as our width factor (1 = a normal river)
      widths: offsets.map((o) => 0.35 + o * 1.2),
      flow: r.discharge / MIN_FLUX_TO_FORM_RIVER,
      mouth: end < 0 || endFeature?.type === "ocean" ? "sea" : endFeature?.type === "lake" ? "lake" : "river",
      ...(r.name && { name: r.name }),
    });
  }
  const water: Water = { filled: h, down: new Int32Array(n).fill(-1), flux: Float32Array.from(cells.fl), lake, rivers, threshold: MIN_FLUX_TO_FORM_RIVER };

  const biome = new Uint8Array(n);
  for (let i = 0; i < n; i++) biome[i] = lake[i] ? BIOME.water : BIOME_OF[cells.biome[i]] ?? BIOME.grassland;

  const lands: Outline[] = [], lakes: Outline[] = [];
  for (const f of features) {
    if (!f || f.type === "ocean" || f.vertices.length < 3) continue;
    const o: Outline = { points: ring(w, f.vertices), subtype: f.subtype, cells: f.cells, ...(f.name && { name: f.name }) };
    if (o.points.length < 6) continue;
    (f.type === "island" ? lands : lakes).push(o);
  }
  lands.sort((a, b) => b.cells - a.cells);

  // cultures: Azgaar's ids less one, so the wildlands (0) are -1 as water is
  const of = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (h[i] >= 20 && cells.culture[i]) of[i] = cells.culture[i] - 1;
  const list = pack.cultures.filter((c) => c.i).map((c) => ({ id: c.i - 1, sound: c.base, centre: c.center ?? 0, name: c.name, base: c.base }));

  // towns, states and provinces
  const towns: Town[] = pack.burgs.filter((b) => b.i).map((b) => {
    const group = b.group ?? "town";
    const kind = b.port && group === "town" ? "port" : KIND_OF_GROUP[group] ?? "town";
    return { cell: b.cell, x: b.x, y: b.y, name: b.name ?? "", kind, group, population: Math.round((b.population ?? 0) * 1000), culture: pack.cultures[b.culture ?? 0]?.name ?? "Wildlands" };
  });
  const states: Realm[] = pack.states.filter((s) => s.i).map((s) => ({ id: s.i, name: s.name, fullName: s.fullName ?? s.name, kind: realmKind(s.formName) }));
  const provinces: Realm[] = pack.provinces.filter((p) => p?.i).map((p) => ({ id: p.i, name: p.name, fullName: p.fullName, kind: "province" }));

  const routes = pack.routes.map((r) => ({ kind: ROAD_KIND[r.group] ?? "road", ...(r.name && { name: r.name }), points: r.points.flatMap(([x, y]) => [x, y]) }));
  const markers = pack.markers.map((m) => ({ type: m.type, icon: MARKER_ICON[m.type] ?? "pin", name: m.name, note: m.note ?? "", x: m.x, y: m.y }));

  return { graph, h, climate: { lat, temp, prec }, water, biomes: { biome, moisture: new Float32Array(n) }, lands, lakes, cultures: { list, of }, towns, states, stateOf: Uint16Array.from(cells.state), provinces, provinceOf: Uint16Array.from(cells.province), routes, markers };
}
