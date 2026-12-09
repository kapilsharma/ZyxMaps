// Adapted from Azgaar's Fantasy Map Generator: src/model/society/religions-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md): `generate` with folk and organized religions, naming, indexing ("Old" folk religions),
// expansion over cultures, states and roads, origins, heresies and their expansion, `checkCenters`,
// `getDeityName`, `generateReligionName` and `generateMeaning`, with all the name tables. Changes (ADR 0009,
// issue #7): `pack`, `options` and Math.random come from the World and random function passed in; d3's quadtree
// is burgs.ts's PointIndex; a deity's personal name is a short name off the culture's place list, which is
// Azgaar's own fallback for a base without personal names (we ship none). Left out: locked religions (a locked
// map is never generated again), colours (drawing, #9), the economy's goods multipliers and the editing API.
import type { Random } from "../random.ts";
import type { Religion, World } from "./context.ts";
import { getDefaultBiomes } from "./biomes.ts";
import { PointIndex } from "./burgs.ts";
import { NamesGenerator, abbreviate, getAdjective, trimVowels } from "./names.ts";
import { Routes } from "./routes.ts";
import { Toponyms } from "./toponyms.ts";
import { PriorityQueue, gauss } from "./utils.ts";

type ReligionBase = Pick<Religion, "type" | "form" | "culture" | "center">;
type NamedReligion = Omit<Religion, "i">;

// name generation approach and relative chance to be selected
const approach: Record<string, number> = {
  Number: 1,
  Being: 3,
  Adjective: 5,
  "Color + Animal": 5,
  "Adjective + Animal": 5,
  "Adjective + Being": 5,
  "Adjective + Genitive": 1,
  "Color + Being": 3,
  "Color + Genitive": 3,
  "Being + of + Genitive": 2,
  "Being + of the + Genitive": 1,
  "Animal + of + Genitive": 1,
  "Adjective + Being + of + Genitive": 2,
  "Adjective + Animal + of + Genitive": 2
};

// turn weighted array into simple array
const approaches: string[] = [];
for (const a in approach) {
  for (let j = 0; j < approach[a]; j++) {
    approaches.push(a);
  }
}

