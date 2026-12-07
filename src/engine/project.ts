// Map projects (ADR 0007): a project is a folder holding one `<name>.zyxmaps` file. Maps belong to the
// nearest project folder above them, and map links resolve inside that folder only.
// Pure functions over vault-relative paths ("/" separated). Engine code: no Obsidian imports.
import type { MapLinkResult } from "./format/validator.ts";

export const PROJECT_EXT = "zyxmaps";
export const MAP_EXT = "zyxm";
export const CACHE_DIR = ".zyxmaps-cache";

export interface ProjectFile {
  zyxmaps: 1;            // project file format version
  id: string;
  name: string;
  root: string;          // root map, relative to the project folder
  units?: string;
  style?: string;
  generator?: string;
}

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const join = (a: string, b: string) => (a ? a + "/" + b : b);

/** Normalise a relative path; returns null if it climbs above its start. */
export function normalise(p: string): string | null {
  const out: string[] = [];
  for (const part of p.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!out.length) return null; out.pop(); } else out.push(part);
  }
  return out.join("/");
}

/** The project folder a map belongs to, or null for a standalone map. `paths` is every file in the vault. */
export function projectOf(mapPath: string, paths: Iterable<string>): string | null {
  const projectDirs = new Set<string>();
  for (const p of paths) if (p.endsWith("." + PROJECT_EXT)) projectDirs.add(dirOf(p));
  let d = dirOf(mapPath);
  for (;;) { if (projectDirs.has(d)) return d; if (!d) return null; d = dirOf(d); }
}

export function projectFileIn(dir: string, paths: Iterable<string>): string | null {
  for (const p of paths) if (p.endsWith("." + PROJECT_EXT) && dirOf(p) === dir) return p;
  return null;
}

export interface Resolved { result: MapLinkResult; path?: string; }

/**
 * Resolve a map link target (`zyx`, `cities/zyx`, `cities/zyx.zyxm`) inside a project.
 * With a "/", the target is a path from the project folder. Without one, it is a file name that
 * must be unique in the project. Standalone maps (no project) resolve next to the map.
 */
export function resolveMapLink(target: string, fromMap: string, paths: Iterable<string>): Resolved {
  const all = [...paths];
  const root = projectOf(fromMap, all) ?? dirOf(fromMap);
  const t = target.endsWith("." + MAP_EXT) ? target : target + "." + MAP_EXT;
  if (t.includes("/")) {
    const rel = normalise(t); if (rel === null) return { result: "outside" };
    const full = join(root, rel);
    return all.includes(full) ? { result: "ok", path: full } : { result: "missing" };
  }
  const inProject = all.filter((p) => p.endsWith("/" + t) || p === t).filter((p) => (root ? p.startsWith(root + "/") : true));
  const own = inProject.filter((p) => projectOf(p, all) === projectOf(fromMap, all));
  if (own.length === 1) return { result: "ok", path: own[0] };
  return { result: own.length ? "ambiguous" : "missing" };
}

/** The link to write from one map to another: the bare name when it is unique, else the project-relative path. */
export function linkFor(fromMap: string, toMap: string, paths: Iterable<string>): string {
  const all = [...paths];
  const base = toMap.slice(toMap.lastIndexOf("/") + 1).replace(/\.zyxm$/, "");
  if (resolveMapLink(base, fromMap, all).path === toMap) return base;
  const root = projectOf(fromMap, all) ?? dirOf(fromMap);
  return (root ? toMap.slice(root.length + 1) : toMap).replace(/\.zyxm$/, "");
}

export function newProjectFile(name: string, root: string, id: string): ProjectFile {
  return { zyxmaps: 1, id, name, root, units: "1 unit = 10 km", style: "atlas" };
}

/** Problems with a project file's JSON, for people who edited it by hand. */
export function checkProjectFile(text: string): { file?: ProjectFile; problems: string[] } {
  let j: unknown;
  try { j = JSON.parse(text); } catch (e) { return { problems: [`The project file is not valid JSON: ${(e as Error).message}`] }; }
  const p: string[] = []; const o = j as Record<string, unknown>;
  if (o.zyxmaps !== 1) p.push("`zyxmaps` must be 1 (the project file format version).");
  for (const k of ["id", "name", "root"]) if (typeof o[k] !== "string" || !o[k]) p.push(`\`${k}\` must be a non-empty text value.`);
  return { file: p.length ? undefined : (o as unknown as ProjectFile), problems: p };
}
