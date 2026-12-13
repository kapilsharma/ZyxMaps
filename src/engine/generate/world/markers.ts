// Adapted from Azgaar's Fantasy Map Generator: src/model/story/markers-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md): `generate`, `generateTypes`, the default marker config and each type's candidates and
// legend; with `getHeight` and `convertTemperature` of src/model/units.ts and `capitalize` and `list` helpers. The
// word lists are in ./marker-data.ts. Changes (ADR 0009, issue #7): the World, its random function and a name
// generator are bound for the length of `generate` (module variables below), so the many small methods read as
// Azgaar's do; d3's mean is written out. Types whose candidates come from Azgaar's economy are left out: guild halls,
// mines, merchant houses and customs houses; the trade weights of bridges, inns, brigands, pirates and fairs are
// left out too, so those are drawn evenly, as Azgaar's own code does when no trade is known. Battlefields name no
// war (his history is not adapted). The dungeon and encounter legends link to web pages in Azgaar; here they are
// plain text, as the plugin makes no network calls (his offline encounter is kept). Left out: the adventuring
// party's marker, icons and pins (drawing, #9), and the editing API.
import type { Random } from "../random.ts";
import type { Marker, World } from "./context.ts";
import { getDefaultBiomes } from "./biomes.ts";
import { NamesGenerator, getAdjective } from "./names.ts";
import { Routes } from "./routes.ts";
import { gauss as gaussOf, rn } from "./utils.ts";
import {
  BRIDGE_ADJECTIVES, BRIGAND_ANIMALS, BRIGAND_TYPES, CAVE_FORMATIONS, CAVE_STATUSES, CIRCUS_ADJECTIVES, DANCE_GUESTS,
  DANCE_TYPES, ENCOUNTER_KINDS, HILL_MONSTER_ADJECTIVES, HILL_MONSTER_HABITS, HILL_MONSTER_SPECIES, INN_ADJECTIVES,
  INN_ANIMALS, INN_COLORS, INN_COMMON_COURSES, INN_COMMON_DRINKS, INN_COOKING_METHODS, INN_COURSES_BY_GOOD,
  INN_DRINK_KINDS, INN_DRINKS_BY_GOOD, INN_WARM_COURSES, JOUST_TYPES, JOUST_VIRTUES, LIBRARY_TYPES, MIGRATING_ANIMALS,
  MIRAGE_ADJECTIVES, NECROPOLIS_LEGENDS, NECROPOLIS_TYPES, RIFT_EFFECTS, RIFT_TYPES, RUIN_TYPES, RUMOR_SOURCES,
  STATUE_SCRIPTS, STATUE_VARIANTS, WATER_SOURCE_TYPES, WATERFALL_DESCRIPTIONS
} from "./marker-data.ts";

type Pack = World["pack"];

// the world being marked, bound by `generate`
let pack: Pack;
let grid: World["grid"];
let random: Random;
let names: NamesGenerator;
let heightExponent = 2;

const BIOMES = getDefaultBiomes();
const HEIGHT_UNIT = "m"; // Azgaar's default for a metric locale
const PRESENT_YEAR = 1000; // Azgaar's default calendar year