const base = {
  number: ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"],
  being: [
    "Ancestor",
    "Ancient",
    "Avatar",
    "Brother",
    "Champion",
    "Chief",
    "Council",
    "Creator",
    "Deity",
    "Divine One",
    "Elder",
    "Enlightened Being",
    "Father",
    "Forebear",
    "Forefather",
    "Giver",
    "God",
    "Goddess",
    "Guardian",
    "Guide",
    "Hierarch",
    "Lady",
    "Lord",
    "Maker",
    "Master",
    "Mother",
    "Numen",
    "Oracle",
    "Overlord",
    "Protector",
    "Reaper",
    "Ruler",
    "Sage",
    "Seer",
    "Sister",
    "Spirit",
    "Supreme Being",
    "Transcendent",
    "Virgin"
  ],
  animal: [
    "Antelope",
    "Ape",
    "Badger",
    "Basilisk",
    "Bear",
    "Beaver",
    "Bison",
    "Boar",
    "Buffalo",
    "Camel",
    "Cat",
    "Centaur",
    "Cerberus",
    "Chimera",
    "Cobra",
    "Cockatrice",
    "Crane",
    "Crocodile",
    "Crow",
    "Cyclope",
    "Deer",
    "Dog",
    "Direwolf",
    "Drake",
    "Dragon",
    "Eagle",
    "Elephant",
    "Elk",
    "Falcon",
    "Fox",
    "Goat",
    "Goose",
    "Gorgon",
    "Gryphon",
    "Hare",
    "Hawk",
    "Heron",
    "Hippogriff",
    "Horse",
    "Hound",
    "Hyena",
    "Ibis",
    "Jackal",
    "Jaguar",
    "Kitsune",
    "Kraken",
    "Lark",
    "Leopard",
    "Lion",
    "Manticore",
    "Mantis",
    "Marten",
    "Minotaur",
    "Moose",
    "Mule",
    "Narwhal",
    "Owl",
    "Ox",
    "Panther",
    "Pegasus",
    "Phoenix",
    "Python",
    "Rat",
    "Raven",
    "Roc",
    "Rook",
    "Scorpion",
    "Serpent",
    "Shark",
    "Sheep",
    "Snake",
    "Sphinx",
    "Spider",
    "Swan",
    "Tiger",
    "Turtle",
    "Unicorn",
    "Viper",
    "Vulture",
    "Walrus",
    "Wolf",
    "Wolverine",
    "Worm",
    "Wyvern",
    "Yeti"
  ],
  adjective: [
    "Aggressive",
    "Almighty",
    "Ancient",
    "Beautiful",
    "Benevolent",
    "Big",
    "Blind",
    "Blond",
    "Bloody",
    "Brave",
    "Broken",
    "Brutal",
    "Burning",
    "Calm",
    "Celestial",
    "Cheerful",
    "Crazy",
    "Cruel",
    "Dead",
    "Deadly",
    "Devastating",
    "Distant",
    "Disturbing",
    "Divine",
    "Dying",
    "Eternal",
    "Ethernal",
    "Empyreal",
    "Enigmatic",
    "Enlightened",
    "Evil",
    "Explicit",
    "Fair",
    "Far",
    "Fat",
    "Fatal",
    "Favorable",
    "Flying",
    "Friendly",
    "Frozen",
    "Giant",
    "Good",
    "Grateful",
    "Great",
    "Happy",
    "High",
    "Holy",
    "Honest",
    "Huge",
    "Hungry",
    "Illustrious",
    "Immutable",
    "Ineffable",
    "Infallible",
    "Inherent",
    "Last",
    "Latter",
    "Lost",
    "Loud",
    "Lucky",
    "Mad",
    "Magical",
    "Main",
    "Major",
    "Marine",
    "Mythical",
    "Mystical",
    "Naval",
    "New",
    "Noble",
    "Old",
    "Otherworldly",
    "Patient",
    "Peaceful",
    "Pregnant",
    "Prime",
    "Proud",
    "Pure",
    "Radiant",
    "Resplendent",
    "Sacred",
    "Sacrosanct",
    "Sad",
    "Scary",
    "Secret",
    "Selected",
    "Serene",
    "Severe",
    "Silent",
    "Sleeping",
    "Slumbering",
    "Sovereign",
    "Strong",
    "Sunny",
    "Superior",
    "Supernatural",
    "Sustainable",
    "Transcendent",
    "Transcendental",
    "Troubled",
    "Unearthly",
    "Unfathomable",
    "Unhappy",
    "Unknown",
    "Unseen",
    "Waking",
    "Wild",
    "Wise",
    "Worried",
    "Young"
  ],
  genitive: [
    "Cold",
    "Day",
    "Death",
    "Doom",
    "Fate",
    "Fire",
    "Fog",
    "Frost",
    "Gates",
    "Heaven",
    "Home",
    "Ice",
    "Justice",
    "Life",
    "Light",
    "Lightning",
    "Love",
    "Nature",
    "Night",
    "Pain",
    "Snow",
    "Springs",
    "Summer",
    "Thunder",
    "Time",
    "Victory",
    "War",
    "Winter"
  ],
  theGenitive: [
    "Abyss",
    "Blood",
    "Dawn",
    "Earth",
    "East",
    "Eclipse",
    "Fall",
    "Harvest",
    "Moon",
    "North",
    "Peak",
    "Rainbow",
    "Sea",
    "Sky",
    "South",
    "Stars",
    "Storm",
    "Sun",
    "Tree",
    "Underworld",
    "West",
    "Wild",
    "Word",
    "World"
  ],
  color: [
    "Amber",
    "Black",
    "Blue",
    "Bright",
    "Bronze",
    "Brown",
    "Coral",
    "Crimson",
    "Dark",
    "Emerald",
    "Golden",
    "Green",
    "Grey",
    "Indigo",
    "Lavender",
    "Light",
    "Magenta",
    "Maroon",
    "Orange",
    "Pink",
    "Plum",
    "Purple",
    "Red",
    "Ruby",
    "Sapphire",
    "Teal",
    "Turquoise",
    "White",
    "Yellow"
  ]
};

const forms: Record<string, Record<string, number>> = {
  Folk: {
    Shamanism: 4,
    Animism: 4,
    Polytheism: 4,
    "Ancestor Worship": 2,
    "Nature Worship": 1,
    Totemism: 1
  },
  Organized: {
    Polytheism: 7,
    Monotheism: 7,
    Dualism: 3,
    Syncretism: 2,
    Pantheism: 2,
    "Non-theism": 2,
    Philosophical: 1,
    Ethical: 1,
    Deism: 1,
    Henotheism: 1
  },
  Cult: {
    Cult: 5,
    "Dark Cult": 5,
    Sect: 1
  },
  Heresy: {
    Heresy: 1
  }
};

