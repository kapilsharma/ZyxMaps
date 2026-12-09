// Adapted from Azgaar's Fantasy Map Generator: src/model/physical/river-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). Changes (ADR 0009): `grid`, `pack` and `options` come from the World passed
// in; `Math.random` is the step's seeded random function; d3's mean, min and sum come from ./utils.ts.
// Names are given by toponyms.ts (issue #5). Ports (issue #6) use isNavigable, resolveLakeDrainFeature and
// resolveDrainFeature. Left out: locked rivers kept through a regeneration (a locked map is
// never generated again, ADR 0009), the editing API (add, create, remove, rename, set...), the SVG path
// of a river (getRiverPath: our renderer draws rivers) and logging.
import type { Random } from "../random.ts";
import type { River, World } from "./context.ts";
import { Lakes } from "./lakes.ts";
import { meander, projectToNearestEdge } from "./path.ts";
import { mean, min, rn, rw, sum, type Point } from "./utils.ts";

export const MIN_FLUX_TO_FORM_RIVER = 30;
export const MIN_NAVIGABLE_FLUX = 100;
export const DEFAULT_RIVER_GROUP = "regular";

class RiverModule {
  private FLUX_FACTOR = 500;
  private MAX_FLUX_WIDTH = 1;
  private LENGTH_FACTOR = 200;
  private LENGTH_STEP_WIDTH = 1 / this.LENGTH_FACTOR;
  private LENGTH_PROGRESSION = [1, 1, 2, 3, 5, 8, 13, 21, 34].map(n => n / this.LENGTH_FACTOR);

  riverTypes = {
    main: {
      big: { River: 1 },
      small: { Creek: 9, River: 3, Brook: 3, Stream: 1 }
    },
    fork: {
      big: { Fork: 1 },
      small: { Branch: 1 }
    }
  };

