//! Domain actions for Pedal Forge.
//!
//! The Rust core owns every mutation of a project: the interface sends a
//! serialized [`Action`] and receives the next [`Project`]. The reducer is pure
//! (no I/O, no globals) so the desktop application and the browser dev bridge
//! behave identically.

use serde::{Deserialize, Serialize};

use crate::components;
use crate::cycles::px_per_mm;
use crate::layers;
use crate::model::{
    brass_color, hex, ArtFit, Enclosure, EnclosureArt, EnclosureMaterial, Finish, Label, LayerGroup,
    LayerNode, LayerRef, Light, LightKind, Part, PartKind, Project, ENCLOSURE_PRESETS,
    MAX_COLOR_TAG,
};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    SetProjectName { name: String },
    ApplyPreset { preset: String },
    SetEnclosure { patch: EnclosurePatch },
    /// Attach or replace the enclosure artwork (UV-wrapped PNG).
    SetEnclosureArt { art: EnclosureArt },
    /// Change how the existing artwork is fitted, rotated or bled onto the walls.
    UpdateEnclosureArt { patch: ArtPatch },
    /// Remove the enclosure artwork and return to the plain enclosure material.
    ClearEnclosureArt,
    AddPart { kind: PartKind },
    AddLabel,
    DuplicatePart { id: u64 },
    DeletePart { id: u64 },
    MovePart { id: u64, x: f32, z: f32 },
    UpdatePart { id: u64, patch: PartPatch },
    /// Swap the part between the built-in procedural hardware and a standard component model.
    SetComponent { id: u64, component: String },
    /// Reset this part's size/scale/pointer to the default values.
    ResetPartSize { id: u64 },
    /// Reset every part's size/scale/pointer to the default values.
    ResetAllSizes,
    /// Import an SVG or transparent PNG and add it as a new Asset part.
    AddAsset { path: String },
    /// Replace the image of an existing Asset part.
    ReplaceAsset { id: u64, path: String },
    /// Add an Asset part from the built-in symbol library.
    AddSymbol { id: String },
    DeleteLabel { id: u64 },
    UpdateLabel { id: u64, patch: LabelPatch },
    /// Add a scene light object (not part of the pedal geometry).
    AddLight { kind: LightKind },
    DuplicateLight { id: u64 },
    DeleteLight { id: u64 },
    UpdateLight { id: u64, patch: LightPatch },
    DuplicateLabel { id: u64 },
    /// Create an empty group at the top of `parent` (None = project root).
    AddLayerGroup { parent: Option<u64> },
    /// Wrap one existing layer node in a new group at the same position.
    GroupLayer { node: LayerRef },
    UpdateLayerGroup { id: u64, patch: LayerGroupPatch },
    /// Remove a group and promote its children into its place.
    UngroupLayer { id: u64 },
    /// Remove a group and every part, label and light inside it.
    DeleteLayerGroup { id: u64 },
    /// Move a layer node into `parent` (None = root). `index` is the insertion
    /// slot in the destination's children list as it exists before the move.
    MoveLayer {
        node: LayerRef,
        parent: Option<u64>,
        index: usize,
    },
    /// Visibility, lock and colour tag changes for any layer node.
    UpdateLayer { node: LayerRef, patch: LayerPatch },
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct LayerPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visible: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color_tag: Option<u8>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct LayerGroupPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub collapsed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visible: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color_tag: Option<u8>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct LightPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<LightKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub z: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub yaw: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pitch: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<[f32; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub power: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spot_angle: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spot_blend: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct PartPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub z: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish: Option<Finish>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<[f32; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aux_color: Option<[f32; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub side: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<f32>,
    /// How far a component model sinks below the panel surface, in mm.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub embed: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pointer_scale: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cap_top_color: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color_metallic: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color_roughness: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aux_metallic: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aux_roughness: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub indicator_style: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub indicator_ticks: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub indicator_minmax: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub indicator_steps: Option<f32>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct LabelPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub z: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<[f32; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font: Option<f32>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct EnclosurePatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub w: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub d: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub h: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub corner: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub material: Option<EnclosureMaterial>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<[f32; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub screws: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct ArtPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fit: Option<ArtFit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrap_sides: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Selection {
    Part { id: u64 },
    Label { id: u64 },
    Light { id: u64 },
    Enclosure,
}

// ----------------------------------------------------------------------------- helpers

fn finite(v: f32, what: &str) -> Result<f32, String> {
    if v.is_finite() {
        Ok(v)
    } else {
        Err(format!("{what} must be finite"))
    }
}

fn rgb_finite(c: [f32; 3], what: &str) -> Result<[f32; 3], String> {
    for (i, ch) in c.iter().enumerate() {
        if !ch.is_finite() {
            return Err(format!("{what}[{i}] must be finite"));
        }
    }
    Ok([c[0].clamp(0.0, 1.0), c[1].clamp(0.0, 1.0), c[2].clamp(0.0, 1.0)])
}

fn cap_chars(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

fn clamp_range(v: f32, lo: f32, hi: f32) -> f32 {
    if !v.is_finite() {
        return 0.0;
    }
    if lo > hi {
        0.0
    } else {
        v.clamp(lo, hi)
    }
}

fn segment_clamp(v: f32, lo: f32, hi: f32) -> f32 {
    if lo > hi {
        0.0
    } else {
        clamp_range(v, lo, hi)
    }
}

/// Keeps a part inside the enclosure's top face, following the original UI rules.
pub fn clamp_part(enc: &Enclosure, part: &mut Part) {
    let (ew, ed) = (enc.w, enc.d);
    match part.kind {
        PartKind::Knob => {
            let m = components::part_size(part) * 0.5;
            part.x = segment_clamp(part.x, -ew * 0.5 + m + 1.0, ew * 0.5 - m - 1.0);
            part.z = segment_clamp(part.z, -ed * 0.5 + m + 1.0, ed * 0.5 - m - 1.0);
        }
        PartKind::Toggle => {
            let s = part.scale.clamp(0.5, 2.0);
            part.x = segment_clamp(part.x, -ew * 0.5 + 9.0 * s, ew * 0.5 - 9.0 * s);
            part.z = segment_clamp(part.z, -ed * 0.5 + 10.0 * s, ed * 0.5 - 10.0 * s);
        }
        PartKind::Led => {
            part.x = segment_clamp(part.x, -ew * 0.5 + 6.0, ew * 0.5 - 6.0);
            part.z = segment_clamp(part.z, -ed * 0.5 + 6.0, ed * 0.5 - 6.0);
        }
        PartKind::Footswitch => {
            let s = part.scale.clamp(0.5, 2.0);
            part.x = segment_clamp(part.x, -ew * 0.5 + 16.0 * s, ew * 0.5 - 16.0 * s);
            part.z = segment_clamp(part.z, -ed * 0.5 + 24.0 * s, ed * 0.5 - 16.0 * s);
        }
        PartKind::Jack => {
            part.x = 0.0;
            part.z = segment_clamp(part.z, -ed * 0.5 + 20.0, ed * 0.5 - 20.0);
        }
        PartKind::Asset => {
            let w = part.size * part.asset_aspect.max(0.05);
            let m = w.max(part.size) * 0.5 + 1.0;
            part.x = segment_clamp(part.x, -ew * 0.5 + m, ew * 0.5 - m);
            part.z = segment_clamp(part.z, -ed * 0.5 + m, ed * 0.5 - m);
        }
    }
}

fn clamp_all_parts(project: &mut Project) {
    let enc = &project.enclosure;
    for part in &mut project.parts {
        clamp_part(enc, part);
    }
}

fn alloc_id(project: &mut Project) -> u64 {
    let max_existing = project
        .parts
        .iter()
        .map(|p| p.id)
        .chain(project.labels.iter().map(|l| l.id))
        .chain(project.lights.iter().map(|l| l.id))
        .max()
        .unwrap_or(0);
    let id = project.next_id.max(max_existing + 1).max(1);
    project.next_id = id + 1;
    id
}

fn find_preset(name: &str) -> Result<(&'static str, f32, f32, f32, f32), String> {
    ENCLOSURE_PRESETS
        .iter()
        .find(|p| p.0 == name)
        .map(|p| (p.0, p.1, p.2, p.3, p.4))
        .ok_or_else(|| format!("Unknown enclosure preset: {name}"))
}

fn apply_preset(project: &mut Project, name: &str) -> Result<(), String> {
    let (preset, w, d, h, corner) = find_preset(name)?;
    {
        let enc = &mut project.enclosure;
        enc.preset = preset.to_string();
        enc.w = w;
        enc.d = d;
        enc.h = h;
        enc.corner = corner;
    }
    clamp_all_parts(project);
    Ok(())
}

fn add_part(project: &mut Project, kind: PartKind) -> Result<(), String> {
    let count = project.parts.iter().filter(|p| p.kind == kind).count();
    let mut part = match kind {
        PartKind::Knob => Part {
            id: 0,
            kind,
            name: format!("Knob {}", count + 1),
            x: ((count % 3) as f32 - 1.0) * 15.0,
            z: -10.0 - (count / 3) as f32 * 16.0,
            size: 17.0,
            style: 0,
            finish: Finish::Brass,
            color: hex(0x35605d),
            aux_color: hex(0xd8d0bd),
            on: false,
            side: 0,
            value: 0.5,
            component: String::new(),
            embed: 0.0,
            scale: 1.0,
            pointer_scale: 1.0,
            cap_top_color: true,
            color_metallic: 0.0,
            color_roughness: 0.36,
            aux_metallic: 0.0,
            aux_roughness: 0.4,
            rotation: 0.0,
            asset_data: String::new(),
            asset_aspect: 1.0,
            indicator_style: 0,
            indicator_ticks: false,
            indicator_minmax: false,
            indicator_steps: 10,
            visible: true,
            locked: false,
            color_tag: 0,
        },
        PartKind::Toggle => Part {
            id: 0,
            kind,
            name: format!("Toggle {}", count + 1),
            x: 18.0,
            z: 0.0 + (count as f32) * 12.0,
            size: 15.0,
            style: 0,
            finish: Finish::Brass,
            color: hex(0x9bb7b3),
            aux_color: hex(0x9bb7b3),
            on: true,
            side: 0,
            value: 0.5,
            component: String::new(),
            embed: 0.0,
            scale: 1.0,
            pointer_scale: 1.0,
            cap_top_color: true,
            color_metallic: 0.35,
            color_roughness: 0.28,
            aux_metallic: 0.0,
            aux_roughness: 0.4,
            rotation: 0.0,
            asset_data: String::new(),
            asset_aspect: 1.0,
            indicator_style: 0,
            indicator_ticks: false,
            indicator_minmax: false,
            indicator_steps: 10,
            visible: true,
            locked: false,
            color_tag: 0,
        },
        PartKind::Led => Part {
            id: 0,
            kind,
            name: format!("LED {}", count + 1),
            x: -18.0,
            z: 0.0 + (count as f32) * 12.0,
            size: 6.0,
            style: 0,
            finish: Finish::Brass,
            color: hex(0xff3b2f),
            aux_color: hex(0x4a0b08),
            on: true,
            side: 0,
            value: 0.5,
            component: String::new(),
            embed: 0.0,
            scale: 1.0,
            pointer_scale: 1.0,
            cap_top_color: true,
            color_metallic: 0.0,
            color_roughness: 0.36,
            aux_metallic: 0.0,
            aux_roughness: 0.4,
            rotation: 0.0,
            asset_data: String::new(),
            asset_aspect: 1.0,
            indicator_style: 0,
            indicator_ticks: false,
            indicator_minmax: false,
            indicator_steps: 10,
            visible: true,
            locked: false,
            color_tag: 0,
        },
        PartKind::Footswitch => Part {
            id: 0,
            kind,
            name: "Footswitch".into(),
            x: 0.0,
            z: 33.0,
            size: 28.0,
            style: 0,
            finish: Finish::Brass,
            color: hex(0x35605d),
            aux_color: hex(0xd8d0bd),
            on: false,
            side: 0,
            value: 0.5,
            component: String::new(),
            embed: 0.0,
            scale: 1.0,
            pointer_scale: 1.0,
            cap_top_color: true,
            color_metallic: 0.0,
            color_roughness: 0.36,
            aux_metallic: 0.0,
            aux_roughness: 0.4,
            rotation: 0.0,
            asset_data: String::new(),
            asset_aspect: 1.0,
            indicator_style: 0,
            indicator_ticks: false,
            indicator_minmax: false,
            indicator_steps: 10,
            visible: true,
            locked: false,
            color_tag: 0,
        },
        PartKind::Jack => {
            let has_left = project
                .parts
                .iter()
                .any(|p| p.kind == PartKind::Jack && p.side < 0);
            let side = if has_left { 1 } else { -1 };
            Part {
                id: 0,
                kind,
                name: if side < 0 { "Input jack".into() } else { "Output jack".into() },
                x: 0.0,
                z: 12.0,
                size: 0.0,
                style: 0,
                finish: Finish::Brass,
                color: brass_color(),
                aux_color: [0.02, 0.02, 0.02],
                on: false,
                side,
                value: 0.5,
                component: String::new(),
                embed: 0.0,
                scale: 1.0,
                pointer_scale: 1.0,
                cap_top_color: true,
                color_metallic: 0.0,
                color_roughness: 0.36,
                aux_metallic: 0.0,
                aux_roughness: 0.4,
                rotation: 0.0,
                asset_data: String::new(),
                asset_aspect: 1.0,
                indicator_style: 0,
                indicator_ticks: false,
                indicator_minmax: false,
                indicator_steps: 10,
                visible: true,
                locked: false,
                color_tag: 0,
            }
        }
        PartKind::Asset => Part {
            id: 0,
            kind,
            name: format!("Asset {}", count + 1),
            x: 0.0,
            z: 0.0,
            size: 8.0,
            style: 0,
            finish: Finish::Brass,
            color: hex(0x111111),
            aux_color: hex(0xd8d0bd),
            on: false,
            side: 0,
            value: 0.5,
            component: String::new(),
            embed: 0.0,
            scale: 1.0,
            pointer_scale: 1.0,
            cap_top_color: true,
            color_metallic: 0.0,
            color_roughness: 0.36,
            aux_metallic: 0.0,
            aux_roughness: 0.4,
            rotation: 0.0,
            asset_data: String::new(),
            asset_aspect: 1.0,
            indicator_style: 0,
            indicator_ticks: false,
            indicator_minmax: false,
            indicator_steps: 10,
            visible: true,
            locked: false,
            color_tag: 0,
        },
    };
    part.id = alloc_id(project);
    clamp_part(&project.enclosure, &mut part);
    project.parts.push(part);
    Ok(())
}

fn set_enclosure(project: &mut Project, patch: &EnclosurePatch) -> Result<(), String> {
    let mut enc = project.enclosure.clone();
    let old = (enc.w, enc.d, enc.h);
    let had_preset = patch.preset.is_some();
    let dims_patched = patch.w.is_some() || patch.d.is_some() || patch.h.is_some();

    if let Some(name) = &patch.preset {
        let (preset, w, d, h, corner) = find_preset(name)?;
        enc.preset = preset.to_string();
        enc.w = w;
        enc.d = d;
        enc.h = h;
        enc.corner = corner;
    }

    if let Some(v) = patch.w {
        enc.w = finite(v, "width")?.clamp(35.0, 200.0);
    }
    if let Some(v) = patch.d {
        enc.d = finite(v, "depth")?.clamp(35.0, 200.0);
    }
    if let Some(v) = patch.h {
        enc.h = finite(v, "height")?.clamp(18.0, 70.0);
    }
    if let Some(v) = patch.corner {
        enc.corner = finite(v, "corner radius")?.clamp(0.0, 10.0);
    }

    let dims_changed = had_preset || enc.w != old.0 || enc.d != old.1 || enc.h != old.2;
    if !had_preset && dims_patched && dims_changed {
        enc.preset = "Custom".into();
    }

    if let Some(material) = patch.material {
        enc.material = material;
        if material == EnclosureMaterial::Cream && patch.color.is_none() {
            enc.color = hex(0xc8bca8);
        }
    }
    if let Some(color) = patch.color {
        enc.color = rgb_finite(color, "color")?;
    }
    if let Some(screws) = patch.screws {
        enc.screws = screws;
    }

    project.enclosure = enc;
    if dims_changed {
        clamp_all_parts(project);
    }
    Ok(())
}

fn validate_art(art: EnclosureArt) -> Result<EnclosureArt, String> {
    if !crate::art::valid_file_name(&art.file) {
        return Err("Enclosure artwork file name is not valid.".into());
    }
    if art.width == 0 || art.height == 0 {
        return Err("Enclosure artwork has no pixel dimensions.".into());
    }
    if art.width as u64 * art.height as u64 > crate::art::MAX_ART_PIXELS {
        return Err("Enclosure artwork dimensions are too large.".into());
    }
    if !matches!(art.rotation, 0 | 90 | 180 | 270) {
        return Err("Artwork rotation must be 0, 90, 180 or 270 degrees".into());
    }
    let name = cap_chars(art.name.trim(), 96);
    Ok(EnclosureArt {
        name: if name.is_empty() { art.file.clone() } else { name },
        ..art
    })
}

fn update_part(project: &mut Project, id: u64, patch: &PartPatch) -> Result<(), String> {
    let enc = project.enclosure.clone();
    let idx = project
        .parts
        .iter()
        .position(|p| p.id == id)
        .ok_or_else(|| "Part not found".to_string())?;
    ensure_part_editable(project, id)?;
    let part = &mut project.parts[idx];

    if let Some(name) = &patch.name {
        part.name = cap_chars(name, 80);
    }
    if let Some(v) = patch.x {
        part.x = finite(v, "x")?;
    }
    if let Some(v) = patch.z {
        part.z = finite(v, "z")?;
    }
    if let Some(v) = patch.size {
        let v = finite(v, "size")?;
        part.size = match part.kind {
            PartKind::Knob => v.clamp(10.0, 28.0),
            PartKind::Led => v.clamp(4.0, 12.0),
            PartKind::Toggle => v.clamp(12.0, 20.0),
            _ => v,
        };
    }
    if let Some(v) = patch.style {
        let v = finite(v, "style")?;
        let max = match part.kind {
            PartKind::Toggle => 1.0,
            _ => 2.0,
        };
        part.style = v.clamp(0.0, max).round() as u8;
    }
    if let Some(finish) = patch.finish {
        part.finish = finish;
    }
    if let Some(color) = patch.color {
        part.color = rgb_finite(color, "color")?;
    }
    if let Some(color) = patch.aux_color {
        part.aux_color = rgb_finite(color, "aux_color")?;
    }
    if let Some(on) = patch.on {
        part.on = on;
    }
    if let Some(side) = patch.side {
        let side = finite(side, "side")?;
        if part.kind == PartKind::Jack {
            part.side = if side < 0.0 { -1 } else { 1 };
        }
    }
    if let Some(value) = patch.value {
        part.value = finite(value, "value")?.clamp(0.0, 1.0);
    }
    if let Some(embed) = patch.embed {
        part.embed = finite(embed, "embed depth")?.clamp(-20.0, 40.0);
    }
    if let Some(scale) = patch.scale {
        part.scale = finite(scale, "scale")?.clamp(0.5, 2.0);
    }
    if let Some(ps) = patch.pointer_scale {
        part.pointer_scale = finite(ps, "pointer size")?.clamp(0.3, 2.5);
    }
    if let Some(v) = patch.cap_top_color {
        part.cap_top_color = v;
    }
    if let Some(v) = patch.color_metallic {
        part.color_metallic = finite(v, "metallic")?.clamp(0.0, 1.0);
    }
    if let Some(v) = patch.color_roughness {
        part.color_roughness = finite(v, "roughness")?.clamp(0.0, 1.0);
    }
    if let Some(v) = patch.aux_metallic {
        part.aux_metallic = finite(v, "metallic")?.clamp(0.0, 1.0);
    }
    if let Some(v) = patch.aux_roughness {
        part.aux_roughness = finite(v, "roughness")?.clamp(0.0, 1.0);
    }
    if let Some(v) = patch.rotation {
        part.rotation = finite(v, "rotation")?.clamp(-360.0, 360.0);
    }
    if let Some(v) = patch.indicator_style {
        part.indicator_style = finite(v, "indicator style")?.clamp(0.0, 3.0).round() as u8;
    }
    if let Some(v) = patch.indicator_ticks {
        part.indicator_ticks = v;
    }
    if let Some(v) = patch.indicator_minmax {
        part.indicator_minmax = v;
    }
    if let Some(v) = patch.indicator_steps {
        part.indicator_steps = finite(v, "indicator steps")?.clamp(2.0, 20.0).round() as u8;
    }

    clamp_part(&enc, part);
    Ok(())
}

fn reset_part_size(part: &mut Part) {
    part.scale = 1.0;
    part.pointer_scale = 1.0;
    match part.kind {
        PartKind::Knob => {
            if part.component.is_empty() {
                part.size = 17.0;
            }
        }
        PartKind::Toggle => part.size = 15.0,
        PartKind::Led => part.size = 8.0,
        PartKind::Footswitch => part.size = 28.0,
        PartKind::Asset => {
            part.size = 8.0;
            part.rotation = 0.0;
        }
        PartKind::Jack => {}
    }
}

fn set_component(project: &mut Project, id: u64, component_id: &str) -> Result<(), String> {
    let enc = project.enclosure.clone();
    ensure_part_editable(project, id)?;
    let part = project
        .parts
        .iter_mut()
        .find(|p| p.id == id)
        .ok_or_else(|| "Part not found".to_string())?;
    if component_id.is_empty() {
        part.component.clear();
        part.embed = 0.0;
        clamp_part(&enc, part);
        return Ok(());
    }
    let def = components::component_def(component_id)
        .ok_or_else(|| format!("Unknown component: {component_id}"))?;
    if def.kind != part.kind {
        return Err(format!(
            "Component {} cannot replace a {}",
            def.label,
            part.kind.label()
        ));
    }
    part.component = def.id.to_string();
    part.embed = def.default_embed;
    if part.kind == PartKind::Knob {
        part.indicator_style = def.default_indicator;
    }
    clamp_part(&enc, part);
    Ok(())
}

fn update_label(project: &mut Project, id: u64, patch: &LabelPatch) -> Result<(), String> {
    ensure_label_editable(project, id)?;
    let idx = project
        .labels
        .iter()
        .position(|l| l.id == id)
        .ok_or_else(|| "Label not found".to_string())?;
    let label = &mut project.labels[idx];

    if let Some(text) = &patch.text {
        label.text = cap_chars(text, 120);
    }
    if let Some(v) = patch.x {
        label.x = finite(v, "x")?;
    }
    if let Some(v) = patch.z {
        label.z = finite(v, "z")?;
    }
    if let Some(v) = patch.size {
        label.size = finite(v, "size")?.clamp(0.8, 8.0);
    }
    if let Some(color) = patch.color {
        label.color = rgb_finite(color, "color")?;
    }
    if let Some(v) = patch.rotation {
        label.rotation = finite(v, "rotation")?;
    }
    if let Some(font) = patch.font {
        let font = finite(font, "font")?;
        label.font = font.clamp(0.0, 1.0).round() as u8;
    }
    Ok(())
}

/// Keeps a light in the sane editable range for the scene studio box.
pub fn clamp_light(light: &mut Light) {
    light.x = clamp_range(light.x, -500.0, 500.0);
    light.y = clamp_range(light.y, 0.0, 500.0);
    light.z = clamp_range(light.z, -500.0, 500.0);
    light.yaw = clamp_range(light.yaw, -360.0, 360.0);
    light.pitch = clamp_range(light.pitch, -89.0, 89.0);
    light.power = clamp_range(light.power, 0.0, 10000.0);
    light.size = clamp_range(light.size, 1.0, 300.0);
    light.spot_angle = clamp_range(light.spot_angle, 5.0, 170.0);
    light.spot_blend = clamp_range(light.spot_blend, 0.0, 1.0);
    light.color = [
        clamp_range(light.color[0], 0.0, 1.0),
        clamp_range(light.color[1], 0.0, 1.0),
        clamp_range(light.color[2], 0.0, 1.0),
    ];
}

fn default_light(project: &Project, kind: LightKind) -> Light {
    let enc = &project.enclosure;
    let n = project.lights.len();
    Light {
        id: 0,
        name: format!("{} light {}", kind.label(), n + 1),
        kind,
        x: enc.w * 0.5 + 20.0,
        y: (enc.h + 50.0).max(70.0),
        z: enc.d * 0.25 + 30.0,
        yaw: -37.0,
        pitch: 43.0,
        color: [1.0, 0.96, 0.9],
        power: match kind {
            LightKind::Point => 60.0,
            LightKind::Sun => 3.0,
            LightKind::Spot => 90.0,
            LightKind::Area => 50.0,
        },
        size: match kind {
            LightKind::Area => 60.0,
            _ => 25.0,
        },
        spot_angle: 45.0,
        spot_blend: 0.15,
        enabled: true,
        visible: true,
        locked: false,
        color_tag: 0,
    }
}

fn add_light(project: &mut Project, kind: LightKind) {
    let mut light = default_light(project, kind);
    light.id = alloc_id(project);
    clamp_light(&mut light);
    project.lights.push(light);
}

fn duplicate_light(project: &mut Project, id: u64) -> Result<u64, String> {
    let src = project
        .lights
        .iter()
        .find(|l| l.id == id)
        .cloned()
        .ok_or_else(|| "Light not found".to_string())?;
    let mut copy = src;
    copy.id = alloc_id(project);
    copy.name = format!("{} copy", copy.name);
    copy.x += 5.0;
    copy.y += 5.0;
    copy.z += 5.0;
    copy.locked = false;
    clamp_light(&mut copy);
    let new_id = copy.id;
    project.lights.push(copy);
    Ok(new_id)
}

fn update_light(project: &mut Project, id: u64, patch: &LightPatch) -> Result<(), String> {
    ensure_light_editable(project, id)?;
    let light = project
        .lights
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or_else(|| "Light not found".to_string())?;
    if let Some(name) = &patch.name {
        light.name = cap_chars(name, 80);
    }
    if let Some(kind) = patch.kind {
        light.kind = kind;
    }
    if let Some(v) = patch.x {
        light.x = finite(v, "x")?;
    }
    if let Some(v) = patch.y {
        light.y = finite(v, "y")?;
    }
    if let Some(v) = patch.z {
        light.z = finite(v, "z")?;
    }
    if let Some(v) = patch.yaw {
        light.yaw = finite(v, "yaw")?;
    }
    if let Some(v) = patch.pitch {
        light.pitch = finite(v, "pitch")?;
    }
    if let Some(color) = patch.color {
        light.color = rgb_finite(color, "color")?;
    }
    if let Some(v) = patch.power {
        light.power = finite(v, "power")?;
    }
    if let Some(v) = patch.size {
        light.size = finite(v, "size")?;
    }
    if let Some(v) = patch.spot_angle {
        light.spot_angle = finite(v, "spot angle")?;
    }
    if let Some(v) = patch.spot_blend {
        light.spot_blend = finite(v, "spot blend")?;
    }
    if let Some(enabled) = patch.enabled {
        light.enabled = enabled;
    }
    clamp_light(light);
    Ok(())
}

// ----------------------------------------------------------------------------- layer helpers

const LOCKED_MESSAGE: &str = "This layer is locked. Unlock it in the Layers panel first.";

fn ensure_part_editable(project: &Project, id: u64) -> Result<(), String> {
    if layers::effective_flags(project).locked_parts.contains(&id) {
        return Err(LOCKED_MESSAGE.into());
    }
    Ok(())
}

fn ensure_label_editable(project: &Project, id: u64) -> Result<(), String> {
    if layers::effective_flags(project).locked_labels.contains(&id) {
        return Err(LOCKED_MESSAGE.into());
    }
    Ok(())
}

fn ensure_light_editable(project: &Project, id: u64) -> Result<(), String> {
    if layers::effective_flags(project).locked_lights.contains(&id) {
        return Err(LOCKED_MESSAGE.into());
    }
    Ok(())
}

fn apply_layer_patch(visible: &mut bool, locked: &mut bool, color_tag: &mut u8, patch: &LayerPatch) {
    if let Some(value) = patch.visible {
        *visible = value;
    }
    if let Some(value) = patch.locked {
        *locked = value;
    }
    if let Some(value) = patch.color_tag {
        *color_tag = value.min(MAX_COLOR_TAG);
    }
}

fn update_layer_impl(project: &mut Project, node: &LayerRef, patch: &LayerPatch) -> Result<(), String> {
    match node {
        LayerRef::Part { id } => {
            let part = project
                .parts
                .iter_mut()
                .find(|part| part.id == *id)
                .ok_or_else(|| "Part not found".to_string())?;
            apply_layer_patch(&mut part.visible, &mut part.locked, &mut part.color_tag, patch);
        }
        LayerRef::Label { id } => {
            let label = project
                .labels
                .iter_mut()
                .find(|label| label.id == *id)
                .ok_or_else(|| "Label not found".to_string())?;
            apply_layer_patch(&mut label.visible, &mut label.locked, &mut label.color_tag, patch);
        }
        LayerRef::Light { id } => {
            let light = project
                .lights
                .iter_mut()
                .find(|light| light.id == *id)
                .ok_or_else(|| "Light not found".to_string())?;
            apply_layer_patch(&mut light.visible, &mut light.locked, &mut light.color_tag, patch);
        }
        LayerRef::Group { id } => {
            let group = layers::find_group_mut(&mut project.layers, *id)
                .ok_or_else(|| "Group not found".to_string())?;
            apply_layer_patch(&mut group.visible, &mut group.locked, &mut group.color_tag, patch);
        }
    }
    Ok(())
}

fn update_layer_group_impl(project: &mut Project, id: u64, patch: &LayerGroupPatch) -> Result<(), String> {
    let group = layers::find_group_mut(&mut project.layers, id)
        .ok_or_else(|| "Group not found".to_string())?;
    if let Some(name) = &patch.name {
        let trimmed: String = name.trim().chars().take(80).collect();
        if !trimmed.is_empty() {
            group.name = trimmed;
        }
    }
    if let Some(collapsed) = patch.collapsed {
        group.collapsed = collapsed;
    }
    if let Some(visible) = patch.visible {
        group.visible = visible;
    }
    if let Some(locked) = patch.locked {
        group.locked = locked;
    }
    if let Some(color_tag) = patch.color_tag {
        group.color_tag = color_tag.min(MAX_COLOR_TAG);
    }
    Ok(())
}

fn add_layer_group_impl(project: &mut Project, parent: Option<u64>) -> Result<(), String> {
    if let Some(id) = parent {
        if !layers::group_exists(&project.layers, id) {
            return Err("Group not found".into());
        }
    }
    let group = LayerGroup {
        id: layers::next_group_id(&project.layers),
        name: layers::next_group_name(&project.layers),
        collapsed: false,
        visible: true,
        locked: false,
        color_tag: 0,
        children: Vec::new(),
    };
    layers::insert_node(&mut project.layers, parent, 0, LayerNode::Group { group })
}

fn group_layer_impl(project: &mut Project, node: &LayerRef) -> Result<(), String> {
    let (parent, index) = layers::locate(&project.layers, node)
        .ok_or_else(|| "Layer not found".to_string())?;
    let group_id = layers::next_group_id(&project.layers);
    let name = layers::next_group_name(&project.layers);
    let removed = layers::remove_node(&mut project.layers, node)
        .ok_or_else(|| "Layer not found".to_string())?;
    let group = LayerGroup {
        id: group_id,
        name,
        collapsed: false,
        visible: true,
        locked: false,
        color_tag: 0,
        children: vec![removed],
    };
    layers::insert_node(&mut project.layers, parent, index, LayerNode::Group { group })
}

fn move_layer_impl(
    project: &mut Project,
    node: &LayerRef,
    parent: Option<u64>,
    index: usize,
) -> Result<(), String> {
    let (old_parent, old_index) = layers::locate(&project.layers, node)
        .ok_or_else(|| "Layer not found".to_string())?;
    if let Some(target_parent) = parent {
        if !layers::group_exists(&project.layers, target_parent) {
            return Err("Group not found".into());
        }
        if let LayerRef::Group { id } = node {
            if target_parent == *id || layers::group_contains_group(&project.layers, *id, target_parent) {
                return Err("A group cannot be moved into itself.".into());
            }
        }
    }
    let removed = layers::remove_node(&mut project.layers, node)
        .ok_or_else(|| "Layer not found".to_string())?;
    let mut target_index = index;
    if parent == old_parent && old_index < target_index {
        target_index -= 1;
    }
    layers::insert_node(&mut project.layers, parent, target_index, removed)
}

fn ungroup_layer_impl(project: &mut Project, id: u64) -> Result<(), String> {
    let target = LayerRef::Group { id };
    let (parent, index) = layers::locate(&project.layers, &target)
        .ok_or_else(|| "Group not found".to_string())?;
    let removed = layers::remove_node(&mut project.layers, &target)
        .ok_or_else(|| "Group not found".to_string())?;
    if let LayerNode::Group { group } = removed {
        for (offset, child) in group.children.into_iter().enumerate() {
            layers::insert_node(&mut project.layers, parent, index + offset, child)?;
        }
    }
    Ok(())
}

fn collect_group_leaves(
    group: &LayerGroup,
    parts: &mut Vec<u64>,
    labels: &mut Vec<u64>,
    lights: &mut Vec<u64>,
) {
    for child in &group.children {
        match child {
            LayerNode::Group { group } => collect_group_leaves(group, parts, labels, lights),
            LayerNode::Part { id } => parts.push(*id),
            LayerNode::Label { id } => labels.push(*id),
            LayerNode::Light { id } => lights.push(*id),
        }
    }
}

fn delete_layer_group_impl(project: &mut Project, id: u64) -> Result<(), String> {
    let target = LayerRef::Group { id };
    let removed = layers::remove_node(&mut project.layers, &target)
        .ok_or_else(|| "Group not found".to_string())?;
    if let LayerNode::Group { group } = removed {
        let mut parts = Vec::new();
        let mut labels = Vec::new();
        let mut lights = Vec::new();
        collect_group_leaves(&group, &mut parts, &mut labels, &mut lights);
        let part_ids: std::collections::HashSet<u64> = parts.into_iter().collect();
        let label_ids: std::collections::HashSet<u64> = labels.into_iter().collect();
        let light_ids: std::collections::HashSet<u64> = lights.into_iter().collect();
        project.parts.retain(|part| !part_ids.contains(&part.id));
        project.labels.retain(|label| !label_ids.contains(&label.id));
        project.lights.retain(|light| !light_ids.contains(&light.id));
    }
    Ok(())
}

fn duplicate_label_impl(project: &mut Project, id: u64) -> Result<(), String> {
    let source = project
        .labels
        .iter()
        .find(|label| label.id == id)
        .cloned()
        .ok_or_else(|| "Label not found".to_string())?;
    let mut copy = source;
    copy.id = alloc_id(project);
    copy.x += 3.0;
    copy.z += 3.0;
    copy.locked = false;
    let new_id = copy.id;
    project.labels.push(copy);
    layers::insert_above(project, &LayerRef::Label { id }, LayerNode::Label { id: new_id });
    Ok(())
}

/// Applies one domain action and returns the next project. The input is never mutated.
pub fn apply(project: &Project, action: &Action) -> Result<Project, String> {
    let mut next = project.clone();
    match action {
        Action::SetProjectName { name } => {
            next.name = cap_chars(name, 80);
        }
        Action::ApplyPreset { preset } => {
            apply_preset(&mut next, preset)?;
        }
        Action::SetEnclosure { patch } => {
            set_enclosure(&mut next, patch)?;
        }
        Action::SetEnclosureArt { art } => {
            next.enclosure.art = Some(validate_art(art.clone())?);
        }
        Action::UpdateEnclosureArt { patch } => {
            if let Some(mut art) = next.enclosure.art.clone() {
                if let Some(fit) = patch.fit {
                    art.fit = fit;
                }
                if let Some(rotation) = patch.rotation {
                    if !matches!(rotation, 0 | 90 | 180 | 270) {
                        return Err("Artwork rotation must be 0, 90, 180 or 270 degrees".into());
                    }
                    art.rotation = rotation;
                }
                if let Some(wrap_sides) = patch.wrap_sides {
                    art.wrap_sides = wrap_sides;
                }
                next.enclosure.art = Some(art);
            }
        }
        Action::ClearEnclosureArt => {
            next.enclosure.art = None;
        }
        Action::AddPart { kind } => {
            add_part(&mut next, *kind)?;
            if let Some(part) = next.parts.last() {
                let id = part.id;
                layers::insert_new_item(&mut next, LayerNode::Part { id }, "Parts");
            }
        }
        Action::AddLabel => {
            let n = next.labels.len();
            let id = alloc_id(&mut next);
            next.labels.push(Label {
                id,
                text: "LABEL".into(),
                x: 0.0,
                z: (n as f32) * 6.0,
                size: 2.2,
                color: hex(0x0a0806),
                rotation: 0.0,
                font: 0,
                visible: true,
                locked: false,
                color_tag: 0,
            });
            layers::insert_new_item(&mut next, LayerNode::Label { id }, "Labels");
        }
        Action::DuplicatePart { id } => {
            let src = next
                .parts
                .iter()
                .find(|p| p.id == *id)
                .cloned()
                .ok_or_else(|| "Part not found".to_string())?;
            let mut copy = src.clone();
            copy.id = alloc_id(&mut next);
            copy.name = format!("{} copy", src.name);
            copy.x += 3.0;
            copy.z += 3.0;
            copy.locked = false;
            clamp_part(&next.enclosure, &mut copy);
            let new_id = copy.id;
            next.parts.push(copy);
            layers::insert_above(&mut next, &LayerRef::Part { id: *id }, LayerNode::Part { id: new_id });
        }
        Action::DeletePart { id } => {
            ensure_part_editable(&next, *id)?;
            next.parts.retain(|p| p.id != *id);
            layers::remove_node(&mut next.layers, &LayerRef::Part { id: *id });
        }
        Action::MovePart { id, x, z } => {
            ensure_part_editable(&next, *id)?;
            let x = finite(*x, "Position")?;
            let z = finite(*z, "Position")?;
            let enc = next.enclosure.clone();
            let part = next
                .parts
                .iter_mut()
                .find(|p| p.id == *id)
                .ok_or_else(|| "Part not found".to_string())?;
            if part.kind == PartKind::Jack {
                part.z = z;
            } else {
                part.x = x;
                part.z = z;
            }
            clamp_part(&enc, part);
        }
        Action::UpdatePart { id, patch } => {
            update_part(&mut next, *id, patch)?;
        }
        Action::SetComponent { id, component } => {
            set_component(&mut next, *id, component)?;
        }
        Action::ResetPartSize { id } => {
            ensure_part_editable(&next, *id)?;
            let enc = next.enclosure.clone();
            let part = next
                .parts
                .iter_mut()
                .find(|p| p.id == *id)
                .ok_or_else(|| "Part not found".to_string())?;
            reset_part_size(part);
            clamp_part(&enc, part);
        }
        Action::ResetAllSizes => {
            let locked = layers::effective_flags(&next).locked_parts;
            for part in &mut next.parts {
                if !locked.contains(&part.id) {
                    reset_part_size(part);
                }
            }
            clamp_all_parts(&mut next);
        }
        Action::AddAsset { path } => {
            let loaded = crate::asset::load_asset_file(std::path::Path::new(path))?;
            let count = next.parts.iter().filter(|p| p.kind == PartKind::Asset).count();
            let id = alloc_id(&mut next);
            let mut part = Part {
                id,
                kind: PartKind::Asset,
                name: if loaded.name.trim().is_empty() { format!("Asset {}", count + 1) } else { loaded.name.chars().take(60).collect() },
                x: 0.0,
                z: 0.0,
                size: 8.0,
                style: 0,
                finish: Finish::Brass,
                color: hex(0x111111),
                aux_color: hex(0xd8d0bd),
                on: false,
                side: 0,
                value: 0.5,
                component: String::new(),
                embed: 0.0,
                scale: 1.0,
                pointer_scale: 1.0,
                cap_top_color: true,
                color_metallic: 0.0,
                color_roughness: 0.36,
                aux_metallic: 0.0,
                aux_roughness: 0.4,
                rotation: 0.0,
                asset_data: loaded.data_url,
                asset_aspect: loaded.aspect,
                indicator_style: 0,
                indicator_ticks: false,
                indicator_minmax: false,
                indicator_steps: 10,
                visible: true,
                locked: false,
                color_tag: 0,
            };
            clamp_part(&next.enclosure, &mut part);
            next.parts.push(part);
            layers::insert_new_item(&mut next, LayerNode::Part { id }, "Parts");
        }
        Action::ReplaceAsset { id, path } => {
            ensure_part_editable(&next, *id)?;
            let loaded = crate::asset::load_asset_file(std::path::Path::new(path))?;
            let part = next
                .parts
                .iter_mut()
                .find(|p| p.id == *id)
                .ok_or_else(|| "Part not found".to_string())?;
            if part.kind != PartKind::Asset {
                return Err("Only an Asset part can replace its image".into());
            }
            part.asset_data = loaded.data_url;
            part.asset_aspect = loaded.aspect;
            let enc = next.enclosure.clone();
            clamp_part(&enc, part);
        }
        Action::AddSymbol { id } => {
            let def = crate::symbols::symbol_def(id)
                .ok_or_else(|| format!("Unknown symbol: {id}"))?;
            let svg = crate::symbols::symbol_svg(def);
            let loaded = crate::asset::svg_to_loaded_asset(def.id, &svg)?;
            let count = next.parts.iter().filter(|p| p.kind == PartKind::Asset).count();
            let new_id = alloc_id(&mut next);
            let mut part = Part {
                id: new_id,
                kind: PartKind::Asset,
                name: def.name.chars().take(60).collect(),
                x: 0.0,
                z: 0.0,
                size: 8.0,
                style: 0,
                finish: Finish::Brass,
                color: hex(0x111111),
                aux_color: hex(0xd8d0bd),
                on: false,
                side: 0,
                value: 0.5,
                component: String::new(),
                embed: 0.0,
                scale: 1.0,
                pointer_scale: 1.0,
                cap_top_color: true,
                color_metallic: 0.0,
                color_roughness: 0.36,
                aux_metallic: 0.0,
                aux_roughness: 0.4,
                rotation: 0.0,
                asset_data: loaded.data_url,
                asset_aspect: loaded.aspect,
                indicator_style: 0,
                indicator_ticks: false,
                indicator_minmax: false,
                indicator_steps: 10,
                visible: true,
                locked: false,
                color_tag: 0,
            };
            let _ = count;
            clamp_part(&next.enclosure, &mut part);
            let part_id = part.id;
            next.parts.push(part);
            layers::insert_new_item(&mut next, LayerNode::Part { id: part_id }, "Parts");
        }
        Action::DeleteLabel { id } => {
            ensure_label_editable(&next, *id)?;
            next.labels.retain(|l| l.id != *id);
            layers::remove_node(&mut next.layers, &LayerRef::Label { id: *id });
        }
        Action::UpdateLabel { id, patch } => {
            update_label(&mut next, *id, patch)?;
        }
        Action::AddLight { kind } => {
            add_light(&mut next, *kind);
            if let Some(light) = next.lights.last() {
                let id = light.id;
                layers::insert_new_item(&mut next, LayerNode::Light { id }, "Scene lights");
            }
        }
        Action::DuplicateLight { id } => {
            let new_id = duplicate_light(&mut next, *id)?;
            layers::insert_above(&mut next, &LayerRef::Light { id: *id }, LayerNode::Light { id: new_id });
        }
        Action::DeleteLight { id } => {
            ensure_light_editable(&next, *id)?;
            next.lights.retain(|l| l.id != *id);
            layers::remove_node(&mut next.layers, &LayerRef::Light { id: *id });
        }
        Action::UpdateLight { id, patch } => {
            update_light(&mut next, *id, patch)?;
        }
        Action::DuplicateLabel { id } => {
            duplicate_label_impl(&mut next, *id)?;
        }
        Action::AddLayerGroup { parent } => {
            add_layer_group_impl(&mut next, *parent)?;
        }
        Action::GroupLayer { node } => {
            group_layer_impl(&mut next, node)?;
        }
        Action::UpdateLayerGroup { id, patch } => {
            update_layer_group_impl(&mut next, *id, patch)?;
        }
        Action::UngroupLayer { id } => {
            ungroup_layer_impl(&mut next, *id)?;
        }
        Action::DeleteLayerGroup { id } => {
            delete_layer_group_impl(&mut next, *id)?;
        }
        Action::MoveLayer { node, parent, index } => {
            move_layer_impl(&mut next, node, *parent, *index)?;
        }
        Action::UpdateLayer { node, patch } => {
            update_layer_impl(&mut next, node, patch)?;
        }
    }
    Ok(next)
}

/// Finds the top-face part under a normalized top-view point.
pub fn pick(project: &Project, u: f32, v: f32) -> Option<Selection> {
    if !u.is_finite() || !v.is_finite() {
        return None;
    }
    let enc = &project.enclosure;
    if !(enc.w > 0.0) || !(enc.d > 0.0) || !enc.w.is_finite() || !enc.d.is_finite() {
        return None;
    }
    let ppm = px_per_mm(enc.w, enc.d);
    if !ppm.is_finite() || ppm <= 0.0 {
        return None;
    }
    let wx = (u - 0.5) * 1024.0 / ppm;
    let wz = (v - 0.5) * 750.0 / ppm;
    let flags = layers::effective_flags(project);
    let mut best: Option<(u64, f32)> = None;
    for part in &project.parts {
        if flags.hidden_parts.contains(&part.id) || flags.locked_parts.contains(&part.id) {
            continue;
        }
        let px = match part.kind {
            PartKind::Jack => {
                if part.side < 0 {
                    -enc.w * 0.5
                } else {
                    enc.w * 0.5
                }
            }
            _ => part.x,
        };
        let s = part.scale.clamp(0.5, 2.0);
        let r = match part.kind {
            PartKind::Knob => components::part_size(part) * 0.5,
            PartKind::Footswitch => 14.0 * s,
            PartKind::Jack => 12.0,
            PartKind::Toggle => 8.0 * s,
            PartKind::Led => 8.0,
            PartKind::Asset => part.size * part.asset_aspect.max(1.0) * 0.5 + 2.0,
        };
        let dx = wx - px;
        let dz = wz - part.z;
        let d = (dx * dx + dz * dz).sqrt();
        if d <= r.max(6.0) {
            if best.map(|(_, bd)| d < bd).unwrap_or(true) {
                best = Some((part.id, d));
            }
        }
    }
    // Scene lights float above the pedal; their top-view gizmo projects at (x, z).
    let mut best_light: Option<(u64, f32)> = None;
    for light in &project.lights {
        if flags.hidden_lights.contains(&light.id) || flags.locked_lights.contains(&light.id) {
            continue;
        }
        let dx = wx - light.x;
        let dz = wz - light.z;
        let d = (dx * dx + dz * dz).sqrt();
        if d <= 6.0 {
            if best_light.map(|(_, bd)| d < bd).unwrap_or(true) {
                best_light = Some((light.id, d));
            }
        }
    }
    if let Some((light_id, light_d)) = best_light {
        if best.map(|(_, part_d)| light_d <= part_d).unwrap_or(true) {
            return Some(Selection::Light { id: light_id });
        }
    }
    best.map(|(id, _)| Selection::Part { id })
}

