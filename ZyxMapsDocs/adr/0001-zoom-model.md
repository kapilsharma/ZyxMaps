# ADR 0001: Zoom model: nested sub-maps joined by a cross-fade

Status: Accepted · Dec 7, 2026

## Context

The PRD's main promise is zooming from a whole world down to a city and a district (Z1 to Z5). Its biggest risk is that this zoom "feels disjointed". There are two ways to build it:

- **Nested sub-maps:** each level is its own map document, pinned to an area of its parent.
- **Continuous refinement:** one ever-deeper map that adds detail as you zoom.

The M0 spike built nested sub-maps and measured them ([findings, Q3](../spike/findings.md#q3-linked-maps)). The child map's coastline and rivers came within 0.016 screen px of the parent's at the switch, and no frame was dropped at the switch. Two conditions mattered:

- The child must carry the parent's full-detail outlines.
- The switch must happen while the parent still shows full detail. Switching while the parent showed a simplified level-of-detail band moved outlines by up to 3.7 px, which is a visible jump.

A hard switch and a cross-fade cost the same. The hard switch shows only the child's area, which leaves blank space when the view's shape differs from the area's.

## Decision

1. **Each level is a separate `.zyxm` file**, with its own model and render tree. This keeps each file and each view simple. The files of one world form a project: a folder with a project file. Links between maps resolve inside that project only, so several projects can live in one vault ([ADR 0007](0007-projects-in-the-vault.md)). A child is pinned to a rectangle on its parent (`parent` and `area` in its frontmatter). The parent lists its children with one `submap(...)` line each. Polygon areas are not supported in v1.
2. **The child inherits the parent's full-detail coastline, rivers and elevation edges.** They are clipped to the area and scaled to the child's units, then stored in the child's `inherited(...)` section along with a content hash of the parent ([ADR 0002](0002-source-format.md)).
3. **Parent and child are joined by a cross-fade over a zoom band.**
   - The fade starts when the child's area covers 60% of the view and ends at 100%.
   - While the child fades in, the parent stays visible outside the child's area, muted.
   - Once the fade ends, the child is the active document, which updates the breadcrumb (Z4).
   - Zooming out reverses this, with hysteresis so the view does not flicker at the edge.
4. **The switch band lies inside the parent's full-detail band.** A parent's last level-of-detail band must start below the zoom at which any child begins to fade in. The renderer enforces this rather than leaving it to map authors.
5. **The child is loaded in the background** while its area is approaching (about 30% coverage). Parsing and building its geometry happen off the main thread ([ADR 0003](0003-renderer.md)).
6. **Ctrl (Cmd on macOS) outlines every child area** on the current map, read from its `submap` lines (Z5). Clicking an outlined area opens that child (Z3).

## Consequences

- Memory use and file size are bounded per level, not by the whole world.
- Every level can be opened, edited and exported on its own, and the files stay small enough for Git and AI agents.
- Child and parent can drift apart when the parent is edited. The parent hash in `inherited(...)` detects this, and the editor offers to refresh the inherited outlines. Refreshing must not touch the child's own content.
- Deep zoom paths (world, region, city, district) chain the same mechanism. Each link only needs its parent's file.
- Zooming does not reveal detail that nobody has made yet. Below a map's own detail, the user must create or open a sub-map. This is by design (PRD: "zooming past a level's limit opens the linked sub-map").

## Alternatives considered

- **Continuous refinement (one document):** this gives truly seamless zoom but makes files and memory grow without bound, and nothing in the spike needed it. Rejected.
- **Hard switch with no fade:** this measured equally well but leaves blank space around the child's area and makes new detail pop in. Rejected in favour of the cross-fade.
- **Deriving inherited outlines from the parent at load time** instead of storing them: this needs no stored copy, but a child would only open if its parent opens and regenerates. Rejected for v1; see [ADR 0002](0002-source-format.md).

## Evidence

[spike/findings.md, Q3](../spike/findings.md#q3-linked-maps) · [data/q3-linked.json](../spike/data/q3-linked.json) · screenshots `data/q3-*.png`
