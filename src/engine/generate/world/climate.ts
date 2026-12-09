// Adapted from Azgaar's Fantasy Map Generator (MIT; notice in THIRD-PARTY-NOTICES.md):
// - src/model/physical/coordinates.ts: where the map sits on the globe;
// - src/model/physical/temperature-generator.ts: temperature by latitude and altitude;
// - src/model/physical/precipitation-generator.ts: winds from each side drop rain as they cross the cells;
// - src/model/options/options-model.ts: the random climate of a new map (equator and pole temperatures,
//   precipitation), which Azgaar rolls unless the user pins them.
// Changes (ADR 0009): `grid` and `options` come from the World passed in; `Math.random` is the step's
// seeded random function; d3's mean and range are written out. Left out: real-world template positions
// (precreated heightmaps are not adapted) and logging.
import type { Random } from "../random.ts";
import type { World, WorldOptions } from "./context.ts";
import { Lattice } from "./lattice.ts";
import { gauss, mean, minmax, P, rand, rn } from "./utils.ts";

const SEA_LEVEL = 20;

// ---- coordinates.ts

type SizeAndPosition = [size: number, latitude: number, longitude: number];

// chance for a random template to cover the whole world, if the land does not go over the map borders
const WHOLE_WORLD_CHANCE: Record<string, number> = {
  pangea: 1,
  shattered: 0.7,
  continents: 0.5,
  archipelago: 0.35,
  highIsland: 0.25,
  lowIsland: 0.1
};

// size distribution [expected, deviation, min, max] for a random template
const RANDOM_SIZE: Record<string, [number, number, number, number]> = {
  pangea: [70, 20, 30, 100],
  volcano: [20, 20, 10, 100],
  mediterranean: [25, 30, 15, 80],
  peninsula: [15, 15, 5, 80],
  isthmus: [15, 20, 3, 80],
  atoll: [3, 2, 1, 5]
};

class CoordinatesModule {
  generate(w: World, random: Random): void {
    const partial = w.grid.features.some(feature => feature && feature.land && feature.border);
    const [mapSize, latitude, longitude] = this.getSizeAndPosition(w.options.template, partial, random);
    const geography = w.options.geography;
    geography.mapSize = mapSize;
    geography.latitude = latitude;
    geography.longitude = longitude;
    this.calculate(w.options);
  }

  /** calculate the map lat/lon box from its size and position */
  calculate(options: WorldOptions): void {
    const sizeFraction = options.geography.mapSize / 100;
    const latShift = options.geography.latitude / 100;
    const lonShift = options.geography.longitude / 100;

    const latT = rn(sizeFraction * 180, 1);
    const latN = rn(90 - (180 - latT) * latShift, 1);
    const latS = rn(latN - latT, 1);

    const lonT = rn(Math.min((options.width / options.height) * latT, 360), 1);
    const lonE = rn(180 - (360 - lonT) * lonShift, 1);
    const lonW = rn(lonE - lonT, 1);

    options.geography.coordinates = { latT, latN, latS, lonT, lonW, lonE };
  }

  private getSizeAndPosition(template: string, isPartial: boolean, random: Random): SizeAndPosition {
    if (!isPartial && P(random, WHOLE_WORLD_CHANCE[template] ?? 0)) return [100, 50, 50];

    const maxSize = isPartial ? 80 : 100;
    // Continents, Archipelago, High Island and Low Island fall back to the default distribution
    const [expected, deviation, min, max] = RANDOM_SIZE[template] ?? [30, 20, 15, maxSize];
    const round = template === "atoll" ? 1 : 0;

    const size = gauss(random, expected, deviation, min, Math.min(max, maxSize), round);
    const latitude = gauss(random, P(random, 0.5) ? 40 : 60, 20, 25, 75); // latitude shift
    return [size, latitude, 50];
  }
}

export const Coordinates = new CoordinatesModule();

/** The climate Azgaar rolls for a new map (options-model.ts), from the step's random function. */
export function randomClimate(random: Random): WorldOptions["climate"] {
  return {
    temperature: {
      equator: gauss(random, 25, 7, 20, 35, 0),
      northPole: gauss(random, -25, 7, -40, 10, 0),
      southPole: gauss(random, -15, 7, -40, 10, 0)
    },
    precipitation: gauss(random, 100, 40, 5, 500),
    winds: [225, 45, 225, 315, 135, 315]
  };
}

// ---- temperature-generator.ts

class TemperatureModule {
  /** calculate the temperature of every grid cell from its latitude and altitude */
  generate(w: World): void {
    w.grid.cells.temp = this.compute(w, w.grid.cells.h);
  }

