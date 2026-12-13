// ADR 0006 experiment (M3 slice 3.6): do hand edits of generated features survive regeneration?
// 1. Generate Thettana and write ~50 overrides of every kind, as the editor writes them.
// 2. Regenerate after a change: none, an intent line, a generator change (a finer cell graph, as a
//    tuning change would shift every shape a little), an authored edit elsewhere, a new seed.
// 3. For each override: the feature it was written for, found again in the new generation by shape
//    (the "true" target), against the feature the matching rule picks. Count correct, wrong and orphaned.
// Usage: node tools/bench/m3-overrides.ts   (writes ZyxMapsDocs/milestones/m3-data/overrides.json)
import fs from "node:fs";
import path from "node:path";
import pc from "polygon-clipping";
import { parse } from "../../src/engine/format/parser.ts";
import { check } from "../../src/engine/format/validator.ts";
import { buildModel, type Feature, type MapModel } from "../../src/engine/model/map.ts";
import { generate, matchOverride, withGenerated, type MatchRule } from "../../src/engine/generate/pipeline.ts";
import { addLabel, addLine, addStamps, deleteFeatureOnMap, moveFeature, moveVertex, paintFeatures, renameFeature, rerankFeature, type EditResult } from "../../src/engine/format/featureEdit.ts";
import { distanceToLine } from "../../src/engine/geometry/line.ts";
import type { Stmt } from "../../src/engine/format/ast.ts";