const namingMethods: Record<string, Record<string, number>> = {
  Shamanism: {
    "Culture + type": 1
  },
  Animism: {
    "Culture + type": 1
  },
  Polytheism: {
    "Random + type": 4,
    "Random + ism": 1,
    "Place + ism": 1,
    "Culture + ism": 2,
    "Place + ian + type": 6,
    "Culture + type": 4,
    "Type + of the + meaning": 2
  },
  "Ancestor Worship": {
    "Culture + type": 1
  },
  "Nature Worship": {
    "Culture + type": 1
  },
  Totemism: {
    "Culture + type": 1
  },
  Monotheism: {
    "Random + type": 2,
    "Random + ism": 1,
    "Supreme + ism": 6,
    "Faith of + Supreme": 6,
    "Place + ism": 1,
    "Culture + ism": 1,
    "Place + ian + type": 4,
    "Culture + type": 3
  },
  Dualism: {
    "Random + type": 3,
    "Random + ism": 1,
    "Place + ism": 1,
    "Culture + ism": 2,
    "Place + ian + type": 5,
    "Culture + type": 4,
    "Type + of the + meaning": 3
  },
  Syncretism: {
    "Random + type": 3,
    "Random + ism": 2,
    "Place + ism": 1,
    "Culture + ism": 2,
    "Place + ian + type": 5,
    "Culture + type": 4,
    "Type + of the + meaning": 2
  },
  Pantheism: {
    "Random + type": 3,
    "Random + ism": 1,
    "Place + ism": 1,
    "Culture + ism": 2,
    "Place + ian + type": 5,
    "Culture + type": 4,
    "Type + of the + meaning": 2
  },
  "Non-theism": {
    "Random + type": 3,
    "Random + ism": 2,
    "Place + ism": 1,
    "Culture + ism": 3,
    "Place + ian + type": 4,
    "Culture + type": 5
  },
  Philosophical: {
    "Random + type": 3,
    "Random + ism": 2,
    "Place + ism": 1,
    "Culture + ism": 3,
    "Place + ian + type": 4,
    "Culture + type": 5
  },
  Ethical: {
    "Random + type": 3,
    "Random + ism": 2,
    "Place + ism": 1,
    "Culture + ism": 3,
    "Place + ian + type": 4,
    "Culture + type": 5
  },
  Deism: {
    "Random + type": 2,
    "Random + ism": 1,
    "Supreme + ism": 3,
    "Faith of + Supreme": 3,
    "Place + ism": 1,
    "Culture + ism": 2,
    "Place + ian + type": 5,
    "Culture + type": 4
  },
  Henotheism: {
    "Random + type": 2,
    "Random + ism": 1,
    "Supreme + ism": 2,
    "Faith of + Supreme": 2,
    "Place + ism": 1,
    "Culture + ism": 2,
    "Place + ian + type": 6,
    "Culture + type": 4,
    "Type + of the + meaning": 2
  },

  Cult: {
    "Burg + ian + type": 2,
    "Random + ian + type": 1,
    "Type + of the + meaning": 2
  },
  "Dark Cult": {
    "Burg + ian + type": 2,
    "Random + ian + type": 1,
    "Type + of the + meaning": 3
  },
  Sect: {
    "Burg + ian + type": 2,
    "Random + ian + type": 1,
    "Type + of the + meaning": 2
  },
  Heresy: {
    "Burg + ian + type": 3,
    "Random + ism": 3,
    "Random + ian + type": 2,
    "Type + of the + meaning": 1
  }
};

const types: Record<string, Record<string, number>> = {
  Shamanism: { Beliefs: 3, Shamanism: 1, Druidism: 1, Spirits: 1 },
  Animism: { Spirits: 3, Beliefs: 1 },
  Polytheism: { Pantheon: 3, Deities: 2, Gods: 1 },
  "Ancestor Worship": { Beliefs: 1, Forefathers: 2, Ancestors: 2 },
  "Nature Worship": { Beliefs: 3, Druids: 1, Spirits: 1 },
  Totemism: { Beliefs: 2, Totems: 2, Idols: 1 },

  Monotheism: { Religion: 2, Church: 3, Faith: 1, Creed: 1, Commandments: 1 },
  Dualism: { Religion: 3, Faith: 1 },
  Syncretism: { Faith: 2, Religion: 2, Beliefs: 1 },
  Pantheism: { Religion: 1, Faith: 1 },
  "Non-theism": { Beliefs: 3, Spirits: 1 },
  Philosophical: { Philosophy: 3, Doctrine: 2, School: 1, Way: 1 },
  Ethical: { Ethics: 2, Doctrine: 2, Path: 2, Way: 2, Precepts: 1 },
  Deism: { Faith: 2, Religion: 1, Church: 1, Creed: 1 },
  Henotheism: { Faith: 2, Religion: 1, Gods: 1, Pantheon: 1 },

  Cult: { Cult: 4, Sect: 2, Arcanum: 1, Order: 1, Worship: 1, Mysticism: 1 },
  "Dark Cult": {
    Cult: 2,
    Blasphemy: 1,
    Circle: 1,
    Coven: 1,
    Idols: 1,
    Occultism: 1
  },
  Sect: { Sect: 4, Society: 1, Brotherhood: 1, Circle: 1, Way: 1 },

  Heresy: {
    Heresy: 3,
    Sect: 2,
    Apostates: 1,
    Brotherhood: 1,
    Circle: 1,
    Dissent: 1,
    Dissenters: 1,
    Iconoclasm: 1,
    Schism: 1,
    Society: 1
  }
};


