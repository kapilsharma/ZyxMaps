// Screenshots of the overview in several renderers, to check fill correctness.
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox } from "./obsidian.mjs";
const DATA = path.resolve(import.meta.dirname, "../.bench");
await killSandbox();
const c = await launch(); await c.enablePlugin();
for (const cfg of (process.argv[2] ?? "canvas,pixi,pixi+lod").split(",")) {
  const [n, l] = cfg.split("+");
  if (process.argv[3]) await c.eval(`zyxSpike.regen(${process.argv[3]})`);
  if (process.argv[4]) await c.eval(`Object.assign(window.zyxPixiDebug, ${process.argv[4]})`);
  await c.eval(`window.__v = await zyxSpike.open('${n}', ${l === "lod"}); if (window.__v.prewarmDone) await window.__v.prewarmDone;`);
  await new Promise((r) => setTimeout(r, 500));
  fs.writeFileSync(path.join(DATA, `shot-${cfg}.png`), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
}
c.close(); c.proc.kill(); await killSandbox();
