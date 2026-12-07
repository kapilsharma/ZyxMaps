// Which part of the Pixi scene costs GPU memory? Mount with parts switched off, read GPU process memory.
import { launch, processMemory, killSandbox } from "./obsidian.mjs";
await killSandbox();
const c = await launch();
await c.enablePlugin();
const variants = process.argv[2] ? JSON.parse(process.argv[2]) : [{}, { noLabels: true }, { noMarkers: true, noLabels: true }];
for (const v of variants) {
  await c.reload();
  await c.eval("zyxSpike.getWorld()");
  const before = processMemory()["gpu-process"].privateMB;
  const t = await c.eval(`Object.assign(window.zyxPixiDebug, ${JSON.stringify(v)}); const view = await zyxSpike.open('pixi', false); window.__v = view; return view.timings`);
  const b = await c.eval("const b = await window.__v.bench({ zoomTo: 64, frames: 120 }); const s=[...b.dt].sort((x,y)=>x-y); return { med: s[s.length>>1], p95: s[Math.floor(s.length*.95)] }");
  console.log(JSON.stringify(v), "ttfr", Math.round(t.firstRenderMs), "gpu MB", before, "->", processMemory()["gpu-process"].privateMB, "frame", JSON.stringify(b));
}
c.close(); c.proc.kill(); await killSandbox();
