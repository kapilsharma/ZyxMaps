# `.zyxm` draft syntax 0.1

Status: SUPERSEDED by [../zyxm-for-ai.md](../zyxm-for-ai.md), the reference for the format as built. This was the DRAFT from the M0 spike. Not final: the ADR on the source format decides. The parser, serializer and validator for this draft are in `spike/src/zyxm/`, and the tests in `spike/test/zyxm.test.ts`.

A `.zyxm` file describes one map at one level (world, region, city or district) as plain UTF-8 text. It stores **what the map is meant to be** (intent, named features, hand-drawn shapes, links), not pixels. Anything the file does not pin down is generated from the seed.

Full examples: [examples/thettana.zyxm](examples/thettana.zyxm) (world) and [examples/zoey-city.zyxm](examples/zoey-city.zyxm) (a city, child of Thettana).

## 1. The one rule of syntax

The syntax follows Zyxd:

```text
name is type(attribute=value, attribute=value)
```

- Read `zyx is settlement(kind=city)` as "`zyx` is a settlement whose kind is city".
- The name is optional. You need it only to refer to the feature from elsewhere (`from=zyx`) or from an override.
- Attributes go inside `( )`, separated by `, `. A long list may be written one attribute per line; commas are then optional.
- A block of contents is indented two spaces under a line that ends in `:`.
- `#` starts a comment, on its own line or after a statement.
- Text values are in double quotes: `name="King's Road"`. Numbers are bare: `x=2302`. Choices are bare words: `kind=city`. Links to notes are `[[Note name]]`.

## 2. Header (frontmatter)

Every file starts with frontmatter, as in Markdown and Zyxd:

```text
---
zyxm: 0.1
name: Thettana
level: world
seed: 48213
size: 4096 x 2048
scale: 1 unit = 10 km
---
```

| Key | Required | Value |
| --- | --- | --- |
| `zyxm` | yes | Format version the file is written for, `major.minor` |
| `name` | yes | The map's name |
| `level` | yes | `world`, `region`, `city` or `district` |
| `seed` | yes | Whole number. The same seed, intent and overrides always give the same map |
| `size` | yes | `width x height` in map units. All coordinates in the file are in these units, origin top-left, y down |
| `scale` | no | What one unit means, for people and for scale bars: `1 unit = 10 km` |
| `parent` | child maps | Link to the parent map: `[[thettana]]` |
| `area` | child maps | The child's area on the parent, in the parent's units: `"x y width height"` |
| `style`, `description`, `author`, `license`, `tags` | no | As in Zyxd |

## 3. Intent

Plain sentences for the generator, one quoted line each. The generator acts on the ones it understands; the rest stay as notes for people and AI agents.

```text
intent:
  "A large crescent continent in the north, its open side facing east."
  "A chain of volcanic islands along the equator."
```

## 4. Layers

Features live in layers, written at the top level. A layer can be hidden (`display=none`) or locked (`locked=yes`). Later layers draw on top.

```text
terrain is layer():
  aurelan is landmass(name="Aurelan", shape=crescent, size=huge, region=north)

story is layer(locked=yes):
  wreck is marker(icon=skull, x=2580, y=690, text="Wreck of the Morrow")
```

Names are unique across the whole file; layers do not create a new name scope.

## 5. Features

| Type | What | Main attributes | Geometry |
| --- | --- | --- | --- |
| `landmass` | continent or island | `size`, `shape` (round, long, crescent, ragged, archipelago, peninsula, island), `region` | area |
| `sea` | ocean, sea, bay, strait, lake | `kind`, `size`, `region` | area |
| `river` | source to mouth | `from`, `to`, `width` | line |
| `mountain-range` | a range along a line | `on`, `height` (low, medium, high, towering) | line |
| `forest` | | `on`, `kind` (broadleaf, conifer, jungle, mixed, dead) | area |
| `settlement` | capital, city, town, village, hamlet, fort, port | `kind`, `x`, `y`, `on`, `near`, `place`, `population`, `culture`, `submap` | point |
| `road` | highway, road, path, sea-route, street, alley | `from`, `to`, `kind` | line |
| `label` | text on the map | the text first, then `x`, `y` or `along` (the name of a line to follow); `size`. With a block of points, the text follows that curve (M3) | none or line |
| `marker` | point of interest | `x`, `y`, `icon`, `text` | point |
| `district`, `wall`, `building` | city and district maps only | `kind` | area / line |
| `region` | a named region (added in M3) | `kind` (empire, kingdom, realm, duchy, province, county, territory, wilds), `color` | area |
| `border` | a border line (added in M3) | `kind` (national, regional, disputed) | line |
| `stamp` | map symbols (added in M3): one symbol at one or more points | `symbol` (mountain, snowy-mountain, hill, volcano, tree, pine, palm, reeds), or `set` and `symbol` for `stamps/<set>/<symbol>.svg` in the project; `size` (height in map units) | points |
| `route` | a journey | `who`, `stops` | line |
| `submap` | a linked child map | `map`, `area`, `level` | none |

