# ADR 0006: Overrides: hand edits as ID-keyed edits that survive regeneration

Status: Accepted · Dec 7, 2026. The matching rule (decision 3) was tuned by the M3 experiment below (Dec 7, 2026). Narrowed by [ADR 0009](0009-azgaar-based-world-generation.md) (Dec 8, 2026): maps are no longer generated again after editing, so overrides always apply to a locked snapshot; matching by position is kept only for reading older files.

## Context

Hand edits must survive regeneration (G4; PRD success criterion "every hand edit is still there"). In the spike's draft format ([zyxm-draft.md §9](../spike/zyxm-draft.md#9-generated-content-and-overrides)), content is kept in three places:

- hand-written layers;
- `generated(...)`, made by the generator;
- `overrides:`, with `edit` and `delete` lines that refer to generated features by ID.

[ADR 0002](0002-source-format.md) keeps generated geometry out of the file, so overrides must refer to generated features that only exist after regeneration. The spike did **not** test regeneration with overrides. That is the open risk this ADR addresses.

## Decision

**Hand edits are first-class, and they are text.** People and AI agents edit maps by changing the `.zyxm` text, directly or through the editor; every editor change is a small text edit. Everything that defines a map's content is in the file, so a feature, a layer or an override can be copied from one map and pasted into another and keep working. Nothing in the cache is needed for correctness; the cache only makes things faster.

1. **Three kinds of content, never mixed:**
   - **Authored features** (in layers) are anything a person or an AI agent wrote, or drew from scratch in the editor. Regeneration never changes them, and the generator treats them as fixed inputs ([ADR 0005](0005-generation-pipeline.md)).
   - **Generated features** are rebuilt on every regeneration. In the file they appear only as an ID and, when it matters, a name, inside `generated(...)`.
   - **Overrides** change generated or inherited features: `edit generated.<id>(attrs)` with an optional block of new points, `delete generated.<id>`, and `edit inherited.<name>(...)` for display-only changes in a child map.
2. **Editing a generated feature in the editor writes an override**, never a change to generated content. Promoting a generated feature to an authored one is an explicit command ("Keep as hand-drawn"). It moves the feature into a layer with its current geometry and removes its overrides. (M3: generation leaves authored settlements, rivers, forests and lakes alone, so these are not made again. Roads are made again between the same settlements, so a kept road also gets a `delete` override.)
3. **Stable IDs.** Generated IDs are short and kind-prefixed (`river.17`, `settlement.204`), assigned in a deterministic order. After regeneration, IDs are **re-matched** to the previous ones before overrides are applied:
   - same kind, closest in place: an overlap of geometry, or for points a distance under a threshold;
   - then the same name, if the feature had one.
   Each override carries its own anchor in the text: `edit generated.river.17(at="1702,655", name="Old Mire")`. Matching therefore needs only the file, which keeps overrides copy-pastable and lets an AI agent write one by position. The editor writes `at=` automatically, and the validator warns when it is missing.

   **As tuned in M3:** `at=` is one point, or for a line its start, middle and end (`at="10,20 40,35 80,30"`). One middle point was ambiguous where roads share a stretch. The candidates are the features of the same type that pass within 2 % of the map of the (middle) point. A line with ends in `at=` is chosen by how close its own start, middle and end are, in either direction; anything else by its distance. The id only breaks a tie, and never reaches past the 2 %. When nothing is that close, the override is orphaned (decision 4). Edits made on the map change the override that applies to the feature (found by `at=`), never one that only names the same id: after a regeneration, ids can be renumbered.
4. **An override whose target no longer exists is kept, never dropped**, and is reported as a warning with its line number (a new validator code). The editor lists such overrides and lets the user re-attach one to another feature or delete it.
5. **Order of application:** generate, re-match IDs, apply `delete`, apply `edit` (later lines win), then draw authored layers on top. Undo and redo (D7) work on text edits to the file, so overrides are undone like any other edit.

## Consequences

- Hand edits are visible and reviewable as plain lines in the file, and an AI agent can write them too.
- Small changes to the seed or intent keep most overrides attached. Large changes can orphan some; these are reported, never lost silently.
- Re-matching adds work after each regeneration (a spatial query per feature). That cost must fit in the generation time budget.
- M3 must run the experiment the spike skipped:
  1. Generate Thettana and apply about 50 overrides of every kind.
  2. Regenerate (a) with the same inputs, (b) with one intent line changed, (c) with a different generator version.
  3. Count overrides that stay attached, move to the wrong feature, or are orphaned.
  4. Adjust the matching rule (decision 3) from the results, and mark this ADR Accepted.

## The M3 experiment

[tools/bench/m3-overrides.ts](../../tools/bench/m3-overrides.ts), report in [m3-data/overrides.json](../milestones/m3-data/overrides.json). Thettana, with 32 of the author's own features drawn with the M3 tools: a painted island, a grown coast, a region, a river, a border, stamps and two labels. On top of these, 40 overrides of 11 kinds, written by the editor's own functions: rename, move or delete settlements; rename, delete, re-rank or reshape rivers; rename forests; rename or delete roads; rename lakes. The map is then generated again after each change, and every override is checked. The check finds the feature the override was written for in the new generation by its shape: a point within 1 % of the map, a line within 1.5 % (and a third of its length), or an area overlapping by more than 30 %. That is the true target. The override then counts as correct (it applied to the true target), wrong (it applied to another feature), stand-in (the original is gone and a neighbour took the edit), orphaned (nothing within reach, reported) or lost (the original is there but the override did not find it).

| Change | Correct | Wrong | Stand-in | Orphaned | Lost | Author's features unchanged |
| --- | --- | --- | --- | --- | --- | --- |
| None | 40 | 0 | 0 | 0 | 0 | 32 of 32 |
| One intent line | 40 | 0 | 0 | 0 | 0 | 32 of 32 |
| Generator change (cell graph 10 % finer) | 27 | 0 | 9 | 4 | 0 | 32 of 32 |
| Author's edit elsewhere (Harrow moved, a river drawn) | 37 | 0 | 2 | 1 | 0 | 31 of 31 |
| New seed | 12 | 0 | 18 | 10 | 0 | 32 of 32 |

With the M2 rule (one point, nearest within 2 %), the generator change gave 2 wrong features: a road and a river took edits meant for their neighbours. Ranking lines by their middle point fixed one and broke another; start, middle and end gave none in every case. A point tolerance of 1 % instead of 2 % turned 2–8 stand-ins per case into orphans. Those were villages placed one cell away, which an author would call the same village. The tolerance stays 2 %. Stand-ins are mostly roads re-routed after a change and villages placed in another cell. Applying the overrides takes 1–4 ms.

The experiment also found two bugs, both fixed:
- An override's id reached past the tolerance (an orphan attached to a far feature that had its id).
- An edit could change another feature's override after ids were renumbered.

## Alternatives considered

- **Store all generated content and edit it in place:** edits survive trivially, but regeneration then either overwrites them or cannot run. It also conflicts with [ADR 0002](0002-source-format.md). Rejected.
- **Overrides as a patch on geometry (diff of points):** this breaks as soon as regenerated geometry differs slightly. Rejected in favour of whole-feature edits.
- **IDs based on content hashes:** any change to a feature's geometry changes its ID, which orphans overrides on every regeneration. Rejected.

## Evidence

[findings: ADR recommendation 6 and Risks](../spike/findings.md#recommendations-for-the-six-adrs) · [examples/thettana.zyxm](../spike/examples/thettana.zyxm) (`generated` and `overrides` sections)