  /** temperature of every grid cell for the given heights, the grid itself stays untouched */
  compute(w: World, h: ArrayLike<number>): Int8Array {
    const { grid, options } = w;
    const { cells, cellsX, points } = grid;
    const temp = new Int8Array(cells.i.length);

    const {
      equator: temperatureEquator,
      northPole: temperatureNorthPole,
      southPole: temperatureSouthPole
    } = options.climate.temperature;
    const tropics = [16, -20]; // tropics zone
    const tropicalGradient = 0.15;

    const tempNorthTropic = temperatureEquator - tropics[0] * tropicalGradient;
    const northernGradient = (tempNorthTropic - temperatureNorthPole) / (90 - tropics[0]);

    const tempSouthTropic = temperatureEquator + tropics[1] * tropicalGradient;
    const southernGradient = (tempSouthTropic - temperatureSouthPole) / (90 + tropics[1]);

    const exponent = options.heightExponent;

    const getSeaLevelTemperature = (latitude: number) => {
      const isTropical = latitude <= 16 && latitude >= -20;
      if (isTropical) return temperatureEquator - Math.abs(latitude) * tropicalGradient;

      return latitude > 0
        ? tempNorthTropic - (latitude - tropics[0]) * northernGradient
        : tempSouthTropic + (latitude - tropics[1]) * southernGradient;
    };

    // temperature drops by 6.5°C per 1km of altitude
    const getAltitudeDrop = (height: number) => {
      if (height < SEA_LEVEL) return 0;
      return rn(((height - 18) ** exponent / 1000) * 6.5);
    };

    for (let rowCellId = 0; rowCellId < cells.i.length; rowCellId += cellsX) {
      const [, y] = points[rowCellId];
      const rowLatitude =
        options.geography.coordinates.latN - (y / options.height) * options.geography.coordinates.latT; // [90; -90]
      const seaLevelTemp = getSeaLevelTemperature(rowLatitude);

      for (let cellId = rowCellId; cellId < rowCellId + cellsX; cellId++) {
        temp[cellId] = minmax(seaLevelTemp - getAltitudeDrop(h[cellId]), -128, 127);
      }
    }

    return temp;
  }
}

export const Temperature = new TemperatureModule();

// ---- precipitation-generator.ts

type WindBand = [number, number, number]; // [firstCellId, latitudeModifier, windTier]
type Winds = { westerly: WindBand[]; easterly: WindBand[]; northerly: number; southerly: number };

// precipitation modifier per 5° latitude band
// x4 = 0-5 latitude: wet through the year (rising zone)
// x2 = 5-20 latitude: wet summer (rising zone), dry winter (sinking zone)
// x1 = 20-30 latitude: dry all year (sinking zone)
// x2 = 30-50 latitude: wet winter (rising zone), dry summer (sinking zone)
// x3 = 50-60 latitude: wet all year (rising zone)
// x2 = 60-70 latitude: wet summer (rising zone), dry winter (sinking zone)
// x1 = 70-85 latitude: dry all year (sinking zone)
// x0.5 = 85-90 latitude: dry all year (sinking zone)
const LATITUDE_MODIFIER = [4, 2, 2, 2, 1, 1, 2, 2, 2, 2, 3, 3, 2, 2, 1, 1, 1, 0.5];

const MAX_PASSABLE_ELEVATION = 85;

const range = (start: number, stop: number, step: number) => {
  const out: number[] = [];
  for (let v = start; v < stop; v += step) out.push(v);
  return out;
};

class PrecipitationModule {
  /** pass every wind over the cells it reaches, filling `grid.cells.prec` on the way */
  generate(w: World, random: Random): void {
    w.grid.cells.prec = this.compute(w, w.grid.cells.h, w.grid.cells.temp, random);
  }

