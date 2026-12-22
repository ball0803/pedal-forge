use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum PartKind {
    Knob,
    Toggle,
    Led,
    Footswitch,
    Jack,
    /// Imported SVG / transparent PNG symbol or icon printed on the faceplate.
    Asset,
    /// 60 mm slide potentiometer with its integral fader cap, sunk in a faceplate groove.
    Slider,
}

impl PartKind {
    pub fn label(self) -> &'static str {
        match self {
            PartKind::Knob => "Knob",
            PartKind::Toggle => "Toggle",
            PartKind::Led => "LED",
            PartKind::Footswitch => "Footswitch",
            PartKind::Jack => "1/4\" jack",
            PartKind::Asset => "Asset",
            PartKind::Slider => "Slider",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Finish {
    Brass,
    Nickel,
    BlackOxide,
}

impl Finish {
    pub fn label(self) -> &'static str {
        match self {
            Finish::Brass => "Brass (aged gold)",
            Finish::Nickel => "Nickel / chrome",
            Finish::BlackOxide => "Black oxide",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum EnclosureMaterial {
    Powder,
    Brushed,
    DarkSteel,
    Cream,
    Gloss,
    Rubber,
}

impl EnclosureMaterial {
    pub fn label(self) -> &'static str {
        match self {
            EnclosureMaterial::Powder => "Powder coat (painted)",
            EnclosureMaterial::Brushed => "Brushed aluminium",
            EnclosureMaterial::DarkSteel => "Raw dark steel",
            EnclosureMaterial::Cream => "Cream / ivory",
            EnclosureMaterial::Gloss => "Gloss enamel",
            EnclosureMaterial::Rubber => "Textured rubber / tolex",
        }
    }
    pub fn uses_color(self) -> bool {
        matches!(
            self,
            EnclosureMaterial::Powder | EnclosureMaterial::Cream | EnclosureMaterial::Gloss | EnclosureMaterial::Rubber
        )
    }
}

pub const ENCLOSURE_PRESETS: &[(&str, f32, f32, f32, f32)] = &[
    // name, width X, depth Z (portrait height), height Y, corner radius — Hammond dimensions (mm)
    ("1590B · 60.5 × 112 × 31", 60.5, 112.0, 31.0, 4.2),
    ("125B · 66 × 121 × 36", 66.0, 121.0, 36.0, 4.6),
    ("1590A · 38.5 × 92.5 × 31", 38.5, 92.5, 31.0, 3.6),
    ("1590BB · 94 × 119 × 34", 94.0, 119.0, 34.0, 4.4),
    ("1590B landscape · 112 × 60.5 × 31", 112.0, 60.5, 31.0, 4.2),
];

/// Metadata for one enclosure preset, sent to the interface.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct PresetInfo {
    pub name: String,
    pub w: f32,
    pub d: f32,
    pub h: f32,
    pub corner: f32,
}

pub fn preset_infos() -> Vec<PresetInfo> {
    ENCLOSURE_PRESETS
        .iter()
        .map(|(name, w, d, h, corner)| PresetInfo {
            name: (*name).to_string(),
            w: *w,
            d: *d,
            h: *h,
            corner: *corner,
        })
        .collect()
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Part {
    /// Stable identity, unique within a project.
    pub id: u64,
    pub kind: PartKind,
    pub name: String,
    pub x: f32,
    pub z: f32,
    pub size: f32,
    pub style: u8,
    pub finish: Finish,
    pub color: [f32; 3],
    pub aux_color: [f32; 3],
    /// Optional gradient paint for `color`; takes precedence over it.
    #[serde(default)]
    pub color_gradient: Option<Gradient>,
    /// Optional gradient paint for `aux_color`; takes precedence over it.
    #[serde(default)]
    pub aux_gradient: Option<Gradient>,
    pub on: bool,
    /// Jack placement mode: -1 left/input half, 0 any wall, 1 right/output half.
    pub side: i8,
    pub value: f32,
    /// Standard component model id (`""` = built-in procedural style).
    #[serde(default)]
    pub component: String,
    /// How far the component sinks below the panel surface in mm (0 = model mounting plane).
    #[serde(default)]
    pub embed: f32,
    /// Visual scale of standard components / footswitch (1.0 = model default).
    #[serde(default = "one")]
    pub scale: f32,
    /// Size multiplier for the built-in knob pointer bar (1.0 = default).
    #[serde(default = "one")]
    pub pointer_scale: f32,
    /// Footswitch: colour only the circular top insert (false = pure hardware finish).
    #[serde(default = "default_true")]
    pub cap_top_color: bool,
    /// Surface response for `color`.
    #[serde(default)]
    pub color_metallic: f32,
    #[serde(default = "default_color_roughness")]
    pub color_roughness: f32,
    /// Surface response for `aux_color`.
    #[serde(default)]
    pub aux_metallic: f32,
    #[serde(default = "default_aux_roughness")]
    pub aux_roughness: f32,
    /// Rotation in degrees (used by Asset symbols).
    #[serde(default)]
    pub rotation: f32,
    /// Embedded SVG (or legacy PNG) data URL for Asset symbols/icons.
    #[serde(default)]
    pub asset_data: String,
    /// Natural aspect ratio (width / height) of the embedded asset image.
    #[serde(default = "one")]
    pub asset_aspect: f32,
    /// Knob indicator mark: 0 none, 1 Henson dot, 2 Asato bar, 3 Forge arrow.
    #[serde(default)]
    pub indicator_style: u8,
    /// Dial scale style around a knob: 0 none, 1..=8 built-in styles.
    #[serde(default)]
    pub dial_scale_style: u8,
    /// Dial scale: number of major steps around the sweep (2..=20).
    #[serde(default = "default_steps")]
    pub dial_scale_steps: u8,
    /// Dial scale: draw labels where the style supports them.
    #[serde(default = "default_true")]
    pub dial_scale_labels: bool,
    /// Dial scale size multiplier (0.7..=1.5).
    #[serde(default = "one")]
    pub dial_scale_size: f32,
    /// Optional solid colour override for the dial scale; None uses aux_color.
    #[serde(default)]
    pub dial_scale_color: Option<[f32; 3]>,
    /// Fader scale style beside a slider: 0 none, 1..=5 built-in styles.
    #[serde(default)]
    pub fader_scale_style: u8,
    /// Fader scale: number of major steps along the travel (2..=20).
    #[serde(default = "default_steps")]
    pub fader_scale_steps: u8,
    /// Fader scale: draw numeric labels where the style supports them.
    #[serde(default = "default_true")]
    pub fader_scale_labels: bool,
    /// Fader scale size multiplier (0.7..=1.5).
    #[serde(default = "one")]
    pub fader_scale_size: f32,
    /// Optional solid colour override for the fader scale; None uses aux_color.
    #[serde(default)]
    pub fader_scale_color: Option<[f32; 3]>,
    /// Legacy knob tick flags, read only to migrate older project files.
    #[serde(default, skip_serializing)]
    pub indicator_ticks: bool,
    /// Legacy MIN / MAX flag, read only to migrate older project files.
    #[serde(default, skip_serializing)]
    pub indicator_minmax: bool,
    /// Legacy tick step count, read only to migrate older project files.
    #[serde(default = "default_steps", skip_serializing)]
    pub indicator_steps: u8,
    /// Layer visibility (hidden layers are skipped by previews, picking and exports).
    #[serde(default = "default_true")]
    pub visible: bool,
    /// Locked layers stay selectable in the Layers panel but cannot be edited.
    #[serde(default)]
    pub locked: bool,
    /// Layers panel colour tag: 0 = none, 1..=8 = palette slot.
    #[serde(default)]
    pub color_tag: u8,
}

pub fn one() -> f32 {
    1.0
}
pub fn default_true() -> bool {
    true
}
pub fn default_color_roughness() -> f32 {
    0.36
}
pub fn default_aux_roughness() -> f32 {
    0.4
}
pub fn default_steps() -> u8 {
    10
}

/// How an imported artwork PNG is fitted onto the enclosure's top face.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum ArtFit {
    /// Fill the face, cropping the overflowing axis (keeps the image aspect).
    Cover,
    /// Show the whole image, leaving the enclosure colour visible around it.
    Contain,
    /// Distort the image to the face's exact proportions.
    Stretch,
}

/// Artwork wrapped onto the UV-mapped enclosure.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct EnclosureArt {
    /// Managed file name inside the artwork folder (content-addressed PNG).
    pub file: String,
    /// Original file name, shown in the interface.
    #[serde(default)]
    pub name: String,
    /// Pixel dimensions of the source PNG (used for aspect-preserving fits).
    pub width: u32,
    pub height: u32,
    pub fit: ArtFit,
    /// Clockwise rotation applied to the image on the face: 0, 90, 180 or 270.
    pub rotation: u16,
    /// Bleed the pixel colour at the face edge down the enclosure walls.
    #[serde(default = "default_true")]
    pub wrap_sides: bool,
    /// Horizontal pan of the image across the unfolded box net, in millimetres.
    #[serde(default)]
    pub offset_x: f32,
    /// Vertical pan of the image across the unfolded box net, in millimetres.
    #[serde(default)]
    pub offset_y: f32,
    /// Resize multiplier applied on top of the fit size (1 = fit as chosen).
    #[serde(default = "default_art_scale")]
    pub scale: f32,
}

fn default_art_scale() -> f32 {
    1.0
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Enclosure {
    pub preset: String,
    pub w: f32,
    pub d: f32,
    pub h: f32,
    pub corner: f32,
    pub material: EnclosureMaterial,
    pub color: [f32; 3],
    /// Optional gradient paint for the enclosure colour; takes precedence over it.
    #[serde(default)]
    pub gradient: Option<Gradient>,
    pub screws: bool,
    #[serde(default)]
    pub art: Option<EnclosureArt>,
}

/// Clearance kept between a side-mounted jack centre and the enclosure corners.
pub const JACK_WALL_MARGIN: f32 = 20.0;

/// Which wall of the enclosure a jack is mounted on.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum JackWall {
    Left,
    Right,
    Top,
    Bottom,
}

impl JackWall {
    pub fn as_str(self) -> &'static str {
        match self {
            JackWall::Left => "left",
            JackWall::Right => "right",
            JackWall::Top => "top",
            JackWall::Bottom => "bottom",
        }
    }

