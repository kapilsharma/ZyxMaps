// Adapted from Azgaar's Fantasy Map Generator: src/model/physical/lakes.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). Changes (ADR 0009): `grid`, `pack` and `options` come from the World passed
// in; d3's mean and min come from ./utils.ts. Left out: the lake style groups (drawing).
import type { Feature, World } from "./context.ts";
import { mean, min, rn, unique } from "./utils.ts";

class LakesModule {
  private LAKE_ELEVATION_DELTA = 0.1;

  getHeight(w: World, feature: Feature) {
    const heights = w.pack.cells.h;
    const minShoreHeight = min(feature.shoreline.map(cellId => heights[cellId])) || 20;
    return rn(minShoreHeight - this.LAKE_ELEVATION_DELTA, 2);
  }

  cleanupLakeData(w: World) {
    const riverIds = new Set(w.pack.rivers.map(river => river.i));
    for (const feature of w.pack.features) {
      if (!feature || feature.type !== "lake") continue;
      delete feature.river;
      delete feature.enteringFlux;
      delete feature.outCell;
      delete feature.closed;
      feature.height = rn(feature.height, 3);

      const inlets = feature.inlets?.filter(r => riverIds.has(r));
      if (!inlets?.length) delete feature.inlets;
      else feature.inlets = inlets;

      if (!feature.outlet || !riverIds.has(feature.outlet)) delete feature.outlet;
    }
  }

  defineClimateData(w: World, heights: number[] | Uint8Array) {
    const { grid, pack, options } = w;
    const { cells, features } = pack;
    const lakeOutCells = new Uint16Array(cells.i.length);

    const getFlux = (lake: Feature) => lake.shoreline.reduce((acc, c) => acc + grid.cells.prec[cells.g[c]], 0);

    const getLakeTemp = (lake: Feature) => {
      if (lake.cells < 6) return grid.cells.temp[cells.g[lake.firstCell]];
      return rn(mean(lake.shoreline.map(c => grid.cells.temp[cells.g[c]])), 1);
    };

    const getLakeEvaporation = (lake: Feature) => {
      const height = (lake.height - 18) ** options.heightExponent; // height in meters
      const evaporation = ((700 * (lake.temp + 0.006 * height)) / 50 + 75) / (80 - lake.temp); // based on Penman formula, [1-11]
      return rn(evaporation * lake.cells);
    };

    const getLowestShoreCell = (lake: Feature) =>
      lake.shoreline.reduce((minCell, c) => (heights[c] < heights[minCell] ? c : minCell));

    features.forEach(feature => {
      if (!feature || feature.type !== "lake") return;
      feature.flux = getFlux(feature);
      feature.temp = getLakeTemp(feature);
      feature.evaporation = getLakeEvaporation(feature);
      if (feature.closed) return; // no outlet for lakes in depressed areas

      feature.outCell = getLowestShoreCell(feature);
      lakeOutCells[feature.outCell as number] = feature.i;
    });

    return lakeOutCells;
  }

  // check if lake can be potentially open (not in deep depression)
  detectCloseLakes(w: World, h: number[] | Uint8Array) {
    const { pack, options } = w;
    const { cells } = pack;
    const ELEVATION_LIMIT = options.lakeElevationLimit;
    const checked = new Uint32Array(cells.i.length); // stamped with the lake id

    pack.features.forEach(feature => {
      if (!feature || feature.type !== "lake") return;
      delete feature.closed;

      const MAX_ELEVATION = feature.height + ELEVATION_LIMIT;
      if (MAX_ELEVATION > 99) {
        feature.closed = false;
        return;
      }

      let isDeep = true;
      const lowestShorelineCell = feature.shoreline.reduce((minCell, c) => (h[c] < h[minCell] ? c : minCell));
      const queue = [lowestShorelineCell];
      checked[lowestShorelineCell] = feature.i;

      while (queue.length && isDeep) {
        const cellId: number = queue.pop() as number;

        for (const neibCellId of cells.c[cellId]) {
          if (checked[neibCellId] === feature.i) continue;
          if (h[neibCellId] >= MAX_ELEVATION) continue;

          if (h[neibCellId] < 20) {
            const nFeature = pack.features[cells.f[neibCellId]];
            if (nFeature.type === "ocean" || feature.height > nFeature.height) isDeep = false;
          }

          checked[neibCellId] = feature.i;
          queue.push(neibCellId);
        }
      }

      feature.closed = isDeep;
    });
  }

  defineShoreline(w: World, feature: Feature) {
    const { pack } = w;
    return unique(
      feature.vertices.flatMap(vertexIndex => pack.vertices.c[vertexIndex].filter(index => pack.cells.h[index] >= 20))
    );
  }
}

export const Lakes = new LakesModule();
