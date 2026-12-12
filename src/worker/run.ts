// Generation as the worker runs it, kept apart from the message plumbing so tests can call it directly.
import type { MapModel } from "../engine/model/map.ts";
import { generate } from "../engine/generate/pipeline.ts";
import { toResult, type GenResult } from "../engine/generate/result.ts";
import { generateCity } from "../engine/generate/city.ts";
import { generateRegion } from "../engine/generate/region.ts";

export interface GenRequest { id: number; model: MapModel; }
export type GenMessage =
  | { id: number; type: "progress"; step: string; done: number; total: number }
  | { id: number; type: "done"; result: GenResult }
  | { id: number; type: "error"; message: string };

export function runGeneration(req: GenRequest, send: (m: GenMessage) => void) {
  try {
    const onProgress = (step: string, done: number, total: number) => send({ id: req.id, type: "progress", step, done, total });
    let result: GenResult;
    if (req.model.level === "city") { onProgress("city", 0, 1); result = generateCity(req.model); onProgress("city", 1, 1); }
    else if (req.model.level === "region" && req.model.parentPart) { onProgress("region", 0, 1); result = generateRegion(req.model, req.model.parentPart); onProgress("region", 1, 1); } // ADR 0011
    else result = toResult(generate(req.model, { onProgress }));
    send({ id: req.id, type: "done", result });
  } catch (e) {
    send({ id: req.id, type: "error", message: (e as Error).message ?? String(e) });
  }
}
