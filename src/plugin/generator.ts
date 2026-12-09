// Runs generation in a Web Worker (built from src/worker/generate.worker.ts and inlined as text). One worker per
// plugin, requests by id. Desktop Obsidian always has workers, so there is no main-thread fallback: it would put a
// second copy of the whole generator into main.js (decided in review of #5). A worker that fails rejects what it
// was running and is started again for the next request.
import workerSource from "zyx-worker-source";
import type { MapModel } from "../engine/model/map.ts";
import type { GenResult } from "../engine/generate/result.ts";
import type { GenMessage } from "../worker/run.ts";

type Pending = { model: MapModel; resolve: (r: GenResult) => void; reject: (e: Error) => void; progress?: (step: string, done: number, total: number) => void };

export class Generator {
  private worker: Worker | null = null;
  private url: string | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  /** Always true: generation runs in the worker (kept for the view's status text and the bench checks). */
  readonly usingWorker = true;

  private start(): Worker {
    if (this.worker) return this.worker;
    this.url ??= URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    const worker = new Worker(this.url);
    worker.onmessage = (e: MessageEvent<GenMessage>) => this.receive(e.data);
    worker.onerror = (e) => { console.error("Zyx Maps: the generation worker failed", e); this.fail("The generation worker failed: " + (e.message || "unknown error")); };
    return (this.worker = worker);
  }

  generate(model: MapModel, progress?: Pending["progress"]): Promise<GenResult> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { model, resolve, reject, progress });
      try { this.start().postMessage({ id, model }); }
      catch (e) { this.pending.delete(id); reject(e instanceof Error ? e : new Error(String(e))); }
    });
  }

  private receive(m: GenMessage) {
    const p = this.pending.get(m.id); if (!p) return;
    if (m.type === "progress") { p.progress?.(m.step, m.done, m.total); return; }
    this.pending.delete(m.id);
    if (m.type === "done") p.resolve(m.result); else p.reject(new Error(m.message));
  }

  // the worker is gone: what it was running fails, and the next request starts a new one
  private fail(message: string) {
    this.worker?.terminate(); this.worker = null;
    for (const p of this.pending.values()) p.reject(new Error(message));
    this.pending.clear();
  }

  destroy() {
    this.fail("closed");
    if (this.url) URL.revokeObjectURL(this.url); this.url = null;
  }
}
