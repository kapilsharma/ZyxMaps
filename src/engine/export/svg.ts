// Headless SVG export (E1, A4). Same model and style as the editor; labels are sized for the whole
// map at `pxWidth` pixels wide. Engine code: no DOM, works in Node.
import type { MapModel, Feature } from "../model/map.ts";
import { labelPoint } from "../model/map.ts";
import { outlineRuns } from "../geometry/polygon.ts";
import { labelScale, BORDER_COLOR, borderDash, realmLook, ROAD_DASH, roadColor, markerSymbol, styleNamed, cellColor, isTown, AREA_ORDER, LINE_ORDER, ROAD_WIDTH, REALM_TYPES, realmDash, areaParts, areaFill, hexColor, lineColor, mountainMarks, reliefColor, riverDrawWidths, lineDrawWidth, terrainColor, type Style } from "../style.ts";
import { taperPolygon } from "../geometry/line.ts";
import { realmLabelPath, realmLabelSize } from "../geometry/labelpath.ts";
import { SYMBOLS, stampJitter, stampSize } from "../stamps.ts";
import { stopsOf } from "../journey.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => String(Math.round(v * 100) / 100);
const pts = (p: number[]) => { let s = ""; for (let i = 0; i < p.length; i += 2) s += (i ? " " : "") + n(p[i]) + "," + n(p[i + 1]); return s; };

/** Relief shading: every land cell coloured by height, clipped to the coastlines. */
function reliefSvg(m: MapModel, vis: Feature[], s: Style): string {
  const t = m.terrain!; const land = vis.filter((f) => f.type === "landmass" && f.kind === "area");
  const cells: string[] = [];
  for (let i = 0; i + 1 < t.starts.length; i++) cells.push(`<polygon points="${pts(Array.from(t.polys.subarray(t.starts[i], t.starts[i + 1])))}" fill="${hexColor(cellColor(s, t.biome?.[i], t.height[i]))}"/>`);
  const clip = land.map((f) => `<polygon points="${pts(f.points)}"/>`).join("");
  // blurred so heights blend instead of showing each cell
  const blur = `<filter id="relief-blur" x="0" y="0" width="1" height="1"><feGaussianBlur stdDeviation="${n(t.spacing * 0.45)}"/></filter>`;
  return [blur, `<clipPath id="land-clip">${clip}</clipPath>`, `<g clip-path="url(#land-clip)"><g id="relief" filter="url(#relief-blur)" stroke="none">`, ...cells, `</g></g>`].join("\n");
}

export interface SvgOptions { style?: Style; /** Width the export is meant to be viewed at, in px; sets stroke and label sizes. Default 1600. */ pxWidth?: number; /** Show every rank (default: the ranks visible when the whole map fits). */ allRanks?: boolean; title?: string; /** Custom stamps, SVG text by "set/symbol"; others fall back to a built-in symbol of the same name. */ stamps?: Record<string, string>; /** Only this area of the map, x y width height in map units (E1): the export shows it as the editor would at that zoom. */ area?: [number, number, number, number]; }

