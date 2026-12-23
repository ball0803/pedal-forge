# GitHub Repository Metadata & SEO Checklist

Maintainer notes for maximizing discoverability on GitHub Search and Google. Copy these values into the repository settings at **https://github.com/ball0803/pedal-forge** (Settings → General, and the repo's **About** panel).

## About panel

### Description (recommended)

> Open-source 3D guitar pedal designer and Blender Cycles exporter. Design stompboxes in real time and bake faceplates, knob filmstrips, sprites and an interactive preview.

Short version (if a tighter snippet is preferred):

> Open-source 3D guitar pedal designer and Blender Cycles exporter for stompbox mockups, pedal UI assets and interactive previews.

### Website

Leave blank unless a project site is published (for example a GitHub Pages demo of `preview.html`).

### Topics

GitHub allows up to 20 topics. Use all 20 for maximum relevant surface area:

```text
guitar-pedals
guitar-effects
pedalboard
stompbox
pedal-design
guitar-pedal-designer
3d-design
blender
blender-cycles
tauri
rust
react
typescript
desktop-app
audio-plugins
ui-design
mockup
product-design
enclosure
open-source
```

### Social preview image

Upload **`docs/screenshots/banner.png`** (1280 × 640) in **Settings → General → Social preview**. This is the image Google, X/Twitter, Discord, Slack, and other link unfurlers show when the repository is shared.

Suggested social preview alt/description:

> Pedal Forge — open-source 3D guitar pedal designer and Blender Cycles exporter. Design stompboxes in real time 3D and bake production-ready pedal UI asset bundles.

## README SEO

The README is already optimized with:

- **Primary keywords in the H1, intro, H3 headings and FAQ**: `open-source 3D guitar pedal designer`, `Blender Cycles exporter`, `guitar pedal mockup`, `stompbox design`, `pedal UI assets`, `interactive preview`.
- **Descriptive alt text on every screenshot**, including the 1280 × 640 hero banner.
- **A question-and-answer FAQ section** targeting long-tail searches (free/open source, Blender requirement, browser support, enclosures, custom fonts, audio/VST clarification, license).
- **A clear GPL-3.0 license section** and an explicit credit/share-alike plain-language summary.
- **Internal links** to the repository, issue tracker, and supporting docs.

## One-time repository setup

After pushing the repository, apply the description and topics with the GitHub CLI:

```bash
gh repo edit ball0803/pedal-forge \
  --description "Open-source 3D guitar pedal designer and Blender Cycles exporter. Design stompboxes in real time and bake faceplates, knob filmstrips, sprites and an interactive preview." \
  --add-topic guitar-pedals,guitar-effects,pedalboard,stompbox,pedal-design,guitar-pedal-designer,3d-design,blender,blender-cycles,tauri,rust,react,typescript,desktop-app,audio-plugins,ui-design,mockup,product-design,enclosure,open-source
```

Then:

1. **Settings → General → Social preview** → upload `docs/screenshots/banner.png`.
2. **Settings → General → Default branch** → keep `master` or rename to `main` (update clone commands if renamed).
3. **About panel** → paste the description above, add the topics, and leave **Include in the home page** enabled.
4. **Releases** → tag a release (for example `v1.0.0`) so the version badge/version context is visible in search results.
5. **README links** → confirm the repository URL in the README and banner footer matches the final GitHub owner/repo.
6. **Google indexing** → request indexing of `https://github.com/ball0803/pedal-forge` in Google Search Console, and link the repository from external pages (portfolio, product pages, demo previews) to build backlinks.

## Suggested release title/notes

- **Tagline**: Design guitar pedals in 3D. Bake ready-to-ship pedal UI assets with Blender Cycles.
- **Release title**: `Pedal Forge v1.0 — Open-source 3D guitar pedal designer`
- **Short blurb**: Native Tauri 2 + React 19 + Rust guitar pedal design studio with real-time 3D preview, layers, smart snapping, hardware CAD models, custom fonts, studio lights, and a Blender Cycles export pipeline producing faceplates, labels, animation filmstrips, sprites, layout JSON, a hero render, an interactive `preview.html`, and a ZIP bundle.

## Keyword map (for future pages/posts)

| Intent | Target phrases |
| --- | --- |
| Core product | open-source guitar pedal designer, 3D guitar pedal designer, stompbox design software, guitar effects pedal mockup |
| Workflow / export | Blender Cycles pedal render, guitar pedal faceplate generator, knob filmstrip sprite sheet, pedal UI asset bundle, interactive pedal preview HTML |
| Technical stack | Tauri 2 desktop app, React 19, Rust rasterizer, Blender Python pipeline |
| Hardware / format | Hammond 1590B 125B 1590A 1590BB enclosure, 3PDT footswitch CAD, 60 mm slide pot fader, guitar pedal layout template |
| Audience | guitar pedal builders, audio plugin UI designers, DIY pedal makers, product designers |

## License reminder

Pedal Forge is **GPL-3.0**. Attribution and share-alike are required for derivative works. Keep the `LICENSE` file and credit notice in every fork and distribution.
