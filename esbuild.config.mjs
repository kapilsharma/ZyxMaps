import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

const prod = process.argv[2] === "production";
const vaultPlugin = path.resolve("ZyxMapsDocs/.obsidian/plugins/zyx-maps");

// The generation worker (ADR 0005) is bundled on its own and inlined into main.js as text, so the plugin
// stays the usual three files. It is rebuilt on every build of main.js.
const workerSource = {
  name: "worker-source",
  setup(build) {
    build.onResolve({ filter: /^zyx-worker-source$/ }, () => ({ path: "zyx-worker-source", namespace: "worker" }));
    build.onLoad({ filter: /.*/, namespace: "worker" }, async () => {
      const r = await esbuild.build({ entryPoints: ["src/worker/generate.worker.ts"], bundle: true, format: "iife", target: "es2022", platform: "browser", minify: prod, write: false, logLevel: "silent" });
      return { contents: `export default ${JSON.stringify(r.outputFiles[0].text)};`, loader: "js", watchFiles: [path.resolve("src")] };
    });
  },
};

const copyToVault = {
  name: "copy-to-vault",
  setup(build) {
    build.onEnd((r) => {
      if (r.errors.length) return;
      fs.mkdirSync(vaultPlugin, { recursive: true });
      for (const f of ["main.js", "manifest.json", "styles.css"]) fs.copyFileSync(f, path.join(vaultPlugin, f));
      console.log("copied to", vaultPlugin);
    });
  },
};

const ctx = await esbuild.context({
  entryPoints: ["src/plugin/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
  format: "cjs",
  target: "es2022",
  platform: "browser",
  sourcemap: prod ? false : "inline",
  minify: prod,
  logLevel: "info",
  outfile: "main.js",
  plugins: [workerSource, copyToVault],
});
if (prod) { await ctx.rebuild(); await ctx.dispose(); } else { await ctx.watch(); }
