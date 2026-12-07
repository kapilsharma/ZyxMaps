// Renderer interface (ADR 0003): the plugin talks to this, never to PixiJS directly.
import type { MapModel } from "../engine/model/map.ts";
import type { Camera } from "./camera.ts";

export interface MapRenderer {
  mount(host: HTMLElement, width: number, height: number): Promise<void>;
  /** Replace what is drawn. Cheap enough to call on every text change for M1-sized maps. */
  setModel(model: MapModel): void;
  resize(width: number, height: number): void;
  /** Draw one frame. Returns true while something is still animating (label fades). */
  draw(cam: Camera, now: number): boolean;
  destroy(): void;
}
