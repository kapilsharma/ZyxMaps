// Adapted from Azgaar's Fantasy Map Generator: src/model/society/cultures-generator.ts, `getDefault`, and
// src/data/culture-sets.ts (MIT; notice in THIRD-PARTY-NOTICES.md). The culture sets a world's cultures are drawn
// from, each culture with the name base it speaks in and how it rates a cell as its homeland.
// Changes (ADR 0009, issue #5): `pack`, `grid` and Math.random come from the World and random function passed
// in; the random set draws from the bases shipped (./names.ts). Not shipped, so replaced (decided in review of #5):
// the bases quenya and sindarin by sylvan, dwarven by northern, orc by goblin, dovahzul by serpents, dothraki by
// mongolian and valyrian by aurelic (sylvan, northern and aurelic are Zyx Maps' own lists); and the culture names
// that come from other authors' worlds: Quenian is Aelvar, Eldar Sylvaine, Khazadur Stonvar, Durinn Dunmar, Uruk
// Grakhul, Ugluk Ogrund, Anor Aster, Rohand Rodmark, Dulandir Tarkhai, Valyr Velmir, Khalasar Kharvan, Aj'Snaga
// Aj'Sseth. Kept as data, unused for now: development, ancestry and shield.
import type { Random } from "../random.ts";
import type { World } from "./context.ts";
import { ra } from "./corpora.ts";
import { ALL_BASES } from "./names.ts";
import { P } from "./utils.ts";

/** The named culture sets: how many cultures each holds and how often it is rolled */
export const CULTURE_SETS: Record<string, { name: string; max: number; probability: number }> = {
  world: { name: "All-world", max: 32, probability: 10 },
  european: { name: "European", max: 21, probability: 10 },
  oriental: { name: "Oriental", max: 21, probability: 2 },
  english: { name: "English", max: 10, probability: 5 },
  antique: { name: "Antique", max: 10, probability: 3 },
  highFantasy: { name: "High Fantasy", max: 21, probability: 11 },
  darkFantasy: { name: "Dark Fantasy", max: 18, probability: 3 },
  random: { name: "Random", max: 100, probability: 1 }
};

export interface DefaultCulture {
  name: string;
  base: string;
  odd: number;
  sort?: (i: number) => number;
  development?: number;
  ancestry?: string;
  shield: string;
}