const say = (...parts: unknown[]) => process.stdout.write(parts.join(" ") + "\n");
const ROOT = path.resolve(import.meta.dirname, "../..");
const BASE = fs.readFileSync(path.join(ROOT, "tests/fixtures/TestMaps/Thettana/thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
const model = (t: string) => buildModel(parse(t).doc);
const ok = (r: EditResult) => { if ("refused" in r) throw new Error(r.refused); return r.text; };

// ---- 0. the author's own edits made with the M3 tools: fixed inputs that must come back unchanged
const own = (t: string) => model(t).features;
let authoredText = BASE;
authoredText = ok(paintFeatures(authoredText, own(authoredText), "land", [3500, 1400, 3600, 1420], 40, [4096, 2048]));         // a painted island
authoredText = ok(paintFeatures(authoredText, own(authoredText), "land", [2040, 420, 2090, 420], 12, [4096, 2048]));           // Cape Vell grown
authoredText = ok(paintFeatures(authoredText, own(authoredText), "region", [1300, 200, 1500, 260], 60, [4096, 2048]));         // a region on Aurelan
authoredText = addLine(authoredText, "river", [1250, 300, 1270, 380, 1300, 450]).text;                                    // a hand-drawn river
authoredText = addLine(authoredText, "border", [1200, 150, 1260, 500], [["kind", "regional"]]).text;                      // a border
authoredText = (addStamps(authoredText, own(authoredText), "mountain", undefined, 24, [1400, 400, 1430, 410, 1460, 405]) as { text: string }).text; // stamps
authoredText = addLabel(authoredText, "The Shallows", [1400, 640]).text;                                                  // a label
authoredText = addLabel(authoredText, "Silver Coast", [1000, 500, 1100, 480, 1200, 500]).text;                           // a curved label

// ---- 1. the edits
const m0 = model(authoredText); const gen0 = generate(m0); const shown0 = withGenerated(m0, gen0);
const gens = (type: string) => shown0.features.filter((f) => f.section === "generated" && f.type === type);
// distinct targets: `n` features spread evenly over the list, then handed out to the edits in turn
const spread = <T,>(xs: T[], n: number) => Array.from({ length: Math.min(n, xs.length) }, (_, i) => xs[Math.floor((i * xs.length) / Math.min(n, xs.length))]);
const lists = new Map<string, Feature[]>(); let cursor = new Map<string, number>();
const pick = (type: string, n: number) => { const l = lists.get(type)!; const c = cursor.get(type) ?? 0; cursor.set(type, c + n); return l.slice(c, c + n); };
type Planned = { kind: string; target: Feature; apply: (t: string, f: Feature) => string };
const plan: Planned[] = [];
for (const [type, n] of [["settlement", 15], ["river", 13], ["forest", 9], ["road", 8], ["sea", 3]] as const) lists.set(type, spread(gens(type), n));
pick("settlement", 8).forEach((f, i) => plan.push({ kind: "rename settlement", target: f, apply: (t) => ok(renameFeature(t, f, `Town ${i + 1}`)) }));
pick("settlement", 4).forEach((f) => plan.push({ kind: "move settlement", target: f, apply: (t) => ok(moveFeature(t, f, 12, -8)) }));
pick("settlement", 3).forEach((f) => plan.push({ kind: "delete settlement", target: f, apply: (t) => ok(deleteFeatureOnMap(t, f)) }));
pick("river", 4).forEach((f, i) => plan.push({ kind: "rename river", target: f, apply: (t) => ok(renameFeature(t, f, `River ${i + 1}`)) }));
pick("river", 3).forEach((f) => plan.push({ kind: "delete river", target: f, apply: (t) => ok(deleteFeatureOnMap(t, f)) }));
pick("river", 3).forEach((f) => plan.push({ kind: "rerank river", target: f, apply: (t) => ok(rerankFeature(t, f, 2)) }));
pick("river", 3).forEach((f) => plan.push({ kind: "reshape river", target: f, apply: (t) => ok(moveVertex(t, f, 1, f.points[2] + 6, f.points[3] + 6)) }));
pick("forest", 5).forEach((f, i) => plan.push({ kind: "rename forest", target: f, apply: (t) => ok(renameFeature(t, f, `Wood ${i + 1}`)) }));
pick("forest", 2).forEach((f) => plan.push({ kind: "delete forest", target: f, apply: (t) => ok(deleteFeatureOnMap(t, f)) }));
pick("forest", 2).forEach((f) => plan.push({ kind: "reshape forest", target: f, apply: (t) => ok(moveVertex(t, f, 0, f.points[0] + 10, f.points[1])) }));
pick("road", 4).forEach((f, i) => plan.push({ kind: "rename road", target: f, apply: (t) => ok(renameFeature(t, f, `Road ${i + 1}`)) }));
pick("road", 4).forEach((f) => plan.push({ kind: "delete road", target: f, apply: (t) => ok(deleteFeatureOnMap(t, f)) }));
pick("sea", 3).forEach((f, i) => plan.push({ kind: "rename lake", target: f, apply: (t) => ok(renameFeature(t, f, `Lake ${i + 1}`)) }));
void cursor;
let edited = authoredText; for (const p of plan) edited = p.apply(edited, p.target);
const authoredBefore = own(edited).filter((f) => f.section === "layer" && f.points.length).map((f) => ({ id: f.id, type: f.type, points: f.points.join(" "), label: f.label }));
const errors = check(edited).problems.filter((p) => p.severity === "error");
if (errors.length) throw new Error("the edited file has errors: " + JSON.stringify(errors.slice(0, 3)));
const overrides = model(edited).pendingOverrides;
// each override, with the feature it was written for
const targetOf = new Map<Stmt, Feature>(); for (const o of overrides) { const p = plan.find((q) => q.target.id === o.name); if (p) targetOf.set(o, p.target); }

// ---- 2. the "true" target after regeneration: the same feature found by its shape
const D = Math.max(m0.width, m0.height); const near = D * 0.01; // 1 % of the map
const ring = (p: number[]) => { const r: [number, number][] = []; for (let i = 0; i < p.length; i += 2) r.push([p[i], p[i + 1]]); r.push(r[0]); return r; };
const area = (mp: number[][][][]) => { let a = 0; for (const poly of mp) for (const [k, r] of poly.entries()) { let s = 0; for (let i = 0; i + 1 < r.length; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; a += (k ? -1 : 1) * Math.abs(s / 2); } return a; };
const meanDist = (a: number[], b: number[]) => { let s = 0, n = 0; for (let i = 0; i < a.length; i += 2) { s += distanceToLine(a[i], a[i + 1], b); n++; } return s / Math.max(1, n); };
function sameFeature(f: Feature, cands: Feature[]): Feature | undefined {
  let best: Feature | undefined, score = Infinity;
  for (const c of cands) {
    if (c.type !== f.type || c.kind !== f.kind) continue;
    let s = Infinity;
    if (f.kind === "point") { const d = Math.hypot(c.points[0] - f.points[0], c.points[1] - f.points[1]); if (d < near) s = d; }
    else if (f.kind === "line") { // close in shape: within 1.5 % of the map, and within a third of its length for short lines
      let L = 0; for (let i = 2; i < f.points.length; i += 2) L += Math.hypot(f.points[i] - f.points[i - 2], f.points[i + 1] - f.points[i - 1]);
      const lim = Math.min(near * 1.5, L / 3); const d = Math.max(meanDist(f.points, c.points), meanDist(c.points, f.points)); if (d < lim) s = d / lim;
    }
    else { try { const A = [ring(f.points)], B = [ring(c.points)]; const i = area(pc.intersection(A, B)), u = area(pc.union(A, B)); if (u > 0 && i / u > 0.3) s = 1 - i / u; } catch { /* not comparable */ } }
    if (s < score) { score = s; best = c; }
  }
  return best;
}

// ---- 3. regenerate under each change and count
type Change = { name: string; text: (t: string) => string; opts?: { cells?: number }; touches?: string[] };
const changes: Change[] = [
  { name: "same inputs", text: (t) => t },
  { name: "one intent line changed", text: (t) => t.replace('"Cold, empty tundra in the far south."', '"Wet, windy moorland in the far south."') },
  { name: "generator change (cell graph 10 % finer)", text: (t) => t, opts: { cells: 11000 } },
  { name: "authored edit elsewhere (Harrow moved, a river drawn)", touches: ["harrow"], text: (t) => t.replace(/harrow is settlement\(name="Harrow", kind=town, x=[\d.]+, y=[\d.]+\)/, 'harrow is settlement(name="Harrow", kind=town, x=1180, y=900)').replace("water is layer():\n", "water is layer():\n  drawn_river is river():\n    1300,250 1340,330 1330,420\n") },
  { name: "new seed", text: (t) => t.replace(/^seed: \d+/m, "seed: 777") },
];
const RULES: [string, MatchRule][] = [["M2 rule: one point, nearest within 2 %", { middleOnly: true }], ["one point, lines ranked by their middle", { middleOnly: true, lineMiddleWeight: 0.5 }], ["lines by start, middle and end (adopted)", {}], ["the same, points within 1 %", { pointTolerance: D * 0.01 }]];
const report: Record<string, unknown>[] = [];
for (const [ruleName, rule] of RULES) { say(`\n== ${ruleName}`);
for (const ch of changes) {
  const text = ch.text(edited); const m1 = model(text);
  const t0 = performance.now(); const gen1 = generate(m1, ch.opts ?? {}); const tGen = performance.now() - t0;
  const fresh = withGenerated({ ...m1, pendingOverrides: [] }, gen1).features.filter((f) => f.section === "generated");
  const t1 = performance.now(); withGenerated(m1, gen1); const tMatch = performance.now() - t1;
  const counts = { correct: 0, wrongFeature: 0, standIn: 0, orphanedCorrectly: 0, lost: 0 }; const byKind: Record<string, typeof counts> = {}; const wrong: string[] = [];
  for (const o of overrides) {
    const target = targetOf.get(o)!; const kind = plan.find((p) => p.target === target)!.kind;
    const truth = sameFeature(target, fresh); const got = matchOverride(o, fresh, D * 0.02, rule);
    const k = !got ? (truth ? "lost" : "orphanedCorrectly") : !truth ? "standIn" : got === truth ? "correct" : "wrongFeature";
    counts[k]++; (byKind[kind] ??= { correct: 0, wrongFeature: 0, standIn: 0, orphanedCorrectly: 0, lost: 0 })[k]++;
    if (k === "wrongFeature" || k === "lost") wrong.push(`${kind} ${o.name}: ${k} (true ${truth?.id ?? "-"}, got ${got?.id ?? "-"})`);
  }
  // compared by content: unnamed features (labels) are known by their line, which moves when lines are added above them
  const afterFs = withGenerated(m1, gen1).features.filter((f) => f.section === "layer"); // names the author gave must stay; generated ones may differ
  const kept = (a: { type: string; label: string; points: string }) => afterFs.some((f) => f.type === a.type && f.points.join(" ") === a.points && (!a.label || f.label === a.label));
  const changedOwn = authoredBefore.filter((a) => !(ch.touches ?? []).includes(a.id)).filter((a) => !kept(a));
  const authoredKept = authoredBefore.length - (ch.touches ?? []).length - changedOwn.length;
  if (changedOwn.length) say("    authored changed:", changedOwn.map((a) => a.id).join(", "));
  const sameIds = overrides.filter((o) => { const truth = sameFeature(targetOf.get(o)!, fresh); return truth && truth.id === o.name; }).length;
  report.push({ rule: ruleName, change: ch.name, overrides: overrides.length, authored: authoredBefore.length - (ch.touches ?? []).length, authoredUnchanged: authoredKept, ...counts, targetsKeptTheirId: sameIds, byKind, wrong, generateMs: Math.round(tGen), applyOverridesMs: Math.round(tMatch * 10) / 10 });
  say(`${ch.name.padEnd(56)} correct ${counts.correct}  wrong ${counts.wrongFeature}  stand-in ${counts.standIn}  orphaned ${counts.orphanedCorrectly}  lost ${counts.lost}  authored ${authoredKept}/${authoredBefore.length - (ch.touches ?? []).length}  (ids kept ${sameIds}, overrides applied in ${tMatch.toFixed(1)} ms)`);
  for (const w of wrong) say("   ", w);
} }
const out = path.join(ROOT, "ZyxMapsDocs/milestones/m3-data/overrides.json");
fs.writeFileSync(out, JSON.stringify({ map: "Thettana", overrides: overrides.length, kinds: [...new Set(plan.map((p) => p.kind))], results: report }, null, 1));
say("wrote", path.relative(ROOT, out));
void ({} as MapModel);
