// Adapted from Azgaar's Fantasy Map Generator: src/model/society/names/names-generator.ts,
// src/model/society/names/name-bases.ts, src/model/society/names/sound-rules.ts, the shared rules of
// src/data/name-rules.ts and `abbreviate` of src/utils/language-utils.ts (MIT; notice in THIRD-PARTY-NOTICES.md).
// Three short files of Azgaar's live together here, as climate.ts does: they are one generator. `stateName` (issue
// #6) is his classic `getState` with `validateSuffix`, from public/modules/names-generator.js before his meaning
// layer (commit 9db40a52 of his repository), as his plain mode now names lands through that layer; base numbers
// are our base ids. `getAdjective` and `trimVowels` are from src/utils/language-utils.ts.
// Changes (ADR 0009, issue #5): the classic, sound-only generator. A name generator is made per world with that
// world's random function instead of Math.random. The bases are the shipped ones (./name-bases.ts) and the six
// invented for Zyx Maps (../names.ts), never loaded or edited at run time. Kept: place and water names off a
// base's chain and its word rules, capitalized with its joining words; stems and peoples' names. Left out: the
// meaning layer (lexicon, grammar, patterns, joins, foreign names), personal names, the editing API and eras.
import type { Random } from "../random.ts";
import { SOUNDS } from "../names.ts";
import { Corpora, MIN_CUT, isVowel, ra, seededRandom } from "./corpora.ts";
import { NAME_BASES } from "./name-bases.ts";
import { MORE_NAMES } from "./own-bases.ts";

export interface SoundRule { match: string; replace: string }

/** A list of names a Markov chain is built from, or drawn from as they are */
export interface Corpus {
  readonly names: readonly string[];
  mode?: "chain" | "pick";
  length?: [min: number, max: number];
}

export interface NameBase {
  id: string;
  name: string;
  description?: string;
  extends?: string;
  length: [min: number, max: number];
  places: Corpus;
  waters?: Corpus;
  rules?: readonly SoundRule[];
  joining?: readonly string[];
  caps?: boolean;
}

// --- sound rules (sound-rules.ts, name-rules.ts) ---

interface Rewrite { regex: RegExp; replace: string }

const compile = (rules: readonly SoundRule[]): Rewrite[] =>
  rules.flatMap(({ match, replace }) => {
    try {
      return { regex: new RegExp(match, "gu"), replace };
    } catch {
      return []; // a rule that is no valid regex is skipped
    }
  });

function rewrite(name: string, rewrites: Rewrite[]): string {
  for (const { regex, replace } of rewrites) name = name.replace(regex, replace);
  return name;
}

/** The rules every name goes through after its own base's rules */
const SHARED = compile([
  { match: "(?<=[^ -])(.)\\1{2,}", replace: "$1$1" }, // no letter three times in a row inside a word
  { match: "- +", replace: "-" } // no space after a hyphen
]);
const SINGLE = compile([{ match: "(.)\\1+", replace: "$1" }]);

const compiled = new WeakMap<readonly SoundRule[], Rewrite[]>();
const NO_RULES: readonly SoundRule[] = [];

/** Rewrite a lowercase word by a base's rules, then by the shared ones. A `single` word has no letter twice in a row */
function applyRules(word: string, rules: readonly SoundRule[] = NO_RULES, single = false): string {
  let own = compiled.get(rules);
  if (!own) compiled.set(rules, (own = compile(rules)));
  return rewrite(rewrite(single ? rewrite(word, SINGLE) : word, own), SHARED);
}

/** A lowercase name with each word capitalized, but for a base's joining words between them: Puebla de Sanabria,
 * Pont-sur-Moselle, Pont-d'Ain */