  /** Generate rivers from the heightmap */
  generate(w: World, allowErosion = true) {
    const { grid, pack, options } = w;
    const { cells, features } = pack;

    const riversData: { [riverId: number]: number[] } = {};
    const riverParents: { [key: number]: number } = {};

    const addCellToRiver = (cellId: number, riverId: number) => {
      if (!riversData[riverId]) riversData[riverId] = [cellId];
      else riversData[riverId].push(cellId);
    };

    const drainWater = () => {
      const cellsNumberModifier = (options.points / 10000) ** 0.25;

      const prec = grid.cells.prec;
      const land = Array.from(cells.i).filter((i: number) => h[i] >= 20).sort((a: number, b: number) => h[b] - h[a]);
      const lakeOutCells = Lakes.defineClimateData(w, h);

      for (const i of land) {
        cells.fl[i] += prec[cells.g[i]] / cellsNumberModifier; // add flux from precipitation

        // create lake outlet if lake is not in deep depression and flux > evaporation
        const lakes = lakeOutCells[i]
          ? features.filter(feature => feature && i === feature.outCell && feature.flux > feature.evaporation)
          : [];
        for (const lake of lakes) {
          const lakeCell = cells.c[i].find((c: number) => h[c] < 20 && cells.f[c] === lake.i)!;
          cells.fl[lakeCell] += Math.max(lake.flux - lake.evaporation, 0); // not evaporated lake water drains to outlet

          // allow chain lakes to retain identity
          if (cells.r[lakeCell] !== lake.river) {
            const sameRiver = cells.c[lakeCell].some((c: number) => cells.r[c] === lake.river);

            if (sameRiver) {
              cells.r[lakeCell] = lake.river as number;
              addCellToRiver(lakeCell, lake.river as number);
            } else {
              cells.r[lakeCell] = riverNext;
              addCellToRiver(lakeCell, riverNext);
              riverNext++;
            }
          }

          lake.outlet = cells.r[lakeCell];
          flowDown(i, cells.fl[lakeCell], lake.outlet);
        }

        // assign all tributary rivers to outlet basin
        const outlet = lakes[0]?.outlet;
        for (const lake of lakes) {
          if (!Array.isArray(lake.inlets)) continue;
          for (const inlet of lake.inlets) {
            riverParents[inlet] = outlet as number;
          }
        }

        // near-border cell: pour water out of the screen
        if (cells.b[i] && cells.r[i]) {
          addCellToRiver(-1, cells.r[i]);
          continue;
        }

        // downhill cell (make sure it's not in the source lake)
        let min = null;
        if (lakeOutCells[i]) {
          const filtered = cells.c[i].filter((c: number) => !lakes.map(lake => lake.i).includes(cells.f[c]));
          min = filtered.sort((a: number, b: number) => h[a] - h[b])[0];
        } else if (cells.haven[i]) {
          min = cells.haven[i];
        } else {
          min = cells.c[i].reduce((minCell, c) => (h[c] < h[minCell] ? c : minCell));
        }

        // cells is depressed
        if (h[i] <= h[min]) continue;

        if (cells.fl[i] < MIN_FLUX_TO_FORM_RIVER) {
          // flux is too small to operate as a river
          if (h[min] >= 20) cells.fl[min] += cells.fl[i];
          continue;
        }

        // proclaim a new river
        if (!cells.r[i]) {
          cells.r[i] = riverNext;
          addCellToRiver(i, riverNext);
          riverNext++;
        }

        flowDown(min, cells.fl[i], cells.r[i]);
      }
    };

    const flowDown = (toCell: number, fromFlux: number, river: number) => {
      const toFlux = cells.fl[toCell] - cells.conf[toCell];
      const toRiver = cells.r[toCell];

      if (toRiver) {
        // downhill cell already has river assigned
        if (fromFlux > toFlux) {
          cells.conf[toCell] += cells.fl[toCell]; // mark confluence
          if (h[toCell] >= 20) riverParents[toRiver] = river; // min river is a tributary of current river
          cells.r[toCell] = river; // re-assign river if downhill part has less flux
        } else {
          cells.conf[toCell] += fromFlux; // mark confluence
          if (h[toCell] >= 20) riverParents[river] = toRiver; // current river is a tributary of min river
        }
      } else cells.r[toCell] = river; // assign the river to the downhill cell

      if (h[toCell] < 20) {
        // pour water to the water body
        const waterBody = features[cells.f[toCell]];
        if (waterBody.type === "lake") {
          if (!waterBody.river || fromFlux > (waterBody.enteringFlux as number)) {
            waterBody.river = river;
            waterBody.enteringFlux = fromFlux;
          }
          waterBody.flux = waterBody.flux + fromFlux;
          if (!waterBody.inlets) waterBody.inlets = [river];
          else waterBody.inlets.push(river);
        }
      } else {
        // propagate flux and add next river segment
        cells.fl[toCell] += fromFlux;
      }

      addCellToRiver(toCell, river);
    };

    const defineRivers = () => {
      // re-initialize rivers and confluence arrays
      cells.r = new Uint16Array(cells.i.length);
      cells.conf = new Uint16Array(cells.i.length);
      pack.rivers = [];

      const defaultWidthFactor = this.getDefaultWidthFactor(w);
      const mainStemWidthFactor = defaultWidthFactor * 1.2;

      for (const key in riversData) {
        const riverCells = riversData[key];
        if (riverCells.length < 3) continue; // exclude tiny rivers

        const riverId = +key;
        for (const cell of riverCells) {
          if (cell < 0 || cells.h[cell] < 20) continue;

          // mark real confluences and assign river to cells
          if (cells.r[cell]) cells.conf[cell] = 1;
          else cells.r[cell] = riverId;
        }

        const source = riverCells[0];
        const mouth = riverCells[riverCells.length - 2];
        const parent = riverParents[key] || 0;

        const widthFactor = !parent || parent === riverId ? mainStemWidthFactor : defaultWidthFactor;
        const meanderedPoints = this.addMeandering(w, riverCells);
        const discharge = cells.fl[mouth]; // m3 in second
        const length = this.getApproximateLength(meanderedPoints.map(([x, y]) => [x, y]));
        const sourceWidth = this.getSourceWidth(cells.fl[source]);
        const width = this.getWidth(
          this.getOffset({ flux: discharge, pointIndex: meanderedPoints.length, widthFactor, startingWidth: sourceWidth })
        );

        pack.rivers.push({
          i: riverId,
          source,
          mouth,
          discharge,
          length,
          width,
          widthFactor,
          sourceWidth,
          parent,
          cells: riverCells,
          group: this.pickGroup(w, riverCells)
        } as River);
      }
    };

    const downcutRivers = () => {
      const MAX_DOWNCUT = 5;

      for (const i of pack.cells.i) {
        if (cells.h[i] < 35) continue; // don't donwcut lowlands
        if (!cells.fl[i]) continue;

        const higherCells = cells.c[i].filter((c: number) => cells.h[c] > cells.h[i]);
        const higherFlux = higherCells.reduce((acc: number, c: number) => acc + cells.fl[c], 0) / higherCells.length;
        if (!higherFlux) continue;

        const downcut = Math.floor(cells.fl[i] / higherFlux);
        if (downcut) cells.h[i] -= Math.min(downcut, MAX_DOWNCUT);
      }
    };

    const calculateConfluenceFlux = () => {
      for (const i of cells.i) {
        if (!cells.conf[i]) continue;

        const sortedInflux = cells.c[i]
          .filter((c: number) => cells.r[c] && h[c] > h[i])
          .map((c: number) => cells.fl[c])
          .sort((a: number, b: number) => b - a);
        cells.conf[i] = sortedInflux.reduce((acc: number, flux: number, index: number) => (index ? acc + flux : acc), 0);
      }
    };

    cells.fl = new Uint16Array(cells.i.length); // water flux array
    cells.r = new Uint16Array(cells.i.length); // rivers array
    cells.conf = new Uint16Array(cells.i.length); // confluences array: holds flux until calculateConfluenceFlux
    let riverNext = 1;

    const h = this.alterHeights(w);
    Lakes.detectCloseLakes(w, h);
    this.resolveDepressions(w, h);
    drainWater();
    defineRivers();
    this.unifyGroups(w, pack.rivers);

    calculateConfluenceFlux();
    Lakes.cleanupLakeData(w);

    if (allowErosion) {
      cells.h = Uint8Array.from(h); // apply gradient
      downcutRivers(); // downcut river beds
    }
  }

