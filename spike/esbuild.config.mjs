import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

const prod = process.argv[2] === "production";
const vaultPlugin = path.resolve("../ZyxMapsDocs/.obsidian/plugins/zyx-maps-spike");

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
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
  format: "cjs",
  target: "es2022",
  platform: "browser",
  sourcemap: prod ? false : "inline",
  minify: false,
  logLevel: "info",
  outfile: "main.js",
  plugins: [copyToVault],
});
if (prod) { await ctx.rebuild(); await ctx.dispose(); } else { await ctx.watch(); }
