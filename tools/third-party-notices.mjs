// Writes THIRD-PARTY-NOTICES.md: Azgaar's notice for the adapted world generation (ADR 0009), and the
// license of every package bundled into main.js (found with esbuild's metafile, so it stays complete).
// Run after adding or updating a dependency, or adapting more of Azgaar's code:
//   node tools/third-party-notices.mjs
import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const AZGAAR = path.resolve(ROOT, "../Fantasy-Map-Generator/LICENSE");

const packages = new Set();
for (const entry of ["src/plugin/main.ts", "src/worker/generate.worker.ts"]) {
  const r = await esbuild.build({
    entryPoints: [path.join(ROOT, entry)], bundle: true, write: false, metafile: true, format: "cjs", platform: "browser", logLevel: "silent",
    external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", "zyx-worker-source"],
  });
  for (const f of Object.keys(r.metafile.inputs)) { const m = f.match(/node_modules\/((@[^/]+\/)?[^/]+)/); if (m) packages.add(m[1]); }
}

const licenseText = (dir) => {
  const f = fs.readdirSync(dir).find((n) => /^(licen[cs]e|copying)/i.test(n));
  return f ? fs.readFileSync(path.join(dir, f), "utf8").trim() : null;
};

// Azgaar's license, as published with its code (the sibling clone if present, else the text kept here)
const azgaar = fs.existsSync(AZGAAR) ? fs.readFileSync(AZGAAR, "utf8").trim() : fs.readFileSync(path.join(ROOT, "THIRD-PARTY-NOTICES.md"), "utf8").split("```text\n")[1].split("\n```")[0];

let out = `# Third-party notices

Zyx Maps is MIT-licensed (see [LICENSE](LICENSE)). It includes code adapted from, and packages by, the
authors below, under their licenses. This file is written by \`node tools/third-party-notices.mjs\`.

## Azgaar's Fantasy Map Generator

World generation in \`src/engine/generate/world/\` is adapted from
[Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator)
([ADR 0009](ZyxMapsDocs/adr/0009-azgaar-based-world-generation.md)). Each adapted file names the file it
comes from and what was changed. Regions of generated worlds (\`src/engine/generate/region.ts\`,
[ADR 0011](ZyxMapsDocs/adr/0011-sub-maps-of-generated-worlds.md)) follow the way of his submap tool
(\`resample.ts\`): heights laid on a finer grid, and what the world has put back on top.

\`\`\`text
${azgaar}
\`\`\`

## Bundled packages

These packages are bundled into the plugin's \`main.js\`.
`;
for (const p of [...packages].sort()) {
  const dir = path.join(ROOT, "node_modules", p);
  const j = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const text = licenseText(dir);
  out += `\n### ${p} ${j.version} (${j.license})\n\n${j.homepage ? `<${j.homepage}>\n\n` : ""}`;
  out += text ? "```text\n" + text + "\n```\n" : `License: ${j.license} (no license file in the package).\n`;
}
fs.writeFileSync(path.join(ROOT, "THIRD-PARTY-NOTICES.md"), out);
console.log(`THIRD-PARTY-NOTICES.md: Azgaar, and ${packages.size} bundled packages`);