    /// Outward wall normal in scene coordinates (x right, y up, z toward the viewer).
    pub fn normal(self) -> [f32; 3] {
        match self {
            JackWall::Left => [-1.0, 0.0, 0.0],
            JackWall::Right => [1.0, 0.0, 0.0],
            JackWall::Top => [0.0, 0.0, -1.0],
            JackWall::Bottom => [0.0, 0.0, 1.0],
        }
    }

    /// Unit vector along the wall (horizontal).
    pub fn tangent(self) -> [f32; 3] {
        match self {
            JackWall::Left | JackWall::Right => [0.0, 0.0, 1.0],
            JackWall::Top | JackWall::Bottom => [1.0, 0.0, 0.0],
        }
    }
}

/// Jack placement mode: -1 left/input half, 0 any wall, 1 right/output half.
pub fn jack_mode(side: i8) -> i8 {
    if side < 0 {
        -1
    } else if side > 0 {
        1
    } else {
        0
    }
}

fn jack_segment_range(lo: f32, hi: f32) -> (f32, f32) {
    if lo > hi {
        (0.0, 0.0)
    } else {
        (lo, hi)
    }
}

/// Projects a top-view point onto the allowed enclosure perimeter for a jack.
/// Left/input is limited to the left half of the perimeter (left wall plus the
/// left halves of the top and bottom walls); right/output mirrors that. Any
/// mode (0) accepts all four walls. Returns the projected centre and wall.
pub fn project_jack_position(mode: i8, px: f32, pz: f32, w: f32, d: f32) -> (f32, f32, JackWall) {
    let hw = w * 0.5;
    let hd = d * 0.5;
    let m = JACK_WALL_MARGIN;
    let (zlo, zhi) = jack_segment_range(-hd + m, hd - m);
    let (xlo, xhi) = jack_segment_range(-hw + m, hw - m);
    let (side_lo, side_hi) = match mode {
        m if m < 0 => jack_segment_range(xlo, xhi.min(0.0)),
        m if m > 0 => jack_segment_range(xlo.max(0.0), xhi),
        _ => (xlo, xhi),
    };
    let mut best: Option<(f32, f32, f32, JackWall)> = None;
    let mut consider = |wall: JackWall, qx: f32, qz: f32| {
        let dx = px - qx;
        let dz = pz - qz;
        let dist2 = dx * dx + dz * dz;
        let better = match best {
            None => true,
            Some((best_dist, _, _, _)) => dist2 < best_dist - 1e-6,
        };
        if better {
            best = Some((dist2, qx, qz, wall));
        }
    };
    if mode <= 0 {
        let qz = pz.clamp(zlo, zhi);
        consider(JackWall::Left, -hw, qz);
    }
    if mode >= 0 {
        let qz = pz.clamp(zlo, zhi);
        consider(JackWall::Right, hw, qz);
    }
    let q_top_x = px.clamp(side_lo, side_hi);
    consider(JackWall::Top, q_top_x, -hd);
    consider(JackWall::Bottom, q_top_x, hd);
    match best {
        Some((_, x, z, wall)) => (x, z, wall),
        None => (px, pz, JackWall::Right),
    }
}

