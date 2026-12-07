// Text along a curve (D6): where each letter of a label goes on a path. Engine code.

/**
 * Place glyphs along a polyline (flat x,y). `advances[i]` is the width of glyph i, in the path's units.
 * The text is centred on the path. A path drawn right to left is read the other way, so the text is
 * never upside down. Returns x, y and angle (radians) per glyph, for the glyph's centre on the line,
 * or null when the path is shorter than the text.
 */
export function placeAlong(path: number[], advances: number[]): number[] | null {
  let p = path;
  if (p.length < 4) return null;
  if (p[p.length - 2] < p[0]) { const r: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); p = r; }
  const cum = [0];
  for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  const L = cum[cum.length - 1]; const total = advances.reduce((a, b) => a + b, 0);
  if (total > L) return null;
  const at = (d: number): [number, number] => {
    d = Math.max(0, Math.min(L, d));
    let k = 1; while (k < cum.length - 1 && cum[k] < d) k++;
    const seg = cum[k] - cum[k - 1] || 1, t = (d - cum[k - 1]) / seg;
    return [p[(k - 1) * 2] + (p[k * 2] - p[(k - 1) * 2]) * t, p[(k - 1) * 2 + 1] + (p[k * 2 + 1] - p[(k - 1) * 2 + 1]) * t];
  };
  const out: number[] = []; let d = (L - total) / 2;
  for (const w of advances) {
    const [x, y] = at(d + w / 2);
    const [ax, ay] = at(d), [bx, by] = at(d + w); // the letter's angle follows the line under its whole width
    out.push(x, y, Math.atan2(by - ay, bx - ax));
    d += w;
  }
  return out;
}

/** The length of a polyline. */
export function pathLength(p: number[]): number { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; }
