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
    brass_color, hex, ArtFit, Enclosure, EnclosureArt, EnclosureMaterial, Finish, Gradient,
    GradientStop, GroupKind, Label, LayerGroup, LayerNode, LayerRef, Light, LightKind, Part, PartKind,
    Project, TextAlign, TextTransform, ENCLOSURE_PRESETS, FONT_COUNT, MAX_COLOR_TAG,
};

/// Which paint slot of a part a gradient edit targets.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum GradientSlot {
    Color,
    Aux,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    SetProjectName { name: String },
    ApplyPreset { preset: String },
    SetEnclosure { patch: EnclosurePatch },
    /// Set or clear the enclosure colour gradient paint (None = solid colour).
    SetEnclosureGradient { gradient: Option<Gradient> },
    /// Attach or replace the enclosure artwork (UV-wrapped PNG).
    SetEnclosureArt { art: EnclosureArt },
    /// Change how the existing artwork is fitted, rotated or bled onto the walls.
    UpdateEnclosureArt { patch: ArtPatch },
    /// Remove the enclosure artwork and return to the plain enclosure material.
    ClearEnclosureArt,
    /// Update the special background / studio floor layer.
    SetBackground { patch: BackgroundPatch },
    /// Set or clear the background gradient paint (None = solid colour).
    SetBackgroundGradient { gradient: Option<Gradient> },
    /// Attach or replace the background image (PNG).
    SetBackgroundImage { art: EnclosureArt },
    /// Change how the background image is fitted or rotated.
    UpdateBackgroundImage { patch: ArtPatch },
    /// Remove the background image.
    ClearBackgroundImage,
    AddPart {
        kind: PartKind,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        x: Option<f32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        z: Option<f32>,
    },
    AddLabel {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        x: Option<f32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        z: Option<f32>,
    },
    DuplicatePart { id: u64 },
    DeletePart { id: u64 },
    MovePart { id: u64, x: f32, z: f32 },
    UpdatePart { id: u64, patch: PartPatch },
    /// Apply several part patches atomically (group move/resize/rotate).
    UpdateParts { updates: Vec<PartUpdate> },
    /// Set or clear one of a part's gradient paints (None = solid colour).
    SetPartGradient { id: u64, slot: GradientSlot, gradient: Option<Gradient> },
    /// Swap the part between the built-in procedural hardware and a standard component model.
    SetComponent { id: u64, component: String },
    /// Reset this part's size/scale/pointer to the default values.
    ResetPartSize { id: u64 },
    /// Reset every part's size/scale/pointer to the default values.
    ResetAllSizes,
    /// Import an SVG or transparent PNG and add it as a new Asset part.
    AddAsset {
        path: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        x: Option<f32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        z: Option<f32>,
    },
    /// Replace the image of an existing Asset part.
    ReplaceAsset { id: u64, path: String },
    /// Add an Asset part from the built-in symbol library.
    AddSymbol {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        x: Option<f32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        z: Option<f32>,
    },
    DeleteLabel { id: u64 },
    UpdateLabel { id: u64, patch: LabelPatch },
    /// Set or clear the label ink gradient paint (None = solid colour).
    SetLabelGradient { id: u64, gradient: Option<Gradient> },
    /// Set or clear the custom font used by a label.
    SetLabelFont { id: u64, file: Option<String>, name: Option<String> },
    /// Add a scene light object (not part of the pedal geometry).
    AddLight {
        kind: LightKind,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        x: Option<f32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        z: Option<f32>,
    },
    DuplicateLight { id: u64 },
    DeleteLight { id: u64 },
    UpdateLight { id: u64, patch: LightPatch },
    DuplicateLabel { id: u64 },
    /// Create an empty group at the top of `parent` (None = project root).
    AddLayerGroup { parent: Option<u64> },
    /// Wrap one existing layer node in a new group at the same position.
    GroupLayer { node: LayerRef },
    /// Wrap several existing layer nodes in a new group at the topmost node's position.
    GroupLayers {
        nodes: Vec<LayerRef>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        #[serde(default)]
        group_type: GroupKind,
    },
    /// Paste copies of parts with fresh ids, names and offset positions.
    PasteParts { parts: Vec<Part> },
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
    pub dial_scale_style: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dial_scale_steps: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dial_scale_labels: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dial_scale_size: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dial_scale_color: Option<[f32; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fader_scale_style: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fader_scale_steps: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fader_scale_labels: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fader_scale_size: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fader_scale_color: Option<[f32; 3]>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PartUpdate {
    pub id: u64,
    pub patch: PartPatch,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_weight: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub strikethrough: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letter_spacing: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_height: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_align: Option<TextAlign>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_transform: Option<TextTransform>,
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
    /// Horizontal pan of the artwork across the box net, in millimetres.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset_x: Option<f32>,
    /// Vertical pan of the artwork across the box net, in millimetres.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offset_y: Option<f32>,
    /// Resize multiplier on top of the chosen fit (1 = fit as chosen).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<f32>,
}

/// Largest magnitude allowed for the artwork pan offsets, in millimetres.
pub const MAX_ART_OFFSET: f32 = 600.0;
/// Smallest allowed artwork resize multiplier.
pub const MIN_ART_SCALE: f32 = 0.05;
/// Largest allowed artwork resize multiplier.
pub const MAX_ART_SCALE: f32 = 8.0;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct BackgroundPatch {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<[f32; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub floor: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadow: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visible: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Selection {
    Part { id: u64 },
    Label { id: u64 },
    Light { id: u64 },
    Enclosure,
    Background,
}

// ----------------------------------------------------------------------------- helpers

fn finite(v: f32, what: &str) -> Result<f32, String> {
    if v.is_finite() {
        Ok(v)
    } else {
        Err(format!("{what} must be finite"))
    }
}

fn optional_finite(v: Option<f32>, what: &str) -> Result<Option<f32>, String> {
    match v {
        Some(value) => Ok(Some(finite(value, what)?)),
        None => Ok(None),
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
            let m = if part.component.is_empty() {
                6.0
            } else {
                (components::part_size(part) * 0.5 + 1.0).max(6.0)
            };
            part.x = segment_clamp(part.x, -ew * 0.5 + m, ew * 0.5 - m);
            part.z = segment_clamp(part.z, -ed * 0.5 + m, ed * 0.5 - m);
        }
        PartKind::Footswitch => {
            let s = part.scale.clamp(0.5, 2.0);
            part.x = segment_clamp(part.x, -ew * 0.5 + 16.0 * s, ew * 0.5 - 16.0 * s);
            part.z = segment_clamp(part.z, -ed * 0.5 + 24.0 * s, ed * 0.5 - 16.0 * s);
        }
        PartKind::Jack => {
            let mode = crate::model::jack_mode(part.side);
            // Legacy projects stored jacks as x = 0 with only a side sign.
            if mode != 0 && part.x.abs() < 1e-4 && part.z.abs() < ed * 0.5 - 1e-4 {
                part.x = if mode < 0 { -ew * 0.5 } else { ew * 0.5 };
            }
            let (x, z, _) =
                crate::model::project_jack_position(mode, part.x, part.z, ew, ed);
            part.x = x;
            part.z = z;
            part.side = mode;
        }
        PartKind::Asset => {
            let w = part.size * part.asset_aspect.max(0.05);
            let m = w.max(part.size) * 0.5 + 1.0;
            part.x = segment_clamp(part.x, -ew * 0.5 + m, ew * 0.5 - m);
            part.z = segment_clamp(part.z, -ed * 0.5 + m, ed * 0.5 - m);
        }
        PartKind::Slider => {
            let (hw, hl) = components::slider_footprint(part).unwrap_or((8.0, 36.0));
            part.x = segment_clamp(part.x, -ew * 0.5 + hw + 1.0, ew * 0.5 - hw - 1.0);
            part.z = segment_clamp(part.z, -ed * 0.5 + hl + 1.0, ed * 0.5 - hl - 1.0);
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
            color_gradient: None,
            aux_gradient: None,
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
            dial_scale_style: 0,
            dial_scale_steps: 10,
            dial_scale_labels: true,
            dial_scale_size: 1.0,
            dial_scale_color: None,
            fader_scale_style: 0,
            fader_scale_steps: 10,
            fader_scale_labels: true,
            fader_scale_size: 1.0,
            fader_scale_color: None,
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
            color_gradient: None,
            aux_gradient: None,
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
            dial_scale_style: 0,
            dial_scale_steps: 10,
            dial_scale_labels: true,
            dial_scale_size: 1.0,
            dial_scale_color: None,
            fader_scale_style: 0,
            fader_scale_steps: 10,
            fader_scale_labels: true,
            fader_scale_size: 1.0,
            fader_scale_color: None,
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
            color_gradient: None,
            aux_gradient: None,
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
            dial_scale_style: 0,
            dial_scale_steps: 10,
            dial_scale_labels: true,
            dial_scale_size: 1.0,
            dial_scale_color: None,
            fader_scale_style: 0,
            fader_scale_steps: 10,
            fader_scale_labels: true,
            fader_scale_size: 1.0,
            fader_scale_color: None,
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
            color_gradient: None,
            aux_gradient: None,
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
            dial_scale_style: 0,
            dial_scale_steps: 10,
            dial_scale_labels: true,
            dial_scale_size: 1.0,
            dial_scale_color: None,
            fader_scale_style: 0,
            fader_scale_steps: 10,
            fader_scale_labels: true,
            fader_scale_size: 1.0,
            fader_scale_color: None,
            indicator_ticks: false,
            indicator_minmax: false,
            indicator_steps: 10,
            visible: true,
            locked: false,
            color_tag: 0,
        },
        PartKind::Jack => {
            let jack_count = project.parts.iter().filter(|p| p.kind == PartKind::Jack).count();
            let has_left = project
                .parts
                .iter()
                .any(|p| p.kind == PartKind::Jack && p.side < 0);
            let has_right = project
                .parts
                .iter()
                .any(|p| p.kind == PartKind::Jack && p.side > 0);
            let (side, name) = if !has_left {
                (-1, "Input jack".to_string())
            } else if !has_right {
                (1, "Output jack".to_string())
            } else {
                (0, format!("Jack {}", jack_count + 1))
            };
            let wall_x = if side < 0 {
                -project.enclosure.w * 0.5
            } else {
                project.enclosure.w * 0.5
            };
            Part {
                id: 0,
                kind,
                name,
                x: wall_x,
                z: 12.0,
                size: 0.0,
                style: 0,
                finish: Finish::Brass,
                color: brass_color(),
                aux_color: [0.02, 0.02, 0.02],
                color_gradient: None,
                aux_gradient: None,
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
                dial_scale_style: 0,
                dial_scale_steps: 10,
                dial_scale_labels: true,
                dial_scale_size: 1.0,
                dial_scale_color: None,
                fader_scale_style: 0,
                fader_scale_steps: 10,
                fader_scale_labels: true,
                fader_scale_size: 1.0,
                fader_scale_color: None,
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
            color_gradient: None,
            aux_gradient: None,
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
            dial_scale_style: 0,
            dial_scale_steps: 10,
            dial_scale_labels: true,
            dial_scale_size: 1.0,
            dial_scale_color: None,
            fader_scale_style: 0,
            fader_scale_steps: 10,
            fader_scale_labels: true,
            fader_scale_size: 1.0,
            fader_scale_color: None,
            indicator_ticks: false,
            indicator_minmax: false,
            indicator_steps: 10,
            visible: true,
            locked: false,
            color_tag: 0,
        },
        PartKind::Slider => Part {
            id: 0,
            kind,
            name: format!("Slider {}", count + 1),
            x: 0.0,
            z: 0.0,
            size: 0.0,
            style: 0,
            finish: Finish::Nickel,
            color: hex(0x24262a),
            aux_color: hex(0xf4f1ea),
            color_gradient: None,
            aux_gradient: None,
            on: false,
            side: 0,
            value: 0.5,
            component: components::DEFAULT_SLIDER_COMPONENT.to_string(),
            embed: 2.0,
            scale: 1.0,
            pointer_scale: 1.0,
            cap_top_color: true,
            color_metallic: 0.0,
            color_roughness: 0.42,
            aux_metallic: 0.0,
            aux_roughness: 0.4,
            rotation: 0.0,
            asset_data: String::new(),
            asset_aspect: 1.0,
            indicator_style: 0,
            dial_scale_style: 0,
            dial_scale_steps: 10,
            dial_scale_labels: true,
            dial_scale_size: 1.0,
            dial_scale_color: None,
            fader_scale_style: 0,
            fader_scale_steps: 10,
            fader_scale_labels: true,
            fader_scale_size: 1.0,
            fader_scale_color: None,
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

fn set_background(project: &mut Project, patch: &BackgroundPatch) -> Result<(), String> {
    let paint_edit = patch.color.is_some() || patch.floor.is_some() || patch.shadow.is_some();
    if paint_edit {
        ensure_background_editable(project)?;
    }
    let bg = &mut project.background;
    if let Some(visible) = patch.visible {
        bg.visible = visible;
    }
    if let Some(locked) = patch.locked {
        bg.locked = locked;
    }
    if let Some(color) = patch.color {
        bg.color = rgb_finite(color, "background colour")?;
    }
    if let Some(floor) = patch.floor {
        bg.floor = floor;
    }
    if let Some(shadow) = patch.shadow {
        bg.shadow = finite(shadow, "shadow strength")?.clamp(0.0, 1.0);
    }
    Ok(())
}

/// Clamps and sorts gradient stops; returns an error when fewer than two exist.
pub fn normalize_gradient(gradient: &Gradient) -> Result<Gradient, String> {
    let mut stops: Vec<GradientStop> = Vec::new();
    for (i, stop) in gradient.stops.iter().enumerate() {
        let position = finite(stop.position, &format!("gradient stop {i} position"))?.clamp(0.0, 100.0);
        let color = rgb_finite(stop.color, &format!("gradient stop {i} colour"))?;
        stops.push(GradientStop { position, color });
    }
    if stops.len() < 2 {
        return Err("A gradient needs at least two colour stops".into());
    }
    stops.truncate(8);
    stops.sort_by(|a, b| a.position.total_cmp(&b.position));
    let angle = finite(gradient.angle, "gradient angle")?.rem_euclid(360.0);
    Ok(Gradient { kind: gradient.kind, angle, stops })
}

fn normalize_optional_gradient(gradient: Option<Gradient>) -> Result<Option<Gradient>, String> {
    gradient.as_ref().map(normalize_gradient).transpose()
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
    if !art.offset_x.is_finite() || !art.offset_y.is_finite() {
        return Err("Artwork position must be a finite number.".into());
    }
    if !art.scale.is_finite() || art.scale <= 0.0 {
        return Err("Artwork size must be a positive finite number.".into());
    }
    let name = cap_chars(art.name.trim(), 96);
    Ok(EnclosureArt {
        name: if name.is_empty() { art.file.clone() } else { name },
        offset_x: art.offset_x.clamp(-MAX_ART_OFFSET, MAX_ART_OFFSET),
        offset_y: art.offset_y.clamp(-MAX_ART_OFFSET, MAX_ART_OFFSET),
        scale: art.scale.clamp(MIN_ART_SCALE, MAX_ART_SCALE),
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
            let next_mode = if side < 0.0 {
                -1
            } else if side > 0.0 {
                1
            } else {
                0
            };
            let old_mode = crate::model::jack_mode(part.side);
            if next_mode != old_mode {
                let (ew, ed) = (enc.w, enc.d);
                let hd = ed * 0.5;
                let z = segment_clamp(
                    part.z,
                    -hd + crate::model::JACK_WALL_MARGIN,
                    hd - crate::model::JACK_WALL_MARGIN,
                );
                match next_mode {
                    -1 => {
                        part.side = -1;
                        part.x = -ew * 0.5;
                        part.z = z;
                    }
                    1 => {
                        part.side = 1;
                        part.x = ew * 0.5;
                        part.z = z;
                    }
                    _ => {
                        if old_mode != 0
                            && part.x.abs() < 1e-4
                            && part.z.abs() < ed * 0.5 - 1e-4
                        {
                            part.x = if old_mode < 0 { -ew * 0.5 } else { ew * 0.5 };
                        }
                        part.side = 0;
                    }
                }
            } else {
                part.side = next_mode;
            }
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
    if let Some(v) = patch.dial_scale_style {
        part.dial_scale_style = finite(v, "dial scale style")?
            .clamp(0.0, crate::scales::MAX_DIAL_SCALE_STYLE as f32)
            .round() as u8;
    }
    if let Some(v) = patch.dial_scale_steps {
        part.dial_scale_steps = finite(v, "dial scale steps")?
            .clamp(
                crate::scales::SCALE_STEPS_MIN as f32,
                crate::scales::SCALE_STEPS_MAX as f32,
            )
            .round() as u8;
    }
    if let Some(v) = patch.dial_scale_labels {
        part.dial_scale_labels = v;
    }
    if let Some(v) = patch.dial_scale_size {
        part.dial_scale_size = finite(v, "dial scale size")?.clamp(
            crate::scales::SCALE_SIZE_MIN,
            crate::scales::SCALE_SIZE_MAX,
        );
    }
    if let Some(v) = patch.dial_scale_color {
        part.dial_scale_color = Some(rgb_finite(v, "dial scale colour")?);
    }
    if let Some(v) = patch.fader_scale_style {
        part.fader_scale_style = finite(v, "fader scale style")?
            .clamp(0.0, crate::scales::MAX_FADER_SCALE_STYLE as f32)
            .round() as u8;
    }
    if let Some(v) = patch.fader_scale_steps {
        part.fader_scale_steps = finite(v, "fader scale steps")?
            .clamp(
                crate::scales::SCALE_STEPS_MIN as f32,
                crate::scales::SCALE_STEPS_MAX as f32,
            )
            .round() as u8;
    }
    if let Some(v) = patch.fader_scale_labels {
        part.fader_scale_labels = v;
    }
    if let Some(v) = patch.fader_scale_size {
        part.fader_scale_size = finite(v, "fader scale size")?.clamp(
            crate::scales::SCALE_SIZE_MIN,
            crate::scales::SCALE_SIZE_MAX,
        );
    }
    if let Some(v) = patch.fader_scale_color {
        part.fader_scale_color = Some(rgb_finite(v, "fader scale colour")?);
    }
    part.indicator_style = components::constrain_indicator_style(&part.component, part.indicator_style);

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
        PartKind::Slider | PartKind::Jack => {}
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
        if part.kind == PartKind::Slider {
            // Sliders have no procedural fallback: an empty selection resets to the default model.
            let def = components::component_def(components::DEFAULT_SLIDER_COMPONENT)
                .ok_or_else(|| "No slider component model available".to_string())?;
            part.component = def.id.to_string();
            part.embed = def.default_embed;
            clamp_part(&enc, part);
            return Ok(());
        }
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
        label.font = font.clamp(0.0, (FONT_COUNT - 1) as f32).round() as u8;
        label.font_file = None;
        label.font_name = None;
    }
    if let Some(weight) = patch.font_weight {
        let weight = finite(weight, "font_weight")?;
        label.font_weight = if weight <= 0.0 {
            0
        } else {
            weight.clamp(100.0, 900.0).round() as u16
        };
    }
    if let Some(v) = patch.italic {
        label.italic = v;
    }
    if let Some(v) = patch.underline {
        label.underline = v;
    }
    if let Some(v) = patch.strikethrough {
        label.strikethrough = v;
    }
    if let Some(v) = patch.letter_spacing {
        label.letter_spacing = finite(v, "letter_spacing")?.clamp(-0.2, 1.0);
    }
    if let Some(v) = patch.line_height {
        label.line_height = finite(v, "line_height")?.clamp(0.5, 3.0);
    }
    if let Some(v) = patch.text_align {
        label.text_align = v;
    }
    if let Some(v) = patch.text_transform {
        label.text_transform = v;
    }
    Ok(())
}

fn set_label_font(
    project: &mut Project,
    id: u64,
    file: Option<&str>,
    name: Option<&str>,
) -> Result<(), String> {
    ensure_label_editable(project, id)?;
    let label = project
        .labels
        .iter_mut()
        .find(|l| l.id == id)
        .ok_or_else(|| "Label not found".to_string())?;
    match file {
        Some(file) => {
            if !crate::font::valid_file_name(file) {
                return Err("Invalid font file".into());
            }
            label.font_file = Some(file.to_string());
            let trimmed = name.unwrap_or("").trim();
            label.font_name = if trimmed.is_empty() {
                None
            } else {
                Some(cap_chars(trimmed, 80))
            };
        }
        None => {
            label.font_file = None;
            label.font_name = None;
        }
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

fn ensure_background_editable(project: &Project) -> Result<(), String> {
    if project.background.locked {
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
        group_type: GroupKind::Organize,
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
        group_type: GroupKind::Organize,
        name,
        collapsed: false,
        visible: true,
        locked: false,
        color_tag: 0,
        children: vec![removed],
    };
    layers::insert_node(&mut project.layers, parent, index, LayerNode::Group { group })
}

fn group_layers_impl(
    project: &mut Project,
    nodes: &[LayerRef],
    name: Option<&str>,
    group_type: GroupKind,
) -> Result<(), String> {
    let mut unique: Vec<LayerRef> = Vec::new();
    for node in nodes {
        if !unique.contains(node) {
            unique.push(*node);
        }
    }
    if unique.is_empty() {
        return Err("Select at least one layer to group".into());
    }
    for node in &unique {
        if layers::locate(&project.layers, node).is_none() {
            return Err("Layer not found".to_string());
        }
    }

    // A selected group already carries its selected descendants; drop the
    // nested refs so they are not pulled out of their parent.
    let selected_groups: Vec<u64> = unique
        .iter()
        .filter_map(|node| match node {
            LayerRef::Group { id } => Some(*id),
            _ => None,
        })
        .collect();
    let mut selected: Vec<LayerRef> = unique
        .into_iter()
        .filter(|node| {
            !layers::ancestor_group_ids(&project.layers, node)
                .iter()
                .any(|id| selected_groups.contains(id))
        })
        .collect();
    let order = layers::tree_refs(&project.layers);
    selected.sort_by_key(|node| {
        order
            .iter()
            .position(|candidate| candidate == node)
            .unwrap_or(usize::MAX)
    });

    let (parent, index) = layers::locate(&project.layers, &selected[0])
        .ok_or_else(|| "Layer not found".to_string())?;
    let group_id = layers::next_group_id(&project.layers);
    let group_name = name
        .map(|value| value.trim())
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().take(80).collect::<String>())
        .unwrap_or_else(|| layers::next_group_name(&project.layers));

    let mut children = Vec::with_capacity(selected.len());
    for node in &selected {
        let removed = layers::remove_node(&mut project.layers, node)
            .ok_or_else(|| "Layer not found".to_string())?;
        children.push(removed);
    }
    let group = LayerGroup {
        id: group_id,
        group_type,
        name: group_name,
        collapsed: false,
        visible: true,
        locked: false,
        color_tag: 0,
        children,
    };
    layers::insert_node(&mut project.layers, parent, index, LayerNode::Group { group })
}

fn paste_parts_impl(project: &mut Project, parts: &[Part]) -> Result<(), String> {
    let enclosure = project.enclosure.clone();
    let mut new_ids = Vec::with_capacity(parts.len());
    for source in parts {
        let mut copy = source.clone();
        copy.id = alloc_id(project);
        copy.name = format!("{} copy", source.name);
        copy.x += 3.0;
        copy.z += 3.0;
        copy.locked = false;
        clamp_part(&enclosure, &mut copy);
        let id = copy.id;
        project.parts.push(copy);
        new_ids.push(id);
    }
    // Insert in reverse so the pasted order matches the clipboard order at the
    // top of the Parts group.
    for id in new_ids.into_iter().rev() {
        layers::insert_new_item(project, LayerNode::Part { id }, "Parts");
    }
    Ok(())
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
        Action::SetEnclosureGradient { gradient } => {
            next.enclosure.gradient = normalize_optional_gradient(gradient.clone())?;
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
                if let Some(offset_x) = patch.offset_x {
                    if !offset_x.is_finite() {
                        return Err("Artwork position must be a finite number.".into());
                    }
                    art.offset_x = offset_x.clamp(-MAX_ART_OFFSET, MAX_ART_OFFSET);
                }
                if let Some(offset_y) = patch.offset_y {
                    if !offset_y.is_finite() {
                        return Err("Artwork position must be a finite number.".into());
                    }
                    art.offset_y = offset_y.clamp(-MAX_ART_OFFSET, MAX_ART_OFFSET);
                }
                if let Some(scale) = patch.scale {
                    if !scale.is_finite() || scale <= 0.0 {
                        return Err("Artwork size must be a positive finite number.".into());
                    }
                    art.scale = scale.clamp(MIN_ART_SCALE, MAX_ART_SCALE);
                }
                next.enclosure.art = Some(art);
            }
        }
        Action::ClearEnclosureArt => {
            next.enclosure.art = None;
        }
        Action::SetBackground { patch } => {
            set_background(&mut next, patch)?;
        }
        Action::SetBackgroundGradient { gradient } => {
            ensure_background_editable(&next)?;
            next.background.gradient = normalize_optional_gradient(gradient.clone())?;
        }
        Action::SetBackgroundImage { art } => {
            ensure_background_editable(&next)?;
            let mut art = validate_art(art.clone())?;
            art.wrap_sides = false;
            next.background.image = Some(art);
        }
        Action::UpdateBackgroundImage { patch } => {
            ensure_background_editable(&next)?;
            if let Some(mut art) = next.background.image.clone() {
                if let Some(fit) = patch.fit {
                    art.fit = fit;
                }
                if let Some(rotation) = patch.rotation {
                    if !matches!(rotation, 0 | 90 | 180 | 270) {
                        return Err("Image rotation must be 0, 90, 180 or 270 degrees".into());
                    }
                    art.rotation = rotation;
                }
                next.background.image = Some(art);
            }
        }
        Action::ClearBackgroundImage => {
            ensure_background_editable(&next)?;
            next.background.image = None;
        }
        Action::AddPart { kind, x, z } => {
            let px = optional_finite(*x, "x")?;
            let pz = optional_finite(*z, "z")?;
            add_part(&mut next, *kind)?;
            let enc = next.enclosure.clone();
            if let Some(part) = next.parts.last_mut() {
                if let Some(value) = px {
                    part.x = value;
                }
                if let Some(value) = pz {
                    part.z = value;
                }
                clamp_part(&enc, part);
            }
            if let Some(part) = next.parts.last() {
                let id = part.id;
                layers::insert_new_item(&mut next, LayerNode::Part { id }, "Parts");
            }
        }
        Action::AddLabel { x, z } => {
            let px = optional_finite(*x, "x")?;
            let pz = optional_finite(*z, "z")?;
            let n = next.labels.len();
            let id = alloc_id(&mut next);
            next.labels.push(Label {
                id,
                text: "LABEL".into(),
                x: px.unwrap_or(0.0),
                z: pz.unwrap_or((n as f32) * 6.0),
                size: 2.2,
                color: hex(0x0a0806),
                gradient: None,
                rotation: 0.0,
                font: 0,
                font_file: None,
                font_name: None,
                font_weight: 0,
                italic: false,
                underline: false,
                strikethrough: false,
                letter_spacing: 0.0,
                line_height: 1.2,
                text_align: TextAlign::Center,
                text_transform: TextTransform::None,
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
            part.x = x;
            part.z = z;
            clamp_part(&enc, part);
        }
        Action::UpdatePart { id, patch } => {
            update_part(&mut next, *id, patch)?;
        }
        Action::UpdateParts { updates } => {
            for update in updates {
                update_part(&mut next, update.id, &update.patch)?;
            }
        }
        Action::SetPartGradient { id, slot, gradient } => {
            ensure_part_editable(&next, *id)?;
            let part = next
                .parts
                .iter_mut()
                .find(|p| p.id == *id)
                .ok_or_else(|| "Part not found".to_string())?;
            let normalized = normalize_optional_gradient(gradient.clone())?;
            match slot {
                GradientSlot::Color => part.color_gradient = normalized,
                GradientSlot::Aux => part.aux_gradient = normalized,
            }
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
        Action::AddAsset { path, x, z } => {
            let px = optional_finite(*x, "x")?;
            let pz = optional_finite(*z, "z")?;
            let loaded = crate::asset::load_asset_file(std::path::Path::new(path))?;
            let count = next.parts.iter().filter(|p| p.kind == PartKind::Asset).count();
            let id = alloc_id(&mut next);
            let mut part = Part {
                id,
                kind: PartKind::Asset,
                name: if loaded.name.trim().is_empty() { format!("Asset {}", count + 1) } else { loaded.name.chars().take(60).collect() },
                x: px.unwrap_or(0.0),
                z: pz.unwrap_or(0.0),
                size: 8.0,
                style: 0,
                finish: Finish::Brass,
                color: hex(0x111111),
                aux_color: hex(0xd8d0bd),
                color_gradient: None,
                aux_gradient: None,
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
                dial_scale_style: 0,
                dial_scale_steps: 10,
                dial_scale_labels: true,
                dial_scale_size: 1.0,
                dial_scale_color: None,
                fader_scale_style: 0,
                fader_scale_steps: 10,
                fader_scale_labels: true,
                fader_scale_size: 1.0,
                fader_scale_color: None,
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
        Action::AddSymbol { id, x, z } => {
            let px = optional_finite(*x, "x")?;
            let pz = optional_finite(*z, "z")?;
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
                x: px.unwrap_or(0.0),
                z: pz.unwrap_or(0.0),
                size: 8.0,
                style: 0,
                finish: Finish::Brass,
                color: hex(0x111111),
                aux_color: hex(0xd8d0bd),
                color_gradient: None,
                aux_gradient: None,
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
                dial_scale_style: 0,
                dial_scale_steps: 10,
                dial_scale_labels: true,
                dial_scale_size: 1.0,
                dial_scale_color: None,
                fader_scale_style: 0,
                fader_scale_steps: 10,
                fader_scale_labels: true,
                fader_scale_size: 1.0,
                fader_scale_color: None,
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
        Action::SetLabelGradient { id, gradient } => {
            ensure_label_editable(&next, *id)?;
            let label = next
                .labels
                .iter_mut()
                .find(|l| l.id == *id)
                .ok_or_else(|| "Label not found".to_string())?;
            label.gradient = normalize_optional_gradient(gradient.clone())?;
        }
        Action::SetLabelFont { id, file, name } => {
            set_label_font(&mut next, *id, file.as_deref(), name.as_deref())?;
        }
        Action::AddLight { kind, x, z } => {
            let px = optional_finite(*x, "x")?;
            let pz = optional_finite(*z, "z")?;
            add_light(&mut next, *kind);
            if let Some(light) = next.lights.last_mut() {
                if let Some(value) = px {
                    light.x = value;
                }
                if let Some(value) = pz {
                    light.z = value;
                }
                clamp_light(light);
            }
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
        Action::GroupLayers { nodes, name, group_type } => {
            group_layers_impl(&mut next, nodes, name.as_deref(), *group_type)?;
        }
        Action::PasteParts { parts } => {
            paste_parts_impl(&mut next, parts)?;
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
        let (px, pz) = match part.kind {
            PartKind::Jack => crate::model::jack_center(part, enc),
            _ => (part.x, part.z),
        };
        let dx = wx - px;
        let dz = wz - pz;
        let score = match part.kind {
            PartKind::Slider => {
                let (hw, hl) = components::slider_footprint(part).unwrap_or((8.0, 36.0));
                let half_w = hw + 2.0;
                let half_l = hl + 2.0;
                if dx.abs() > half_w || dz.abs() > half_l {
                    continue;
                }
                (dx.abs() / half_w).max(dz.abs() / half_l)
            }
            _ => {
                let s = part.scale.clamp(0.5, 2.0);
                let r = match part.kind {
                    PartKind::Knob => components::part_size(part) * 0.5,
                    PartKind::Footswitch => 14.0 * s,
                    PartKind::Jack => 12.0,
                    PartKind::Toggle => 8.0 * s,
                    PartKind::Led => {
                        if part.component.is_empty() {
                            8.0
                        } else {
                            (components::part_size(part) * 0.5).max(8.0)
                        }
                    }
                    PartKind::Asset => part.size * part.asset_aspect.max(1.0) * 0.5 + 2.0,
                    PartKind::Slider => 0.0,
                };
                let d = (dx * dx + dz * dz).sqrt();
                if d > r.max(6.0) {
                    continue;
                }
                d / r.max(6.0)
            }
        };
        if best.map(|(_, bs)| score < bs).unwrap_or(true) {
            best = Some((part.id, score));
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{default_project, BackgroundGradient};
    use serde_json::json;

    fn apply_ok(project: &Project, action: Action) -> Project {
        apply(project, &action).expect("action should succeed")
    }

    #[test]
    fn default_project_has_unique_stable_ids() {
        let p = default_project();
        assert_eq!(p.schema_version, 1);
        assert_eq!(p.parts.len(), 8);
        assert_eq!(p.labels.len(), 6);
        let mut ids: Vec<u64> = p.parts.iter().map(|x| x.id).chain(p.labels.iter().map(|l| l.id)).collect();
        ids.sort_unstable();
        assert_eq!(ids, (1..=14).collect::<Vec<u64>>());
        assert_eq!(p.next_id, 15);
    }

    #[test]
    fn add_part_increments_next_id_and_uses_defaults() {
        let p = default_project();
        let next = apply_ok(&p, Action::AddPart { kind: PartKind::Knob, x: None, z: None });
        assert_eq!(next.parts.len(), 9);
        assert_eq!(next.next_id, 16);
        let knob = next.parts.last().unwrap();
        assert_eq!(knob.id, 15);
        assert_eq!(knob.kind, PartKind::Knob);
        assert_eq!(knob.name, "Knob 4");
        assert_eq!(knob.size, 17.0);
        assert_eq!(knob.style, 0);
        assert_eq!(knob.finish, Finish::Brass);
        assert_eq!(knob.color, hex(0x35605d));
        assert_eq!(knob.aux_color, hex(0xd8d0bd));
        assert!(!knob.on);
        assert_eq!(knob.side, 0);
        assert_eq!(knob.value, 0.5);
        assert_eq!((knob.x, knob.z), (-15.0, -26.0));

        let next = apply_ok(&p, Action::AddPart { kind: PartKind::Toggle, x: None, z: None });
        let toggle = next.parts.last().unwrap();
        assert_eq!(toggle.name, "Toggle 2");
        assert_eq!(toggle.size, 15.0);
        assert!(toggle.on);

        let next = apply_ok(&p, Action::AddPart { kind: PartKind::Led, x: None, z: None });
        let led = next.parts.last().unwrap();
        assert_eq!(led.name, "LED 2");
        assert_eq!(led.size, 6.0);
        assert_eq!(led.color, hex(0xff3b2f));
        assert_eq!(led.aux_color, hex(0x4a0b08));
        assert!(led.on);

        let next = apply_ok(&p, Action::AddPart { kind: PartKind::Footswitch, x: None, z: None });
        let fs = next.parts.last().unwrap();
        assert_eq!(fs.name, "Footswitch");
        assert_eq!(fs.size, 28.0);

        // Default project already has input and output jacks, so an extra jack
        // uses Any mode.
        let next = apply_ok(&p, Action::AddPart { kind: PartKind::Jack, x: None, z: None });
        let jack = next.parts.last().unwrap();
        assert_eq!(jack.name, "Jack 3");
        assert_eq!(jack.side, 0);
        assert_eq!(jack.x, 60.5 * 0.5);
        assert_eq!(jack.z, 12.0);
        assert_eq!(jack.color, brass_color());

        // Without any existing jack the first jack is the input jack.
        let mut empty = p.clone();
        empty.parts.retain(|x| x.kind != PartKind::Jack);
        let next = apply_ok(&empty, Action::AddPart { kind: PartKind::Jack, x: None, z: None });
        let jack = next.parts.last().unwrap();
        assert_eq!(jack.name, "Input jack");
        assert_eq!(jack.side, -1);
        assert_eq!(jack.x, -60.5 * 0.5);
    }

    #[test]
    fn add_part_clamps_to_small_enclosure() {
        let p = default_project();
        let small = apply_ok(&p, Action::ApplyPreset { preset: "1590A · 38.5 × 92.5 × 31".into() });
        let next = apply_ok(&small, Action::AddPart { kind: PartKind::Knob, x: None, z: None });
        let knob = next.parts.last().unwrap();
        let m = 17.0 * 0.5;
        assert!(knob.x <= 38.5 * 0.5 - m - 1.0 + 1e-4);
        assert!(knob.x >= -38.5 * 0.5 + m + 1.0 - 1e-4);
    }

    #[test]
    fn add_part_and_label_use_optional_placement() {
        let p = default_project();
        let next = apply_ok(
            &p,
            Action::AddPart { kind: PartKind::Knob, x: Some(5.0), z: Some(-7.0) },
        );
        let knob = next.parts.last().unwrap();
        assert_eq!((knob.x, knob.z), (5.0, -7.0));
        let next = apply_ok(
            &p,
            Action::AddLabel { x: Some(3.0), z: Some(9.0) },
        );
        let label = next.labels.last().unwrap();
        assert_eq!((label.x, label.z), (3.0, 9.0));
        let err = apply(
            &p,
            &Action::AddPart { kind: PartKind::Knob, x: Some(f32::NAN), z: None },
        )
        .unwrap_err();
        assert!(err.contains("x"));
    }

    #[test]
    fn add_label_appends_with_defaults() {
        let p = default_project();
        let next = apply_ok(&p, Action::AddLabel { x: None, z: None });
        assert_eq!(next.labels.len(), 7);
        assert_eq!(next.next_id, 16);
        let l = next.labels.last().unwrap();
        assert_eq!(l.id, 15);
        assert_eq!(l.text, "LABEL");
        assert_eq!(l.x, 0.0);
        assert_eq!(l.z, 36.0);
        assert_eq!(l.size, 2.2);
        assert_eq!(l.color, hex(0x0a0806));
        assert_eq!(l.rotation, 0.0);
        assert_eq!(l.font, 0);
    }

    #[test]
    fn duplicate_part_offsets_and_clamps() {
        let p = default_project();
        let next = apply_ok(&p, Action::DuplicatePart { id: 1 });
        assert_eq!(next.parts.len(), 9);
        assert_eq!(next.next_id, 16);
        let copy = next.parts.last().unwrap();
        assert_eq!(copy.id, 15);
        assert_eq!(copy.name, "Drive copy");
        assert_eq!(copy.kind, PartKind::Knob);
        assert_eq!(copy.x, -14.0);
        assert_eq!(copy.z, -36.0);

        // Move the knob to the right edge, then duplicate: the copy must clamp.
        let max_x = 60.5 * 0.5 - 17.0 * 0.5 - 1.0;
        let edged = apply_ok(&p, Action::MovePart { id: 1, x: 500.0, z: 500.0 });
        let copy = {
            let next = apply_ok(&edged, Action::DuplicatePart { id: 1 });
            next.parts.last().unwrap().clone()
        };
        assert!(copy.x <= max_x + 1e-4);
        assert_eq!(copy.x, edged.parts[0].x);
        assert_eq!(copy.z, edged.parts[0].z);

        let err = apply(&p, &Action::DuplicatePart { id: 999 }).unwrap_err();
        assert_eq!(err, "Part not found");
    }

    #[test]
    fn jack_placement_locks_input_to_left_half_and_output_to_right_half() {
        let p = default_project();
        // Input jack cannot cross to the right half; it projects to the left wall.
        let next = apply_ok(&p, Action::MovePart { id: 7, x: 25.0, z: 0.0 });
        let jack = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(jack.kind, PartKind::Jack);
        assert_eq!(jack.side, -1);
        assert_eq!(jack.x, -60.5 * 0.5);
        assert_eq!(jack.z, 0.0);

        // Input can sit on the left half of the top/bottom walls.
        let next = apply_ok(&p, Action::MovePart { id: 7, x: -5.0, z: -500.0 });
        let jack = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(jack.x, -5.0);
        assert_eq!(jack.z, -112.0 * 0.5);
        let next = apply_ok(&p, Action::MovePart { id: 7, x: -5.0, z: 500.0 });
        let jack = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(jack.x, -5.0);
        assert_eq!(jack.z, 112.0 * 0.5);
        // The half boundary prevents an input jack from crossing to the right.
        let next = apply_ok(&p, Action::MovePart { id: 7, x: 5.0, z: -500.0 });
        let jack = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(jack.x, 0.0);
        assert_eq!(jack.z, -112.0 * 0.5);

        // Along the left wall z clamps to -d/2+20 .. d/2-20.
        let next = apply_ok(&p, Action::MovePart { id: 7, x: -500.0, z: 500.0 });
        let jack = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(jack.x, -60.5 * 0.5);
        assert_eq!(jack.z, 112.0 * 0.5 - 20.0);
        let next = apply_ok(&p, Action::MovePart { id: 7, x: -500.0, z: -500.0 });
        let jack = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(jack.z, -112.0 * 0.5 + 20.0);

        // Output mirrors the input: right wall plus right halves of top/bottom.
        let next = apply_ok(&p, Action::MovePart { id: 8, x: 5.0, z: 500.0 });
        let jack = next.parts.iter().find(|x| x.id == 8).unwrap();
        assert_eq!(jack.x, 5.0);
        assert_eq!(jack.z, 112.0 * 0.5);
        let next = apply_ok(&p, Action::MovePart { id: 8, x: -25.0, z: 0.0 });
        let jack = next.parts.iter().find(|x| x.id == 8).unwrap();
        assert_eq!(jack.x, 60.5 * 0.5);
        assert_eq!(jack.z, 0.0);

        // Any mode can cross to any wall, including the opposite side.
        let any = apply_ok(
            &p,
            Action::UpdatePart {
                id: 7,
                patch: PartPatch {
                    side: Some(0.0),
                    ..Default::default()
                },
            },
        );
        let next = apply_ok(&any, Action::MovePart { id: 7, x: 500.0, z: 10.0 });
        let jack = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(jack.side, 0);
        assert_eq!(jack.x, 60.5 * 0.5);
        assert_eq!(jack.z, 10.0);
    }

    #[test]
    fn move_knob_clamps_to_enclosure_bounds() {
        let p = default_project();
        let max_x = 60.5 * 0.5 - 8.5 - 1.0;
        let max_z = 112.0 * 0.5 - 8.5 - 1.0;
        let next = apply_ok(&p, Action::MovePart { id: 1, x: 999.0, z: 999.0 });
        let part = next.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(part.x, max_x);
        assert_eq!(part.z, max_z);
        let next = apply_ok(&p, Action::MovePart { id: 1, x: -999.0, z: -999.0 });
        let part = next.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(part.x, -max_x);
        assert_eq!(part.z, -max_z);

        let err = apply(&p, &Action::MovePart { id: 1, x: f32::NAN, z: 0.0 }).unwrap_err();
        assert_eq!(err, "Position must be finite");
        let err = apply(&p, &Action::MovePart { id: 1, x: 0.0, z: f32::INFINITY }).unwrap_err();
        assert_eq!(err, "Position must be finite");
        let err = apply(&p, &Action::MovePart { id: 404, x: 0.0, z: 0.0 }).unwrap_err();
        assert_eq!(err, "Part not found");
    }

    #[test]
    fn preset_applies_dims_and_clamps_parts() {
        let p = default_project();
        let next = apply_ok(&p, Action::ApplyPreset { preset: "1590A · 38.5 × 92.5 × 31".into() });
        let enc = &next.enclosure;
        assert_eq!(enc.preset, "1590A · 38.5 × 92.5 × 31");
        assert_eq!((enc.w, enc.d, enc.h, enc.corner), (38.5, 92.5, 31.0, 3.6));
        // Drive knob was at x = -17 and must be clamped inside the narrower body.
        let drive = next.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(drive.x, -38.5 * 0.5 + 8.5 + 1.0);
        let level = next.parts.iter().find(|x| x.id == 3).unwrap();
        assert_eq!(level.x, 38.5 * 0.5 - 8.5 - 1.0);

        let err = apply(&p, &Action::ApplyPreset { preset: "Nope".into() }).unwrap_err();
        assert!(err.contains("Unknown enclosure preset"));
    }

    #[test]
    fn set_enclosure_custom_material_and_cream_colour() {
        let p = default_project();
        // Explicit dimensions mark the enclosure as custom.
        let next = apply_ok(
            &p,
            Action::SetEnclosure {
                patch: EnclosurePatch { w: Some(80.0), d: Some(120.0), ..Default::default() },
            },
        );
        assert_eq!(next.enclosure.preset, "Custom");
        assert_eq!(next.enclosure.w, 80.0);
        assert_eq!(next.enclosure.d, 120.0);

        // Clamp ranges.
        let next = apply_ok(
            &p,
            Action::SetEnclosure {
                patch: EnclosurePatch { w: Some(1.0), d: Some(9999.0), h: Some(1.0), corner: Some(50.0), ..Default::default() },
            },
        );
        assert_eq!((next.enclosure.w, next.enclosure.d, next.enclosure.h, next.enclosure.corner), (35.0, 200.0, 18.0, 10.0));

        // Cream without explicit colour resets the colour like the old UI.
        let next = apply_ok(
            &p,
            Action::SetEnclosure {
                patch: EnclosurePatch { material: Some(EnclosureMaterial::Cream), ..Default::default() },
            },
        );
        assert_eq!(next.enclosure.color, hex(0xc8bca8));
        // Cream with explicit colour keeps the explicit one.
        let next = apply_ok(
            &p,
            Action::SetEnclosure {
                patch: EnclosurePatch {
                    material: Some(EnclosureMaterial::Cream),
                    color: Some([0.1, 0.2, 0.3]),
                    ..Default::default()
                },
            },
        );
        assert_eq!(next.enclosure.color, [0.1, 0.2, 0.3]);

        // Preset inside the patch behaves like ApplyPreset.
        let next = apply_ok(
            &p,
            Action::SetEnclosure {
                patch: EnclosurePatch { preset: Some("125B · 66 × 121 × 36".into()), ..Default::default() },
            },
        );
        assert_eq!(next.enclosure.w, 66.0);
        assert_eq!(next.enclosure.d, 121.0);
        assert_eq!(next.enclosure.h, 36.0);
        assert_eq!(next.enclosure.corner, 4.6);
        assert_eq!(next.enclosure.preset, "125B · 66 × 121 × 36");

        let err = apply(
            &p,
            &Action::SetEnclosure { patch: EnclosurePatch { preset: Some("Bogus".into()), ..Default::default() } },
        )
        .unwrap_err();
        assert!(err.contains("Unknown enclosure preset"));

        let err = apply(
            &p,
            &Action::SetEnclosure { patch: EnclosurePatch { w: Some(f32::NAN), ..Default::default() } },
        )
        .unwrap_err();
        assert!(err.contains("finite"));

        // Material only leaves the preset untouched.
        let next = apply_ok(
            &p,
            Action::SetEnclosure {
                patch: EnclosurePatch { material: Some(EnclosureMaterial::Brushed), screws: Some(false), ..Default::default() },
            },
        );
        assert_eq!(next.enclosure.preset, p.enclosure.preset);
        assert_eq!(next.enclosure.material, EnclosureMaterial::Brushed);
        assert!(!next.enclosure.screws);
    }

    #[test]
    fn update_parts_applies_every_patch_atomically() {
        let p = default_project();
        let next = apply_ok(
            &p,
            Action::UpdateParts {
                updates: vec![
                    PartUpdate {
                        id: 1,
                        patch: PartPatch { name: Some("Gain".into()), ..Default::default() },
                    },
                    PartUpdate {
                        id: 2,
                        patch: PartPatch { rotation: Some(15.0), ..Default::default() },
                    },
                ],
            },
        );
        assert_eq!(next.parts.iter().find(|x| x.id == 1).unwrap().name, "Gain");
        assert_eq!(next.parts.iter().find(|x| x.id == 2).unwrap().rotation, 15.0);

        // A failing entry aborts the whole batch.
        let err = apply(
            &p,
            &Action::UpdateParts {
                updates: vec![
                    PartUpdate {
                        id: 1,
                        patch: PartPatch { name: Some("Changed".into()), ..Default::default() },
                    },
                    PartUpdate { id: 999, patch: PartPatch::default() },
                ],
            },
        )
        .unwrap_err();
        assert_eq!(err, "Part not found");

        let json = json!({
            "type": "updateParts",
            "updates": [
                {"id": 1, "patch": {"name": "Gain"}},
                {"id": 2, "patch": {"rotation": 45.0}}
            ]
        });
        let parsed: Action = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(serde_json::to_value(&parsed).unwrap(), json);
    }

    #[test]
    fn update_part_clamps_ranges_and_rejects_non_finite() {
        let p = default_project();
        let next = apply_ok(
            &p,
            Action::UpdatePart {
                id: 1,
                patch: PartPatch {
                    name: Some("Gain".into()),
                    size: Some(100.0),
                    style: Some(9.0),
                    value: Some(2.0),
                    color: Some([1.5, -0.5, 0.5]),
                    aux_color: Some([1.0, 0.0, 0.0]),
                    ..Default::default()
                },
            },
        );
        let part = next.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(part.name, "Gain");
        assert_eq!(part.size, 28.0);
        assert_eq!(part.style, 2);
        assert_eq!(part.value, 1.0);
        assert_eq!(part.color, [1.0, 0.0, 0.5]);
        assert_eq!(part.aux_color, [1.0, 0.0, 0.0]);
        // Increasing the knob diameter clamps its position to stay inside the box.
        assert!(part.x >= -60.5 * 0.5 + 14.0 + 1.0 - 1e-4);

        let next = apply_ok(&p, Action::UpdatePart { id: 4, patch: PartPatch { size: Some(1.0), ..Default::default() } });
        assert_eq!(next.parts.iter().find(|x| x.id == 4).unwrap().size, 4.0);
        let next = apply_ok(&p, Action::UpdatePart { id: 5, patch: PartPatch { style: Some(5.0), size: Some(1.0), ..Default::default() } });
        let toggle = next.parts.iter().find(|x| x.id == 5).unwrap();
        assert_eq!(toggle.style, 1);
        assert_eq!(toggle.size, 12.0);

        // Jack side clamps to -1 (left/input), 0 (any) or 1 (right/output).
        let next = apply_ok(&p, Action::UpdatePart { id: 7, patch: PartPatch { side: Some(-3.0), ..Default::default() } });
        assert_eq!(next.parts.iter().find(|x| x.id == 7).unwrap().side, -1);
        let next = apply_ok(&p, Action::UpdatePart { id: 7, patch: PartPatch { side: Some(0.0), ..Default::default() } });
        let any = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(any.side, 0);
        assert_eq!(any.x, -60.5 * 0.5);
        let next = apply_ok(&p, Action::UpdatePart { id: 7, patch: PartPatch { side: Some(3.0), ..Default::default() } });
        let right = next.parts.iter().find(|x| x.id == 7).unwrap();
        assert_eq!(right.side, 1);
        assert_eq!(right.x, 60.5 * 0.5);

        // Long names are capped at 80 chars.
        let long = "x".repeat(200);
        let next = apply_ok(&p, Action::UpdatePart { id: 1, patch: PartPatch { name: Some(long), ..Default::default() } });
        assert_eq!(next.parts.iter().find(|x| x.id == 1).unwrap().name.chars().count(), 80);

        // Non-finite numbers are rejected.
        for patch in [
            PartPatch { x: Some(f32::NAN), ..Default::default() },
            PartPatch { z: Some(f32::INFINITY), ..Default::default() },
            PartPatch { size: Some(f32::NAN), ..Default::default() },
            PartPatch { style: Some(f32::NAN), ..Default::default() },
            PartPatch { color: Some([0.0, f32::NAN, 0.0]), ..Default::default() },
            PartPatch { aux_color: Some([0.0, 0.0, f32::INFINITY]), ..Default::default() },
            PartPatch { side: Some(f32::NAN), ..Default::default() },
            PartPatch { value: Some(f32::NAN), ..Default::default() },
        ] {
            let err = apply(&p, &Action::UpdatePart { id: 1, patch }).unwrap_err();
            assert!(err.contains("finite"), "unexpected error: {err}");
        }

        let err = apply(&p, &Action::UpdatePart { id: 999, patch: PartPatch::default() }).unwrap_err();
        assert_eq!(err, "Part not found");
    }

    #[test]
    fn update_label_clamps_size_font_and_text() {
        let p = default_project();
        let next = apply_ok(
            &p,
            Action::UpdateLabel {
                id: 9,
                patch: LabelPatch {
                    text: Some("y".repeat(300)),
                    size: Some(100.0),
                    font: Some(99.0),
                    rotation: Some(45.0),
                    color: Some([2.0, -1.0, 0.5]),
                    ..Default::default()
                },
            },
        );
        let label = next.labels.iter().find(|l| l.id == 9).unwrap();
        assert_eq!(label.text.chars().count(), 120);
        assert_eq!(label.size, 8.0);
        assert_eq!(label.font, 12);
        assert_eq!(label.rotation, 45.0);
        assert_eq!(label.color, [1.0, 0.0, 0.5]);

        let next = apply_ok(&p, Action::UpdateLabel { id: 9, patch: LabelPatch { size: Some(0.1), font: Some(-2.0), ..Default::default() } });
        let label = next.labels.iter().find(|l| l.id == 9).unwrap();
        assert_eq!(label.size, 0.8);
        assert_eq!(label.font, 0);

        for patch in [
            LabelPatch { x: Some(f32::NAN), ..Default::default() },
            LabelPatch { z: Some(f32::INFINITY), ..Default::default() },
            LabelPatch { size: Some(f32::NAN), ..Default::default() },
            LabelPatch { rotation: Some(f32::NAN), ..Default::default() },
            LabelPatch { color: Some([f32::NAN, 0.0, 0.0]), ..Default::default() },
            LabelPatch { font: Some(f32::NAN), ..Default::default() },
        ] {
            let err = apply(&p, &Action::UpdateLabel { id: 9, patch }).unwrap_err();
            assert!(err.contains("finite"), "unexpected error: {err}");
        }

        let err = apply(&p, &Action::UpdateLabel { id: 999, patch: LabelPatch::default() }).unwrap_err();
        assert_eq!(err, "Label not found");
    }

    #[test]
    fn update_label_clamps_and_validates_typography() {
        let p = default_project();
        let next = apply_ok(
            &p,
            Action::UpdateLabel {
                id: 9,
                patch: LabelPatch {
                    font_weight: Some(450.4),
                    italic: Some(true),
                    underline: Some(true),
                    strikethrough: Some(true),
                    letter_spacing: Some(5.0),
                    line_height: Some(0.1),
                    text_align: Some(TextAlign::Right),
                    text_transform: Some(TextTransform::Uppercase),
                    ..Default::default()
                },
            },
        );
        let label = next.labels.iter().find(|l| l.id == 9).unwrap();
        assert_eq!(label.font_weight, 450);
        assert!(label.italic && label.underline && label.strikethrough);
        assert_eq!(label.letter_spacing, 1.0);
        assert_eq!(label.line_height, 0.5);
        assert_eq!(label.text_align, TextAlign::Right);
        assert_eq!(label.text_transform, TextTransform::Uppercase);

        // Weight 0 means auto; small positive weights clamp to 100, large ones to 900.
        let next = apply_ok(
            &p,
            Action::UpdateLabel {
                id: 9,
                patch: LabelPatch {
                    font_weight: Some(-3.0),
                    letter_spacing: Some(-9.0),
                    line_height: Some(9.0),
                    ..Default::default()
                },
            },
        );
        let label = next.labels.iter().find(|l| l.id == 9).unwrap();
        assert_eq!(label.font_weight, 0);
        assert_eq!(label.letter_spacing, -0.2);
        assert_eq!(label.line_height, 3.0);

        let next = apply_ok(
            &p,
            Action::UpdateLabel {
                id: 9,
                patch: LabelPatch { font_weight: Some(42.0), ..Default::default() },
            },
        );
        assert_eq!(next.labels.iter().find(|l| l.id == 9).unwrap().font_weight, 100);
        let next = apply_ok(
            &p,
            Action::UpdateLabel {
                id: 9,
                patch: LabelPatch { font_weight: Some(1200.0), ..Default::default() },
            },
        );
        assert_eq!(next.labels.iter().find(|l| l.id == 9).unwrap().font_weight, 900);

        for patch in [
            LabelPatch { font_weight: Some(f32::NAN), ..Default::default() },
            LabelPatch { letter_spacing: Some(f32::INFINITY), ..Default::default() },
            LabelPatch { line_height: Some(f32::NAN), ..Default::default() },
        ] {
            let err = apply(&p, &Action::UpdateLabel { id: 9, patch }).unwrap_err();
            assert!(err.contains("finite"), "unexpected error: {err}");
        }
    }

    #[test]
    fn set_label_font_sets_clears_validates_and_checks_locks() {
        let p = default_project();
        let next = apply_ok(
            &p,
            Action::SetLabelFont {
                id: 9,
                file: Some("font-0123456789abcdef.ttf".into()),
                name: Some("  My Custom Font  ".into()),
            },
        );
        let label = next.labels.iter().find(|l| l.id == 9).unwrap();
        assert_eq!(label.font_file.as_deref(), Some("font-0123456789abcdef.ttf"));
        assert_eq!(label.font_name.as_deref(), Some("My Custom Font"));

        // Blank names are stored as None.
        let blank = apply_ok(
            &next,
            Action::SetLabelFont {
                id: 9,
                file: Some("font-0123456789abcdef.ttf".into()),
                name: Some("   ".into()),
            },
        );
        assert_eq!(blank.labels.iter().find(|l| l.id == 9).unwrap().font_name, None);

        // Clearing removes both file and display name.
        let cleared = apply_ok(
            &next,
            Action::SetLabelFont { id: 9, file: None, name: None },
        );
        let label = cleared.labels.iter().find(|l| l.id == 9).unwrap();
        assert!(label.font_file.is_none() && label.font_name.is_none());

        // Choosing a built-in font clears the custom font.
        let builtin = apply_ok(
            &next,
            Action::UpdateLabel {
                id: 9,
                patch: LabelPatch { font: Some(2.0), ..Default::default() },
            },
        );
        let label = builtin.labels.iter().find(|l| l.id == 9).unwrap();
        assert_eq!(label.font, 2);
        assert!(label.font_file.is_none() && label.font_name.is_none());

        // Invalid managed names are rejected.
        for bad in ["../evil.ttf", "fonts/evil.ttf", "evil.txt", ""] {
            let err = apply(
                &p,
                &Action::SetLabelFont {
                    id: 9,
                    file: Some(bad.into()),
                    name: None,
                },
            )
            .unwrap_err();
            assert_eq!(err, "Invalid font file");
        }
        let err = apply(
            &p,
            &Action::SetLabelFont {
                id: 999,
                file: Some("font-0123456789abcdef.ttf".into()),
                name: None,
            },
        )
        .unwrap_err();
        assert_eq!(err, "Label not found");

        let mut locked = p.clone();
        locked.labels.iter_mut().find(|l| l.id == 9).unwrap().locked = true;
        let err = apply(
            &locked,
            &Action::SetLabelFont {
                id: 9,
                file: Some("font-0123456789abcdef.ttf".into()),
                name: None,
            },
        )
        .unwrap_err();
        assert_eq!(err, LOCKED_MESSAGE);

        // Wire shape: camelCase action type and optional file/name.
        let action: Action = serde_json::from_value(json!({
            "type": "setLabelFont",
            "id": 9,
            "file": "font-0123456789abcdef.ttf",
            "name": "My Font"
        }))
        .unwrap();
        assert!(matches!(
            action,
            Action::SetLabelFont { id: 9, file: Some(ref f), name: Some(ref n) }
                if f == "font-0123456789abcdef.ttf" && n == "My Font"
        ));
        assert_eq!(
            serde_json::to_value(&action).unwrap(),
            json!({
                "type": "setLabelFont",
                "id": 9,
                "file": "font-0123456789abcdef.ttf",
                "name": "My Font"
            })
        );
        let clear: Action = serde_json::from_value(json!({
            "type": "setLabelFont",
            "id": 9,
            "file": null,
            "name": null
        }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(&clear).unwrap(),
            json!({"type": "setLabelFont", "id": 9, "file": null, "name": null})
        );
    }

    #[test]
    fn set_project_name_is_capped() {
        let p = default_project();
        let next = apply_ok(&p, Action::SetProjectName { name: "My Pedal".into() });
        assert_eq!(next.name, "My Pedal");
        let next = apply_ok(&p, Action::SetProjectName { name: "z".repeat(100) });
        assert_eq!(next.name.chars().count(), 80);
    }

    #[test]
    fn delete_part_and_label() {
        let p = default_project();
        let next = apply_ok(&p, Action::DeletePart { id: 1 });
        assert_eq!(next.parts.len(), 7);
        assert!(next.parts.iter().all(|x| x.id != 1));
        // Deleting a missing id is a no-op.
        let again = apply_ok(&next, Action::DeletePart { id: 1 });
        assert_eq!(again, next);

        let next = apply_ok(&p, Action::DeleteLabel { id: 8 });
        // id 8 is a part, not a label, so nothing is removed.
        assert_eq!(next.labels.len(), p.labels.len());
        let next = apply_ok(&p, Action::DeleteLabel { id: 9 });
        assert_eq!(next.labels.len(), p.labels.len() - 1);
        assert!(next.labels.iter().all(|l| l.id != 9));
        let again = apply_ok(&next, Action::DeleteLabel { id: 9 });
        assert_eq!(again, next);
    }

    #[test]
    fn pick_on_knob_centre_returns_its_id() {
        let p = default_project();
        let enc = &p.enclosure;
        let ppm = px_per_mm(enc.w, enc.d);
        let knob = p.parts.iter().find(|x| x.id == 2).unwrap();
        let u = 0.5 + knob.x * ppm / 1024.0;
        let v = 0.5 + knob.z * ppm / 750.0;
        assert_eq!(pick(&p, u, v), Some(Selection::Part { id: 2 }));

        // A point far outside the pedal picks nothing.
        assert_eq!(pick(&p, 0.001, 0.001), None);
        assert_eq!(pick(&p, f32::NAN, 0.5), None);
    }

    #[test]
    fn pick_jack_uses_side_edge() {
        let p = default_project();
        let enc = &p.enclosure;
        let ppm = px_per_mm(enc.w, enc.d);
        let jack = p.parts.iter().find(|x| x.id == 7).unwrap();
        let wx = -enc.w * 0.5;
        let u = 0.5 + wx * ppm / 1024.0;
        let v = 0.5 + jack.z * ppm / 750.0;
        assert_eq!(pick(&p, u, v), Some(Selection::Part { id: 7 }));
    }

    #[test]
    fn tiny_enclosure_clamp_does_not_panic() {
        let mut p = default_project();
        p.enclosure.w = 35.0;
        p.enclosure.d = 35.0;
        let next = apply_ok(&p, Action::SetEnclosure { patch: EnclosurePatch { w: Some(35.0), d: Some(35.0), ..Default::default() } });
        for part in &next.parts {
            assert!(part.x.is_finite() && part.z.is_finite());
        }
        // Footswitch cannot fit in a 35 mm deep enclosure: range is inverted, so it sits at the centre.
        let next = apply_ok(&next, Action::MovePart { id: 6, x: 5.0, z: 5.0 });
        let fs = next.parts.iter().find(|x| x.id == 6).unwrap();
        assert_eq!(fs.z, 0.0);
    }

    #[test]
    fn action_json_round_trips() {
        let move_part: Action = serde_json::from_value(json!({"type":"movePart","id":1,"x":3.0,"z":4.0})).unwrap();
        match &move_part {
            Action::MovePart { id, x, z } => {
                assert_eq!(*id, 1);
                assert_eq!(*x, 3.0);
                assert_eq!(*z, 4.0);
            }
            other => panic!("unexpected action: {other:?}"),
        }
        assert_eq!(serde_json::to_value(&move_part).unwrap(), json!({"type":"movePart","id":1,"x":3.0,"z":4.0}));

        let update_part: Action =
            serde_json::from_value(json!({"type":"updatePart","id":1,"patch":{"aux_color":[1,0,0]}})).unwrap();
        match &update_part {
            Action::UpdatePart { id, patch } => {
                assert_eq!(*id, 1);
                assert_eq!(patch.aux_color, Some([1.0, 0.0, 0.0]));
                assert!(patch.name.is_none());
                assert!(patch.color.is_none());
            }
            other => panic!("unexpected action: {other:?}"),
        }
        assert_eq!(
            serde_json::to_value(&update_part).unwrap(),
            json!({"type":"updatePart","id":1,"patch":{"aux_color":[1.0,0.0,0.0]}})
        );

        let delete_label: Action = serde_json::from_value(json!({"type":"deleteLabel","id":8})).unwrap();
        assert!(matches!(delete_label, Action::DeleteLabel { id: 8 }));
        assert_eq!(serde_json::to_value(&delete_label).unwrap(), json!({"type":"deleteLabel","id":8}));

        // Other action spellings used by the interface.
        for (value, expected_type) in [
            (json!({"type":"setProjectName","name":"x"}), "setProjectName"),
            (json!({"type":"applyPreset","preset":"x"}), "applyPreset"),
            (json!({"type":"setEnclosure","patch":{}}), "setEnclosure"),
            (json!({"type":"addPart","kind":"Knob"}), "addPart"),
            (json!({"type":"addLabel"}), "addLabel"),
            (json!({"type":"duplicatePart","id":3}), "duplicatePart"),
            (json!({"type":"deletePart","id":3}), "deletePart"),
            (json!({"type":"updateLabel","id":9,"patch":{"text":"hi"}}), "updateLabel"),
        ] {
            let action: Action = serde_json::from_value(value.clone()).unwrap();
            let back = serde_json::to_value(&action).unwrap();
            assert_eq!(back["type"], expected_type);
            assert_eq!(back, value);
        }

        // Enum spellings match the TS contract.
        let knob: Action = serde_json::from_value(json!({"type":"addPart","kind":"Led"})).unwrap();
        assert!(matches!(knob, Action::AddPart { kind: PartKind::Led, .. }));
        let _: Action = serde_json::from_value(json!({"type":"updatePart","id":1,"patch":{"finish":"BlackOxide"}})).unwrap();
        let _: Action = serde_json::from_value(json!({"type":"setEnclosure","patch":{"material":"DarkSteel"}})).unwrap();
    }

    #[test]
    fn selection_json_matches_contract() {
        assert_eq!(serde_json::to_value(Selection::Part { id: 1 }).unwrap(), json!({"kind":"part","id":1}));
        assert_eq!(serde_json::to_value(Selection::Label { id: 9 }).unwrap(), json!({"kind":"label","id":9}));
        assert_eq!(serde_json::to_value(Selection::Enclosure).unwrap(), json!({"kind":"enclosure"}));
        let sel: Selection = serde_json::from_value(json!({"kind":"part","id":1})).unwrap();
        assert_eq!(sel, Selection::Part { id: 1 });
        let sel: Selection = serde_json::from_value(json!({"kind":"label","id":9})).unwrap();
        assert_eq!(sel, Selection::Label { id: 9 });
        let sel: Selection = serde_json::from_value(json!({"kind":"enclosure"})).unwrap();
        assert_eq!(sel, Selection::Enclosure);
    }

    #[test]
    fn set_component_swaps_models_and_validates_kind() {
        let p = default_project();
        // Knob id 1 -> NKK MRK knob (no rotary switch body, sits flat on the panel)
        let p2 = apply_ok(&p, Action::SetComponent { id: 1, component: "nkk-mrk112-a".into() });
        let knob = p2.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(knob.component, "nkk-mrk112-a");
        assert_eq!(knob.embed, 0.0);
        // effective size comes from the component, not part.size
        assert_eq!(components::part_size(knob), 19.0);
        let spec = crate::cycles::spec_json(&p2);
        let sp = &spec["parts"][0];
        assert_eq!(sp["component"], "nkk-mrk112-a");
        assert_eq!(sp["component_kind"], "knob");
        assert_eq!(sp["size"], 19.0);
        assert_eq!(sp["component_meshes"].as_array().unwrap().len(), 1);
        assert_eq!(sp["component_meshes"][0]["file"], "knob_mrk.pfb");
        assert_eq!(sp["component_meshes"][0]["z"], 0.0);
        assert_eq!(sp["component_meshes"][0]["rotates"], true);

        // Toggle id 5 -> MTS-102-A2
        let p3 = apply_ok(&p, Action::SetComponent { id: 5, component: "mts-102-a2".into() });
        assert_eq!(p3.parts.iter().find(|x| x.id == 5).unwrap().component, "mts-102-a2");
        // Footswitch id 6 -> 3PDT LED footswitch, standard 3PDT, hex-nut 3PDT and momentary
        for component in ["3pdt-led-footswitch", "3pdt-footswitch", "3pdt-nut-footswitch", "momentary-footswitch"] {
            let p4 = apply_ok(&p, Action::SetComponent { id: 6, component: component.into() });
            assert_eq!(p4.parts.iter().find(|x| x.id == 6).unwrap().component, component);
        }
        // LED id 4 -> LED housing models; fixed model size comes from the housing
        for component in [
            "led-bezel-round-5mm",
            "led-bezel-round-3mm",
            "led-bezel-domed-5mm",
            "led-bezel-square-5mm",
            "led-bezel-square-3mm",
            "led-holder-plastic-5mm",
            "led-bezel-hex-5mm",
        ] {
            let p_led = apply_ok(&p, Action::SetComponent { id: 4, component: component.into() });
            let led = p_led.parts.iter().find(|x| x.id == 4).unwrap();
            assert_eq!(led.component, component);
            let def = components::component_def(component).unwrap();
            assert_eq!(components::part_size(led), def.diameter);
        }
        let p_sq = apply_ok(&p, Action::SetComponent { id: 4, component: "led-bezel-square-5mm".into() });
        let spec_sq = crate::cycles::spec_json(&p_sq);
        let led_sq = spec_sq["parts"].as_array().unwrap().iter().find(|x| x["kind"] == "Led").unwrap();
        assert_eq!(led_sq["component_kind"], "led");
        assert_eq!(led_sq["size"], 10.5);
        let led_roles: Vec<&str> = led_sq["component_meshes"].as_array().unwrap().iter()
            .map(|m| m["role"].as_str().unwrap()).collect();
        assert_eq!(led_roles, vec!["Metal", "Accent"]);

        // Wrong kind, unknown id and non-componentable kinds are rejected.
        assert!(apply(&p, &Action::SetComponent { id: 1, component: "mts-102-a2".into() }).is_err());
        assert!(apply(&p, &Action::SetComponent { id: 1, component: "nope".into() }).is_err());
        assert!(apply(&p, &Action::SetComponent { id: 4, component: "nkk-mrk112-a".into() }).is_err());
        assert!(apply(&p, &Action::SetComponent { id: 999, component: "".into() }).is_err());

        // Embed depth is an editable millimetre value, clamped and finite-checked.
        let p5 = apply_ok(&p2, Action::UpdatePart {
            id: 1,
            patch: PartPatch { embed: Some(2.5), ..Default::default() },
        });
        assert_eq!(p5.parts.iter().find(|x| x.id == 1).unwrap().embed, 2.5);
        let p6 = apply_ok(&p2, Action::UpdatePart {
            id: 1,
            patch: PartPatch { embed: Some(999.0), ..Default::default() },
        });
        assert_eq!(p6.parts.iter().find(|x| x.id == 1).unwrap().embed, 40.0);
        assert!(apply(&p2, &Action::UpdatePart {
            id: 1,
            patch: PartPatch { embed: Some(f32::NAN), ..Default::default() },
        })
        .is_err());

        // Switching back to the built-in style clears component and embed.
        let p7 = apply_ok(&p5, Action::SetComponent { id: 1, component: String::new() });
        let k = p7.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(k.component, "");
        assert_eq!(k.embed, 0.0);
    }

    #[test]
    fn old_projects_without_component_fields_still_load() {
        let mut v = serde_json::to_value(default_project()).unwrap();
        for part in v["parts"].as_array_mut().unwrap() {
            part.as_object_mut().unwrap().remove("component");
            part.as_object_mut().unwrap().remove("embed");
        }
        let p: Project = serde_json::from_value(v).unwrap();
        assert!(p.parts.iter().all(|x| x.component.is_empty() && x.embed == 0.0));
    }

    #[test]
    fn size_pointer_surface_and_reset_actions() {
        let p = default_project();
        // clamped surface/scale/pointer patches
        let p2 = apply_ok(
            &p,
            Action::UpdatePart {
                id: 1,
                patch: PartPatch {
                    pointer_scale: Some(9.0),
                    scale: Some(9.0),
                    color_metallic: Some(2.0),
                    color_roughness: Some(-1.0),
                    aux_metallic: Some(0.5),
                    aux_roughness: Some(0.25),
                    cap_top_color: Some(false),
                    ..Default::default()
                },
            },
        );
        let k = p2.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(k.pointer_scale, 2.5);
        assert_eq!(k.scale, 2.0);
        assert_eq!(k.color_metallic, 1.0);
        assert_eq!(k.color_roughness, 0.0);
        assert_eq!(k.aux_metallic, 0.5);
        assert_eq!(k.aux_roughness, 0.25);
        assert!(!k.cap_top_color);

        // component knob effective diameter scales with part.scale
        let p3 = apply_ok(&p, Action::SetComponent { id: 1, component: "grayhill-947705-017".into() });
        assert_eq!(p3.parts.iter().find(|x| x.id == 1).unwrap().indicator_style, 3);
        let p_gray_dot = apply_ok(&p3, Action::UpdatePart {
            id: 1,
            patch: PartPatch { indicator_style: Some(1.0), ..Default::default() },
        });
        assert_eq!(p_gray_dot.parts.iter().find(|x| x.id == 1).unwrap().indicator_style, 3);
        let p4 = apply_ok(&p3, Action::UpdatePart {
            id: 1,
            patch: PartPatch { scale: Some(1.5), ..Default::default() },
        });
        let k4 = p4.parts.iter().find(|x| x.id == 1).unwrap();
        assert!((components::part_size(k4) - 9.4 * 1.5).abs() < 1e-4);
        let spec4 = crate::cycles::spec_json(&p4);
        assert!((spec4["parts"][0]["size"].as_f64().unwrap() - 14.1).abs() < 1e-3);

        // MTS toggle: fixed base + lever mesh with tilt flag and pivot
        let p_mts = apply_ok(&p, Action::SetComponent { id: 5, component: "mts-102-a2".into() });
        let spec_m = crate::cycles::spec_json(&p_mts);
        let tog = spec_m["parts"].as_array().unwrap().iter().find(|x| x["kind"] == "Toggle").unwrap();
        let meshes = tog["component_meshes"].as_array().unwrap();
        assert_eq!(meshes.len(), 2);
        assert_eq!(meshes[0]["tilt"], false);
        assert_eq!(meshes[1]["file"], "toggle_mts102a2_lever.pfb");
        assert_eq!(meshes[1]["tilt"], true);
        assert_eq!(meshes[1]["pivot"], serde_json::json!([0.0, 0.0, 3.5]));

        // footswitch: cap_top_color false turns the cap-top mesh into Metal in the Cycles spec
        let p_fs = apply_ok(&p, Action::SetComponent { id: 6, component: "3pdt-led-footswitch".into() });
        let p_fs_plain = apply_ok(&p_fs, Action::UpdatePart {
            id: 6,
            patch: PartPatch { cap_top_color: Some(false), ..Default::default() },
        });
        let spec_fs = crate::cycles::spec_json(&p_fs_plain);
        let fs = spec_fs["parts"].as_array().unwrap().iter().find(|x| x["kind"] == "Footswitch").unwrap();
        let roles: Vec<&str> = fs["component_meshes"].as_array().unwrap().iter()
            .map(|m| m["role"].as_str().unwrap()).collect();
        assert_eq!(roles, vec!["Metal", "Accent", "Metal", "Metal"]);

        // reset part size and all sizes
        let p7 = apply_ok(&p4, Action::ResetPartSize { id: 1 });
        let k7 = p7.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(k7.scale, 1.0);
        assert_eq!(k7.pointer_scale, 1.0);
        assert!((components::part_size(k7) - 9.4).abs() < 1e-4);
        let mut p8 = p4.clone();
        p8.parts[0].scale = 1.8;
        p8.parts[0].pointer_scale = 2.0;
        let p9 = apply_ok(&p8, Action::ResetAllSizes);
        assert!(p9.parts.iter().all(|x| (x.scale - 1.0).abs() < 1e-6 && (x.pointer_scale - 1.0).abs() < 1e-6));
        assert!(apply(&p, &Action::ResetPartSize { id: 999 }).is_err());
    }

    #[test]
    fn artwork_actions_validate_and_update() {
        let p = default_project();
        assert!(p.enclosure.art.is_none());
        let art = EnclosureArt {
            file: "art-0123456789abcdef.png".into(),
            name: "  art.png  ".into(),
            width: 512,
            height: 256,
            fit: ArtFit::Cover,
            rotation: 0,
            wrap_sides: true,
            offset_x: 0.0,
            offset_y: 0.0,
            scale: 1.0,
        };
        let next = apply_ok(&p, Action::SetEnclosureArt { art: art.clone() });
        let stored = next.enclosure.art.as_ref().unwrap();
        assert_eq!(stored.name, "art.png");
        assert_eq!(stored.fit, ArtFit::Cover);

        let next = apply_ok(
            &next,
            Action::UpdateEnclosureArt {
                patch: ArtPatch {
                    fit: Some(ArtFit::Contain),
                    rotation: Some(90),
                    wrap_sides: Some(false),
                    offset_x: Some(12.5),
                    offset_y: Some(-7.0),
                    scale: Some(1.5),
                },
            },
        );
        let stored = next.enclosure.art.as_ref().unwrap();
        assert_eq!(stored.fit, ArtFit::Contain);
        assert_eq!(stored.rotation, 90);
        assert!(!stored.wrap_sides);
        assert_eq!((stored.offset_x, stored.offset_y), (12.5, -7.0));
        assert_eq!(stored.scale, 1.5);

        let clamped = apply_ok(
            &next,
            Action::UpdateEnclosureArt {
                patch: ArtPatch {
                    offset_x: Some(99999.0),
                    ..Default::default()
                },
            },
        );
        assert_eq!(clamped.enclosure.art.as_ref().unwrap().offset_x, MAX_ART_OFFSET);
        let nan_err = apply(
            &next,
            &Action::UpdateEnclosureArt {
                patch: ArtPatch {
                    offset_y: Some(f32::NAN),
                    ..Default::default()
                },
            },
        )
        .unwrap_err();
        assert!(nan_err.contains("finite"));

        let err = apply(
            &next,
            &Action::UpdateEnclosureArt {
                patch: ArtPatch { rotation: Some(45), ..Default::default() },
            },
        )
        .unwrap_err();
        assert!(err.contains("rotation"));

        let bad_file = EnclosureArt { file: "../evil.png".into(), ..art.clone() };
        assert!(apply(&p, &Action::SetEnclosureArt { art: bad_file }).is_err());
        let zero_dims = EnclosureArt { width: 0, ..art.clone() };
        assert!(apply(&p, &Action::SetEnclosureArt { art: zero_dims }).is_err());

        let cleared = apply_ok(&next, Action::ClearEnclosureArt);
        assert!(cleared.enclosure.art.is_none());
        // Updating with no artwork present is a harmless no-op.
        let noop = apply_ok(
            &cleared,
            Action::UpdateEnclosureArt {
                patch: ArtPatch { wrap_sides: Some(false), ..Default::default() },
            },
        );
        assert!(noop.enclosure.art.is_none());
    }

    #[test]
    fn background_actions_validate_and_update() {
        let p = default_project();
        assert!(p.background.floor);
        assert!(p.background.image.is_none());

        let next = apply_ok(
            &p,
            Action::SetBackground {
                patch: BackgroundPatch {
                    color: Some([2.0, -1.0, 0.5]),
                    floor: Some(false),
                    shadow: Some(4.0),
                    ..Default::default()
                },
            },
        );
        assert_eq!(next.background.color, [1.0, 0.0, 0.5]);
        assert!(!next.background.floor);
        assert_eq!(next.background.shadow, 1.0);

        assert!(apply(
            &p,
            &Action::SetBackground {
                patch: BackgroundPatch { shadow: Some(f32::NAN), ..Default::default() },
            },
        )
        .is_err());

        let art = EnclosureArt {
            file: "art-0123456789abcdef.png".into(),
            name: "backdrop.png".into(),
            width: 640,
            height: 480,
            fit: ArtFit::Contain,
            rotation: 0,
            wrap_sides: true,
            offset_x: 0.0,
            offset_y: 0.0,
            scale: 1.0,
        };
        let with_image = apply_ok(&p, Action::SetBackgroundImage { art: art.clone() });
        let stored = with_image.background.image.as_ref().unwrap();
        assert_eq!(stored.file, art.file);
        assert!(!stored.wrap_sides);

        let refit = apply_ok(
            &with_image,
            Action::UpdateBackgroundImage {
                patch: ArtPatch { fit: Some(ArtFit::Cover), rotation: Some(90), ..Default::default() },
            },
        );
        let stored = refit.background.image.as_ref().unwrap();
        assert_eq!(stored.fit, ArtFit::Cover);
        assert_eq!(stored.rotation, 90);
        assert!(apply(
            &refit,
            &Action::UpdateBackgroundImage {
                patch: ArtPatch { rotation: Some(45), ..Default::default() },
            },
        )
        .is_err());

        let bad_file = EnclosureArt { file: "../evil.png".into(), ..art };
        assert!(apply(&p, &Action::SetBackgroundImage { art: bad_file }).is_err());

        let cleared = apply_ok(&refit, Action::ClearBackgroundImage);
        assert!(cleared.background.image.is_none());

        let action: Action = serde_json::from_value(json!({
            "type": "setBackground",
            "patch": { "color": [0.1, 0.2, 0.3], "floor": true }
        }))
        .unwrap();
        assert!(matches!(
            action,
            Action::SetBackground { patch } if patch.color == Some([0.1, 0.2, 0.3]) && patch.floor == Some(true)
        ));
        assert_eq!(
            serde_json::to_value(Selection::Background).unwrap(),
            json!({ "kind": "background" })
        );

        // Gradient paint: sorted stops, clamped angle/colours, and clearing.
        let gradient: BackgroundGradient = serde_json::from_value(json!({
            "kind": "radial",
            "angle": -90,
            "stops": [
                { "position": 100, "color": [2.0, 0.0, 0.0] },
                { "position": 0, "color": [0.0, 0.5, -1.0] }
            ]
        }))
        .unwrap();
        let graded = apply_ok(&p, Action::SetBackgroundGradient { gradient: Some(gradient) });
        let stored = graded.background.gradient.as_ref().unwrap();
        assert_eq!(stored.kind, crate::model::GradientKind::Radial);
        assert_eq!(stored.angle, 270.0);
        assert_eq!(stored.stops[0].position, 0.0);
        assert_eq!(stored.stops[0].color, [0.0, 0.5, 0.0]);
        assert_eq!(stored.stops[1].color, [1.0, 0.0, 0.0]);
        let cleared = apply_ok(&graded, Action::SetBackgroundGradient { gradient: None });
        assert!(cleared.background.gradient.is_none());
        assert!(apply(
            &p,
            &Action::SetBackgroundGradient {
                gradient: Some(BackgroundGradient {
                    kind: crate::model::GradientKind::Linear,
                    angle: 180.0,
                    stops: vec![],
                }),
            },
        )
        .is_err());
    }

    #[test]
    fn gradients_apply_to_enclosure_parts_and_labels() {
        let p = default_project();
        let gradient: Gradient = serde_json::from_value(json!({
            "kind": "linear",
            "angle": -45,
            "stops": [
                { "position": 100, "color": [0.0, 0.0, 1.0] },
                { "position": 0, "color": [1.0, 0.0, 0.0] }
            ]
        }))
        .unwrap();

        let enc = apply_ok(
            &p,
            Action::SetEnclosureGradient { gradient: Some(gradient.clone()) },
        );
        let stored = enc.enclosure.gradient.as_ref().unwrap();
        assert_eq!(stored.angle, 315.0);
        assert_eq!(stored.stops[0].position, 0.0);
        assert_eq!(stored.stops[0].color, [1.0, 0.0, 0.0]);
        let enc_cleared = apply_ok(
            &enc,
            Action::SetEnclosureGradient { gradient: None },
        );
        assert!(enc_cleared.enclosure.gradient.is_none());

        let part_id = p.parts[0].id;
        let part = apply_ok(
            &p,
            Action::SetPartGradient {
                id: part_id,
                slot: GradientSlot::Color,
                gradient: Some(gradient.clone()),
            },
        );
        assert_eq!(
            part.parts[0].color_gradient.as_ref().unwrap().kind,
            crate::model::GradientKind::Linear
        );
        let part_aux = apply_ok(
            &part,
            Action::SetPartGradient {
                id: part_id,
                slot: GradientSlot::Aux,
                gradient: Some(gradient.clone()),
            },
        );
        assert!(part_aux.parts[0].aux_gradient.is_some());
        let part_cleared = apply_ok(
            &part_aux,
            Action::SetPartGradient {
                id: part_id,
                slot: GradientSlot::Color,
                gradient: None,
            },
        );
        assert!(part_cleared.parts[0].color_gradient.is_none());
        assert!(part_cleared.parts[0].aux_gradient.is_some());

        let label_id = p.labels[0].id;
        let label = apply_ok(
            &p,
            Action::SetLabelGradient {
                id: label_id,
                gradient: Some(gradient.clone()),
            },
        );
        assert!(label.labels[0].gradient.is_some());
        let label_cleared = apply_ok(
            &label,
            Action::SetLabelGradient { id: label_id, gradient: None },
        );
        assert!(label_cleared.labels[0].gradient.is_none());

        // Wire shape from the interface: camelCase action/type and slot values.
        let parsed: Action = serde_json::from_value(json!({
            "type": "setPartGradient",
            "id": part_id,
            "slot": "aux",
            "gradient": gradient.clone(),
        }))
        .unwrap();
        assert!(matches!(
            parsed,
            Action::SetPartGradient { slot: GradientSlot::Aux, .. }
        ));
        assert!(serde_json::from_value::<Action>(json!({
            "type": "setLabelGradient",
            "id": label_id,
            "gradient": { "kind": "linear", "angle": 180, "stops": [] },
        }))
        .is_ok());
        assert!(apply(
            &p,
            &Action::SetLabelGradient {
                id: label_id,
                gradient: Some(Gradient {
                    kind: crate::model::GradientKind::Linear,
                    angle: 180.0,
                    stops: vec![],
                }),
            },
        )
        .is_err());
    }

    #[test]
    fn asset_and_knob_indicator_actions() {
        let p = default_project();
        let path = std::env::temp_dir().join("pf_test_out.svg");
        std::fs::write(
            &path,
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>"##,
        )
        .unwrap();
        let p2 = apply_ok(&p, Action::AddAsset { path: path.to_string_lossy().into_owned(), x: None, z: None });
        let asset = p2.parts.last().unwrap();
        assert_eq!(asset.kind, PartKind::Asset);
        assert!(asset.asset_data.starts_with("data:image/svg+xml;base64,"));
        assert!((asset.asset_aspect - 2.0).abs() < 0.01);
        let spec = crate::cycles::spec_json(&p2);
        let a = spec["parts"].as_array().unwrap().last().unwrap();
        assert_eq!(a["kind"], "Asset");
        assert!(a["asset_data"].as_str().unwrap().starts_with("data:image/png"));
        assert_eq!(a["rotation"], 0.0);

        let asset_id = asset.id;
        let p3 = apply_ok(
            &p2,
            Action::UpdatePart {
                id: asset_id,
                patch: PartPatch { rotation: Some(30.0), size: Some(12.0), ..Default::default() },
            },
        );
        let a3 = p3.parts.last().unwrap();
        assert_eq!(a3.rotation, 30.0);
        assert_eq!(a3.size, 12.0);

        let path2 = std::env::temp_dir().join("pf_test_out2.svg");
        std::fs::write(
            &path2,
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="20" height="40"><rect width="20" height="40" fill="blue"/></svg>"##,
        )
        .unwrap();
        let p4 = apply_ok(&p3, Action::ReplaceAsset { id: asset_id, path: path2.to_string_lossy().into_owned() });
        assert!((p4.parts.last().unwrap().asset_aspect - 0.5).abs() < 0.01);

        assert!(apply(&p, &Action::AddAsset { path: "/definitely/missing.svg".into(), x: None, z: None }).is_err());
        assert!(apply(&p, &Action::ReplaceAsset { id: 1, path: path.to_string_lossy().into_owned() }).is_err());

        // Built-in symbol library: adding a symbol creates an Asset part with embedded SVG.
        let p_sym = apply_ok(&p, Action::AddSymbol { id: "plus".into(), x: None, z: None });
        let sym = p_sym.parts.last().unwrap();
        assert_eq!(sym.kind, PartKind::Asset);
        assert!(sym.name.contains("Plus"));
        assert!(sym.asset_data.starts_with("data:image/svg+xml;base64,"));
        assert!((sym.asset_aspect - 1.0).abs() < 0.01);
        assert!(apply(&p, &Action::AddSymbol { id: "nope".into(), x: None, z: None }).is_err());

        // Knob indicator patches, clamping and generated MIN / MAX overlay labels.
        let p5 = apply_ok(
            &p,
            Action::UpdatePart {
                id: 1,
                patch: PartPatch {
                    indicator_style: Some(2.0),
                    dial_scale_style: Some(1.0),
                    dial_scale_labels: Some(true),
                    dial_scale_steps: Some(40.0),
                    ..Default::default()
                },
            },
        );
        let k = p5.parts.iter().find(|x| x.id == 1).unwrap();
        assert_eq!(k.indicator_style, 2);
        assert_eq!(k.dial_scale_style, 1);
        assert!(k.dial_scale_labels);
        assert_eq!(k.dial_scale_steps, 20);
        let spec5 = crate::cycles::spec_json(&p5);
        assert_eq!(spec5["parts"][0]["indicator_style"], 2);
        assert_eq!(spec5["parts"][0]["scale_geometry"]["labels"][0]["text"], "MIN");

        let req = crate::preview::RenderRequest {
            project: p5.clone(),
            view_3d: false,
            width: 256,
            height: 0,
            yaw: None,
            pitch: None,
            orthographic: false,
        };
        let bytes = crate::preview::render_preview(&req).unwrap();
        let (meta, _) = crate::preview::decode_preview(&bytes).unwrap();
        let texts: Vec<&str> = meta.labels.iter().map(|l| l.text.as_str()).collect();
        assert!(texts.contains(&"MIN") && texts.contains(&"MAX"), "labels: {:?}", texts);

        let req2 = crate::preview::RenderRequest {
            project: p2.clone(),
            view_3d: false,
            width: 256,
            height: 0,
            yaw: None,
            pitch: None,
            orthographic: false,
        };
        let bytes2 = crate::preview::render_preview(&req2).unwrap();
        let (meta2, _) = crate::preview::decode_preview(&bytes2).unwrap();
        assert_eq!(meta2.assets.len(), 1);
        assert!(meta2.assets[0].data_url.starts_with("data:image/svg+xml;base64,"));
        assert!(meta2.assets[0].w_rel > 0.0 && meta2.assets[0].h_rel > 0.0);
    }

    #[test]
    fn add_light_creates_scene_light_with_defaults() {
        let p = default_project();
        let next = apply_ok(&p, Action::AddLight { kind: LightKind::Spot, x: None, z: None });
        assert_eq!(next.lights.len(), 1);
        let light = &next.lights[0];
        assert_eq!(light.id, 15);
        assert_eq!(next.next_id, 16);
        assert_eq!(light.kind, LightKind::Spot);
        assert_eq!(light.name, "Spot light 1");
        assert!(light.enabled);
        assert!(light.power > 0.0);
        assert!(light.spot_angle >= 5.0);
        // Lights share the id space with parts and labels.
        assert!(p.parts.iter().all(|part| part.id != light.id));
        assert!(p.labels.iter().all(|label| label.id != light.id));
    }

    #[test]
    fn light_direction_matches_yaw_pitch_convention() {
        let mut light = default_light(&default_project(), LightKind::Spot);
        light.yaw = 0.0;
        light.pitch = 0.0;
        let d = light.direction();
        assert!((d[0]).abs() < 1e-5 && (d[1]).abs() < 1e-5 && (d[2] + 1.0).abs() < 1e-5);
        light.pitch = 90.0;
        let d = light.direction();
        assert!((d[0]).abs() < 1e-5 && (d[1] + 1.0).abs() < 1e-5 && (d[2]).abs() < 1e-5);
        light.yaw = 90.0;
        light.pitch = 0.0;
        let d = light.direction();
        assert!((d[0] - 1.0).abs() < 1e-5 && d[1].abs() < 1e-5 && d[2].abs() < 1e-5);
    }

    #[test]
    fn update_light_clamps_and_rejects_non_finite() {
        let p = apply_ok(&default_project(), Action::AddLight { kind: LightKind::Point, x: None, z: None });
        let id = p.lights[0].id;
        let next = apply_ok(
            &p,
            Action::UpdateLight {
                id,
                patch: LightPatch {
                    power: Some(99999.0),
                    size: Some(0.0),
                    pitch: Some(200.0),
                    yaw: Some(-999.0),
                    x: Some(10000.0),
                    color: Some([2.0, -1.0, 0.5]),
                    spot_angle: Some(1.0),
                    spot_blend: Some(4.0),
                    enabled: Some(false),
                    ..Default::default()
                },
            },
        );
        let light = &next.lights[0];
        assert_eq!(light.power, 10000.0);
        assert_eq!(light.size, 1.0);
        assert_eq!(light.pitch, 89.0);
        assert_eq!(light.yaw, -360.0);
        assert_eq!(light.x, 500.0);
        assert_eq!(light.color, [1.0, 0.0, 0.5]);
        assert_eq!(light.spot_angle, 5.0);
        assert_eq!(light.spot_blend, 1.0);
        assert!(!light.enabled);
        let err = apply(
            &p,
            &Action::UpdateLight {
                id,
                patch: LightPatch { x: Some(f32::NAN), ..Default::default() },
            },
        )
        .unwrap_err();
        assert!(err.contains("x"));
        assert!(apply(&p, &Action::UpdateLight { id: 999, patch: LightPatch::default() }).is_err());
    }

    #[test]
    fn duplicate_and_delete_light_work() {
        let p = apply_ok(&default_project(), Action::AddLight { kind: LightKind::Area, x: None, z: None });
        let id = p.lights[0].id;
        let dup = apply_ok(&p, Action::DuplicateLight { id });
        assert_eq!(dup.lights.len(), 2);
        assert_eq!(dup.lights[1].id, 16);
        assert_eq!(dup.lights[1].name, "Area light 1 copy");
        assert!(dup.lights[1].x > p.lights[0].x);
        let gone = apply_ok(&dup, Action::DeleteLight { id });
        assert_eq!(gone.lights.len(), 1);
        assert_eq!(gone.lights[0].id, 16);
        assert!(apply(&p, &Action::DuplicateLight { id: 999 }).is_err());
    }

    #[test]
    fn lights_serialize_pick_and_export_to_spec() {
        let action: Action = serde_json::from_value(json!({"type":"addLight","kind":"Sun"})).unwrap();
        assert!(matches!(action, Action::AddLight { kind: LightKind::Sun, .. }));
        let upd: Action =
            serde_json::from_value(json!({"type":"updateLight","id":15,"patch":{"power":20.0,"yaw":15.0}}))
                .unwrap();
        assert!(matches!(upd, Action::UpdateLight { id: 15, .. }));
        let sel = serde_json::to_value(Selection::Light { id: 15 }).unwrap();
        assert_eq!(sel, json!({"kind":"light","id":15}));
        let back: Selection = serde_json::from_value(sel).unwrap();
        assert_eq!(back, Selection::Light { id: 15 });

        let p = apply_ok(&default_project(), Action::AddLight { kind: LightKind::Point, x: None, z: None });
        let light = &p.lights[0];
        let ppm = crate::cycles::px_per_mm(p.enclosure.w, p.enclosure.d);
        let u = 0.5 + light.x * ppm / 1024.0;
        let v = 0.5 + light.z * ppm / 750.0;
        assert_eq!(pick(&p, u, v), Some(Selection::Light { id: light.id }));

        let spec = crate::cycles::spec_json(&p);
        assert_eq!(spec["lights"].as_array().unwrap().len(), 1);
        assert_eq!(spec["lights"][0]["kind"], "Point");
        assert_eq!(spec["lights"][0]["id"], light.id as u64);
        assert_eq!(spec["lights"][0]["enabled"], true);
    }

    #[test]
    fn default_layers_group_items_by_kind() {
        let p = default_project();
        assert_eq!(p.layers.len(), 3);
        let parts_group = match &p.layers[0] {
            LayerNode::Group { group } => group,
            _ => panic!("first layer should be the Parts group"),
        };
        assert_eq!(parts_group.name, "Parts");
        let part_ids: Vec<u64> = parts_group
            .children
            .iter()
            .map(|node| match node {
                LayerNode::Part { id } => *id,
                _ => panic!("Parts group should only hold parts"),
            })
            .collect();
        assert_eq!(part_ids, vec![1, 2, 3, 4, 5, 6, 7, 8]);
        let labels_group = match &p.layers[1] {
            LayerNode::Group { group } => group,
            _ => panic!("second layer should be the Labels group"),
        };
        assert_eq!(labels_group.name, "Labels");
        let label_ids: Vec<u64> = labels_group
            .children
            .iter()
            .map(|node| match node {
                LayerNode::Label { id } => *id,
                _ => panic!("Labels group should only hold labels"),
            })
            .collect();
        // Panel order is front-to-back: the last label in array (drawn last) is on top.
        assert_eq!(label_ids, vec![14, 13, 12, 11, 10, 9]);
        assert!(matches!(&p.layers[2], LayerNode::Group { group } if group.name == "Scene lights"));
    }

    #[test]
    fn new_items_land_in_matching_default_groups() {
        let p = apply_ok(&default_project(), Action::AddPart { kind: PartKind::Knob, x: None, z: None });
        let part_id = p.parts.last().unwrap().id;
        let parts_group = layers::find_group(&p.layers, 1).unwrap();
        assert_eq!(parts_group.children[0], LayerNode::Part { id: part_id });

        let p = apply_ok(&p, Action::AddLabel { x: None, z: None });
        let label_id = p.labels.last().unwrap().id;
        let labels_group = layers::find_group(&p.layers, 2).unwrap();
        assert_eq!(labels_group.children[0], LayerNode::Label { id: label_id });

        let p = apply_ok(&p, Action::AddLight { kind: LightKind::Spot, x: None, z: None });
        let light_id = p.lights.last().unwrap().id;
        let lights_group = layers::find_group(&p.layers, 3).unwrap();
        assert_eq!(lights_group.children[0], LayerNode::Light { id: light_id });
    }

    #[test]
    fn add_move_group_and_ungroup_layers() {
        let p = apply_ok(&default_project(), Action::AddLayerGroup { parent: None });
        assert!(matches!(
            &p.layers[0],
            LayerNode::Group { group } if group.id == 4 && group.name == "Group 1"
        ));

        let p2 = apply_ok(
            &p,
            Action::MoveLayer { node: LayerRef::Part { id: 1 }, parent: Some(4), index: 0 },
        );
        let moved_group = layers::find_group(&p2.layers, 4).unwrap();
        assert_eq!(moved_group.children[0], LayerNode::Part { id: 1 });
        assert!(!layers::find_group(&p2.layers, 1)
            .unwrap()
            .children
            .contains(&LayerNode::Part { id: 1 }));

        let err = apply(
            &p2,
            &Action::MoveLayer { node: LayerRef::Group { id: 4 }, parent: Some(4), index: 0 },
        )
        .unwrap_err();
        assert!(err.contains("itself"));

        let p3 = apply_ok(&p2, Action::AddLayerGroup { parent: Some(4) });
        let child_id = layers::find_group(&p3.layers, 4)
            .unwrap()
            .children
            .iter()
            .find_map(|node| match node {
                LayerNode::Group { group } => Some(group.id),
                _ => None,
            })
            .unwrap();
        let err = apply(
            &p3,
            &Action::MoveLayer { node: LayerRef::Group { id: 4 }, parent: Some(child_id), index: 0 },
        )
        .unwrap_err();
        assert!(err.contains("itself"));

        // Reorder a root group to the bottom (index 4 in the pre-removal list).
        let root_len = p3.layers.len();
        let p4 = apply_ok(
            &p3,
            Action::MoveLayer { node: LayerRef::Group { id: 4 }, parent: None, index: root_len },
        );
        assert!(matches!(
            p4.layers.last(),
            Some(LayerNode::Group { group }) if group.id == 4
        ));

        let p5 = apply_ok(&p4, Action::UngroupLayer { id: 4 });
        assert!(!layers::group_exists(&p5.layers, 4));
        assert!(layers::group_exists(&p5.layers, child_id));
        assert!(layers::contains_ref(&p5.layers, &LayerRef::Part { id: 1 }));
    }

    #[test]
    fn group_layer_wraps_and_delete_group_removes_contents() {
        let p = apply_ok(&default_project(), Action::GroupLayer { node: LayerRef::Part { id: 2 } });
        let parts_group = layers::find_group(&p.layers, 1).unwrap();
        let (index, group_id) = parts_group
            .children
            .iter()
            .enumerate()
            .find_map(|(index, node)| match node {
                LayerNode::Group { group } => Some((index, group.id)),
                _ => None,
            })
            .unwrap();
        assert_eq!(index, 1);
        let inner = layers::find_group(&p.layers, group_id).unwrap();
        assert_eq!(inner.children, vec![LayerNode::Part { id: 2 }]);
        assert_eq!(inner.name, "Group 1");

        let p2 = apply_ok(&p, Action::DeleteLayerGroup { id: group_id });
        assert!(!p2.parts.iter().any(|part| part.id == 2));
        assert_eq!(p2.parts.len(), p.parts.len() - 1);
        assert!(!layers::contains_ref(&p2.layers, &LayerRef::Part { id: 2 }));
        assert!(!layers::group_exists(&p2.layers, group_id));
    }

    #[test]
    fn group_layers_wraps_multiple_nodes_and_uses_the_given_name() {
        let p = apply_ok(
            &default_project(),
            Action::GroupLayers {
                nodes: vec![LayerRef::Part { id: 2 }, LayerRef::Part { id: 1 }],
                name: Some("Drive".into()),
                group_type: GroupKind::Part,
            },
        );
        let parts_group = layers::find_group(&p.layers, 1).unwrap();
        assert_eq!(
            parts_group.children[0],
            LayerNode::Group {
                group: LayerGroup {
                    id: 4,
                    group_type: GroupKind::Part,
                    name: "Drive".into(),
                    collapsed: false,
                    visible: true,
                    locked: false,
                    color_tag: 0,
                    children: vec![LayerNode::Part { id: 1 }, LayerNode::Part { id: 2 }],
                }
            }
        );
        assert_eq!(parts_group.group_type, GroupKind::Organize);
        assert!(!parts_group.children.contains(&LayerNode::Part { id: 1 }));
        assert!(!parts_group.children.contains(&LayerNode::Part { id: 2 }));

        // Nested selected descendants are kept inside the selected group; the
        // fallback name follows the group counter.
        let p2 = apply_ok(
            &p,
            Action::GroupLayers {
                nodes: vec![LayerRef::Group { id: 4 }, LayerRef::Part { id: 1 }],
                name: Some("   ".into()),
                group_type: GroupKind::Organize,
            },
        );
        let outer = layers::find_group(&p2.layers, 5).unwrap();
        assert_eq!(outer.name, "Group 1");
        assert_eq!(outer.group_type, GroupKind::Organize);
        assert_eq!(outer.children, vec![LayerNode::Group { group: layers::find_group(&p.layers, 4).unwrap().clone() }]);

        let err = apply(&p, &Action::GroupLayers { nodes: vec![], name: None, group_type: GroupKind::Part }).unwrap_err();
        assert!(err.contains("at least one"));
        let err = apply(
            &p,
            &Action::GroupLayers { nodes: vec![LayerRef::Part { id: 999 }], name: None, group_type: GroupKind::Part },
        )
        .unwrap_err();
        assert_eq!(err, "Layer not found");
    }

    #[test]
    fn paste_parts_creates_copies_with_new_ids_and_offsets() {
        let p = default_project();
        let mut source = p.parts[0].clone();
        source.locked = true;
        let next = apply_ok(&p, Action::PasteParts { parts: vec![source] });
        assert_eq!(next.parts.len(), p.parts.len() + 1);
        assert_eq!(next.next_id, p.next_id + 1);
        let copy = next.parts.last().unwrap();
        assert_eq!(copy.id, 15);
        assert_eq!(copy.name, "Drive copy");
        assert_eq!(copy.x, p.parts[0].x + 3.0);
        assert_eq!(copy.z, p.parts[0].z + 3.0);
        assert!(!copy.locked);
        let parts_group = layers::find_group(&next.layers, 1).unwrap();
        assert_eq!(parts_group.children[0], LayerNode::Part { id: 15 });

        // Multiple pasted parts keep their clipboard order in the layer tree.
        let pair = apply_ok(
            &p,
            Action::PasteParts { parts: vec![p.parts[0].clone(), p.parts[1].clone()] },
        );
        let parts_group = layers::find_group(&pair.layers, 1).unwrap();
        assert_eq!(
            &parts_group.children[..2],
            &[LayerNode::Part { id: 15 }, LayerNode::Part { id: 16 }]
        );
    }

    #[test]
    fn background_layer_visibility_and_lock_guard_edits() {
        let p = default_project();
        assert!(p.background.visible);
        assert!(!p.background.locked);

        let hidden = apply_ok(
            &p,
            Action::SetBackground {
                patch: BackgroundPatch { visible: Some(false), ..Default::default() },
            },
        );
        assert!(!hidden.background.visible);

        let locked = apply_ok(
            &p,
            Action::SetBackground {
                patch: BackgroundPatch { locked: Some(true), ..Default::default() },
            },
        );
        assert!(locked.background.locked);
        assert!(apply(
            &locked,
            &Action::SetBackground {
                patch: BackgroundPatch { color: Some([1.0, 0.0, 0.0]), ..Default::default() },
            },
        )
        .is_err());
        assert!(apply(&locked, &Action::SetBackgroundGradient { gradient: None }).is_err());
        assert!(apply(&locked, &Action::ClearBackgroundImage).is_err());

        // Visibility can still be toggled while locked, and the layer can be unlocked.
        let hidden_locked = apply_ok(
            &locked,
            Action::SetBackground {
                patch: BackgroundPatch { visible: Some(false), ..Default::default() },
            },
        );
        assert!(!hidden_locked.background.visible);
        let unlocked = apply_ok(
            &hidden_locked,
            Action::SetBackground {
                patch: BackgroundPatch { locked: Some(false), ..Default::default() },
            },
        );
        assert!(apply(
            &unlocked,
            &Action::SetBackground {
                patch: BackgroundPatch { color: Some([1.0, 0.0, 0.0]), ..Default::default() },
            },
        )
        .is_ok());
    }

    #[test]
    fn layer_visibility_and_lock_cascade_and_guard_edits() {
        let p = default_project();

        // Hiding a group hides every child and keeps rewritten pick away from it.
        let hidden = apply_ok(
            &p,
            Action::UpdateLayer {
                node: LayerRef::Group { id: 1 },
                patch: LayerPatch { visible: Some(false), ..Default::default() },
            },
        );
        let flags = layers::effective_flags(&hidden);
        assert!(flags.hidden_parts.contains(&1));
        let ppm = px_per_mm(hidden.enclosure.w, hidden.enclosure.d);
        let u = 0.5 + hidden.parts[0].x * ppm / 1024.0;
        let v = 0.5 + hidden.parts[0].z * ppm / 750.0;
        assert_ne!(pick(&hidden, u, v), Some(Selection::Part { id: 1 }));

        // Hiding a single label hides only that label.
        let label_hidden = apply_ok(
            &p,
            Action::UpdateLayer {
                node: LayerRef::Label { id: 9 },
                patch: LayerPatch { visible: Some(false), ..Default::default() },
            },
        );
        let flags = layers::effective_flags(&label_hidden);
        assert!(flags.hidden_labels.contains(&9));
        assert!(!flags.hidden_labels.contains(&10));

        // Locking a group blocks edits of its children; the group still expands.
        let locked_group = apply_ok(
            &p,
            Action::UpdateLayer {
                node: LayerRef::Group { id: 2 },
                patch: LayerPatch { locked: Some(true), ..Default::default() },
            },
        );
        let err = apply(
            &locked_group,
            &Action::UpdateLabel { id: 9, patch: LabelPatch { text: Some("NOPE".into()), ..Default::default() } },
        )
        .unwrap_err();
        assert!(err.to_lowercase().contains("locked"));

        // A locked part cannot be moved or deleted, but can be duplicated unlocked.
        let locked_part = apply_ok(
            &p,
            Action::UpdateLayer {
                node: LayerRef::Part { id: 1 },
                patch: LayerPatch { locked: Some(true), ..Default::default() },
            },
        );
        assert!(apply(&locked_part, &Action::MovePart { id: 1, x: 0.0, z: 0.0 }).is_err());
        assert!(apply(&locked_part, &Action::DeletePart { id: 1 }).is_err());
        let dup = apply_ok(&locked_part, Action::DuplicatePart { id: 1 });
        let copy = dup.parts.iter().find(|part| part.name == "Drive copy").unwrap();
        assert!(!copy.locked);
        assert!(layers::effective_flags(&locked_part).locked_parts.contains(&1));
    }

    #[test]
    fn labels_follow_layer_order_and_duplicate_label_inserts_above() {
        let p = default_project();
        let ids: Vec<u64> = layers::labels_in_draw_order(&p).iter().map(|label| label.id).collect();
        assert_eq!(ids, vec![9, 10, 11, 12, 13, 14]);

        let p2 = apply_ok(
            &p,
            Action::MoveLayer { node: LayerRef::Label { id: 9 }, parent: Some(2), index: 0 },
        );
        let ids2: Vec<u64> = layers::labels_in_draw_order(&p2).iter().map(|label| label.id).collect();
        assert_eq!(ids2.last(), Some(&9));

        let p3 = apply_ok(&p2, Action::DuplicateLabel { id: 9 });
        let copy = p3.labels.iter().find(|label| label.id == 15).unwrap();
        assert_eq!(copy.text, "VELVET DRIVE");
        assert!(!copy.locked);
        let group = layers::find_group(&p3.layers, 2).unwrap();
        assert_eq!(group.children[0], LayerNode::Label { id: 15 });
        assert_eq!(group.children[1], LayerNode::Label { id: 9 });
    }

    #[test]
    fn layer_actions_parse_from_interface_json() {
        let update: Action = serde_json::from_value(json!({
            "type": "updateLayer",
            "node": { "kind": "part", "id": 1 },
            "patch": { "visible": false, "locked": true, "color_tag": 6 }
        }))
        .unwrap();
        match update {
            Action::UpdateLayer { node, patch } => {
                assert_eq!(node, LayerRef::Part { id: 1 });
                assert_eq!(patch.visible, Some(false));
                assert_eq!(patch.locked, Some(true));
                assert_eq!(patch.color_tag, Some(6));
            }
            _ => panic!("expected UpdateLayer"),
        }

        let group: Action = serde_json::from_value(json!({
            "type": "addLayerGroup",
            "parent": null
        }))
        .unwrap();
        assert!(matches!(group, Action::AddLayerGroup { parent: None }));

        let move_action: Action = serde_json::from_value(json!({
            "type": "moveLayer",
            "node": { "kind": "label", "id": 9 },
            "parent": 2,
            "index": 1
        }))
        .unwrap();
        assert!(matches!(
            move_action,
            Action::MoveLayer { node: LayerRef::Label { id: 9 }, parent: Some(2), index: 1 }
        ));

        let rename: Action = serde_json::from_value(json!({
            "type": "updateLayerGroup",
            "id": 2,
            "patch": { "name": "Controls", "collapsed": true }
        }))
        .unwrap();
        assert!(matches!(
            rename,
            Action::UpdateLayerGroup { id: 2, patch } if patch.name.as_deref() == Some("Controls") && patch.collapsed == Some(true)
        ));

        let wrap: Action = serde_json::from_value(json!({
            "type": "groupLayer",
            "node": { "kind": "group", "id": 4 }
        }))
        .unwrap();
        assert!(matches!(
            wrap,
            Action::GroupLayer { node: LayerRef::Group { id: 4 } }
        ));

        let wrap_many: Action = serde_json::from_value(json!({
            "type": "groupLayers",
            "nodes": [{ "kind": "part", "id": 1 }, { "kind": "part", "id": 2 }],
            "name": "Drive",
            "group_type": "part"
        }))
        .unwrap();
        assert!(matches!(
            wrap_many,
            Action::GroupLayers { nodes, name, group_type: GroupKind::Part }
                if nodes.len() == 2 && name.as_deref() == Some("Drive")
        ));
        let wrap_many_default: Action = serde_json::from_value(json!({
            "type": "groupLayers",
            "nodes": [{ "kind": "part", "id": 1 }]
        }))
        .unwrap();
        assert!(matches!(
            wrap_many_default,
            Action::GroupLayers { nodes, name: None, group_type: GroupKind::Organize } if nodes.len() == 1
        ));

        let part_value = serde_json::to_value(&default_project().parts[0]).unwrap();
        let paste: Action = serde_json::from_value(json!({
            "type": "pasteParts",
            "parts": [part_value]
        }))
        .unwrap();
        assert!(matches!(paste, Action::PasteParts { parts } if parts.len() == 1));
        for (type_name, expected) in [
            ("ungroupLayer", "ungroup"),
            ("deleteLayerGroup", "delete"),
            ("duplicateLabel", "duplicate"),
        ] {
            let action: Action =
                serde_json::from_value(json!({ "type": type_name, "id": 7 })).unwrap();
            match expected {
                "ungroup" => assert!(matches!(action, Action::UngroupLayer { id: 7 })),
                "delete" => assert!(matches!(action, Action::DeleteLayerGroup { id: 7 })),
                _ => assert!(matches!(action, Action::DuplicateLabel { id: 7 })),
            }
        }
    }

    #[test]
    fn slider_part_sinks_in_groove_and_uses_integral_cap() {
        let p = default_project();
        let mut next = apply_ok(&p, Action::AddPart { kind: PartKind::Slider, x: None, z: None });
        next.parts.retain(|x| x.kind == PartKind::Slider);
        assert_eq!(next.parts.len(), 1);
        let part = &next.parts[0];
        assert_eq!(part.component, components::DEFAULT_SLIDER_COMPONENT);
        assert_eq!(part.embed, 2.0);
        assert_eq!(part.scale, 1.0);
        let (hw, hl) = components::slider_footprint(part).unwrap();
        let enc = &next.enclosure;
        assert!(part.x.abs() + hw + 1.0 <= enc.w * 0.5 + 1e-4);
        assert!(part.z.abs() + hl + 1.0 <= enc.d * 0.5 + 1e-4);

        // The whole groove footprint picks the slider, and points outside do not.
        let ppm = px_per_mm(enc.w, enc.d);
        let u = 0.5 + (part.x * ppm) / 1024.0;
        let v_inside = 0.5 + ((part.z + hl * 0.8) * ppm) / 750.0;
        assert_eq!(pick(&next, u, v_inside), Some(Selection::Part { id: part.id }));
        let u_out = 0.5 + ((part.x + hw + 3.0) * ppm) / 1024.0;
        assert_eq!(pick(&next, u_out, v_inside), None);

        // Every cap variant is a full slider assembly and resets to the default model.
        for id in [
            "slidepot-60mm-alps",
            "slidepot-60mm-akai",
            "slidepot-60mm-grove",
            "slidepot-60mm-bouton",
        ] {
            let nx = apply_ok(&next, Action::SetComponent { id: part.id, component: id.into() });
            let sp = &nx.parts[0];
            assert_eq!(sp.component, id);
            assert_eq!(sp.embed, 2.0);
            assert!(components::slider_spec(id).is_some());
        }
        let cleared = apply_ok(&next, Action::SetComponent { id: part.id, component: String::new() });
        assert_eq!(cleared.parts[0].component, components::DEFAULT_SLIDER_COMPONENT);

        // Scene spec exposes the slider metadata and meshes; the preview renders it.
        let spec = crate::cycles::spec_json(&next);
        let sp = &spec["parts"][0];
        assert_eq!(sp["kind"], "Slider");
        assert_eq!(sp["component_kind"], "slider");
        assert_eq!(sp["slide_travel"], 46.0);
        assert!((sp["groove_half_w"].as_f64().unwrap() - 1.25).abs() < 1e-4);
        assert!((sp["groove_half_l"].as_f64().unwrap() - 26.0).abs() < 1e-4);
        assert!(sp["component_meshes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|m| m["slides"] == true));
        let (rgba, _cam, _depth) =
            crate::raster::render_ex_orbit(&next, 128, 94, true, 0.0, 72.0, true);
        assert_eq!(rgba.len(), 128 * 94 * 4);
    }

    #[test]
    fn default_project_matches_fixture() {
        let serialized = serde_json::to_string_pretty(&default_project()).unwrap();
        let actual: serde_json::Value = serde_json::from_str(&serialized).unwrap();
        let expected: serde_json::Value = serde_json::from_str(include_str!("../tests/fixtures/default_project.json")).unwrap();
        assert_eq!(actual, expected);
    }

    /// Regenerates the checked-in fixture: `cargo test write_default_fixture -- --ignored`.
    #[test]
    #[ignore]
    fn write_default_fixture() {
        let json = serde_json::to_string_pretty(&default_project()).unwrap();
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests").join("fixtures");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("default_project.json"), format!("{json}\n")).unwrap();
    }
}
