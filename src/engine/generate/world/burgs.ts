// Adapted from Azgaar's Fantasy Map Generator: src/model/political/burgs-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md): `generate`, `getType`, `assignPorts` with its helpers, `definePopulation`,
// `defineFeatures`, `getDefaultGroups`, `defineGroup` and `specify`. Changes (ADR 0009, issue #6): `pack`, `grid`
// and `options` come from the World passed in, and Math.random is the step's random function; d3's quadtree is
// PointIndex below; Pack.findCell is a look at the cell and its neighbours. Names come from toponyms.ts. Roads
// (routes.ts, issue #7) raise a town's population. Not yet: plazas, which Azgaar's markets set (his economy), so
// no town is a caravanserai or a trading post. Left out: emblems (#9), burg styles and icons (drawing), the links to
// Watabou's generators (no network calls), locked burgs, and the editing API.
import type { Random } from "../random.ts";
import type { Burg, CultureType, World } from "./context.ts";
import { Rivers } from "./rivers.ts";
import { Routes } from "./routes.ts";
import { gauss, rn, type Point } from "./utils.ts";

const NON_NAVIGABLE_LAKE_SUBTYPES = new Set<string>(["dry", "frozen", "lava"]); // features-generator.ts
const AUTO_BURG_LIMIT = 0; // options-schema.ts: the town count is worked out from the land
const DEFAULT_CULTURE_TYPE: CultureType = "Generic";

/** Points on a coarse grid, to ask whether one lies within a distance: what Azgaar's code asks of d3's quadtree */
export class PointIndex {
  private cells = new Map<number, Point[]>();
  private readonly size: number;
  constructor(size: number) { this.size = size; }
  private key(x: number, y: number) { return Math.floor(x / this.size) * 100003 + Math.floor(y / this.size); }
  add(p: Point) { const k = this.key(p[0], p[1]); const list = this.cells.get(k); if (list) list.push(p); else this.cells.set(k, [p]); }
  /** Whether a point lies within `radius` of (x, y) */
  has(x: number, y: number, radius: number): boolean {
    const r2 = radius * radius, reach = Math.ceil(radius / this.size);
    const cx = Math.floor(x / this.size), cy = Math.floor(y / this.size);
    for (let i = cx - reach; i <= cx + reach; i++)
      for (let j = cy - reach; j <= cy + reach; j++)
        for (const [px, py] of this.cells.get(i * 100003 + j) ?? []) if ((px - x) ** 2 + (py - y) ** 2 <= r2) return true;
    return false;
  }
}

/** A burg group (Azgaar's src/types/burg-groups.ts), the fields used */
interface BurgGroup {
  name: string;
  order: number;
  isDefault?: boolean;
  min?: number;
  max?: number;
  percentile?: number;
  features?: Partial<Record<"capital" | "citadel" | "walls" | "plaza" | "port" | "temple" | "shanty", boolean>>;
  biomes?: number[];
}

// A burg that could become a port on a given water body.
type PortCandidate = {
  burg: Burg;
  haven: number | null; // adjacent water cell for coastal ports; null for river ports
  portFeatureId: number; // the water/drain feature the port trades on
  landFeature: number; // the landmass the burg sits on
  preferred: boolean; // safe harbour, capital harbour, or river port — promoted unconditionally
  frozen?: boolean; // icebound coast: a port only where its landmass would have none
};

