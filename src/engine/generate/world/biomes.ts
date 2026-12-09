// Adapted from Azgaar's Fantasy Map Generator: src/model/physical/biomes-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). Changes (ADR 0009): `grid` and `pack` come from the World passed in; d3's mean
// comes from ./utils.ts. Kept: the biome list (without its relief-icon pools, which belong to drawing,
// issue #9) and the rules that choose a cell's biome. Left out: the editing API (rename, recolor, add,
// remove, setCells, restore).
import type { World } from "./context.ts";
import { mean, rn } from "./utils.ts";

export interface Biome {
  i: number;
  name: string;
  color: string;
  habitability: number;
  /** what the land adds to its people's development, in points: harsh lands hold them back */
  development: number;
  iconsDensity: number;
  cost: number;
}

export function getDefaultBiomes(): Biome[] {
  return [
    { i: 0, name: "Marine", color: "#466eab", habitability: 0, development: 0, iconsDensity: 0, cost: 10 },
    { i: 1, name: "Hot desert", color: "#fbe79f", habitability: 4, development: -4, iconsDensity: 27, cost: 200 },
    { i: 2, name: "Cold desert", color: "#b5b887", habitability: 10, development: -5, iconsDensity: 20, cost: 150 },
    { i: 3, name: "Savanna", color: "#d2d082", habitability: 22, development: -1, iconsDensity: 120, cost: 60 },
    { i: 4, name: "Grassland", color: "#c8d68f", habitability: 30, development: 0, iconsDensity: 120, cost: 50 },
    { i: 5, name: "Tropical seasonal forest", color: "#b6d95d", habitability: 50, development: -1, iconsDensity: 120, cost: 70 },
    { i: 6, name: "Temperate deciduous forest", color: "#29bc56", habitability: 100, development: 2, iconsDensity: 120, cost: 70 },
    { i: 7, name: "Tropical rainforest", color: "#7dcb35", habitability: 80, development: -3, iconsDensity: 150, cost: 80 },
    { i: 8, name: "Temperate rainforest", color: "#409c43", habitability: 90, development: 0, iconsDensity: 150, cost: 90 },
    { i: 9, name: "Taiga", color: "#4b6b32", habitability: 12, development: -3, iconsDensity: 100, cost: 200 },
    { i: 10, name: "Tundra", color: "#96784b", habitability: 4, development: -5, iconsDensity: 39, cost: 1000 },
    { i: 11, name: "Glacier", color: "#d5e7eb", habitability: 0, development: -8, iconsDensity: 0, cost: 5000 },
    { i: 12, name: "Wetland", color: "#0b9131", habitability: 12, development: -2, iconsDensity: 250, cost: 150 }
  ];
}

// hot ↔ cold [>19°C; <-4°C]; dry ↕ wet
const biomesMatrix = [
  new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 10]),
  new Uint8Array([3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 9, 9, 9, 9, 10, 10, 10]),
  new Uint8Array([5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 9, 9, 9, 9, 9, 10, 10, 10]),
  new Uint8Array([5, 6, 6, 6, 6, 6, 6, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 10, 10, 10]),
  new Uint8Array([7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 9, 10, 10])
];

class BiomesGenerator {
  private MIN_LAND_HEIGHT = 20;

  /** the biome of every pack cell */
  define(w: World): void {
    const { pack, grid } = w;
    const { fl: flux, r: riverIds, h: heights, c: neighbors, g: gridReference } = pack.cells;
    const { temp, prec } = grid.cells;
    pack.cells.biome = new Uint8Array(pack.cells.i.length); // biomes array

    const calculateMoisture = (cellId: number) => {
      let moisture = prec[gridReference[cellId]];
      if (riverIds[cellId]) moisture += Math.max(flux[cellId] / 10, 2);

      const moistAround = neighbors[cellId]
        .filter((neibCellId: number) => heights[neibCellId] >= this.MIN_LAND_HEIGHT)
        .map((c: number) => prec[gridReference[c]])
        .concat([moisture]);
      return rn(4 + mean(moistAround));
    };

    for (let cellId = 0; cellId < heights.length; cellId++) {
      const height = heights[cellId];
      const moisture = height < this.MIN_LAND_HEIGHT ? 0 : calculateMoisture(cellId);
      const temperature = temp[gridReference[cellId]];
      pack.cells.biome[cellId] = this.getId(moisture, temperature, height, Boolean(riverIds[cellId]));
    }
  }

  getId(moisture: number, temperature: number, height: number, hasRiver: boolean) {
    if (height < 20) return 0; // all water cells: marine biome
    if (temperature < -5) return 11; // too cold: permafrost biome
    if (temperature >= 25 && !hasRiver && moisture < 8) return 1; // too hot and dry: hot desert biome
    if (this.isWetland(moisture, temperature, height)) return 12; // too wet: wetland biome

    const moistureBand = Math.min((moisture / 5) | 0, 4); // [0-4]
    const temperatureBand = Math.min(Math.max(20 - temperature, 0), 25); // [0-25]
    return biomesMatrix[moistureBand][temperatureBand];
  }

  private isWetland(moisture: number, temperature: number, height: number) {
    if (temperature <= -2) return false; // too cold
    if (moisture > 40 && height < 25) return true; // near coast
    if (moisture > 24 && height > 24 && height < 60) return true; // off coast
    return false;
  }
}

export const Biomes = new BiomesGenerator();
