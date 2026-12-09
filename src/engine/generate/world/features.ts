// Adapted from Azgaar's Fantasy Map Generator: src/model/physical/features-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). Changes (ADR 0009): `grid`, `pack` and `options` come from the World passed
// in; d3's polygonArea and Azgaar's clipPoly come from ./utils.ts. Left out: the naming (defineNames,
// Toponyms: issue #5), the editing API (rename, setSubtype, setGroup, setCoastline) and the custom
// coastline settings of a feature.
import type { Feature, GridFeature, World } from "./context.ts";
import { Lakes } from "./lakes.ts";
import { connectVertices } from "./path.ts";
import { clipPoly, distanceSquared, polygonArea, rn, TYPED_ARRAY_MAX } from "./utils.ts";

export const LAKE_SUBTYPES = ["freshwater", "salt", "dry", "sinkhole", "frozen", "lava"] as const;
export const ISLAND_SUBTYPES = ["continent", "island", "isle", "lake_island"] as const;
export const OCEAN_SUBTYPES = ["ocean", "sea", "gulf"] as const;

class FeatureModule {
  private LANDLOCKED = 2;
  private LAND_COAST = 1;
  private UNMARKED = 0;
  private WATER_COAST = -1;
  private DEEP_WATER = -2;

  /** calculate distance to coast for every cell */
  private markup({
    distanceField,
    neighbors,
    start,
    increment,
    limit = TYPED_ARRAY_MAX.INT8
  }: {
    distanceField: Int8Array;
    neighbors: number[][];
    start: number;
    increment: number;
    limit?: number;
  }) {
    let frontier: number[] = [];
    for (let cellId = 0; cellId < neighbors.length; cellId++)
      if (distanceField[cellId] === start - increment) frontier.push(cellId);

    for (let distance = start; frontier.length && distance !== limit; distance += increment) {
      const marked: number[] = [];
      for (const cellId of frontier) {
        for (const neighborId of neighbors[cellId]) {
          if (distanceField[neighborId] !== this.UNMARKED) continue;
          distanceField[neighborId] = distance;
          marked.push(neighborId);
        }
      }
      frontier = marked;
    }
  }

  /** mark Grid features (ocean, lakes, islands) and calculate distance field */
  markupGrid(w: World) {
    const { grid } = w;
    const { h: heights, c: neighbors, b: borderCells, i } = grid.cells;
    const cellsNumber = i.length;
    const distanceField = new Int8Array(cellsNumber); // grid.cells.t
    const featureIds = new Uint16Array(cellsNumber); // grid.cells.f
    const features: GridFeature[] = [];

    const queue = [0];
    for (let featureId = 1; queue[0] !== -1; featureId++) {
      const firstCell = queue[0];
      featureIds[firstCell] = featureId;

      const land = heights[firstCell] >= 20;
      let border = false; // set true if feature touches map edge

      while (queue.length) {
        const cellId = queue.pop() as number;
        if (!border && borderCells[cellId]) border = true;

        for (const neighborId of neighbors[cellId]) {
          const isNeibLand = heights[neighborId] >= 20;

          if (land === isNeibLand && featureIds[neighborId] === this.UNMARKED) {
            featureIds[neighborId] = featureId;
            queue.push(neighborId);
          } else if (land && !isNeibLand) {
            distanceField[cellId] = this.LAND_COAST;
            distanceField[neighborId] = this.WATER_COAST;
          }
        }
      }

      const type = land ? "island" : border ? "ocean" : "lake";
      features.push({ i: featureId, land, border, type });

      queue[0] = featureIds.indexOf(this.UNMARKED, firstCell + 1); // cells before firstCell are all marked
    }

    // markup deep ocean cells
    this.markup({ distanceField, neighbors, start: this.DEEP_WATER, increment: -1, limit: -10 });
    grid.cells.t = distanceField;
    grid.cells.f = featureIds;
    grid.features = [0 as unknown as GridFeature, ...features];
  }