class BurgModule {
  generate(w: World, random: Random) {
    const { pack, grid, options } = w;
    const { cells } = pack;
    const n = cells.i.length;

    let burgs: Burg[] = [0 as unknown as Burg]; // burgs array
    cells.burg = new Uint16Array(n);

    const populatedCells: number[] = [];
    for (let i = 0; i < n; i++) if (cells.s[i] > 0 && cells.culture[i]) populatedCells.push(i);
    if (!populatedCells.length) {
      pack.burgs = burgs; // no populated cells with a culture: no burgs and no states
      return burgs;
    }

    const indexSize = (options.width + options.height) / 100;
    let burgsQuadtree = new PointIndex(indexSize);

    const generateCapitals = () => {
      const randomize = (score: number) => score * (0.5 + random() * 0.5);
      const score = new Int16Array(cells.s.map(randomize));
      const sorted = populatedCells.sort((a, b) => score[b] - score[a]);

      const capitalsNumber = getCapitalsNumber();
      let spacing = (options.width + options.height) / 2 / capitalsNumber; // min distance between capitals

      for (let i = 0; burgs.length <= capitalsNumber; i++) {
        const cell = sorted[i];
        const [x, y] = cells.p[cell];

        if (!burgsQuadtree.has(x, y, spacing)) {
          burgs.push({ cell, x, y, i: burgs.length });
          burgsQuadtree.add([x, y]);
        }

        // reset if all cells were checked and capitals are still missing
        if (i === sorted.length - 1 && burgs.length <= capitalsNumber) {
          burgsQuadtree = new PointIndex(indexSize);
          i = -1;
          burgs = [0 as unknown as Burg];
          spacing /= 1.2;
        }
      }

      burgs.forEach((burg, burgId) => {
        if (!burgId) return;
        burg.i = burgId;
        burg.state = burgId;
        burg.culture = cells.culture[burg.cell];
        burg.feature = cells.f[burg.cell];
        burg.capital = 1;
        cells.burg[burg.cell] = burgId;
      });
    };

    const generateTowns = () => {
      const score = new Int16Array(cells.s.map(townScore));
      const sorted = populatedCells.sort((a, b) => score[b] - score[a]);

      const burgsNumber = getTownsNumber();
      let spacing = (options.width + options.height) / 150 / (burgsNumber ** 0.7 / 66); // min distance between town

      for (let added = 0; added < burgsNumber && spacing > 1; ) {
        for (let i = 0; added < burgsNumber && i < sorted.length; i++) {
          if (cells.burg[sorted[i]]) continue;
          const cell = sorted[i];
          const [x, y] = cells.p[cell];

          const minSpacing = spacing * gauss(random, 1, 0.3, 0.2, 2, 2); // randomize to make placement not uniform
          if (burgsQuadtree.has(x, y, minSpacing)) continue; // to close to existing burg

          const burgId = burgs.length;
          const culture = cells.culture[cell];
          const feature = cells.f[cell];
          burgs.push({ cell, x, y, i: burgId, state: 0, culture, feature, capital: 0 });
          added++;
          cells.burg[cell] = burgId;
          burgsQuadtree.add([x, y]);
        }

        spacing *= 0.5;
      }
    };

    // a town's score: a cell's suitability, randomized (Azgaar's `townScore`)
    function townScore(suitability: number) {
      return suitability * gauss(random, 1, 0.35, 0.3, 2, 3);
    }

    generateCapitals();
    generateTowns();

    pack.burgs = burgs;
    this.assignPorts(w);

    function getCapitalsNumber() {
      let number = options.states.limit;
      if (populatedCells.length < number * 10) number = Math.floor(populatedCells.length / 10); // not enough populated cells
      return number;
    }

    function getTownsNumber() {
      if (options.burgs.limit === AUTO_BURG_LIMIT) {
        const number = rn(populatedCells.length / 5 / (grid.points.length / 10000) ** 0.8);
        return Math.min(number, Math.floor(populatedCells.length / 2)); // sparse graphs would put a burg in every cell
      }
      return Math.min(options.burgs.limit, populatedCells.length);
    }
  }

  getType(w: World, cellId: number, port?: number): CultureType {
    const { cells, features } = w.pack;

    if (port) return "Naval";

    if (cells.t[cellId] === 1 && features[cells.f[cells.haven[cellId]]].type === "lake") return "Lake"; // only coastal cells have a haven

    if (cells.h[cellId] > 60) return "Highland";

    if (cells.r[cellId] && cells.fl[cellId] >= 100) return "River";

    const biome = cells.biome[cellId];
    const population = cells.pop[cellId];
    if (!cells.burg[cellId] || population <= 5) {
      if (population < 5 && [1, 2, 3, 4].includes(biome)) return "Nomadic";
      if (biome > 4 && biome < 10) return "Hunting";
    }

    return DEFAULT_CULTURE_TYPE;
  }

