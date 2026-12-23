# Pedal Forge

A native desktop application for designing guitar pedals and baking DSP-style
asset bundles (faceplate, animated knob filmstrips, on/off sprites, labels,
layout JSON and a ZIP).

The interface is a **Tauri 2 + React 19 + TypeScript** workspace; the core is
**Rust**. The browser is never needed at runtime, and neither is Electron.

## Architecture

| Layer | Purpose | Tech |
| --- | --- | --- |
| **Interface** | Menus, toolbar, add-part palette, layers panel, inspector, stage, export dialog, status bar | React 19 + TypeScript + Zustand, bundled by Vite (`src/`) |
| **Core** | Project model, action reducer, picking, settings, preview metadata | Rust library (`src-tauri/src/`) |
| **Preview** | Instant feedback while editing: angled 3D preview by default (front-elevated reference angle, orbitable, Blender-style axis gizmo that snaps to top/bottom/left/right/front/back views), and a **Fast · Edit** client-side SVG layout that skips the CPU rasterizer while editing with an on-demand 3D preview button; drag-to-move parts in both, live label overlay | Built-in CPU triangle rasterizer (`raster.rs`): z-buffer, smooth normals, analytic studio shader, PBR-ish metals, ~20–30 ms per frame at 512×375; Fast · Edit uses cheap SVG primitives and calls the rasterizer only for its manual preview |
| **Export** | Final faceplate, knob filmstrips (101 frames), toggle/LED/footswitch off/on sprites, hero render | **Blender Cycles** (GPU path tracing, OptiX/CUDA, fallback CPU), driven automatically and headless by the app (`blender/bake_pedal.py`, `cycles.rs`) |

The preview is deliberately low cost and never path traced. Path tracing runs
only when you start an export.

The Rust core owns every mutation: the interface sends typed actions
(`addPart`, `movePart`, `updatePart`, `updateLabel`, `setEnclosure`, …) to the
`apply_action` command and renders the returned project. Clamping, add-part
defaults, preset geometry and validation therefore live in one place
(`src-tauri/src/actions.rs`). The interface only maps pointer positions to
normalized preview coordinates and draws read-only overlays (selection ring,
labels).

The preview is transferred as a single binary payload —
`[u32 LE meta length][meta JSON][RGBA pixels]` — over Tauri IPC, so no pixel
buffers pass through JSON. Previews are rendered at 512×375 while editing and
upgraded to 1024×750 when the project is idle, always in the 1024:750 logical
frame.

## Requirements

- Rust toolchain (`cargo`), Node 20+ and `pnpm`.
- Linux desktop libraries for Tauri (webkit2gtk-4.1, gtk+-3.0).
- **Blender 4.5+** (for the Cycles engine used on export). The app finds it at
  the path set in **File → Preferences**, `PEDAL_FORGE_BLENDER`,
  `~/.local/opt/blender-4.5.9-linux-x64/blender`,
  `/usr/bin/blender`, `/usr/local/bin/blender`, or on `PATH`.
  Blender is launched with `--background --factory-startup`; you never interact
  with its UI. A GPU is used when available.

## Run

```bash
pnpm install
pnpm run                                         # desktop application (Tauri dev)
pnpm build                                       # type-check + bundle the interface
pnpm check                                       # Rust build + tests, TS typecheck + tests + build
pnpm browser                                     # browser preview through the Rust dev bridge (not the product)
```

Headless core entry points (desktop binary):

```bash
cargo run --manifest-path src-tauri/Cargo.toml -- --top                  # start in the top-down 3D view (default: angled 3D view)
cargo run --manifest-path src-tauri/Cargo.toml -- --spec-out spec.json    # dump the Cycles scene spec
cargo run --manifest-path src-tauri/Cargo.toml -- --blender-bake OUTDIR   # headless export of the default pedal
cargo run --manifest-path src-tauri/Cargo.toml -- --raster-test out.png [--3d]  # raster preview of the default pedal
```

Add `--demo-components` to `--spec-out`, `--blender-bake` or `--raster-test`
to swap the default pedal to CAD components for testing. Exported
renders default to orthographic projection; pass `--perspective` to the
headless CLI to render them in perspective instead.