  /** mark PackedGraph features (oceans, lakes, islands) and calculate distance field */
  markupPack(w: World) {
    const { pack, options } = w;
    const isLand = (cellId: number) => pack.cells.h[cellId] >= 20;
    const isWater = (cellId: number) => pack.cells.h[cellId] < 20;

    const defineHaven = (cellId: number) => {
      const waterCells = neighbors[cellId].filter((index: number) => isWater(index));
      const distances = waterCells.map((neibCellId: number) => distanceSquared(cells.p[cellId], cells.p[neibCellId]));
      const closest = distances.indexOf(Math.min.apply(Math, distances));

      haven[cellId] = waterCells[closest];
      harbor[cellId] = waterCells.length;
    };

    const getCellsData = (featureType: string, firstCell: number): [number, number[]] => {
      if (featureType === "ocean") return [firstCell, []];

      const getType = (cellId: number) => featureIds[cellId];
      const type = getType(firstCell);
      const ofSameType = (cellId: number) => getType(cellId) === type;
      const ofDifferentType = (cellId: number) => getType(cellId) !== type;

      const findOnBorderCell = (firstCell: number) => {
        const isOnBorder = (cellId: number) => borderCells[cellId] || neighbors[cellId].some(ofDifferentType);
        if (isOnBorder(firstCell)) return firstCell;

        const startCell = Array.from(cells.i).filter(ofSameType).find(isOnBorder);
        if (startCell === undefined) throw new Error(`Markup: firstCell ${firstCell} is not on the feature or map border`);

        return startCell;
      };

      const getFeatureVertices = (startCell: number) => {
        const startingVertex = cells.v[startCell].find((v: number) => vertices.c[v].some(ofDifferentType));
        if (startingVertex === undefined) throw new Error(`Markup: startingVertex for cell ${startCell} is not found`);

        return connectVertices({ vertices, startingVertex, ofSameType, closeRing: false });
      };

      const startCell = findOnBorderCell(firstCell);
      const featureVertices = getFeatureVertices(startCell);
      return [startCell, featureVertices];
    };

    const addFeature = ({
      firstCell,
      land,
      border,
      featureId,
      totalCells,
      cellsArea
    }: {
      firstCell: number;
      land: boolean;
      border: boolean;
      featureId: number;
      totalCells: number;
      cellsArea: number;
    }): Feature => {
      const type = land ? "island" : border ? "ocean" : "lake";
      const [startCell, featureVertices] = getCellsData(type, firstCell);
      const points = clipPoly(
        featureVertices.map((vertex: number) => vertices.p[vertex]),
        options.width,
        options.height
      );
      const area = polygonArea(points); // feature perimiter area
      const absArea = type === "ocean" ? cellsArea : Math.abs(rn(area)); // an ocean ring is open at the border: its polygon area collapses

      const feature: Partial<Feature> = {
        i: featureId,
        type,
        land,
        border,
        cells: totalCells,
        firstCell: startCell,
        vertices: featureVertices,
        area: absArea,
        shoreline: [],
        height: 0
      };

      if (type === "lake") {
        if (area > 0) feature.vertices = (feature.vertices as number[]).reverse();
        feature.shoreline = Lakes.defineShoreline(w, feature as Feature);
        feature.height = Lakes.getHeight(w, feature as Feature);
      }

      return feature as Feature;
    };

    const { cells, vertices } = pack;
    const { c: neighbors, b: borderCells, i } = cells;
    const packCellsNumber = i.length;
    if (!packCellsNumber) return; // no cells -> there is nothing to do

    const distanceField = new Int8Array(packCellsNumber); // pack.cells.t
    const featureIds = new Uint16Array(packCellsNumber); // pack.cells.f
    const haven = new Uint32Array(packCellsNumber); // haven: opposite water cell
    const harbor = new Uint8Array(packCellsNumber); // harbor: number of adjacent water cells
    const features: Feature[] = [];

    const queue = [0];
    for (let featureId = 1; queue[0] !== -1; featureId++) {
      const firstCell = queue[0];
      featureIds[firstCell] = featureId;

      const land = isLand(firstCell);
      let border = Boolean(borderCells[firstCell]); // true if feature touches map border
      let totalCells = 1; // count cells in a feature
      let cellsArea = cells.area[firstCell];

      while (queue.length) {
        const cellId = queue.pop() as number;
        if (borderCells[cellId]) border = true;

        for (const neighborId of neighbors[cellId]) {
          const isNeibLand = isLand(neighborId);

          if (land && !isNeibLand) {
            distanceField[cellId] = this.LAND_COAST;
            distanceField[neighborId] = this.WATER_COAST;
            if (!haven[cellId]) defineHaven(cellId);
          }

          if (!featureIds[neighborId] && land === isNeibLand) {
            queue.push(neighborId);
            featureIds[neighborId] = featureId;
            totalCells++;
            cellsArea += cells.area[neighborId];
          }
        }
      }

      features.push(addFeature({ firstCell, land, border, featureId, totalCells, cellsArea }));
      queue[0] = featureIds.indexOf(this.UNMARKED, firstCell + 1); // cells before firstCell are all marked
    }

    this.markup({ distanceField, neighbors, start: this.LANDLOCKED, increment: 1 }); // markup pack land
    this.markup({ distanceField, neighbors, start: this.DEEP_WATER, increment: -1, limit: -10 }); // markup pack water

    pack.cells.t = distanceField;
    pack.cells.f = featureIds;
    pack.cells.haven = haven;
    pack.cells.harbor = harbor;
    pack.features = [0 as unknown as Feature, ...features];
  }