export function renderSvg(m: MapModel, o: SvgOptions = {}): string {
  const s = o.style ?? styleNamed(m.style); const W = m.width, H = m.height;
  const [ax, ay, aw, ah] = o.area ?? [0, 0, W, H]; const P = o.pxWidth ?? 1600;
  const zoom = W / aw; // relative to the whole map fitting the same width, as in the editor
  const px = W / P; // map units per px for strokes: they scale with the map (Z1), as in the editor
  const pxL = (aw / P) * labelScale(s, zoom); // for labels and dots, which keep their size on screen
  const inArea = (f: Feature) => { if (!o.area || !f.points.length) return true; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < f.points.length; i += 2) { const x = f.points[i], y = f.points[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } const pad = 40 * pxL; return x1 >= ax - pad && x0 <= ax + aw + pad && y1 >= ay - pad && y0 <= ay + ah + pad; };
  const vis = m.features.filter((f) => !f.hidden && f.kind !== "none" && inArea(f));
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(ax)} ${n(ay)} ${n(aw)} ${n(ah)}" width="${P}" height="${Math.round(P * ah / aw)}">`);
  out.push(`<title>${esc(o.title ?? m.name)}</title>`);
  out.push(`<rect${o.area ? ` x="${n(ax)}" y="${n(ay)}"` : ""} width="${n(aw)}" height="${n(ah)}" fill="${s.sea}"/>`);
  // areas, painter's order: land, then water on top (lakes), then forests, districts, buildings (ADR 0003)
  for (const t of AREA_ORDER) {
    if (t === "sea" && m.terrain) out.push(reliefSvg(m, vis, s));
    const fs = vis.filter((f) => f.type === t && f.kind === "area"); if (!fs.length) continue;
    if (t === "landmass" && s.ripples.length) out.push(ripplesSvg(s, fs.flatMap((f) => outlineRuns(f.points, W, H)), px));
    if (REALM_TYPES.has(t)) { // a fill and an edge on every part (ADR 0010); generated realms clipped to the land (issue #9)
      if (t !== "region" && !out.some((l) => l.startsWith('<clipPath id="realm-land">'))) out.push(`<clipPath id="realm-land">${vis.filter((f) => f.type === "landmass" && f.kind === "area").map((f) => `<polygon points="${pts(f.points)}"/>`).join("")}</clipPath>`);
      out.push(`<g id="${t}"${t !== "region" ? ' clip-path="url(#realm-land)"' : ""} stroke-linejoin="round" stroke-linecap="round">`);
      for (const f of fs) {
        const look = realmLook(f);
        out.push(`<path data-id="${esc(f.id)}" d="${areaParts(f).map((p) => `M${pts(p)}Z`).join("")}" fill="${look.fill}" fill-opacity="${look.fillAlpha}" fill-rule="evenodd" stroke="${look.edge}" stroke-opacity="0.9" stroke-width="${n(look.edgePx * px)}"${look.dash ? ` stroke-dasharray="${n(look.dash[0] * px)} ${n(look.dash[1] * px)}"` : ""}/>`);
      }
      out.push(`</g>`); continue;
    }
    out.push(`<g id="${t}">`);
    for (const f of fs) {
      out.push(`<polygon data-id="${esc(f.id)}" points="${pts(f.points)}" fill="${areaFill(s, t, f.attrs.kind)}"${t === "forest" ? ` fill-opacity="${s.forestAlpha}"` : ""}/>`);
      if (t === "landmass" || (t === "sea" && f.attrs.kind === "lake")) for (const r of outlineRuns(f.points, W, H)) out.push(`<polyline points="${pts(r)}" fill="none" stroke="${s.coast}" stroke-width="${n(s.coastPx * px)}" stroke-linejoin="round"/>`);
    }
    out.push(`</g>`);
  }
  for (const t of LINE_ORDER) {
    const fs = vis.filter((f) => f.type === t && (f.kind === "line" || f.kind === "area")); if (!fs.length) continue;
    out.push(`<g id="${t}" fill="none" stroke-linecap="round" stroke-linejoin="round">`);
    for (const f of fs) {
      if (t === "mountain-range") {
        const marks = mountainMarks(f.points, 14 * px, 10 * px); let d = "";
        for (let i = 0; i < marks.length; i += 3) { const x = marks[i], y = marks[i + 1], h = marks[i + 2]; d += `M${n(x - h * 0.6)} ${n(y + h / 2)}L${n(x)} ${n(y - h / 2)}L${n(x + h * 0.6)} ${n(y + h / 2)}`; }
        out.push(`<path data-id="${esc(f.id)}" d="${d}" stroke="${s.mountain}" stroke-width="${n(1.2 * px)}"/>`);
        continue;
      }
      if (t === "border") { const [on, off] = borderDash(f.attrs.kind); out.push(`<polyline data-id="${esc(f.id)}" points="${pts(f.points)}" stroke="${BORDER_COLOR}" stroke-width="${n(1.6 * px)}" stroke-dasharray="${n(on * px)} ${n(off * px)}"/>`); continue; }
      if (t === "river") { // tapered: narrow at the source, wide at the mouth (D2)
        const poly = pts(taperPolygon(f.points, riverDrawWidths(s, m, f, px)));
        // on a city or district map a river is water with banks, like the sea it runs into
        out.push(isTown(m.level) ? `<polygon data-id="${esc(f.id)}" points="${poly}" fill="${s.water}" stroke="${s.coast}" stroke-width="${n(s.coastPx * px)}"/>` : `<polygon data-id="${esc(f.id)}" points="${poly}" fill="${s.river}" stroke="none"/>`);
        continue;
      }
      const w = lineDrawWidth(s, t, f.attrs.kind, px);
      const rd = t === "road" ? ROAD_DASH[f.attrs.kind ?? ""] : undefined;
      const dash = rd ? ` stroke-dasharray="${n(rd[0] * px)} ${n(rd[1] * px)}"` : t === "route" ? ` stroke-dasharray="${n(6 * px)} ${n(3 * px)}"` : "";
      out.push(`<polyline data-id="${esc(f.id)}" points="${pts(f.points)}" stroke="${t === "route" ? "#b0306a" : t === "road" ? roadColor(s, f.attrs.kind) : lineColor(s, t)}" stroke-width="${n(w)}"${dash}/>`);
    }
    out.push(`</g>`);
  }
  out.push(...stampsSvg(m, vis, o.stamps ?? {}));
  if (s.paper > 0) out.push(paperSvg(s, o.area ? [ax, ay, aw, ah] : [0, 0, W, H], px));
  // points
  const shown = (f: Feature) => o.allRanks || (f.minZoom ?? s.rankZoom[f.rank - 1]) <= zoom + 1e-9;
  const points = vis.filter((f) => f.kind === "point" && (f.type === "settlement" || f.type === "marker") && shown(f));
  if (points.length) {
    out.push(`<g id="points" stroke="${s.halo}" stroke-width="${n(1.2 * pxL)}">`);
    for (const f of points) {
      if (f.type === "marker") { // its kind's symbol in a disc (issue #9)
        const r = 11 * pxL, x = f.points[0], y = f.points[1];
        out.push(`<g data-id="${esc(f.id)}"><circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${s.halo}" stroke="${s.label}"/><text x="${n(x)}" y="${n(y + 5 * pxL)}" font-size="${n(14 * pxL)}" text-anchor="middle" stroke="none">${esc(markerSymbol(f.attrs))}</text></g>`);
        continue;
      }
      const d = (s.settlementPx[f.attrs.kind ?? "town"] ?? 5) * pxL;
      out.push(`<circle data-id="${esc(f.id)}" cx="${n(f.points[0])}" cy="${n(f.points[1])}" r="${n(d / 2)}" fill="${s.label}"/>`);
    }
    out.push(`</g>`);
  }
  // journeys (O4): each stop of a route numbered
  const badges: string[] = [];
  for (const f of vis) if (f.type === "route" && shown(f)) stopsOf(f, m).forEach((st, i) => {
    if (!Number.isFinite(st.x)) return; const r = 7.5 * pxL, y = st.y + 11 * pxL, x = st.x + 11 * pxL; // below right of the dot: names are above it
    badges.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="#ffffff" stroke="#b0306a" stroke-width="${n(1.5 * pxL)}"/><text x="${n(x)}" y="${n(y + 4 * pxL)}" font-size="${n(11 * pxL)}" font-weight="bold" fill="#b0306a" text-anchor="middle" font-family="${esc(s.font)}">${i + 1}</text>`);
  });
  if (badges.length) out.push(`<g id="journey-stops">`, ...badges, `</g>`);
  // labels
  const labels: string[] = []; const curves: string[] = [];
  for (const f of m.features) {
    if (f.hidden || !f.label || !shown(f) || f.type === "building" || !inArea(f)) continue;
    const area = f.type === "landmass" || f.type === "sea" || REALM_TYPES.has(f.type);
    const size = (f.type === "label" && f.attrs.size ? +f.attrs.size : area ? s.areaLabelPx : s.labelPx[f.rank - 1]) * pxL;
    if (f.type === "state") { // along its length, as large as it fits, in map units (issue #9)
      const lp = realmLabelPath(f.points);
      if (lp) {
        const ms = realmLabelSize(f.label, lp.length, W); const id = "zyx-curve-" + curves.length;
        curves.push(`<path id="${id}" d="M${pts(lp.path).replace(/ /g, " L")}" fill="none"/>`);
        labels.push(`<text font-size="${n(ms)}" dy="${n(ms * 0.35)}" letter-spacing="0.12em" stroke-width="${n(ms * 0.18)}" fill="${s.label}"><textPath href="#${id}" startOffset="50%">${esc(f.label)}</textPath></text>`);
        continue;
      }
    }
    let curve = f.type === "label" ? (f.kind === "line" ? f.points : f.attrs.along ? m.features.find((g) => g.id === f.attrs.along && g.kind === "line")?.points : undefined) : undefined;
    if (curve && curve.length >= 4) { // along a curve (D6), read left to right
      if (curve[curve.length - 2] < curve[0]) { const r: number[] = []; for (let i = curve.length - 2; i >= 0; i -= 2) r.push(curve[i], curve[i + 1]); curve = r; }
      const id = "zyx-curve-" + curves.length; curves.push(`<path id="${id}" d="M${pts(curve).replace(/ /g, " L")}" fill="none"/>`);
      labels.push(`<text font-size="${n(size)}" dy="${n(size * 0.35)}" fill="${s.label}"><textPath href="#${id}" startOffset="50%">${esc(f.label)}</textPath></text>`);
      continue;
    }
    if (f.kind === "none") continue;
    const at = f.type === "label" && f.attrs.x ? [+f.attrs.x, +f.attrs.y] : labelPoint(f); if (!at) continue;
    const dy = f.kind === "point" && f.type !== "label" ? -size * 0.6 : size * 0.35;
    const fill = f.type === "sea" ? s.seaLabel : s.label;
    labels.push(`<text x="${n(at[0])}" y="${n(at[1] + dy)}" font-size="${n(size)}"${area ? ' font-style="italic" letter-spacing="0.05em"' : ""}${f.rank === 1 && !area ? ' font-weight="bold"' : ""} fill="${fill}">${esc(f.label)}</text>`);
  }
  if (curves.length) out.push(`<defs>`, ...curves, `</defs>`);
  if (labels.length) out.push(`<g id="labels" font-family="${esc(s.font)}" text-anchor="middle" paint-order="stroke" stroke="${s.halo}" stroke-width="${n(3 * pxL)}" stroke-linejoin="round">`, ...labels, `</g>`);
  out.push(`</svg>`);
  return out.join("\n") + "\n";
}

/** Ripple lines in the sea along the coasts (parchment): each a wide coast-coloured stroke with a narrower sea-coloured one on it; the land drawn next covers their inner half. */
function ripplesSvg(s: Style, runs: number[][], px: number): string {
  const out = [`<g id="ripples" fill="none" stroke-linejoin="round">`]; const line = 0.8 * px;
  for (const r of [...s.ripples].sort((a, b) => b.px - a.px)) for (const run of runs) {
    const w = 2 * r.px * px;
    out.push(`<polyline points="${pts(run)}" stroke="${s.coast}" stroke-opacity="${r.alpha}" stroke-width="${n(w + line)}"/>`, `<polyline points="${pts(run)}" stroke="${s.sea}" stroke-width="${n(w - line)}"/>`);
  }
  out.push(`</g>`); return out.join("\n");
}

/** Paper grain (parchment): fine noise and larger stains, brown, over everything but the labels. */
function paperSvg(s: Style, [x, y, w, h]: number[], px: number): string {
  const fine = n(0.9 / px), coarse = n(0.012 / px);
  return [`<filter id="paper-grain" x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox">`,
    `<feTurbulence type="fractalNoise" baseFrequency="${fine}" numOctaves="2" seed="3" result="fine"/>`,
    `<feTurbulence type="fractalNoise" baseFrequency="${coarse}" numOctaves="3" seed="7" result="coarse"/>`,
    `<feComposite in="fine" in2="coarse" operator="arithmetic" k1="0" k2="0.5" k3="0.5" k4="0"/>`,
    `<feColorMatrix type="matrix" values="0 0 0 0 0.35  0 0 0 0 0.24  0 0 0 0 0.12  ${n(0.9 * s.paper)} 0 0 0 ${n(-0.38 * s.paper)}"/>`,
    `</filter>`, `<rect id="paper" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" filter="url(#paper-grain)"/>`].join("\n");
}