`pnpm browser` serves the interface on `http://localhost:1430` and talks to the
Rust dev bridge (`src-tauri/src/bin/devserver.rs`) on port 1433 through Vite's
`/api` proxy. Layout, preview and every edit behave as they do in the desktop
application; the Cycles export, preferences and native file dialogs are
desktop-only and say so in the interface.

## Interface

- **Menu bar** — File (new, open, save, export, open exports folder, preferences), Edit (undo/redo, duplicate, delete, deselect), View (fast/3D, projection, zoom, fit, grid ruler, snap), Help (shortcuts, about).
- **Toolbar** — project name, enclosure summary, view switch, undo/redo, save, and the primary **Export with Cycles** action.
- **Build panel** — add-part palette (Knob, Toggle, LED, Footswitch, Slider, 1/4" jack, Label, Asset, **Light**) and an art-app-style **Layers** dock. Layers are organized in a collapsible tree rooted at the undeletable **Enclosure** row, with groups (the default Parts, Labels and Scene lights groups, plus any folders you create), drag-and-drop reordering and nesting, inline rename (double-click or F2), per-layer and per-group visibility (eye), lock, colour tags, duplicate, delete/ungroup and a context menu on right-click. Folders are selectable too and have their own inspector for name, visibility, lock, colour tag and deletion; deleting a folder removes the folder and everything inside it. Click selects a single layer, **Shift-click** selects a range and **Ctrl/Cmd-click** toggles layers for multi-selection (the inspector lists the selection). New parts, labels and lights land at the top of the matching group; duplicating inserts a copy above its source. Hidden layers are skipped by the previews, picking, and Cycles exports; locked layers stay selectable in the panel but cannot be picked, moved, edited or deleted until unlocked (the inspector shows an unlock banner). Label stacking follows the layer order (top row renders in front). A **Light** is a scene object, not part of the pedal: it illuminates the pedal in the preview and in Cycles exports.
- **Background layer & studio floor** — a special fixed layer pinned below the Enclosure tree as a sibling root. Like any layer it can be selected, hidden and locked (but never removed); hiding it removes the backdrop and floor from previews and exports, and locking it blocks backdrop/floor edits until unlocked. Select it to edit the photostudio backdrop in the inspector with a single paint: solid colour, linear/radial gradient (the colour picker's Solid / Linear / Radial modes, editable stops, gradients presets and 90° rotate), or an imported PNG/texture (Cover / Contain / Stretch fit, plus quick colour presets). The same paint (or image) fills the backdrop and the studio floor. A **Studio floor** switch adds a soft radial floor pool beneath the pedal and **Cast shadow** controls how strongly the pedal shadows it in both the live 3D preview and the Cycles `pedal-hero.png` export. The backdrop renders in the 3D preview, the top view and Fast · Edit, and its paint and image are saved with the project; older project files load with the dark studio colour defaults.
- **Preview stage** — CPU raster preview with live label overlay and selection ring. The app opens in the **angled 3D view** (elevation 72°, looking from the footswitch side) so knob, switch and cap heights read in 3D. Drag a part to move it on the top face, or drag the background to orbit (yaw and elevation, −90°–90°); **Reset view** returns to the default angled view. A Blender-style **axis gizmo** sits in the top-right corner of the stage: click **Z+** for the top view (the old separate Top · Layout view was removed because the 3D preview covers it), **Z−** for the bottom, **X±** / **Y±** for the side and back/front views. The active axis is highlighted and clicking it again flips to the opposite view. The **Ortho** button in the 3D controls (or **View → Orthographic preview**) toggles the angled view between perspective and orthographic projection; picking, dragging, labels, light gizmos and the selection ring all follow the active projection. **Fast · Edit** is a cheap client-side SVG layout with optimistic local dragging: it does not call the CPU rasterizer while editing, commits one move on pointer up, and offers a **Preview 3D** button that renders a single 3D frame on demand. Drag-to-move works in both modes; labels are reprojected and occlusion-tested for every orbit angle. **Smart snapping** runs in every stage while dragging a part: its centre and edges snap to other parts' centres and edges (and to the enclosure centre line), equal gaps snap between neighbours or match a gap already used by two parts in the same row/column, diagonal drags lock onto 45° rays from another part, and crossing guides from two different parts (alignment lines and 45° rays) snap to their intersection point. Magenta guides show the aligned line, the equal-spacing dimensions in millimetres and the snapped angle. Hold **Shift** to lock the drag to the horizontal or vertical axis, hold **Alt** to bypass snapping, or press **S** / click **Snap** to toggle smart snapping. **View → Grid ruler** (or **G** / the **Grid** stage button) overlays an adaptive millimetre grid on the enclosure top face plus X and Y rulers along the top and left borders of the preview dock; it works in both the 3D preview and Fast · Edit and is view-only state that never enters undo history.
- **Wrap dock** — the right column's dedicated dock (above the inspector) for enclosure artwork: import any PNG, preview it on a transparency checkerboard, replace or remove it, and choose fit (Cover, Contain, Stretch), rotation (0°/90°/180°/270° clockwise) and whether edge pixels wrap down the side walls.
- **Scene lights (Blender-style)** — add a light from the palette, then edit it in the inspector like a Blender light object: **Type** (Point, Sun, Spot, Area), on/off, colour, **Power** in W (or **Strength** for Sun), **Radius** / **Size**, **Spot angle** and **Spot blend** for spots, and world **Position** (X, Y, Z in mm) plus **Yaw / Pitch** aiming. Light gizmos draw on the stage in 3D and Fast views (dashed point ring, sun rays, spot cone, area square, direction ray and aim handle): drag the gizmo to move the light over the floor plane, or drag its aim handle to rotate yaw/pitch. Scene lights are additive to the studio rig, affect the live CPU preview, and become real Blender lights in every Cycles export.
- **Inspector** — context-sensitive editor for the selected part, label, scene light or enclosure: precise number fields (commit on Enter/blur, arrows step, Escape reverts), sliders, colour pickers, switches. Colour pickers for the enclosure, part colours and labels accept solid or linear/radial gradient paint (the picker's Solid / Linear / Radial modes); the scene light colour stays solid-only because a light emitter has a single colour. An LED's colour section also offers quick LED colour presets (Red, Orange, Amber, Yellow, Green, Cyan, Blue, Violet, Pink, White); picking one applies the lit colour together with its matching dark off colour and clears any active colour gradient. The **label** inspector edits multiline text plus full typography in a compact design-tool layout: a collapsed **Font** dropdown inside the inspector that expands into a searchable preview list where every face renders its own `AaBbCc…` sample with face metadata (13 curated built-in families: Barlow Condensed SemiBold, Anton, Montserrat, Fredoka, Playfair Display, EB Garamond, Alfa Slab One, Rye, Space Mono, Kaushan Script, Righteous, Orbitron, Stardos Stencil), a **Weight** menu (Auto plus 100–900) beside **Size**, **Line height** and **Letter spacing** (em) fields, a **Bold / Italic / Underline / Strikethrough** toggle row, icon **Alignment** buttons (Left / Center / Right anchored at the label point), **Case** (Normal / UPPERCASE / lowercase / Capitalize), rotation, position and a **Fill** section with solid/gradient ink. A label can also use **any uploaded font** (TTF, OTF, WOFF or WOFF2): **Upload font…** imports it into the managed `~/PedalForge/fonts/` store, loads it into the live overlay through the FontFace API, shows it at the top of the inspector font list with its own sample, and passes its path to the Cycles export; **Replace font…** and **Remove custom font** switch it back to a built-in face. All label typography fields survive save/load, undo/redo, duplicate and export.
- **Status bar** — contextual shortcut hints, status message, preview time, part/label counts, Blender status, export folder shortcut.
- **Export dialog** — Blender preflight, destination path with **Choose folder…** (folder picker) and **Use default**, **render projection** switch (Perspective / Orthographic, persisted in Preferences), **hero render orientation** (a tiny draggable outline preview that orbits like the 3D preview, plus Yaw / Pitch number fields, with **Reset** and **Use current view**), **export image size** presets (600×450, 1200×900, 2400×1800, 3600×2700 → 0.5×/1×/2×/3× for every PNG) plus custom width/height in pixels (256–4096; assets scale by width ÷ 1200), and **render quality** (Draft / Standard / High Cycles samples for every PNG pass), live progress log, cancel, result file list with sizes, copy log on failure. Render options persist in `settings.json` and are applied to the next export.

Keyboard: arrows nudge the selection (Shift = 2 mm), `Delete` removes, `Esc`
deselects, `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo, `Ctrl+D` duplicates a part,
`Ctrl+A` opens an icon-only add-part popup at the pointer and places the
picked part at that top-face point, `Tab` switches between Fast · Edit and
3D Preview (`2` / `3` / `V` also switch views, `3` = Fast · Edit), `Ctrl+R`
resets the 3D view, `G` toggles the grid ruler, `S` toggles
smart snapping, `0` fits, `Ctrl+=` / `Ctrl+-` zoom, `Ctrl+N` /
`Ctrl+O` / `Ctrl+S` / `Ctrl+E` file actions, `Ctrl+/` shows shortcuts. While
dragging a part, Shift locks to the horizontal/vertical axis and Alt bypasses
snapping. Text and number fields keep their own editing keys while focused.

User data lives under `~/PedalForge/`: `settings.json` (Blender path, export
folder, render projection) and `exports/<project-slug>/`.

## Assets exported

Given a project named `velvet-drive`, the bundle under
`~/PedalForge/exports/velvet-drive/` (or the folder chosen in the Export dialog
or Preferences)
contains:

All exported renders use the same angled front-elevated camera as the app
preview (yaw 0°, pitch 72°) in the projection selected under **Render
projection** in the Export dialog or Preferences: **Orthographic** (default,
parallel projection) or **Perspective** (vertical FOV 30°). The live 3D preview
also defaults to orthographic; toggle it with the **Ortho** button or
**View → Orthographic preview**. The faceplate, every knob filmstrip frame and
every state sprite use the same camera and projection, so sprites composite
seamlessly onto the angled faceplate. Every pass keeps the rest of the scene
present for lighting, shadows and reflections (only the requested objects are
visible to the camera), so metallic parts pick up the enclosure and nearby
hardware just like the hero render while each sprite stays transparent around
the part. The **hero render** (`pedal-hero.png`) can use its own orientation
(drag the tiny outline preview to orbit or type Yaw / Pitch, with **Reset** and
**Use current view** to copy the 3D preview orbit), pixel size and Cycles
quality preset (Draft / Standard / High). The **Include background** switch in
the Export dialog renders the studio backdrop and floor as a separate
`background.png` asset (same size and canonical camera as the faceplate) and
into the hero image. The faceplate, sprites and filmstrips always stay
transparent so they can be composited over the background. The Background
layer eye toggle still hides the backdrop everywhere when off; turning the
include switch off also makes the hero transparent and omits `background.png`.
The **export image size** also scales the faceplate, sprites
and filmstrips by the same factor (width ÷ 1200); those assets keep the
canonical angled camera and use the selected quality's sample counts.

- `faceplate.png` — 2048×1500 at 1× (scaled by the export image size factor)
  transparent RGBA faceplate in the angled view with the enclosure, jacks,
  assets and knob scale marks; labels and dynamic parts hidden (labels are a
  separate overlay and dynamic parts are drawn on top as sprites).
- `labels.png` — optional transparent RGBA overlay (same size and canonical
  camera as the faceplate, present when the project has visible labels) with
  only the rendered label text, underline/strikethrough bars and label ink.
- `sprites/<knob>.png` — vertical 101-frame filmstrip of the knob (0°–270°
  sweep), rendered from the same angled camera and windowed around the knob's
  projected position.
- `sprites/<part>-off.png` / `-on.png` — toggle, LED and footswitch states,
  same angled camera windowed around each part.
- `sprites/<slider>.png` — vertical 101-frame filmstrip of a slider's cap
  travelling along its faceplate groove (0–100% value), same angled camera.
- `background.png` — optional studio backdrop and floor plate rendered without
  the pedal from the faceplate's canonical camera and size (only when
  **Include background** is enabled and the Background layer is visible).
- `pedal-hero.png` — full render from the same angled camera by default
  (1200×900), configurable in the Export dialog for pixel size, orientation and
  quality; the other PNGs scale with its width (width ÷ 1200). Both the hero
  and faceplate include the wrapped enclosure artwork when present.
- `pedal.json` — layout with projected canvas coordinates (1024×750 logical),
  frame sizes, defaults and the `projection` used; sprite `x`/`y` is the
  projected part centre and `frame` is the logical square window size.
- `velvet-drive-assets.zip` — everything above, zipped.

The export is staged in a temporary folder and swapped into place only when it
finishes, so a cancelled or failed bake never replaces the previous bundle.

## Hardware and dimensions

- **Enclosure presets** (Hammond, mm): 1590B `60.5 × 112 × 31`, 125B
  `66 × 121 × 36`, 1590A `38.5 × 92.5 × 31`, 1590BB `94 × 119 × 34`,
  1590B landscape `112 × 60.5 × 31`.
- **1/4" panel jack**: flush-mounted style — panel washer (Ø12.4 mm), hex nut
  (Ø11.4 mm), short chamfered bezel collar (protrudes 3.35 mm, Ø9.2 mm) with a
  deep recessed dark bore (Ø6.5 mm, opening outward) on the left/right side
  walls. No long threaded barrel protrudes from the enclosure.
- **Footswitch cap colour**: the cap body uses the hardware finish; only the
  circular insert on top of the cap takes the part's cap colour.
- **Mini toggle** (Taiway/NKK class): circular washer, round nut, short
  cylindrical collar and a slim ball-tip lever tilting ±19.5° (Asato style),
  matching the built-in blueprint; Henson style adds a slim brass trim ring.
  The built-in toggle uses the hardware finish for the whole switch (base and
  lever). The MTS-102-A2 CAD bushing bore is plugged below the rim in dark
  metal so the faceplate colour never shows through around the lever. No
  floating dress ring or bushing wrap around the lever.
- **3PDT footswitch**: trim ring (Ø27.8 mm), hex nut, collar, lip and a metal
  Ø14.5 mm cap with 3 mm press travel; the cap drops straight down without
  shrinking. Only the circular insert on top of the cap takes the cap colour.
  **Colour cap top** can be switched off in the inspector for a pure
  hardware-finish cap. Footswitch scale is adjustable (50–200%).
- **Knob indicators & dial scales**: component knobs have an **Indicator**
  selector — None, **Henson** dot, **Asato** bar or **Forge** arrow — drawn on
  the knob top, rotating with the value in the filmstrip and scaling with the
  knob. Every knob (procedural or component) has a **Dial scale** selector
  with eight adjustable styles: Classic ticks + MIN/MAX, numbered 0–N ring,
  dot ring, full-circle numbered ring, double ring with spokes, block ring,
  rim ring with inner ticks and a top arc. Scale **Steps** (2–20), **Scale
  size** (70–150%) and **Scale labels** are adjustable; the geometry scales
  with the knob radius, rotates with the part and uses the indicator colour
  (aux material) by default, with an independent **Scale colour** override in
  the inspector. Dial scales render in Fast · Edit, the CPU preview and the
  Cycles faceplate.
- **Fader scales**: every Slider has a **Fader scale** selector — None, right
  ticks, both sides, dual labels, detent band or ruler with rails — with
  adjustable **Steps** (2–20), **Scale size** (70–150%) and **Scale labels**.
  Ticks and minor ticks sit outside the fader cap across the full 46 mm
  travel, numeric labels count from 0 at the bottom to Steps at the top, and
  the detent style highlights the centre position. Scales follow the part
  rotation, use the pointer colour (aux material) by default with an
  independent **Scale colour** override, and render in Fast · Edit, the CPU
  preview and Cycles exports.
- **Asset part**: clicking the **Asset** tile opens **Choose a symbol** — a
  popup with the built-in symbol library (16 clean symbols: **+** / **−**,
  **IN** / **OUT**, arrows, input/output jack icons, power, 9V, ground,
  battery, diode, waveform) grouped by category, plus an **Import SVG / PNG
  from file…** button for custom icons (native file picker on desktop, upload
  through the dev bridge in the browser). SVGs stay embedded as SVG data URLs
  so they remain crisp at any size; a **Colour** picker in the inspector
  recolours them live across the fast stage, preview overlays and Cycles
  exports (PNG imports remain supported as raster images). Assets are placed on
  the faceplate with position, **Height** (2–40 mm, width follows the image
  aspect) and **Rotation** controls, appear live in the preview overlay and are
  baked into the faceplate and hero renders. Exports include `assets/<id>.png`
  (SVG assets are rasterized with the chosen colour) and an `asset` entry in
  `pedal.json` (x, y, width, height, rotation, image).
- **Knobs**: Ø10–28 mm with fluted (22-flute), diamond-knurl or smooth bodies,
  two-tone cap and pointer bar. The pointer bar sits on a slightly lifted cap
  (no intersection with the body) and has a **Pointer size** control
  (30–250%).
- **Surfaces**: body, pointer, cap-top and ring colours are PBR materials with
  **Metallic** and **Roughness** sliders and presets: Gold, Brass, Nickel,
  Chrome, Copper, Satin aluminium, Black oxide, Black plastic, Ivory paint,
  Enamel teal and Anodized red.
- **Component sizing**: CAD components (and the footswitch) have a 50–200%
  **Scale** control and per-part **Reset size** / **Reset all sizes** buttons
  that restore the model defaults.
- **LED**: bezel ring + domed lens, emissive when lit.
- **Finishes**: aged brass, nickel/chrome, black oxide. Enclosure materials:
  powder coat, brushed aluminium, raw dark steel, cream, gloss enamel, rubber.
- **Enclosure artwork (UV wrap)**: the enclosure body and lid carry a planar
  UV map over the top face, shared by the CPU preview and Cycles. An imported
  PNG is fitted to the face (Cover crops to fill, Contain shows the whole
  image, Stretch distorts to the face), rotated in 90° steps, blended over the
  enclosure material by its alpha, and — when **Wrap sides** is on — its edge
  pixels bleed down the side walls so the art wraps around the box. Imported
  files are validated, copied to `~/PedalForge/artwork/` with a
  content-addressed name and referenced by the project JSON.
- **Standard component models** (real CAD, converted STEP → `.pfb` meshes in
  `assets/components/`, selectable per part in the inspector under
  **Hardware model** as a grid of blueprint line-art thumbnails — each model
  drawn in its best reading angle, with its name underneath; the line art is
  generated from the meshes by `pnpm art` / `scripts/gen-hardware-art.mjs`).
  Fast · Edit draws each model with its own top-view illustration and CAD
  footprint (wing knob, knurled and hex-nut footswitches, momentary cover,
  round/domed/square/raised/hex LED housings and each fader cap shape) instead
  of reusing one generic scaled sketch:
  - `grayhill-947705-017` — Grayhill 947705-017 knob for 94H rotary DIP switch (Ø9.4 × 5.3 mm, pointer wing grip) — Knob.
  - `nkk-mrk112-a` — NKK MRK knob (Ø19 × 13 mm knurled knob only, no rotary switch body) — Knob; the knob rotates with the part value.
  - `rotary-switch-knob` — Rotary switch wing knob (Ø27 × 23.5 mm base, pointer wing and top set-screw boss) — Knob; the knob rotates with the part value.
  - `mts-102-a2` — MTS-102-A2 mini toggle switch (bushing, hex nut, washer, lever) — Toggle; the lever (straightened from the CAD pose) tilts ±19.5° for off/on while the hex nut and bushing stay fixed.
  - `3pdt-led-footswitch` — 3PDT LED footswitch (body, threaded bushing, LED ring, fixed inner guide ring, metal plunger cap with an optional coloured top insert) — Footswitch; only the cap and plunger stab press 3 mm straight down while the inner guide ring and LED ring stay fixed.
  - `3pdt-footswitch` — 3PDT footswitch (conical collar, threaded bushing, plunger shaft and knurled metal cap with an optional coloured top insert) — Footswitch; the cap presses 3 mm straight down.
  - `3pdt-nut-footswitch` — 3PDT footswitch with a hex mounting nut and smooth plunger cap with an optional coloured top insert — Footswitch; the cap presses 3 mm straight down.
  - `momentary-footswitch` — Momentary footswitch cover assembly from the supplied pedal model (lower shell, inner cover plate and top cover pressing 3 mm) — Footswitch; Ø77 × 98 × 20.8 mm, selectable as **Momentary footswitch cover**.
  - `led-bezel-round-5mm` / `led-bezel-round-3mm` — round chamfered LED housings for 5 mm / 3 mm LEDs with an LED lens inside — LED; the metal bezel takes the hardware finish, the lens lights in the LED colour.
  - `led-bezel-domed-5mm` — taller domed 5 mm LED bezel — LED.
  - `led-bezel-square-5mm` / `led-bezel-square-3mm` — square rounded-corner LED housings (the square DSP-style bezel) for 5 mm / 3 mm LEDs — LED.
  - `led-bezel-hex-5mm` — hex-flange LED bezel with a raised round collar — LED.
  - `led-holder-plastic-5mm` — raised snap-in-style 5 mm LED holder with a wide base flange — LED.
  - `slidepot-60mm-*` — 60 mm B103 linear slide potentiometer with an **integral fader cap** (one Slider part, never a separate cap): `slidepot-60mm-alps` (ALPS fader knob, default), `slidepot-60mm-akai` (Akai APC40 cap, horizontal 19 mm width across the slot), `slidepot-60mm-grove` (Grove fader cap) and `slidepot-60mm-bouton` (Bouton fader cap, right-side up) — Slider. Each cap's modelled pointer groove is a separate pointer-colour mesh (default off-white, editable as **Pointer colour** in the inspector). The cap and lever travel 46 mm along the part value with the pot body fixed beneath a narrow routed faceplate slot (2.5 × 52 mm around the 1.1 mm lever stick, with clearance; default embed 2 mm, slot depth follows **Embed depth** and both scale with **Scale**). The 3D preview cuts the slot into the enclosure top, the Fast · Edit SVG draws the slot and travelling cap with its pointer line, and Cycles boolean-cuts the slot into the lid and exports the cap as a 101-frame filmstrip. The **Fader scale** control adds selectable tick/label styles beside the slot (single- or double-sided ticks, dual labels, centre detent band or ruler rails) shared by the Fast view, preview and Cycles export.
  Every component has a **mounting plane** at local Z = 0 (the model's panel
  contact plane: washer/nut seat for the toggle, knob base for the knobs, LED
  housing base for the LED part, LED ring base for the LED footswitch, hex nut
  seat / body top for the other footswitches).
  Hidden body parts extend below the panel inside the enclosure. Each part has
  an **Embed depth** property in millimetres (editable in the inspector,
  default 0, range −20…40): positive values sink the model deeper below the
  panel surface, negative values raise it. Use it to match a real panel
  thickness or expose more/less of the bushing.
- **Scene lights**: stored in `project.lights` in the id space shared with parts
  and labels, so they survive save/load, undo/redo, duplicate (`Ctrl+D`) and
  delete. Each light has a Blender-style kind (`Point`, `Sun`, `Spot`, `Area`),
  world position in mm (x across, y up from the pedal base, z toward the
  footswitch), yaw/pitch in degrees (yaw 0° looks along −Z, pitch 90° points
  straight down), sRGB colour, power (W for Point/Spot/Area, Strength for Sun),
  emitter size in mm, spot angle/blend and an enabled flag. The preview shader
  evaluates them analytically (inverse-square falloff, spot cone + blend,
  one-sided area emission, parallel sun); the Cycles bake adds matching Blender
  light objects and writes `lights` into the scene spec and `pedal.json`.
- **Studio HDRI**: Poly Haven `studio_small_08_1k.hdr` (CC0), bundled in
  `assets/env/`.
- **Fonts**: 13 curated built-in families (SIL OFL) cover the common pedal and
  print use cases without near-duplicate faces, bundled in `assets/fonts/` and
  shared by the preview overlay and the Cycles label text:
  - **Industrial condensed sans**: Barlow Condensed SemiBold
  - **Heavy impact display**: Anton
  - **Modern geometric sans**: Montserrat (Regular/Bold)
  - **Friendly rounded sans**: Fredoka (Regular/Bold)
  - **Elegant high-contrast serif**: Playfair Display (Regular/Bold)
  - **Classic old-style serif**: EB Garamond (Regular/Bold)
  - **Bold slab display**: Alfa Slab One
  - **Western vintage**: Rye
  - **Technical monospace**: Space Mono (Regular/Bold)
  - **Brush script signature**: Kaushan Script
  - **Retro rounded display**: Righteous
  - **Sci-fi geometric**: Orbitron (Regular/Bold)
  - **Industrial stencil**: Stardos Stencil (Regular/Bold)

  Custom fonts uploaded from the label inspector are copied into
  `~/PedalForge/fonts/` (content-addressed; override with
  `PEDAL_FORGE_FONT_DIR`), previewed through the browser's FontFace API, and
  loaded by Blender from the project's `font_path` during Cycles export.
  Labels store typography as `font_weight` (0 = automatic), `italic`,
  `underline`, `strikethrough`, `letter_spacing` (em), `line_height`,
  `text_align`, `text_transform`, plus optional `font_file`/`font_name` for a
  custom font; the preview metadata and Cycles scene spec carry the same
  fields so both stages match.

Default project: 1590B cream pedal with three teal knobs, brass hardware,
status LED, mode toggle, footswitch, side input/output jacks and printed labels
(`VELVET DRIVE`, `DRIVE`, `TONE`, `LEVEL`, `STATUS`, `MODE`).

## Layout

```
package.json, vite.config.ts, tsconfig.json, index.html
public/fonts/         bundled built-in label fonts for the overlay
src/
  main.tsx, App.tsx   interface entry and shell
  components/         menu bar, toolbar, build panel, wrap dock, inspector, stage, dialogs, status bar, UI primitives, icons
  state/store.ts      zustand store: project, selection, history, preview trigger, export job
  hooks/useKeyboard.ts
  lib/types.ts        contract with the Rust core
  lib/ipc.ts          Tauri commands + browser bridge transport
  lib/format.ts       colour, number and overlay helpers
  lib/commands.ts     command table shared by menu, toolbar, shortcuts and keyboard
  lib/hardwareArt.ts  generated blueprint line art for the hardware model picker
  styles/             design tokens, global primitives, application styles
scripts/              check.sh, run.sh, browser.sh, gen-hardware-art.mjs
src-tauri/
  Cargo.toml, tauri.conf.json, build.rs
  capabilities/default.json
  icons/              generated application icons
  src/
    main.rs           CLI flags + desktop entry
    lib.rs            Tauri commands, state, bake orchestration
    model.rs          project/part/enclosure/label data model + default pedal
    art.rs            imported PNG store/decode + shared UV placement transform
    components.rs     standard CAD component registry + `.pfb` mesh loader
    asset.rs          SVG/PNG asset import (SVG stays SVG, recolour + PNG rasterise for export)
    font.rs           custom label font store/validation + data URLs (TTF/OTF/WOFF/WOFF2)
    symbols.rs        built-in symbol library (SVG) for the Asset picker
    actions.rs        pure reducer (add/duplicate/delete/move/update/setComponent/preset) + pick
    preview.rs        raster preview + label metadata binary payload
    raster.rs         CPU z-buffer rasterizer for the low-cost preview
    cycles.rs         Cycles job runner, preflight, filmstrip assembly, JSON + ZIP export
    settings.rs       persisted preferences (~/PedalForge/settings.json)
    bin/devserver.rs  HTTP dev bridge for the browser preview
  tests/fixtures/default_project.json
blender/
  bake_pedal.py       Blender scene builder: hardware meshes, materials, cameras, renders
assets/
  fonts/              embedded built-in label fonts (display, sans, serif, slab, mono, script, retro, sci-fi, stencil)
  env/                studio HDRI
  components/         standard CAD component meshes (.pfb: per-corner position + smooth normal)
```