  /** precipitation of every grid cell for the given heights and temperatures, the grid itself stays untouched */
  compute(w: World, h: ArrayLike<number>, temp: ArrayLike<number>, random: Random): Uint8Array {
    const { grid, options } = w;
    const { cells, cellsX, cellsY, sampling, spacing } = grid;
    const prec = new Uint8Array(cells.i.length);
    const pour = (cell: number, amount: number) => {
      prec[cell] = Math.min(prec[cell] + amount, 255); // winds add up: a wrapped byte would leave the wettest cell dry
    };
    const { dx, dy } = Lattice.getSteps(sampling, spacing);

    const cellsNumberModifier = (options.points / 10000) ** 0.25;
    const modifier = cellsNumberModifier * (options.climate.precipitation / 100);

    // `stepLength` is the distance to the next cell in spacings: humidity changes with the distance covered
    const getPrecipitation = (humidity: number, i: number, n: number, stepLength: number) => {
      const normalLoss = Math.max(humidity / (10 * modifier), 1) * stepLength; // precipitation in normal conditions
      const diff = Math.max(h[i + n] - h[i], 0); // difference in height
      const mod = (h[i + n] / 70) ** 2; // 50 stands for hills, 70 for mountains
      return minmax(normalLoss + diff * mod, stepLength, humidity);
    };

    const passWind = (
      sources: (number | WindBand)[],
      initialMaxPrec: number,
      next: number,
      steps: number,
      stepLength: number
    ) => {
      let maxPrec = initialMaxPrec;

      for (const source of sources) {
        let first: number;
        if (Array.isArray(source)) {
          if (!source[0]) continue; // legacy quirk: a band starting at cell 0 is skipped, fixing it changes every map
          maxPrec = Math.min(initialMaxPrec * source[1], 255);
          first = source[0];
        } else first = source;

        let humidity = maxPrec - h[first]; // initial water amount
        if (humidity <= 0) continue; // if first cell in row is too elevated consider wind dry

        for (let s = 0, current = first; s < steps; s++, current += next) {
          if (temp[current] < -5) continue; // no flux in permafrost
          const step = s < steps - 1 ? next : 0; // on the last cell the wind leaves the map: nothing lies ahead

          if (h[current] < SEA_LEVEL) {
            if (h[current + step] >= SEA_LEVEL) {
              pour(current + step, Math.max(humidity / rand(random, 10, 20), 1)); // coastal precipitation
            } else {
              humidity = Math.min(humidity + 5 * modifier * stepLength, maxPrec); // wind gets more humidity passing water cell
              pour(current, 5 * modifier); // water cells precipitation (need to correctly pour water through lakes)
            }
            continue;
          }

          // land cell
          const isPassable = !step || h[current + step] <= MAX_PASSABLE_ELEVATION;
          const precipitation = isPassable ? getPrecipitation(humidity, current, step, stepLength) : humidity;
          pour(current, precipitation);
          const evaporation = precipitation > 1.5 * stepLength ? stepLength : 0; // some humidity evaporates back to the atmosphere
          humidity = isPassable ? minmax(humidity - precipitation + evaporation, 0, maxPrec) : 0;
        }
      }
    };

    const { westerly, easterly, northerly, southerly } = this.getWinds(w);

    if (westerly.length) passWind(westerly, 120 * modifier, 1, cellsX, dx / spacing);
    if (easterly.length) passWind(easterly, 120 * modifier, -1, cellsX, dx / spacing);

    const coords = options.geography.coordinates;
    const vertT = southerly + northerly;
    if (northerly) {
      const bandN = ((Math.abs(coords.latN) - 1) / 5) | 0;
      const latModN = coords.latT > 60 ? mean(LATITUDE_MODIFIER) : LATITUDE_MODIFIER[bandN];
      const maxPrecN = (northerly / vertT) * 60 * modifier * latModN;
      passWind(range(0, cellsX, 1), maxPrecN, cellsX, cellsY, dy / spacing);
    }

    if (southerly) {
      const bandS = ((Math.abs(coords.latS) - 1) / 5) | 0;
      const latModS = coords.latT > 60 ? mean(LATITUDE_MODIFIER) : LATITUDE_MODIFIER[bandS];
      const maxPrecS = (southerly / vertT) * 60 * modifier * latModS;
      passWind(range(cells.i.length - cellsX, cells.i.length, 1), maxPrecS, -cellsX, cellsY, dy / spacing);
    }

    return prec;
  }

  /** rows and columns the prevailing winds enter the map through, from the map position and the wind angles */
  getWinds(w: World): Winds {
    const { grid, options } = w;
    const { cells, cellsX, cellsY } = grid;
    const coords = options.geography.coordinates;
    const westerly: WindBand[] = [];
    const easterly: WindBand[] = [];
    let northerly = 0;
    let southerly = 0;

    range(0, cells.i.length, cellsX).forEach((cellId, rowId) => {
      const lat = coords.latN - (rowId / cellsY) * coords.latT;
      const latMod = LATITUDE_MODIFIER[((Math.abs(lat) - 1) / 5) | 0];
      const tier = (Math.abs(lat - 89) / 30) | 0; // 30° tiers from 0 to 5, north to south
      const angle = options.climate.winds[tier];

      if (angle > 40 && angle < 140) westerly.push([cellId, latMod, tier]);
      if (angle > 220 && angle < 320) easterly.push([cellId + cellsX - 1, latMod, tier]);
      if (angle > 100 && angle < 260) northerly++;
      if (angle > 280 || angle < 80) southerly++;
    });

    return { westerly, easterly, northerly, southerly };
  }
}

export const Precipitation = new PrecipitationModule();