/// Effective centre and wall of a jack, with a fallback for legacy projects
/// that stored `x = 0` and only a side sign. A clamped jack always has one
/// coordinate on its wall, so a non-boundary `x = 0` is unambiguous.
pub fn jack_placement(part: &Part, enc: &Enclosure) -> (f32, f32, JackWall) {
    let hw = enc.w * 0.5;
    let hd = enc.d * 0.5;
    let tol = 1e-3;
    let on_x = (part.x.abs() - hw).abs() <= tol;
    let on_z = (part.z.abs() - hd).abs() <= tol;
    if on_x && !on_z {
        return (
            part.x,
            part.z,
            if part.x < 0.0 { JackWall::Left } else { JackWall::Right },
        );
    }
    if on_z && !on_x {
        return (
            part.x,
            part.z,
            if part.z < 0.0 { JackWall::Top } else { JackWall::Bottom },
        );
    }
    if on_x && on_z {
        return (
            part.x,
            part.z,
            if part.x < 0.0 { JackWall::Left } else { JackWall::Right },
        );
    }
    let mode = jack_mode(part.side);
    if mode != 0 {
        let (zlo, zhi) = jack_segment_range(-hd + JACK_WALL_MARGIN, hd - JACK_WALL_MARGIN);
        let z = if zlo > zhi { 0.0 } else { part.z.clamp(zlo, zhi) };
        return if mode < 0 {
            (-hw, z, JackWall::Left)
        } else {
            (hw, z, JackWall::Right)
        };
    }
    project_jack_position(0, part.x, part.z, enc.w, enc.d)
}

