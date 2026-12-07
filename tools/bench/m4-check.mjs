// M4 check in a sandboxed Obsidian: sub-maps and zoom, with real mouse and keyboard events (DevTools
// Input domain) on a throwaway copy of the test vault. Writes ZyxMapsDocs/milestones/m4-data/.
// Usage: npm run build && node tools/bench/m4-check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, VAULT } from "./obsidian.mjs";

const OUT = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/milestones/m4-data");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TH = "TestMaps/Thettana/thettana.zyxm";
const report = { steps: [] };
await killSandbox();
const c = await launch();
const shot = async (name) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const mouse = (type, x, y, buttons = 0, modifiers = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1, modifiers });
const key = (k, code, vk, modifiers = 0) => c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers }).then(() => c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }));
const read = (p) => { try { return fs.readFileSync(path.join(VAULT, p), "utf8"); } catch { return null; } };
const waitFor = async (pred, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await pred()) return true; await sleep(100); } return false; };
const step = (name, data) => { report.steps.push({ name, ...data }); console.log(name, JSON.stringify(data)); };
const open = (p) => c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(p)}); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view; const t = performance.now(); while (leaf.view.genInfo.source === 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 20)); window.__v.fit(); window.__v.mapEl.focus(); return leaf.view.file.path;`);
const screen = (x, y) => c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(${x}, ${y}); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
const viewState = () => c.eval(`const v = window.__v; return { file: v.file?.path, problems: v.problems.map(p => p.code), inherited: v.model.features.filter(f => f.section === 'inherited').map(f => f.id) };`);
try {
  await c.enablePlugin();
  // ---- 4.1: a sub-map around Harrow, drawn with the Sub-map tool
  await open(TH);
  await c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(1216, 858); v.cam.zoomAt(4, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`);
  await sleep(400);
  await key("m", "KeyM", 77);
  const icon = await c.eval(`return !!window.__v.contentEl.querySelector('.zyx-maps-toolbar button.is-active svg')`);
  const [ax, ay] = await screen(1196, 845), [bx, by] = await screen(1236, 870);
  await mouse("mousePressed", ax, ay, 1); for (let k = 1; k <= 10; k++) await mouse("mouseMoved", ax + ((bx - ax) * k) / 10, ay + ((by - ay) * k) / 10, 1); await mouse("mouseReleased", bx, by);
  const modal = await waitFor(() => c.eval(`return !!document.querySelector('.modal-container .modal')`), 3000);
  await shot("submap-dialog.png");
  await c.eval(`const i = document.querySelector('.modal input[type=text]'); i.focus(); i.select();`);
  await c.send("Input.insertText", { text: "Harrow" }); await key("Enter", "Enter", 13);
  const child = "TestMaps/Thettana/cities/harrow.zyxm";
  const created = await waitFor(() => read(child) !== null);
  const parentLine = await waitFor(() => /\nsubmap\(map=\[\[harrow\]\], area="[\d. ]+", level=city\)\n/.test(read(TH) ?? ""));
  const head = (read(child) ?? "").split("\n").slice(0, 14).join("\n");
  step("Sub-map tool: a rectangle around Harrow, named Harrow, makes cities/harrow.zyxm and a submap line", { icon, modal, created, parentLine, head });
  // the submap line is one edit in the parent: undo and redo it (the child file stays: deleting files is the author's call)
  await c.eval(`window.__v.mapEl.focus()`); await key("z", "KeyZ", 90, 2);
  const lineGone = await waitFor(() => !(read(TH) ?? "").includes("[[harrow]]"), 4000);
  await key("y", "KeyY", 89, 2);
  step("Ctrl+Z removes the submap line from the parent, Ctrl+Y puts it back", { lineGone, back: await waitFor(() => (read(TH) ?? "").includes("[[harrow]]"), 4000) });
  // the child opens with its inherited outlines, read-only, and no problems
  await open(child); await sleep(500);
  step("The new city opens: inherited Aurelan coast, no problems", await viewState());
  await shot("submap-child.png");
} finally {
  fs.writeFileSync(path.join(OUT, "m4-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