  alterHeights(w: World): number[] {
    const { h, c, t } = w.pack.cells;
    return Array.from(h).map((h, i) => {
      if (h < 20 || t[i] < 1) return h;
      return h + t[i] / 100 + mean(c[i].map(c => t[c])) / 10000;
    });
  }

  // depression filling algorithm (for a correct water flux modeling)
  resolveDepressions(w: World, h: number[]) {
    const { cells, features } = w.pack;
    const maxIterations = w.options.resolveDepressionsSteps;
    const checkLakeMaxIteration = maxIterations * 0.85;
    const elevateLakeMaxIteration = maxIterations * 0.75;

    const neighbors: number[][] = cells.c;
    const height = (i: number) => features[cells.f[i]].height || h[i]; // height of lake or specific cell

    const lakes = features.filter(feature => feature && feature.type === "lake");
    const land = Array.from(cells.i).filter((i: number) => h[i] >= 20 && !cells.b[i]); // exclude near-border cells
    land.sort((a: number, b: number) => h[a] - h[b]); // lowest cells go first

    // a cell is rechecked only after its own or a neighbor's height changes
    const dirty = new Uint8Array(h.length).fill(1);
    const banks = new Map<number, number[]>(lakes.map(lake => [lake.i, []]));
    for (const i of land) for (const c of neighbors[i]) banks.get(cells.f[c])?.push(i);
    const touchNeighbors = (i: number) => {
      for (const c of neighbors[i]) dirty[c] = 1;
    };
    const touchBanks = (lakeId: number) => {
      for (const i of banks.get(lakeId)!) dirty[i] = 1;
    };

    const progress = [];
    let depressions = Infinity;
    let prevDepressions = null;
    for (let iteration = 0; depressions && iteration < maxIterations; iteration++) {
      if (progress.length > 5 && sum(progress) > 0) {
        // bad progress, abort and set heights back
        this.alterHeights(w).forEach((height, i) => {
          h[i] = height;
        });
        depressions = land.filter((i: number) => {
          const minHeight = min(neighbors[i], height) as number;
          return minHeight < 100 && h[i] <= minHeight;
        }).length;
        break;
      }

      depressions = 0;

      if (iteration < checkLakeMaxIteration) {
        for (const l of lakes) {
          if (l.closed) continue;
          const minHeight = min(l.shoreline.map((s: number) => h[s])) as number;
          if (minHeight >= 100 || l.height > minHeight) continue;

          if (iteration > elevateLakeMaxIteration) {
            for (const i of l.shoreline) {
              h[i] = cells.h[i];
              dirty[i] = 1;
              touchNeighbors(i);
            }
            l.height = (min(l.shoreline.map((s: number) => h[s])) as number) - 1;
            l.closed = true;
            touchBanks(l.i);
            continue;
          }

          depressions++;
          l.height = (minHeight as number) + 0.2;
          touchBanks(l.i);
        }
      }

      for (const i of land) {
        if (!dirty[i]) continue;
        dirty[i] = 0;

        let minHeight = Infinity;
        for (const c of neighbors[i]) {
          const cellHeight = height(c);
          if (cellHeight < minHeight) minHeight = cellHeight;
        }
        if (minHeight >= 100 || h[i] > minHeight) continue;

        depressions++;
        h[i] = minHeight + 0.1;
        touchNeighbors(i);
      }

      prevDepressions !== null && progress.push(depressions - prevDepressions);
      prevDepressions = depressions;
    }
  }