const BIOMES = getDefaultBiomes();

class ReligionsModule {
  private w!: World;
  private random!: Random;
  private names!: NamesGenerator;

  private P(probability: number) { return this.random() < probability; }
  private ra<T>(array: readonly T[]): T { return array[Math.floor(this.random() * array.length)]; }
  private rand(min: number, max: number) { return Math.floor(this.random() * (max - min + 1)) + min; }
  private rw(object: Record<string, number>): string {
    const array: string[] = [];
    for (const key in object) for (let i = 0; i < object[key]; i++) array.push(key);
    return array[Math.floor(this.random() * array.length)];
  }

  private expansionism(type: string): number {
    if (type === "Organized") return gauss(this.random, 5, 3, 0.1, 10, 1);
    if (type === "Cult") return gauss(this.random, 0.5, 0.5, 0.1, 5, 1);
    if (type === "Heresy") return gauss(this.random, 1, 0.5, 0.1, 5, 1);
    return 0; // Folk
  }

  /** The culture and the cultures of its ancestry: they share one folk religion */
  private getKinCultures(cultureId: number): Set<number> {
    const { cultures } = this.w.pack;
    const ancestry = cultures[cultureId]?.ancestry?.trim();
    if (!ancestry) return new Set([cultureId]);
    return new Set(cultures.filter((c) => c.i && c.ancestry?.trim() === ancestry).map((c) => c.i));
  }

  generate(w: World, random: Random) {
    this.w = w;
    this.random = random;
    this.names = new NamesGenerator(random);

    const folkReligions = this.generateFolkReligions();
    const organizedReligions = this.generateOrganizedReligions(w.options.religions.limit);

    const namedReligions = this.specifyReligions([...folkReligions, ...organizedReligions]);
    const indexedReligions = this.combineReligions(namedReligions);
    const religionIds = this.expandReligions(indexedReligions);
    const baseReligions = this.defineOrigins(religionIds, indexedReligions);
    const heresies = this.generateHeresies(baseReligions, religionIds);
    const religions = [...baseReligions, ...heresies];
    this.expandHeresies(religions, religionIds, heresies);

    w.pack.religions = religions;
    w.pack.cells.religion = religionIds;

    this.checkCenters();
  }

  private generateFolkReligions(): ReligionBase[] {
    const activeCultures = this.w.pack.cultures.filter((c) => c.i);
    const folkReligions: ReligionBase[] = [];
    const ancestryGroups = new Map<string, typeof activeCultures>();

    for (const culture of activeCultures) {
      const ancestry = culture.ancestry?.trim();
      if (ancestry) {
        const group = ancestryGroups.get(ancestry);
        if (group) group.push(culture);
        else ancestryGroups.set(ancestry, [culture]);
      } else {
        folkReligions.push({ type: "Folk", form: this.rw(forms.Folk), culture: culture.i, center: culture.center! });
      }
    }

    for (const group of ancestryGroups.values()) {
      const primary = group[0];
      folkReligions.push({ type: "Folk", form: this.rw(forms.Folk), culture: primary.i, center: primary.center! });
    }

    return folkReligions;
  }

