// M5 acceptance on the test maps (slice 5.5): Zoey's journey through Thettana and her city, linked to the
// chapter notes of Book 1. The additions are made with the engine's own edits, to a map's text given on
// stdin, so they can be applied both to a map as committed and to a working copy with other edits.
// Usage: node tools/bench/m5-acceptance.ts thettana|zyx < in.zyxm > out.zyxm
import fs from "node:fs";
import { parse } from "../../src/engine/format/parser.ts";
import { check } from "../../src/engine/format/validator.ts";
import { buildModel } from "../../src/engine/model/map.ts";
import { addToLayer, findStmt, setAttr } from "../../src/engine/format/edit.ts";
import { routeStatement } from "../../src/engine/journey.ts";
import { rewriteLinks } from "../../src/engine/links.ts";

const which = process.argv[2]; let t = fs.readFileSync(0, "utf8").replace(/\r\n/g, "\n");
const place = (id: string) => { const f = buildModel(parse(t).doc).features.find((x) => x.id === id); if (!f) throw new Error(`no ${id}`); return { name: id, x: f.points[0], y: f.points[1] }; };
// the chapters of Book 1 are notes called "Book 1 - Chapter N"
t = rewriteLinks(t, "note", (x) => (/^Chapter \d+$/.test(x) ? "Book 1 - " + x : null));
if (which === "thettana") {
  if (findStmt(t, "aurel")) t = setAttr(t, "aurel", "note", "[[Book 1 - Chapter 1]]");
  if (!/zoey_leaves is route/.test(t)) {
    const lines = routeStatement("zoey_leaves", "Zoey", [place("aurel"), place("harrow"), place("zyx")]);
    lines[0] = lines[0].replace('stops="aurel, harrow, zyx")', 'stops="aurel, harrow, zyx", part=1)').replace('stops="aurel, harrow, zyx"):', 'stops="aurel, harrow, zyx", part=1):');
    t = addToLayer(t, "journeys", lines);
  }
} else if (which === "zyx") {
  if (!/zoey_arrives is route/.test(t)) {
    const lines = routeStatement("zoey_arrives", "Zoey", [place("arrival"), place("inn")]);
    lines[0] = lines[0].replace('stops="arrival, inn"):', 'stops="arrival, inn", part=2):');
    t = addToLayer(t, "journeys", lines);
  }
} else { console.error("usage: m5-acceptance.ts thettana|zyx < in > out"); process.exit(2); }
const errors = check(t).problems.filter((p) => p.severity === "error");
if (errors.length) console.error(`${which}: ${errors.length} error(s) after the additions (from before them?): ${errors.map((e) => `${e.line}: ${e.code}`).join(", ")}`);
process.stdout.write(t);
