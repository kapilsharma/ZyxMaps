# ADR 0004: Code layout: one plugin repo, engine in its own folder

Status: Accepted · Dec 7, 2026

## Context

The PRD chooses one plugin repo for speed, with the engine kept apart so it can become a library later. `CLAUDE.md` plans `src/engine/` (no Obsidian imports) and `src/plugin/`.

The spike showed that the parser, serializer, validator, clipping and simplification run in plain Node with no build step, using Node's built-in TypeScript type stripping. It also showed that a sandboxed Obsidian, driven over the DevTools protocol, gives repeatable performance numbers without touching an Obsidian already in use.

## Decision

1. **One public repo, this one, holds the plugin, its docs and the record of how it was built**: PRD, spike, ADRs, journey notes. The plugin lives at the **repo root**, because Obsidian's community plugin directory reads `manifest.json` from the root of the repo, and expects `README.md` and `LICENSE` there too. `ZyxMapsDocs/` holds the docs and is also the test vault. The plugin build copies into `ZyxMapsDocs/.obsidian/plugins/zyx-maps/`; that copy is not committed. Release assets (`main.js`, `manifest.json`, `styles.css`) are attached to GitHub releases, as usual for Obsidian plugins. The layout:

   ```text
   ZyxMaps/           repo root = plugin root
     manifest.json  package.json  README.md  LICENSE  versions.json
     src/
       engine/        no Obsidian, DOM or Pixi imports; runs in Node and in a Web Worker
         model/       features, layers, map document, IDs
         format/      .zyxm parser, serializer, validator, text edits
         geometry/    clipping, simplification, spatial index, polygon cleaning
         generate/    generation pipeline and steps (ADR 0005)
         overrides/   applying overrides (ADR 0006)
         export/      SVG export
       renderer/      renderer interface + PixiJS backend (ADR 0003); no Obsidian imports
       worker/        worker entry: generation, simplification, triangulation
       plugin/        Obsidian views, commands, settings, file I/O, links
     tests/           unit and format tests (Node); fixtures include Thettana and Zoey's city
     tools/
       bench/         performance harness (sandboxed Obsidian over DevTools)
       zyxm-cli/      `zyxm check` and `zyxm render` (A4)
     ZyxMapsDocs/     docs (PRD, ADRs, spike, journey) and test vault
     spike/           M0 spike, removed once ported (decision 6)
   ```

2. **Dependency direction:** `plugin` → `renderer` → `engine`, and `worker` → `engine`. Nothing in `engine` imports from the others. A lint rule enforces this, and enforces that `engine` has no `obsidian` import (the `CLAUDE.md` rule).
3. **Engine code uses only erasable TypeScript**: no enums, no parameter properties, no namespaces. Engine tests therefore run directly with `node --test`. One test runner (Vitest or `node --test`) is chosen at the start of M1. Either way the engine needs no bundler for its tests.
4. **The build** is esbuild, as in the Obsidian sample plugin. It produces `main.js` plus one worker bundle, inlined as a blob so the plugin stays the standard set of files. It copies into `ZyxMapsDocs/.obsidian/plugins/zyx-maps/` for manual testing.
5. **Test layers**:
   - engine unit tests;
   - format round-trip and diff tests on the example maps;
   - validator error cases, one per code;
   - SVG export snapshots (PRD: testability);
   - the performance harness;
   - a few end-to-end tests in a sandboxed Obsidian.
6. **The spike folder is removed** once its keepers are ported: `zyxm/`, `lod.ts`, `clip.ts`, `camera.ts`, the bench harness and the synthetic world for load tests. The `ZyxMapsDocs/spike/` documents stay as the record.
7. **`ZyxMapsDocs/` stays the one test vault.** Opening it in Obsidian shows the docs and the test maps together, and the dev build of the plugin lands in its `.obsidian/plugins/zyx-maps/` (git-ignored). Only that folder is the vault, so the plugin source, `node_modules` and build output at the repo root are never indexed by Obsidian. Test map projects (Thettana, Zoey Nyxx's city) live in `ZyxMapsDocs/TestMaps/`, apart from the docs. Their caches and other generated files are git-ignored. Automated end-to-end and benchmark runs open a throwaway copy of the vault in a sandboxed Obsidian, as the spike harness did, so tests never change the docs.

## Consequences

- The engine can later move to its own package (a library, or a standalone `zyxm` CLI) without changes.
- Generation and geometry run in a worker with the same code that the tests run in Node.
- Two bundles and a lint rule are a small, fixed cost.

## Alternatives considered

- **A monorepo with separate engine and plugin packages now:** a cleaner boundary, but more release overhead. The PRD lists it as a non-goal for v1. Rejected; the folder boundary and lint rule give most of the benefit.
- **A separate repo for the plugin, with this one for docs:** keeps the plugin repo minimal, but splits every change that touches both code and decisions across two repos. It also hides the build history the project wants to share. Rejected.
- **Plugin in a subfolder (`ZyxMaps/src`, as the first draft of `CLAUDE.md` had it):** the community directory reads `manifest.json` from the repo root, so a subfolder would need a second manifest or a build step that keeps the two in sync. Rejected.
- **Renderer inside `plugin/`:** simpler, but it would tie the renderer to Obsidian and block a future standalone viewer or CLI preview. Rejected.

## Evidence

[findings: spike code worth keeping](../spike/findings.md#spike-code-worth-keeping-for-m1) · `spike/test/zyxm.test.ts` (runs with `node --test`) · `spike/bench/obsidian.mjs`
