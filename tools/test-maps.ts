// Makes the generated test project, Thettana (issue #12), as a person would in the plugin:
//   1. a random world (seed 7731, an archipelago of high-fantasy kingdoms), locked, with one town renamed Zyx;
//   2. Galsia, a region of it around Zyx, drawn from the world (ADR 0011), locked;
//   3. Zyx, a city map of that town in the region, left in step 1 (open it and press New city, or lock it).
// These maps are not in git (.gitignore): they are large (the snapshots) and only for local testing. `testMaps()` makes
// them in memory (tests/region.test.ts uses it); run as a script, it writes ZyxMapsDocs/TestMaps/Thettana/ (the vault
// copy, to try in Obsidian) and tests/fixtures/TestMaps/Thettana/ (copied into the bench checks' vault, which make it
// when it is missing). Run it again after a change to the generator: `node tools/test-maps.ts`. The hand-drawn Thettana
// of M1–M6 is in git, as TestMaps/Handmade/.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "../src/engine/format/parser.ts";
import { check } from "../src/engine/format/validator.ts";
import { buildModel, type MapModel } from "../src/engine/model/map.ts";
import { generate, withGenerated } from "../src/engine/generate/pipeline.ts";
import { toResult, type GenResult } from "../src/engine/generate/result.ts";
import { generateRegion } from "../src/engine/generate/region.ts";
import { parentPart } from "../src/engine/generate/parent-part.ts";
import { generateCity } from "../src/engine/generate/city.ts";
import { addSubmapLine, newSubmapText, type Area } from "../src/engine/submap.ts";
import { setLocked, setWorldLines, snapshotText } from "../src/engine/lock.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = [path.join(ROOT, "ZyxMapsDocs/TestMaps/Thettana"), path.join(ROOT, "tests/fixtures/TestMaps/Thettana")];
const model = (text: string) => buildModel(parse(text).doc);
const shown = (text: string, res: GenResult): MapModel => withGenerated(model(text), res);
function valid(name: string, text: string) {
  const errors = check(text).problems.filter((p) => p.severity === "error");
  if (errors.length) throw new Error(`${name}: ${errors.map((e) => `${e.line}: ${e.message}`).join("; ")}`);
}

/** The generated test project, by path inside it: map texts and their snapshots */
export function testMaps(): Map<string, string> {
  const files = new Map<string, string>();
  // 1. the world
  let world = `---
zyxm: 0.1
name: Thettana
level: world
seed: 7731
size: 4096 x 2048
scale: 1 unit = 10 km
---

# The test world (tools/test-maps.ts): made at random from its seed and world settings, then locked.
intent:
  "A world of island kingdoms for a seafaring story."
  "Zoey Nyxx comes home to Zyx, a walled port and capital on the island of Galsia."

world:
  type: archipelago
  culture-set: high-fantasy
  states: 12
`;
  const worldRes = toResult(generate(model(world)));
  const ZYX_TOWN = "Orava"; // the walled port that becomes Zyx
  const town = shown(world, worldRes).features.find((f) => f.type === "settlement" && f.label === ZYX_TOWN);
  if (!town) throw new Error(`no town ${ZYX_TOWN}: the generator changed; pick another town for Zyx`);
  files.set("thettana.locked.json", snapshotText(worldRes, model(world)));
  world = setWorldLines(setLocked(world, true), worldRes.world ?? {});
  world += `\noverrides:\n  edit ${town.id}(name="Zyx")\n`;
  const regionArea: Area = [1350, 450, 800, 450];
  world = addSubmapLine(world, "regions/galsia", regionArea, "region");
  valid("thettana.zyxm", world);
  files.set("thettana.zyxm", world);
  const worldShown = shown(world, worldRes);

  // 2. the region, drawn from the world
  let region = newSubmapText(worldShown, regionArea, { name: "Galsia", level: "region", parentLink: "thettana", childLink: "regions/galsia", seed: 5150, fromWorld: true });
  const rm = model(region);
  const regionRes = generateRegion(rm, parentPart(worldShown, rm.area!, rm.width, rm.height));
  files.set("regions/galsia.locked.json", snapshotText(regionRes, rm));
  region = setLocked(region, true);
  const k = rm.width / regionArea[2];
  const zyx = shown(region, regionRes).features.find((f) => f.type === "settlement" && f.label === "Zyx")!;
  const cityArea: Area = [Math.round(zyx.points[0] - 120), Math.round(zyx.points[1] - 75), 240, 150];
  region = addSubmapLine(region, "cities/zyx", cityArea, "city");
  valid("regions/galsia.zyxm", region);
  files.set("regions/galsia.zyxm", region);

  // 3. the city of Zyx, in step 1
  const city = newSubmapText(shown(region, regionRes), cityArea, { name: "Zyx", level: "city", parentLink: "regions/galsia", childLink: "cities/zyx", seed: 7731 });
  valid("cities/zyx.zyxm", city);
  generateCity(model(city)); // it generates
  files.set("cities/zyx.zyxm", city);

  files.set("Thettana.zyxmaps", JSON.stringify({ zyxmaps: 1, id: "thettana-generated-0001", name: "Thettana", root: "thettana.zyxm", units: "1 unit = 10 km", style: "atlas" }, null, 2) + "\n");

  void k;
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const files = testMaps();
  for (const dir of OUT) {
    fs.rmSync(dir, { recursive: true, force: true });
    for (const [name, text] of files) { const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
  }
  console.error(`wrote ${files.size} files to ${OUT.map((d) => path.relative(ROOT, d)).join(" and ")}`);
}
