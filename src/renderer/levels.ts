// Parent and child maps on one screen (ADR 0001): cameras derived from each other, how much of the view
// a child's area covers, and the cross-fade. No Obsidian, no Pixi.
import { Camera } from "./camera.ts";

export type Area = [number, number, number, number]; // x, y, width, height in parent units

/** ADR 0001: load the child from 30 % coverage, fade it in from 60 % to 100 %, switch to it at 100 %, back to the parent below 90 %. */
export const LOAD_AT = 0.3, FADE_FROM = 0.6, SWITCH_IN = 0.999, SWITCH_OUT = 0.9;

/** The child's camera for a parent camera: child units are (parent - area.xy) * k. */
export function childCamera(parent: Camera, area: Area, k: number): Camera {
  const c = parent.copy(); c.scale = parent.scale / k; c.ox = (parent.ox - area[0]) * k; c.oy = (parent.oy - area[1]) * k;
  c.minScale = parent.minScale / k; c.maxScale = parent.maxScale / k; return c;
}

/** The parent's camera for a child camera. */
export function parentCamera(child: Camera, area: Area, k: number): Camera {
  const c = child.copy(); c.scale = child.scale * k; c.ox = child.ox / k + area[0]; c.oy = child.oy / k + area[1];
  c.minScale = child.minScale * k; c.maxScale = child.maxScale * k; return c;
}

/** The share of the view (0–1) that a rectangle covers, in the camera's own units. */
export function coverage(cam: Camera, rect: Area): number {
  const [x0, y0, x1, y1] = cam.view();
  const w = Math.max(0, Math.min(x1, rect[0] + rect[2]) - Math.max(x0, rect[0]));
  const h = Math.max(0, Math.min(y1, rect[1] + rect[3]) - Math.max(y0, rect[1]));
  return (w * h) / ((x1 - x0) * (y1 - y0));
}

/** The child's opacity for a coverage: 0 below 60 %, 1 at 100 %, smooth in between. */
export function fade(cov: number): number {
  const t = Math.max(0, Math.min(1, (cov - FADE_FROM) / (1 - FADE_FROM)));
  return t * t * (3 - 2 * t);
}

/** How much the parent is muted while a child fades in over it (opacity of the parent's canvas). */
export const parentOpacity = (childAlpha: number) => 1 - 0.35 * childAlpha;

/** The share of a w × h view that a rectangle of this shape covers when it just fits the view. */
export function fitCoverage(viewW: number, viewH: number, rectW: number, rectH: number): number {
  const s = Math.min(viewW / rectW, viewH / rectH);
  return (rectW * s * rectH * s) / (viewW * viewH);
}

/**
 * How much of the view a child fills, 0–1, where 1 is "as much as it can": its coverage divided by its
 * coverage when it just fits the view. A child whose shape differs from the view's never covers it all
 * at its own fit; measured this way, it is switched to (and fully opaque) exactly there.
 */
export function filled(cam: Camera, rect: Area): number {
  return Math.min(1, coverage(cam, rect) / fitCoverage(cam.w, cam.h, rect[2], rect[3]));
}