  private generateOrganizedReligions(desiredReligionNumber: number): ReligionBase[] {
    const { cells, burgs } = this.w.pack;
    const { options } = this.w;
    const requiredReligionsNumber = desiredReligionNumber;
    if (requiredReligionsNumber < 1) return [];

    const candidateCells = getCandidateCells();
    const religionCores = placeReligions();

    const cultsCount = Math.floor((this.rand(1, 4) / 10) * religionCores.length); // 10-40%
    const organizedCount = religionCores.length - cultsCount;

    const getType = (index: number): "Organized" | "Cult" => (index < organizedCount ? "Organized" : "Cult");

    return religionCores.map((cellId, index) => {
      const type = getType(index);
      const form = this.rw(forms[type]);
      const cultureId = cells.culture[cellId];
      return { type, form, culture: cultureId, center: cellId };
    });

    function placeReligions(): number[] {
      const religionCells: number[] = [];
      // min distance between religion inceptions
      const spacing = (options.width + options.height) / 2 / desiredReligionNumber;
      const religionsTree = new PointIndex(spacing);

      for (const cellId of candidateCells) {
        const [x, y] = cells.p[cellId];

        if (!religionsTree.has(x, y, spacing)) {
          religionCells.push(cellId);
          religionsTree.add([x, y]);

          if (religionCells.length === requiredReligionsNumber) return religionCells;
        }
      }

      return religionCells; // fewer than asked: not enough room
    }

    function getCandidateCells(): number[] {
      const validBurgs = burgs.filter((b) => b.i);

      if (validBurgs.length >= requiredReligionsNumber)
        return validBurgs.sort((a, b) => b.population! - a.population!).map((burg) => burg.cell);
      return Array.from(cells.i).filter((i) => cells.s[i] > 2).sort((a, b) => cells.s[b] - cells.s[a]);
    }
  }

  private specifyReligions(newReligions: ReligionBase[]): NamedReligion[] {
    const { cells } = this.w.pack;

    return newReligions.map(({ type, form, culture: cultureId, center }) => {
      const supreme = this.getDeityName(cultureId);
      const deity: string | null = form === "Non-theism" || form === "Animism" ? null : (supreme ?? null);

      const stateId = cells.state[center];

      let [name, expansion] = this.generateReligionName(type, form, supreme!, center);
      if (expansion === "state" && !stateId) expansion = "global";

      const expansionism = this.expansionism(type);

      return { name, type, form, culture: cultureId, center, deity, expansion, expansionism };
    });
  }

  // indexes, conditionally renames, and abbreviates religions
  private combineReligions(namedReligions: NamedReligion[]): Religion[] {
    const indexedReligions: Religion[] = [{ name: "No religion", i: 0 } as Religion];
    const codes: string[] = [];

    for (const nextReligion of namedReligions) {
      const newName = renameOld.call(this, nextReligion);
      const code = abbreviate(newName, codes);
      codes.push(code);
      indexedReligions.push({ ...nextReligion, i: indexedReligions.length, name: newName, code });
    }
    return indexedReligions;

    // prepend 'Old' to names of folk religions which have organized competitors
    function renameOld(this: ReligionsModule, { name, type, culture: cultureId }: NamedReligion): string {
      if (type !== "Folk") return name;

      const matchingCultures = this.getKinCultures(cultureId);

      const haveOrganized = namedReligions.some(
        ({ type, culture, expansion }) => matchingCultures.has(culture) && type === "Organized" && expansion === "culture"
      );
      if (haveOrganized && name.slice(0, 3) !== "Old") return `Old ${name}`;
      return name;
    }
  }

  // finally generate and stores origins trees
  private defineOrigins(religionIds: Uint16Array, indexedReligions: Religion[]): Religion[] {
    const religionOriginsParamsMap: Record<string, { clusterSize: number; maxReligions: number }> = {
      Organized: { clusterSize: 100, maxReligions: 2 },
      Cult: { clusterSize: 50, maxReligions: 3 }
    };

    const religions = [...indexedReligions];

    for (const religion of indexedReligions) {
      const { i, type, culture: cultureId, expansion, center } = religion;
      if (i === 0) {
        religions[i] = { ...religion, origins: null }; // no religion
        continue;
      }
      if (type === "Heresy") continue;
      if (type === "Folk") {
        religions[i] = { ...religion, origins: [0] }; // folk religions originate from its parent culture only
        continue;
      }

      const kin = this.getKinCultures(cultureId);
      const folkReligion = religions.find(({ culture, type }) => type === "Folk" && kin.has(culture));
      const isFolkBased = folkReligion && cultureId && expansion === "culture" && center % 2 === 0; // Azgaar's each(2)
      if (isFolkBased) {
        religions[i] = { ...religion, origins: [folkReligion.i] };
        continue;
      }

      const { clusterSize, maxReligions } = religionOriginsParamsMap[type];
      const fallbackOrigin = folkReligion?.i || 0;
      const origins = this.getReligionsInRadius(this.w.pack.cells.c, center, religionIds, i, clusterSize, maxReligions, fallbackOrigin, religions);
      religions[i] = { ...religion, origins };
    }

    return religions;
  }