  /** meandered course with the index of each cell's anchor among the points */
  getCourse(w: World, riverCells: number[], riverPoints: Point[] | null = null) {
    const { h, p } = w.pack.cells;
    return meander(riverCells, p, {
      anchors: riverPoints ?? undefined,
      meandering: 0.5,
      startStep: h[riverCells[0]] < 20 ? 1 : 10,
      isWaterCell: riverCells.map(c => c !== -1 && h[c] < 20),
      bounds: { width: w.options.width, height: w.options.height },
      endDirection: this.getJoinDirection(w, riverCells)
    });
  }

  // flow of the river passing through the land cell this one ends in
  getJoinDirection(w: World, riverCells: number[]): Point | undefined {
    const { pack } = w;
    const end = riverCells.at(-1)!;
    if (end < 0 || pack.cells.h[end] < 20) return;

    const owner = pack.rivers.find(river => river.i === pack.cells.r[end]); // the river holding the cell, mostly
    const flow = owner && this.getFlowAt(w, owner, end);
    if (flow) return flow;
    for (const river of pack.rivers) {
      const flow = this.getFlowAt(w, river, end);
      if (flow) return flow;
    }
  }

  private getFlowAt(w: World, river: River, cell: number): Point | undefined {
    const index = river.cells?.indexOf(cell) ?? -1;
    if (index === -1 || index === river.cells.length - 1) return;
    const anchors = this.getRiverPoints(w, river.cells, river.points);
    const [x0, y0] = anchors[Math.max(index - 1, 0)];
    const [x1, y1] = anchors[index + 1];
    return [x1 - x0, y1 - y0];
  }

  addMeandering(w: World, riverCells: number[], riverPoints: Point[] | null = null): [number, number, number][] {
    const { fl } = w.pack.cells;
    const { points, anchorIndices } = this.getCourse(w, riverCells, riverPoints);

    const flux: number[] = new Array(points.length).fill(0);
    anchorIndices.forEach((pointIndex, anchorIndex) => {
      const cellId = riverCells[anchorIndex];
      const fluxCell = cellId === -1 ? riverCells[anchorIndex - 1] : cellId;
      flux[pointIndex] = fl[fluxCell] || 0;
    });

    return points.map(([x, y], idx) => [x, y, flux[idx]]);
  }

