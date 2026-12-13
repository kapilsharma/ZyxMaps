// zyxm: check and render .zyxm maps without Obsidian (A4), for people and AI agents.
//   node tools/zyxm.ts check <file.zyxm>... [--json]
//   node tools/zyxm.ts refresh <child.zyxm>   (copy the parent's outlines into a child map's inherited section)
//   node tools/zyxm.ts render <file.zyxm> [-o out.svg] [--width 1600] [--all-ranks] [--area "x y w h"] [--style parchment] [--no-generate]
// render shows the map as the plugin does: generated (world, region and city maps), in its style or its
// project's. Problems print as `file:line:column: severity code: message`, like `zyxd check`.
// Exit code: 0 when there are no errors, 1 when any file has an error, 2 for wrong usage.
import fs from "node:fs";
import path from "node:path";
import { check, formatProblems } from "../src/engine/format/validator.ts";
import { buildModel, type MapModel } from "../src/engine/model/map.ts";
import { generateRegion } from "../src/engine/generate/region.ts";
import { isWorldRegion, parentPart } from "../src/engine/generate/parent-part.ts";
import { renderSvg } from "../src/engine/export/svg.ts";
import { resolveMapLink, checkProjectFile, PROJECT_EXT } from "../src/engine/project.ts";
import { generate, generatesAt, withGenerated } from "../src/engine/generate/pipeline.ts";
import { generateCity } from "../src/engine/generate/city.ts";
import { toResult } from "../src/engine/generate/result.ts";
import { parse } from "../src/engine/format/parser.ts";
import { inheritedInfo, refreshInherited } from "../src/engine/submap.ts";
import { STYLE_NAMES, styleNamed } from "../src/engine/style.ts";
import { lockProblems, lockedPath, readSnapshot, type Snapshot } from "../src/engine/lock.ts";

const USAGE = "usage: zyxm check <file.zyxm>... [--json]\n       zyxm refresh <child.zyxm>\n       zyxm render <file.zyxm> [-o out.svg] [--width 1600] [--all-ranks] [--area \"x y w h\"] [--style atlas|parchment] [--no-generate]";

/** A map as the plugin shows it: the file, with its generated content for the levels that generate. */
function shownModel(file: string, text = fs.readFileSync(file, "utf8")): MapModel {
  const m = buildModel(parse(text).doc);
  if (!generatesAt(m.level) || m.empty) return m; // generation: none: nothing is generated
  const snap = m.locked ? snapshotOf(file) : null; // a locked map: its snapshot (ADR 0008)
  if (snap) return withGenerated(m, snap);
  const pf = m.level === "region" && m.parent && m.area ? parentFileOf(file, m.parent) : null;
  if (pf) { // a region of a generated world: drawn from the parent as it is shown (ADR 0011)
    const parent = buildModel(parse(fs.readFileSync(pf, "utf8")).doc);
    if (isWorldRegion(m, parent)) return withGenerated(m, generateRegion(m, parentPart(shownModel(pf), m.area!, m.width, m.height)));
  }
  return withGenerated(m, m.level === "city" ? generateCity(m) : toResult(generate(m)));
}
/** A map's parent file, from its parent: link, or null when it cannot be found */
function parentFileOf(file: string, link: string): string | null {
  const { paths, rel } = projectPaths(file); const res = resolveMapLink(link, rel, paths);
  return res.path ? path.join(path.dirname(path.resolve(file)), path.relative(path.dirname(rel), res.path)) : null;
}
function snapshotOf(file: string): Snapshot | null {
  const p = lockedPath(file); return fs.existsSync(p) ? readSnapshot(fs.readFileSync(p, "utf8")) : null;
}

/** The project's default style, from the .zyxmaps file in the nearest folder above `file` that has one. */
function projectStyle(file: string): string | undefined {
  for (let d = path.dirname(path.resolve(file)); ; d = path.dirname(d)) {
    const pf = fs.readdirSync(d).find((f) => f.endsWith("." + PROJECT_EXT));
    if (pf) return checkProjectFile(fs.readFileSync(path.join(d, pf), "utf8")).file?.style;
    if (path.dirname(d) === d) return undefined;
  }
}

/** Every file path in the project around `file` (the nearest folder with a .zyxmaps file), relative to its parent. */
function projectPaths(file: string): { paths: string[]; rel: string } {
  let dir = path.dirname(path.resolve(file));
  for (let d = dir; ; d = path.dirname(d)) {
    if (fs.readdirSync(d).some((f) => f.endsWith("." + PROJECT_EXT))) { dir = d; break; }
    if (path.dirname(d) === d) break;
  }
  const base = path.dirname(dir);
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name.startsWith(".") ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const rel = (p: string) => path.relative(base, p).split(path.sep).join("/");
  return { paths: walk(dir).map(rel), rel: rel(path.resolve(file)) };
}