  defineGroups(w: World) {
    const { grid, pack } = w;
    const gridCellsNumber = grid.cells.i.length;
    const CONTINENT_MIN_SIZE = gridCellsNumber / 10;
    const ISLAND_MIN_SIZE = gridCellsNumber / 1000;

    const defineIslandSubtype = (feature: Feature) => {
      const prevFeature = pack.features[pack.cells.f[feature.firstCell - 1]];
      if (prevFeature && prevFeature.type === "lake") return "lake_island";
      if (feature.cells > CONTINENT_MIN_SIZE) return "continent";
      if (feature.cells > ISLAND_MIN_SIZE) return "island";
      return "isle";
    };

    const defineLakeSubtype = (feature: Feature) => {
      if (feature.temp < -3) return "frozen";
      if (feature.height > 60 && feature.cells < 10 && feature.firstCell % 10 === 0) return "lava";

      if (!feature.inlets && !feature.outlet) {
        if (feature.evaporation > feature.flux * 4) return "dry";
        if (feature.cells < 3 && feature.firstCell % 10 === 0) return "sinkhole";
      }

      if (!feature.outlet && feature.evaporation > feature.flux) return "salt";

      return "freshwater";
    };

    const defineSubtype = (feature: Feature) => {
      if (feature.type === "island") return defineIslandSubtype(feature);
      if (feature.type === "lake") return defineLakeSubtype(feature);
      return this.getOceanSubtype(w, feature);
    };

    for (const feature of pack.features) {
      if (!feature) continue;

      if (feature.type === "lake") feature.height = Lakes.getHeight(w, feature);
      feature.subtype = defineSubtype(feature);
      if (feature.type !== "ocean") feature.group = this.getDefaultGroup(feature); // oceans are not drawn
    }
  }

  getOceanSubtype(w: World, feature: Feature): (typeof OCEAN_SUBTYPES)[number] {
    const gridCellsNumber = w.grid.cells.i.length;
    if (feature.cells > gridCellsNumber / 25) return "ocean";
    if (feature.cells > gridCellsNumber / 1000) return "sea";
    return "gulf";
  }

  getDefaultGroup(feature: Feature): string {
    if (feature.type === "lake") return feature.subtype || "freshwater";
    return feature.subtype === "lake_island" ? "lake_island" : "sea_island";
  }
}

export const Features = new FeatureModule();
