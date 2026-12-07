// Camera: screen = (world - origin) * scale. Zoom keeps the world point under the cursor fixed (ported from the M0 spike).
export class Camera {
  ox = 0; oy = 0; scale = 1;
  w = 800; h = 600;
  minScale = 0.05; maxScale = 4096;

  toScreen(x: number, y: number): [number, number] { return [(x - this.ox) * this.scale, (y - this.oy) * this.scale]; }
  toWorld(sx: number, sy: number): [number, number] { return [this.ox + sx / this.scale, this.oy + sy / this.scale]; }

  /** Zoom by factor around screen point (sx, sy). */
  zoomAt(factor: number, sx: number, sy: number) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale * factor));
    this.ox = wx - sx / this.scale; this.oy = wy - sy / this.scale;
  }
  panBy(dx: number, dy: number) { this.ox -= dx / this.scale; this.oy -= dy / this.scale; }
  fit(x0: number, y0: number, x1: number, y1: number) {
    this.scale = Math.min(this.w / (x1 - x0), this.h / (y1 - y0));
    this.ox = (x0 + x1) / 2 - this.w / 2 / this.scale; this.oy = (y0 + y1) / 2 - this.h / 2 / this.scale;
  }
  /** Visible world rect. */
  view(): [number, number, number, number] { return [this.ox, this.oy, this.ox + this.w / this.scale, this.oy + this.h / this.scale]; }
  copy(): Camera { const c = new Camera(); Object.assign(c, this); return c; }
}

/** Wheel/pinch input. Mouse wheel notches animate (smooth zoom); trackpad pinch (ctrl+wheel in Chromium) is applied at once. */
export class ZoomInput {
  private target = 0; // pending log-zoom
  private ax = 0; private ay = 0;
  private cam: Camera; private onChange: () => void;
  constructor(cam: Camera, onChange: () => void) { this.cam = cam; this.onChange = onChange; } // erasable TypeScript: tested in Node
  wheel(e: WheelEvent, rect: DOMRect) {
    e.preventDefault();
    const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    let dy = e.deltaY; if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 400;
    if (e.ctrlKey) { // pinch: small, frequent deltas
      this.cam.zoomAt(Math.exp(-dy * 0.01), sx, sy); this.onChange(); return;
    }
    if (Math.abs(dy) < 40 && !Number.isInteger(dy)) { // trackpad two-finger scroll: pan
      this.cam.panBy(-e.deltaX, -dy); this.onChange(); return;
    }
    this.target += -dy * 0.002; this.ax = sx; this.ay = sy; this.onChange();
  }
  /** Advance smooth zoom; returns true while animating. */
  step(): boolean {
    if (Math.abs(this.target) < 1e-4) { this.target = 0; return false; }
    const d = this.target * 0.35; this.target -= d;
    this.cam.zoomAt(Math.exp(d), this.ax, this.ay);
    return true;
  }
}
