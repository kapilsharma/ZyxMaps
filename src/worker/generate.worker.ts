// Web Worker entry (ADR 0003, 0005): generation runs here, off Obsidian's main thread.
// Bundled separately by esbuild and inlined into main.js as text (see esbuild.config.mjs).
import { runGeneration, type GenRequest, type GenMessage } from "./run.ts";

const ctx = self as unknown as { onmessage: (e: MessageEvent<GenRequest>) => void; postMessage: (m: GenMessage, transfer?: Transferable[]) => void };
ctx.onmessage = (e) => runGeneration(e.data, (m) => {
  if (m.type === "done") ctx.postMessage(m, [m.result.terrain.starts.buffer, m.result.terrain.polys.buffer, m.result.terrain.height.buffer, ...(m.result.terrain.biome ? [m.result.terrain.biome.buffer] : [])]);
  else ctx.postMessage(m);
});