  // Assign port feature ids to burgs and position them appropriately
  assignPorts(w: World) {
    const { cells, burgs } = w.pack;
    const riversById = new Map(w.pack.rivers.map((river) => [river.i, river]));
    for (const burg of burgs) if (burg.i) delete burg.port;

    const candidatesByWater = this.collectPortCandidates(w, burgs);
    for (const candidates of candidatesByWater.values()) {
      if (!candidates.length) continue;
      for (const candidate of this.selectPorts(w, candidates)) this.promoteToPort(w, candidate, riversById);
    }

    // Shift non-port river burgs slightly toward the bank
    for (const burg of burgs) {
      if (!burg.i || burg.port || !cells.r[burg.cell]) continue;
      const [x, y] = this.shiftTowardsRiverBank(w, burg.cell, riversById);
      burg.x = x;
      burg.y = y;
    }
  }

  // Collect every burg that could host a port, grouped by the water body
  private collectPortCandidates(w: World, burgs: Burg[]): Map<number, PortCandidate[]> {
    const { cells } = w.pack;
    const temp = w.grid.cells.temp;

    const byWater = new Map<number, PortCandidate[]>();
    const addCandidate = (candidate: PortCandidate) => {
      if (!byWater.has(candidate.portFeatureId)) byWater.set(candidate.portFeatureId, []);
      byWater.get(candidate.portFeatureId)!.push(candidate);
    };

    for (const burg of burgs) {
      if (!burg.i) continue;
      const haven = cells.haven[burg.cell];
      const landFeature = cells.f[burg.cell];

      if (haven) {
        // sea/lake port candidate
        const harbor = cells.harbor[burg.cell];
        if (!harbor) continue; // not actually adjacent to water
        const featureId = cells.f[haven];
        const feature = w.pack.features[featureId];
        if (!feature || feature.cells <= 1) continue; // no navigable water body
        if (NON_NAVIGABLE_LAKE_SUBTYPES.has(feature.subtype)) continue;
        const frozen = temp[cells.g[burg.cell]] <= 0;

        const portFeatureId =
          feature.type === "lake" && feature.outlet ? (Rivers.resolveLakeDrainFeature(w, featureId) ?? featureId) : featureId;
        const preferred = !frozen && ((harbor && Boolean(burg.capital)) || harbor === 1); // safe harbour or capital
        addCandidate({ burg, haven, portFeatureId, landFeature, preferred, frozen });
      } else {
        // river port candidate
        if (!Rivers.isNavigable(w, burg.cell)) continue;
        const portFeatureId = Rivers.resolveDrainFeature(w, burg.cell);
        if (!portFeatureId) continue;
        addCandidate({ burg, haven: null, portFeatureId, landFeature, preferred: true });
      }
    }

    return byWater;
  }

  private selectPorts(w: World, candidates: PortCandidate[]): PortCandidate[] {
    const { cells } = w.pack;
    const rank = (candidate: PortCandidate) =>
      (candidate.frozen ? 2000 : 0) + (candidate.burg.capital ? -1000 : 0) + (candidate.haven !== null ? cells.harbor[candidate.burg.cell] : 0);

    const promoted = new Set<PortCandidate>();
    for (const c of candidates) if (c.preferred) promoted.add(c);

    const byLand = new Map<number, PortCandidate[]>();
    for (const c of candidates) {
      if (!byLand.has(c.landFeature)) byLand.set(c.landFeature, []);
      byLand.get(c.landFeature)!.push(c);
    }
    for (const group of byLand.values()) {
      if (group.some((c) => promoted.has(c))) continue; // landmass already has a port here
      promoted.add(group.reduce((best, c) => (rank(c) < rank(best) ? c : best)));
    }

    if (promoted.size < 2) {
      const rest = candidates.filter((c) => !promoted.has(c)).sort((a, b) => rank(a) - rank(b));
      for (const c of rest) {
        promoted.add(c);
        if (promoted.size >= 2) break;
      }
    }

    if (promoted.size < 2) return []; // a sea route needs two endpoints; a lone port is useless

    return [...promoted];
  }

