// Adapted from Azgaar's Fantasy Map Generator: src/model/society/names/corpora.ts and the `isVowel` and
// `seededRandom` helpers of src/utils/language-utils.ts and src/utils/probability-utils.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). Changes (ADR 0009): the walk takes its random function as an argument instead of
// reading Math.random; a redraw runs on a random function seeded by its own key, as Azgaar's `seeded` does.
// Kept: the Markov chain of pseudo-syllables, the draw that prefers words that sound like their list, and
// `close`. Left out: what only the meaning layer uses (isFamiliar, cut, mineEndings), see issue #5.
import type { Random } from "../random.ts";

/** The syllables that may follow a letter, or start a word under "" */
type MarkovChain = Record<string, string[]>;

/** What the words of a corpus sound like: the letters they put together and the consonants they close in */
interface Sounds {
  words: Set<string>;
  triples: Set<string>;
  ends: Set<string>;
}

const VOWELS = `aeiouyɑ'əøɛœæɶɒɨɪɔɐʊɤɯаоиеёэыуюяàèìòùỳẁȁȅȉȍȕáéíóúýẃőűâêîôûŷŵäëïöüÿẅãẽĩõũỹąęįǫųāēīōūȳăĕĭŏŭǎěǐǒǔȧėȯẏẇạẹịọụỵẉḛḭṵṳ`;
export const isVowel = (c: string | undefined): boolean => c !== undefined && c !== "" && VOWELS.includes(c);

/** A random function seeded by a text: a redraw of a name moves no other random sequence */
export function seededRandom(seed: string): Random {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let roll = Math.imul(state ^ (state >>> 15), state | 1);
    roll ^= roll + Math.imul(roll ^ (roll >>> 7), roll | 61);
    return ((roll ^ (roll >>> 14)) >>> 0) / 0x100000000;
  };
}

/** One of the items, each as likely */
export const ra = <T>(random: Random, array: ArrayLike<T>): T => array[Math.floor(random() * array.length)];

const SYLLABIC = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

export const MIN_CUT = 3; // a name cut short keeps this many letters
const REDRAWS = 12; // how many times a word that does not sound like its corpus is walked anew
const WALK_STEPS = 20; // parts a walk takes at most

/** All by list, so a list is replaced, never edited in place */
class CorporaModule {
  private readonly chains = new WeakMap<readonly string[], MarkovChain>();
  private readonly sounds = new WeakMap<readonly string[], Sounds>();

  isSyllabic(word: string): boolean {
    return SYLLABIC.test(word);
  }

  /** The chain of a corpus; a list with no words in it has none to start with */
  chainOf(names: readonly string[]): MarkovChain {
    let chain = this.chains.get(names);
    if (!chain) {
      chain = this.calculateChain(names);
      this.chains.set(names, chain);
    }
    return chain;
  }

  /** A word off a chain that sounds like its corpus: one that does not is walked anew, on a random sequence of its
   * own, and the closest of the words is taken */
  draw(random: Random, names: readonly string[], min: number, max: number): string {
    const chain = this.chainOf(names);
    let word = this.walkChain(random, chain, min, max);
    if (this.isSyllabic(word)) return word;
    const first = word;
    let best = this.strangeness(word, names);
    for (let n = 1; best && n <= REDRAWS; n++) {
      const other = this.walkChain(seededRandom(`${first}|${n}`), chain, min, max);
      const strangeness = other.length < min ? Infinity : this.strangeness(other, names);
      if (strangeness < best) [word, best] = [other, strangeness];
    }
    return word;
  }

  // how many times a word puts three letters together as no word of the corpus does; a word of the corpus itself is one off
  private strangeness(word: string, names: readonly string[]): number {
    const { triples, words } = this.soundsOf(names);
    let strange = words.has(word) ? 1 : 0;
    for (const triple of triplesOf(word)) if (!triples.has(triple)) strange++;
    return strange;
  }

