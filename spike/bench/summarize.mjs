// Summarize bench JSON files (no raw arrays) into ZyxMapsDocs/spike/data/<name>.json and print a markdown table.
import fs from "node:fs";
import path from "node:path";
const [name, ...files] = process.argv.slice(2);
const runs = []; let machine, obsidian;
for (const f of files) { const r = JSON.parse(fs.readFileSync(f)); machine = r.machine; obsidian = r.obsidian; for (const x of r.runs) { delete x.raw; runs.push(x); } }
const dir = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/spike/data"); fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, name + ".json"), JSON.stringify({ machine, obsidian, runs }, null, 1));
console.log("| Config | Rep | Frame median (ms) | Frame p95 | Frame p99 | Max | Frames >16.7 ms | >33 ms | JS draw p95 | First render (ms) | JS heap Δ (MB) | Renderer proc (MB) | GPU proc (MB) |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const x of runs) {
  const pa = x.process.after;
  console.log(`| ${x.cfg} | ${x.rep} | ${x.frame.median} | ${x.frame.p95} | ${x.frame.p99} | ${x.frame.max} | ${x.frame.over16_7}/${x.frame.n} | ${x.frame.over33} | ${x.draw.p95} | ${Math.round(x.timings.firstRenderMs)} | ${x.heapMB.delta} | ${pa.renderer?.privateMB} | ${pa["gpu-process"]?.privateMB} |`);
}
