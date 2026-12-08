// Export a map, or an area of it, to SVG or PNG (M5, E1, E2). SVG comes from the engine (ADR 0002, 0003).
// PNG is drawn off screen by the same PixiJS renderer as the view (ADR 0003), tile by tile, so an image
// wider than WebGL allows in one go still works; it looks like the editor at that zoom.
import { App, Modal, Notice, Setting, TFile } from "obsidian";
import type { MapModel } from "../engine/model/map.ts";
import { renderSvg } from "../engine/export/svg.ts";
import { STYLE_NAMES, styleNamed } from "../engine/style.ts";
import { Camera } from "../renderer/camera.ts";
import { PixiRenderer } from "../renderer/pixi.ts";

export type Area = [number, number, number, number];

export interface PngOptions { width: number; density: number; stampSource?: (set: string, symbol: string) => Promise<string | null> }

/** A PNG of an area of a map, `width` device pixels wide, drawn as the editor draws it at that zoom. */
export async function renderPng(model: MapModel, area: Area, o: PngOptions): Promise<Blob> {
  const W = Math.round(o.width), H = Math.round((o.width * area[3]) / area[2]);
  const cssW = W / o.density, cssH = H / o.density; const TILE = 1024; // CSS px
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const ctx = out.getContext("2d")!; ctx.fillStyle = styleNamed(model.style).sea; ctx.fillRect(0, 0, W, H);
  const host = document.body.createDiv(); host.setCssStyles({ position: "fixed", left: "-20000px", top: "0", width: `${TILE}px`, height: `${TILE}px` });
  const r = new PixiRenderer(undefined, o.density); // in the map's own style
  try {
    await r.mount(host, TILE, TILE);
    if (o.stampSource) r.stampSource = o.stampSource;
    // strokes as in the editor when the whole map fits a view of this size: they scale with the map (Z1)
    r.setFitScale(Math.min(cssW / model.width, cssH / model.height)); r.setModel(model);
    await r.assetsLoaded(); r.setModel(model);
    const scale = cssW / area[2];
    for (let ty = 0; ty * TILE < cssH; ty++) for (let tx = 0; tx * TILE < cssW; tx++) {
      const tw = Math.min(TILE, cssW - tx * TILE), th = Math.min(TILE, cssH - ty * TILE);
      r.resize(Math.ceil(tw), Math.ceil(th));
      const cam = new Camera(); cam.w = Math.ceil(tw); cam.h = Math.ceil(th); cam.scale = scale;
      cam.ox = area[0] + (tx * TILE) / scale; cam.oy = area[1] + (ty * TILE) / scale;
      r.draw(cam, performance.now());
      ctx.drawImage(r.snapshot(Math.ceil(tw), Math.ceil(th)), Math.round(tx * TILE * o.density), Math.round(ty * TILE * o.density));
      await new Promise((res) => setTimeout(res, 0)); // let the window breathe between tiles
    }
  } finally { r.destroy(); host.remove(); }
  return await new Promise<Blob>((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error("The PNG could not be made."))), "image/png"));
}

export interface ExportChoice { format: "svg" | "png"; area: "map" | "view"; width: number; density: number; allNames: boolean; /** A built-in style, instead of the map's own (E3). */ style?: string }

/** The export dialog: what (the whole map, or the area in view), as what, and how big. */
export class ExportModal extends Modal {
  private c: ExportChoice;
  constructor(app: App, private hasView: boolean, private done: (c: ExportChoice) => void, private mapStyle = "atlas") {
    super(app);
    this.c = { format: "png", area: "map", width: 4096, density: 1, allNames: true };
  }
  onOpen() {
    this.setTitle("Export map"); const el = this.contentEl; el.empty();
    new Setting(el).setName("Area").setDesc("The whole map, or what the view shows now.").addDropdown((d) => {
      d.addOption("map", "Whole map"); if (this.hasView) d.addOption("view", "Area in view");
      d.setValue(this.c.area).onChange((v) => { this.c.area = v as ExportChoice["area"]; this.c.allNames = v === "map"; this.onOpen(); });
    });
    new Setting(el).setName("Style").setDesc("How the map looks in the export; the file keeps its own style.").addDropdown((d) => {
      d.addOption("", `The map's (${this.mapStyle})`); for (const s of STYLE_NAMES) if (s !== this.mapStyle) d.addOption(s, s[0].toUpperCase() + s.slice(1));
      d.setValue(this.c.style ?? "").onChange((v) => (this.c.style = v || undefined));
    });
    new Setting(el).setName("Format").addDropdown((d) => d.addOptions({ png: "PNG image", svg: "SVG (vector)" }).setValue(this.c.format).onChange((v) => { this.c.format = v as ExportChoice["format"]; this.onOpen(); }));
    if (this.c.format === "png") {
      new Setting(el).setName("Width").setDesc("In pixels. The height follows the area's shape.").addText((t) => { t.inputEl.type = "number"; t.setValue(String(this.c.width)).onChange((v) => { const n = Math.round(Number(v)); if (n >= 256 && n <= 16384) this.c.width = n; }); });
      new Setting(el).setName("Pixel density").setDesc("2× draws names, symbols and lines twice as large, for print or a high-density screen.").addDropdown((d) => d.addOptions({ "1": "1×", "2": "2×", "3": "3×" }).setValue(String(this.c.density)).onChange((v) => (this.c.density = Number(v))));
    } else {
      new Setting(el).setName("Every name").setDesc("All names, whatever the zoom; otherwise the names the editor shows at that zoom.").addToggle((t) => t.setValue(this.c.allNames).onChange((v) => (this.c.allNames = v)));
    }
    new Setting(el).addButton((b) => b.setButtonText("Export").setCta().onClick(() => { this.close(); this.done(this.c); })).addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
  }
}

/** Write an export next to the map: `<map>.svg`, `<map>-area.png`, … (replacing an earlier one). */
export async function saveExport(app: App, mapPath: string, suffix: string, ext: string, data: string | ArrayBuffer): Promise<string> {
  const path = mapPath.replace(/\.zyxm$/, "") + suffix + "." + ext;
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) { if (typeof data === "string") await app.vault.modify(existing, data); else await app.vault.modifyBinary(existing, data); }
  else if (typeof data === "string") await app.vault.create(path, data); else await app.vault.createBinary(path, data);
  new Notice(`Exported ${path}`);
  return path;
}

export { renderSvg };