  private generateHeresies(religions: Religion[], religionIds: Uint16Array): Religion[] {
    const { cells } = this.w.pack;
    const organizedReligions = religions.filter((religion) => religion.type === "Organized" && (religion.expansionism ?? 0) >= 3);
    if (!organizedReligions.length) return [];

    const organizedIds = new Set(organizedReligions.map((religion) => religion.i));
    const boundaryCells = new Map<number, number[]>();
    for (let cellId = 0; cellId < cells.i.length; cellId++) {
      const religionId = religionIds[cellId];
      if (!organizedIds.has(religionId)) continue;
      if (!cells.c[cellId].some((neighborId) => religionIds[neighborId] !== religionId)) continue;

      const list = boundaryCells.get(religionId) ?? [];
      list.push(cellId);
      boundaryCells.set(religionId, list);
    }

    const occupiedCenters = new Set(religions.map((religion) => religion.center));
    const codes = religions.map((religion) => religion.code!);
    const heresies: Religion[] = [];

    for (const parent of organizedReligions) {
      const candidates = (boundaryCells.get(parent.i) ?? []).filter((cellId) => !occupiedCenters.has(cellId));
      const count = gauss(this.random, 0, 1, 0, 3);

      for (let index = 0; index < count && candidates.length; index++) {
        const candidateIndex = this.rand(0, candidates.length - 1);
        const center = candidates.splice(candidateIndex, 1)[0];
        const heresy = this.createHeresy(parent, center, religions.length + heresies.length, codes);
        occupiedCenters.add(center);
        codes.push(heresy.code!);
        heresies.push(heresy);
      }
    }

    return heresies;
  }

  private createHeresy(parent: Religion, center: number, i: number, codes: string[]): Religion {
    const [name, expansion] = this.generateReligionName("Heresy", "Heresy", parent.deity ?? "", center);

    return {
      i,
      name,
      culture: this.w.pack.cells.culture[center],
      type: "Heresy",
      form: parent.form,
      deity: parent.deity,
      expansion,
      expansionism: this.expansionism("Heresy"),
      center,
      origins: [parent.i],
      code: abbreviate(name, codes)
    };
  }

  private getReligionsInRadius(
    neighbors: number[][],
    center: number,
    religionIds: Uint16Array,
    religionId: number,
    clusterSize: number,
    maxReligions: number,
    fallbackOrigin: number,
    religions: Religion[]
  ): number[] {
    const foundReligions = new Set<number>();
    const queue = [center];
    const checked: Record<number, boolean> = {};

    for (let size = 0; queue.length && size < clusterSize; size++) {
      const cellId = queue.shift()!;
      checked[cellId] = true;

      for (const neibId of neighbors[cellId]) {
        if (checked[neibId]) continue;
        checked[neibId] = true;

        const neibReligion = religionIds[neibId];
        if (neibReligion && neibReligion < religionId && !this.wouldCreateOriginCycle(religionId, neibReligion, religions))
          foundReligions.add(neibReligion);
        if (foundReligions.size >= maxReligions) return [...foundReligions];
        queue.push(neibId);
      }
    }

    if (foundReligions.size) return [...foundReligions];
    return this.wouldCreateOriginCycle(religionId, fallbackOrigin, religions) ? [0] : [fallbackOrigin];
  }

  private wouldCreateOriginCycle(religionId: number, originId: number, religions: Religion[]): boolean {
    const queue = [originId];
    const checked = new Set<number>();

    while (queue.length) {
      const currentId = queue.shift()!;
      if (currentId === religionId) return true;
      if (!currentId || checked.has(currentId)) continue;

      checked.add(currentId);
      queue.push(...(religions[currentId]?.origins ?? []).filter((origin): origin is number => origin !== null));
    }

    return false;
  }

  /** cost grows with the cells a path crosses: the reach is the same share of the map at any cells density */
  private getMaxExpansionCost(): number {
    const density = Math.sqrt(10000 / this.w.options.points);
    return (this.w.pack.cells.i.length / 20) * density * this.w.options.cultures.growthRate;
  }

