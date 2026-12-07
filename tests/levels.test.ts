// Parent and child on one screen (M4, ADR 0001): derived cameras, coverage, fade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Camera } from "../src/renderer/camera.ts";
import { childCamera, coverage, fade, parentCamera, type Area } from "../src/renderer/levels.ts";

const cam = (scale: number, ox: number, oy: number) => { const c = new Camera(); c.w = 1600; c.h = 1000; c.scale = scale; c.ox = ox; c.oy = oy; return c; };
const ZYX: Area = [1179, 602, 64, 40];

test("a point is at the same place on screen on the parent and on the child", () => {
  const p = cam(20, 1170, 595); const c = childCamera(p, ZYX, 40);
  for (const [x, y] of [[1190, 610], [1243, 642], [1179, 602]]) {
    const a = p.toScreen(x, y), b = c.toScreen((x - 1179) * 40, (y - 602) * 40);
    assert.ok(Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9);
  }
  const back = parentCamera(c, ZYX, 40);
  assert.ok(Math.abs(back.scale - p.scale) < 1e-12 && Math.abs(back.ox - p.ox) < 1e-9 && Math.abs(back.oy - p.oy) < 1e-9);
});

test("coverage and fade", () => {
  const whole = cam(1600 / 64, 1179, 602); // the view is exactly the child's area (1600 x 1000 px, 64 x 40 units)
  assert.ok(Math.abs(coverage(whole, ZYX) - 1) < 1e-9);
  const half = cam(1600 / 128, 1179 - 32, 602 - 20); // the area in the middle, a quarter of the view
  assert.ok(Math.abs(coverage(half, ZYX) - 0.25) < 1e-9);
  assert.equal(coverage(cam(1, 0, 0), [5000, 5000, 10, 10]), 0);
  assert.equal(fade(0.5), 0); assert.equal(fade(1), 1); assert.ok(Math.abs(fade(0.8) - 0.5) < 1e-9);
});

test("filled: 1 when the child just fits the view, whatever its shape", async () => {
  const { filled } = await import("../src/renderer/levels.ts");
  const c = new Camera(); c.w = 1600; c.h = 1000; c.fit(1179, 602, 1179 + 80, 602 + 40); // a 2:1 area in a 1.6:1 view
  assert.ok(Math.abs(filled(c, [1179, 602, 80, 40]) - 1) < 1e-9);
  c.zoomAt(0.5, 800, 500);
  assert.ok(Math.abs(filled(c, [1179, 602, 80, 40]) - 0.25) < 1e-9);
});
