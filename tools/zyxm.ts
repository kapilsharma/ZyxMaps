// zyxm: check and render .zyxm maps without Obsidian (A4), for people and AI agents.
//   node tools/zyxm.ts check <file.zyxm>... [--json]
//   node tools/zyxm.ts render <file.zyxm> [-o out.svg] [--width 1600] [--all-ranks] [--area "x y w h"]
// Problems print as `file:line:column: severity code: message`, like `zyxd check`.
// Exit code: 0 when there are no errors, 1 when any file has an error, 2 for wrong usage.
import fs from "node:fs";
import path from "node:path";
import { check, formatProblems } from "../src/engine/format/validator.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { renderSvg } from "../src/engine/export/svg.ts";
import { resolveMapLink, PROJECT_EXT } from "../src/engine/project.ts";

const USAGE = "usage: zyxm check <file.zyxm>... [--json]\n       zyxm render <file.zyxm> [-o out.svg] [--width 1600] [--all-ranks] [--area \"x y w h\"]";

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
  return check(text, { resolveMap: (t) => resolveMapLink(t, rel, paths).result });
}

const [cmd, ...args] = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const bool = (name: string) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };

if (cmd === "check") {
  const json = bool("--json");
  if (!args.length) { console.error(USAGE); process.exit(2); }
  let errors = 0; const all: unknown[] = [];
  for (const f of args) {
    const { problems } = checkFile(f);
    errors += problems.filter((p) => p.severity === "error").length;
    if (json) all.push({ file: f, problems }); else if (problems.length) console.log(formatProblems(f, problems));
  }
  if (json) console.log(JSON.stringify(all, null, 1)); else if (!errors) console.error(`no errors in ${args.length} file${args.length === 1 ? "" : "s"}`);
  process.exit(errors ? 1 : 0);
} else if (cmd === "render") {
  const out = flag("-o"); const width = Number(flag("--width") ?? 1600); const allRanks = bool("--all-ranks");
  const areaText = flag("--area"); const area = areaText ? areaText.trim().split(/[\s,]+/).map(Number) : undefined;
  if (area && (area.length !== 4 || area.some((v) => !Number.isFinite(v)) || area[2] <= 0 || area[3] <= 0)) { console.error('--area is "x y width height" in map units, like --area "1179 602 64 40"'); process.exit(2); }
  if (args.length !== 1) { console.error(USAGE); process.exit(2); }
  const r = checkFile(args[0]);
  if (r.problems.length) console.error(formatProblems(args[0], r.problems));
  const svg = renderSvg(buildModel(r.doc), { pxWidth: width, allRanks, area: area as [number, number, number, number] | undefined });
  const target = out ?? args[0].replace(/\.zyxm$/, "") + ".svg";
  fs.writeFileSync(target, svg);
  console.error(`wrote ${target}`);
  process.exit(r.problems.some((p) => p.severity === "error") ? 1 : 0);
} else {
  console.error(USAGE); process.exit(2);
}
