// Runs generation in a Web Worker (built from src/worker/generate.worker.ts and inlined as text), with a
// fallback to the main thread if workers are unavailable. One worker per plugin, requests by id.
import workerSource from "zyx-worker-source";
import type { MapModel } from "../engine/model/map.ts";
import type { GenResult } from "../engine/generate/result.ts";
import type { GenMessage } from "../worker/run.ts";
import { runGeneration } from "../worker/run.ts";

type Pending = { model: MapModel; resolve: (r: GenResult) => void; reject: (e: Error) => void; progress?: (step: string, done: number, total: number) => void };

export class Generator {
  private worker: Worker | null = null;
  private url: string | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  usingWorker = false;

  constructor() {
    try {
      this.url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
      this.worker = new Worker(this.url);
      this.worker.onmessage = (e: MessageEvent<GenMessage>) => this.receive(e.data);
      this.worker.onerror = (e) => { console.error("Zyx Maps: generation worker failed, using the main thread", e); this.stopWorker(); };
      this.usingWorker = true;
    } catch (e) { console.warn("Zyx Maps: no worker, generating on the main thread", e); this.stopWorker(); }
  }

  generate(model: MapModel, progress?: Pending["progress"]): Promise<GenResult> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { model, resolve, reject, progress });
      if (this.worker) this.worker.postMessage({ id, model });
      else setTimeout(() => runGeneration({ id, model }, (m) => this.receive(m)), 0);
    });
  }

  private receive(m: GenMessage) {
    const p = this.pending.get(m.id); if (!p) return;
    if (m.type === "progress") { p.progress?.(m.step, m.done, m.total); return; }
    this.pending.delete(m.id);
    if (m.type === "done") p.resolve(m.result); else p.reject(new Error(m.message));
  }

  private stopWorker() {
    this.worker?.terminate(); this.worker = null; this.usingWorker = false;
    if (this.url) URL.revokeObjectURL(this.url); this.url = null;
    // anything sent to the dead worker runs here instead
    for (const [id, p] of this.pending) setTimeout(() => runGeneration({ id, model: p.model }, (m) => this.receive(m)), 0);
  }

  destroy() { for (const p of this.pending.values()) p.reject(new Error("closed")); this.pending.clear(); this.stopWorker(); }
}
