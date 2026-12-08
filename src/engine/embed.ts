// A map in a note (M5, O2): the `zyxmap` code block.
//   ```zyxmap
//   map: [[thettana]]           (a link to the map, or its path)
//   area: 1179 602 64 40        (optional: x y width height in the map's units)
//   height: 360                 (optional: in pixels; else the area's own shape at the note's width)
//   names: all                  (optional: every name, whatever the zoom)
//   ```
// Engine code: no Obsidian.

export interface EmbedSpec { map: string; area?: [number, number, number, number]; height?: number; allNames: boolean }
export type EmbedResult = { spec: EmbedSpec } | { error: string };

const EXAMPLE = "map: [[thettana]]\narea: 1179 602 64 40";

export function parseEmbed(source: string): EmbedResult {
  const spec: Partial<EmbedSpec> = { allNames: false };
  for (const raw of source.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim(); if (!line) continue;
    const m = /^([a-z]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) return { error: `\`${line}\` is not a setting. Write one per line, like:\n${EXAMPLE}` };
    const [, key, value] = m;
    switch (key.toLowerCase()) {
      case "map": { const l = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(value); spec.map = (l ? l[1] : value).trim(); break; }
      case "area": {
        const a = value.split(/[\s,]+/).map(Number);
        if (a.length !== 4 || a.some((v) => !Number.isFinite(v)) || a[2] <= 0 || a[3] <= 0) return { error: `area is "x y width height" in the map's units, like area: 1179 602 64 40. Got \`${value}\`.` };
        spec.area = a as [number, number, number, number]; break;
      }
      case "height": { const h = Number(value.replace(/px$/, "")); if (!(h >= 80 && h <= 4000)) return { error: `height is in pixels, from 80 to 4000, like height: 360. Got \`${value}\`.` }; spec.height = h; break; }
      case "names": { if (value !== "all" && value !== "zoom") return { error: `names is all (every name) or zoom (the names shown at that zoom). Got \`${value}\`.` }; spec.allNames = value === "all"; break; }
      default: return { error: `Unknown setting \`${key}\`. The settings are map, area, height and names.` };
    }
  }
  if (!spec.map) return { error: `Say which map to show, like:\n${EXAMPLE}` };
  return { spec: spec as EmbedSpec };
}
