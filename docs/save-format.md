# Pedal Forge project save format and headless rendering

This document specifies the on-disk Pedal Forge project file so that a project can be
authored by hand or by a script **without using the interface**, then rendered from the
command line with no UI interaction.

It covers:

1. the JSON save format (the same format the app's **File → Save / Open** uses);
2. every field, default, and validation/normalization rule on load;
3. how to reference external assets (artwork, fonts, imported symbols);
4. a minimal valid example file;
5. the headless CLI contract and the one flag that still needs wiring.

> **Current status**
>
> The save format is already implemented in the Rust core and is used by the UI
> (`write_project` / `read_project` in `src-tauri/src/lib.rs`).
>
> The headless entry points in `src-tauri/src/main.rs` (`--spec-out`, `--raster-test`,
> `--blender-bake`) already run without creating a window — `pedal_forge_lib::run()` is
> never reached when one of those flags is present. **However, those entry points
> currently build the built-in `default_project()` and do not yet accept a save file.**
>
> Section 9 defines the missing `--project <FILE>` flag and the small change needed to
> make the format → CLI workflow real. Nothing in sections 1–8 depends on that change;
> they describe the format as it exists today.

---

## 1. File format at a glance

| Property | Value |
| --- | --- |
| Encoding | UTF-8 JSON |
| Suggested file name | `<slug>.pedalforge.json` (the UI's save dialog suggests this) |
| Extension handling | `write_project` appends `.json` if the path has no extension |
| Top-level value | a single `Project` object |
| Schema version | `schema_version: 1` (`model::SCHEMA_VERSION`) |
| Writers | `write_project` writes pretty-printed JSON with a trailing newline, atomically (temp file + rename) |
| Readers | `read_project` parses, then runs `validate_project` and `layers::normalize` |
| Unknown fields | ignored by `serde` (forward-compatible) |
| Unknown enum values | parse error (load fails with a message) |

The format is the serialization of the Rust model in `src-tauri/src/model.rs`. The UI's
save/load, the undo/redo snapshot, and the export pipelines all operate on this same
`Project` struct, so there is no separate "headless format".

A full, real example is checked in at
[`src-tauri/tests/fixtures/default_project.json`](../src-tauri/tests/fixtures/default_project.json).
It was produced by serializing `default_project()` and is a good reference for every
field in a complete file. A smaller hand-authored example is in section 5.

---

## 2. Units, coordinates, and colour

- **Lengths** are millimetres (mm).
- **Top-face coordinates** are part/label `x` (across the enclosure, right positive) and
  `z` (along the enclosure, toward the footswitch positive), measured from the enclosure
  centre. `enclosure.w` spans `x ∈ [-w/2, +w/2]`; `enclosure.d` spans
  `z ∈ [-d/2, +d/2]`.
- **World lights** use `x` across, `y` up from the pedal base, `z` toward the footswitch.
- **Angles** are degrees. `rotation` on parts is for Assets; `label.rotation` rotates the
  text; light `yaw`/`pitch` follow Blender conventions (`pitch = 90` points straight down,
  `pitch = -89` points up).
- **Colours** are sRGB arrays `[r, g, b]` with channels in `0..1` (not 0–255).
- **`value`** is normalized `0..1`. For knobs it is the initial pointer position, for
  sliders the cap position, for toggles/LEDs/footswitches their initial state comes from
  `on` instead.
- **IDs** are `u64`. Parts, labels and lights share one ID space and must be unique
  across all three arrays. `next_id` is the allocator cursor and is repaired on load if it
  is `0` or `<= max(existing id)`. Layer group IDs use their own separate sequence.
- **Enclosure size ranges** enforced when edited in the app: `w` 35–200, `d` 35–200,
  `h` 18–70, `corner` 0–10. Load-time validation only checks finiteness (see §4).

### 2.1 Enclosure presets

`enclosure.preset` is a display label carried through to the export metadata; it is not
used for geometry (use `w`/`d`/`h`/`corner` directly). The built-in preset names are:

| Preset string | w | d | h | corner |
| --- | --- | --- | --- | --- |
| `1590B · 60.5 × 112 × 31` | 60.5 | 112.0 | 31.0 | 4.2 |
| `125B · 66 × 121 × 36` | 66.0 | 121.0 | 36.0 | 4.6 |
| `1590A · 38.5 × 92.5 × 31` | 38.5 | 92.5 | 31.0 | 3.6 |
| `1590BB · 94 × 119 × 34` | 94.0 | 119.0 | 34.0 | 4.4 |
| `1590B landscape · 112 × 60.5 × 31` | 112.0 | 60.5 | 31.0 | 4.2 |

---

## 3. Schema reference

Optional fields marked **default** may be omitted entirely by a writer. Required fields
have no default and a missing value makes the file fail to parse.

### 3.1 `Project` (root object)

| Field | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `schema_version` | u32 | yes | — | Must be `<= 1`. Newer versions are rejected. |
| `next_id` | u64 | yes | — | Next free item ID; repaired to `max(id)+1` if too low or zero. |
| `name` | string | yes | — | Project name. Drives the export folder/zip slug and `pedal.json`. |
| `enclosure` | `Enclosure` | yes | — | Enclosure geometry, material, paint, artwork. |
| `background` | `Background` | no | studio defaults | Studio backdrop and floor layer. |
| `parts` | `Part[]` | yes | — | Knobs, toggles, LEDs, footswitches, jacks, sliders, assets. |
| `labels` | `Label[]` | yes | — | Printed text labels. |
| `lights` | `Light[]` | no | `[]` | Scene lights (not part of the pedal geometry). |
| `layers` | `LayerNode[]` | no | auto-built | Layers-panel tree. Missing tree is generated (see §3.8). |

### 3.2 `Enclosure`

| Field | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `preset` | string | yes | — | Display preset name (§2.1); informational. |
| `w`, `d`, `h` | f32 | yes | — | Width (x), depth (z), height (y) in mm. |
| `corner` | f32 | yes | — | Corner radius in mm. |
| `material` | enum | yes | — | `Powder`, `Brushed`, `DarkSteel`, `Cream`, `Gloss`, `Rubber`. |
| `color` | `[f32;3]` | yes | — | Enclosure paint colour (sRGB 0..1). Used by materials that take colour (Powder, Cream, Gloss, Rubber). |
| `gradient` | `Gradient \| null` | no | `null` | Optional paint gradient; takes precedence over `color`. |
| `screws` | bool | yes | — | Draw the four lid screws. |
| `art` | `EnclosureArt \| null` | no | `null` | Wrapped PNG artwork on the face/walls. |

#### `EnclosureArt` (used by `enclosure.art` and `background.image`)

| Field | Type | Required | Default | Meaning |
| --- | --- | --- | --- | --- |
| `file` | string | yes | — | Managed artwork file name inside the artwork folder (must end `.png`, no path separators, no `..`, ASCII alphanumerics/`-`/`_`/`.`, not starting with `.`, ≤128 chars). |
| `name` | string | no | `""` | Original display name (UI only). |
| `width`, `height` | u32 | yes | — | Source pixel dimensions; `width * height <= 64_000_000`. Used for aspect-preserving fits. |
| `fit` | enum | yes | — | `Cover` (crop to fill), `Contain` (letterbox), `Stretch` (distort). |
| `rotation` | u16 | yes | — | `0`, `90`, `180`, or `270` (clockwise); other values are reset to `0` on load. |
| `wrap_sides` | bool | no | `true` | Bleed edge pixels down the enclosure walls (enclosure art only). |
| `offset_x`, `offset_y` | f32 | no | `0` | Pan across the unfolded box net, mm. |
| `scale` | f32 | no | `1.0` | Size multiplier on top of the fit. |

Validation drops `enclosure.art` / `background.image` entirely when `file` is invalid or
the dimensions are missing/too large. The file's *existence* is resolved later at
render/export time; if the managed file is missing, the artwork is simply omitted from
the Cycles spec.

### 3.3 `Part`

Required fields:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | u64 | Unique across parts/labels/lights. |
| `kind` | enum | `Knob`, `Toggle`, `Led`, `Footswitch`, `Jack`, `Asset`, `Slider`. |
| `name` | string | Display name; also feeds stable export IDs (`slug(name)`), with jacks named input/output becoming `jack-in` / `jack-out`. Duplicates get `-2`, `-3`, … |
| `x`, `z` | f32 | Centre on the top face, mm from enclosure centre. |
| `size` | f32 | Characteristic size in mm. Knobs: diameter (add default 17; edit range 10–28). Toggles: add 15 (edit 12–20). LEDs: add 6 (edit 4–12). Footswitch: 28. Asset: height (add 8). Ignored for Jack. |
| `style` | u8 | Procedural style index used when `component` is empty. Knob 0–2, Toggle 0–1 (clamped on edit; default 0). |
| `finish` | enum | Hardware finish: `Brass`, `Nickel`, `BlackOxide`. |
| `color` | `[f32;3]` | Main part colour (sRGB). For LEDs this is the lit colour; for knobs the body/cap colour; for Assets the SVG recolour tint. |
| `aux_color` | `[f32;3]` | Secondary colour (pointer/indicator, LED off-state bezel, footswitch cap insert, scale default ink, etc.). |
| `on` | bool | Initial state for Toggle / LED / Footswitch. |
| `side` | i8 | Jack mode: `-1` left/input half, `0` any wall, `1` right/output half. Normalize to the sign on write. Ignored for other kinds. |
| `value` | f32 | Normalized 0–1 initial position for Knob/Slider (0.5 default for others). |

Optional fields (all have serde defaults):

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `color_gradient` | `Gradient \| null` | `null` | Gradient paint for `color`; takes precedence. |
| `aux_gradient` | `Gradient \| null` | `null` | Gradient paint for `aux_color`; takes precedence. |
| `component` | string | `""` | Standard CAD component model id (`""` = procedural style). Unknown ids or ids of another kind are dropped on load. |
| `embed` | f32 | `0` | Sink depth below the panel surface, mm (edit range −20..40). |
| `scale` | f32 | `1.0` | Visual scale of the part/component (edit range 0.5–2.0). |
| `pointer_scale` | f32 | `1.0` | Knob pointer size multiplier (edit range 0.3–2.5). |
| `cap_top_color` | bool | `true` | Footswitch: colour only the circular top insert (`false` = pure hardware finish). |
| `color_metallic` | f32 | `0` | PBR metallic for `color` (0–1). |
| `color_roughness` | f32 | `0.36` | PBR roughness for `color` (0–1). |
| `aux_metallic` | f32 | `0` | PBR metallic for `aux_color` (0–1). |
| `aux_roughness` | f32 | `0.4` | PBR roughness for `aux_color` (0–1). |
| `rotation` | f32 | `0` | Degrees; used by Asset symbols (edit range −360..360). |
| `asset_data` | string | `""` | Inline data URL for Asset parts (SVG or legacy PNG; see §6.1). |
| `asset_aspect` | f32 | `1.0` | Natural width / height of the Asset image; must be finite `> 0`, otherwise reset to 1.0. |
| `indicator_style` | u8 | `0` | Knob indicator mark: `0` none, `1` Henson dot, `2` Asato bar, `3` Forge arrow. Values `> 3` reset to 0; constrained by the chosen component. |
| `dial_scale_style` | u8 | `0` | Knob dial-scale style: `0` none, `1..8` built-in styles. Out-of-range resets to 0. |
| `dial_scale_steps` | u8 | `10` | Major steps around the sweep, clamped 2–20. |
| `dial_scale_labels` | bool | `true` | Draw numeric labels where the style supports them. |
| `dial_scale_size` | f32 | `1.0` | Scale size multiplier, clamped 0.7–1.5. |
| `dial_scale_color` | `[f32;3] \| null` | `null` | Solid scale colour override; `null` uses `aux_color` (and its gradient). |
| `fader_scale_style` | u8 | `0` | Slider fader-scale style: `0` none, `1..5` built-in styles. |
| `fader_scale_steps` | u8 | `10` | Major steps along the travel, clamped 2–20. |
| `fader_scale_labels` | bool | `true` | Draw numeric labels where supported. |
| `fader_scale_size` | f32 | `1.0` | Clamped 0.7–1.5. |
| `fader_scale_color` | `[f32;3] \| null` | `null` | Solid override; `null` uses `aux_color`. |
| `visible` | bool | `true` | Layer visibility (hidden items are skipped by previews, picking and exports). |
| `locked` | bool | `false` | Locked layers cannot be edited in the UI. |
| `color_tag` | u8 | `0` | Layers-panel colour tag `0..8` (clamped on load). |

Legacy fields `indicator_ticks`, `indicator_minmax`, `indicator_steps` are read if
present (to migrate old files to a dial scale) and are never written back.

#### Kind-specific notes

- **Knob** (`Knob`) — `value` sets the starting pointer angle over a 0°–270° sweep.
  Component ids: `grayhill-947705-017`, `nkk-mrk112-a`, `rotary-switch-knob`.
- **Toggle** (`Toggle`) — `on` selects the tilted vs. neutral state. Component:
  `mts-102-a2`.
- **LED** (`Led`) — `on` selects lit vs. unlit sprite; `color` is the lit colour.
  Component ids: `led-bezel-round-5mm`, `led-bezel-round-3mm`, `led-bezel-domed-5mm`,
  `led-bezel-square-5mm`, `led-bezel-square-3mm`, `led-holder-plastic-5mm`,
  `led-bezel-hex-5mm`.
- **Footswitch** (`Footswitch`) — `on` selects pressed/up; `cap_top_color` controls whether
  `color` paints the top insert. Component ids: `3pdt-led-footswitch`, `3pdt-footswitch`,
  `3pdt-nut-footswitch`, `momentary-footswitch`.
- **Jack** (`Jack`) — mounted on the enclosure walls. `x`/`z` should lie on a wall;
  `side` restricts the allowed half of the perimeter. The nearest valid wall point with a
  20 mm corner clearance is computed by `project_jack_position` during edits; on load the
  stored `x`/`z` are used as-is (a legacy `x = 0` + side sign is interpreted and snapped).
  `size` is ignored; the jack footprint is fixed.
- **Slider** (`Slider`) — 60 mm slide pot with integral cap; `value` positions the cap
  along the travel. Sliders have no procedural fallback: an empty `component` is restored
  to `slidepot-60mm-alps` on load. Component ids: `slidepot-60mm-alps`,
  `slidepot-60mm-akai`, `slidepot-60mm-grove`, `slidepot-60mm-bouton`.
- **Asset** (`Asset`) — an imported symbol/icon printed on the faceplate. `size` is the
  image height in mm, width follows `size * asset_aspect`, `rotation` in degrees, and
  `asset_data` must hold the image as a data URL. PNG or SVG (see §6.1). Export writes an
  `assets/<id>.png` rasterisation of it.

All of the CAD component models ship with the app in `assets/components/*.pfb`; using a
component never requires the UI. An empty `component` plus a valid `style` selects the
built-in procedural hardware model for Knob/Toggle/LED/Footswitch.

### 3.4 `Label`

Required fields:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | u64 | Unique item ID. |
| `text` | string | Multiline text content (UI caps input at 120 chars). |
| `x`, `z` | f32 | Anchor point on the top face, mm. |
| `size` | f32 | Glyph height in mm (edit range 0.8–8.0). |
| `color` | `[f32;3]` | Ink colour (sRGB 0..1). |
| `rotation` | f32 | Degrees. |
| `font` | u8 | Built-in font index `0..12` (§6.2). Values `>= 13` reset to `0` on load. |

Optional fields:

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `gradient` | `Gradient \| null` | `null` | Gradient ink; takes precedence over `color`. |
| `font_file` | string \| omitted | omitted | Managed font file name in the fonts folder; overrides built-in `font` when the file exists. Invalid names are cleared on load. |
| `font_name` | string \| omitted | omitted | Display name for the custom font; cleared when `font_file` is absent/invalid. |
| `font_weight` | u16 | `0` | `0` = automatic/natural; otherwise clamped 100–900. Omitted when 0. |
| `italic` | bool | `false` | Omitted when false. |
| `underline` | bool | `false` | Omitted when false. |
| `strikethrough` | bool | `false` | Omitted when false. |
| `letter_spacing` | f32 | `0` | In em, clamped −0.2..1.0. Omitted when 0. |
| `line_height` | f32 | `1.2` | Clamped 0.5–3.0. Omitted when 1.2. |
| `text_align` | enum | `Center` | `Left`, `Center`, `Right` (anchor at the label point). Omitted when `Center`. |
| `text_transform` | enum | `None` | `None`, `Uppercase`, `Lowercase`, `Capitalize`. Omitted when `None`. |
| `visible` | bool | `true` | Hidden labels are skipped by previews/exports. |
| `locked` | bool | `false` | UI-only. |
| `color_tag` | u8 | `0` | Layers colour tag, clamped 0–8. |

### 3.5 `Light`

Required: `id`, `name`, `kind`, `x`, `y`, `z`, `yaw`, `pitch`, `color`, `power`, `size`,
`spot_angle`, `spot_blend`, `enabled`.

| Field | Type | Meaning |
| --- | --- | --- |
| `kind` | enum | `Point`, `Sun`, `Spot`, `Area`. |
| `x`, `y`, `z` | f32 | World position in mm (edit clamps: x/z −500..500, y 0..500). |
| `yaw`, `pitch` | f32 | Aim in degrees (edit clamps: yaw −360..360, pitch −89..89). `0°` yaw looks along −Z; `90°` pitch points straight down. |
| `color` | `[f32;3]` | Emitter colour (sRGB 0..1). Solid only. |
| `power` | f32 | Watts for Point/Spot/Area, Strength for Sun (edit clamp 0..10000). |
| `size` | f32 | Emitter size in mm (radius / square side; edit clamp 1..300). |
| `spot_angle` | f32 | Cone angle in degrees for Spot (edit clamp 5..170). |
| `spot_blend` | f32 | Cone edge softness 0..1. |
| `enabled` | bool | Whether the light contributes. |

Optional: `visible` (default `true`), `locked` (default `false`), `color_tag` (default 0,
clamped 0–8). Hidden lights are omitted from previews and exports; `enabled: false` keeps
the light in the file but switches it off.

### 3.6 `Background`

All fields are optional: an omitted `background` object uses the dark studio defaults.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `color` | `[f32;3]` | `[22/255, 26/255, 34/255]` | Backdrop + floor colour. |
| `gradient` | `Gradient \| null` | `null` | Paint gradient; precedence over `color`. |
| `image` | `EnclosureArt \| null` | `null` | Imported PNG (managed artwork file) that replaces the paint and textures the studio floor. |
| `floor` | bool | `true` | Draw the studio floor under the pedal. |
| `shadow` | f32 | `0.65` | Cast-shadow strength 0..1 (clamped on load). |
| `visible` | bool | `true` | Hides backdrop and floor everywhere. |
| `locked` | bool | `false` | UI-only. |

### 3.7 `Gradient` and `GradientStop`

```json
{
  "kind": "linear",
  "angle": 180,
  "stops": [
    { "position": 0, "color": [0.09, 0.1, 0.13] },
    { "position": 100, "color": [0.04, 0.05, 0.07] }
  ]
}
```

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `kind` | enum | `linear` | `linear` or `radial`. |
| `angle` | f32 | `180` | CSS degrees (180 = top to bottom, 90 = left to right); ignored for radial. Normalized modulo 360 on load. |
| `stops` | `GradientStop[]` | 2 dark stops | `position` 0–100 clamped; `color` sRGB 0..1. |

On load a gradient is normalized: stop positions clamp to 0–100, stops sort by position,
at most 8 stops are kept. A gradient with fewer than 2 stops or any non-finite number is
dropped (the field becomes `null`; the solid colour remains).

### 3.8 `Layers` tree

The Layers panel tree is an ordered, nested list (index 0 = top row). It is stored in
`project.layers` and **optional**: if it is missing/empty and the project has parts,
labels or lights, `layers::normalize` builds the default groups `Parts`, `Labels`, and
`Scene lights` automatically. A hand-written file can therefore omit `layers` entirely.

Node shapes (internally tagged, camelCase variant names):

```json
{ "kind": "part",  "id": 1 }
{ "kind": "label", "id": 7 }
{ "kind": "light", "id": 9 }
{ "kind": "group", "group": {
    "id": 1,
    "group_type": "organize",
    "name": "Parts",
    "collapsed": false,
    "visible": true,
    "locked": false,
    "color_tag": 0,
    "children": [ { "kind": "part", "id": 1 } ]
} }
```

`LayerGroup` fields: `id` required; `group_type` default `organize` (or `part` for a
composite part group), `name` default `""`, `collapsed` default `false`, `visible` default
`true`, `locked` default `false`, `color_tag` default `0`, `children` default `[]`.

Normalization on load:

- every part/label/light that is not referenced anywhere in the tree is added to the top;
- dangling references and duplicate references are removed;
- duplicate/zero group ids are renumbered; duplicate group names are not an error;
- groups nested deeper than 32 levels are cleared;
- group names are trimmed to 80 characters (blank ones become `Group <id>`);
- group/item colour tags are clamped to 0–8.

Visibility and lock on a group apply to its entire subtree. Hidden items (own `visible:
false` or inside a hidden group) are removed by `visible_project` before rendering,
previewing, or building the Cycles spec. The Enclosure and Background rows shown in the
UI are virtual roots and are **not** part of `layers`.

---

## 4. Load-time validation and normalization

`read_project` performs `serde_json::from_str` followed by `validate_project`, then
`layers::normalize`. The same path should be used by any future CLI file loader. Rules:

**Hard errors (load fails, UI reports the message):**

- `schema_version > 1`.
- Any checked numeric field is non-finite (`NaN`/`∞`) — enclosure dimensions/colour,
  background colour/shadow, part `x/z/size/value/embed/rotation/asset_aspect` and scale
  sizes and optional scale colours, part `color`/`aux_color`, label
  `x/z/size/rotation/color/letter_spacing/line_height`.
- Malformed JSON, missing required fields, or an unknown enum value.

**Soft repairs (load succeeds after normalizing):**

- Enclosure/background/part/label gradients are normalized; unusable gradients are set to
  `null`.
- `enclosure.art` and `background.image` are dropped if the file name is invalid or
  `width`/`height` are zero or exceed `64_000_000` pixels; rotation not in `{0,90,180,270}`
  becomes `0`.
- `background.shadow` clamps to 0..1.
- Part fields: `asset_aspect` that is not finite/positive becomes `1.0`;
  `indicator_style > 3` becomes `0`; dial/fader scale styles, steps (2–20) and sizes
  (0.7–1.5) clamp/reset; legacy `indicator_ticks`/`indicator_minmax` migrate into a dial
  scale; an unknown or wrong-kind `component` is cleared (with `embed` reset to 0);
  sliders with an empty `component` are restored to `slidepot-60mm-alps`.
- Label fields: `font >= 13` becomes `0`; invalid `font_file` clears `font_file` and
  `font_name`; `letter_spacing` clamps −0.2..1.0; `line_height` clamps 0.5..3.0;
  non-zero `font_weight` clamps 100..900.
- Layers are normalized as described in §3.8.
- `next_id` is raised to `max(existing id) + 1` if it is `0` or not greater than the max.

**Not done on load (writer's responsibility):**

- Part positions are **not** clamped to the enclosure on load. The editor clamps part
  positions (per-kind margins, jack wall projection, slider/asset footprints) whenever a
  part is added, moved, resized, or the enclosure preset/size changes. A hand-authored
  file should place parts inside the valid area itself; an out-of-bounds file will render
  as written until touched by an edit action.
- Part `size`/`scale`/`value`/`embed`/material fields are not range-clamped on load (only
  the editor enforces the ranges listed in §3.3).
- `asset_data` is not validated on load; ensure the data URL is valid (see §6.1).
- Managed file existence is resolved at render time; a missing artwork/font file simply
  omits that artwork or falls back to the built-in font.

---

## 5. Minimal hand-authored example

This file parses and validates as-is. Optional fields are omitted on purpose to show the
serde defaults; `layers`, `background` and `lights` are omitted entirely.

```json
{
  "schema_version": 1,
  "next_id": 4,
  "name": "my-drive",
  "enclosure": {
    "preset": "1590B · 60.5 × 112 × 31",
    "w": 60.5,
    "d": 112.0,
    "h": 31.0,
    "corner": 4.2,
    "material": "Powder",
    "color": [0.7254902, 0.6745098, 0.5882353],
    "screws": true
  },
  "parts": [
    {
      "id": 1,
      "kind": "Knob",
      "name": "Drive",
      "x": -17.0,
      "z": -39.0,
      "size": 17.0,
      "style": 0,
      "finish": "Brass",
      "color": [0.20784314, 0.3764706, 0.3647059],
      "aux_color": [0.7254902, 0.6745098, 0.5882353],
      "on": false,
      "side": 0,
      "value": 0.58
    },
    {
      "id": 2,
      "kind": "Footswitch",
      "name": "Footswitch",
      "x": 0.0,
      "z": 33.0,
      "size": 28.0,
      "style": 0,
      "finish": "Brass",
      "color": [0.20784314, 0.3764706, 0.3647059],
      "aux_color": [0.7254902, 0.6745098, 0.5882353],
      "on": false,
      "side": 0,
      "value": 0.5
    }
  ],
  "labels": [
    {
      "id": 3,
      "text": "MY DRIVE",
      "x": 0.0,
      "z": -54.0,
      "size": 3.4,
      "color": [0.039215688, 0.03137255, 0.023529412],
      "rotation": 0.0,
      "font": 0
    }
  ]
}
```

What the defaults produce for the omitted fields:

- Enclosure `gradient: null`, `art: null`.
- Background = dark studio default (`floor: true`, `shadow: 0.65`, `visible: true`).
- Parts get the defaults in §3.3: `component: ""` (procedural hardware), `scale: 1.0`,
  `pointer_scale: 1.0`, `cap_top_color: true`, `color_metallic: 0`,
  `color_roughness: 0.36`, `aux_metallic: 0`, `aux_roughness: 0.4`,
  `rotation: 0`, `asset_data: ""`, `asset_aspect: 1.0`, `indicator_style: 0`,
  `dial_scale_*`/`fader_scale_*` defaults, `visible: true`, `locked: false`,
  `color_tag: 0`.
- The label gets `font_weight: 0`, `italic/underline/strikethrough: false`,
  `letter_spacing: 0`, `line_height: 1.2`, `text_align: "Center"`,
  `text_transform: "None"`, `visible: true`.
- `lights: []`.
- `layers` is auto-built as `Parts`, `Labels`, `Scene lights`.

For a complete file with every field populated, use
`src-tauri/tests/fixtures/default_project.json` as a template.

---

## 6. External references

### 6.1 Asset parts (`asset_data`)

Asset symbols are **embedded** in the project file as a data URL in `part.asset_data`:

- SVG: `data:image/svg+xml;base64,<base64-utf8-svg>` (preferred; stays vector for previews
  and is rasterised on export). SVG is recoloured to `part.color` using the asset
  recolour pipeline.
- PNG: `data:image/png;base64,<base64-png>` (legacy path; also recoloured? no — geometry
  is used as-is/with PNG raster).

`asset_aspect` must be the image's natural `width / height` (so `size * asset_aspect` is
the drawn width in mm). No external file has to exist for an Asset part — the data URL is
the complete asset. On export, Assets become `assets/<part-id>.png` and are referenced by
the generated `pedal.json`.

For the exact encoding logic see `src-tauri/src/asset.rs`
(`is_svg_data_url`, `decode_data_url_text`, `asset_png_bytes`).

### 6.2 Managed artwork files (`enclosure.art.file`, `background.image.file`)

Enclosure/background artwork is **not** embedded in the project JSON. The file is stored
by name in the managed artwork folder and the project stores only the metadata:

- Directory: `$HOME/PedalForge/artwork/` by default;
  `PEDAL_FORGE_ARTWORK_DIR` overrides it.
- File name rules: ASCII alphanumerics, `-`, `_`, `.`; must end in `.png`; no `/`, `\`,
  `..`; ≤128 chars; not starting with `.`.
- The app's importer writes content-addressed names `art-<16 hex FNV-1a>.png`; a
  hand-authored file can use any valid name as long as the file exists in that folder.
- PNG only; decoded dimensions must be non-zero and `width * height <= 64_000_000`.
- The UI has no path picker in the JSON — only the file name is stored, so the file must
  live in the managed directory (or the overridden directory). A different directory can
  be used via `PEDAL_FORGE_ARTWORK_DIR` for both import and render.

### 6.3 Custom fonts (`label.font_file`)

- Directory: `$HOME/PedalForge/fonts/` by default; `PEDAL_FORGE_FONT_DIR` overrides it.
- File name rules: ASCII alphanumerics, `-`, `_`, `.`; extension `.ttf`, `.otf`, `.woff`,
  or `.woff2`; no `/`, `\`, `..`; ≤140 chars; not starting with `.`.
- Importer names: `font-<16 hex>.<ext>`. Any valid name that exists in the folder works.
- When `font_file` is present and valid, `font_name` is a display label; the built-in
  `font` index is ignored for rendering. The Cycles spec resolves the managed path to an
  absolute `font_path`; if the file is missing, `font_path` is null and Blender falls back
  to the built-in font index.
- A label with no custom font uses `font` (see §6.4).

### 6.4 Built-in label font indices

| `font` | Family |
| --- | --- |
| 0 | Barlow Condensed SemiBold |
| 1 | Anton |
| 2 | Montserrat |
| 3 | Fredoka |
| 4 | Playfair Display |
| 5 | EB Garamond |
| 6 | Alfa Slab One |
| 7 | Rye |
| 8 | Space Mono |
| 9 | Kaushan Script |
| 10 | Righteous |
| 11 | Orbitron |
| 12 | Stardos Stencil |

The fonts ship with the app in `assets/fonts/` and do not need any external files.

### 6.5 CAD component IDs

`part.component` optionally selects a standard CAD model (all bundled under
`assets/components/`). The ID must match the part's `kind`; otherwise it is cleared on
load.

| Kind | Component IDs |
| --- | --- |
| Knob | `grayhill-947705-017`, `nkk-mrk112-a`, `rotary-switch-knob` |
| Toggle | `mts-102-a2` |
| Footswitch | `3pdt-led-footswitch`, `3pdt-footswitch`, `3pdt-nut-footswitch`, `momentary-footswitch` |
| Led | `led-bezel-round-5mm`, `led-bezel-round-3mm`, `led-bezel-domed-5mm`, `led-bezel-square-5mm`, `led-bezel-square-3mm`, `led-holder-plastic-5mm`, `led-bezel-hex-5mm` |
| Slider | `slidepot-60mm-alps`, `slidepot-60mm-akai`, `slidepot-60mm-grove`, `slidepot-60mm-bouton` |
| Jack, Asset | none (always procedural / inline asset) |

Empty `component` means "use the built-in procedural style"; for Slider it is auto-set to
`slidepot-60mm-alps`.

### 6.6 Settings file (separate from the project)

`$HOME/PedalForge/settings.json` holds UI preferences, not project data: `blender_path`,
`export_dir`, `render_projection` (`"orthographic"` default / `"perspective"`),
`render_yaw` (0), `render_pitch` (72), `render_width` (1200), `render_height` (900),
`render_quality` (`"standard"` default; `"draft"` / `"high"`), `render_background`
(`true`), all with defaults if missing. Render dimensions clamp to 256–4096.

The current headless CLI **does not read** `settings.json`; it uses
`RenderOptions::with_projection(...)` defaults and accepts `--perspective`. A future CLI
may add explicit render-option flags if needed.

---

## 7. Main operations inside the app (for reference)

The save format is deliberately the single source of truth for all paths:

- **Write**: `write_project(path, project)` → ensure `.json` extension, pretty-print with
  `serde_json`, append `\n`, atomic write. The UI suggests
  `<slug(name)>.pedalforge.json`.
- **Read**: `read_project(path)` → read text, `serde_json::from_str::<Project>`, run
  `validate_project` (mutates/normalizes as in §4), run `layers::normalize`, return.
- **Export**: a save is passed to `cycles::spec_json_with_options` (Blender scene JSON) and
  `cycles::bake_cycles_with_options` (which additionally writes `pedal.json`,
  `preview.html`, PNGs, ZIP). Hidden layers are removed via `layers::visible_project`
  before the spec and export are generated.
- **Preview**: `preview::render_preview` / `raster::render_ex*` take the same `Project`
  value and return either the binary preview payload or RGBA pixels.

None of these steps require the interface. The interface is only one client of the same
Rust functions.

---

## 8. Export bundle produced from a project

A Cycles bake derives every file name from the project and part IDs:

- The export directory is `<out_root>/<slug(project.name)>/` (default `out_root` is
  `~/PedalForge/exports` for the UI; the CLI's `--blender-bake OUTDIR` uses `OUTDIR`).
  `slug()` lowercases ASCII alphanumerics, collapses every other run to `-`, trims `-`,
  and falls back to `pedal` when empty.
- Part export IDs are `slug(part.name)` (with jacks named input/output becoming
  `jack-in` / `jack-out`), deduplicated with `-2`, `-3`, …; asset splits likewise.

With `slug = velvet-drive`, the folder contains:

- `faceplate.png` — transparent faceplate (2048×1500 at 1×, scaled by hero width / 1200).
- `labels.png` — optional transparent text overlay (when visible labels exist).
- `background.png` — optional studio backdrop/floor (when `render_background` is on and
  the Background layer is visible).
- `sprites/<knob-or-slider>.png` — 101-frame vertical filmstrip.
- `sprites/<toggle|led|footswitch>-off.png` and `-on.png`.
- `assets/<asset-id>.png` — rasterised Asset symbols.
- `pedal-hero.png` — full hero render (default 1200×900; hero camera, size, quality and
  background inclusion come from render options).
- `pedal.json` — layout (version 3) with projected canvas coordinates, frames, defaults,
  projection, assets and lights.
- `preview.html` — standalone interactive preview that loads the images by relative path.
- `<slug>-assets.zip` — everything above zipped under `<slug>/`.

During a bake, `spec.json` is written next to these files, handed to Blender, and removed
when the bake finishes. `bake_cycles_with` also stages output in a temporary directory
before swapping it into place in the UI.

Camera/projection defaults for headless runs: orthographic, canonical 3/4 export camera
(yaw 0°, pitch 72°), hero 1200×900, Standard quality, background included. `--perspective`
switches the projection for `--spec-out` and `--blender-bake`.

---

## 9. Headless CLI contract (no UI)

### 9.1 What exists today

`src-tauri/src/main.rs` parses CLI flags before any Tauri call. When one of these flags
is matched, the process performs the work and returns; `pedal_forge_lib::run()` (which
starts the desktop window) is never called:

```bash
# from the repository root
cargo run --manifest-path src-tauri/Cargo.toml -- --spec-out spec.json
cargo run --manifest-path src-tauri/Cargo.toml -- --raster-test out.png [--3d] [--ortho]
cargo run --manifest-path src-tauri/Cargo.toml -- --blender-bake OUTDIR
```

- `--spec-out <file>` — writes the Cycles scene spec JSON of the project.
- `--raster-test <png>` — writes a PNG of the project with the CPU rasterizer. Default
  size 512×375; `--3d` selects 640×480 and the 3D view; `--ortho` selects orthographic.
- `--blender-bake <out_root>` — runs the full Blender Cycles bake into
  `<out_root>/<slug>/` (Blender is invoked `--background --factory-startup`).
- `--perspective` — perspective projection for `--spec-out`/`--blender-bake` (orthographic
  is the default).
- `--demo-components`, `--demo-assets` — swap the built-in default pedal to CAD
  components/demo assets for testing (`--demo-assets` points at a hard-coded local path;
  treat it as dev-only).
- `--top` — starts the UI in the 2D/top view (not headless).
- No headless flag — starts the desktop UI.

Blender discovery order (when no explicit path exists): `PEDAL_FORGE_BLENDER` env var,
`~/.local/opt/blender-4.5.9-linux-x64/blender`, `/usr/bin/blender`,
`/usr/local/bin/blender`, then `blender` on `PATH`. Resource files (`blender/bake_pedal.py`,
`assets/fonts`, `assets/env/studio_small_08_1k.hdr`, `assets/components`) are resolved
from `PEDAL_FORGE_RESOURCE_DIR` if set to a valid project root, otherwise from the source
checkout in debug builds / `RESOURCE_DIR` / binary-relative search.

**Limitation:** all three headless entry points currently call `demo_project(&args)`,
which starts from `model::default_project()`. There is no flag that reads a save file
yet, so today they render the built-in demo pedal, not an arbitrary project file.

### 9.2 Required addition: `--project <FILE>`

Add a `--project <FILE>` option and make it the source of the `Project` for every
headless mode. This is a small, contained change, and it should reuse the existing
load/validate path so the CLI accepts exactly what the UI accepts.

Contract:

```text
--project <FILE>    Load a project JSON file (validated and normalized on load).
                    Applies to --spec-out, --raster-test and --blender-bake.
```

- `<FILE>` is read as UTF-8 JSON, parsed as `Project`, then passed through the same
  `validate_project` + `layers::normalize` as `read_project` (including `next_id` repair).
- On parse/validation error: print a clear message to stderr, exit non-zero, and do not
  start Blender or write partial output.
- If `--project` is present, it takes precedence over `--demo-components` /
  `--demo-assets` (they should be ignored or rejected with a clear message; pick one and
  document it).
- `--project` does not require the UI, a display, or a Tauri window. The three headless
  code paths already return before `run()`; only the project source changes.
- Render options remain the CLI defaults described in §8 unless explicit flags are added
  later. The file's own `name` still determines the export slug.

Implementation recipe (matching the existing code):

1. In `src-tauri/src/lib.rs`, expose one shared loader and use it from `read_project`:

   ```rust
   pub fn load_project_file(path: &std::path::Path) -> Result<Project, String> {
       let text = fs::read_to_string(path)
           .map_err(|e| format!("Could not read project file {}: {e}", path.display()))?;
       let mut project: Project = serde_json::from_str(&text)
           .map_err(|e| format!("Could not parse project file {}: {e}", path.display()))?;
       validate_project(&mut project)?;
       Ok(project)
   }

   #[tauri::command]
   fn read_project(path: String) -> Result<Project, String> {
       load_project_file(std::path::Path::new(&path))
   }
   ```

2. In `src-tauri/src/main.rs`, add a helper that replaces `demo_project` at the three
   headless call sites:

   ```rust
   fn cli_project(args: &[String]) -> Result<Project, String> {
       match arg_val(args, "--project") {
           Some(path) => pedal_forge_lib::load_project_file(std::path::Path::new(&path)),
           None => Ok(demo_project(args)),
       }
   }
   ```

   Then, in each of the `--spec-out`, `--blender-bake`, and `--raster-test` branches:

   ```rust
   let project = match cli_project(&args) {
       Ok(p) => p,
       Err(e) => {
           eprintln!("PROJECT ERROR: {e}");
           std::process::exit(2);
       }
   };
   ```

3. (Optional but useful) add `--validate-project <FILE>` that only runs the loader and
   prints `OK` / the validation error, letting a script validate a hand-authored file
   without producing any render.

With that in place the no-UI workflow is exactly:

```bash
# 1. hand-author my-drive.pedalforge.json (see sections 3–6)
# 2. inspect the scene spec that Blender will receive
cargo run --manifest-path src-tauri/Cargo.toml -- \
  --project my-drive.pedalforge.json --spec-out /tmp/my-drive-spec.json
# 3. quick CPU raster preview (no Blender)
cargo run --manifest-path src-tauri/Cargo.toml -- \
  --project my-drive.pedalforge.json --raster-test /tmp/my-drive.png --3d --ortho
# 4. full Cycles bake into /tmp/my-drive-export/my-drive/
cargo run --manifest-path src-tauri/Cargo.toml -- \
  --project my-drive.pedalforge.json --blender-bake /tmp/my-drive-export
```

Nothing in this workflow opens a window, touches the Tauri IPC bridge, or asks for UI
input. Blender runs in background/factory-startup mode; the only inputs are the project
JSON and the bundled resources referenced by the spec.

### 9.3 Optional future CLI extensions

These are not required for the save-format workflow but fit the same pattern:

- `--validate-project <FILE>` (see above) / `--print-project` to round-trip through the
  normalizer and inspect the repaired JSON.
- Explicit render-option flags mirroring `settings.json`:
  `--projection orthographic|perspective`, `--hero-yaw`, `--hero-pitch`,
  `--width`, `--height`, `--quality draft|standard|high`, `--no-background`.
- `--preview-html` / `--zip-only` if only the interactive bundle or archive is needed.

Any of these should keep the same contract: read project → validate → render, never start
the UI.

---

## 10. Authoring checklist for scripts / non-UI writers

1. Write UTF-8 JSON with `"schema_version": 1`.
2. Include required fields: root `schema_version`, `next_id`, `name`, `enclosure` (with
   `preset`, `w`, `d`, `h`, `corner`, `material`, `color`, `screws`), `parts`, `labels`.
   Provide `next_id > max(id used by parts/labels/lights)`.
3. Use unique IDs across `parts`, `labels`, and `lights`; keep part/label positions inside
   the enclosure (`x ∈ [-w/2, w/2]`, `z ∈ [-d/2, d/2]`), leaving the per-kind margins used
   by the editor (jacks on a wall with 20 mm corner clearance).
4. Use sRGB 0..1 colours, mm positions/sizes, degrees for rotations/lights, 0..1 for
   `value`.
5. Omit optional fields to get the documented defaults, or copy the full shape from
   `src-tauri/tests/fixtures/default_project.json`.
6. For Asset parts, embed a valid `data:image/svg+xml;base64,...` (preferred) or
   `data:image/png;base64,...` in `asset_data` and set `asset_aspect = width / height`.
7. For enclosure/background artwork, place the PNG in `~/PedalForge/artwork/` (or
   `PEDAL_FORGE_ARTWORK_DIR`) and reference only its file name; for custom fonts, place the
   font in `~/PedalForge/fonts/` (or `PEDAL_FORGE_FONT_DIR`) and reference `font_file`.
8. Use only component IDs listed in §6.5 with the matching `kind`; leave `component` empty
   for procedural hardware.
9. Keep `layers` omitted to get the default grouping, or write a complete tree where every
   part/label/light appears once. Hidden (or hidden-group) items are excluded from renders.
10. Validate by loading through `read_project` / the future `load_project_file`
    (or open the file in the UI once). Remember that `read_project` repairs soft issues
    silently; a render of a file with out-of-bounds part positions will use those positions
    until an editor action clamps them.

---

## 11. Versioning and compatibility

- `schema_version` is `1`. Loaders reject anything greater than the version they know.
- New optional fields must be added with serde defaults so older files keep loading.
- Legacy compatibility already present: missing `background`/`lights`/`layers`/optional
  part fields; old knob tick flags migrate to dial scales; old jack files with `x = 0` and
  only a `side` sign are interpreted; older `settings.json` without newer render fields
  loads with defaults.
- The project file never stores absolute paths or blobs except the inline `asset_data` of
  Asset parts. Artwork and fonts are referenced by managed file name, so a project is
  portable as long as the referenced files exist in the managed folders.
- The export `pedal.json` (`version: 3`) and Cycles `spec.json` are derived artifacts, not
  save files; they are regenerated from the project on every bake.
