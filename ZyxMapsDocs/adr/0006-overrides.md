# ADR 0006: Overrides: hand edits as ID-keyed edits that survive regeneration

Status: Accepted · Dec 7, 2026. The ID-matching rule (decision 3) is tuned by an experiment in M3.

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
2. **Editing a generated feature in the editor writes an override**, never a change to generated content. Promoting a generated feature to an authored one is an explicit command ("Keep as hand-drawn"). It moves the feature into a layer with its current geometry and removes its overrides.
3. **Stable IDs.** Generated IDs are short and kind-prefixed (`river.17`, `settlement.204`), assigned in a deterministic order. After regeneration, IDs are **re-matched** to the previous ones before overrides are applied:
   - same kind, closest in place: an overlap of geometry, or for points a distance under a threshold;
   - then the same name, if the feature had one.
   Each override carries its own anchor in the text: `edit generated.river.17(at="1702,655", name="Old Mire")`. Matching therefore needs only the file, which keeps overrides copy-pastable and lets an AI agent write one by position. The editor writes `at=` automatically, and the validator warns when it is missing.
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

## Alternatives considered

- **Store all generated content and edit it in place:** edits survive trivially, but regeneration then either overwrites them or cannot run. It also conflicts with [ADR 0002](0002-source-format.md). Rejected.
- **Overrides as a patch on geometry (diff of points):** this breaks as soon as regenerated geometry differs slightly. Rejected in favour of whole-feature edits.
- **IDs based on content hashes:** any change to a feature's geometry changes its ID, which orphans overrides on every regeneration. Rejected.

## Evidence

[findings: ADR recommendation 6 and Risks](../spike/findings.md#recommendations-for-the-six-adrs) · [examples/thettana.zyxm](../spike/examples/thettana.zyxm) (`generated` and `overrides` sections)
