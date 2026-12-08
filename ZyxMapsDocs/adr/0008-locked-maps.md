# ADR 0008: Locked maps keep a snapshot of what was generated

Status: Accepted · Dec 8, 2026; narrowed by [ADR 0009](0009-azgaar-based-world-generation.md): locking is the step from generating to editing, and there is no unlock. The snapshot lock was chosen over a frontmatter-only flag in review (observations from walking the tutorial, Dec 8, 2026).

## Context

A map is generated again whenever its generation lines change ([ADR 0005](0005-generation-pipeline.md)). With the same seed, most of the map stays the same, but not all of it. A plugin update that changes the generator also changes the map, because the generator version is part of the cache key ([ADR 0002](0002-source-format.md)). For a novelist, a world becomes fixed once chapters are written about it. They need to be able to say "this is the map now" and go on editing by hand without anything moving.

ADR 0002 keeps bulk generated geometry out of the `.zyxm` file. [ADR 0006](0006-overrides.md) makes the cache disposable: "nothing in the cache is needed for correctness". So neither the file nor the cache can hold a fixed map today.

## Decision

1. **A map can be locked.** `generation: locked` in the frontmatter says that the generated part of the map comes from a saved snapshot, not from the generator.
2. **The snapshot is a file you keep, next to the map:** `<map>.locked.json` beside `<map>.zyxm`. It holds the generation result as the map showed it when it was locked: features, placements, names, relief and the generator version. It is not in the cache folder and is never deleted by the plugin. It belongs to the map like an image belongs to a note: copy, sync and commit it with the map. The plugin renames it when the map is renamed.
3. **While locked:**
   - the generated part never changes: not when the text changes, not with another seed, not when the plugin's generator changes;
   - everything else works as before: the author's own features, drawing, painting, overrides (rename, move, delete, `shift=`), labels, notes and sub-maps;
   - new requests are not generated: a `generate` line or a named place without points added after locking gets warning ZYXM040, saying it is generated after unlocking;
   - "New seed" is refused, with the reason;
   - if the snapshot file is missing, the map is generated from the text as if unlocked, with warning ZYXM039.
4. **Lock and unlock are commands**, and each is one undoable text edit (the frontmatter line):
   - **Lock** writes the snapshot of what is shown now, then adds the line.
   - **Unlock** removes the line, and the map is generated again from its text. The snapshot file stays until the map is locked again, which replaces it, so Ctrl+Z after an unlock locks the map again exactly as it was.
5. **Everything that shows a map reads the lock:** the map view, embeds, exports, neighbouring maps, child maps' inherited outlines, and the `zyxm` command-line tool.

## Consequences

- This narrows ADR 0002 decision 4 and ADR 0006's "nothing in the cache is needed for correctness" for locked maps only. Their generated geometry is stored, outside the `.zyxm` file, in a file that is needed. Unlocked maps are unchanged.
- A locked world is safe from generator changes. This is how a published plugin update can improve generation without moving anyone's finished world.
- A snapshot is large: a world map's is about 0.5–1 MB of JSON. It is written only when locking.
- If the `.zyxm` file is copied without the snapshot file, the copy is generated from its text and says so (ZYXM039). Nothing is lost silently.

## Alternatives considered

- **A frontmatter flag that freezes the cache key:** no new file, but deleting the cache or updating the plugin still changes the map. Rejected in review: the lock must be a guarantee.
- **Writing every generated feature into the `.zyxm` file ("keep all as hand-drawn"):** the map would be fully hand-drawn and readable, but tens of thousands of coordinates would make the file hard to read and edit for people and AI agents, contrary to ADR 0002. The relief would also be lost. Rejected.
- **The snapshot in a hidden folder:** hidden files may not be synced between devices (see ADR 0007), and would be lost easily. Rejected.