function capitalizeWords(name: string, joining: readonly string[]): string {
  const words = new Set<string>(), dashed = new Set<string>(), elidedWords: string[] = [];
  for (const word of joining.map((w) => w.trim().toLowerCase()).filter(Boolean)) {
    if (/^-.+-$/.test(word)) dashed.add(word.slice(1, -1));
    else if (word.endsWith("'")) elidedWords.push(word.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    else words.add(word);
  }
  const elided = elidedWords.length ? new RegExp(`^(?:${elidedWords.join("|")})'(?=\\p{L})`, "u") : undefined;
  const isJoining = (word: string, before: string) => words.has(word) || (before === "-" && dashed.has(word));
  const parts = name.split(/([ -])/); // words, and the space or dash after each
  const upper = (text: string) => {
    const [letter = ""] = text;
    return letter.toUpperCase() + text.slice(letter.length);
  };
  return parts
    .map((part, index) => {
      if (index % 2) return part;
      if (index && index < parts.length - 1 && isJoining(part, parts[index - 1])) return part;
      if (index && elided?.test(part)) return part.replace(/'(.)/u, (_: string, letter: string) => `'${letter.toUpperCase()}`);
      return upper(part);
    })
    .join("");
}

// --- the bases (name-bases.ts) ---

/** The six name lists invented for Zyx Maps, as bases, with more names for random worlds (./own-bases.ts): they
 * stand in for the bases not shipped */
const OWN_BASES: NameBase[] = SOUNDS.map((s) => ({
  id: s.key, name: s.name, description: "Invented for Zyx Maps", length: [4, 11], places: { names: [...s.corpus, ...(MORE_NAMES[s.key] ?? [])] }
}));

const BY_ID = new Map<string, NameBase>([...NAME_BASES, ...OWN_BASES].map((b) => [b.id, b]));

/** All the bases a culture can speak in: the shipped ones, then those invented for Zyx Maps */
export const ALL_BASES: readonly NameBase[] = [...NAME_BASES, ...OWN_BASES];

class NameBasesCatalog {
  /** Seas belong to no people: their names are said in it */
  readonly sea = "human-generic";

  /** The base of an id; the first one where there is none */
  resolve(id: string | undefined): NameBase {
    return (id && BY_ID.get(id)) || NAME_BASES[0];
  }

  /** A base and the bases it extends, nearest first */
  lineage(base: NameBase): NameBase[] {
    const line = [base];
    for (let parent = base.extends && BY_ID.get(base.extends); parent && !line.includes(parent); ) {
      line.push(parent);
      parent = parent.extends && BY_ID.get(parent.extends);
    }
    return line;
  }

  /** What a base holds, or the nearest base it extends that does */
  inherited<T>(base: NameBase, pick: (base: NameBase) => T | undefined): T | undefined {
    for (const line of this.lineage(base)) {
      const held = pick(line);
      if (held !== undefined) return held;
    }
    return undefined;
  }

  joiningOf(base: NameBase): readonly string[] {
    return this.inherited(base, ({ joining }) => (joining?.length ? joining : undefined)) ?? [];
  }

  /** A lowercase name as a base writes it: in capitals, or each word capitalized but for its joining words */
  capitalize(name: string, base: NameBase): string {
    if (this.inherited(base, ({ caps }) => caps)) return name.toUpperCase();
    return capitalizeWords(name, this.joiningOf(base));
  }

  /** The word rules a base names by: its own, or those of the nearest base it extends that has some */
  rulesOf(base: NameBase): readonly SoundRule[] {
    return this.inherited(base, ({ rules }) => (rules?.length ? rules : undefined)) ?? NO_RULES;
  }

  /** The names of rivers and lakes of a base, its own or inherited */
  watersOf(base: NameBase): Corpus | undefined {
    return this.inherited(base, ({ waters }) => (waters?.names.length ? waters : undefined));
  }

  /** The lengths of a base's generated place names */
  placeLength(base: NameBase): [min: number, max: number] {
    return base.places.length ?? base.length;
  }
}

export const NameBases = new NameBasesCatalog();

// --- the generator (names-generator.ts) ---

const PEOPLE_NAME = 4; // the letters a people's name has at least
const PEOPLE_TRIES = 12;
const STEM_LENGTH = 4; // a stem is cut once it is this long
const ROBOTIC_PEOPLE = "Robotic"; // codes read as gibberish for a people

/** Proper names off a base's lists: places, waters, peoples. One per world, on that world's random function */
export class NamesGenerator {
  private readonly random: Random;
  constructor(random: Random) {
    this.random = random;
  }

  /** A proper name of a river or a lake: off the chain of the base's waters or one of them as it is, as the list
   * or `mode` says; a place name where the base lists none */
  getWater(id: string, mode?: Corpus["mode"]): string {
    const base = NameBases.resolve(id);
    const waters = NameBases.watersOf(base);
    if (!waters) return mode === "pick" ? ra(this.random, base.places.names) : this.getBase(id);
    if ((mode ?? waters.mode) === "pick") return ra(this.random, waters.names);
    return this.coin(waters, base, waters.length ?? NameBases.placeLength(base));
  }

  // a new name off a corpus's chain, by the base's rules
  private coin(corpus: Corpus, base: NameBase, [min, max]: [number, number]): string {
    const walked = Corpora.draw(this.random, corpus.names, min, max);
    const name = NameBases.capitalize(applyRules(walked, NameBases.rulesOf(base)), base);
    return name.length < 2 ? ra(this.random, corpus.names) : name;
  }

  /** Generate a name with the base's Markov chain, with no doubled letters if `single` */
  getBase(id: string, min?: number, max?: number, single = false): string {
    const base = NameBases.resolve(id);
    if (!Corpora.chainOf(base.places.names)[""]) return ra(this.random, base.places.names);

    const [shortest, longest] = NameBases.placeLength(base);
    const w = Corpora.draw(this.random, base.places.names, min || shortest, max || longest);

    let name = NameBases.capitalize(applyRules(w, NameBases.rulesOf(base), single), base);

    // join the word if any part has only 1 letter
    if (name.split(" ").some((part) => part.length < 2))
      name = name
        .split(" ")
        .map((p, i) => (i ? p.toLowerCase() : p))
        .join("");

    if (name.length < 2) name = ra(this.random, base.places.names); // too short: one of the list as it is

    return name;
  }

  /** A short place name of a base */
  getBaseShort(id: string): string {
    const [shortest, longest] = NameBases.placeLength(NameBases.resolve(id));
    const min = shortest ? shortest - 1 : undefined;
    const max = longest && min ? Math.max(longest - 2, min) : undefined;
    return this.getBase(id, min, max, true);
  }

  /** The start of a place name, without the ending that makes it a town: what a people is called */
  getStem(id: string): string {
    for (let attempt = 0; ; attempt++) {
      const name = this.getBaseShort(id);
      const [word] = name.split(/[^\p{L}]+/u).sort((a, b) => b.length - a.length);
      const syllables = Corpora.syllables(word);
      let stem = "";
      for (const syllable of syllables.slice(0, -1)) if (stem.length < STEM_LENGTH) stem += syllable;
      if (Corpora.isSyllabic(word)) return stem || word;
      stem = Corpora.close(stem.toLowerCase(), NameBases.resolve(id).places.names);
      if (stem.replace(/[aeiouy]+$/, "").length > 2 || attempt > 8)
        return NameBases.capitalize((stem.length < MIN_CUT ? word : stem).toLowerCase(), NameBases.resolve(id));
    }
  }

  /** What a people of a base is called: the English demonym of a stem no culture of the map is called by */
  getPeople(id: string, taken: Set<string>): string {
    if (id === "robotic") {
      let name = ROBOTIC_PEOPLE;
      for (let n = 2; taken.has(name); n++) name = `${ROBOTIC_PEOPLE}-${n}`;
      return name;
    }
    for (let attempt = 0; ; attempt++) {
      const stem = this.getStem(id);
      const isSyllabic = Corpora.isSyllabic(stem);
      const name = isSyllabic ? stem : getDemonym(stem);
      if (((stem.length >= PEOPLE_NAME || isSyllabic) && !taken.has(name)) || attempt >= PEOPLE_TRIES) return name;
    }
  }
}

// bases whose state names take no suffix: Azgaar's classic fantasy bases (33–41) and the like
const FANTASY_BASES = new Set(["dark-elven", "goblin", "giant", "arachnid", "serpents", "gnome", "infernal", "celestial", "robotic", "sylvan", "northern"]);

/** A state's name from a place name and its base: endings unfit for a land cut, and a land suffix by the base */
export function stateName(random: Random, name: string, base: string): string {
  const P = (p: number) => random() < p;
  const vowel = (c: string) => isVowel(c);
  // exclude endings inappropriate for states name
  if (name.includes(" ")) name = capitalize(name.replace(/ /g, "").toLowerCase()); // don't allow multiword state names
  if (name.length > 6 && name.slice(-4) === "berg") name = name.slice(0, -4); // remove -berg for any
  if (name.length > 5 && name.slice(-3) === "ton") name = name.slice(0, -3); // remove -ton for any

  if (base === "ruthenian" && ["sk", "ev", "ov"].includes(name.slice(-2))) name = name.slice(0, -2);
  // remove -sk/-ev/-ov for Ruthenian
  else if (base === "japanese") return vowel(name.slice(-1)) ? name : name + "u";
  // Japanese ends on any vowel or -u
  else if (base === "arabic" && P(0.4))
    name = vowel(name.slice(0, 1).toLowerCase()) ? "Al" + name.toLowerCase() : "Al " + name; // Arabic starts with -Al

  // no suffix for fantasy bases
  if (FANTASY_BASES.has(base)) return name;

  // define if suffix should be used
  if (name.length > 3 && vowel(name.slice(-1))) {
    if (vowel(name.slice(-2, -1)) && P(0.85)) name = name.slice(0, -2);
    // 85% for vv
    else if (P(0.7)) name = name.slice(0, -1);
    // ~60% for cv
    else return name;
  } else if (P(0.4)) return name; // 60% for cc and vc

  // define suffix
  let suffix = "ia"; // standard suffix

  const rnd = random(),
    l = name.length;
  if (base === "italian" && rnd < 0.03 && l < 7) suffix = "terra";
  else if (base === "castillian" && rnd < 0.03 && l < 7) suffix = "terra";
  else if (base === "portuguese" && rnd < 0.03 && l < 7) suffix = "terra";
  else if (base === "french" && rnd < 0.03 && l < 7) suffix = "terre";
  else if (base === "german" && rnd < 0.5 && l < 7) suffix = "land";
  else if (base === "english" && rnd < 0.4 && l < 7) suffix = "land";
  else if (base === "nordic" && rnd < 0.3 && l < 7) suffix = "land";
  else if (base === "human-generic" && rnd < 0.1 && l < 7) suffix = "land";
  else if (base === "greek" && rnd < 0.1) suffix = "eia";
  else if (base === "finnic" && rnd < 0.35) suffix = "maa";
  else if (base === "hungarian" && rnd < 0.4 && l < 6) suffix = "orszag";
  else if (base === "turkish") suffix = rnd < 0.6 ? "yurt" : "eli";
  else if (base === "korean") suffix = "guk";
  else if (base === "chinese") suffix = " Guo";
  else if (base === "nahuatl") suffix = rnd < 0.5 && l < 6 ? "tlan" : "co";
  else if (base === "amazigh" && rnd < 0.8) suffix = "a";
  else if (base === "arabic" && rnd < 0.8) suffix = "a";

  return validateSuffix(name, suffix);
}

function validateSuffix(name: string, suffix: string): string {
  if (name.slice(-1 * suffix.length) === suffix) return name; // no suffix if name already ends with it
  const s1 = suffix.charAt(0);
  if (name.slice(-1) === s1) name = name.slice(0, -1); // remove name last letter if it's a suffix first letter
  if (isVowel(s1) === isVowel(name.slice(-1)) && isVowel(s1) === isVowel(name.slice(-2, -1))) name = name.slice(0, -1); // remove name last char if 2 last chars are the same type as suffix's 1st
  if (name.slice(-1) === s1) name = name.slice(0, -1); // remove name last letter if it's a suffix first letter
  return name + suffix;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Remove trailing vowels until the word is `minLength` long */
export const trimVowels = (string: string, minLength = 3) => {
  while (string.length > minLength && isVowel(Array.from(string).at(-1))) string = string.slice(0, -1);
  return string;
};

const ADJECTIVE_RULES: { probability: number; condition: RegExp; action: (noun: string) => string }[] = [
  { probability: 1, condition: / Guo$/, action: (noun) => noun.slice(0, -4) },
  { probability: 1, condition: /orsz[aá]g$/, action: (noun) => (noun.length < 9 ? `${noun}ian` : noun.slice(0, -6)) },
  { probability: 1, condition: /stan$/, action: (noun) => `${noun}i` },
  {
    probability: 1,
    condition: /land$/,
    action: (noun) => {
      if (noun.length > 9) return noun.slice(0, -4);
      const root = trimVowels(noun.slice(0, -4), 0);
      if (root.length < 4 || ![...root.toLowerCase()].some(isVowel)) return `${noun}ic`;
      return `${root}ish`;
    }
  },
  { probability: 1, condition: /que$/, action: (noun) => noun.replace(/que$/, "can") },
  { probability: 1, condition: /(?:shire|czyzna|[^aeiou]en)$/, action: (noun) => noun },
  { probability: 1, condition: /[^aeouy]e$/, action: (noun) => noun.replace(/i?e$/, "ian") },
  { probability: 1, condition: /a$/, action: (noun) => `${noun}n` },
  { probability: 1, condition: /o$/, action: (noun) => noun.replace(/o$/, "an") },
  { probability: 1, condition: /u$/, action: (noun) => `${noun}an` },
  { probability: 1, condition: /i$/, action: (noun) => `${noun}an` },
  { probability: 1, condition: /e$/, action: (noun) => `${noun}an` },
  { probability: 1, condition: /ay$/, action: (noun) => `${noun}an` },
  {
    probability: 1,
    condition: /os$/,
    action: (noun) => {
      const root = trimVowels(noun.slice(0, -2), 0);
      if (root.length < 3) return noun.slice(0, -1);
      return `${root}ian`;
    }
  },
  {
    probability: 1,
    condition: /es$/,
    action: (noun) => {
      const root = trimVowels(noun.slice(0, -2), 0);
      if (root.length > 7) return noun;
      return `${root}ian`;
    }
  },
  { probability: 0.8, condition: /l$/, action: (noun) => `${noun}ese` },
  { probability: 0.8, condition: /n$/, action: (noun) => `${noun}ese` },
  { probability: 0.8, condition: /ad$/, action: (noun) => `${noun}ian` },
  { probability: 0.8, condition: /an$/, action: (noun) => `${noun}ian` },
  { probability: 0.25, condition: /^[a-zA-Z]{6}$/, action: (noun) => `${trimVowels(noun.slice(0, -1))}ish` },
  { probability: 0.5, condition: /^[a-zA-Z]{0,7}$/, action: (noun) => `${trimVowels(noun)}an` }
];

/** The adjective of a land's name: Lahtia Lahtian. The same noun always takes the same adjective */
export function getAdjective(noun: string): string {
  if (/[ -]/.test(noun) && !/ Guo$/.test(noun)) return noun; // Martin's Castle Flood
  if (/^[\p{Lu}\d]{2,}$/u.test(noun)) return noun; // a code takes no ending: SDC Flood
  const random = seededRandom(`adjective|${noun}`); // off a sequence of its own: a name moves no other draw
  for (const rule of ADJECTIVE_RULES) if (rule.condition.test(noun) && random() < rule.probability) return rule.action(noun);
  return noun; // no rule applied, return noun as is
}

// what a people of a land is called in English, -ian or its forms after a vowel: Kefla Keflan, Toledo Toledan, Skar Skarian
function getDemonym(word: string): string {
  if (/(?<=.{3})(?:ian|ese|ish)$/.test(word)) return word; // one already, as Hessian
  const name = word.slice(0, -1) + word.slice(-1).normalize("NFD").replace(/\p{M}/gu, ""); // Lahtä is Lahtan
  if (/a$/.test(name)) return `${name}n`;
  if (/[iou]e$/.test(name)) return name.replace(/e$/, "an"); // Alainian, Peruan
  if (/[^aeiouy]e$/.test(name)) {
    const root = name.slice(0, -1);
    return [...root.toLowerCase()].some(isVowel) ? `${root}ian` : `${name}an`; // Spje keeps its only vowel: Spjean
  }
  if (/[^aeiou]y$/.test(name)) return `${name.slice(0, -1)}ian`;
  if (/o$/.test(name)) return `${name.slice(0, -1)}an`;
  if (isVowel(name.slice(-1))) return `${name}an`;
  return `${name}ian`;
}

/** A short code for a name, not one of `restricted`: Shwazen SH, Old Angshire OA */
export const abbreviate = (name: string, restricted: string[] = []) => {
  const parsed = name.replace("Old ", "O ").replace(/[()]/g, ""); // remove Old prefix and parentheses
  const words = parsed.split(" ");
  const letters = words.join("");

  let code = words.length === 2 ? words[0][0] + words[1][0] : letters.slice(0, 2);
  for (let i = 1; i < letters.length - 1 && restricted.includes(code); i++) {
    code = letters[0] + letters[i].toUpperCase();
  }
  return code;
};
