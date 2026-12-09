// Adapted from Azgaar's Fantasy Map Generator: src/model/society/population-generator.ts, `rankCells` (MIT;
// notice in THIRD-PARTY-NOTICES.md). Changes (ADR 0009, issue #5): `pack` comes from the World passed in and
// the biomes from getDefaultBiomes; d3's mean comes from ./utils.ts. Left out: the bonus for goods (Azgaar's
// economy is not adapted) and the editing API (regenerate, setArea).
import type { World } from "./context.ts";
import { getDefaultBiomes } from "./biomes.ts";
import { MIN_FLUX_TO_FORM_RIVER } from "./rivers.ts";
import { mean } from "./utils.ts";

const RIVER_SCORE = 25; // suitability bonus of the smallest river

// suitability bonus (or penalty) for a coastal cell, by what it is coastal to
const COAST_SCORES: Record<string, number> = {
  estuary: 15,
  ocean_coast: 5,
  save_harbor: 20,
  freshwater: 30,
  salt: 10,
  frozen: 1,
  dry: -5,
  sinkhole: -5,
  lava: -30
};

class PopulationModule {
  /** assess cells suitability to calculate population and rank cells for culture center and burgs placement */
  rankCells(w: World): void {
    const { cells, features } = w.pack;
    const biomes = getDefaultBiomes();
    const n = cells.i.length;
    cells.s = new Int16Array(n); // cell suitability array
    cells.pop = new Float32Array(n); // cell population array

    const meanArea = mean(cells.area); // to adjust population by cell area

    for (let i = 0; i < n; i++) {
      if (cells.h[i] < 20) continue; // no population in water
      let score = biomes[cells.biome[i]].habitability; // base suitability derived from biome habitability
      if (!score) continue; // uninhabitable biomes has 0 suitability

      if (cells.r[i]) score += RIVER_SCORE + Math.log2(1 + (cells.fl[i] + cells.conf[i]) / MIN_FLUX_TO_FORM_RIVER) * 12; // every river is valued, big ones and confluences more
      score -= (cells.h[i] - 50) / 5; // low elevation is valued, high is not;

      if (cells.t[i] === 1) {
        if (cells.r[i]) score += COAST_SCORES.estuary;
        const feature = features[cells.f[cells.haven[i]]];
        if (feature.type === "lake") {
          score += COAST_SCORES[feature.subtype] || 0;
        } else {
          score += COAST_SCORES.ocean_coast;
          if (cells.harbor[i] === 1) score += COAST_SCORES.save_harbor;
        }
      }

      cells.s[i] = score / 5; // general population rate

      // cell rural population is suitability adjusted by cell area
      cells.pop[i] = cells.s[i] > 0 ? (cells.s[i] * cells.area[i]) / meanArea : 0;
    }
  }
}

export const Population = new PopulationModule();