pub fn jack_center(part: &Part, enc: &Enclosure) -> (f32, f32) {
    let (x, z, _) = jack_placement(part, enc);
    (x, z)
}

pub fn jack_wall_of(part: &Part, enc: &Enclosure) -> JackWall {
    let (_, _, wall) = jack_placement(part, enc);
    wall
}

/// Number of built-in label fonts (indexes 0..=FONT_COUNT - 1).
pub const FONT_COUNT: u8 = 13;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum TextAlign {
    Left,
    #[default]
    Center,
    Right,
}

impl TextAlign {
    fn is_default(&self) -> bool {
        matches!(self, TextAlign::Center)
    }
    pub fn label(self) -> &'static str {
        match self {
            TextAlign::Left => "Left",
            TextAlign::Center => "Center",
            TextAlign::Right => "Right",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum TextTransform {
    #[default]
    None,
    Uppercase,
    Lowercase,
    Capitalize,
}

impl TextTransform {
    fn is_default(&self) -> bool {
        matches!(self, TextTransform::None)
    }
    pub fn label(self) -> &'static str {
        match self {
            TextTransform::None => "None",
            TextTransform::Uppercase => "Uppercase",
            TextTransform::Lowercase => "Lowercase",
            TextTransform::Capitalize => "Capitalize",
        }
    }
}

fn is_false(v: &bool) -> bool {
    !*v
}
fn is_zero_u16(v: &u16) -> bool {
    *v == 0
}
fn is_zero_f32(v: &f32) -> bool {
    *v == 0.0
}
fn default_line_height() -> f32 {
    1.2
}
fn is_default_line_height(v: &f32) -> bool {
    (*v - 1.2).abs() < 1e-6
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Label {
    /// Stable identity, unique within a project.
    pub id: u64,
    pub text: String,
    pub x: f32,
    pub z: f32,
    pub size: f32, // glyph height in mm
    pub color: [f32; 3],
    /// Optional gradient paint for the label ink; takes precedence over `color`.
    #[serde(default)]
    pub gradient: Option<Gradient>,
    pub rotation: f32, // degrees
    pub font: u8,      // built-in index: 0 Barlow Condensed, 1 Anton, 2 Montserrat ... 12 Stardos Stencil
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_name: Option<String>,
    #[serde(default, skip_serializing_if = "is_zero_u16")]
    pub font_weight: u16, // 0 = auto/natural, else 100..=900
    #[serde(default, skip_serializing_if = "is_false")]
    pub italic: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub underline: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub strikethrough: bool,
    #[serde(default, skip_serializing_if = "is_zero_f32")]
    pub letter_spacing: f32, // em
    #[serde(default = "default_line_height", skip_serializing_if = "is_default_line_height")]
    pub line_height: f32, // 1.2
    #[serde(default, skip_serializing_if = "TextAlign::is_default")]
    pub text_align: TextAlign,
    #[serde(default, skip_serializing_if = "TextTransform::is_default")]
    pub text_transform: TextTransform,
    /// Layer visibility (hidden layers are skipped by previews and exports).
    #[serde(default = "default_true")]
    pub visible: bool,
    /// Locked layers stay selectable in the Layers panel but cannot be edited.
    #[serde(default)]
    pub locked: bool,
    /// Layers panel colour tag: 0 = none, 1..=8 = palette slot.
    #[serde(default)]
    pub color_tag: u8,
}

/// A Blender-style light type. Lights are scene objects, not parts of the pedal.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum LightKind {
    /// Omnidirectional point light with inverse-square falloff.
    Point,
    /// Directional sun light (position only places the viewport gizmo).
    Sun,
    /// Cone-shaped spot light aimed along the light direction.
    Spot,
    /// One-sided area light emitting from a square panel.
    Area,
}

impl LightKind {
    pub fn label(self) -> &'static str {
        match self {
            LightKind::Point => "Point",
            LightKind::Sun => "Sun",
            LightKind::Spot => "Spot",
            LightKind::Area => "Area",
        }
    }
}

