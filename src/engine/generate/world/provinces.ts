// Adapted from Azgaar's Fantasy Map Generator: src/model/political/provinces-generator.ts, `forms` and `generate`
// (MIT; notice in THIRD-PARTY-NOTICES.md); names as in his classic public/modules/provinces-generator.js (commit
// 9db40a52 of his repository): a province is named after its town or as a land of its culture, and a colony is
// "New" and the name of its state or one of its provinces. Changes (ADR 0009, issue #6): `pack` and `options`
// come from the World passed in, and Math.random is the step's random function. Left out: colours and poles
// (drawing, #9), emblems, locked provinces, regeneration and the editing API.
import type { Random } from "../random.ts";
import type { Province, World } from "./context.ts";
import { NamesGenerator, stateName } from "./names.ts";
import { PriorityQueue, gauss, rw } from "./utils.ts";

const BURG_NAMED = 0.35; // the share of provinces named after their burg

const FORMS: Record<string, Record<string, number>> = {
  Monarchy: { County: 22, Earldom: 6, Shire: 2, Landgrave: 2, Margrave: 2, Barony: 2, Captaincy: 1, Seneschalty: 1 },
  Republic: { Province: 6, Department: 2, Governorate: 2, District: 1, Canton: 1, Prefecture: 1 },
  Theocracy: { Parish: 3, Deanery: 1 },
  Union: { Province: 1, State: 1, Canton: 1, Republic: 1, County: 1, Council: 1 },
  Anarchy: { Council: 1, Commune: 1, Community: 1, Tribe: 1 },
  Wild: { Territory: 10, Land: 5, Region: 2, Tribe: 1, Clan: 1, Dependency: 1, Area: 1 }
};

