import type { Camera } from "../camera.ts";
import type { World, Ring } from "../../world/synth.ts";
import type { LodData } from "../../world/lod.ts";
import { COLORS, DrawState, MapRenderer } from "./types.ts";

const NS = "http://www.w3.org/2000/svg";
const f1 = (n: number) => Math.round(n * 10) / 10;
function ringsD(lands: { outer: Ring; holes: Ring[] }[]) {
  const parts: string[] = [];
  const add = (r: Ring) => { let s = "M" + f1(r[0]) + " " + f1(r[1]); for (let i = 2; i < r.length; i += 2) s += "L" + f1(r[i]) + " " + f1(r[i + 1]); parts.push(s + "Z"); };
  for (const l of lands) { add(l.outer); for (const h of l.holes) add(h); }
  return parts.join("");
}
function riversD(rivers: Float32Array[]) {
  let s = ""; for (const r of rivers) { s += "M" + f1(r[0]) + " " + f1(r[1]); for (let i = 2; i < r.length; i += 2) s += "L" + f1(r[i]) + " " + f1(r[i + 1]); }
  return s;
}

/**
 * mode "screen": markers and labels keep a constant screen size (each one is moved every frame).
 * mode "static": markers and labels live in the world group and scale with it (one transform per frame).
 */
export class SvgRenderer implements MapRenderer {
  readonly name: string;
  private svg!: SVGSVGElement; private g!: SVGGElement; private top!: SVGGElement;
  private world!: World;
  private items: { el: SVGElement; x: number; y: number; tier: number; vis: boolean; a: number }[] = [];
  private ov!: SVGGElement;
  constructor(private mode: "screen" | "static") { this.name = mode === "screen" ? "svg" : "svg-static"; }

  async init(host: HTMLElement, world: World, _lod: LodData | null, w: number, h: number) {
    this.world = world;
    const svg = (this.svg = document.createElementNS(NS, "svg")); host.appendChild(svg);
    svg.style.background = COLORS.sea;
    svg.innerHTML = `<defs>
      <circle id="zm0" r="3" fill="${COLORS.village}" stroke="${COLORS.halo}" stroke-width="1.5"/>
      <path id="zm1" d="M0 -5 L5 4 L-5 4Z" fill="${COLORS.mountain}"/>
      <circle id="zm2" r="3" fill="${COLORS.tree}"/></defs>`;
    this.g = document.createElementNS(NS, "g"); svg.appendChild(this.g);
    const land = document.createElementNS(NS, "path");
    land.setAttribute("d", ringsD(world.lands)); land.setAttribute("fill", COLORS.land); land.setAttribute("fill-rule", "evenodd");
    land.setAttribute("stroke", COLORS.coast); land.setAttribute("stroke-width", "1"); land.setAttribute("vector-effect", "non-scaling-stroke");
    this.g.appendChild(land);
    const riv = document.createElementNS(NS, "path");
    riv.setAttribute("d", riversD(world.rivers)); riv.setAttribute("fill", "none"); riv.setAttribute("stroke", COLORS.river);
    riv.setAttribute("stroke-width", "1.3"); riv.setAttribute("vector-effect", "non-scaling-stroke");
    this.g.appendChild(riv);
    this.top = this.mode === "screen" ? (document.createElementNS(NS, "g") as SVGGElement) : this.g;
    if (this.mode === "screen") svg.appendChild(this.top);
    const k = 1; // static: marker size in world units
    const frag = document.createDocumentFragment();
    for (const m of world.markers) {
      const u = document.createElementNS(NS, "use"); u.setAttribute("href", "#zm" + m.kind);
      if (this.mode === "static") u.setAttribute("transform", `translate(${f1(m.x)} ${f1(m.y)}) scale(${k})`);
      frag.appendChild(u); this.items.push({ el: u, x: m.x, y: m.y, tier: m.tier, vis: true, a: 1 });
    }
    for (const l of world.labels) {
      const t = document.createElementNS(NS, "text"); t.textContent = l.text;
      t.setAttribute("text-anchor", "middle"); t.setAttribute("paint-order", "stroke"); t.setAttribute("stroke", COLORS.halo);
      t.setAttribute("stroke-width", "3"); t.setAttribute("fill", COLORS.label);
      t.setAttribute("font-size", String((l.tier === 0 ? 14 : 12) * k)); if (l.tier === 0) t.setAttribute("font-weight", "bold");
      if (this.mode === "static") { t.setAttribute("x", String(f1(l.x))); t.setAttribute("y", String(f1(l.y - 6 * k))); t.setAttribute("stroke-width", String(3 * k)); }
      frag.appendChild(t); this.items.push({ el: t, x: l.x, y: l.y, tier: l.tier, vis: true, a: 1 });
    }
    this.top.appendChild(frag);
    this.ov = document.createElementNS(NS, "g"); svg.appendChild(this.ov);
    this.resize(w, h);
  }
  resize(w: number, h: number) { this.svg.setAttribute("width", String(w)); this.svg.setAttribute("height", String(h)); }
  draw(cam: Camera, st: DrawState) {
    const s = cam.scale;
    this.g.setAttribute("transform", `matrix(${s} 0 0 ${s} ${-cam.ox * s} ${-cam.oy * s})`);
    const [vx0, vy0, vx1, vy1] = cam.view(); const pad = 100 / s;
    for (const it of this.items) {
      const a = st.tierAlpha[it.tier];
      const vis = a > 0 && it.x > vx0 - pad && it.x < vx1 + pad && it.y > vy0 - pad && it.y < vy1 + pad;
      if (vis !== it.vis) { it.vis = vis; it.el.style.display = vis ? "" : "none"; }
      if (!vis) continue;
      if (a !== it.a) { it.a = a; it.el.style.opacity = String(a); }
      if (this.mode === "screen") {
        const x = (it.x - cam.ox) * s, y = (it.y - cam.oy) * s;
        it.el.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      }
    }
    if (st.overlay) {
      this.ov.innerHTML = st.overlay.rects.map((r) => `<rect x="${(r[0] - cam.ox) * s}" y="${(r[1] - cam.oy) * s}" width="${(r[2] - r[0]) * s}" height="${(r[3] - r[1]) * s}" fill="none" stroke="#d0306a" stroke-width="2" stroke-dasharray="6 4"/>`).join("");
    } else if (this.ov.firstChild) this.ov.innerHTML = "";
  }
  destroy() { this.svg.remove(); }
}
