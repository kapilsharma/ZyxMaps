// Generation as the worker runs it, kept apart from the message plumbing so tests can call it directly.
import type { MapModel } from "../engine/model/map.ts";
import { generate } from "../engine/generate/pipeline.ts";
import { toResult, type GenResult } from "../engine/generate/result.ts";

export interface GenRequest { id: number; model: MapModel; }
export type GenMessage =
  | { id: number; type: "progress"; step: string; done: number; total: number }
  | { id: number; type: "done"; result: GenResult }
  | { id: number; type: "error"; message: string };

export function runGeneration(req: GenRequest, send: (m: GenMessage) => void) {
  try {
    const g = generate(req.model, { onProgress: (step, done, total) => send({ id: req.id, type: "progress", step, done, total }) });
    send({ id: req.id, type: "done", result: toResult(g) });
  } catch (e) {
    send({ id: req.id, type: "error", message: (e as Error).message ?? String(e) });
  }
}