Every feature also takes:

| Attribute | Meaning |
| --- | --- |
| `name="..."` | The displayed name. **Leave it out to have it generated** (G6). A generated name can then be changed with an override |
| `note=[[...]]` | Link to a vault note (O3) |
| `hint="..."` | A placement hint in plain words, for the generator and for AI agents |
| `rank=1..5` | Importance. Decides at which zoom the feature appears: 1 always, 5 only close up (see section 11) |
| `min-zoom=` | Overrides the zoom at which it appears |
| `display=none` | Hidden |

### Geometry

Point features use `x=` and `y=`. Lines and areas take their points as indented lines of `x,y` pairs under the feature, eight pairs per line, so moving one point changes one line of the file:

```text
cape_vell is landmass(name="Cape Vell", size=tiny):
  2410,560 2436,548 2470,552 2502,571 2511,602 2490,631 2452,640 2420,622
  2404,590
```

Short ones can use `points="10,10 20,30 40,10"`, as in Zyxd. An area is closed automatically. **A feature without geometry is placed by the generator** from its attributes and hint.

## 6. Placement hints (G7)

Two kinds, which can be combined:

- **Structured**, checked by the validator: `region=north`, `on=aurelan` (on another feature), `near=cape_vell`, `place=river-mouth` (river-bank, river-mouth, coast, valley, hill, crossroads, island, plain, pass, lake-shore), `from=` / `to=` for rivers and roads.
- **Free text**: `hint="along the inner curve of the crescent"`. Not checked; the generator uses what it understands.

```text
zyx is settlement(name="Zyx", kind=city, on=silverrun, place=river-mouth)
```

## 7. Generate the rest

`generate` asks for features that are not described one by one. They get generated names and positions:

```text
generate settlement(count=60, kind=village, rank=4)
generate river(count=40)
```

## 8. Links between maps

On the parent map, one `submap` line per child, at the top level:

```text
submap(map=[[zoey-city]], area="1830 610 64 40", level=city)
```

On the child map, `parent` and `area` in the frontmatter, and an `inherited` section holding the parent's outlines, clipped to the area and converted to the child's units. It is read-only in the child, because the parent owns it:

```text
inherited(from=[[thettana]], area="1830 610 64 40", scale=40):
  silverrun is river(name="Silverrun"):
    0,402 310,455 640,520 905,610 1190,700 1402,812 1590,960 1702,1100
```

The child's coordinates are `(parent - area.xy) * scale`. The child's `size` is `area.wh * scale`.

## 9. Generated content and overrides

The file keeps three kinds of content apart:

| Where | Who writes it | On regeneration |
| --- | --- | --- |
| Layers (`terrain is layer():` ...) | people and AI agents | kept as written |
| `generated(seed=..., by=...):` | the generator | thrown away and rebuilt |
| `overrides:` | the editor, when someone changes a generated or inherited feature | re-applied to the new generated content |

```text
generated(seed=48213, by="zyx-gen 0.0"):
  g17 is river(name="Mirewater")
  g18 is settlement(name="Oskel", kind=village, x=1702, y=655)

overrides:
  edit generated.g17(name="Old Mire")
  delete generated.g19
```

`edit` takes any attributes and, for lines and areas, a block of new points. It refers to generated features as `generated.<id>` and inherited ones as `inherited.<name>`. Whether `generated` is stored in the file at all is open (see findings, ADR 2 and 6): with full geometry, a world is about 3 MB.

