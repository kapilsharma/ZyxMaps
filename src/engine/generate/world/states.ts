// Adapted from Azgaar's Fantasy Map Generator: src/model/political/states-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md): `createStates`, `expandStates`, `normalize`, `findNeighbors`, `collectStatistics`,
// `defineStateForms`, `getFullName`, the cost helpers and `getTier`; and, for names, the classic naming of
// public/modules/states-generator.js before his meaning layer (commit 9db40a52 of his repository): a state is
// named after its capital or its culture, with a land suffix (names.ts `stateName`). Changes (ADR 0009, issue #6):
// `pack` and `options` come from the World passed in, and Math.random is the step's random function. Theocracies
// and tribal forms (issue #7) follow religions and development. Not yet: vassals (diplomacy). Left out: colours and poles of inaccessibility (drawing, #9), emblems, diplomacy, past
// wars, economy (taxes, tariffs, budgets), military alert, locked states and the editing API.
import type { Random } from "../random.ts";
import type { State, World } from "./context.ts";
import { getDefaultBiomes } from "./biomes.ts";
import { getRiverCost, getTypeCost } from "./cultures.ts";
import { NamesGenerator, getAdjective, stateName, trimVowels } from "./names.ts";
import { PriorityQueue, rn, rw } from "./utils.ts";

/** The forms of government and the form names each has (Azgaar's STATE_FORMS) */
export const STATE_FORMS = {
  Monarchy: ["Beylik", "Chiefdom", "Despotate", "Dominion", "Duchy", "Emirate", "Empire", "Horde", "Grand Duchy", "Heptarchy", "Khaganate", "Khanate", "Kingdom", "Marches", "Paramount Chiefdom", "Principality", "Satrapy", "Shogunate", "Sultanate", "Tsardom", "Tribe", "Ulus", "Viceroyalty"],
  Republic: ["Chancellery", "City-state", "Diarchy", "Federation", "Free City", "Junta", "Most Serene Republic", "Oligarchy", "Protectorate", "Republic", "Tetrarchy", "Trade Company", "Tribal Council", "Triumvirate"],
  Union: ["Clans Union", "Confederacy", "Confederation", "Conglomerate", "Commonwealth", "League", "Union", "United Hordes", "United Kingdom", "United Provinces", "United Republic", "United States", "United Tribes"],
  Theocracy: ["Bishopric", "Brotherhood", "Caliphate", "Diocese", "Divine Duchy", "Divine Grand Duchy", "Divine Principality", "Divine Kingdom", "Divine Empire", "Eparchy", "Exarchate", "Holy State", "Imamah", "Patriarchate", "See", "Shamanate", "Thearchy", "Theocracy", "Priesthood"],
  Anarchy: ["Commune", "Community", "Council", "Free Territory", "Tribes"]
} as const;

const TRIBAL_DEVELOPMENT = 12;

