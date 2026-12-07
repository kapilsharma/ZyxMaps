// Names (G6): each culture has its own sound, learned by an order-2 Markov chain from a small corpus.
// The corpora are invented for Zyx Maps (no real place names, nothing copied from other generators).
import type { Random } from "./random.ts";

export interface CultureSound { key: string; name: string; corpus: string[]; }

export const SOUNDS: CultureSound[] = [
  { key: "aurelic", name: "Aurelic", corpus: ["aurelia", "varenna", "solvane", "castilor", "meridane", "lucerra", "ostavia", "pellanor", "seravin", "tirosa", "valmira", "corvella", "amarine", "belvasso", "dorvanne", "elisane", "fiorvel", "gallanta", "isoverde", "marcellin", "novarra", "oriane", "palestra", "quirinel", "rovana", "salvadine", "tessaro", "umbrivelle", "verasco", "alvanor", "calimera", "estrava"] },
  { key: "northern", name: "Northern", corpus: ["skarvik", "hvelgard", "torsund", "brannholm", "eskaval", "frostad", "gjallvik", "haldrun", "isgard", "jorvalk", "kaldvik", "lysbrann", "myrkholt", "norrvik", "orkstad", "ravnsund", "skjoldvik", "tyrholm", "ulvgard", "vargstad", "bjornvik", "drakholm", "ekesund", "fjellvar", "grimstad", "hrafnvik", "kjolholm", "stavgard", "thrunvik", "vindholm"] },
  { key: "steppe", name: "Steppe", corpus: ["karakhan", "tuluma", "orgatai", "bayankul", "chagatur", "dorgon", "erdekhan", "ghulmar", "jarkentai", "khutsal", "mergenai", "nomokhan", "ordutai", "sarkul", "tengrikhan", "ulantai", "yesuken", "altankhul", "boroktai", "kharatsag", "munkhar", "olgotai", "sukhbatar", "temurkhan", "zhalgai", "arslantai", "khongorai", "taibukha"] },
  { key: "isles", name: "Isles", corpus: ["haleko", "mauina", "lokahi", "palawai", "kaimana", "nuahiva", "oleakai", "pukalani", "wailoha", "akelani", "honoa", "keolani", "malawea", "nanihoa", "oluhai", "ponaiki", "taulahi", "uakea", "waianu", "heleloa", "kanaho", "lanikai", "moana", "nohea", "polani", "umaleo", "kaliapo", "hekili"] },
  { key: "desert", name: "Desert", corpus: ["qasimar", "zahrun", "almeda", "bahrazin", "dhaqar", "farazem", "ghazira", "hamadan", "ishbal", "jazirun", "kharimet", "madirah", "nashqal", "qarraf", "rashidun", "samaraq", "tazirat", "uzbarin", "wahrem", "yaqtul", "zafiran", "akhdar", "bazeem", "darashq", "hijrat", "maskhar", "sabqira", "tamarzah"] },
  { key: "sylvan", name: "Sylvan", corpus: ["bryngael", "lothwen", "caerwyn", "dunmorra", "elluin", "fenwyth", "glynnor", "harrowen", "inverdeen", "kilbrannoch", "lochmere", "morvaen", "nanterre", "oakhallow", "penrhyth", "rhoswen", "silverhythe", "tirnagh", "wyndmoor", "aberfen", "brynmawr", "corrowen", "dunholm", "eilean", "gwynvale", "keswyth", "llanvore", "talwyth"] },
];

export class NameChain {
  private next = new Map<string, string[]>();
  private known: Set<string>;
  constructor(corpus: string[]) {
    this.known = new Set(corpus);
    for (const w of corpus) {
      const s = "^^" + w + "$";
      for (let i = 0; i + 2 < s.length; i++) {
        const k = s.slice(i, i + 2); const arr = this.next.get(k) ?? []; arr.push(s[i + 2]); this.next.set(k, arr);
      }
    }
  }
  /** A new name: 4 to 11 letters, not in the corpus and not in `used`. Capitalised. */
  name(rnd: Random, used: Set<string>): string {
    for (let attempt = 0; attempt < 60; attempt++) {
      let s = "^^"; let out = "";
      while (out.length < 14) {
        const opts = this.next.get(s.slice(-2)); if (!opts) break;
        const c = opts[Math.floor(rnd() * opts.length)];
        if (c === "$") break;
        out += c; s += c;
      }
      if (out.length < 4 || out.length > 11 || this.known.has(out)) continue;
      if (/(.)\1\1/.test(out)) continue; // no triple letters
      const cap = out[0].toUpperCase() + out.slice(1);
      if (used.has(cap)) continue;
      used.add(cap); return cap;
    }
    // fall back: a corpus name with a suffix (very unlikely)
    const base = [...this.known][Math.floor(rnd() * this.known.size)];
    const cap = base[0].toUpperCase() + base.slice(1) + (used.size % 97); used.add(cap); return cap;
  }
}

/** The name of a feature of a given type, built from a generated word ("Lake Varenna", "Skarvik Wood"). */
export function featureName(type: string, word: string, rnd: Random, attrs: Record<string, string> = {}): string {
  const pick = (xs: string[]) => xs[Math.floor(rnd() * xs.length)];
  switch (type) {
    case "sea": return attrs.kind === "lake" ? pick([`Lake ${word}`, `${word} Lake`, `${word} Mere`]) : pick([`Sea of ${word}`, `${word} Sea`, `${word} Bay`]);
    case "river": return pick([word, `the ${word}`, `${word} River`]);
    case "forest": return pick([`${word} Wood`, `${word} Forest`, `the ${word} Woods`]);
    case "mountain-range": return pick([`${word} Mountains`, `the ${word} Range`, `${word} Peaks`]);
    case "landmass": return attrs.size === "tiny" || attrs.size === "small" ? pick([word, `${word} Isle`, `Isle of ${word}`]) : word;
    default: return word;
  }
}