function checkFile(file: string) {
  const text = fs.readFileSync(file, "utf8");
  const { paths, rel } = projectPaths(file);
  const r = check(text, { resolveMap: (t) => resolveMapLink(t, rel, paths).result });
  const m = buildModel(r.doc); // a locked map: is its snapshot there, and does it hold all that is asked for?
  // a region of a generated world copies nothing from it (ADR 0011): no inherited section is needed
  const pf = m.level === "region" && m.parent && m.area ? parentFileOf(file, m.parent) : null;
  if (pf && isWorldRegion(m, buildModel(parse(fs.readFileSync(pf, "utf8")).doc))) r.problems = r.problems.filter((p) => p.code !== "ZYXM036");
  if (m.locked && generatesAt(m.level)) r.problems = [...r.problems, ...lockProblems(m, snapshotOf(file), path.basename(lockedPath(file)))].sort((a, b) => a.line - b.line || a.col - b.col);
  return r;
}

const [cmd, ...args] = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = (name: string) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };

// a file that is not there: say so plainly (exit 2, wrong usage), not with a stack trace
const VALUED = new Set(["-o", "--width", "--area", "--style"]);
if (["check", "render", "refresh"].includes(cmd ?? "")) args.forEach((f, i) => { if (!f.startsWith("-") && !VALUED.has(args[i - 1]) && !fs.existsSync(f)) { console.error(`${f}: no such file`); process.exit(2); } });

if (cmd === "check") {
  const json = bool("--json");
  if (!args.length) { console.error(USAGE); process.exit(2); }
  let errors = 0; const all: unknown[] = [];
  for (const f of args) {
    const { problems } = checkFile(f);
    errors += problems.filter((p) => p.severity === "error").length;
    if (json) all.push({ file: f, problems }); else if (problems.length) process.stdout.write(formatProblems(f, problems) + "\n");
  }
  if (json) process.stdout.write(JSON.stringify(all, null, 1) + "\n"); else if (!errors) console.error(`no errors in ${args.length} file${args.length === 1 ? "" : "s"}`);
  process.exit(errors ? 1 : 0);
} else if (cmd === "refresh") {
  if (args.length !== 1) { console.error(USAGE); process.exit(2); }
  const file = args[0]; const text = fs.readFileSync(file, "utf8");
  const info = inheritedInfo(text);
  if (!info) { console.error(`${file}: not a child map: it needs parent: [[Parent map]] and area: "x y width height" in its frontmatter.`); process.exit(1); }
  const { paths, rel } = projectPaths(file); const res = resolveMapLink(info.from, rel, paths);
  if (!res.path) { console.error(`${file}: the parent [[${info.from}]] is ${res.result} in this project.`); process.exit(1); }
  const parentFile = path.join(path.dirname(path.resolve(file)), path.relative(path.dirname(rel), res.path));
  const r = refreshInherited(text, shownModel(parentFile), buildModel(parse(text).doc).width)!;
  if (r.changed) { fs.writeFileSync(file, r.text); console.error(`${file}: inherited outlines ${info.missing ? "added" : "refreshed"} from ${res.path}`); }
  else console.error(`${file}: already in step with ${res.path}`);
  process.exit(0);
} else if (cmd === "render") {
  const out = flag("-o"); const width = Number(flag("--width") ?? 1600); const allRanks = bool("--all-ranks");
  const style = flag("--style"); const noGenerate = bool("--no-generate");
  if (style !== undefined && !STYLE_NAMES.includes(style)) { console.error(`--style is one of: ${STYLE_NAMES.join(", ")}`); process.exit(2); }
  const areaText = flag("--area"); const area = areaText ? areaText.trim().split(/[\s,]+/).map(Number) : undefined;
  if (area && (area.length !== 4 || area.some((v) => !Number.isFinite(v)) || area[2] <= 0 || area[3] <= 0)) { console.error('--area is "x y width height" in map units, like --area "1179 602 64 40"'); process.exit(2); }
  if (args.length !== 1) { console.error(USAGE); process.exit(2); }
  const r = checkFile(args[0]);
  if (r.problems.length) console.error(formatProblems(args[0], r.problems));
  let m = buildModel(r.doc);
  if (!noGenerate) { // as the plugin shows it: the file with its generated content
    m = shownModel(args[0]);
    for (const o of m.orphanOverrides ?? []) console.error(`${args[0]}:${o.pos.line}:${o.pos.col}: warning ZYXM033: \`${o.form} ${o.name}\` no longer matches a generated feature (none of that type near its at=). The override is kept; point it at another feature or delete it.`);
  }
  if (!m.style) m.style = projectStyle(args[0]);
  const svg = renderSvg(m, { pxWidth: width, allRanks, style: style ? styleNamed(style) : undefined, area: area as [number, number, number, number] | undefined });
  const target = out ?? args[0].replace(/\.zyxm$/, "") + ".svg";
  fs.writeFileSync(target, svg);
  console.error(`wrote ${target}`);
  process.exit(r.problems.some((p) => p.severity === "error") ? 1 : 0);
} else {
  console.error(USAGE); process.exit(2);
}