class ProvinceModule {
  generate(w: World, random: Random) {
    const P = (p: number) => random() < p;
    const rand = (min: number, max: number) => Math.floor(random() * (max - min + 1)) + min;
    const { pack, options } = w;
    const { cells, states, burgs, cultures } = pack;
    const n = cells.i.length;
    const provinces: Province[] = [0 as unknown as Province]; // 0 index is reserved for "no province"
    const provinceIds = new Uint16Array(n);
    const names = new NamesGenerator(random);

    const provincesRatio = options.provinces.ratio;
    const density = Math.sqrt(options.points / 10000); // a fixed cost per cell reaches less on denser maps
    const maxGrowth = provincesRatio === 100 ? 1000 : gauss(random, 20, 5, 5, 100) * Math.max(provincesRatio, 1) ** 0.5 * density;

    const taken = new Set<string | undefined>(states.map((s) => s.name)); // no two lands share a name
    // a land's name in a culture's tongue: a short name with a land suffix (classic)
    const nameLand = (culture: number) => {
      const base = cultures[culture].base;
      let name = "";
      for (let k = 0; k < 12 && (!name || taken.has(name)); k++) name = stateName(random, names.getBaseShort(base), base);
      return name;
    };

    // generate provinces for selected burgs
    states.forEach((s) => {
      s.provinces = [];
      if (!s.i || !provincesRatio) return;

      const stateBurgs = burgs
        .filter((b) => b.i && b.state === s.i && !provinceIds[b.cell]) // burgs in this state without province assigned
        .map((burg) => ({ burg: burg, score: burg.population! * gauss(random, 1, 0.2, 0.5, 1.5, 3) }))
        .sort((a, b) => b.burg.capital! - a.burg.capital! || b.score - a.score) // capitals first, biggest population next
        .map((b) => b.burg);
      if (stateBurgs.length < 2) return; // at least 2 provinces are required

      const provincesNumber = Math.max(Math.ceil((stateBurgs.length * provincesRatio) / 100), 2);
      const form = Object.assign({}, FORMS[s.form!] ?? FORMS.Monarchy);

      for (let i = 0; i < provincesNumber; i++) {
        const provinceId = provinces.length;
        const burg = stateBurgs[i];
        const center = burg.cell;
        const c = burg.culture!;
        const nameByBurg = P(BURG_NAMED) && !taken.has(burg.name);
        const name = nameByBurg ? burg.name! : nameLand(c); // after its burg, or a land's name
        taken.add(name);
        const formName = rw(random, form);
        form[formName] += 10;
        const fullName = `${name} ${formName}`;

        s.provinces.push(provinceId);
        provinces.push({ i: provinceId, state: s.i, center, burg: burg.i, name, formName, fullName });
      }
    });

    // expand generated provinces
    const queue = new PriorityQueue<{ e: number; province: number; state: number; p: number }>();
    const cost: number[] = [];

    provinces.forEach((p) => {
      if (!p.i) return;
      provinceIds[p.center] = p.i;
      queue.push({ e: p.center, province: p.i, state: p.state, p: 0 }, 0);
      cost[p.center] = 1;
    });

    while (queue.length) {
      const { e, p, province, state } = queue.pop();

      cells.c[e].forEach((e) => {
        const land = cells.h[e] >= 20;
        if (!land && !cells.t[e]) return; // cannot pass deep ocean
        if (land && cells.state[e] !== state) return;
        const evevation = cells.h[e] >= 70 ? 100 : cells.h[e] >= 50 ? 30 : cells.h[e] >= 20 ? 10 : 100;
        const totalCost = p + evevation;

        if (totalCost > maxGrowth) return;
        if (!cost[e] || totalCost < cost[e]) {
          if (land) provinceIds[e] = province; // assign province to a cell
          cost[e] = totalCost;
          queue.push({ e, province, state, p: totalCost }, totalCost);
        }
      });
    }

    // justify provinces shapes a bit
    for (let i = 0; i < n; i++) {
      if (cells.burg[i]) continue; // do not overwrite burgs

      const neibs = cells.c[i].filter((c) => cells.state[c] === cells.state[i]).map((c) => provinceIds[c]);
      const adversaries = neibs.filter((c) => c !== provinceIds[i]);
      if (adversaries.length < 2) continue;

      const buddies = neibs.filter((c) => c === provinceIds[i]).length;
      if (buddies > 2) continue;

      const competitors = adversaries.map((p) => adversaries.reduce((s, v) => (v === p ? s + 1 : s), 0));
      const maxBuddies = Math.max(...competitors);
      if (buddies >= maxBuddies) continue;

      provinceIds[i] = adversaries[competitors.indexOf(maxBuddies)];
    }

    // add "wild" provinces if some cells don't have a province assigned
    const noProvince = new Map<number, number[]>(); // cells without province assigned, by state
    for (let i = 0; i < n; i++) {
      if (cells.state[i] && !provinceIds[i]) noProvince.get(cells.state[i])?.push(i) ?? noProvince.set(cells.state[i], [i]);
    }
    const passed = new Uint32Array(n); // isPassable stamps
    let passStamp = 0;
    states.forEach((s) => {
      if (!s.i) return;
      if (!s.provinces?.length) return;

      const colonyNamePool = [s.name, ...s.provinces.map((p) => provinces[p]?.name)].filter((name) => name && !/new/i.test(name));
      const getColonyName = () => {
        if (colonyNamePool.length < 1) return null;
        const index = rand(0, colonyNamePool.length - 1);
        const spliced = colonyNamePool.splice(index, 1);
        const name = spliced[0] ? `New ${spliced[0]}` : null;
        return taken.has(name ?? undefined) ? null : name;
      };

      let stateNoProvince = noProvince.get(s.i) ?? [];
      while (stateNoProvince.length) {
        // add new province
        const provinceId = provinces.length;
        const burgCell = stateNoProvince.find((i) => cells.burg[i]);
        const center = burgCell ? burgCell : stateNoProvince[0];
        const burg = burgCell ? cells.burg[burgCell] : 0;
        provinceIds[center] = provinceId;

        // expand province
        const cost: number[] = [];
        cost[center] = 1;
        const queue = new PriorityQueue<{ e: number; p: number }>();
        queue.push({ e: center, p: 0 }, 0);
        while (queue.length) {
          const { e, p } = queue.pop();

          cells.c[e].forEach((nextCellId) => {
            if (provinceIds[nextCellId]) return;
            const land = cells.h[nextCellId] >= 20;
            if (cells.state[nextCellId] && cells.state[nextCellId] !== s.i) return;
            const ter = land ? (cells.state[nextCellId] === s.i ? 3 : 20) : cells.t[nextCellId] ? 10 : 30;
            const totalCost = p + ter;

            if (totalCost > maxGrowth) return;
            if (!cost[nextCellId] || totalCost < cost[nextCellId]) {
              if (land && cells.state[nextCellId] === s.i) provinceIds[nextCellId] = provinceId; // assign province to a cell
              cost[nextCellId] = totalCost;
              queue.push({ e: nextCellId, p: totalCost }, totalCost);
            }
          });
        }

        // generate "wild" province name
        const c = cells.culture[center];
        const f = pack.features[cells.f[center]];

        const provCells = stateNoProvince.filter((i) => provinceIds[i] === provinceId);
        const singleIsle = provCells.length === f.cells && !provCells.find((i) => cells.f[i] !== f.i);
        const isleSubtype = !singleIsle && !provCells.find((i) => pack.features[cells.f[i]].subtype !== "isle");
        const colony = !singleIsle && !isleSubtype && P(0.5) && !isPassable(s.center, center);

        const name = (() => {
          const colonyName = colony && P(0.8) && getColonyName();
          if (colonyName) return colonyName;
          if (burgCell && P(BURG_NAMED) && !taken.has(burgs[burg].name)) return burgs[burg].name!;
          return nameLand(c || s.culture);
        })();
        taken.add(name);

        const formName = (() => {
          if (singleIsle) return "Island";
          if (isleSubtype) return "Islands";
          if (colony) return "Colony";
          return rw(random, FORMS.Wild);
        })();

        const fullName = `${name} ${formName}`;
        provinces.push({ i: provinceId, state: s.i, center, burg, name, formName, fullName });
        s.provinces.push(provinceId);

        // re-check
        stateNoProvince = stateNoProvince.filter((i) => !provinceIds[i]);
      }

      // check if there is a land way within the same state between two cells
      function isPassable(from: number, to: number) {
        if (cells.f[from] !== cells.f[to]) return false; // on different islands
        const passableQueue = [from];
        const state = cells.state[from];
        const stamp = ++passStamp;
        while (passableQueue.length) {
          const current = passableQueue.pop() as number;
          if (current === to) return true; // way is found
          cells.c[current].forEach((c) => {
            if (passed[c] === stamp || cells.h[c] < 20 || cells.state[c] !== state) return;
            passableQueue.push(c);
            passed[c] = stamp;
          });
        }
        return false; // way is not found
      }
    });

    cells.province = provinceIds;
    pack.provinces = provinces;
  }
}

export const Provinces = new ProvinceModule();
