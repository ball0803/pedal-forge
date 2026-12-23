<p align="center">
  <img src="docs/screenshots/banner.png" alt="Pedal Forge: open-source 3D guitar pedal designer and Blender Cycles exporter" width="100%" />
</p>

# Pedal Forge

**Open-source 3D guitar pedal designer and Blender Cycles exporter.** Design stompboxes in real time 3D and bake production-ready UI asset bundles: faceplate, labels, knob/slider filmstrips, sprites, layout JSON, an interactive `preview.html`, and a ZIP.

<p align="center">
  <a href="https://ball0803.github.io/pedal-forge/demo/"><img src="https://img.shields.io/badge/%E2%96%B6%20OPEN%20LIVE%20DEMO-Interactive%20pedal%20preview-E2A64A?style=for-the-badge&labelColor=151922" alt="Open the live interactive Pedal Forge demo" height="48" /></a>
  &nbsp;
  <a href="https://github.com/ball0803/pedal-forge/releases/latest"><img src="https://img.shields.io/github/v/release/ball0803/pedal-forge?style=for-the-badge&label=Download&color=2ea44f" alt="Download Pedal Forge v1.0.0" height="48" /></a>
</p>

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Tauri 2](https://img.shields.io/badge/Tauri-2.x-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev)
[![Rust](https://img.shields.io/badge/Rust-stable-CE422B?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![Blender 4.5+](https://img.shields.io/badge/Blender-4.5%2B-E87D0D?logo=blender&logoColor=white)](https://www.blender.org)
[![GitHub stars](https://img.shields.io/github/stars/ball0803/pedal-forge?style=social)](https://github.com/ball0803/pedal-forge)

## Download & install (v1.0.0)

Grab the installer for your OS from **[GitHub Releases](https://github.com/ball0803/pedal-forge/releases/latest)** — no terminal, no dependencies, just download and run:

| Platform | Download | Install |
| --- | --- | --- |
| **Linux** | `.AppImage` | Portable: download, right-click → Properties → allow executing, then double-click. Or `chmod +x` and run. |
| **Linux** | `.deb` | Debian / Ubuntu: double-click to install, or `sudo dpkg -i <file>.deb` |
| **Linux** | `.rpm` | Fedora / RHEL: double-click to install, or `sudo dnf install ./<file>.rpm` |
| **Windows** | `-setup.exe` or `.msi` | Download and run the installer. |
| **macOS** | `.dmg` (Intel & Apple Silicon) | Open the DMG and drag Pedal Forge into Applications. |

**Only one optional extra:** Blender 4.5+ is needed for Cycles exports. The app, 3D preview, editing, saving and loading all work without it. Install Blender from [blender.org](https://www.blender.org/download/) or point to it in **File → Preferences**.

*Unsigned builds may trigger a first-launch warning:* on Windows click **More info → Run anyway**; on macOS right-click the app → **Open** (or run `xattr -cr "/Applications/Pedal Forge.app"`).

## Try the interactive demo

### [▶ Open the live interactive demo](https://ball0803.github.io/pedal-forge/demo/)

This is a real exported `preview.html`, not a mockup. Drag the knobs, scroll to adjust, double-click to reset, click the toggle/LED/footswitch, and open the Inspector rail on the right. The demo source is in [`docs/demo/`](docs/demo/). Project page: https://ball0803.github.io/pedal-forge/

[![Pedal Forge exported interactive preview.html showing the Triangle 3-Knob DRIVE pedal with VOLUME, TONE and GAIN knobs and an inspector rail](docs/screenshots/export-preview.png)](https://ball0803.github.io/pedal-forge/demo/)

## Screenshots

| 3D preview & layer studio | Fast · Edit layout mode |
| --- | --- |
| ![Pedal Forge 3D guitar pedal preview with the Triangle 3-Knob pedal, layers panel, wrap dock and enclosure inspector](docs/screenshots/app-3d-preview.png) | ![Pedal Forge Fast · Edit layout mode showing the Triangle 3-Knob pedal and label typography inspector](docs/screenshots/app-fast-edit.png) |
| **Label typography inspector** | **Start from a pedal template** |
| ![Pedal Forge label inspector editing the DRIVE label typography](docs/screenshots/app-label-inspector.png) | ![Pedal Forge new project picker with 1590B, 125B and 1590BB guitar pedal templates](docs/screenshots/template-picker.png) |

## Export example

Fresh Cycles export of the Triangle 3-Knob project (1590B, VOLUME / TONE / GAIN, cream powder coat, brass hardware, blue studio backdrop):

<p align="center">
  <img src="docs/screenshots/cycles-pedal-hero.png" alt="Blender Cycles product render of the Triangle 3-Knob DRIVE pedal with VOLUME, TONE and GAIN dials" width="75%" />
</p>

One export writes `faceplate.png`, `labels.png`, `background.png`, 101-frame knob/slider filmstrips, toggle/LED/footswitch sprites, `assets/*.png`, `pedal-hero.png`, `preview.html`, `pedal.json`, and the complete ZIP. See the [live demo](https://ball0803.github.io/pedal-forge/demo/) or [preview.html source](docs/demo/index.html).

## Features

- **Real-time 3D preview**: angled 3D stage with orbit, drag-to-move, Blender-style axis gizmo, orthographic/perspective toggle, and smart snapping with guides. **Fast · Edit** gives you a lightweight SVG layout mode.
- **Pedal hardware library**: Hammond 1590B / 125B / 1590A / 1590BB enclosures, knobs, toggles, LEDs, 3PDT footswitches, 1/4" jacks, 60 mm sliders, CAD component models, PBR materials and finishes, dial/fader scales, and an SVG/PNG asset library.
- **Layers & scene tools**: groups, folders, lock/hide, colour tags, multi-select, drag-and-drop ordering, Blender-style scene lights, and a studio backdrop/floor with cast shadow.
- **Typography**: 13 built-in fonts (SIL OFL) plus custom TTF/OTF/WOFF uploads, full weight/alignment/case/letter-spacing controls, solid or gradient fills.
- **Enclosure artwork**: PNG faceplate art with UV wrapping down the side walls; gradient or image studio background.
- **Blender Cycles export**: headless GPU path-traced bake with hero render orientation/size/quality, orthographic or perspective projection, progress log, and atomic output swap.
- **Native & scriptable**: Tauri 2 + React 19 + TypeScript interface with a Rust core and headless CLI (`--spec-out`, `--blender-bake`, `--raster-test`).

## Quick start

Requirements: Rust (`cargo`), Node 20+ with `pnpm`, Linux Tauri libraries (`webkit2gtk-4.1`, `gtk+-3.0`; see [Tauri prerequisites](https://tauri.app/start/prerequisites/) for other platforms), and **Blender 4.5+** for Cycles exports.

```bash
git clone git@github.com:ball0803/pedal-forge.git
cd pedal-forge
pnpm install
pnpm run         # launch the desktop application (Tauri dev)
pnpm check       # Rust build + tests, TypeScript typecheck + tests + build
pnpm browser     # browser preview through the Rust dev bridge (development only)
```

Headless CLI:

```bash
cargo run --manifest-path src-tauri/Cargo.toml -- --blender-bake OUTDIR   # headless export of the default pedal
cargo run --manifest-path src-tauri/Cargo.toml -- --spec-out spec.json    # dump the Cycles scene spec
cargo run --manifest-path src-tauri/Cargo.toml -- --raster-test out.png   # raster preview
```

User data lives in `~/PedalForge/` (`settings.json`, `exports/`, `artwork/`, `fonts/`). Blender is found automatically or set in **File → Preferences** / `PEDAL_FORGE_BLENDER`.

## Architecture

| Layer | Tech |
| --- | --- |
| Interface (`src/`) | React 19 + TypeScript + Zustand, Vite |
| Core (`src-tauri/src/`) | Rust: project model, actions, picking, rasterizer, Cycles orchestration, preview.html generator |
| Preview | CPU z-buffer triangle rasterizer with analytic studio shader and scene lights |
| Export (`blender/bake_pedal.py`) | Blender Cycles path tracing (GPU OptiX/CUDA, CPU fallback) |

The Rust core owns all mutations via typed actions; the interface renders the returned project. Previews travel as a binary `[u32 LE meta length][meta JSON][RGBA pixels]` over IPC.

## License & credits

Free and open-source under **GPL-3.0** — use, modify, and ship commercial projects, but **credit the original project and keep derivative works under GPL-3.0**. See [LICENSE](LICENSE).

- Built-in fonts are used under the SIL Open Font License (`assets/fonts/LICENSES.md`).
- Studio HDRI: Poly Haven `studio_small_08_1k.hdr` (CC0).
- Export rendering: [Blender](https://www.blender.org).

Maintainer SEO/repository metadata: [`docs/github-metadata.md`](docs/github-metadata.md). Contributions welcome; run `pnpm check` before opening a PR.

Copyright © 2026 [ball0803](https://github.com/ball0803).
