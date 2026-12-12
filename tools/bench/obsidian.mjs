// Launch a sandboxed Obsidian (own user-data dir, so an Obsidian already running is untouched) on a
// throwaway copy of the ZyxMapsDocs vault (ADR 0004), and drive it over the Chrome DevTools Protocol.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SOURCE_VAULT = path.join(ROOT, "ZyxMapsDocs");
export let VAULT = "";
const UD = path.join(os.tmpdir(), "zyxbench-userdata");
export const PLUGIN = "zyx-maps";

/** Copy the docs vault (with the freshly built plugin) to a temp folder. */
function copyVault() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "zyxmaps-vault-"));
  fs.cpSync(SOURCE_VAULT, dest, { recursive: true, filter: (src) => !/workspace.*.json$/.test(src) && !src.includes(".zyxmaps-cache") });
  // the test maps as committed (tests/fixtures), whatever someone is trying out in the vault itself; the generated
  // Thettana is not in git: it is made the first time (tools/test-maps.ts)
  if (!fs.existsSync(path.resolve(import.meta.dirname, "../../tests/fixtures/TestMaps/Thettana/thettana.zyxm")))
    execFileSync(process.execPath, [path.resolve(import.meta.dirname, "../test-maps.ts")], { stdio: "inherit" });
  fs.cpSync(path.resolve(import.meta.dirname, "../../tests/fixtures/TestMaps"), path.join(dest, "TestMaps"), { recursive: true });
  return dest;
}
const EXE = path.join(process.env.LOCALAPPDATA, "Programs", "Obsidian", "Obsidian.exe");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ port = 9333, width = 1600, height = 1000 } = {}) {
  VAULT = copyVault();
  fs.mkdirSync(UD, { recursive: true });
  const ad = path.join(process.env.APPDATA, "obsidian");
  const asar = fs.readdirSync(ad).filter((f) => /^obsidian-[\d.]+\.asar$/.test(f)).sort().pop();
  if (asar && !fs.existsSync(path.join(UD, asar))) fs.copyFileSync(path.join(ad, asar), path.join(UD, asar));
  fs.writeFileSync(path.join(UD, "obsidian.json"), JSON.stringify({ updateDisabled: true, vaults: { zyxbench0000vault: { path: VAULT, ts: Date.now(), open: true } } }));
  const od = path.join(VAULT, ".obsidian"); fs.mkdirSync(od, { recursive: true });
  fs.writeFileSync(path.join(od, "community-plugins.json"), JSON.stringify([PLUGIN]));
  const proc = spawn(EXE, [`--user-data-dir=${UD}`, `--remote-debugging-port=${port}`, "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion"], { stdio: "ignore", detached: false });
  let target;
  for (let i = 0; i < 120 && !target; i++) {
    await sleep(500);
    try { const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); target = list.find((t) => t.type === "page" && t.url.startsWith("app://obsidian.md/index.html")); } catch { /* not up yet */ }
  }
  if (!target) throw new Error("Obsidian page target not found");
  const cdp = await connect(target.webSocketDebuggerUrl);
  cdp.proc = proc;
  await cdp.waitFor("!!(window.app && app.workspace && app.workspace.layoutReady)");
  await cdp.eval(`const w = require("@electron/remote").getCurrentWindow(); if (w.isMaximized()) w.unmaximize(); w.setBounds({ x: 40, y: 20, width: ${width}, height: ${height} }); w.focus();`);
  await cdp.send("Page.bringToFront");
  return cdp;
}

export async function killSandbox() {
  try { execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"name='Obsidian.exe'\" | Where-Object { $_.CommandLine -like '*zyxbench-userdata*' -and $_.CommandLine -notlike '*--type=*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"]); } catch { /* none */ }
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const listeners = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
    else for (const l of listeners) l(msg);
  };
  const c = {
    send: (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); }),
    on: (f) => listeners.push(f),
    async eval(expr) {
      const r = await c.send("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error("page: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
      return r.result.value;
    },
    async waitFor(cond, ms = 60000) {
      const t = Date.now();
      while (Date.now() - t < ms) { try { if (await c.eval(`return ${cond}`)) return; } catch { /* reloading */ } await sleep(250); }
      throw new Error("timeout waiting for " + cond);
    },
    async enablePlugin() {
      await c.eval(`
        app.plugins.setEnable(true);
        if (!app.plugins.plugins['zyx-maps']) await app.plugins.enablePluginAndSave('zyx-maps');
        document.querySelectorAll('.modal-container').forEach(m => m.remove());
        app.workspace.leftSplit?.collapse(); app.workspace.rightSplit?.collapse();`);
      await c.waitFor("!!app.plugins.plugins['zyx-maps']");
    },
    async reload() {
      await c.send("Page.reload", { ignoreCache: false });
      await sleep(1500);
      await c.waitFor("!!(window.app && app.workspace && app.workspace.layoutReady)");
      await c.enablePlugin();
    },
    async gc() { await c.send("HeapProfiler.enable"); await c.send("HeapProfiler.collectGarbage"); },
    close() { try { ws.close(); } catch { /* */ } },
  };
  return c;
}

/** Memory of every process of the sandboxed Obsidian, grouped by Chromium process type (MB). */
export function processMemory() {
  const ps = `Get-CimInstance Win32_Process -Filter "name='Obsidian.exe'" | Where-Object { $_.CommandLine -like '*zyxbench-userdata*' } | ForEach-Object { "$($_.ProcessId)|$($_.WorkingSetSize)|$($_.PrivatePageCount)|$($_.CommandLine)" }`;
  const out = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" });
  const res = {};
  for (const line of out.trim().split(/\r?\n/)) {
    const [, ws, priv, cmd] = line.split("|");
    const type = /--type=([\w-]+)/.exec(cmd)?.[1] ?? "browser";
    const r = (res[type] ??= { workingSetMB: 0, privateMB: 0, n: 0 });
    r.workingSetMB += +ws / 1048576; r.privateMB += +priv / 1048576; r.n++;
  }
  for (const k in res) { res[k].workingSetMB = Math.round(res[k].workingSetMB); res[k].privateMB = Math.round(res[k].privateMB); }
  return res;
}

export function machineInfo() {
  const ps = `$c=(Get-CimInstance Win32_Processor | Select-Object -First 1).Name; $g=(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name + ' @' + $_.CurrentRefreshRate + 'Hz ' + $_.CurrentHorizontalResolution + 'x' + $_.CurrentVerticalResolution }) -join '; '; $m=[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB); $o=(Get-CimInstance Win32_OperatingSystem).Caption; "$c|$g|$m|$o"`;
  const [cpu, gpu, ramGB, os] = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).trim().split("|");
  return { cpu: cpu.trim(), gpu, ramGB: +ramGB, os };
}

export function stats(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const r = (x) => Math.round(x * 100) / 100;
  return { n: a.length, median: r(q(0.5)), p95: r(q(0.95)), p99: r(q(0.99)), max: r(s[s.length - 1]), over16_7: a.filter((x) => x > 17.5).length, over33: a.filter((x) => x > 34).length };
}