const P = (probability: number) => (probability >= 1 ? true : probability <= 0 ? false : random() < probability);
const ra = <T>(array: readonly T[]): T => array[Math.floor(random() * array.length)];
const rand = (min: number, max: number) => Math.floor(random() * (max - min + 1)) + min;
const rw = (object: Record<string, number>): string => {
  const array: string[] = [];
  for (const key in object) for (let i = 0; i < object[key]; i++) array.push(key);
  return array[Math.floor(random() * array.length)];
};
const gauss = (expected?: number, deviation?: number, min?: number, max?: number, round?: number) => gaussOf(random, expected, deviation, min, max, round);
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const mean = (values: ArrayLike<number>) => { let s = 0; for (let i = 0; i < values.length; i++) s += values[i]; return values.length ? s / values.length : 0; };
const baseOf = (culture: number) => pack.cultures[culture]?.base ?? "english";
const convertTemperature = (celsius: number) => `${rn(celsius)}°C`;
// a cell's height in metres (Azgaar's heightToMeters and getFriendlyHeight)
function getFriendlyHeight(cell: number): string {
  const h = pack.cells.h[cell] < 20 ? grid.cells.h[pack.cells.g[cell]] : pack.cells.h[cell];
  const meters = h >= 20 ? (h - 18) ** heightExponent : h > 0 ? ((h - 20) / h) * 50 : -990;
  return `${rn(meters)}${HEIGHT_UNIT}`;
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const formatDate = (year: number, month: number, day: number) => `${day} ${MONTHS[month - 1]} ${year}`;

/** Fallback for a marker with no generated name: "hot-springs" -> "Hot springs" */
export function getDefaultMarkerName(type: string | undefined): string {
  return type ? capitalize(type.replaceAll("-", " ")) : "Marker";
}

type MarkerConfig = {
  type: string;
  icon: string;
  min: number;
  each: number;
  multiplier: number;
  list: (pack: Pack) => number[];
  add: (marker: Marker, cell: number) => void;
};

type MarkerBase = Pick<MarkerConfig, "icon" | "type">;

// candidates are land cells picked by terrain or people alone, so their count grows with the cells density
const AREA_MARKERS = new Set([
  "volcanoes", "hot-springs", "battlefields", "dungeons", "hill-monsters", "sacred-forests", "sacred-pineries",
  "sacred-palm-groves", "statues", "ruins", "migration", "mirage", "caves", "rifts", "disturbed-burials",
  "necropolises", "encounters"
]);

class MarkersModule {
  private occupied: boolean[] = [];

  generate(w: World, rnd: Random) {
    pack = w.pack;
    grid = w.grid;
    random = rnd;
    names = new NamesGenerator(rnd);
    heightExponent = w.options.heightExponent;
    pack.markers = [];
    this.occupied = [];
    this.generateTypes(w);
  }

  private getDefaultConfig(w: World): MarkerConfig[] {
    const isFantasy = w.options.cultures.set.includes("Fantasy");
    const m = (type: string, icon: string, min: number, each: number, multiplier: number, list: (pack: Pack) => number[], add: (marker: Marker, cell: number) => void): MarkerConfig =>
      ({ type, icon, min, each, multiplier, list, add });

    // Azgaar's default config, in his order: type, icon, min (candidates needed for one), each (one per so many
    // candidates), multiplier, candidates and legend
    return [
      m("volcanoes", "🌋", 10, 500, 1, (p) => this.listVolcanoes(p), (mk, c) => this.addVolcano(mk, c)),
      m("hot-springs", "♨️", 30, 1200, 1, (p) => this.listHotSprings(p), (mk, c) => this.addHotSpring(mk, c)),
      m("water-sources", "💧", 1, 1000, 1, (p) => this.listWaterSources(p), (mk, c) => this.addWaterSource(mk, c)),
      m("bridges", "🌉", 1, 5, 1, (p) => this.listBridges(p), (mk, c) => this.addBridge(mk, c)),
      m("inns", "🍻", 1, 10, 1, (p) => this.listInns(p), (mk, c) => this.addInn(mk, c)),
      m("lighthouses", "🚨", 1, 2, 1, (p) => this.listLighthouses(p), (mk, c) => this.addLighthouse(mk, c)),
      m("waterfalls", "💦", 1, 5, 1, (p) => this.listWaterfalls(p), (mk, c) => this.addWaterfall(mk, c)),
      m("battlefields", "⚔️", 50, 700, 1, (p) => this.listBattlefields(p), (mk, c) => this.addBattlefield(mk, c)),
      m("dungeons", "🗝️", 30, 200, 1, (p) => this.listDungeons(p), (mk, c) => this.addDungeon(mk, c)),
      m("lake-monsters", "🐉", 2, 10, 1, (p) => this.listLakeMonsters(p), (mk, c) => this.addLakeMonster(mk, c)),
      m("sea-monsters", "🦑", 50, 700, 1, (p) => this.listSeaMonsters(p), (mk, c) => this.addSeaMonster(mk, c)),
      m("hill-monsters", "👹", 30, 600, 1, (p) => this.listHillMonsters(p), (mk, c) => this.addHillMonster(mk, c)),
      m("sacred-mountains", "🗻", 1, 5, 1, (p) => this.listSacredMountains(p), (mk, c) => this.addSacredMountain(mk, c)),
      m("sacred-forests", "🌳", 30, 1000, 1, (p) => this.listSacredForests(p), (mk, c) => this.addSacredForest(mk, c)),
      m("sacred-pineries", "🌲", 30, 800, 1, (p) => this.listSacredPineries(p), (mk, c) => this.addSacredPinery(mk, c)),
      m("sacred-palm-groves", "🌴", 1, 100, 1, (p) => this.listSacredPalmGroves(p), (mk, c) => this.addSacredPalmGrove(mk, c)),
      m("brigands", "💰", 50, 100, 1, (p) => this.listBrigands(p), (mk, c) => this.addBrigands(mk, c)),
      m("pirates", "🏴‍☠️", 40, 400, 1, (p) => this.listPirates(p), (mk, c) => this.addPirates(mk, c)),
      m("statues", "🗿", 80, 1200, 1, (p) => this.listStatues(p), (mk, c) => this.addStatue(mk, c)),
      m("ruins", "🏺", 80, 1200, 1, (p) => this.listRuins(p), (mk, c) => this.addRuins(mk, c)),
      m("libraries", "📚", 10, 1200, 1, (p) => this.listLibraries(p), (mk, c) => this.addLibrary(mk, c)),
      m("circuses", "🎪", 80, 1000, 1, (p) => this.listCircuses(p), (mk, c) => this.addCircus(mk, c)),
      m("jousts", "🤺", 5, 500, 1, (p) => this.listJousts(p), (mk, c) => this.addJoust(mk, c)),
      m("fairs", "🎠", 50, 1000, 1, (p) => this.listFairs(p), (mk, c) => this.addFair(mk, c)),
      m("canoes", "🛶", 500, 2000, 1, (p) => this.listCanoes(p), (mk, c) => this.addCanoe(mk, c)),
      m("migration", "🐗", 20, 1000, 1, (p) => this.listMigrations(p), (mk, c) => this.addMigration(mk, c)),
      m("dances", "💃🏽", 50, 1000, 1, (p) => this.listDances(p), (mk, c) => this.addDances(mk, c)),
      m("mirage", "꩜", 10, 600, 1, (p) => this.listMirage(p), (mk, c) => this.addMirage(mk, c)),
      m("caves", "🦇", 60, 1000, 1, (p) => this.listCaves(p), (mk, c) => this.addCave(mk, c)),
      m("portals", "🌀", 16, 8, +isFantasy, (p) => this.listPortals(p), (mk, c) => this.addPortal(mk, c)),
      m("rifts", "🎆", 5, 3000, +isFantasy, (p) => this.listRifts(p), (mk, c) => this.addRift(mk, c)),
      m("disturbed-burials", "💀", 20, 3000, +isFantasy, (p) => this.listDisturbedBurial(p), (mk, c) => this.addDisturbedBurial(mk, c)),
      m("necropolises", "🪦", 20, 1000, 1, (p) => this.listNecropolis(p), (mk, c) => this.addNecropolis(mk, c)),
      m("encounters", "🧙", 10, 600, 1, (p) => this.listEncounters(p), (mk, c) => this.addEncounter(mk, c))
    ];
  }

  private generateTypes(w: World) {
    this.getDefaultConfig(w).forEach(({ type, icon, min, each, multiplier, list, add }) => {
      if (multiplier === 0) return;

      const candidates = Array.from(list(pack));
      const density = AREA_MARKERS.has(type) ? w.options.points / 10000 : 1;
      let quantity = this.getQuantity(candidates, min, each * density, multiplier);

      while (quantity && candidates.length) {
        const [cell] = this.extractAnyElement(candidates);
        const marker = this.addMarker({ icon, type }, { cell });
        if (!marker) continue;
        add(marker, cell);
        quantity--;
      }
    });

    this.occupied = [];
  }

  private getQuantity(array: unknown[], min: number, each: number, multiplier: number) {
    if (!array.length || array.length < min / multiplier) return 0;
    const requestQty = Math.ceil((array.length / each) * multiplier);
    return Math.min(array.length, requestQty);
  }

  private extractAnyElement<T>(array: T[]): T[] {
    const index = Math.floor(random() * array.length);
    return array.splice(index, 1);
  }

  private addMarker(base: MarkerBase, draft: Partial<Marker>): Marker | undefined {
    const { cell } = draft;
    if (cell === undefined) return;
    const i = (pack.markers.at(-1)?.i ?? -1) + 1;
    const [x, y] = this.getMarkerCoordinates(cell);
    const type = draft.type ?? base.type;
    const marker: Marker = {
      ...base,
      x,
      y,
      ...draft,
      cell,
      i,
      name: draft.name || getDefaultMarkerName(type)
    };
    pack.markers.push(marker);
    this.occupied[cell] = true;
    return marker;
  }

  private getMarkerCoordinates(cell: number) {
    const { cells, burgs } = pack;
    const burgId = cells.burg[cell];

    if (burgId) {
      const { x, y } = burgs[burgId];
      return [x, y];
    }

    return cells.p[cell];
  }

  private listVolcanoes({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] >= 70);
  }

  private addVolcano(marker: Marker, cell: number) {
    const { cells } = pack;

    const proper = names.getBase(baseOf(cells.culture[cell]));
    const name = P(0.3) ? `Mount ${proper}` : P(0.7) ? `${proper} Volcano` : proper;
    const status = P(0.6) ? "Dormant" : P(0.4) ? "Active" : "Erupting";
    marker.name = name;
    marker.note = `${status} volcano. Height: ${getFriendlyHeight(cell)}.`;
  }

  private listHotSprings({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] > 50 && cells.culture[i]);
  }

  private addHotSpring(marker: Marker, cell: number) {
    const { cells } = pack;

    const proper = names.getBase(baseOf(cells.culture[cell]));
    const temp = convertTemperature(gauss(35, 15, 20, 100));
    const name = P(0.3) ? `Hot Springs of ${proper}` : P(0.7) ? `${proper} Hot Springs` : proper;
    const legend = `A geothermal springs with naturally heated water that provide relaxation and medicinal benefits. Average temperature is ${temp}.`;

    marker.name = name;
    marker.note = legend;
  }

  private listWaterSources({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] > 30 && cells.r[i]);
  }

  private addWaterSource(marker: Marker, cell: number) {
    const { cells } = pack;

    const type = rw(WATER_SOURCE_TYPES);

    const proper = names.getBase(baseOf(cells.culture[cell]));
    const name = `${proper} ${type}`;
    const legend =
      "This legendary water source is whispered about in ancient tales and believed to possess mystical properties. The spring emanates crystal-clear water, shimmering with an otherworldly iridescence that sparkles even in the dimmest light.";

    marker.name = name;
    marker.note = legend;
  }

  private listBridges({ cells, burgs }: Pack) {
    const meanFlux = mean(cells.fl.filter(fl => fl));
    return Array.from(cells.i).filter(
      i =>
        !this.occupied[i] &&
        cells.burg[i] &&
        cells.t[i] !== 1 &&
        burgs[cells.burg[i]].population! > 20 &&
        cells.r[i] &&
        cells.fl[i] > meanFlux
    );
  }

  private addBridge(marker: Marker, cell: number) {
    const { cells } = pack;

    const burg = pack.burgs[cells.burg[cell]];
    const river = pack.rivers.find(r => r.i === pack.cells.r[cell]);
    const riverName = river ? `${river.name} ${river.type}` : "river";
    const name = river && P(0.2) ? `${river.name} Bridge` : `${burg.name} Bridge`;
    const legend = `A ${rw(BRIDGE_ADJECTIVES)} bridge spans over the ${riverName} at ${burg.name}. Carts and pack trains cross it from dawn to dusk, bound for the market.`;

    marker.name = name;
    marker.note = legend;
  }

  private listInns({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.pop[i] > 5 && Routes.isCrossroad(i));
  }

  private addInn(marker: Marker, cell: number) {
    const typeName = P(0.3) ? "inn" : "tavern";
    const isAnimalThemed = P(0.7);
    const animal = ra(INN_ANIMALS);
    const name = isAnimalThemed
      ? P(0.6)
        ? `${ra(INN_COLORS)} ${animal}`
        : `${ra(INN_ADJECTIVES)} ${animal}`
      : `${ra(INN_ADJECTIVES)} ${capitalize(typeName)}`;
    const local = new Set<string>() /* market goods: Azgaar's economy, not adapted */;
    const localFare = (byGood: Record<string, string[]>) =>
      Object.entries(byGood).flatMap(([good, fare]) => (local.has(good) ? fare : []));
    const pick = (localItems: string[], common: string[]) =>
      localItems.length && P(0.7) ? ra(localItems) : ra(common);

    const isWarm = grid.cells.temp[pack.cells.g[cell]] >= 18;
    const courses = isWarm ? [...INN_COMMON_COURSES, ...INN_WARM_COURSES] : INN_COMMON_COURSES;
    const localCourses = localFare(INN_COURSES_BY_GOOD);
    const isAnimalServed = [...courses, ...localCourses].includes(animal.toLowerCase());
    const meal = isAnimalThemed && isAnimalServed && P(0.5) ? animal : pick(localCourses, courses);
    const course = `${ra(INN_COOKING_METHODS)} ${meal}`.toLowerCase();
    const drink =
      `${P(0.5) ? ra(INN_DRINK_KINDS) : ra(INN_COLORS)} ${pick(localFare(INN_DRINKS_BY_GOOD), INN_COMMON_DRINKS)}`.toLowerCase();
    const legend = `A big and famous roadside ${typeName}. Delicious ${course} with ${drink} is served here.`;
    marker.name = `The ${name}`;
    marker.note = legend;
  }

  private listLighthouses({ cells }: Pack) {
    return Array.from(cells.i).filter(
      i => !this.occupied[i] && cells.harbor[i] > 6 && cells.c[i].some(c => cells.h[c] < 20 && Routes.isConnected(c))
    );
  }

  private addLighthouse(marker: Marker, cell: number) {
    const { cells } = pack;

    const proper = cells.burg[cell] ? pack.burgs[cells.burg[cell]].name! : names.getBase(baseOf(cells.culture[cell]));
    marker.name = `${getAdjective(proper)} Lighthouse`;
    marker.note = `A lighthouse to serve as a beacon for ships in the open sea.`;
  }

  private listWaterfalls({ cells }: Pack) {
    return Array.from(cells.i).filter(
      i => cells.r[i] && !this.occupied[i] && cells.h[i] >= 50 && cells.c[i].some(c => cells.h[c] < 40 && cells.r[c])
    );
  }

  private addWaterfall(marker: Marker, cell: number) {
    const { cells } = pack;

    const proper = cells.burg[cell] ? pack.burgs[cells.burg[cell]].name! : names.getBase(baseOf(cells.culture[cell]));
    marker.name = `${getAdjective(proper)} Waterfall`;
    marker.note = ra(WATERFALL_DESCRIPTIONS);
  }

  private listBattlefields({ cells }: Pack) {
    return Array.from(cells.i).filter(
      i => !this.occupied[i] && cells.state[i] && cells.pop[i] > 2 && cells.h[i] < 50 && cells.h[i] > 25
    );
  }

  private addBattlefield(marker: Marker, cell: number) {
    const { cells } = pack;

    const present = PRESENT_YEAR;
    random(); // Azgaar draws one of the state's past wars here; his history is not adapted
    const [from, to] = [present - 100, present - 1];
    const month = rand(1, 12);
    const date = formatDate(rand(from, to), month, rand(1, 28));
    const name = `${names.getBase(baseOf(cells.culture[cell]))} Battlefield`;
    const legend = `A historical battle. Date: ${date}.`;
    marker.name = name;
    marker.note = legend;
  }

  private listDungeons({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.pop[i] && cells.pop[i] < 3);
  }

  private addDungeon(marker: Marker, cell: number) {
        const name = "Dungeon";
    const legend = "An undiscovered dungeon."; // Azgaar links Watabou's online dungeon generator here: no network calls
    marker.name = name;
    marker.note = legend;
  }

  private listLakeMonsters({ features }: Pack) {
    return features
      .filter(
        feature => feature.type === "lake" && feature.subtype === "freshwater" && !this.occupied[feature.firstCell]
      )
      .map(feature => feature.firstCell);
  }

  private addLakeMonster(marker: Marker, cell: number) {
    const lake = pack.features[pack.cells.f[cell]];

    // Check that the feature is a lake in case the user clicked on a wrong
    // square
    if (lake.type !== "lake") return;

    const name = `${lake.name} Monster`;
    const length = gauss(10, 5, 5, 100);
    const legend = `${ra(RUMOR_SOURCES)} say a relic monster of ${length} ${HEIGHT_UNIT} long inhabits ${
      lake.name
    } Lake. Truth or lie, folks are afraid to fish in the lake.`;
    marker.name = name;
    marker.note = legend;
  }

  private listSeaMonsters({ cells, features }: Pack) {
    return Array.from(cells.i).filter(
      i => !this.occupied[i] && cells.h[i] < 20 && Routes.isConnected(i) && features[cells.f[i]].type === "ocean"
    );
  }

  private addSeaMonster(marker: Marker, _cell: number) {
    const name = `${names.getBaseShort(baseOf(0))} Monster`;
    const length = gauss(25, 10, 10, 100);
    const legend = `Old sailors tell stories of a gigantic sea monster inhabiting these dangerous waters. Rumors say it can be ${length} ${HEIGHT_UNIT} long.`;
    marker.name = name;
    marker.note = legend;
  }

  private listHillMonsters({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] >= 50 && cells.pop[i]);
  }

  private addHillMonster(marker: Marker, cell: number) {
    const { cells } = pack;

    const monster = ra(HILL_MONSTER_SPECIES);
    const toponym = names.getBase(baseOf(cells.culture[cell]));
    const name = `${toponym} ${monster}`;
    const legend = `${ra(RUMOR_SOURCES)} speak of a ${ra(HILL_MONSTER_ADJECTIVES)} ${monster} who inhabits ${toponym} hills and ${ra(
      HILL_MONSTER_HABITS
    )}.`;
    marker.name = name;
    marker.note = legend;
  }

  // Sacred mountains spawn on lonely mountains
  private listSacredMountains({ cells }: Pack) {
    return Array.from(cells.i).filter(
      i =>
        !this.occupied[i] &&
        cells.h[i] >= 70 &&
        cells.c[i].some(c => cells.culture[c]) &&
        cells.c[i].every(c => cells.h[c] < 60)
    );
  }

  private addSacredMountain(marker: Marker, cell: number) {
    const { cells, religions } = pack;

    const culture = cells.c[cell].map(c => cells.culture[c]).find(c => c)!;
    const religion = cells.religion[cell] || cells.c[cell].map(c => cells.religion[c]).find(r => r);
    const name = `${names.getBase(baseOf(culture))} Mountain`;
    const height = getFriendlyHeight(cell);
    const sacredTo = religion ? ` of ${religions[religion].name}` : "";
    const legend = `A sacred mountain${sacredTo}. Height: ${height}.`;
    marker.name = name;
    marker.note = legend;
  }

  // Sacred forests spawn on temperate forests
  private listSacredForests({ cells }: Pack) {
    return Array.from(cells.i).filter(
      i => !this.occupied[i] && cells.culture[i] && cells.religion[i] && [6, 8].includes(cells.biome[i])
    );
  }

  private addSacredForest(marker: Marker, cell: number) {
    const { cells, religions } = pack;

    const culture = cells.culture[cell];
    const religion = cells.religion[cell];
    const name = `${names.getBase(baseOf(culture))} Forest`;
    const legend = `A forest sacred to local ${religions[religion].name}.`;
    marker.name = name;
    marker.note = legend;
  }

  // Sacred pineries spawn on boreal forests
  private listSacredPineries({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.culture[i] && cells.religion[i] && cells.biome[i] === 9);
  }

  private addSacredPinery(marker: Marker, cell: number) {
    const { cells, religions } = pack;

    const culture = cells.culture[cell];
    const religion = cells.religion[cell];
    const name = `${names.getBase(baseOf(culture))} Pinery`;
    const legend = `A pinery sacred to local ${religions[religion].name}.`;
    marker.name = name;
    marker.note = legend;
  }

  // Sacred palm groves spawn on oasises
  private listSacredPalmGroves({ cells }: Pack) {
    return Array.from(cells.i).filter(
      i =>
        !this.occupied[i] &&
        cells.culture[i] &&
        cells.religion[i] &&
        cells.biome[i] === 1 &&
        cells.pop[i] > 1 &&
        Routes.isConnected(i)
    );
  }

  private addSacredPalmGrove(marker: Marker, cell: number) {
    const { cells, religions } = pack;

    const culture = cells.culture[cell];
    const religion = cells.religion[cell];
    const name = `${names.getBase(baseOf(culture))} Palm Grove`;
    const legend = `A palm grove sacred to local ${religions[religion].name}.`;
    marker.name = name;
    marker.note = legend;
  }

  private listBrigands({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.culture[i] && Routes.hasRoad(i));
  }

  private addBrigands(marker: Marker, cell: number) {
    const { cells } = pack;

    const culture = cells.culture[cell];
    const biome = cells.biome[cell];
    const height = cells.h[cell];

    const locality = ((height: number, biome: number) => {
      if (height >= 70) return "highlander";
      if ([1, 2].includes(biome)) return "desert";
      if ([3, 4].includes(biome)) return "mounted";
      if ([5, 6, 7, 8, 9].includes(biome)) return "forest";
      if (biome === 12) return "swamp";
      return "angry";
    })(height, biome);

    const name = `${names.getBase(baseOf(culture))} ${ra(BRIGAND_ANIMALS)}`;
    const legend = `A gang of ${locality} ${rw(BRIGAND_TYPES)}.`;
    marker.name = name;
    marker.note = legend;
  }

  // Pirates spawn on sea routes
  private listPirates({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] < 20 && Routes.isConnected(i));
  }

  private addPirates(marker: Marker, _cell: number) {
    const name = "Pirates";
    const legend = "Pirate ships have been spotted in these waters.";
    marker.name = name;
    marker.note = legend;
  }

  private listStatues({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] >= 20 && cells.h[i] < 40);
  }

  private addStatue(marker: Marker, cell: number) {
    const { cells } = pack;

    const culture = cells.culture[cell];

    const variant = ra(STATUE_VARIANTS);
    const name = `${names.getBase(baseOf(culture))} ${variant}`;
    const script = STATUE_SCRIPTS[ra(Object.keys(STATUE_SCRIPTS)) as keyof typeof STATUE_SCRIPTS];
    const inscription = Array(rand(40, 100))
      .fill(null)
      .map(() => ra(script.split("")))
      .join("");
    const legend = `An ancient ${variant.toLowerCase()}. It has an inscription, but no one can translate it: ${inscription}`;
    marker.name = name;
    marker.note = legend;
  }

  private listRuins({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.culture[i] && cells.h[i] >= 20 && cells.h[i] < 60);
  }

  private addRuins(marker: Marker, _cell: number) {
    const ruinType = ra(RUIN_TYPES);
    const name = `Ruined ${ruinType}`;
    const legend = `Ruins of an ancient ${ruinType.toLowerCase()}. Untold riches may lie within.`;
    marker.name = name;
    marker.note = legend;
  }

  private listLibraries({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.culture[i] && cells.burg[i] && cells.pop[i] > 10);
  }

  private addLibrary(marker: Marker, cell: number) {
    const { cells } = pack;

    const type = rw(LIBRARY_TYPES);
    const name = `${names.getBase(baseOf(cells.culture[cell]))} ${type}`;
    const legend = "A vast collection of knowledge, including many rare and ancient tomes.";

    marker.name = name;
    marker.note = legend;
  }

  private listCircuses({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.culture[i] && cells.h[i] >= 20 && Routes.isConnected(i));
  }

  private addCircus(marker: Marker, _cell: number) {
    const adjective = ra(CIRCUS_ADJECTIVES);
    const name = `Travelling ${adjective} Circus`;
    const legend = `Roll up, roll up, this ${adjective.toLowerCase()} circus is here for a limited time only.`;
    marker.name = name;
    marker.note = legend;
  }

  private listJousts({ cells, burgs }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.burg[i] && burgs[cells.burg[i]].population! > 20);
  }

  private addJoust(marker: Marker, cell: number) {
    const { cells, burgs } = pack;

    if (!cells.burg[cell]) return;
    const burgName = burgs[cells.burg[cell]].name;
    const type = ra(JOUST_TYPES);
    const virtue = ra(JOUST_VIRTUES);

    const name = `${burgName} ${type}`;
    const legend = `Warriors from around the land gather for a ${type.toLowerCase()} of ${virtue} in ${burgName}, with fame, fortune and favour on offer to the victor.`;
    marker.name = name;
    marker.note = legend;
  }

  private listFairs({ cells, burgs }: Pack) {
    return Array.from(cells.i).filter(
      i =>
        !this.occupied[i] &&
        cells.burg[i] &&
        burgs[cells.burg[i]].population! < 20 &&
        burgs[cells.burg[i]].population! > 5
    );
  }

  private addFair(marker: Marker, cell: number) {
    const { cells, burgs } = pack;
    if (!cells.burg[cell]) return;

    const burg = burgs[cells.burg[cell]];
    const burgName = burg.name;
    const type = "Fair";

    const offer = "with all manner of local and foreign goods and services on offer"; // what it makes: Azgaar's economy, not adapted

    const name = `${burgName} ${type}`;
    const legend = `A fair is being held in ${burgName}, ${offer}.`;
    marker.name = name;
    marker.note = legend;
  }

  private listCanoes({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.r[i]);
  }

  private addCanoe(marker: Marker, cell: number) {
    const river = pack.rivers.find(r => r.i === pack.cells.r[cell]);

    const name = `Minor Jetty`;
    const riverName = river ? `${river.name} ${river.type}` : "river";
    const legend = `A small location along the ${riverName} to launch boats from sits here, along with a weary looking owner, willing to sell passage along the river.`;
    marker.name = name;
    marker.note = legend;
  }

  private listMigrations({ cells }: Pack) {
    return Array.from(cells.i).filter(
      i => !this.occupied[i] && cells.h[i] >= 20 && cells.pop[i] <= 2 && MIGRATING_ANIMALS[cells.biome[i]]
    );
  }

  private addMigration(marker: Marker, cell: number) {
    const animalChoice = ra(MIGRATING_ANIMALS[pack.cells.biome[cell]] ?? ["Birds"]);

    const name = `${animalChoice} migration`;
    const legend = `A huge group of ${animalChoice.toLowerCase()} are migrating, whether part of their annual routine, or something more extraordinary.`;
    marker.name = name;
    marker.note = legend;
  }

  private listDances({ cells, burgs }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.burg[i] && burgs[cells.burg[i]].population! > 15);
  }

  private addDances(marker: Marker, cell: number) {
    const { cells, burgs } = pack;
    const burgName = burgs[cells.burg[cell]].name;
    const socialType = ra(DANCE_TYPES);

    const name = `${burgName} ${socialType}`;
    const legend = `A ${socialType} has been organised at ${burgName} as a chance to gather the ${ra(
      DANCE_GUESTS
    )} of the area together to be merry, make alliances and scheme around the crisis.`;
    marker.name = name;
    marker.note = legend;
  }

  private listMirage({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.biome[i] === 1);
  }

  private addMirage(marker: Marker, _cell: number) {
    const mirageAdjective = ra(MIRAGE_ADJECTIVES);
    const name = `${mirageAdjective} mirage`;
    const legend = `This ${mirageAdjective.toLowerCase()} mirage has been luring travellers out of their way for eons.`;
    marker.name = name;
    marker.note = legend;
  }

  private listCaves({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] >= 50 && cells.pop[i]);
  }

  private addCave(marker: Marker, cell: number) {
    const { cells } = pack;

    let formation = rw(CAVE_FORMATIONS);
    const toponym = names.getBase(baseOf(cells.culture[cell]));
    if (cells.biome[cell] === 11) {
      formation = `Glacial ${formation}`;
    }
    const name = `${toponym} ${formation}`;
    const legend = `The ${name}. Locals claim that it is ${rw(CAVE_STATUSES)}.`;
    marker.name = name;
    marker.note = legend;
  }

  private listPortals({ burgs }: Pack) {
    return burgs
      .slice(1, Math.ceil(burgs.length / 10) + 1)
      .filter(({ cell }) => !this.occupied[cell])
      .map(burg => burg.cell);
  }

  private addPortal(marker: Marker, cell: number) {
    const { cells, burgs } = pack;

    if (!cells.burg[cell]) return;
    const burgName = burgs[cells.burg[cell]].name;

    const name = `${burgName} Portal`;
    const legend = `An element of the magic portal system connecting major cities. The portals were installed centuries ago, but still work fine.`;
    marker.name = name;
    marker.note = legend;
  }

  private listRifts({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.pop[i] <= 3 && BIOMES[cells.biome[i]].habitability);
  }

  private addRift(marker: Marker, _cell: number) {
    const riftType = ra(RIFT_TYPES);
    const name = `${riftType} Rift`;
    const legend = `A rumoured ${riftType.toLowerCase()} rift in this area is causing ${ra(RIFT_EFFECTS)}.`;
    marker.name = name;
    marker.note = legend;
  }

  private listDisturbedBurial({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] >= 20 && cells.pop[i] > 2);
  }

  private addDisturbedBurial(marker: Marker, _cell: number) {
    const name = "Disturbed Burial";
    const legend = "A burial site has been disturbed in this area, causing the dead to rise and attack the living.";
    marker.name = name;
    marker.note = legend;
  }

  private listNecropolis({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] >= 20 && cells.pop[i] < 2);
  }

  private addNecropolis(marker: Marker, cell: number) {
    const { cells } = pack;

    const toponym = names.getBase(baseOf(cells.culture[cell]));
    const type = rw(NECROPOLIS_TYPES);

    const name = `${toponym} ${type}`;
    const legend = ra(NECROPOLIS_LEGENDS);

    marker.name = name;
    marker.note = legend;
  }

  private listEncounters({ cells }: Pack) {
    return Array.from(cells.i).filter(i => !this.occupied[i] && cells.h[i] >= 20 && cells.pop[i] > 1);
  }

  private addEncounter(marker: Marker, cell: number) {
    // Azgaar embeds an online encounter page when online; this is his offline encounter
    const { cells } = pack;
    const cultureName = names.getBase(baseOf(cells.culture[cell]));
    const biomeName = (BIOMES[cells.biome[cell]]?.name || "wilderness").toLowerCase();

    const { subject, verb } = ra(ENCOUNTER_KINDS);

    const name = `${subject} of ${cultureName}`;
    const legend = `${subject} ${verb} in the ${biomeName} of ${cultureName} lands.`;

    marker.name = name;
    marker.note = legend;
  }}

export const Markers = new MarkersModule();