/// A light object illuminating the pedal. Coordinates are world millimetres
/// (x across, y up from the pedal base, z toward the footswitch). `yaw` rotates
/// around the vertical axis (0° looks along −Z toward the back of the pedal) and
/// `pitch` tilts the beam down from horizontal (90° points straight down).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Light {
    /// Stable identity, unique within a project (shares the id space with parts/labels).
    pub id: u64,
    pub name: String,
    pub kind: LightKind,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    /// Azimuth in degrees around the vertical axis.
    pub yaw: f32,
    /// Downward tilt in degrees from horizontal (−89 = upward, 90 = straight down).
    pub pitch: f32,
    /// Light colour in sRGB (0..1 per channel).
    pub color: [f32; 3],
    /// Blender-style power: Watts for Point/Spot/Area, Strength for Sun.
    pub power: f32,
    /// Emitter size in millimetres (point/spot radius, area square side).
    pub size: f32,
    /// Spot cone opening angle in degrees (Spot only).
    pub spot_angle: f32,
    /// Spot edge softness, 0 (hard) .. 1 (soft).
    pub spot_blend: f32,
    /// Whether the light contributes to the scene.
    pub enabled: bool,
    /// Layer visibility (hidden lights are skipped by previews and exports).
    #[serde(default = "default_true")]
    pub visible: bool,
    /// Locked layers stay selectable in the Layers panel but cannot be edited.
    #[serde(default)]
    pub locked: bool,
    /// Layers panel colour tag: 0 = none, 1..=8 = palette slot.
    #[serde(default)]
    pub color_tag: u8,
}

impl Light {
    /// World-space emission direction derived from `yaw` and `pitch`.
    pub fn direction(&self) -> [f32; 3] {
        let yaw = self.yaw.to_radians();
        let pitch = self.pitch.to_radians();
        let cp = pitch.cos();
        [cp * yaw.sin(), -pitch.sin(), -cp * yaw.cos()]
    }
}

/// Highest valid layer colour tag (tags 1..=8 map into the palette).
pub const MAX_COLOR_TAG: u8 = 8;

/// Identifies any layer node in the layer tree.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LayerRef {
    Part { id: u64 },
    Label { id: u64 },
    Light { id: u64 },
    Group { id: u64 },
}