## 10. Problems

`check` reports each problem as `file:line:column: severity code: message`, the same format as `zyxd check`. Messages say what to write instead, and name the closest valid word when there is one.

```text
broken.zyxm:14:3: error ZYXM020: Unknown feature type `landmas`. Did you mean `landmass`? Types: landmass, sea, river, ...
broken.zyxm:15:27: error ZYXM025: on= refers to `aurelann`, but nothing in this file has that name. Did you mean `aurelan`?
broken.zyxm:16:42: error ZYXM021: `river` has no attribute `colour`. Did you mean `color`? Allowed: name, note, hint, ...
```

| Code | Problem |
| --- | --- |
| ZYXM001 | Frontmatter missing, unclosed or unreadable |
| ZYXM002 | Required frontmatter key missing |
| ZYXM003 | Bad frontmatter value |
| ZYXM004 | Unknown frontmatter key (warning) |
| ZYXM005 | File needs a newer format version (warning) |
| ZYXM010 | Line cannot be read |
| ZYXM011 | Indentation |
| ZYXM012 | Unclosed `(` or `"` |
| ZYXM020 | Unknown feature type or section |
| ZYXM021 | Unknown attribute |
| ZYXM022 | Bad attribute value |
| ZYXM023 | Required attribute missing |
| ZYXM024 | Duplicate name |
| ZYXM025 | Reference to a name that does not exist |
| ZYXM026 | Bad geometry |
| ZYXM027 | Statement in the wrong place |
| ZYXM028 | Outside the map (warning) |
| ZYXM030 | Parent and child links inconsistent |
| ZYXM031 | Bad `generate` count |

## 11. Zoom priority (from spike feedback)

Zoomed out, a map must not be a wall of text. Each feature's `rank` gives the zoom from which it is shown, relative to the whole map fitting the view. The spike used:

| rank | shown from | spike share of places |
| --- | --- | --- |
| 1 | always (capitals, major cities, continents, seas) | 3 % |
| 2 | 2× | 9 % |
| 3 | 4× | 28 % |
| 4 and 5 | 8× | 60 % |

Labels keep a constant screen size, growing slowly with zoom and never more than 1.35× their base size. When `rank` is missing, it comes from the type (`capital` 1, `city` 2, `town` 3, `village` 4) and may be changed by the generator's importance score. Label collision (hiding lower-ranked labels that overlap) is still needed; the spike did not do it.

## 12. Differences from Zyxd, and why

| Zyxd | `.zyxm` draft | Why |
| --- | --- | --- |
| `name is type(attrs)`, `#` comments, two-space indented blocks after `:`, frontmatter between `---` | Same | Kept, so one set of habits serves both |
| `layer()` at top level only, later layers in front | Same, plus `locked=yes` | Locking is a map-editing need (PRD layers) |
| `points="x,y x,y"` in a string | Also allowed; long geometry goes in indented lines of points, eight per line | Map outlines have thousands of points. One line per eight points keeps diffs small, and a moved point changes one line |
| Drawing shapes (`rect`, `circle`, `path`) | Map feature types (`landmass`, `river`, `settlement` ...) | A map is described by what things are, not how they are drawn. Style is separate (PRD) |
| `x` / `y` are a shape's top-left | `x` / `y` are a point feature's position | Map features have no box |
| Anchors like `right-of=a 40` | Placement hints: `on=`, `near=`, `place=`, `region=`, `hint=` | Maps place things by geography, not layout |
| Names unique among siblings, dotted paths (`server.box`) | Names unique in the whole file; dots only for `generated.` and `inherited.` | Places are referred to across layers (`from=zyx`), and layers are moved around |
| No equivalent | `intent:`, `generate`, `generated(...)`, `inherited(...)`, `overrides:` | Generation, regeneration and parent/child maps have no counterpart in drawings |
| `[[...]]` not used | `note=[[...]]`, `map=[[...]]`, `parent: [[...]]` | Obsidian links, so backlinks work (O3) |
| Codes `ZYX###` | Codes `ZYXM###`, same message format | A separate language, so a separate code range; same tooling habits |
