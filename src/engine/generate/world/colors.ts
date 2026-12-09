// Adapted from Azgaar's Fantasy Map Generator: src/utils/color-utils.ts (`C_12`, `getColors`, `getRandomColor`,
// `getMixedColor`) and the colour choices of states-generator.ts (`assignColors`), religions-generator.ts
// (`getReligionColor`) and provinces-generator.ts (MIT; notice in THIRD-PARTY-NOTICES.md). Changes (ADR 0009, issue
// #9): Math.random is the step's random function; d3's rainbow scale, colour interpolation and `brighter` are
// written out here as plain HSL and RGB arithmetic of our own, so the hues are close to Azgaar's, not equal.

import type { Random } from "../random.ts";

/** Azgaar's 12 distinct pastel colours, for the first cultures */
const C_12 = ["#dababf", "#fb8072", "#80b1d3", "#fdb462", "#b3de69", "#fccde5", "#c6b9c1", "#bc80bd", "#ccebc5", "#ffed6f", "#8dd3c7", "#eb8de7"];
/** States' base colours (Azgaar: d3.schemeSet2) */
const STATE_COLORS = ["#66c2a5", "#fc8d62", "#8da0cb", "#e78ac3", "#a6d854", "#ffd92f"];

const toRgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const toHex = ([r, g, b]: number[]) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

/** A colour of a rainbow from 0 to 1: a bright hue (ours, after d3's interpolateRainbow) */
export function rainbow(t: number): string {
  t -= Math.floor(t);
  const h = (t * 360 + 260) % 360, s = 0.75, l = 0.55 + 0.1 * Math.cos(t * Math.PI * 2);
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

/** A random bright colour */
export const getRandomColor = (random: Random) => rainbow(random());

/** A colour mixed with a random one (`mix` 0 to 1) and brightened (`bright`, as d3's brighter: × 0.7^-bright) */
export function getMixedColor(random: Random, color: string | undefined, mix = 0.2, bright = 0.3): string {
  const a = toRgb(color && color[0] === "#" ? color : getRandomColor(random)), b = toRgb(getRandomColor(random));
  const k = Math.pow(1 / 0.7, bright);
  return toHex(a.map((v, i) => (v + (b[i] - v) * mix) * k));
}

/** `count` distinct colours: Azgaar's 12 pastels first, then rainbow hues; shuffled */
export function getColors(random: Random, count: number): string[] {
  const colors = Array.from({ length: count }, (_, i) => (i < 12 ? C_12[i] : rainbow((i - 12) / Math.max(1, count - 12))));
  for (let i = colors.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [colors[i], colors[j]] = [colors[j], colors[i]]; }
  return colors;
}

/** States' colours (Azgaar's `assignColors`): each takes a base colour none of its neighbours has; a base colour
 * used again is mixed a little, so no two states look the same */
export function stateColors(random: Random, states: { i: number; neighbors?: number[] }[]): string[] {
  const out: string[] = []; const colors = [...STATE_COLORS];
  for (const s of states) {
    if (!s.i) continue;
    out[s.i] = colors.find((c) => (s.neighbors ?? []).every((n) => out[n] !== c)) ?? getRandomColor(random);
    colors.push(colors.shift()!);
  }
  for (const c of STATE_COLORS) {
    const same = states.filter((s) => s.i && out[s.i] === c);
    same.forEach((s, k) => { if (k) out[s.i] = getMixedColor(random, c); });
  }
  return out;
}

/** Colours of the cultures, states, provinces and religions, as Azgaar gives them; on a random sequence of their
 * own, after everything else, so they move no other roll */
export function assignColors(w: import("./context.ts").World, random: Random): void {
  const { cultures, states, provinces, religions } = w.pack;
  const live = cultures.filter((c) => c.i);
  const cc = getColors(random, live.length); live.forEach((c, k) => (c.color = cc[k]));
  const sc = stateColors(random, states); for (const s of states) if (s.i) s.color = sc[s.i];
  for (const p of provinces) if (p?.i) p.color = getMixedColor(random, states[p.state]?.color);
  for (const r of religions) {
    if (!r.i) continue;
    const culture = cultures[r.culture];
    if (!culture?.i) r.color = getRandomColor(random);
    else if (r.type === "Folk") r.color = culture.color;
    else if (r.type === "Heresy") r.color = getMixedColor(random, culture.color, 0.35, 0.2);
    else if (r.type === "Cult") r.color = getMixedColor(random, culture.color, 0.5, 0);
    else r.color = getMixedColor(random, culture.color, 0.25, 0.4);
  }
}