/// How a layer group behaves when its children are interacted with.
///
/// - `Organize` is a plain folder: clicking a child on the canvas selects that
///   individual item. Clicking the folder row selects the whole folder.
/// - `Part` treats its contents as one composite part: clicking any child on
///   the canvas selects the whole group and shows the group outline.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum GroupKind {
    #[default]
    Organize,
    Part,
}

/// A collapsible folder in the Layers panel. Group ids use their own sequence,
/// separate from item ids (`LayerRef` carries the kind, so both can share values).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LayerGroup {
    pub id: u64,
    #[serde(default)]
    pub group_type: GroupKind,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub collapsed: bool,
    /// When false, every child is hidden on canvas and in exports.
    #[serde(default = "default_true")]
    pub visible: bool,
    /// When true, every child is locked for editing.
    #[serde(default)]
    pub locked: bool,
    /// Layers panel colour tag: 0 = none, 1..=8 = palette slot.
    #[serde(default)]
    pub color_tag: u8,
    #[serde(default)]
    pub children: Vec<LayerNode>,
}

/// One node in the Layers panel tree. The list is ordered front-to-back
/// (index 0 is the top row). Every part, label and light appears exactly once.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LayerNode {
    Group { group: LayerGroup },
    Part { id: u64 },
    Label { id: u64 },
    Light { id: u64 },
}

fn default_bg_color() -> [f32; 3] {
    [22.0 / 255.0, 26.0 / 255.0, 34.0 / 255.0]
}
fn default_bg_shadow() -> f32 {
    0.65
}

/// Direction of a paint gradient.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum GradientKind {
    Linear,
    Radial,
}

fn default_gradient_kind() -> GradientKind {
    GradientKind::Linear
}
fn default_gradient_angle() -> f32 {
    180.0
}
fn default_gradient_stops() -> Vec<GradientStop> {
    vec![
        GradientStop { position: 0.0, color: default_bg_color() },
        GradientStop { position: 100.0, color: [10.0 / 255.0, 12.0 / 255.0, 18.0 / 255.0] },
    ]
}

/// One colour stop of a paint gradient (CSS-style, sRGB 0..1).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct GradientStop {
    /// Position along the gradient, 0..100.
    #[serde(default)]
    pub position: f32,
    /// Stop colour, sRGB 0..1.
    #[serde(default)]
    pub color: [f32; 3],
}

/// A linear or radial paint gradient shared by every gradient-capable field.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Gradient {
    #[serde(default = "default_gradient_kind")]
    pub kind: GradientKind,
    /// CSS degrees (180 = top to bottom, 90 = left to right); ignored for radial.
    #[serde(default = "default_gradient_angle")]
    pub angle: f32,
    /// Sorted colour stops, 2..=8 entries.
    #[serde(default = "default_gradient_stops")]
    pub stops: Vec<GradientStop>,
}

/// Backwards-compatible alias for the background gradient field.
pub type BackgroundGradient = Gradient;

/// The special Photoshop-style background layer: a studio backdrop behind the
/// pedal plus an optional floor that catches its cast shadow. Backdrop and
/// floor share one colour, one gradient or one imported image.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Background {
    /// Fallback studio colour shared by the backdrop and the floor (sRGB 0..1).
    #[serde(default = "default_bg_color")]
    pub color: [f32; 3],
    /// Optional gradient paint; takes precedence over `color`.
    #[serde(default)]
    pub gradient: Option<Gradient>,
    /// Optional imported PNG; when present it replaces the paint and textures
    /// the studio floor (managed artwork file).
    #[serde(default)]
    pub image: Option<EnclosureArt>,
    /// Draw a studio floor beneath the pedal that receives cast shadows.
    #[serde(default = "default_true")]
    pub floor: bool,
    /// Cast shadow strength, 0 (none) .. 1 (full).
    #[serde(default = "default_bg_shadow")]
    pub shadow: f32,
    /// Layer visibility; hidden backgrounds are skipped by previews and exports.
    #[serde(default = "default_true")]
    pub visible: bool,
    /// Locked layers stay selectable in the Layers panel but cannot be edited.
    #[serde(default)]
    pub locked: bool,
}

