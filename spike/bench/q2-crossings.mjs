// Frame times around LOD band changes and tier-threshold crossings.
import fs from "node:fs";
const r = JSON.parse(fs.readFileSync(process.argv[2]));
for (const x of r.runs) {
  if (!x.lodInfo) continue;
  const { dt, band, zoom, phase } = x.raw; const tz = x.lodInfo.tierZoom.slice(1);
  const events = [];
  for (let i = 1; i < dt.length; i++) {
    if (band[i] !== band[i - 1]) events.push([i, `band ${band[i - 1]}->${band[i]}`]);
    for (const t of tz) if ((zoom[i - 1] < t) !== (zoom[i] < t)) events.push([i, `tier@${t}x ${zoom[i] > zoom[i - 1] ? "in" : "out"}`]);
  }
  const near = new Set(); for (const [i] of events) for (let k = i; k < i + 14 && k < dt.length; k++) near.add(k); // 200 ms fade ≈ 12 frames
  const nearDt = [...near].map((i) => dt[i]), farDt = dt.filter((_, i) => !near.has(i));
  const st = (a) => { const s = [...a].sort((p, q) => p - q); return { n: a.length, median: s[s.length >> 1], p95: s[Math.floor(s.length * 0.95)], max: s.at(-1) }; };
  console.log(x.cfg, x.rep, "lod build", Math.round(x.lodInfo.buildMs), "ms; band vertices", x.lodInfo.bandVertices.join("/"));
  console.log("  near crossings", JSON.stringify(st(nearDt)), " elsewhere", JSON.stringify(st(farDt)));
  console.log("  slow frames:", dt.map((d, i) => [d, i]).filter(([d]) => d > 20).map(([d, i]) => `#${i} ${d.toFixed(0)}ms ${phase[i]} z=${zoom[i].toFixed(2)} ${events.filter((e) => Math.abs(e[0] - i) <= 1).map((e) => e[1]).join(",")}`).join("; "));
}