/** Stamps: each symbol used is defined once and placed with <use>, lower symbols in front. */
function stampsSvg(m: MapModel, vis: Feature[], custom: Record<string, string>): string[] {
  const placed: { id: string; x: number; y: number; h: number }[] = []; const defs = new Map<string, string>();
  for (const f of vis) {
    if (f.type !== "stamp" || f.kind !== "points") continue;
    const sym = f.attrs.symbol ?? ""; const key = f.attrs.set ? f.attrs.set + "/" + sym : sym;
    const id = "zyx-stamp-" + key.replace(/[^\w-]/g, "_");
    if (!defs.has(id)) {
      const svg = f.attrs.set ? custom[key] : undefined; const parts = SYMBOLS[sym];
      if (svg) defs.set(id, `<image x="-0.5" y="-1" width="1" height="1" preserveAspectRatio="xMidYMax meet" href="${esc("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg))}"/>`);
      else if (parts) defs.set(id, parts.map((p) => `<${p.closed ? "polygon" : "polyline"} points="${pts(p.pts)}" fill="${p.fill ?? "none"}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.width ?? 0.05}" stroke-linecap="round" stroke-linejoin="round"` : ""}/>`).join(""));
      else defs.set(id, `<circle cx="0" cy="-0.5" r="0.25" fill="none" stroke="#b0306a" stroke-width="0.08"/>`);
    }
    const s = stampSize(f, m);
    for (let i = 0; i < f.points.length; i += 2) placed.push({ id, x: f.points[i], y: f.points[i + 1], h: s * stampJitter(f.points[i], f.points[i + 1]) });
  }
  if (!placed.length) return [];
  placed.sort((a, b) => a.y - b.y);
  const out = [`<defs>`]; for (const [id, body] of defs) out.push(`<symbol id="${id}" viewBox="-0.5 -1 1 1" overflow="visible">${body}</symbol>`); out.push(`</defs>`, `<g id="stamps">`);
  for (const p of placed) out.push(`<use href="#${p.id}" x="${n(p.x - p.h / 2)}" y="${n(p.y - p.h)}" width="${n(p.h)}" height="${n(p.h)}"/>`);
  out.push(`</g>`);
  return out;
}