impl Default for Background {
    fn default() -> Self {
        Background {
            color: default_bg_color(),
            gradient: None,
            image: None,
            floor: true,
            shadow: default_bg_shadow(),
            visible: true,
            locked: false,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Project {
    pub schema_version: u32,
    pub next_id: u64,
    pub name: String,
    pub enclosure: Enclosure,
    /// Special background layer (backdrop + studio floor).
    #[serde(default)]
    pub background: Background,
    pub parts: Vec<Part>,
    pub labels: Vec<Label>,
    /// Scene lights (not part of the pedal geometry).
    #[serde(default)]
    pub lights: Vec<Light>,
    /// Layers panel organization tree. Normalized on load when missing.
    #[serde(default)]
    pub layers: Vec<LayerNode>,
}

pub const SCHEMA_VERSION: u32 = 1;

pub fn srgb_to_linear(c: [f32; 3]) -> [f32; 3] {
    [
        srgb_channel(c[0]),
        srgb_channel(c[1]),
        srgb_channel(c[2]),
    ]
}

fn srgb_channel(v: f32) -> f32 {
    let v = v.clamp(0.0, 1.0);
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

pub fn hex(c: u32) -> [f32; 3] {
    [
        ((c >> 16) & 0xff) as f32 / 255.0,
        ((c >> 8) & 0xff) as f32 / 255.0,
        (c & 0xff) as f32 / 255.0,
    ]
}

/// A truly blank starting point: just a 1590B enclosure, no parts, labels,
/// lights or layers. Used by the app on launch and by the Blank template.
pub fn empty_project() -> Project {
    Project {
        schema_version: SCHEMA_VERSION,
        next_id: 1,
        name: "untitled".into(),
        enclosure: Enclosure {
            preset: "1590B · 60.5 × 112 × 31".into(),
            w: 60.5,
            d: 112.0,
            h: 31.0,
            corner: 4.2,
            material: EnclosureMaterial::Powder,
            color: hex(0xb9ac96),
            gradient: None,
            screws: true,
            art: None,
        },
        background: Background::default(),
        parts: Vec::new(),
        labels: Vec::new(),
        lights: Vec::new(),
        layers: Vec::new(),
    }
}
pub fn default_project() -> Project {
    // Hardware palette inspired by the Neural DSP Archetype Mateus Asato pedals:
    // aged brass hardware, muted teal knobs/caps, cream powder-coated 1590B body.
    let brass = Finish::Brass;
    let teal = hex(0x35605d);
    let cream = hex(0xb9ac96);
    let dark_text = hex(0x0a0806);

    let mut parts = Vec::new();
    let mut next_id: u64 = 1;
    let mut alloc_id = || {
        let id = next_id;
        next_id += 1;
        id
    };

    let knob_specs = [("Drive", -17.0, -39.0, 0.58), ("Tone", 0.0, -39.0, 0.46), ("Level", 17.0, -39.0, 0.64)];
    for (i, (name, x, z, value)) in knob_specs.iter().enumerate() {
        parts.push(Part {
            id: alloc_id(),
            kind: PartKind::Knob,
            name: name.to_string(),
            x: *x,
            z: *z,
            size: 17.0,
            style: if i == 0 { 0 } else if i == 1 { 1 } else { 0 },
            finish: brass,
            color: teal,
            aux_color: cream,
            color_gradient: None,
            aux_gradient: None,
            on: false,
            side: 0,
            value: *value,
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
        });
    }
    parts.push(Part {
        id: alloc_id(),
        kind: PartKind::Led,
        name: "Status LED".into(),
        x: -19.0,
        z: -13.0,
        size: 8.0,
        style: 0,
        finish: brass,
        color: hex(0xff3b2f),
        aux_color: hex(0x5a0d0a),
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
    });
    parts.push(Part {
        id: alloc_id(),
        kind: PartKind::Toggle,
        name: "Mode toggle".into(),
        x: 19.0,
        z: -13.0,
        size: 15.0,
        style: 0,
        finish: brass,
        color: hex(0xa9c6c1),
        aux_color: hex(0xa9c6c1),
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
    });
    parts.push(Part {
        id: alloc_id(),
        kind: PartKind::Footswitch,
        name: "Footswitch".into(),
        x: 0.0,
        z: 33.0,
        size: 28.0,
        style: 0,
        finish: brass,
        color: teal,
        aux_color: cream,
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
    });
    parts.push(Part {
        id: alloc_id(),
        kind: PartKind::Jack,
        name: "Input jack".into(),
        x: -30.25,
        z: 12.0,
        size: 0.0,
        style: 0,
        finish: brass,
        color: brass_color(),
        aux_color: [0.02, 0.02, 0.02],
        color_gradient: None,
        aux_gradient: None,
        on: false,
        side: -1,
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
    });
    parts.push(Part {
        id: alloc_id(),
        kind: PartKind::Jack,
        name: "Output jack".into(),
        x: 30.25,
        z: 12.0,
        size: 0.0,
        style: 0,
        finish: brass,
        color: brass_color(),
        aux_color: [0.02, 0.02, 0.02],
        color_gradient: None,
        aux_gradient: None,
        on: false,
        side: 1,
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
    });

    let labels = vec![
        Label { id: alloc_id(), text: "VELVET DRIVE".into(), x: 0.0, z: -54.0, size: 3.4, color: dark_text, gradient: None, rotation: 0.0, font: 0, font_file: None, font_name: None, font_weight: 0, italic: false, underline: false, strikethrough: false, letter_spacing: 0.0, line_height: 1.2, text_align: TextAlign::Center, text_transform: TextTransform::None, visible: true, locked: false, color_tag: 0 },
        Label { id: alloc_id(), text: "DRIVE".into(), x: -17.0, z: -26.0, size: 2.35, color: dark_text, gradient: None, rotation: 0.0, font: 0, font_file: None, font_name: None, font_weight: 0, italic: false, underline: false, strikethrough: false, letter_spacing: 0.0, line_height: 1.2, text_align: TextAlign::Center, text_transform: TextTransform::None, visible: true, locked: false, color_tag: 0 },
        Label { id: alloc_id(), text: "TONE".into(), x: 0.0, z: -26.0, size: 2.35, color: dark_text, gradient: None, rotation: 0.0, font: 0, font_file: None, font_name: None, font_weight: 0, italic: false, underline: false, strikethrough: false, letter_spacing: 0.0, line_height: 1.2, text_align: TextAlign::Center, text_transform: TextTransform::None, visible: true, locked: false, color_tag: 0 },
        Label { id: alloc_id(), text: "LEVEL".into(), x: 17.0, z: -26.0, size: 2.35, color: dark_text, gradient: None, rotation: 0.0, font: 0, font_file: None, font_name: None, font_weight: 0, italic: false, underline: false, strikethrough: false, letter_spacing: 0.0, line_height: 1.2, text_align: TextAlign::Center, text_transform: TextTransform::None, visible: true, locked: false, color_tag: 0 },
        Label { id: alloc_id(), text: "STATUS".into(), x: -19.0, z: -5.5, size: 1.8, color: dark_text, gradient: None, rotation: 0.0, font: 0, font_file: None, font_name: None, font_weight: 0, italic: false, underline: false, strikethrough: false, letter_spacing: 0.0, line_height: 1.2, text_align: TextAlign::Center, text_transform: TextTransform::None, visible: true, locked: false, color_tag: 0 },
        Label { id: alloc_id(), text: "MODE".into(), x: 19.0, z: -5.5, size: 1.8, color: dark_text, gradient: None, rotation: 0.0, font: 0, font_file: None, font_name: None, font_weight: 0, italic: false, underline: false, strikethrough: false, letter_spacing: 0.0, line_height: 1.2, text_align: TextAlign::Center, text_transform: TextTransform::None, visible: true, locked: false, color_tag: 0 },
    ];

    let next_id = next_id;
    let lights: Vec<Light> = Vec::new();
    let layers = crate::layers::default_groups(&parts, &labels, &lights, 1);
    Project {
        schema_version: SCHEMA_VERSION,
        next_id,
        name: "velvet-drive".into(),
        enclosure: Enclosure {
            preset: "1590B · 60.5 × 112 × 31".into(),
            w: 60.5,
            d: 112.0,
            h: 31.0,
            corner: 4.2,
            material: EnclosureMaterial::Powder,
            color: cream,
            gradient: None,
            screws: true,
            art: None,
        },
        background: Background::default(),
        parts,
        labels,
        lights,
        layers,
    }
}

pub fn brass_color() -> [f32; 3] {
    hex(0xc9a76a)
}