  private promoteToPort(w: World, candidate: PortCandidate, riversById: Map<number, World["pack"]["rivers"][number]>): void {
    const { burg, haven, portFeatureId } = candidate;
    burg.port = portFeatureId;
    const [x, y] = haven !== null ? this.getCloseToEdgePoint(w, burg.cell, haven) : this.shiftTowardsRiverBank(w, burg.cell, riversById);
    burg.x = x;
    burg.y = y;
  }

  private getCloseToEdgePoint(w: World, cell1: number, cell2: number): [number, number] {
    const { cells, vertices } = w.pack;
    const [x0, y0] = cells.p[cell1];
    const commonVertices = cells.v[cell1].filter((vertex: number) => vertices.c[vertex].some((c: number) => c === cell2));
    const [x1, y1] = vertices.p[commonVertices[0]];
    const [x2, y2] = vertices.p[commonVertices[1]];
    const xEdge = (x1 + x2) / 2;
    const yEdge = (y1 + y2) / 2;
    return [rn(x0 + 0.95 * (xEdge - x0), 2), rn(y0 + 0.95 * (yEdge - y0), 2)];
  }

  // Move a river burg off the river centerline onto a bank
  private shiftTowardsRiverBank(w: World, cellId: number, riversById: Map<number, World["pack"]["rivers"][number]>): Point {
    const { cells } = w.pack;
    const [x, y] = cells.p[cellId];
    const shift = Math.min(cells.fl[cellId] / 200, 0.6);

    const tangent = this.getRiverTangent(w, cellId, riversById);
    if (!tangent) {
      // No usable course (single-cell river, or cell missing from river path): nudge on axes
      const xShifted = cellId % 2 ? x + shift : x - shift;
      const yShifted = cells.r[cellId] % 2 ? y + shift : y - shift;
      return this.withinCell(w, cellId, [rn(xShifted, 2), rn(yShifted, 2)]);
    }

    // Perpendicular to the course
    const [tx, ty] = tangent;
    const length = Math.hypot(tx, ty);
    const side = cellId % 2 ? 1 : -1;
    const xShifted = x + (-ty / length) * shift * side;
    const yShifted = y + (tx / length) * shift * side;
    return this.withinCell(w, cellId, [rn(xShifted, 2), rn(yShifted, 2)]);
  }

  // a shift past the edge of a tiny cell would put the burg in its neighbor: it stays at the centre then
  private withinCell(w: World, cellId: number, point: Point): Point {
    const { p, c } = w.pack.cells;
    const d = (i: number) => (p[i][0] - point[0]) ** 2 + (p[i][1] - point[1]) ** 2;
    const inside = c[cellId].every((nb) => d(nb) >= d(cellId)); // the nearest centre's cell holds the point
    return inside ? point : [p[cellId][0], p[cellId][1]];
  }

  // Local river course direction at a cell
  private getRiverTangent(w: World, cellId: number, riversById: Map<number, World["pack"]["rivers"][number]>): Point | null {
    const { cells } = w.pack;
    const river = riversById.get(cells.r[cellId]);
    if (!river) return null;

    const idx = river.cells.indexOf(cellId);
    if (idx === -1) return null;

    const prevCell = river.cells[idx - 1];
    const nextCell = river.cells[idx + 1];
    const from = prevCell !== undefined && prevCell >= 0 ? cells.p[prevCell] : cells.p[cellId];
    const to = nextCell !== undefined && nextCell >= 0 ? cells.p[nextCell] : cells.p[cellId];

    const tx = to[0] - from[0];
    const ty = to[1] - from[1];
    if (tx === 0 && ty === 0) return null;
    return [tx, ty];
  }