  // growth algorithm to assign cells to religions
  private expandReligions(religions: Religion[]): Uint16Array {
    const { cells } = this.w.pack;
    const religionIds = this.spreadFolkReligions(religions);

    const queue = new PriorityQueue<{ e: number; p: number; r: number; s: number }>();
    const cost: number[] = [];

    // limit cost for organized religions growth
    const maxExpansionCost = this.getMaxExpansionCost();

    religions
      .filter((r) => r.i && r.type !== "Folk" && r.type !== "Heresy")
      .forEach((r) => {
        religionIds[r.center] = r.i;
        queue.push({ e: r.center, p: 0, r: r.i, s: cells.state[r.center] }, 0);
        cost[r.center] = 1;
      });

    const religionsMap = new Map(religions.map((r) => [r.i, r]));

    while (queue.length) {
      const { e: cellId, p, r, s: state } = queue.pop();
      const religion = religionsMap.get(r)!;
      const { culture, expansion, expansionism } = religion;

      cells.c[cellId].forEach((nextCell) => {
        if (expansion === "culture" && culture !== cells.culture[nextCell]) return;
        if (expansion === "state" && state !== cells.state[nextCell]) return;

        const cultureCost = culture !== cells.culture[nextCell] ? 10 : 0;
        const stateCost = state !== cells.state[nextCell] ? 10 : 0;
        const passageCost = this.getPassageCost(cellId, nextCell);

        const cellCost = cultureCost + stateCost + passageCost;
        const totalCost = p + 10 + cellCost / Math.max(expansionism, 0.1);
        if (totalCost > maxExpansionCost) return;

        if (!cost[nextCell] || totalCost < cost[nextCell]) {
          if (cells.culture[nextCell]) religionIds[nextCell] = r; // assign religion to cell
          cost[nextCell] = totalCost;

          queue.push({ e: nextCell, p: totalCost, r, s: state }, totalCost);
        }
      });
    }

    return religionIds;
  }

  private expandHeresies(religions: Religion[], religionIds: Uint16Array, heresies: Religion[]): void {
    if (!heresies.length) return;

    const { cells } = this.w.pack;
    const queue = new PriorityQueue<{ e: number; p: number; r: number; b: number }>();
    const cost: number[] = [];
    const maxExpansionCost = this.getMaxExpansionCost();
    const religionsMap = new Map(religions.map((religion) => [religion.i, religion]));

    for (const heresy of heresies) {
      const baseReligionId = heresy.origins?.[0];
      if (!baseReligionId || religionsMap.get(baseReligionId)?.type !== "Organized") continue;

      religionIds[heresy.center] = heresy.i;
      queue.push({ e: heresy.center, p: 0, r: heresy.i, b: baseReligionId }, 0);
      cost[heresy.center] = 1;
    }

    while (queue.length) {
      const { e: cellId, p, r, b: baseReligionId } = queue.pop();
      const religion = religionsMap.get(r)!;

      for (const nextCell of cells.c[cellId]) {
        const religionCost = religionIds[nextCell] === baseReligionId ? 0 : 2000;
        const passageCost = this.getPassageCost(cellId, nextCell);
        const totalCost = p + 10 + (religionCost + passageCost) / Math.max(religion.expansionism, 0.1);
        if (totalCost > maxExpansionCost) continue;

        if (!cost[nextCell] || totalCost < cost[nextCell]) {
          if (cells.culture[nextCell]) religionIds[nextCell] = r;
          cost[nextCell] = totalCost;
          queue.push({ e: nextCell, p: totalCost, r, b: baseReligionId }, totalCost);
        }
      }
    }
  }

  private getPassageCost(cellId: number, nextCellId: number): number {
    const { cells } = this.w.pack;
    const route = Routes.getRoute(cellId, nextCellId);
    if (cells.h[cellId] < 20) return route ? 50 : 500;

    const biomePassageCost = BIOMES[cells.biome[nextCellId]].cost;
    if (!route) return biomePassageCost;
    return route.group === "roads" ? 1 : biomePassageCost / 3;
  }

  // folk religions initially get all cells of their culture
  private spreadFolkReligions(religions: Religion[]): Uint16Array {
    const { cells, cultures } = this.w.pack;
    const religionIds = new Uint16Array(cells.i.length);

    const folkReligions = religions.filter((religion) => religion.type === "Folk");
    const cultureToReligionMap = new Map<number, number>();

    for (const religion of folkReligions) cultureToReligionMap.set(religion.culture, religion.i);
    for (const religion of folkReligions) {
      const ancestry = cultures[religion.culture]?.ancestry?.trim();
      if (!ancestry) continue;
      for (const culture of cultures) {
        if (culture.i && culture.ancestry?.trim() === ancestry && !cultureToReligionMap.has(culture.i)) {
          cultureToReligionMap.set(culture.i, religion.i);
        }
      }
    }

    for (let cellId = 0; cellId < cells.i.length; cellId++) religionIds[cellId] = cultureToReligionMap.get(cells.culture[cellId]) || 0;

    return religionIds;
  }

  private checkCenters() {
    const { cells, religions, cultures } = this.w.pack;
    religions.forEach((r) => {
      if (!r.i) return;
      // move religion center if it's not within religion area after expansion
      if (cells.religion[r.center] === r.i) return; // in area
      const firstCell = Array.from(cells.i).find((i) => cells.religion[i] === r.i);
      const cultureHome = cultures[r.culture]?.center;
      if (firstCell !== undefined) r.center = firstCell; // move center, otherwise it's an extinct religion
      else if (r.type === "Folk" && cultureHome) r.center = cultureHome; // reset extinct culture centers
    });
  }