const median = (values: number[]): number => {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return 0;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

class StatesModule {
  /** States around the capitals, grown over the land and named: Azgaar's `generate`, its political steps */
  generate(w: World, random: Random): void {
    w.pack.states = this.createStates(w, random);
    this.expandStates(w);
    this.normalize(w);
    this.nameStates(w, new NamesGenerator(random), random);
    this.findNeighbors(w);
  }

  private createStates(w: World, random: Random): State[] {
    const { pack, options } = w;
    const states: State[] = [{ i: 0, name: "Neutrals" } as State];
    const sizeVariety = options.states.sizeVariety;

    pack.burgs.forEach((burg) => {
      if (!burg.i || !burg.capital) return;
      const expansionism = rn(random() * sizeVariety + 1, 1);
      const type = pack.cultures[burg.culture!].type;
      states.push({ i: burg.i, name: "", expansionism, capital: burg.i, type, center: burg.cell, culture: burg.culture! });
    });

    return states;
  }

  // classic: after the capital where its name is short (one capital in five), else after the culture
  private nameStates(w: World, names: NamesGenerator, random: Random): void {
    const { burgs, cultures, states } = w.pack;
    const taken = new Set<string>();
    for (const state of states) {
      if (!state.i) continue;
      const capital = burgs[state.capital];
      const base = cultures[state.culture].base;
      let name = "";
      for (let attempt = 0; attempt < 12 && (!name || taken.has(name)); attempt++) {
        const basename = capital.name && capital.name.length < 9 && capital.cell % 5 === 0 && !attempt ? capital.name : names.getBaseShort(base);
        name = stateName(random, basename, base);
      }
      state.name = name;
      taken.add(name);
    }
  }

  private getBiomeCost(b: number, biome: number, type: string) {
    const biomes = BIOMES;
    if (b === biome) return 10; // tiny penalty for native biome
    if (type === "Hunting") return biomes[biome].cost * 2; // non-native biome penalty for hunters
    if (type === "Nomadic" && biome > 4 && biome < 10) return biomes[biome].cost * 3; // forest biome penalty for nomads
    return biomes[biome].cost; // general non-native biome penalty
  }

  private getHeightCost(f: { type: string } | undefined, h: number, type: string) {
    if (type === "Lake" && f?.type === "lake") return 10; // low lake crossing penalty for Lake cultures
    if (type === "Naval" && h < 20) return 300; // low sea crossing penalty for Navals
    if (type === "Nomadic" && h < 20) return 10000; // giant sea crossing penalty for Nomads
    if (h < 20) return 1000; // general sea crossing penalty
    if (type === "Highland" && h < 62) return 1100; // penalty for highlanders on lowlands
    if (type === "Highland") return 0; // no penalty for highlanders on highlands
    if (h >= 67) return 2200; // general mountains crossing penalty
    if (h >= 44) return 300; // general hills crossing penalty
    return 0;
  }

  expandStates(w: World) {
    const { pack, options } = w;
    const { cells, states, cultures, burgs } = pack;
    const n = cells.i.length;

    cells.state = new Uint16Array(n);

    const queue = new PriorityQueue<{ e: number; p: number; s: number; b: number }>();
    const cost: number[] = [];

    const density = Math.sqrt(10000 / options.points); // a path's cost grows with the cells it crosses
    const growthRate = (n / 2) * density * options.states.growthRate; // limit cost for state growth

    for (const state of states) {
      if (!state.i) continue;

      const capitalCell = burgs[state.capital].cell;
      cells.state[capitalCell] = state.i;
      const cultureCenter = cultures[state.culture].center!;
      const b = cells.biome[cultureCenter]; // state native biome
      queue.push({ e: state.center, p: 0, s: state.i, b }, 0);
      cost[state.center] = 1;
    }

    while (queue.length) {
      const next = queue.pop();

      const { e, p, s, b } = next;
      const { type, culture } = states[s];

      cells.c[e].forEach((e) => {
        const state = states[cells.state[e]];
        if (cells.state[e] && e === state.center) return; // do not overwrite capital cells

        const cultureCost = culture === cells.culture[e] ? -9 : 100;
        const populationCost = cells.h[e] < 20 ? 0 : cells.s[e] ? Math.max(20 - cells.s[e], 0) : 5000;
        const biomeCost = this.getBiomeCost(b, cells.biome[e], type);
        const heightCost = this.getHeightCost(pack.features[cells.f[e]], cells.h[e], type);
        const riverCost = getRiverCost(w, cells.r[e], e, type);
        const typeCost = getTypeCost(cells.t[e], type);
        const cellCost = Math.max(cultureCost + populationCost + biomeCost + heightCost + riverCost + typeCost, 0);
        const totalCost = p + 10 + cellCost / states[s].expansionism;

        if (totalCost > growthRate) return;

        if (!cost[e] || totalCost < cost[e]) {
          if (cells.h[e] >= 20) cells.state[e] = s; // assign state to cell
          cost[e] = totalCost;
          queue.push({ e, p: totalCost, s, b }, totalCost);
        }
      });
    }

    for (const b of burgs) if (b.i) b.state = cells.state[b.cell]; // assign state to burgs
  }

  normalize(w: World) {
    const { cells, burgs } = w.pack;

    for (let i = 0; i < cells.i.length; i++) {
      if (cells.h[i] < 20 || cells.burg[i]) continue; // do not overwrite burgs
      if (cells.c[i].some((c) => burgs[cells.burg[c]]?.capital)) continue; // do not overwrite near capital
      const neibs = cells.c[i].filter((c) => cells.h[c] >= 20);
      const adversaries = neibs.filter((c) => cells.state[c] !== cells.state[i]);
      if (adversaries.length < 2) continue;
      const buddies = neibs.filter((c) => cells.state[c] === cells.state[i]);
      if (buddies.length > 2) continue;
      if (adversaries.length <= buddies.length) continue;
      cells.state[i] = cells.state[adversaries[0]];
    }
  }

  findNeighbors(w: World) {
    const { cells, states } = w.pack;
    const stateNeighbors: Set<number>[] = states.map(() => new Set());

    for (let i = 0; i < cells.i.length; i++) {
      if (cells.h[i] < 20) continue;
      const s = cells.state[i];
      for (const c of cells.c[i]) if (cells.h[c] >= 20 && cells.state[c] !== s) stateNeighbors[s].add(cells.state[c]);
    }

    states.forEach((s) => (s.neighbors = Array.from(stateNeighbors[s.i])));
  }

  // calculate states data like area, population etc.
  collectStatistics(w: World) {
    const { cells, states, burgs } = w.pack;

    for (const s of states) s.cells = s.area = s.burgs = s.rural = s.urban = 0;

    for (let i = 0; i < cells.i.length; i++) {
      if (cells.h[i] < 20) continue;
      const s = states[cells.state[i]];
      s.cells! += 1;
      s.area! += cells.area[i];
      s.rural! += cells.pop[i];
      if (cells.burg[i]) {
        s.urban! += burgs[cells.burg[i]].population!;
        s.burgs!++;
      }
    }
  }

  // 0 to 4: a duchy to an empire
  getTier(area = 0, medianArea = 0): number {
    return Math.min(Math.floor((area / medianArea) * 2.6), 4);
  }

  defineStateForms(w: World, random: Random) {
    const P = (p: number) => random() < p;
    const { pack } = w;
    const states = pack.states.filter((s) => s.i);
    if (states.length < 1) return;

    const generic = { Monarchy: 25, Republic: 2, Union: 1 };
    const naval = { Monarchy: 25, Republic: 8, Union: 3 };

    const medianState = median(pack.states.map((s) => s.area!));
    const empireMin = states.map((s) => s.area!).sort((a = 0, b = 0) => b - a)[Math.max(Math.ceil(states.length ** 0.4) - 2, 0)]!;
    const expTiers = pack.states.map((s) => {
      let tier = this.getTier(s.area, medianState);
      if (tier === 4 && s.area! < empireMin) tier = 3;
      return tier;
    });

    const monarchy = ["Duchy", "Grand Duchy", "Principality", "Kingdom", "Empire"]; // per expansionism tier
    const republic = { Republic: 75, Federation: 4, "Trade Company": 4, "Most Serene Republic": 2, Oligarchy: 2, Tetrarchy: 1, Triumvirate: 1, Diarchy: 1, Junta: 1 }; // weighted random
    const union = { Union: 3, League: 4, Confederation: 1, "United Kingdom": 1, "United Republic": 1, "United Provinces": 2, Commonwealth: 1, Heptarchy: 1 }; // weighted random
    const theocracy = { Theocracy: 15, Brotherhood: 1, Thearchy: 2, See: 1, "Holy State": 1 };
    const anarchy = { "Free Territory": 2, Council: 3, Commune: 1, Community: 1 };
    // biome-ignore format: a list reads as one line
    const european = ["german", "english", "french", "italian", "castillian", "nordic", "roman", "finnic", "portuguese", "hungarian", "basque"];

    for (const s of states) {
      const tier = expTiers[s.i];

      const religion = pack.cells.religion[s.center];
      const isTheocracy =
        (religion && pack.religions[religion].expansion === "state") ||
        (P(0.1) && ["Organized", "Cult"].includes(pack.religions[religion]?.type));
      const isAnarchy = P(0.01 - tier / 500);

      if (isTheocracy) s.form = "Theocracy";
      else if (isAnarchy) s.form = "Anarchy";
      else s.form = s.type === "Naval" ? rw(random, naval) : rw(random, generic);

      const selectForm = (s: State, tier: number) => {
        const base = pack.cultures[s.culture].base;

        if (s.form === "Monarchy") {
          const form = monarchy[tier];
          // Default name depends on exponent tier, some culture bases have special names for tiers
          // (vassal duchies and dominions come with diplomacy)
          if (base === "mongolian" && (form === "Empire" || form === "Kingdom")) return "Khanate";
          if (base === "turkish" && form === "Principality") return "Beylik";
          if (base === "ruthenian" && (form === "Empire" || form === "Kingdom")) return "Tsardom";
          if (base === "turkish" && (form === "Empire" || form === "Kingdom")) return "Khaganate";
          if (base === "japanese" && (form === "Kingdom" || form === "Grand Duchy")) return "Shogunate";
          if (["arabic", "amazigh"].includes(base) && form === "Empire") return "Caliphate";
          if (base === "arabic" && (form === "Grand Duchy" || form === "Duchy")) return "Emirate";
          if (base === "greek" && (form === "Grand Duchy" || form === "Duchy")) return "Despotate";
          if (base === "mongolian" && (form === "Grand Duchy" || form === "Duchy")) return "Ulus";
          if (base === "turkish" && (form === "Grand Duchy" || form === "Duchy")) return "Horde";
          if (base === "iranian" && (form === "Grand Duchy" || form === "Duchy")) return "Satrapy";
          return form;
        }

        if (s.form === "Republic") {
          // Default name is from weighted array, special case for small states with only 1 burg
          if (tier < 2 && s.burgs === 1) {
            if (trimVowels(s.name) === trimVowels(pack.burgs[s.capital].name!)) {
              s.name = pack.burgs[s.capital].name!;
              return "Free City";
            }
            if (P(0.3)) return "City-state";
          }
          return rw(random, republic);
        }

        if (s.form === "Union") return rw(random, union);
        if (s.form === "Anarchy") return rw(random, anarchy);

        if (s.form === "Theocracy") {
          if (european.includes(base)) {
            if (P(0.1)) return `Divine ${monarchy[tier]}`;
            if (tier < 2 && P(0.5)) return "Diocese";
            if (tier < 2 && P(0.5)) return "Bishopric";
          }
          if (P(0.9) && ["greek", "ruthenian"].includes(base)) {
            if (tier < 2) return "Eparchy";
            if (tier === 2) return "Exarchate";
            if (tier > 2) return "Patriarchate";
          }
          if (P(0.9) && ["nigerian", "turkish"].includes(base)) return "Imamah";
          if (tier > 2 && P(0.8) && ["arabic", "amazigh", "swahili"].includes(base)) return "Caliphate";
          return rw(random, theocracy);
        }
        return undefined;
      };

      s.formName = this.getTribalForm(w, s, tier, selectForm(s, tier)); // rolled first, so a tribe draws as a kingdom would
      s.fullName = this.getFullName(s);
    }
  }

  /** A title for a people before the Bronze Age; others keep the form's */
  private getTribalForm(w: World, state: State, tier: number, formName: string | undefined): string | undefined {
    const capital = w.pack.burgs[state.capital];
    const development = capital ? w.pack.cells.development[capital.cell] : undefined;
    if (!development || development >= TRIBAL_DEVELOPMENT) return formName;
    if (state.form === "Monarchy") {
      if (state.type === "Nomadic") return "Horde";
      return tier < 2 ? "Tribe" : tier < 4 ? "Chiefdom" : "Paramount Chiefdom";
    }
    if (state.form === "Republic") return "Tribal Council";
    if (state.form === "Union") return "Clans Union";
    if (state.form === "Theocracy") return "Shamanate";
    return formName;
  }

  getFullName(state: State) {
    // state forms requiring Adjective + Name, all other forms use scheme Form + Of + Name
    const adjForms = ["Empire", "Sultanate", "Khaganate", "Shogunate", "Caliphate", "Despotate", "Theocracy", "Oligarchy", "Union", "Confederation", "Trade Company", "League", "Tetrarchy", "Triumvirate", "Diarchy", "Horde", "Marches"];
    if (!state.formName) return state.name;
    if (state.name?.split(" ").includes(state.formName)) return state.name; // an ulus called Nugas Ulus
    if (!state.name && state.formName) return `The ${state.formName}`;
    const adjName = adjForms.includes(state.formName) && !/-| /.test(state.name);
    return adjName ? `${getAdjective(state.name)} ${state.formName}` : `${state.formName} of ${state.name}`;
  }
}

const BIOMES = getDefaultBiomes();

export const States = new StatesModule();