  private soundsOf(names: readonly string[]): Sounds {
    let sounds = this.sounds.get(names);
    if (!sounds) {
      const words = names.map((name) => name.trim().toLowerCase());
      const ends = words.flatMap((word) => word.split(/[^\p{L}]+/u)).map(closingOf);
      sounds = { words: new Set(words), triples: new Set(words.flatMap(triplesOf)), ends: new Set(ends) };
      this.sounds.set(names, sounds);
    }
    return sounds;
  }

  /** The start of a name with no more consonants at its end than the names close in */
  close(start: string, names: readonly string[]): string {
    if (this.isSyllabic(start)) return start;
    const { ends } = this.soundsOf(names);
    let closed = start;
    while (closed.length > 2 && closingOf(closed) && !ends.has(closingOf(closed))) closed = closed.slice(0, -1);
    return closed.length >= MIN_CUT || start.length < MIN_CUT ? closed : start;
  }

  // from a word's start until the word ends between the lengths given, or grows too long
  private walkChain(random: Random, chain: MarkovChain, min: number, max: number): string {
    let choices = chain[""]; // what may come next
    let part = ra(random, choices);
    let word = "";
    for (let step = 0; step < WALK_STEPS; step++) {
      if (part === "") {
        if (word.length >= min) break;
        [word, choices] = ["", chain[""]]; // ended too short: start again
      } else if (word.length + part.length > max) {
        if (word.length < min) word += part;
        break;
      } else choices = chain[part[part.length - 1]] || chain[""];

      word += part;
      part = ra(random, choices);
    }

    return /['\- ]$/.test(word) ? word.slice(0, -1) : word; // a name ends in a letter
  }

  private calculateChain(names: readonly string[]): MarkovChain {
    const chain: MarkovChain = {};

    for (const name of names) {
      let prev = ""; // the letter a syllable follows; a word ends in an empty syllable
      for (const syllable of [...this.syllables(name), ""]) {
        chain[prev] ??= [];
        chain[prev].push(syllable);
        prev = syllable[syllable.length - 1];
      }
    }

    return chain;
  }

  /** Split a name into the pseudo-syllables the chain is made of */
  syllables(rawName: string): string[] {
    const name = rawName.trim().toLowerCase();
    const basic = !/[^\x20-\x7e]/.test(name); // basic printable ASCII chars and English rules can be applied
    const syllables: string[] = [];

    for (let i = 0; i < name.length; i += syllables[syllables.length - 1].length) {
      let syllable = "";
      let v = 0; // 0 if no vowels in syllable

      for (let c = i; name[c] && syllable.length < 5; c++) {
        const that = name[c],
          next = name[c + 1]; // next char
        syllable += that;
        if (syllable === " " || syllable === "-") break; // syllable starts with space or hyphen
        if (!next || next === " " || next === "-") break; // no need to check
        if (SYLLABIC.test(that) || SYLLABIC.test(next)) break; // CJK character is a syllable on its own

        if (isVowel(that)) v = 1; // check if letter is vowel

        // do not split some diphthongs
        if (that === "y" && next === "e") continue; // 'ye'
        if (basic) {
          // English-like
          if (that === "o" && next === "o") continue; // 'oo'
          if (that === "e" && next === "e") continue; // 'ee'
          if (that === "a" && next === "e") continue; // 'ae'
          if (that === "c" && next === "h") continue; // 'ch'
        }

        if (v && isVowel(name[c + 2])) break; // syllable has vowel and additional vowel is expected soon
      }

      syllables.push(syllable);
    }

    return syllables;
  }
}

const triplesOf = (word: string) => {
  const ended = `^${word}$`;
  const triples: string[] = [];
  for (let i = 0; i + 3 <= ended.length; i++) triples.push(ended.slice(i, i + 3));
  return triples;
};

// the consonants a word closes in
const closingOf = (word: string) => {
  let start = word.length;
  while (start > 0 && !isVowel(word[start - 1])) start--;
  return word.slice(start);
};

export const Corpora = new CorporaModule();
