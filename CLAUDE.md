# Zyx Maps

Open-source (MIT), desktop-only Obsidian plugin that generates and hand-draws fantasy maps, from world level down to city and district level. Maps are saved as `.zyxm` text files in the vault.

## Source of truth

- `docs/prd.md` — product requirements. Read it before any non-trivial work.
- `docs/adr/` — architecture decisions, one file each as `NNNN-short-title.md`. Once an ADR is accepted, follow it; propose a new ADR rather than silently going against one.
- `docs/spike/` — M0 spike brief, findings and draft `.zyxm` syntax.

If the PRD, an ADR and the code disagree, stop and ask rather than guess.

## Current phase

**M0 Spike.** Follow `docs/spike/spike-brief.md`. Spike code lives in `spike/` and is throwaway.

## Planned layout

```
CLAUDE.md
ZyxMapsDocs/             It is also a test obsidian vault for testing plugin and managing docs
  prd.md
  adr/            ADRs (after the spike)
  spike/          spike brief, findings, draft syntax, examples
spike/            throwaway spike code (M0 only)
ZyxMaps
  src/              plugin code (from M1)
    engine/         map model, .zyxm parser, generators; no Obsidian imports, so it can become a library later
    plugin/         Obsidian views, commands, settings
```

## Rules

- Desktop only: `isDesktopOnly: true` in the manifest.
- No network calls at runtime and no telemetry.
- Dependencies must have MIT-compatible licenses. Never copy GPL code. Credit reused algorithms (for example, Azgaar's Fantasy Map Generator, which is MIT).
- Keep `src/engine/` free of Obsidian imports.
- Test maps for every milestone: Thettana (world) and Zoey Nyxx's city (city and district).