  // anchor positions per river cell (cell centers, or override anchors), with -1 cells resolved to the map edge
  getRiverPoints(w: World, riverCells: number[], riverPoints: Point[] | null = null): Point[] {
    if (riverPoints) return riverPoints;

    const { p } = w.pack.cells;
    return riverCells.map((cell, i) => {
      if (cell === -1) return projectToNearestEdge(p[riverCells[i - 1]], w.options.width, w.options.height);
      return p[cell];
    });
  }

  getOffset({
    flux,
    pointIndex,
    widthFactor,
    startingWidth
  }: {
    flux: number;
    pointIndex: number;
    widthFactor: number;
    startingWidth: number;
  }) {
    if (pointIndex === 0) return startingWidth;

    const fluxWidth = Math.min(flux ** 0.7 / this.FLUX_FACTOR, this.MAX_FLUX_WIDTH);
    const lengthWidth =
      pointIndex * this.LENGTH_STEP_WIDTH +
      (this.LENGTH_PROGRESSION[pointIndex] || (this.LENGTH_PROGRESSION.at(-1) as number));
    return widthFactor * (lengthWidth + fluxWidth) + startingWidth;
  }

  getSourceWidth(flux: number) {
    return rn(Math.min(flux ** 0.9 / this.FLUX_FACTOR, this.MAX_FLUX_WIDTH), 2);
  }

  /** The half-width (offset) of a river at each of its meandered points, as getRiverPath grows it. */
  getOffsets(points: [number, number, number][], widthFactor: number, startingWidth: number): number[] {
    let flux = 0;
    return points.map(([, , pointFlux], pointIndex) => {
      if (pointFlux > flux) flux = pointFlux;
      return this.getOffset({ flux, pointIndex, widthFactor, startingWidth });
    });
  }

  specify(w: World, random: Random) {
    const rivers = w.pack.rivers;
    if (!rivers.length) return;
    const smallLength = this.getSmallLength(w);
    const byId = this.byId(w);

    for (const river of rivers) {
      river.parent = this.getParent(river.i, byId);
      river.basin = this.getBasin(river.i, byId);
      river.type = this.getType(river, random, smallLength);
    }
  }

  getType({ i, length, parent }: River, random: Random, smallLength: number) {
    const isSmall = length < smallLength;
    const isFork = i % 3 === 0 && parent && parent !== i; // Azgaar's each(3)(i)
    return rw(random, this.riverTypes[isFork ? "fork" : "main"][isSmall ? "small" : "big"]);
  }

  /** rivers are thinner on denser graphs */
  private getDefaultWidthFactor(w: World): number {
    return rn(1 / (w.options.points / 10000) ** 0.25, 2);
  }

  /** rivers shorter than this are the map's small ones */
  private getSmallLength(w: World): number {
    const rivers = w.pack.rivers;
    const threshold = Math.min(Math.ceil(rivers.length * 0.15), rivers.length - 1);
    return rivers.map(r => r.length || 0).sort((a, b) => a - b)[threshold];
  }

  /** The stock group the whole land course suits */
  pickGroup(w: World, riverCells: number[]): string {
    const { h, g } = w.pack.cells;
    const { temp, prec } = w.grid.cells;
    const land = riverCells.filter(cell => cell >= 0 && h[cell] >= 20);
    if (!land.length) return DEFAULT_RIVER_GROUP;

    const temperatures = land.map(cell => temp[g[cell]]);
    if (Math.max(...temperatures) <= 0) return "frozen";
    if (h[riverCells[0]] >= 60 && Math.min(...land.map(cell => h[cell])) >= 45) return "lava";
    const isArid = Math.max(...land.map(cell => prec[g[cell]])) <= 4;
    if (isArid && Math.min(...temperatures) >= 20) return "dry";
    return DEFAULT_RIVER_GROUP;
  }

