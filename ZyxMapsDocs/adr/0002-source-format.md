# ADR 0002: Source format: `.zyxm` text, with SVG for export only

Status: Accepted · Dec 7, 2026

## Context

Maps must be plain text that works with Git and that AI agents can write (PRD goals 4, A1, A2), with small diffs for small changes. The spike drafted a syntax that follows Zyxd's conventions, plus a parser, serializer and validator ([zyxm-draft.md](../spike/zyxm-draft.md), [findings, Q4](../spike/findings.md#q4-zyxm-draft)). It measured:

- Parsing and then serializing both example maps gave back the identical text.
- Moving one feature changed one line, and adding a feature added one line.
- The validator's errors carry a code, a position and a suggested fix.
- A whole generated world written out as geometry is 3.2 MB and 37k lines.

## Decision

1. **`.zyxm` is the only source of truth for a map.** SVG and PNG are exports (E1, E2), produced from the model, never read back. **The model is not limited to what SVG can express.** Styles and effects (textures, procedural brushes, GPU effects) are designed for the editor first. Export renders anything SVG can't express as faithfully as it can, for example as embedded raster images.
2. **The syntax is the spike's draft, version `0.1`, made final in M1.** In summary:
   - zyxd conventions: `name is type(attr=value)`, `#` comments, two-space blocks after `:`, and `---` frontmatter;
   - typed map features;
   - placement hints, both structured (`region=`, `on=`, `near=`, `place=`) and free text (`hint="..."`);
   - `generate type(count=...)` for "the rest";
   - top-level layers;
   - `[[...]]` links to notes;
   - `submap(...)` on the parent, and `parent` + `area` on the child;
   - `rank=` for zoom priority;
   - three separate kinds of content: hand-written layers, generated content, and `overrides:`.
3. **Geometry is written as indented lines of `x,y` pairs, eight pairs per line**, so moving one point changes one line. `points="..."` stays allowed for short shapes.
4. **Bulk generated geometry is not stored in the file.** The file stores seed, intent, named or hand-drawn features and overrides. The generator rebuilds the rest deterministically ([ADR 0005](0005-generation-pipeline.md)).
   - Generated results are cached in the project's hidden `.zyxmaps-cache/` folder ([ADR 0007](0007-projects-in-the-vault.md)), keyed by a hash of the file's content and the generator version. The cache can always be deleted.
   - The file keeps a small `generated(seed=..., by=...)` section that lists only the generated features that have names or that overrides refer to, with their IDs ([ADR 0006](0006-overrides.md)). Their geometry is not in it.
5. **A child's inherited outlines are stored** in its `inherited(from=..., area=..., scale=...)` section, together with a hash of the parent's content. They are small (about 5 KB for a city) and let a child open without regenerating its parent ([ADR 0001](0001-zoom-model.md)).
6. **Canonical formatting.** The serializer prints one canonical form and keeps comments, blank lines and attribute values exactly as written. Editor changes are applied as small text edits, as in Zyxd, never as a rewrite of the whole file.
7. **Versioning.** The `zyxm:` key holds the format version. From 1.0, every later minor version reads files of the same major version. A newer file than the reader knows gives a warning (`ZYXM005`), not a failure.
8. **Problems use the Zyxd format**: `file:line:column: severity code: message`, with codes `ZYXM###` and a "did you mean" suggestion where possible. A command-line `check` (A4) and an AI guide in the style of `zyxd-for-ai.md` come with M1.

9. **Regeneration speed is a performance target**, measured by the benchmark harness like frame time. Starting targets, on the reference laptop (Intel Iris Xe class), to be confirmed in M2:
   - opening a map with a warm cache: under 1 s to first frame;
   - regenerating a whole world (Thettana): under 5 s, in a worker, with progress;
   - regenerating a city: under 2 s.

## Consequences

- Files stay small and readable, and diffs show intent rather than thousands of coordinates.
- Opening a map regenerates its generated content, which must be fast (a world in seconds, in a worker) and deterministic. Regeneration time therefore becomes a performance target.
- The cache must be invalidated when the generator changes. The generator version is part of the cache key. A generator change that alters output for existing files needs a migration note in its release.
- Hand-drawn shapes can still be large (a hand-traced continent). The eight-pairs-per-line rule keeps their diffs local.
- An AI agent writing from the docs alone (PRD success criterion) has not been tested yet. It is the first M1 acceptance test for this format.

## Alternatives considered

- **Store everything, including generated geometry:** this makes files self-contained, but a world file grows to megabytes, diffs fill with generated coordinates, and overrides become hard to tell apart from generated content. Rejected.
- **JSON or YAML:** both are easy to parse but noisy to write by hand, and comments do not survive round trips. Rejected in favour of following Zyxd.
- **SVG as the source:** it records how a map looks, not what its features are, so it can't hold intent, hints, overrides or links. Rejected (PRD core concepts).

## Evidence

[spike/zyxm-draft.md](../spike/zyxm-draft.md) · [findings, Q4](../spike/findings.md#q4-zyxm-draft) · [data/q4-scale.json](../spike/data/q4-scale.json) · [data/q4-broken-problems.txt](../spike/data/q4-broken-problems.txt)
