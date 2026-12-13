// A map, or an area of it, in a note (M5, O2): the `zyxmap` code block. Drawn as an SVG by the engine
// (no WebGL per embed), with the map's generated content from the shared map service. A click opens the
// map at that area; the embed is drawn again when the map changes.
import { MarkdownRenderChild, TFile } from "obsidian";
import { parseEmbed, type EmbedSpec } from "../engine/embed.ts";
import { renderSvg } from "../engine/export/svg.ts";
import type { MapService } from "./MapService.ts";

export interface EmbedHost {
  maps: MapService;
  /** Open a map, showing an area of it if given. */
  openMap(file: TFile, area: [number, number, number, number] | undefined, newTab: boolean): Promise<void>;
}

export class MapEmbed extends MarkdownRenderChild {
  private file: TFile | null = null;
  private timer = 0;
  /** For the bench harness: how long the last drawing took, and how big the SVG was. */
  last: { ms: number; bytes: number } | null = null;
  constructor(el: HTMLElement, private host: EmbedHost, private source: string, private sourcePath: string) { super(el); }

  onload() {
    this.containerEl.addClass("zyx-maps-embed");
    void this.draw();
    this.registerEvent(this.host.maps.app.vault.on("modify", (f) => {
      if (this.file && f.path === this.file.path) { window.clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.draw(), 300); }
    }));
    this.registerEvent(this.host.maps.app.vault.on("rename", () => { if (this.file && !this.host.maps.app.vault.getAbstractFileByPath(this.file.path)) void this.draw(); }));
  }
  onunload() { window.clearTimeout(this.timer); }

  private fail(text: string) {
    const el = this.containerEl; el.empty(); el.addClass("is-error");
    el.createDiv({ cls: "zyx-maps-embed-error", text: "Zyx Maps: " + text });
  }

  async draw() {
    const parsed = parseEmbed(this.source);
    if ("error" in parsed) { this.fail(parsed.error); return; }
    const spec: EmbedSpec = parsed.spec;
    const file = this.host.maps.resolve(spec.map, this.sourcePath);
    if (!file) { this.fail(`no map \`${spec.map}\` in this vault.`); return; }
    this.file = file; const t0 = performance.now();
    const m = await this.host.maps.displayModel(file.path);
    if (!m) { this.fail(`could not read ${file.path}.`); return; }
    let area: [number, number, number, number] = spec.area ?? [0, 0, m.width, m.height];
    const width = Math.max(320, Math.round(this.containerEl.clientWidth || 700));
    if (spec.height) { // as a map view of that size shows it: the area in the middle, with what is around it to fill the frame
      const frame = width / spec.height, own = area[2] / area[3];
      if (own < frame) { const w = area[3] * frame; area = [area[0] - (w - area[2]) / 2, area[1], w, area[3]]; }
      else { const h = area[2] / frame; area = [area[0], area[1] - (h - area[3]) / 2, area[2], h]; }
    }
    const svg = renderSvg(m, { area: spec.area || spec.height ? area : undefined, pxWidth: width, allRanks: spec.allNames, stamps: await this.host.maps.stampsFor(m, file.path), title: m.name });
    const el = this.containerEl; el.empty(); el.removeClass("is-error");
    const frame = el.createDiv({ cls: "zyx-maps-embed-frame", attr: { title: `Open ${m.name}${spec.area ? " at this area" : ""} (Ctrl-click: in a new tab)` } });
    if (spec.height) frame.setCssStyles({ height: `${spec.height}px` }); else frame.setCssStyles({ aspectRatio: `${area[2]} / ${area[3]}` });
    // parsed as SVG, not set as HTML: nothing in it runs, and the document only holds what the engine wrote
    const svgDoc = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
    const s = svgDoc.nodeName === "svg" ? (frame.appendChild(frame.doc.importNode(svgDoc, true)) as unknown as SVGSVGElement) : null;
    if (!s) frame.createDiv({ cls: "zyx-maps-embed-error", text: "Zyx Maps: the map could not be drawn." });
    if (s) { s.removeAttribute("width"); s.removeAttribute("height"); s.setAttribute("preserveAspectRatio", "xMidYMid meet"); }
    const cap = el.createDiv({ cls: "zyx-maps-embed-caption", text: m.name + (spec.area ? " · area" : "") });
    // a link by name that more than one map in the vault answers to: say which one this is, as Obsidian picked it
    const name = (spec.map.split("/").pop() ?? spec.map).replace(/[.]zyxm$/, "");
    const same = spec.map.includes("/") ? [] : this.host.maps.app.vault.getFiles().filter((f) => f.extension === "zyxm" && f.basename === name);
    if (same.length > 1) cap.createSpan({ cls: "zyx-maps-embed-warning", text: ` · ${same.length} maps are called ${name}; this is ${file.path}. Write its path to choose: map: [[${file.path.replace(/[.]zyxm$/, "")}]]` });
    frame.onclick = (e) => { void this.host.openMap(file, spec.area, e.ctrlKey || e.metaKey); };
    this.last = { ms: performance.now() - t0, bytes: svg.length }; el.dataset.drawn = String(Date.now());
  }
}