  /** A river with a tributary of another group falls back to the default, and so on downstream */
  private unifyGroups(w: World, tributaries: River[]): void {
    const byId = new Map(w.pack.rivers.map(river => [river.i, river]));
    const queue = [...tributaries];
    for (let river = queue.pop(); river; river = queue.pop()) {
      const parent = byId.get(river.parent);
      if (!parent || parent === river) continue;
      if (parent.group === DEFAULT_RIVER_GROUP || parent.group === river.group) continue;
      parent.group = DEFAULT_RIVER_GROUP;
      queue.push(parent);
    }
  }

  getApproximateLength(points: Point[] = []) {
    const length = points.reduce((s, v, i, p) => s + (i ? Math.hypot(v[0] - p[i - 1][0], v[1] - p[i - 1][1]) : 0), 0);
    return rn(length, 2);
  }

  // Real mouth width examples: Amazon 6000m, Volga 6000m, Dniepr 3000m, Mississippi 1300m, Themes 900m,
  // Danube 800m, Daugava 600m, Neva 500m, Nile 450m, Don 400m, Wisla 300m, Pripyat 150m, Bug 140m, Muchavets 40m
  getWidth(offset: number) {
    return rn((offset / 1.5) ** 1.8, 2); // mouth width in km
  }

  getParent(r: number, byId: Map<number, River>): number {
    const parent = byId.get(r)?.parent;
    if (!parent || parent === r || !byId.has(parent)) return r;
    return parent;
  }

  getBasin(r: number, byId: Map<number, River>): number {
    const parent = this.getParent(r, byId);
    return parent === r ? r : this.getBasin(parent, byId);
  }

  /** Whether a cell has a river big enough for boats */
  isNavigable(w: World, cellId: number): boolean {
    const { r, fl } = w.pack.cells;
    return Boolean(r[cellId]) && fl[cellId] >= MIN_NAVIGABLE_FLUX;
  }

  // Walk an outlet chain starting from a lake feature
  resolveLakeDrainFeature(w: World, lakeFeatureId: number): number | null {
    const { features, cells } = w.pack;
    const lake = features[lakeFeatureId];
    if (lake?.type !== "lake") return null;
    if (!lake.outlet) return lakeFeatureId; // closed lake: return itself

    const riverById = this.byId(w);
    const visited = new Set<number>();
    let river = riverById.get(lake.outlet);
    while (river && !visited.has(river.i)) {
      visited.add(river.i);
      const lastCell = river.cells[river.cells.length - 1];
      if (lastCell < 0) return null; // outlet exits the map

      const feature = features[cells.f[lastCell]];
      if (!feature) return null;
      if (feature.type === "ocean") return feature.i;
      if (feature.type !== "lake") return null;
      if (!feature.outlet) return feature.i; // closed downstream lake
      river = riverById.get(feature.outlet);
    }
    return null;
  }

  // Walk a river chain downstream through lakes until we reach the final receiving body
  resolveDrainFeature(w: World, cellId: number): number | null {
    const { cells, features } = w.pack;
    const startRiver = cells.r[cellId];
    if (!startRiver) return null;

    const riverById = this.byId(w);
    let river = riverById.get(startRiver);
    const visited = new Set<number>();
    while (river && !visited.has(river.i)) {
      visited.add(river.i);
      const lastCell = river.cells[river.cells.length - 1];
      if (lastCell < 0) return null; // off-map exit

      const feature = features[cells.f[lastCell]];
      if (!feature) return null;
      if (feature.type === "ocean") return feature.i;
      if (feature.type !== "lake") return null;

      if (!feature.outlet) return feature.i; // closed lake terminus
      river = riverById.get(feature.outlet);
    }
    return null;
  }

  private byId(w: World): Map<number, River> {
    return new Map(w.pack.rivers.map(river => [river.i, river]));
  }
}

export const Rivers = new RiverModule();
