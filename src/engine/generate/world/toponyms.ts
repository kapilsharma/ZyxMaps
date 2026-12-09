// Adapted from Azgaar's Fantasy Map Generator: src/model/society/names/toponyms-generator.ts (`nameRivers`,
// `river`, `lake`, `island`, `drawFor`, `proper`) and src/model/physical/features-generator.ts (`defineNames`)
// (MIT; notice in THIRD-PARTY-NOTICES.md). Changes (ADR 0009, issue #5): only Azgaar's plain "chain" mode, the
// classic one, which names a place off its culture's name base with no meaning (burgs: issue #6); `pack` and `options` come from
// the World passed in. Left out: the meaning layer, sea names (seas are not map features in Zyx Maps yet) and
// renaming.
import type { Burg, Feature, River, World } from "./context.ts";
import { seededRandom } from "./corpora.ts";
import { NameBases, NamesGenerator } from "./names.ts";

const TRIES = 12; // draws before a name that is taken will do

/** A name off `draw`, drawn again while it is taken */
function proper(draw: () => string, taken: Set<string | undefined>): string {
  let name = draw();
  for (let attempt = 1; attempt < TRIES && taken.has(name); attempt++) name = draw();
  return name;
}

class ToponymsModule {
  /** A place's names on a random sequence seeded by the map seed and the place, so naming one place moves no other */
  private namesFor(w: World, type: string, id: number): NamesGenerator {
    return new NamesGenerator(seededRandom([w.options.seed, type, id].join("|")));
  }

  // the base of the culture at a cell; the wildlands speak as culture 0 does
  private baseAt(w: World, cell: number): string {
    const { cells, cultures } = w.pack;
    return NameBases.resolve(cultures[cells.culture[cell] ?? 0]?.base).id;
  }

  /** Name the rivers, each in the base of the culture at its mouth */
  nameRivers(w: World): void {
    const taken = new Set<string | undefined>();
    for (const river of w.pack.rivers) {
      river.name = this.river(w, river, taken);
      taken.add(river.name);
    }
  }

  private river(w: World, river: River, taken: Set<string | undefined>): string {
    const base = this.baseAt(w, river.mouth);
    const names = this.namesFor(w, "river", river.i);
    return proper(() => names.getWater(base, "chain"), taken);
  }

  /** Name the burgs that have no name yet, each in the base of its culture: a capital gets a short name. With
   * `only`, name just the burgs it takes (Azgaar names capitals first: states are named after them) */
  nameBurgs(w: World, only: (burg: Burg) => boolean = () => true): void {
    const { burgs } = w.pack;
    const taken = new Set<string | undefined>(burgs.map((b) => b?.name));
    for (const burg of burgs) {
      if (!burg?.i || burg.name || !only(burg)) continue;
      burg.name = this.burgName(w, burg, taken);
      taken.add(burg.name);
    }
  }

  /** The name of a burg, given now if it has none: for what is named after a burg before all burgs are (religions) */
  nameOf(w: World, burg: Burg): string {
    burg.name ||= this.burgName(w, burg, new Set(w.pack.burgs.map((b) => b?.name)));
    return burg.name;
  }

  private burgName(w: World, burg: Burg, taken: Set<string | undefined>): string {
    const base = NameBases.resolve(w.pack.cultures[burg.culture ?? 0]?.base).id;
    const names = this.namesFor(w, "burg", burg.i);
    return proper(() => (burg.capital ? names.getBaseShort(base) : names.getBase(base)), taken);
  }

  /** Name the lakes and islands: a lake in the base of the culture on its shore, an island in that on its first cell */
  defineNames(w: World): void {
    const taken = new Set<string | undefined>(w.pack.rivers.map(({ name }) => name));
    for (const feature of w.pack.features) {
      if (!feature || feature.name || feature.type === "ocean") continue;
      feature.name = feature.type === "lake" ? this.lake(w, feature, taken) : this.island(w, feature, taken);
      taken.add(feature.name);
    }
  }

  private lake(w: World, lake: Feature, taken: Set<string | undefined>): string {
    const base = this.baseAt(w, lake.shoreline?.[0] || lake.firstCell);
    const names = this.namesFor(w, "lake", lake.i);
    return proper(() => names.getWater(base, "chain"), taken);
  }

  private island(w: World, island: Feature, taken: Set<string | undefined>): string {
    const base = this.baseAt(w, island.firstCell);
    const names = this.namesFor(w, "island", island.i);
    return proper(() => names.getBase(base), taken);
  }
}

export const Toponyms = new ToponymsModule();