  definePopulation(w: World, burg: Burg, random: Random) {
    const cellId = burg.cell;
    let population = w.pack.cells.s[cellId] / 5;
    if (burg.capital) population *= 1.5;
    const connectivityRate = Routes.getConnectivityRate(cellId);
    if (connectivityRate) population *= connectivityRate;
    population *= gauss(random, 1, 1, 0.25, 4, 5); // randomize
    population += ((burg.i % 100) - (cellId % 100)) / 1000; // unround
    burg.population = rn(Math.max(population, 0.01), 3);
  }

  private defineFeatures(w: World, burg: Burg, random: Random) {
    const P = (p: number) => random() < p;
    const pop = burg.population as number;
    burg.citadel = Number(burg.capital || (pop > 50 && P(0.75)) || (pop > 15 && P(0.5)) || P(0.1));
    burg.walls = Number(burg.capital || pop > 30 || (pop > 20 && P(0.75)) || (pop > 10 && P(0.5)) || P(0.1));
    burg.shanty = Number(pop > 60 || (pop > 40 && P(0.75)) || (pop > 20 && burg.walls && P(0.4)));
    const religion = w.pack.cells.religion?.[burg.cell] ?? 0;
    const theocracy = w.pack.states[burg.state ?? 0]?.form === "Theocracy";
    burg.temple = Number((religion && theocracy && P(0.5)) || pop > 50 || (pop > 35 && P(0.75)) || (pop > 20 && P(0.5)));
  }

  getDefaultGroups(): BurgGroup[] {
    return [
      { name: "capital", order: 9, features: { capital: true } },
      { name: "city", order: 8, percentile: 90, min: 5 },
      { name: "fort", features: { citadel: true, walls: false, plaza: false, port: false }, order: 6, max: 1 },
      { name: "monastery", features: { temple: true, walls: false, plaza: false, port: false }, order: 5, max: 0.8 },
      { name: "caravanserai", features: { port: false, plaza: true }, order: 4, max: 0.8, biomes: [1, 2, 3] },
      { name: "trading_post", order: 3, features: { plaza: true }, max: 0.8, biomes: [5, 6, 7, 8, 9, 10, 11, 12] },
      { name: "village", order: 2, min: 0.1, max: 2 },
      { name: "hamlet", order: 1, features: { plaza: false }, max: 0.1 },
      { name: "town", order: 7, isDefault: true }
    ];
  }

  defineGroup(w: World, burg: Burg, populations: number[], groups: BurgGroup[]) {
    const defaultGroup = groups.find((g) => g.isDefault)!;
    burg.group = defaultGroup.name;

    for (const group of groups) {
      if (group.min && !((burg.population as number) >= group.min)) continue;
      if (group.max && !((burg.population as number) <= group.max)) continue;
      if (group.features) {
        const isFit = Object.entries(group.features).every(([feature, value]) => Boolean(burg[feature as keyof Burg]) === value);
        if (!isFit) continue;
      }
      if (group.biomes && !group.biomes.includes(w.pack.cells.biome[burg.cell])) continue;
      if (group.percentile) {
        const index = bisectLeft(populations, burg.population as number);
        const isFit = index >= Math.floor((populations.length * group.percentile) / 100);
        if (!isFit) continue;
      }

      burg.group = group.name; // apply fitting group
      return;
    }
  }

  /** Give burgs their population, type, features and group; names follow in toponyms.ts */
  specify(w: World, random: Random) {
    const { burgs } = w.pack;
    for (const burg of burgs) {
      if (!burg.i) continue;
      this.definePopulation(w, burg, random);
      burg.type = this.getType(w, burg.cell, burg.port);
      this.defineFeatures(w, burg, random);
    }

    const populations = burgs.filter((b) => b.i).map((b) => b.population as number).sort((a, b) => a - b);
    const groups = this.getDefaultGroups(); // tried in list order, the first that fits wins
    for (const burg of burgs) if (burg.i) this.defineGroup(w, burg, populations, groups);
  }
}

// d3's bisectLeft on a sorted array of numbers
function bisectLeft(values: number[], x: number): number {
  let lo = 0, hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const Burgs = new BurgModule();
