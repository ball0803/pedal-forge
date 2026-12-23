<p align="center">
  <img src="docs/screenshots/banner.png" alt="Pedal Forge: open-source 3D guitar pedal designer and Blender Cycles exporter" width="100%" />
</p>

# Pedal Forge: Open-Source 3D Guitar Pedal Designer

**Design stompboxes in real-time 3D, then bake production-ready pedal UI asset bundles with Blender Cycles.**

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Tauri 2](https://img.shields.io/badge/Tauri-2.x-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev)
[![Rust](https://img.shields.io/badge/Rust-stable-CE422B?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![Blender 4.5+](https://img.shields.io/badge/Blender-4.5%2B-E87D0D?logo=blender&logoColor=white)](https://www.blender.org)
[![GitHub stars](https://img.shields.io/github/stars/ball0803/pedal-forge?style=social)](https://github.com/ball0803/pedal-forge)

Pedal Forge is a **free, open-source 3D guitar pedal designer** and pedal mockup studio for building realistic stompbox layouts and exporting production-ready assets. Lay out an enclosure, place real hardware, typeset faceplate labels, tune studio lighting, and bake the whole pedal with **Blender Cycles**: faceplate, labels, animated knob filmstrips, switch/LED sprites, layout JSON, an interactive `preview.html`, and a ZIP bundle ready for a plugin UI, web demo, product page, or design handoff.

It is a native desktop application built with **Tauri 2 + React 19 + TypeScript** and a **Rust** core. No browser is needed at runtime, and there is no Electron.

> **Open source, free to edit, credit required.** Pedal Forge is licensed under **GPL-3.0**: use it, modify it, and ship commercial projects with it; just keep the copyright/attribution notices and license derivative works under the same license. See [License](#license).

## Why Pedal Forge?

- **Real-time 3D pedal preview**: orbit an angled 3D view of the pedal, drag parts on the faceplate, and see labels, hardware, lights, and an enclosure backdrop update immediately.
- **Fast · Edit layout mode**: a lightweight SVG layout stage with optimistic local dragging for quick arrangement when you do not need a rasterized 3D frame.
- **Blender Cycles export**: one click bakes faceplates, label overlays, 101-frame knob and slider filmstrips, toggle/LED/footswitch sprites, a hero render, `pedal.json`, and a standalone interactive `preview.html`.
- **Hardware-accurate parts**: Hammond enclosure presets, real CAD component meshes (knobs, switches, LEDs, footswitches, jacks, 60 mm sliders), PBR materials and finishes, and adjustable dial/fader scales.
- **Designed for pedal builders and plugin developers**: make realistic guitar effects pedal mockups and UI assets without hand-authoring Blender scenes or Photoshop mockups.
- **Native and scriptable**: a Tauri 2 desktop app with a Rust headless CLI for raster tests, scene specs, and headless Blender bakes.

## Screenshots

| 3D preview & layer studio | Fast · Edit layout mode |
| --- | --- |
| ![Pedal Forge 3D guitar pedal preview showing a purple chorus pedal with the layers panel, wrap dock and enclosure inspector](docs/screenshots/app-3d-preview.png) | ![Pedal Forge Fast · Edit layout mode showing an SVG guitar pedal layout and label typography inspector](docs/screenshots/app-fast-edit.png) |
| **Label typography inspector** | **Start from a pedal template** |
| ![Pedal Forge label inspector editing guitar pedal typography, font weight, alignment, colour and custom font import](docs/screenshots/app-label-inspector.png) | ![Pedal Forge new project picker with 1590B, 125B and 1590BB guitar pedal templates](docs/screenshots/template-picker.png) |

## Export example

A fresh **Export with Cycles** run produces a complete, self-contained pedal asset bundle. Below are the Cycles product render (`pedal-hero.png`) and the standalone interactive `preview.html` from the **Triangle 3-Knob** project (1590B, VOLUME / TONE / GAIN, cream powder-coat enclosure, brass hardware, blue studio backdrop):

<p align="center">
  <img src="docs/screenshots/cycles-pedal-hero.png" alt="Blender Cycles product render of a cream DRIVE guitar pedal with VOLUME, TONE and GAIN dials on a blue studio backdrop, exported from Pedal Forge" width="80%" />
</p>

<p align="center">
  <img src="docs/screenshots/export-preview.png" alt="Pedal Forge exported interactive preview.html showing the Triangle 3-Knob DRIVE pedal with VOLUME, TONE and GAIN knobs and an inspector rail" width="85%" />
</p>

**What the export contains:** `faceplate.png`, optional `labels.png` and `background.png`, 101-frame knob/slider filmstrips, toggle/LED/footswitch state sprites, `assets/<id>.png`, `pedal-hero.png`, `preview.html`, `pedal.json`, and the complete `<project>-assets.zip`. See [Export assets](#export-assets) for every file and option.

## Features

### Real-time 3D preview stage

The app opens in the **angled 3D view** (elevation 72°, looking from the footswitch side) so knob, switch, and cap heights read in 3D. The built-in CPU triangle rasterizer (`raster.rs`) uses a z-buffer, smooth normals, an analytic studio shader, and PBR-ish metals; typically 20–30 ms per frame at 512×375. Previews render at 512×375 while editing and upgrade to 1024×750 when the project is idle, always in the 1024:750 logical frame.

- **Drag to move** parts on the faceplate; drag the background to orbit (yaw and elevation, −90°–90°); **Reset view** returns to the default angled view.
- **Blender-style axis gizmo** in the stage corner: click **Z+** for the top view, **Z−** for the bottom, and **X± / Y±** for side and front/back views. The active axis is highlighted; clicking it again flips to the opposite view.
- **Ortho / perspective**: toggle the angled view between orthographic (default) and perspective (vertical FOV 30°) with **Ortho** or **View → Orthographic preview**. Picking, dragging, labels, light gizmos, and the selection ring follow the active projection.
- **Fast · Edit** is a cheap client-side SVG layout with optimistic local dragging. It skips the CPU rasterizer while editing, commits one move on pointer up, and offers a **Preview 3D** button for an on-demand 3D frame. Drag-to-move works in both modes; labels are reprojected and occlusion-tested for every orbit angle.
- **Preview transport**: the Rust core returns the preview as one binary payload (`[u32 LE meta length][meta JSON][RGBA pixels]`) over Tauri IPC, so pixel buffers never pass through JSON.

### Smart snapping, guides and grid ruler

While dragging a part, its centre and edges snap to other parts' centres and edges (and to the enclosure centre line). Equal gaps snap between neighbours or match a gap already used by two parts in the same row or column. Diagonal drags lock onto 45° rays from another part, and crossing guides from two different parts (alignment lines and 45° rays) snap to their intersection point. Magenta guides show the aligned line, equal-spacing dimensions in millimetres, and the snapped angle.

Hold **Shift** to lock the drag to the horizontal or vertical axis, hold **Alt** to bypass snapping, or press **S** / click **Snap** to toggle smart snapping. **View → Grid ruler** (or **G** / the **Grid** stage button) overlays an adaptive millimetre grid on the enclosure top face with X and Y rulers along the preview borders; it works in both 3D preview and Fast · Edit and is view-only state that never enters undo history.

### Layers, groups and multi-selection

- **Add-part palette**: Knob, Toggle, LED, Footswitch, Slider, 1/4" jack, Label, Asset, and **Light**.
- **Layers dock**: an art-app-style collapsible tree rooted at the undeletable **Enclosure** row, with groups (default Parts, Labels and Scene lights groups plus custom folders), drag-and-drop reordering and nesting, inline rename (double-click or F2), per-layer/per-group visibility (eye), lock, colour tags, duplicate, delete/ungroup, and a right-click context menu.
- **Folders** are selectable and have their own inspector for name, visibility, lock, colour tag, and deletion; deleting a folder removes everything inside it.
- **Selection**: click selects one layer; **Shift-click** selects a range; **Ctrl/Cmd-click** toggles layers for multi-selection (the inspector lists the selection); **Alt-click** selects the exact layer inside a part group. New parts, labels, and lights land at the top of the matching group; duplicates insert above their source.
- Hidden layers are skipped by previews, picking, and Cycles exports. Locked layers stay selectable in the panel but cannot be picked, moved, edited, or deleted until unlocked (the inspector shows an unlock banner). Label stacking follows layer order (top row renders in front).
- **Undo/redo** covers edits, and the layer dock scrolls to the selected layer.

### Hardware library and component models

Pedal Forge includes a library of realistic guitar pedal parts with per-part sizing, placement, rotation, colour, and material controls.

- **Knobs**: Ø10–28 mm with fluted (22-flute), diamond-knurl, or smooth bodies, two-tone cap and pointer bar. The pointer bar sits on a slightly lifted cap (no body intersection) and has a **Pointer size** control (30–250%).
- **Knob indicators**: **None**, **Henson** dot, **Asato** bar, or **Forge** arrow; drawn on the knob top, rotating with the value in the filmstrip and scaling with the knob.
- **Dial scales**: every knob has an eight-style **Dial scale** selector (Classic ticks + MIN/MAX, numbered 0–N ring, dot ring, full-circle numbered ring, double ring with spokes, block ring, rim ring with inner ticks, and top arc). **Steps** (2–20), **Scale size** (70–150%), and **Scale labels** are adjustable; scales scale with knob radius, rotate with the part, and use the indicator colour (or an independent **Scale colour** override). Dial scales render in Fast · Edit, the CPU preview, and Cycles faceplates.
- **Sliders**: 60 mm B103 linear slide potentiometers with integral fader caps (**ALPS**, **Akai APC40**, **Grove**, **Bouton**). Caps and levers travel 46 mm along the part value; the body sits beneath a routed faceplate slot (2.5 × 52 mm around the 1.1 mm lever stick, default embed 2 mm). The 3D preview cuts the slot into the enclosure top, Fast · Edit draws the slot and travelling cap, and Cycles boolean-cuts the slot into the lid.
- **Fader scales**: None, right ticks, both sides, dual labels, detent band, or ruler with rails, with adjustable **Steps** (2–20), **Scale size** (70–150%), and **Scale labels**. Ticks sit outside the fader cap across 46 mm travel; numeric labels count from 0 at the bottom to Steps at the top; the detent style highlights the centre position.
- **LED**: bezel ring + domed lens, emissive when lit. The inspector includes quick LED colour presets (**Red, Orange, Amber, Yellow, Green, Cyan, Blue, Violet, Pink, White**) that apply the lit colour, matching dark off colour, and clear any active gradient.
- **Mini toggle** (Taiway/NKK class): circular washer, round nut, short cylindrical collar, and a slim ball-tip lever tilting ±19.5° (Asato style); Henson style adds a slim brass trim ring. The built-in toggle uses the hardware finish for the whole switch, and the MTS-102-A2 CAD bushing bore is plugged below the rim so faceplate colour never shows around the lever.
- **3PDT footswitch**: trim ring (Ø27.8 mm), hex nut, collar, lip, and a metal Ø14.5 mm cap with 3 mm press travel; the cap drops straight down without shrinking. Only the circular insert on top of the cap takes the cap colour (can be switched off for a pure hardware-finish cap). Footswitch scale is adjustable (50–200%).
- **1/4" panel jacks**: flush-mounted style with panel washer (Ø12.4 mm), hex nut (Ø11.4 mm), short chamfered bezel collar (protrudes 3.35 mm, Ø9.2 mm), and a deep recessed dark bore (Ø6.5 mm) on the left/right side walls (or any-side mode). No long threaded barrel protrudes.
- **Asset part**: **Choose a symbol** opens a built-in library of 16 clean symbols (`+` / `−`, `IN` / `OUT`, arrows, input/output jack icons, power, 9V, ground, battery, diode, waveform) grouped by category, plus **Import SVG / PNG from file…**. SVGs stay embedded as SVG data URLs so they remain crisp at any size; a **Colour** picker recolours them live across Fast · Edit, preview overlays, and Cycles exports. Assets have position, **Height** (2–40 mm, width follows aspect), and **Rotation** controls and are baked into the faceplate and hero renders. Exports include `assets/<id>.png` and an `asset` entry in `pedal.json`.
- **Surfaces**: body, pointer, cap-top, and ring colours are PBR materials with **Metallic** and **Roughness** sliders and presets: Gold, Brass, Nickel, Chrome, Copper, Satin aluminium, Black oxide, Black plastic, Ivory paint, Enamel teal, and Anodized red.
- **Finishes**: aged brass, nickel/chrome, black oxide. Enclosure materials: powder coat, brushed aluminium, raw dark steel, cream, gloss enamel, rubber.
- **Component sizing**: CAD components and the footswitch have a 50–200% **Scale** control plus per-part **Reset size** / **Reset all sizes**. Every part has an **Embed depth** property in millimetres (−20…40; positive sinks the model deeper below the panel) so you can match panel thickness or expose more/less bushing.
- **Mounting planes**: every component has a mounting plane at local Z = 0 (panel contact plane), with hidden body parts extending below the panel inside the enclosure.

<p align="center">
  <img src="docs/screenshots/asset-library.png" alt="Pedal Forge built-in guitar pedal symbol library for faceplate icons with custom SVG and PNG import" width="78%" />
</p>

<details>
<summary><strong>Standard CAD component models</strong> (converted STEP → .pfb meshes in <code>assets/components/</code>)</summary>

Select a model per part in the inspector under **Hardware model** as a grid of blueprint line-art thumbnails generated from the meshes by `pnpm art` / `scripts/gen-hardware-art.mjs`. Fast · Edit draws each model with its own top-view illustration and CAD footprint instead of reusing one generic sketch.

- `grayhill-947705-017`: Grayhill 947705-017 knob for 94H rotary DIP switch (Ø9.4 × 5.3 mm, pointer wing grip). Knob.
- `nkk-mrk112-a`: NKK MRK knob (Ø19 × 13 mm knurled knob only, no rotary switch body). Knob; rotates with the part value.
- `rotary-switch-knob`: Rotary switch wing knob (Ø27 × 23.5 mm base, pointer wing and top set-screw boss). Knob; rotates with the part value.
- `mts-102-a2`: MTS-102-A2 mini toggle switch (bushing, hex nut, washer, lever). Toggle; lever tilts ±19.5° for off/on while the nut and bushing stay fixed.
- `3pdt-led-footswitch`: 3PDT LED footswitch (body, threaded bushing, LED ring, fixed inner guide ring, metal plunger cap with optional coloured top insert). Footswitch; only the cap and plunger press 3 mm straight down.
- `3pdt-footswitch`: 3PDT footswitch (conical collar, threaded bushing, plunger shaft, knurled metal cap with optional coloured top insert). Footswitch; cap presses 3 mm straight down.
- `3pdt-nut-footswitch`: 3PDT footswitch with hex mounting nut and smooth plunger cap with optional coloured top insert. Footswitch; cap presses 3 mm straight down.
- `momentary-footswitch`: Momentary footswitch cover assembly (lower shell, inner cover plate, top cover pressing 3 mm). Footswitch; Ø77 × 98 × 20.8 mm, selectable as **Momentary footswitch cover**.
- `led-bezel-round-5mm` / `led-bezel-round-3mm`: Round chamfered LED housings for 5 mm / 3 mm LEDs with an LED lens inside. LED; metal bezel takes the hardware finish, lens lights in the LED colour.
- `led-bezel-domed-5mm`: Taller domed 5 mm LED bezel. LED.
- `led-bezel-square-5mm` / `led-bezel-square-3mm`: Square rounded-corner LED housings (square DSP-style bezel) for 5 mm / 3 mm LEDs. LED.
- `led-bezel-hex-5mm`: Hex-flange LED bezel with raised round collar. LED.
- `led-holder-plastic-5mm`: Raised snap-in-style 5 mm LED holder with wide base flange. LED.
- `slidepot-60mm-alps` / `slidepot-60mm-akai` / `slidepot-60mm-grove` / `slidepot-60mm-bouton`: 60 mm B103 linear slide potentiometers with integral fader caps. Slider; each cap's modelled pointer groove is a separate pointer-colour mesh (default off-white, editable as **Pointer colour**).

</details>

### Label typography and custom fonts

Select any label to edit multiline text and full typography in a compact design-tool layout:

- **Font picker**: a collapsed **Font** dropdown expands into a searchable preview list where every face renders its own `AaBbCc…` sample with metadata.
- **13 curated built-in families**: Barlow Condensed SemiBold, Anton, Montserrat (Regular/Bold), Fredoka (Regular/Bold), Playfair Display (Regular/Bold), EB Garamond (Regular/Bold), Alfa Slab One, Rye, Space Mono (Regular/Bold), Kaushan Script, Righteous, Orbitron (Regular/Bold), and Stardos Stencil (Regular/Bold), covering industrial condensed sans, heavy impact display, modern geometric sans, friendly rounded sans, elegant high-contrast serif, classic old-style serif, bold slab display, western vintage, technical monospace, brush script signature, retro rounded display, sci-fi geometric, and industrial stencil.
- **Typography controls**: **Weight** (Auto plus 100–900), **Size**, **Line height**, **Letter spacing** (em), **Bold / Italic / Underline / Strikethrough**, icon **Alignment** buttons (Left / Center / Right anchored at the label point), **Case** (Normal / UPPERCASE / lowercase / Capitalize), rotation, position, and a **Fill** section with solid or gradient ink.
- **Custom fonts**: **Upload font…** imports TTF, OTF, WOFF, or WOFF2 into the managed `~/PedalForge/fonts/` store, loads it into the live overlay through the FontFace API, shows it at the top of the font list with its own sample, and passes its path to the Cycles export. **Replace font…** and **Remove custom font** switch back to a built-in face.
- All label typography survives save/load, undo/redo, duplicate, and export.

### Enclosures, materials, artwork wrap and background

- **Enclosure presets (Hammond, mm)**: 1590B `60.5 × 112 × 31`, 125B `66 × 121 × 36`, 1590A `38.5 × 92.5 × 31`, 1590BB `94 × 119 × 34`, and 1590B landscape `112 × 60.5 × 31`. Dimensions are editable, and `corner-lid-screws` can be toggled.
- **Enclosure artwork (UV wrap)**: import a PNG, preview it on a transparency checkerboard, replace or remove it, and choose fit (Cover, Contain, Stretch), rotation (0°/90°/180°/270° clockwise), and whether edge pixels **wrap sides** down the walls. The enclosure body and lid share a planar UV map over the top face, shared by the CPU preview and Cycles; artwork is blended by alpha, validated, copied to `~/PedalForge/artwork/` with a content-addressed name, and referenced from the project JSON.
- **Background layer and studio floor**: a fixed layer pinned below the Enclosure tree as a sibling root. It can be selected, hidden, and locked but never removed. Edit the photo-studio backdrop with a single paint: solid colour, linear/radial gradient (editable stops, gradient presets, 90° rotate), or imported PNG/texture (Cover/Contain/Stretch fit plus quick colour presets). The same paint fills the backdrop and the studio floor. A **Studio floor** switch adds a soft radial floor pool beneath the pedal, and **Cast shadow** controls shadow strength in the live 3D preview and the Cycles `pedal-hero.png` export.
- **Scene lights (Blender-style)**: add a **Light** from the palette and edit it like a Blender light object: **Type** (Point, Sun, Spot, Area), on/off, colour, **Power** (W) or **Strength** (Sun), **Radius / Size**, **Spot angle / Spot blend**, world **Position** (X, Y, Z in mm), and **Yaw / Pitch** aiming. Gizmos draw on the stage in 3D and Fast views; drag the gizmo to move the light over the floor plane or drag its aim handle to rotate yaw/pitch. Scene lights are additive to the studio rig, affect the live CPU preview, and become real Blender lights in every Cycles export.

### New project templates

Start from an empty enclosure or one of twelve built-in pedal layouts: **Blank · 1590B**, **Mini 1-Knob** (1590A), **Vertical 2-Knob** (125B), **Triangle 3-Knob** (1590B, the classic overdrive/distortion/fuzz layout), **Top-Jack 3-Knob** (125B), **5-Knob 2×3 Grid** (125B), **4-Knob 2×2 Grid** (1590B), **Top-Jack 4-Knob Row** (1590B), **5-Knob Row** (1590BB), **6-Knob 3×2 Grid** (125B), **6-Band Sliders** (1590BB), and **Vertical 3-Knob** (125B). Every template is fully editable.

### Interface overview

- **Menu bar**: File (new, open, save, export, open exports folder, preferences), Edit (undo/redo, duplicate, delete, deselect), View (fast/3D, projection, zoom, fit, grid ruler, snap), Help (shortcuts, about).
- **Toolbar**: project name, enclosure summary, view switch, undo/redo, save, and the primary **Export with Cycles** action.
- **Installer/asset panels**: Add-part palette, Layers dock, Wrap dock (artwork import/preview/fit/rotation/wrap sides), and context-sensitive **Inspector** for the selected part, label, scene light, folder, or enclosure.
- **Inspector**: precise number fields (commit on Enter/blur, arrows step, Escape reverts), sliders, colour pickers (solid or linear/radial gradient), and switches. Colour pickers for enclosure, part colours, and labels accept gradient paint; scene light colour stays solid-only.
- **Status bar**: contextual shortcut hints, status message, preview time, part/label counts, Blender status, and export folder shortcut.
- **Export dialog**: Blender preflight; destination path with **Choose folder…** and **Use default**; **render projection** (Perspective / Orthographic, persisted in Preferences); **hero render orientation** (draggable outline preview plus Yaw/Pitch, **Reset**, **Use current view**); **export image size** presets (600×450, 1200×900, 2400×1800, 3600×2700 → 0.5×/1×/2×/3× for every PNG) plus custom width/height (256–4096; assets scale by width ÷ 1200); **render quality** (Draft / Standard / High Cycles samples for every PNG pass); live progress log; cancel; result file list with sizes; copy log on failure; and for a finished export, **Open preview** (opens `preview.html`) beside **Open export folder**. Render options persist in `settings.json`.

### Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Nudge selection | Arrow keys (**Shift** = 2 mm) |
| Delete / deselect / undo / redo | `Delete` / `Esc` / `Ctrl+Z` / `Ctrl+Shift+Z` |
| Duplicate part | `Ctrl+D` |
| Quick-add popup at pointer | `Ctrl+A` |
| Switch Fast · Edit ↔ 3D Preview | `Tab` (`2` / `3` / `V` also switch views; `3` = Fast · Edit) |
| Reset 3D view | `Ctrl+R` |
| Grid ruler / smart snapping | `G` / `S` |
| Fit / zoom | `0` / `Ctrl+=` and `Ctrl+-` |
| New / open / save / export | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+E` |
| Show shortcuts | `Ctrl+/` |
| During drag | **Shift** locks horizontal/vertical; **Alt** bypasses snapping |

Text and number fields keep their own editing keys while focused.

## Quick start

### Requirements

- **Rust toolchain** (`cargo`); install from [rustup.rs](https://rustup.rs).
- **Node 20+** and **pnpm** (`npm install -g pnpm`).
- **Linux desktop libraries** for Tauri: `webkit2gtk-4.1` and `gtk+-3.0` (on macOS/Windows, use the standard [Tauri 2 prerequisites](https://tauri.app/start/prerequisites/)).
- **Blender 4.5+** for the Cycles export engine. The app finds it at the path set in **File → Preferences**, `PEDAL_FORGE_BLENDER`, `~/.local/opt/blender-4.5.9-linux-x64/blender`, `/usr/bin/blender`, `/usr/local/bin/blender`, or on `PATH`. Blender is launched with `--background --factory-startup`, so you never interact with its UI. A GPU is used when available.

### Clone and run

```bash
git clone https://github.com/ball0803/pedal-forge.git
cd pedal-forge
pnpm install
pnpm run            # launch the Pedal Forge desktop application (Tauri dev)
pnpm build          # type-check + bundle the interface
pnpm check          # Rust build + tests, TypeScript typecheck + tests + build
pnpm browser        # browser preview through the Rust dev bridge (not the product)
```

`pnpm check` is the full verification gate: Rust core build and tests, TypeScript typecheck, Vitest tests, and the Vite production build. `pnpm check --fast` skips the slow Rust tests.

### Browser preview (development only)

`pnpm browser` serves the interface on `http://localhost:1430` and talks to the Rust dev bridge (`src-tauri/src/bin/devserver.rs`) on port 1433 through Vite's `/api` proxy. Layout, preview, and every edit behave as they do in the desktop application; the Cycles export, preferences, and native file dialogs are desktop-only and say so in the interface. This browser preview is a development shortcut, not the product.

### Headless core CLI

The desktop binary also exposes scriptable entry points:

```bash
cargo run --manifest-path src-tauri/Cargo.toml -- --top                  # start in the top-down 3D view (default: angled 3D view)
cargo run --manifest-path src-tauri/Cargo.toml -- --spec-out spec.json    # dump the Cycles scene spec
cargo run --manifest-path src-tauri/Cargo.toml -- --blender-bake OUTDIR   # headless export of the default pedal
cargo run --manifest-path src-tauri/Cargo.toml -- --raster-test out.png [--3d]  # raster preview of the default pedal
```

Add `--demo-components` to `--spec-out`, `--blender-bake`, or `--raster-test` to swap the default pedal to CAD components for testing. Exported renders default to orthographic projection; pass `--perspective` to the headless CLI to render them in perspective instead.

### User data

User data lives under `~/PedalForge/`: `settings.json` (Blender path, export folder, render projection), `exports/<project-slug>/`, `artwork/` (imported enclosure artwork), and `fonts/` (uploaded custom fonts; override the store with `PEDAL_FORGE_FONT_DIR`).

## Export assets

Given a project named `velvet-drive`, the bundle under `~/PedalForge/exports/velvet-drive/` (or the folder chosen in the Export dialog or Preferences) contains:

| Asset | Description |
| --- | --- |
| `faceplate.png` | 2048×1500 at 1× (scaled by the export image size factor), transparent RGBA faceplate in the angled view with enclosure, jacks, assets, and knob scale marks; labels and dynamic parts hidden (labels are a separate overlay; dynamic parts are drawn on top as sprites). |
| `labels.png` | Optional transparent RGBA overlay (same size and canonical camera as the faceplate, present when the project has visible labels) containing only rendered label text, underline/strikethrough bars, and label ink. |
| `sprites/<knob>.png` | Vertical 101-frame filmstrip of the knob (0°–270° sweep), rendered from the same angled camera and windowed around the knob's projected position. |
| `sprites/<part>-off.png` / `sprites/<part>-on.png` | Toggle, LED, and footswitch states, same angled camera windowed around each part. |
| `sprites/<slider>.png` | Vertical 101-frame filmstrip of a slider's cap travelling along its faceplate groove (0–100% value), same angled camera. |
| `background.png` | Optional studio backdrop and floor plate rendered without the pedal from the faceplate's canonical camera and size (only when **Include background** is enabled and the Background layer is visible). |
| `pedal-hero.png` | Full render from the same angled camera by default (1200×900), configurable in the Export dialog for pixel size, orientation, and quality; the other PNGs scale with its width (width ÷ 1200). Both hero and faceplate include wrapped enclosure artwork when present. |
| `preview.html` | Standalone interactive plugin-style preview of the exported bundle; open it in any browser straight from the export folder, no server or build step. It stacks `background.png`, `faceplate.png`, `labels.png`, part sprites, and knob/slider filmstrips on the 1024×750 logical canvas, with draggable knobs and sliders (wheel to adjust, Shift for fine control, double-click to reset, arrow keys when focused), clickable toggle/LED/footswitch states, an opt-in **Hover outline** toggle and **Outline all** overlay (both off by default), an inspector rail with live values per component, per-control and **Reset all** defaults, and export metadata in the footer. Images use relative paths, so keep `preview.html` alongside the rest of the bundle. |
| `pedal.json` | Layout with projected canvas coordinates (1024×750 logical), frame sizes, defaults, and the `projection` used; sprite `x`/`y` is the projected part centre and `frame` is the logical square window size; each interactive part carries a projected `hit` rect (`x`/`y`/`w`/`h`) used for the preview's hover outlines and click/drag targets. |
| `assets/<id>.png` | Rasterized PNG of each Asset part (SVG assets are rasterized with the chosen colour); also recorded in `pedal.json`. |
| `<project>-assets.zip` | Everything above, zipped. |

All exported renders use the same angled front-elevated camera as the app preview (yaw 0°, pitch 72°) in the projection selected under **Render projection** in the Export dialog or Preferences: **Orthographic** (default, parallel projection) or **Perspective** (vertical FOV 30°). The live 3D preview also defaults to orthographic; toggle it with **Ortho** or **View → Orthographic preview**. The faceplate, every knob filmstrip frame, and every state sprite use the same camera and projection, so sprites composite seamlessly onto the angled faceplate. Every pass keeps the rest of the scene present for lighting, shadows, and reflections (only the requested objects are visible to the camera), so metallic parts pick up the enclosure and nearby hardware just like the hero render while each sprite stays transparent around the part.

The **hero render** (`pedal-hero.png`) can use its own orientation (drag the tiny outline preview to orbit or type Yaw/Pitch, with **Reset** and **Use current view**), pixel size, and Cycles quality preset. The **Include background** switch renders the studio backdrop and floor as a separate `background.png` asset and into the hero image; the faceplate, sprites, and filmstrips always stay transparent so they can be composited over the background. The Background layer eye toggle still hides the backdrop everywhere when off; turning the include switch off also makes the hero transparent and omits `background.png`. The **export image size** also scales the faceplate, sprites, and filmstrips by the same factor (width ÷ 1200); those assets keep the canonical angled camera and use the selected quality's sample counts.

The export is staged in a temporary folder and swapped into place only when it finishes, so a cancelled or failed bake never replaces the previous bundle.

<p align="center">
  <img src="docs/screenshots/cycles-faceplate.png" alt="Blender Cycles rendered transparent faceplate asset for a guitar pedal" width="70%" />
</p>

## Hardware and dimensions

- **Enclosure presets (Hammond, mm)**: 1590B `60.5 × 112 × 31`, 125B `66 × 121 × 36`, 1590A `38.5 × 92.5 × 31`, 1590BB `94 × 119 × 34`, 1590B landscape `112 × 60.5 × 31`.
- **1/4" panel jack**: flush-mounted style: panel washer (Ø12.4 mm), hex nut (Ø11.4 mm), short chamfered bezel collar (protrudes 3.35 mm, Ø9.2 mm) with a deep recessed dark bore (Ø6.5 mm, opening outward) on side walls; no long threaded barrel protrudes.
- **Footswitch cap colour**: the cap body uses the hardware finish; only the circular insert on top takes the part's cap colour. **Colour cap top** can be switched off for a pure hardware-finish cap. Footswitch scale is adjustable (50–200%).
- **Mini toggle**: circular washer, round nut, short cylindrical collar, and a slim ball-tip lever tilting ±19.5°; Henson style adds a slim brass trim ring. The MTS-102-A2 CAD bushing bore is plugged below the rim in dark metal. No floating dress ring or bushing wrap.
- **3PDT footswitch**: trim ring (Ø27.8 mm), hex nut, collar, lip, and a metal Ø14.5 mm cap with 3 mm press travel; the cap drops straight down without shrinking.
- **Standard component models**: real CAD converted STEP → `.pfb` meshes in `assets/components/`, selectable per part under **Hardware model** as blueprint line-art thumbnails generated by `pnpm art` (`scripts/gen-hardware-art.mjs`). See the expandable list in [Hardware library and component models](#hardware-library-and-component-models).
- **Asset part**: built-in symbol library plus custom SVG/PNG import; position, **Height** (2–40 mm), **Rotation**, and live recolour; assets are baked into faceplate and hero renders.
- **LED**: bezel ring + domed lens, emissive when lit; quick colour presets in the inspector.
- **Scene lights**: stored in `project.lights` in the id space shared with parts and labels, so they survive save/load, undo/redo, duplicate (`Ctrl+D`), and delete. Each light has a Blender-style kind (`Point`, `Sun`, `Spot`, `Area`), world position in mm (x across, y up from pedal base, z toward footswitch), yaw/pitch in degrees (yaw 0° looks along −Z, pitch 90° points straight down), sRGB colour, power (W for Point/Spot/Area, Strength for Sun), emitter size in mm, spot angle/blend, and an enabled flag. The preview shader evaluates them analytically (inverse-square falloff, spot cone + blend, one-sided area emission, parallel sun); the Cycles bake adds matching Blender light objects and writes `lights` into the scene spec and `pedal.json`.
- **Studio HDRI**: Poly Haven `studio_small_08_1k.hdr` (CC0), bundled in `assets/env/`.
- **Fonts**: 13 curated built-in families (SIL OFL) bundled in `assets/fonts/` and shared by the preview overlay and Cycles label text.

Default/starter content: the **Triangle 3-Knob** template is a 1590B cream pedal with three knobs, brass hardware, status LED, mode toggle, footswitch, side input/output jacks, and printed labels. The app opens with the template picker so you can choose a blank enclosure or another starting layout.

## Architecture

| Layer | Purpose | Tech |
| --- | --- | --- |
| **Interface** | Menus, toolbar, add-part palette, layers panel, wrap dock, inspector, stage, export dialog, status bar | React 19 + TypeScript + Zustand, bundled by Vite (`src/`) |
| **Core** | Project model, action reducer, picking, settings, preview metadata | Rust library (`src-tauri/src/`) |
| **Preview** | Instant feedback while editing: angled 3D preview by default (front-elevated reference angle, orbitable, Blender-style axis gizmo snapping to top/bottom/left/right/front/back views) and a **Fast · Edit** client-side SVG layout that skips the CPU rasterizer while editing | Built-in CPU triangle rasterizer (`raster.rs`): z-buffer, smooth normals, analytic studio shader, PBR-ish metals, ~20–30 ms/frame at 512×375; Fast · Edit uses cheap SVG primitives and calls the rasterizer only for its manual preview |
| **Export** | Final faceplate, label overlay, knob/slider filmstrips, toggle/LED/footswitch sprites, background, hero render, `preview.html`, `pedal.json`, ZIP | **Blender Cycles** (GPU path tracing, OptiX/CUDA, fallback CPU), driven automatically and headless by the app (`blender/bake_pedal.py`, `cycles.rs`); interactive `preview.html` generated by `preview_html.rs` |

The preview is deliberately low cost and never path traced. Path tracing runs only when you start an export.

The Rust core owns every mutation: the interface sends typed actions (`addPart`, `movePart`, `updatePart`, `updateLabel`, `setEnclosure`, …) to the `apply_action` command and renders the returned project. Clamping, add-part defaults, preset geometry, and validation therefore live in one place (`src-tauri/src/actions.rs`). The interface only maps pointer positions to normalized preview coordinates and draws read-only overlays (selection ring, labels). The preview is transferred as a single binary payload (`[u32 LE meta length][meta JSON][RGBA pixels]`) over Tauri IPC, so no pixel buffers pass through JSON.

## Project layout

```text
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
    templates.rs      built-in pedal layout templates
    art.rs            imported PNG store/decode + shared UV placement transform
    components.rs     standard CAD component registry + `.pfb` mesh loader
    asset.rs          SVG/PNG asset import (SVG stays SVG, recolour + PNG rasterise for export)
    font.rs           custom label font store/validation + data URLs (TTF/OTF/WOFF/WOFF2)
    symbols.rs        built-in symbol library (SVG) for the Asset picker
    actions.rs        pure reducer (add/duplicate/delete/move/update/setComponent/preset) + pick
    preview.rs        raster preview + label metadata binary payload
    raster.rs         CPU z-buffer rasterizer for the low-cost preview
    cycles.rs         Cycles job runner, preflight, filmstrip assembly, JSON + ZIP export
    preview_html.rs   standalone interactive preview.html generator
    settings.rs       persisted preferences (~/PedalForge/settings.json)
    bin/devserver.rs  HTTP dev bridge for the browser preview
  tests/fixtures/default_project.json
blender/
  bake_pedal.py       Blender scene builder: hardware meshes, materials, cameras, renders
assets/
  fonts/              embedded built-in label fonts (display, sans, serif, slab, mono, script, retro, sci-fi, stencil)
  env/                studio HDRI
  components/         standard CAD component meshes (.pfb: per-corner position + smooth normal)
docs/screenshots/     README screenshots and product renders
```

## FAQ

**Is Pedal Forge free and open source?**
Yes. Pedal Forge is free software licensed under **GPL-3.0**. You can use, modify, and redistribute it, including for commercial projects, as long as you keep the copyright and license notices and license derivative works under the same license.

**What is Pedal Forge used for?**
It is used to design guitar effects pedals and stompboxes in 3D, create realistic pedal mockups, and export production-ready UI assets (faceplates, labels, animated knob/slider filmstrips, state sprites, a hero render, layout JSON, and an interactive preview) for plugin interfaces, websites, product listings, and design handoff.

**Do I need Blender installed?**
Only for exports and the Cycles path-traced renders. The live preview uses Pedal Forge's built-in CPU rasterizer and works without Blender. Install **Blender 4.5+** and point the app to it in **File → Preferences**, or let it auto-detect Blender on `PATH` / standard locations.

**Does Pedal Forge run in a web browser?**
The product is a native **Tauri 2 desktop application**. A browser preview (`pnpm browser`) exists for development and demonstrates layout, preview, and edits through the Rust dev bridge, but Cycles export, preferences, and native file dialogs are desktop-only.

**Can I export an interactive pedal preview for my website or plugin UI?**
Yes. Every export includes `preview.html`: a standalone interactive preview with draggable knobs and sliders, clickable toggles/LEDs/footswitches, an inspector rail, and relative image paths. Open it directly from the export folder with no server or build step.

**What guitar pedal enclosures are supported?**
Built-in Hammond presets include 1590B, 125B, 1590A, 1590BB, and 1590B landscape, with editable dimensions. Standard CAD models include knobs, mini toggles, 3PDT/3PDT-LED/3PDT-nut/momentary footswitches, LED bezels and holders, 60 mm slide potentiometers with several fader caps, and 1/4" panel jacks.

**Can I use my own fonts, logos, symbols, and artwork?**
Yes. Labels support uploaded TTF/OTF/WOFF/WOFF2 fonts, the Asset part supports custom SVG/PNG symbol import with live recolouring, and the enclosure supports imported PNG artwork with UV wrapping down the side walls.

**Does Pedal Forge generate audio, DSP, or VST plugins?**
No. Pedal Forge is a **guitar pedal designer and UI asset exporter**: it creates the visual and layout assets for pedal interfaces and product visuals, not audio processing or plugin binaries.

**Can I edit and redistribute Pedal Forge?**
Yes. Fork it, modify it, and share your changes. You must credit the original project (keep the copyright and license notices) and distribute derivative works under **GPL-3.0**.

**What license should I use for exported pedal artwork?**
The exported assets are your own project output; the GPL-3.0 license applies to Pedal Forge itself and its source code. You are responsible for ensuring your own imported fonts, artwork, and symbols are appropriately licensed.

## Contributing

Contributions are welcome: bug reports, new hardware models, template layouts, exports, and documentation fixes.

1. Fork the repository and create a feature branch.
2. Run `pnpm check` before opening a pull request (Rust build + tests, TypeScript typecheck + tests, and the Vite build must pass).
3. Keep changes focused and match existing patterns; the Rust core owns mutations and validation while the interface renders the returned project.
4. Add or update tests for behavior changes.
5. By contributing, you agree that your contributions are licensed under **GPL-3.0**.

Maintainer metadata for GitHub repository settings and Google SEO is in [`docs/github-metadata.md`](docs/github-metadata.md).

## Credits and attribution

- **Pedal Forge** by [ball0803](https://github.com/ball0803); source at [github.com/ball0803/pedal-forge](https://github.com/ball0803/pedal-forge).
- **Fonts**: 13 curated families (Barlow Condensed, Anton, Montserrat, Fredoka, Playfair Display, EB Garamond, Alfa Slab One, Rye, Space Mono, Kaushan Script, Righteous, Orbitron, Stardos Stencil) are used under the SIL Open Font License; see `assets/fonts/LICENSES.md`.
- **Studio HDRI**: Poly Haven `studio_small_08_1k.hdr` (CC0), bundled in `assets/env/`.
- **Hardware meshes**: standard CAD component models converted from STEP to `.pfb` meshes in `assets/components/`.
- **Blender Cycles**: export rendering is powered by [Blender](https://www.blender.org).

If you reuse or modify Pedal Forge, keep this attribution and the copyright/license notices intact.

## License

Pedal Forge is free and open-source software licensed under the **GNU General Public License v3.0 (GPL-3.0)**: see the [LICENSE](LICENSE) file for the full text.

You are free to use, study, modify, and distribute the software, including commercially, provided that you:

- **Give credit**: keep the original copyright, attribution, and license notices.
- **Share alike**: distribute derivative works under the same GPL-3.0 license.
- **Keep it open**: make corresponding source available as required by the license.

Copyright © 2026 [ball0803](https://github.com/ball0803).
