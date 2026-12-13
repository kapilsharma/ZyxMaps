// M4 acceptance on the test maps (slice 4.5):
// 1. Zoey Nyxx's city (cities/zyx.zyxm, hand-made in M1) is brought in step with Thettana as shown
//    (its generated content included), with the same engine code as the editor's Refresh.
// 2. A district map under it, Old Town (districts/old-town.zyxm), is made as the Sub-map tool makes it.
// 3. The outlines are measured: every inherited vertex, taken back to the parent's units, against the
//    parent's own geometry, in screen pixels at the zoom where the view switches levels.
// Usage: node tools/bench/m4-acceptance.ts   (writes the test maps and ZyxMapsDocs/milestones/m4-data/align.json)
import fs from "node:fs";
import path from "node:path";
import { parse } from "../../src/engine/format/parser.ts";
import { check } from "../../src/engine/format/validator.ts";
import { buildModel, type Feature, type MapModel } from "../../src/engine/model/map.ts";
import { generate, withGenerated } from "../../src/engine/generate/pipeline.ts";
import { addSubmapLine, inheritedInfo, inheritedUpToDate, newSubmapText, refreshInherited, type Area } from "../../src/engine/submap.ts";
import { distanceToLine } from "../../src/engine/geometry/line.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const DIR = path.join(ROOT, "ZyxMapsDocs/TestMaps/Thettana");
const read = (p: string) => fs.readFileSync(path.join(DIR, p), "utf8").replace(/\r\n/g, "\n");
const write = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(DIR, p)), { recursive: true }); fs.writeFileSync(path.join(DIR, p), t); };
const model = (t: string) => buildModel(parse(t).doc);
const shown = (t: string): MapModel => { const m = model(t); return m.level === "world" || m.level === "region" ? withGenerated(m, generate(m)) : m; };
const errors = (t: string) => check(t).problems.filter((p) => p.severity === "error");

// 1. the city, in step with Thettana
const th = shown(read("thettana.zyxm"));
let zyx = read("cities/zyx.zyxm");
const wasInStep = inheritedUpToDate(zyx, th, 2560);
const r = refreshInherited(zyx, th, 2560)!;
zyx = r.text;
if (errors(zyx).length) throw new Error("zyx: " + JSON.stringify(errors(zyx)));

// 2. Old Town, a district of the city: the area around the old town's outline
const OLD_TOWN: Area = [660, 40, 640, 600];
let district = fs.existsSync(path.join(DIR, "districts/old-town.zyxm")) ? read("districts/old-town.zyxm") : null;
const city = shown(zyx);
if (!district) {
  district = newSubmapText(city, OLD_TOWN, { name: "Old Town", level: "district", parentLink: "zyx", childLink: "old-town", seed: 1201 });
  district = district.replace(/\n$/, "\n\n# Zoey's first night in the city: the inn and the streets around it are hers to draw.\n");
} else district = refreshInherited(district, city, model(district).width)!.text;
if (!/\nsubmap\(map=\[\[old-town\]\]/.test(zyx)) zyx = addSubmapLine(zyx, "old-town", OLD_TOWN, "district");
if (errors(district).length) throw new Error("old-town: " + JSON.stringify(errors(district)));
write("cities/zyx.zyxm", zyx); write("districts/old-town.zyxm", district);

// 3. alignment at the switch, for both links
const VIEW = [1600, 922]; // the map view in the bench (CSS px)
function align(parent: MapModel, childText: string) {
  const info = inheritedInfo(childText)!; const child = model(childText); const k = info.scale; const a = info.area;
  const fit = Math.min(VIEW[0] / child.width, VIEW[1] / child.height); // the child just fits the view: the switch
  const onEdge = (x: number, y: number) => Math.min(Math.abs(x), Math.abs(y), Math.abs(x - child.width), Math.abs(y - child.height)) < 0.06;
  const per: Record<string, { n: number; max: number; sum: number }> = {};
  for (const f of child.features.filter((x) => x.section === "inherited")) {
    const pf = parent.features.filter((g: Feature) => g.type === f.type && (g.kind === "line" || g.kind === "area"));
    for (let i = 0; i < f.points.length; i += 2) {
      const x = f.points[i], y = f.points[i + 1]; if (onEdge(x, y)) continue; // cut by the area: not a point of the parent's outline
      const px = x / k + a[0], py = y / k + a[1];
      let d = Infinity; for (const g of pf) d = Math.min(d, distanceToLine(px, py, g.kind === "area" ? [...g.points, g.points[0], g.points[1]] : g.points));
      const s = (per[f.type] ??= { n: 0, max: 0, sum: 0 }); s.n++; s.max = Math.max(s.max, d); s.sum += d;
    }
  }
  const toPx = fit * k; // parent units to screen px at the switch
  return { child: child.name, k, switchScale: { childPxPerUnit: Math.round(fit * 1000) / 1000, parentPxPerUnit: Math.round(toPx * 100) / 100 },
    byType: Object.fromEntries(Object.entries(per).map(([t, s]) => [t, { vertices: s.n, maxPx: Math.round(s.max * toPx * 1000) / 1000, meanPx: Math.round((s.sum / s.n) * toPx * 1000) / 1000 }])) };
}
const report = { zyxWasInStep: wasInStep, zyxChanged: r.changed, links: [align(th, zyx), align(model(zyx), district)] };
fs.writeFileSync(path.join(ROOT, "ZyxMapsDocs/milestones/m4-data/align.json"), JSON.stringify(report, null, 1));
process.stdout.write(JSON.stringify(report, null, 1) + "\n");
