// How big and how fast is .zyxm if all of the synthetic world's geometry is stored in it?
import { generateWorld } from "../src/world/synth.ts";
import { serialize, feature, coords, frontmatter, section, str } from "../src/zyxm/serializer.ts";
import { parse } from "../src/zyxm/parser.ts";
import { validate } from "../src/zyxm/validator.ts";
import type { Node } from "../src/zyxm/model.ts";
const w = generateWorld({ seed: 4821 });
const kids: Node[] = [];
w.lands.forEach((l, i) => { kids.push(feature("landmass", [], { name: `l${i}`, children: coords(l.outer) })); l.holes.forEach((h, k) => kids.push(feature("sea", [["kind", "lake"]], { name: `l${i}_lake${k}`, children: coords(h) }))); });
w.rivers.forEach((r, i) => kids.push(feature("river", [], { name: `r${i}`, children: coords(r) })));
w.markers.forEach((m, i) => kids.push(feature(m.kind === 0 ? "settlement" : "marker", [["x", m.x.toFixed(1)], ["y", m.y.toFixed(1)], ["rank", String(m.tier + 1)]], { name: `m${i}` })));
w.labels.forEach((l) => kids.push(feature("label", [["", str(l.text)], ["x", l.x.toFixed(1)], ["y", l.y.toFixed(1)]])));
const doc = { front: frontmatter([["zyxm", "0.1"], ["name", "Synthetic"], ["level", "world"], ["seed", "4821"], ["size", "4096 x 2048"]]), body: [section("generated", [["seed", "4821"]], kids) as Node] };
let t = performance.now(); const text = serialize(doc); const ser = performance.now() - t;
t = performance.now(); const p = parse(text); const par = performance.now() - t;
t = performance.now(); const v = validate(p.doc); const val = performance.now() - t;
console.log(JSON.stringify({ vertices: w.stats.vertices + w.stats.riverVertices, bytes: text.length, MB: +(text.length / 1048576).toFixed(2), lines: text.split("\n").length, serializeMs: Math.round(ser), parseMs: Math.round(par), validateMs: Math.round(val), problems: p.problems.length + v.problems.length }));
