import type { Camera } from "../camera.ts";
import type { World } from "../../world/synth.ts";
import type { LodData } from "../../world/lod.ts";

export interface Overlay { rects: [number, number, number, number][]; } // world-space rects to outline

export interface DrawState {
  now: number;
  band: number;          // LOD band (ignored when lod is off)
  tierAlpha: number[];   // per marker/label tier; all 1 when lod is off
  overlay?: Overlay;
}

export interface MapRenderer {
  readonly name: string;
  init(host: HTMLElement, world: World, lod: LodData | null, w: number, h: number): Promise<void>;
  resize(w: number, h: number): void;
  draw(cam: Camera, st: DrawState): void;
  /** Read back the last frame as RGBA (for alignment checks). */
  readPixels?(): Promise<{ w: number; h: number; data: Uint8ClampedArray } | null>;
  destroy(): void;
}

export const COLORS = {
  sea: "#a9c7d9", land: "#e9e0c3", coast: "#5b6b73", river: "#4f7fa3",
  village: "#7a3b2e", mountain: "#6d6253", tree: "#4f7a43", label: "#2b2b2b", halo: "#f7f3e6",
};
export const hex = (c: string) => parseInt(c.slice(1), 16);