  /** A god's name in a culture's tongue and what the god is: "Mahar, The Golden Hawk" */
  getDeityName(culture: number): string {
    const meaning = this.generateMeaning();
    return `${this.getPerson(culture)}, The ${meaning}`;
  }

  // a person of a culture: a short name off its base, Azgaar's fallback for a base without personal names
  private getPerson(culture: number): string {
    const base = this.w.pack.cultures[culture]?.base ?? "english";
    return this.names.getBase(base, 3, 6, true);
  }

  private generateReligionName(variety: string, form: string, deity: string, center: number): [string, string] {
    const { cells, cultures, burgs, states } = this.w.pack;

    const random = () => this.getPerson(cells.culture[center]);
    const type = this.rw(types[form]);
    const supreme = deity.split(/[ ,]+/)[0];
    const cultureObj = cultures[cells.culture[center]];
    const ancestry = cultureObj?.ancestry?.trim();
    const culture = (variety === "Folk" && ancestry) || cultureObj?.name;

    const place = (adj?: boolean): string => {
      const burgId = cells.burg[center];
      const stateId = cells.state[center];

      const base = burgId ? Toponyms.nameOf(this.w, burgs[burgId]) : stateId ? states[stateId].name : random(); // most burgs have no name yet
      const name = trimVowels(base.split(/[ ,]+/)[0]).replace(/-$/, ""); // Cheshmeh-ye leaves Cheshmeh
      return adj ? getAdjective(name) : name;
    };

    const m = this.rw(namingMethods[form] || namingMethods[variety]);
    if (variety === "Folk" && ancestry) {
      if (m === "Culture + ism") return [`${trimVowels(ancestry)}ism`, "culture"];
      return [`${ancestry} ${type}`, "culture"];
    }
    if (m === "Random + type") return [`${random()} ${type}`, "global"];
    if (m === "Random + ism") return [`${trimVowels(random())}ism`, "global"];
    if (m === "Supreme + ism" && deity) return [`${trimVowels(supreme)}ism`, "global"];
    if (m === "Faith of + Supreme" && deity) return [`${this.ra(["Faith", "Way", "Path", "Word", "Witnesses"])} of ${supreme}`, "global"];
    if (m === "Place + ism") return [`${place()}ism`, "state"];
    if (m === "Culture + ism") return [`${trimVowels(culture!)}ism`, "culture"];
    if (m === "Place + ian + type") return [`${place(true)} ${type}`, "state"];
    if (m === "Culture + type") return [`${culture} ${type}`, "culture"];
    if (m === "Burg + ian + type") return [`${place(true)} ${type}`, "global"];
    if (m === "Random + ian + type") return [`${getAdjective(random())} ${type}`, "global"];
    if (m === "Type + of the + meaning") return [`${type} of the ${this.generateMeaning()}`, "global"];
    return [`${trimVowels(random())}ism`, "global"]; // else
  }

  private generateMeaning(): string {
    const ra = <T>(a: readonly T[]) => this.ra(a);
    const a = ra(approaches); // select generation approach
    if (a === "Number") return ra(base.number);
    if (a === "Being") return ra(base.being);
    if (a === "Adjective") return ra(base.adjective);
    if (a === "Color + Animal") return `${ra(base.color)} ${ra(base.animal)}`;
    if (a === "Adjective + Animal") return `${ra(base.adjective)} ${ra(base.animal)}`;
    if (a === "Adjective + Being") return `${ra(base.adjective)} ${ra(base.being)}`;
    if (a === "Adjective + Genitive") return `${ra(base.adjective)} ${ra(base.genitive)}`;
    if (a === "Color + Being") return `${ra(base.color)} ${ra(base.being)}`;
    if (a === "Color + Genitive") return `${ra(base.color)} ${ra(base.genitive)}`;
    if (a === "Being + of + Genitive") return `${ra(base.being)} of ${ra(base.genitive)}`;
    if (a === "Being + of the + Genitive") return `${ra(base.being)} of the ${ra(base.theGenitive)}`;
    if (a === "Animal + of + Genitive") return `${ra(base.animal)} of ${ra(base.genitive)}`;
    if (a === "Adjective + Being + of + Genitive") return `${ra(base.adjective)} ${ra(base.being)} of ${ra(base.genitive)}`;
    if (a === "Adjective + Animal + of + Genitive") return `${ra(base.adjective)} ${ra(base.animal)} of ${ra(base.genitive)}`;
    return ra(base.being);
  }
}

export const Religions = new ReligionsModule();