/** The cultures of a set; `count` is used by the random set only */
export function getDefault(w: World, random: Random, set: string, count = 0): DefaultCulture[] {
  // sorting functions; they read the map only when called
  const { pack, grid } = w;
  const cells = pack.cells,
    s = cells.s,
    t = cells.t,
    h = cells.h;
  let sMax = 0;
  const n = (cell: number) => {
    if (!sMax) for (let i = 0; i < s.length; i++) if (s[i] > sMax) sMax = s[i];
    return Math.ceil((s[cell] / sMax) * 3);
  }; // normalized cell score
  const td = (cell: number, goal: number) => {
    const d = Math.abs(grid.cells.temp[cells.g[cell]] - goal);
    return d ? d + 1 : 1;
  }; // temperature difference fee
  const bd = (cell: number, biomes: number[], fee = 4) => (biomes.includes(cells.biome[cell]) ? 1 : fee); // biome difference fee
  const sf = (cell: number, fee = 4) =>
    cells.haven[cell] && pack.features[cells.f[cells.haven[cell]]].type !== "lake" ? 1 : fee; // not on sea coast fee

  if (set === "european") {
    return [
      {
        name: "Shwazen",
        development: 36,
        base: "german",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 10) / bd(i, [6, 8]),
        shield: "swiss"
      },
      {
        name: "Angshire",
        development: 36,
        base: "english",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 10) / sf(i),
        shield: "wedged"
      },
      {
        name: "Luari",
        development: 40,
        base: "french",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 12) / bd(i, [6, 8]),
        shield: "french"
      },
      {
        name: "Tallian",
        development: 42,
        base: "italian",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 15),
        shield: "horsehead"
      },
      {
        name: "Astellian",
        development: 36,
        base: "castillian",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 16),
        shield: "spanish"
      },
      {
        name: "Rucian",
        development: 32,
        base: "ruthenian",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 6)) * t[i],
        shield: "polish"
      },
      {
        name: "Norse",
        development: 30,
        base: "nordic",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 5),
        shield: "heater"
      },
      {
        name: "Elladan",
        development: 36,
        base: "greek",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 18)) * h[i],
        shield: "boeotian"
      },
      {
        name: "Romian",
        development: 36,
        base: "roman",
        odd: 0.2,
        sort: (i: number) => n(i) / td(i, 15) / t[i],
        shield: "roman"
      },
      {
        name: "Soumi",
        development: 28,
        base: "finnic",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 5) / bd(i, [9])) * t[i],
        shield: "pavise"
      },
      {
        name: "Portuzian",
        development: 36,
        base: "portuguese",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 17) / sf(i),
        shield: "renaissance"
      },
      {
        name: "Vengrian",
        development: 33,
        base: "hungarian",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 11) / bd(i, [4])) * t[i],
        shield: "horsehead2"
      },
      {
        name: "Turchian",
        development: 35,
        base: "turkish",
        odd: 0.05,
        sort: (i: number) => n(i) / td(i, 14),
        shield: "round"
      },
      {
        name: "Euskati",
        development: 30,
        base: "basque",
        odd: 0.05,
        sort: (i: number) => (n(i) / td(i, 15)) * h[i],
        shield: "oldFrench"
      },
      {
        name: "Keltan",
        development: 30,
        base: "welsh",
        odd: 0.05,
        sort: (i: number) => (n(i) / td(i, 11) / bd(i, [6, 8])) * t[i],
        shield: "oval"
      },
      {
        name: "Polan",
        development: 32,
        base: "polish",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 8) / bd(i, [6]),
        shield: "polish"
      },
      {
        name: "Gaelan",
        development: 26,
        base: "gaelic",
        odd: 0.3,
        sort: (i: number) => n(i) / td(i, 9) / bd(i, [6, 8]) / sf(i),
        shield: "oval"
      },
      {
        name: "Litvan",
        development: 30,
        base: "lithuanian",
        odd: 0.5,
        sort: (i: number) => (n(i) / td(i, 7) / bd(i, [6, 9])) * t[i],
        shield: "pavise"
      },
      {
        name: "Batavan",
        development: 38,
        base: "dutch",
        odd: 0.6,
        sort: (i: number) => n(i) / td(i, 10) / sf(i),
        shield: "renaissance"
      },
      {
        name: "Vlahian",
        development: 30,
        base: "romanian",
        odd: 0.5,
        sort: (i: number) => (n(i) / td(i, 10) / bd(i, [4, 6])) * h[i],
        shield: "wedged"
      },
      {
        name: "Raskan",
        development: 31,
        base: "serbian",
        odd: 0.6,
        sort: (i: number) => (n(i) / td(i, 12)) * h[i],
        shield: "round"
      }
    ];
  }

  if (set === "oriental") {
    return [
      {
        name: "Koryo",
        development: 36,
        base: "korean",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 12) / t[i],
        shield: "round"
      },
      {
        name: "Hantzu",
        development: 42,
        base: "chinese",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 13),
        shield: "banner"
      },
      {
        name: "Yamoto",
        development: 35,
        base: "japanese",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 15) / t[i],
        shield: "round"
      },
      {
        name: "Turchian",
        development: 35,
        base: "turkish",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 12),
        shield: "round"
      },
      {
        name: "Amazi",
        development: 28,
        base: "amazigh",
        odd: 0.2,
        sort: (i: number) => (n(i) / td(i, 19) / bd(i, [1, 2, 3], 7)) * t[i],
        shield: "oval"
      },
      {
        name: "Eurabic",
        development: 40,
        base: "arabic",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 26) / bd(i, [1, 2], 7)) * t[i],
        shield: "oval"
      },
      {
        name: "Efratic",
        development: 35,
        base: "mesopotamian",
        odd: 0.1,
        sort: (i: number) => (n(i) / td(i, 22)) * t[i],
        shield: "round"
      },
      {
        name: "Tehrani",
        development: 38,
        base: "iranian",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 18)) * h[i],
        shield: "round"
      },
      {
        name: "Maui",
        development: 12,
        base: "hawaiian",
        odd: 0.2,
        sort: (i: number) => n(i) / td(i, 24) / sf(i) / t[i],
        shield: "vesicaPiscis"
      },
      {
        name: "Carnatic",
        development: 33,
        base: "karnataka",
        odd: 0.5,
        sort: (i: number) => n(i) / td(i, 26),
        shield: "round"
      },
      {
        name: "Vietic",
        development: 32,
        base: "vietnamese",
        odd: 0.8,
        sort: (i: number) => n(i) / td(i, 25) / bd(i, [7], 7) / t[i],
        shield: "banner"
      },
      {
        name: "Guantzu",
        development: 38,
        base: "cantonese",
        odd: 0.5,
        sort: (i: number) => n(i) / td(i, 17),
        shield: "banner"
      },
      {
        name: "Ulus",
        development: 26,
        base: "mongolian",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 5) / bd(i, [2, 4, 10], 7)) * t[i],
        shield: "banner"
      },
      {
        name: "Bharati",
        development: 36,
        base: "hindustani",
        odd: 0.8,
        sort: (i: number) => n(i) / td(i, 24) / bd(i, [3, 4, 5]),
        shield: "round"
      },
      {
        name: "Siyam",
        development: 32,
        base: "thai",
        odd: 0.5,
        sort: (i: number) => n(i) / td(i, 26) / bd(i, [5, 7]),
        shield: "vesicaPiscis"
      },
      {
        name: "Malakka",
        development: 33,
        base: "malay",
        odd: 0.5,
        sort: (i: number) => n(i) / td(i, 26) / bd(i, [5, 7]) / sf(i),
        shield: "oval"
      },
      {
        name: "Tibalaya",
        development: 28,
        base: "tibetan",
        odd: 0.3,
        sort: (i: number) => h[i] / td(i, 2) / bd(i, [2, 4, 10]),
        shield: "banner"
      },
      {
        name: "Angkora",
        development: 30,
        base: "khmer",
        odd: 0.4,
        sort: (i: number) => n(i) / td(i, 27) / bd(i, [5, 7, 12]),
        shield: "vesicaPiscis"
      },
      {
        name: "Tagaluz",
        development: 26,
        base: "tagalog",
        odd: 0.4,
        sort: (i: number) => n(i) / td(i, 27) / bd(i, [5, 7]) / sf(i),
        shield: "oval"
      },
      {
        name: "Turhan",
        development: 24,
        base: "turkic",
        odd: 0.6,
        sort: (i: number) => n(i) / td(i, 9) / bd(i, [2, 4]),
        shield: "banner"
      },
      {
        name: "Ararati",
        development: 32,
        base: "armenian",
        odd: 0.3,
        sort: (i: number) => (n(i) / td(i, 12)) * h[i],
        shield: "round"
      }
    ];
  }

  if (set === "english") {
    const name = ""; // given by `defineNames`
    return [
      { name, development: 36, base: "english", odd: 1, shield: "heater" },
      { name, development: 36, base: "english", odd: 1, shield: "wedged" },
      { name, development: 36, base: "english", odd: 1, shield: "swiss" },
      { name, development: 36, base: "english", odd: 1, shield: "oldFrench" },
      { name, development: 36, base: "english", odd: 1, shield: "swiss" },
      { name, development: 36, base: "english", odd: 1, shield: "spanish" },
      { name, development: 36, base: "english", odd: 1, shield: "hessen" },
      { name, development: 36, base: "english", odd: 1, shield: "fantasy5" },
      { name, development: 36, base: "english", odd: 1, shield: "fantasy4" },
      { name, development: 36, base: "english", odd: 1, shield: "fantasy1" }
    ];
  }

  if (set === "antique") {
    return [
      {
        name: "Roman",
        development: 24,
        base: "roman",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 14) / t[i],
        shield: "roman"
      }, // Roman
      {
        name: "Roman",
        development: 24,
        base: "roman",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 15) / sf(i),
        shield: "roman"
      }, // Roman
      {
        name: "Roman",
        development: 24,
        base: "roman",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 16) / sf(i),
        shield: "roman"
      }, // Roman
      {
        name: "Roman",
        development: 24,
        base: "roman",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 17) / t[i],
        shield: "roman"
      }, // Roman
      {
        name: "Hellenic",
        development: 23,
        base: "greek",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 18) / sf(i)) * h[i],
        shield: "boeotian"
      }, // Greek
      {
        name: "Hellenic",
        development: 23,
        base: "greek",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 19) / sf(i)) * h[i],
        shield: "boeotian"
      }, // Greek
      {
        name: "Macedonian",
        development: 21,
        base: "greek",
        odd: 0.5,
        sort: (i: number) => (n(i) / td(i, 12)) * h[i],
        shield: "round"
      }, // Greek
      {
        name: "Celtic",
        development: 18,
        base: "gaulish",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 11) ** 0.5 / bd(i, [6, 8]),
        shield: "round"
      },
      {
        name: "Germanic",
        development: 16,
        base: "gothic",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 10) ** 0.5 / bd(i, [6, 8]),
        shield: "round"
      },
      {
        name: "Persian",
        development: 21,
        base: "iranian",
        odd: 0.8,
        sort: (i: number) => (n(i) / td(i, 18)) * h[i],
        shield: "oval"
      }, // Iranian
      {
        name: "Scythian",
        development: 15,
        base: "iranian",
        odd: 0.5,
        sort: (i: number) => n(i) / td(i, 11) ** 0.5 / bd(i, [4]),
        shield: "round"
      }, // Iranian
      {
        name: "Cantabrian",
        development: 16,
        base: "basque",
        odd: 0.5,
        sort: (i: number) => (n(i) / td(i, 16)) * h[i],
        shield: "oval"
      }, // Basque
      {
        name: "Estian",
        development: 12,
        base: "finnic",
        odd: 0.2,
        sort: (i: number) => (n(i) / td(i, 5)) * t[i],
        shield: "pavise"
      }, // Finnic
      {
        name: "Carthaginian",
        development: 21,
        base: "phoenician",
        odd: 0.3,
        sort: (i: number) => n(i) / td(i, 20) / sf(i),
        shield: "oval"
      }, // Phoenician
      {
        name: "Hebrew",
        development: 19,
        base: "levantine",
        odd: 0.2,
        sort: (i: number) => (n(i) / td(i, 19)) * sf(i),
        shield: "oval"
      }, // Levantine
      {
        name: "Mesopotamian",
        development: 19,
        base: "mesopotamian",
        odd: 0.2,
        sort: (i: number) => n(i) / td(i, 22) / bd(i, [1, 2, 3]),
        shield: "oval"
      }, // Mesopotamian
      {
        name: "Egyptian",
        development: 23,
        base: "egyptian",
        odd: 0.5,
        sort: (i: number) => n(i) / td(i, 24) / bd(i, [1, 2, 3]),
        shield: "oval"
      },
      {
        name: "Colchian",
        development: 20,
        base: "georgian",
        odd: 0.3,
        sort: (i: number) => (n(i) / td(i, 13)) * h[i],
        shield: "round"
      },
      {
        name: "Vedic",
        development: 24,
        base: "sanskrit",
        odd: 0.3,
        sort: (i: number) => n(i) / td(i, 26) / bd(i, [3, 5]),
        shield: "vesicaPiscis"
      }
    ];
  }

  if (set === "highFantasy") {
    return [
      {
        name: "Aelvar",
        development: 44,
        ancestry: "Elfish",
        base: "sylvan",
        odd: 1,
        sort: (i: number) => (n(i) / bd(i, [6, 7, 8, 9], 10)) * t[i],
        shield: "gondor"
      },
      {
        name: "Sylvaine",
        development: 46,
        ancestry: "Elfish",
        base: "sylvan",
        odd: 1,
        sort: (i: number) => (n(i) / bd(i, [6, 7, 8, 9], 10)) * t[i],
        shield: "noldor"
      },
      {
        name: "Trow",
        development: 36,
        ancestry: "Dark Elfish",
        base: "dark-elven",
        odd: 0.9,
        sort: (i: number) => (n(i) / bd(i, [7, 8, 9, 12], 10)) * t[i],
        shield: "hessen"
      },
      {
        name: "Lothian",
        development: 36,
        ancestry: "Dark Elfish",
        base: "dark-elven",
        odd: 0.3,
        sort: (i: number) => (n(i) / bd(i, [7, 8, 9, 12], 10)) * t[i],
        shield: "wedged"
      },
      {
        name: "Dunirr",
        development: 50,
        ancestry: "Dwarven",
        base: "northern",
        odd: 1,
        sort: (i: number) => n(i) + h[i],
        shield: "ironHills"
      },
      {
        name: "Stonvar",
        development: 53,
        ancestry: "Dwarven",
        base: "northern",
        odd: 1,
        sort: (i: number) => n(i) + h[i],
        shield: "erebor"
      },
      {
        name: "Kobold",
        development: 18,
        ancestry: "Goblin",
        base: "goblin",
        odd: 1,
        sort: (i: number) => t[i] - s[i],
        shield: "moriaOrc"
      },
      {
        name: "Grakhul",
        development: 18,
        ancestry: "Orkish",
        base: "goblin",
        odd: 1,
        sort: (i: number) => h[i] * t[i],
        shield: "urukHai"
      },
      {
        name: "Ogrund",
        development: 15,
        ancestry: "Orkish",
        base: "goblin",
        odd: 0.5,
        sort: (i: number) => (h[i] * t[i]) / bd(i, [1, 2, 10, 11]),
        shield: "moriaOrc"
      },
      {
        name: "Yotunn",
        development: 8,
        ancestry: "Giants",
        base: "giant",
        odd: 0.7,
        sort: (i: number) => td(i, -10),
        shield: "pavise"
      },
      {
        name: "Rake",
        development: 28,
        ancestry: "Drakonic",
        base: "serpents",
        odd: 0.7,
        sort: (i: number) => -s[i],
        shield: "fantasy2"
      },
      {
        name: "Arago",
        development: 12,
        ancestry: "Arachnid",
        base: "arachnid",
        odd: 0.7,
        sort: (i: number) => t[i] - s[i],
        shield: "horsehead2"
      },
      {
        name: "Aj'Sseth",
        development: 22,
        ancestry: "Serpents",
        base: "serpents",
        odd: 0.7,
        sort: (i: number) => n(i) / bd(i, [12], 10),
        shield: "fantasy1"
      },
      {
        name: "Seraphel",
        development: 48,
        ancestry: "Angelic",
        base: "celestial",
        odd: 0.2,
        sort: (i: number) => (n(i) * h[i]) / td(i, 8),
        shield: "renaissance"
      },
      {
        name: "Cottan",
        development: 34,
        ancestry: "Halfling",
        base: "halfling",
        odd: 0.9,
        sort: (i: number) => n(i) / td(i, 13) / bd(i, [4, 6], 10),
        shield: "oldFrench"
      },
      {
        name: "Gnomkin",
        development: 44,
        ancestry: "Gnomish",
        base: "gnome",
        odd: 0.7,
        sort: (i: number) => (n(i) * h[i]) / td(i, 11) / bd(i, [6, 8, 9], 5),
        shield: "renaissance"
      },
      {
        name: "Aster",
        development: 36,
        ancestry: "Human",
        base: "human-generic",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 10),
        shield: "fantasy5"
      },
      {
        name: "Dail",
        development: 32,
        ancestry: "Human",
        base: "human-generic",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 13),
        shield: "roman"
      },
      {
        name: "Rodmark",
        development: 30,
        ancestry: "Human",
        base: "gothic",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 16),
        shield: "round"
      },
      {
        name: "Tarkhai",
        development: 34,
        ancestry: "Human",
        base: "mongolian",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 5) / bd(i, [2, 4, 10], 7)) * t[i],
        shield: "easterling"
      },
      {
        name: "Velmir",
        development: 46,
        ancestry: "Human",
        base: "aurelic",
        odd: 1,
        sort: (i: number) => (n(i) / td(i, 18)) * t[i],
        shield: "fantasy3"
      }
    ];
  }

  if (set === "darkFantasy") {
    return [
      {
        name: "Angshire",
        development: 36,
        base: "english",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 10) / sf(i),
        shield: "heater"
      },
      {
        name: "Enlandic",
        development: 35,
        base: "english",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 12),
        shield: "heater"
      },
      {
        name: "Westen",
        development: 35,
        base: "english",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 10),
        shield: "heater"
      },
      {
        name: "Nortumbic",
        development: 33,
        base: "english",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 7),
        shield: "heater"
      },
      {
        name: "Mercian",
        development: 35,
        base: "english",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 9),
        shield: "heater"
      },
      {
        name: "Kentian",
        development: 35,
        base: "english",
        odd: 1,
        sort: (i: number) => n(i) / td(i, 12),
        shield: "heater"
      },
      {
        name: "Norse",
        development: 30,
        base: "nordic",
        odd: 0.7,
        sort: (i: number) => n(i) / td(i, 5) / sf(i),
        shield: "oldFrench"
      },
      {
        name: "Schwarzen",
        development: 36,
        base: "german",
        odd: 0.3,
        sort: (i: number) => n(i) / td(i, 10) / bd(i, [6, 8]),
        shield: "gonfalon"
      },
      {
        name: "Luarian",
        development: 40,
        base: "french",
        odd: 0.3,
        sort: (i: number) => n(i) / td(i, 12) / bd(i, [6, 8]),
        shield: "oldFrench"
      },
      {
        name: "Hetallian",
        development: 42,
        base: "italian",
        odd: 0.3,
        sort: (i: number) => n(i) / td(i, 15),
        shield: "oval"
      },
      {
        name: "Astellian",
        development: 36,
        base: "castillian",
        odd: 0.3,
        sort: (i: number) => n(i) / td(i, 16),
        shield: "spanish"
      },
      // rare real-world exotic
      {
        name: "Kiswaili",
        development: 28,
        base: "swahili",
        odd: 0.05,
        sort: (i: number) => n(i) / td(i, 29) / bd(i, [1, 3, 5, 7]),
        shield: "vesicaPiscis"
      },
      {
        name: "Yoruba",
        development: 27,
        base: "nigerian",
        odd: 0.05,
        sort: (i: number) => n(i) / td(i, 15) / bd(i, [5, 7]),
        shield: "vesicaPiscis"
      },
      {
        name: "Koryo",
        development: 36,
        base: "korean",
        odd: 0.05,
        sort: (i: number) => n(i) / td(i, 12) / t[i],
        shield: "round"
      },
      {
        name: "Hantzu",
        development: 42,
        base: "chinese",
        odd: 0.05,
        sort: (i: number) => n(i) / td(i, 13),
        shield: "banner"
      },
      {
        name: "Yamoto",
        development: 35,
        base: "japanese",
        odd: 0.05,
        sort: (i: number) => n(i) / td(i, 15) / t[i],
        shield: "round"
      },
      {
        name: "Guantzu",
        development: 38,
        base: "cantonese",
        odd: 0.05,
        sort: (i: number) => n(i) / td(i, 17),
        shield: "banner"
      },
      {
        name: "Kharvan",
        development: 26,
        ancestry: "Human",
        base: "mongolian",
        odd: 0.3,
        sort: (i: number) => (n(i) / td(i, 5) / bd(i, [2, 4, 10], 7)) * t[i],
        shield: "banner"
      },
      {
        name: "Turan",
        development: 30,
        base: "turkish",
        odd: 0.05,
        sort: (i: number) => n(i) / td(i, 12),
        shield: "round"
      },
      {
        name: "Amazi",
        development: 28,
        base: "amazigh",
        odd: 0.05,
        sort: (i: number) => (n(i) / td(i, 19) / bd(i, [1, 2, 3], 7)) * t[i],
        shield: "round"
      },
      {
        name: "Eurabic",
        development: 40,
        base: "arabic",
        odd: 0.05,
        sort: (i: number) => (n(i) / td(i, 26) / bd(i, [1, 2], 7)) * t[i],
        shield: "round"
      },
      {
        name: "Rucian",
        development: 32,
        base: "ruthenian",
        odd: 0.05,
        sort: (i: number) => (n(i) / td(i, 6)) * t[i],
        shield: "round"
      },
      {
        name: "Keltan",
        development: 30,
        base: "welsh",
        odd: 0.1,
        sort: (i: number) => n(i) / td(i, 11) ** 0.5 / bd(i, [6, 8]),
        shield: "vesicaPiscis"
      },
      {
        name: "Elladan",
        development: 36,
        base: "greek",
        odd: 0.2,
        sort: (i: number) => (n(i) / td(i, 18) / sf(i)) * h[i],
        shield: "boeotian"
      },
      {
        name: "Romian",
        development: 36,
        base: "roman",
        odd: 0.2,
        sort: (i: number) => n(i) / td(i, 14) / t[i],
        shield: "roman"
      },
      {
        name: "Velmir",
        development: 46,
        ancestry: "Human",
        base: "aurelic",
        odd: 0.3,
        sort: (i: number) => (n(i) / td(i, 18)) * t[i],
        shield: "fantasy3"
      },
      // fantasy races
      {
        name: "Sylvaine",
        development: 46,
        ancestry: "Elfish",
        base: "sylvan",
        odd: 0.5,
        sort: (i: number) => (n(i) / bd(i, [6, 7, 8, 9], 10)) * t[i],
        shield: "fantasy5"
      }, // Elves
      {
        name: "Trow",
        development: 36,
        ancestry: "Dark Elfish",
        base: "dark-elven",
        odd: 0.8,
        sort: (i: number) => (n(i) / bd(i, [7, 8, 9, 12], 10)) * t[i],
        shield: "hessen"
      }, // Dark Elves
      {
        name: "Dunmar",
        development: 53,
        ancestry: "Dwarven",
        base: "northern",
        odd: 0.8,
        sort: (i: number) => n(i) + h[i],
        shield: "erebor"
      }, // Dwarven
      {
        name: "Kobblin",
        development: 18,
        ancestry: "Goblin",
        base: "goblin",
        odd: 0.8,
        sort: (i: number) => t[i] - s[i],
        shield: "moriaOrc"
      }, // Goblin
      {
        name: "Grakhul",
        development: 18,
        ancestry: "Orkish",
        base: "goblin",
        odd: 0.8,
        sort: (i: number) => (h[i] * t[i]) / bd(i, [1, 2, 10, 11]),
        shield: "urukHai"
      }, // Orc
      {
        name: "Yotunn",
        development: 8,
        ancestry: "Giants",
        base: "giant",
        odd: 0.8,
        sort: (i: number) => td(i, -10),
        shield: "pavise"
      }, // Giant
      {
        name: "Drake",
        development: 28,
        ancestry: "Drakonic",
        base: "serpents",
        odd: 0.9,
        sort: (i: number) => -s[i],
        shield: "fantasy2"
      }, // Draconic
      {
        name: "Rakhnid",
        development: 12,
        ancestry: "Arachnid",
        base: "arachnid",
        odd: 0.9,
        sort: (i: number) => t[i] - s[i],
        shield: "horsehead2"
      }, // Arachnid
      {
        name: "Aj'Sseth",
        development: 22,
        ancestry: "Serpents",
        base: "serpents",
        odd: 0.9,
        sort: (i: number) => n(i) / bd(i, [12], 10),
        shield: "fantasy1"
      }, // Serpents
      {
        name: "Seraphel",
        development: 48,
        ancestry: "Angelic",
        base: "celestial",
        odd: 0.2,
        sort: (i: number) => (n(i) * h[i]) / td(i, 8),
        shield: "renaissance"
      }, // Angels
      {
        name: "Infernum",
        development: 30,
        ancestry: "Infernal",
        base: "infernal",
        odd: 0.9,
        sort: (i: number) => h[i] / td(i, 30),
        shield: "fantasy4"
      }
    ];
  }

  if (set === "random") {
    const ids = ALL_BASES.map(({ id }) => id);
    const common = ids.filter(id => id !== "robotic");
    return Array.from({ length: count }, () => {
      const drawn = ra(random, ids);
      const base = drawn === "robotic" && !P(random, 0.05) ? ra(random, common) : drawn; // robotic is very rare
      return { name: "", base, odd: 1, shield: "" }; // `defineNames` gives the name and development
    });
  }

  // all-world
  return [
    {
      name: "Shwazen",
      development: 36,
      base: "german",
      odd: 0.7,
      sort: (i: number) => n(i) / td(i, 10) / bd(i, [6, 8]),
      shield: "hessen"
    },
    {
      name: "Angshire",
      development: 36,
      base: "english",
      odd: 1,
      sort: (i: number) => n(i) / td(i, 10) / sf(i),
      shield: "heater"
    },
    {
      name: "Luari",
      development: 40,
      base: "french",
      odd: 0.6,
      sort: (i: number) => n(i) / td(i, 12) / bd(i, [6, 8]),
      shield: "oldFrench"
    },
    {
      name: "Tallian",
      development: 42,
      base: "italian",
      odd: 0.6,
      sort: (i: number) => n(i) / td(i, 15),
      shield: "horsehead2"
    },
    {
      name: "Astellian",
      development: 36,
      base: "castillian",
      odd: 0.6,
      sort: (i: number) => n(i) / td(i, 16),
      shield: "spanish"
    },
    {
      name: "Rucian",
      development: 32,
      base: "ruthenian",
      odd: 0.7,
      sort: (i: number) => (n(i) / td(i, 6)) * t[i],
      shield: "round"
    },
    {
      name: "Norse",
      development: 30,
      base: "nordic",
      odd: 0.7,
      sort: (i: number) => n(i) / td(i, 5),
      shield: "heater"
    },
    {
      name: "Elladan",
      development: 36,
      base: "greek",
      odd: 0.7,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "boeotian"
    },
    {
      name: "Romian",
      development: 36,
      base: "roman",
      odd: 0.7,
      sort: (i: number) => n(i) / td(i, 15),
      shield: "roman"
    },
    {
      name: "Soumi",
      development: 28,
      base: "finnic",
      odd: 0.3,
      sort: (i: number) => (n(i) / td(i, 5) / bd(i, [9])) * t[i],
      shield: "pavise"
    },
    {
      name: "Koryo",
      development: 36,
      base: "korean",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 12) / t[i],
      shield: "round"
    },
    {
      name: "Hantzu",
      development: 42,
      base: "chinese",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 13),
      shield: "banner"
    },
    {
      name: "Yamoto",
      development: 35,
      base: "japanese",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 15) / t[i],
      shield: "round"
    },
    {
      name: "Portuzian",
      development: 36,
      base: "portuguese",
      odd: 0.4,
      sort: (i: number) => n(i) / td(i, 17) / sf(i),
      shield: "spanish"
    },
    {
      name: "Nawatli",
      development: 18,
      base: "nahuatl",
      odd: 0.1,
      sort: (i: number) => h[i] / td(i, 18) / bd(i, [7]),
      shield: "square"
    },
    {
      name: "Vengrian",
      development: 33,
      base: "hungarian",
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 11) / bd(i, [4])) * t[i],
      shield: "wedged"
    },
    {
      name: "Turchian",
      development: 35,
      base: "turkish",
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 13),
      shield: "round"
    },
    {
      name: "Amazi",
      development: 28,
      base: "amazigh",
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 19) / bd(i, [1, 2, 3], 7)) * t[i],
      shield: "round"
    },
    {
      name: "Eurabic",
      development: 40,
      base: "arabic",
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 26) / bd(i, [1, 2], 7)) * t[i],
      shield: "round"
    },
    {
      name: "Inuk",
      development: 6,
      base: "inuit",
      odd: 0.05,
      sort: (i: number) => td(i, -1) / bd(i, [10, 11]) / sf(i),
      shield: "square"
    },
    {
      name: "Euskati",
      development: 30,
      base: "basque",
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 15)) * h[i],
      shield: "spanish"
    },
    {
      name: "Yoruba",
      development: 27,
      base: "nigerian",
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 15) / bd(i, [5, 7]),
      shield: "vesicaPiscis"
    },
    {
      name: "Keltan",
      development: 30,
      base: "welsh",
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 11) / bd(i, [6, 8])) * t[i],
      shield: "vesicaPiscis"
    },
    {
      name: "Efratic",
      development: 35,
      base: "mesopotamian",
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 22)) * t[i],
      shield: "diamond"
    },
    {
      name: "Tehrani",
      development: 38,
      base: "iranian",
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "round"
    },
    {
      name: "Maui",
      development: 12,
      base: "hawaiian",
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 24) / sf(i) / t[i],
      shield: "round"
    },
    {
      name: "Carnatic",
      development: 33,
      base: "karnataka",
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 26),
      shield: "round"
    },
    {
      name: "Inqan",
      development: 20,
      base: "quechua",
      odd: 0.05,
      sort: (i: number) => h[i] / td(i, 13),
      shield: "square"
    },
    {
      name: "Kiswaili",
      development: 28,
      base: "swahili",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 29) / bd(i, [1, 3, 5, 7]),
      shield: "vesicaPiscis"
    },
    {
      name: "Vietic",
      development: 32,
      base: "vietnamese",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 25) / bd(i, [7], 7) / t[i],
      shield: "banner"
    },
    {
      name: "Guantzu",
      development: 38,
      base: "cantonese",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 17),
      shield: "banner"
    },
    {
      name: "Ulus",
      development: 26,
      base: "mongolian",
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 5) / bd(i, [2, 4, 10], 7)) * t[i],
      shield: "banner"
    },
    {
      name: "Levent",
      development: 35,
      base: "levantine",
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 18)) * sf(i),
      shield: "oval"
    }, // Levantine
    {
      name: "Polan",
      development: 32,
      base: "polish",
      odd: 0.4,
      sort: (i: number) => n(i) / td(i, 8) / bd(i, [6]),
      shield: "polish"
    },
    {
      name: "Gaelan",
      development: 26,
      base: "gaelic",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 9) / bd(i, [6, 8]) / sf(i),
      shield: "oval"
    },
    {
      name: "Bharati",
      development: 36,
      base: "hindustani",
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 24) / bd(i, [3, 4, 5]),
      shield: "round"
    },
    {
      name: "Siyam",
      development: 32,
      base: "thai",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 26) / bd(i, [5, 7]),
      shield: "vesicaPiscis"
    },
    {
      name: "Abyssini",
      development: 28,
      base: "ethiopic",
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 19)) * h[i],
      shield: "vesicaPiscis"
    },
    {
      name: "Kemeti",
      development: 35,
      base: "egyptian",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 24) / bd(i, [1, 2, 3]),
      shield: "oval"
    },
    {
      name: "Malakka",
      development: 33,
      base: "malay",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 26) / bd(i, [5, 7]) / sf(i),
      shield: "oval"
    },
    {
      name: "Kartlian",
      development: 32,
      base: "georgian",
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 13)) * h[i],
      shield: "round"
    },
    {
      name: "Litvan",
      development: 30,
      base: "lithuanian",
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 7) / bd(i, [6, 9])) * t[i],
      shield: "pavise"
    },
    {
      name: "Mayab",
      development: 20,
      base: "maya",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 24) / bd(i, [5, 7]),
      shield: "square"
    },
    {
      name: "Tibalaya",
      development: 28,
      base: "tibetan",
      odd: 0.1,
      sort: (i: number) => h[i] / td(i, 2) / bd(i, [2, 4, 10]),
      shield: "banner"
    },
    {
      name: "Ojibwata",
      development: 12,
      base: "ojibwe",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 6) / bd(i, [6, 9]),
      shield: "round"
    },
    {
      name: "Batavan",
      development: 38,
      base: "dutch",
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 10) / sf(i),
      shield: "renaissance"
    },
    {
      name: "Vlahian",
      development: 30,
      base: "romanian",
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 10) / bd(i, [4, 6])) * h[i],
      shield: "wedged"
    },
    {
      name: "Raskan",
      development: 31,
      base: "serbian",
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 12)) * h[i],
      shield: "round"
    },
    {
      name: "Zulandi",
      development: 20,
      base: "zulu",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 20) / bd(i, [3, 4]),
      shield: "oval"
    },
    {
      name: "Songhara",
      development: 26,
      base: "songhai",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 28) / bd(i, [1, 3]),
      shield: "round"
    },
    {
      name: "Iroqana",
      development: 14,
      base: "iroquoian",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 8) / bd(i, [6, 8]),
      shield: "round"
    },
    {
      name: "Lakoti",
      development: 12,
      base: "siouan",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 10) / bd(i, [4]),
      shield: "round"
    },
    {
      name: "Navahan",
      development: 12,
      base: "navajo",
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 14) / bd(i, [1, 2])) * h[i],
      shield: "round"
    },
    {
      name: "Maorua",
      development: 16,
      base: "maori",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 13) / bd(i, [6, 8]) / sf(i),
      shield: "oval"
    },
    {
      name: "Tagaluz",
      development: 26,
      base: "tagalog",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 27) / bd(i, [5, 7]) / sf(i),
      shield: "oval"
    },
    {
      name: "Angkora",
      development: 30,
      base: "khmer",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 27) / bd(i, [5, 7, 12]),
      shield: "vesicaPiscis"
    },
    {
      name: "Sanskara",
      development: 32,
      base: "sanskrit",
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 26) / bd(i, [3, 5]),
      shield: "vesicaPiscis"
    },
    {
      name: "Turhan",
      development: 24,
      base: "turkic",
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 9) / bd(i, [2, 4]),
      shield: "banner"
    },
    {
      name: "Ararati",
      development: 32,
      base: "armenian",
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 12)) * h[i],
      shield: "round"
    }
  ];
}
