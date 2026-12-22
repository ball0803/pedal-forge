//! Built-in pedal layout templates for the New project picker.
//!
//! Each template is a complete, valid [`Project`] rendered in the picker as a
//! still 3D preview. Templates are physical layout archetypes — knob
//! arrangements, LED/switch placement and jack mounting — rather than copies
//! of one control row in different colours. Descriptions name common effects
//! that suit each arrangement.
//!
//! Every template ships with a ready-to-edit layer tree: each knob (or slider)
//! and its faceplate label form a **Part** group, switches and their labels do
//! the same, status LEDs are grouped with the footswitch (or toggle) they
//! indicate so both flip together, and the units live inside **Organize**
//! groups (`Knobs`, `Switches`, `Jacks`, `Labels`). Empty folders such as
//! `Scene lights` are never created.

use serde::{Deserialize, Serialize};

use crate::model::{
    brass_color, default_project, hex, Background, Enclosure, EnclosureMaterial, Finish, GroupKind,
    Label, LayerGroup, LayerNode, Part, PartKind, Project, TextAlign, TextTransform, SCHEMA_VERSION,
};

/// CAD hardware models used by the templates instead of the built-in
/// procedural drawings, starting from the first model offered in the picker.
const KNOB_COMPONENT: &str = "grayhill-947705-017";
const KNOB_COMPONENT_DIAMETER: f32 = 9.4;
const TOGGLE_COMPONENT: &str = "mts-102-a2";
const FOOTSWITCH_COMPONENT: &str = "3pdt-led-footswitch";

/// One selectable starting point in the New project dialog.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct PedalTemplate {
    pub id: String,
    pub name: String,
    pub description: String,
    pub project: Project,
}

/// Every built-in template, in picker order (blank first, then layouts).
pub fn templates() -> Vec<PedalTemplate> {
    vec![
        PedalTemplate {
            id: "blank".into(),
            name: "Blank · 1590B".into(),
            description: "The default Pedal Forge pedal — a clean 1590B base to customize.".into(),
            project: blank_project(),
        },
        mini_1_knob(),
        vertical_2_knob(),
        triangle_3_knob(),
        top_jack_3_knob(),
        grid_5_knob(),
        grid_4_knob(),
        top_jack_4_knob(),
        row_5_knob(),
        grid_6_knob(),
        six_band_sliders(),
        dual_footswitch(),
        vertical_3_knob(),
    ]
}

struct OpenGroup {
    name: String,
    group_type: GroupKind,
    children: Vec<LayerNode>,
}

struct Builder {
    name: &'static str,
    enclosure: Enclosure,
    finish: Finish,
    knob_color: [f32; 3],
    knob_aux: [f32; 3],
    label_color: [f32; 3],
    parts: Vec<Part>,
    labels: Vec<Label>,
    roots: Vec<LayerNode>,
    open_groups: Vec<OpenGroup>,
    next_id: u64,
    next_group_id: u64,
}

impl Builder {
    #[allow(clippy::too_many_arguments)]
    fn new(
        name: &'static str,
        preset_index: usize,
        material: EnclosureMaterial,
        body: u32,
        finish: Finish,
        knob: u32,
        knob_aux: u32,
        label: u32,
    ) -> Self {
        let (preset, w, d, h, corner) = crate::model::ENCLOSURE_PRESETS[preset_index];
        Self {
            name,
            enclosure: Enclosure {
                preset: preset.to_string(),
                w,
                d,
                h,
                corner,
                material,
                color: hex(body),
                gradient: None,
                screws: true,
                art: None,
            },
            finish,
            knob_color: hex(knob),
            knob_aux: hex(knob_aux),
            label_color: hex(label),
            parts: Vec::new(),
            labels: Vec::new(),
            roots: Vec::new(),
            open_groups: Vec::new(),
            next_id: 1,
            next_group_id: 1,
        }
    }

    fn alloc(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        id
    }

    fn push_node(&mut self, node: LayerNode) {
        if let Some(group) = self.open_groups.last_mut() {
            group.children.push(node);
        } else {
            self.roots.push(node);
        }
    }

    fn begin_group(&mut self, name: &str, group_type: GroupKind) {
        self.open_groups.push(OpenGroup {
            name: name.to_string(),
            group_type,
            children: Vec::new(),
        });
    }

    fn end_group(&mut self) {
        let Some(group) = self.open_groups.pop() else {
            return;
        };
        if group.children.is_empty() {
            return;
        }
        let id = self.next_group_id;
        self.next_group_id += 1;
        let node = layer_group(id, group.group_type, &group.name, group.children);
        self.push_node(node);
    }

    fn organize(&mut self, name: &str, f: impl FnOnce(&mut Self)) {
        self.begin_group(name, GroupKind::Organize);
        f(self);
        self.end_group();
    }

    fn part_group(&mut self, name: &str, f: impl FnOnce(&mut Self)) {
        self.begin_group(name, GroupKind::Part);
        f(self);
        self.end_group();
    }

    fn base_part(&mut self, kind: PartKind, name: &str, x: f32, z: f32, size: f32) -> Part {
        Part {
            id: self.alloc(),
            kind,
            name: name.to_string(),
            x,
            z,
            size,
            style: 0,
            finish: self.finish,
            color: self.knob_color,
            aux_color: self.knob_aux,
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
        }
    }

    fn knob(&mut self, name: &str, x: f32, z: f32, size: f32, style: u8, value: f32) {
        let mut part = self.base_part(PartKind::Knob, name, x, z, size);
        part.style = style;
        part.value = value;
        part.component = KNOB_COMPONENT.to_string();
        // Scale the CAD knob model to the requested footprint (clamped 50–200%).
        part.scale = (size / KNOB_COMPONENT_DIAMETER).clamp(0.5, 2.0);
        part.indicator_style = 3;
        let id = part.id;
        self.parts.push(part);
        self.push_node(LayerNode::Part { id });
    }

    fn toggle(&mut self, name: &str, x: f32, z: f32, on: bool) {
        let mut part = self.base_part(PartKind::Toggle, name, x, z, 15.0);
        part.on = on;
        part.component = TOGGLE_COMPONENT.to_string();
        part.color = self.knob_aux;
        part.aux_color = self.knob_aux;
        part.color_metallic = 0.35;
        part.color_roughness = 0.28;
        let id = part.id;
        self.parts.push(part);
        self.push_node(LayerNode::Part { id });
    }

    fn led(&mut self, name: &str, x: f32, z: f32, color: u32) {
        let lit = hex(color);
        let mut part = self.base_part(PartKind::Led, name, x, z, 8.0);
        part.on = true;
        part.color = lit;
        part.aux_color = [lit[0] * 0.35, lit[1] * 0.35, lit[2] * 0.35];
        let id = part.id;
        self.parts.push(part);
        self.push_node(LayerNode::Part { id });
    }

    fn footswitch(&mut self, name: &str, x: f32, z: f32) {
        let mut part = self.base_part(PartKind::Footswitch, name, x, z, 28.0);
        part.component = FOOTSWITCH_COMPONENT.to_string();
        part.color = self.knob_color;
        part.aux_color = self.knob_aux;
        // Start in the same active state as the status LED in its Part group.
        part.on = true;
        let id = part.id;
        self.parts.push(part);
        self.push_node(LayerNode::Part { id });
    }

    fn jack_at(&mut self, name: &str, mode: i8, x: f32, z: f32) {
        let mut part = self.base_part(PartKind::Jack, name, x, z, 0.0);
        part.side = mode;
        part.color = brass_color();
        part.aux_color = [0.02, 0.02, 0.02];
        let id = part.id;
        self.parts.push(part);
        self.push_node(LayerNode::Part { id });
    }

    /// Input on the left wall, output on the right wall at the same depth.
    fn jacks_side_straight(&mut self, z: f32) {
        let hw = self.enclosure.w * 0.5;
        self.jack_at("Input jack", -1, -hw, z);
        self.jack_at("Output jack", 1, hw, z);
    }

    fn slider(&mut self, name: &str, x: f32, z: f32, value: f32) {
        let mut part = self.base_part(PartKind::Slider, name, x, z, 0.0);
        part.finish = Finish::Nickel;
        part.color = hex(0x24262a);
        part.aux_color = hex(0xf4f1ea);
        part.component = crate::components::DEFAULT_SLIDER_COMPONENT.to_string();
        part.embed = 2.0;
        part.value = value;
        part.color_roughness = 0.42;
        let id = part.id;
        self.parts.push(part);
        self.push_node(LayerNode::Part { id });
    }

    fn label(&mut self, text: &str, x: f32, z: f32, size: f32) {
        self.label_font(text, x, z, size, 0);
    }

    fn label_font(&mut self, text: &str, x: f32, z: f32, size: f32, font: u8) {
        let id = self.alloc();
        self.labels.push(Label {
            id,
            text: text.to_string(),
            x,
            z,
            size,
            color: self.label_color,
            gradient: None,
            rotation: 0.0,
            font,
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
        self.push_node(LayerNode::Label { id });
    }

    fn build(mut self) -> Project {
        while !self.open_groups.is_empty() {
            self.end_group();
        }
        let next_id = self.next_id;
        let lights = Vec::new();
        Project {
            schema_version: SCHEMA_VERSION,
            next_id,
            name: self.name.to_string(),
            enclosure: self.enclosure,
            background: Background::default(),
            parts: self.parts,
            labels: self.labels,
            lights,
            layers: self.roots,
        }
    }
}

fn layer_group(
    id: u64,
    group_type: GroupKind,
    name: &str,
    children: Vec<LayerNode>,
) -> LayerNode {
    LayerNode::Group {
        group: LayerGroup {
            id,
            group_type,
            name: name.to_string(),
            collapsed: false,
            visible: true,
            locked: false,
            color_tag: 0,
            children,
        },
    }
}

fn finish_template(id: &str, name: &str, description: &str, builder: Builder) -> PedalTemplate {
    PedalTemplate {
        id: id.into(),
        name: name.into(),
        description: description.into(),
        project: builder.build(),
    }
}

// Preset indexes match `model::ENCLOSURE_PRESETS`:
// 0 = 1590B, 1 = 125B, 2 = 1590A, 3 = 1590BB, 4 = 1590B landscape.

/// The default pedal, upgraded to the same CAD hardware models and grouped
/// layer tree as the layouts.
fn blank_project() -> Project {
    let mut project = default_project();
    for part in &mut project.parts {
        match part.kind {
            PartKind::Knob => {
                part.component = KNOB_COMPONENT.to_string();
                part.scale = (part.size / KNOB_COMPONENT_DIAMETER).clamp(0.5, 2.0);
                part.indicator_style = 3;
            }
            PartKind::Toggle => part.component = TOGGLE_COMPONENT.to_string(),
            PartKind::Footswitch => {
                part.component = FOOTSWITCH_COMPONENT.to_string();
                part.on = true;
            }
            _ => {}
        }
    }

    let part_id = |name: &str| {
        project
            .parts
            .iter()
            .find(|part| part.name == name)
            .map(|part| part.id)
            .unwrap_or_else(|| panic!("blank template is missing part {name}"))
    };
    let label_id = |text: &str| {
        project
            .labels
            .iter()
            .find(|label| label.text == text)
            .map(|label| label.id)
            .unwrap_or_else(|| panic!("blank template is missing label {text}"))
    };

    let drive = part_id("Drive");
    let tone = part_id("Tone");
    let level = part_id("Level");
    let status_led = part_id("Status LED");
    let mode_toggle = part_id("Mode toggle");
    let footswitch = part_id("Footswitch");
    let input_jack = part_id("Input jack");
    let output_jack = part_id("Output jack");
    let drive_label = label_id("DRIVE");
    let tone_label = label_id("TONE");
    let level_label = label_id("LEVEL");
    let status_label = label_id("STATUS");
    let mode_label = label_id("MODE");
    let title_label = label_id("VELVET DRIVE");

    project.layers = vec![
        layer_group(
            1,
            GroupKind::Organize,
            "Knobs",
            vec![
                layer_group(
                    2,
                    GroupKind::Part,
                    "Drive",
                    vec![
                        LayerNode::Part { id: drive },
                        LayerNode::Label { id: drive_label },
                    ],
                ),
                layer_group(
                    3,
                    GroupKind::Part,
                    "Tone",
                    vec![
                        LayerNode::Part { id: tone },
                        LayerNode::Label { id: tone_label },
                    ],
                ),
                layer_group(
                    4,
                    GroupKind::Part,
                    "Level",
                    vec![
                        LayerNode::Part { id: level },
                        LayerNode::Label { id: level_label },
                    ],
                ),
            ],
        ),
        layer_group(
            5,
            GroupKind::Organize,
            "Switches",
            vec![
                layer_group(
                    6,
                    GroupKind::Part,
                    "Footswitch + status LED",
                    vec![
                        LayerNode::Part { id: footswitch },
                        LayerNode::Part { id: status_led },
                        LayerNode::Label { id: status_label },
                    ],
                ),
                layer_group(
                    7,
                    GroupKind::Part,
                    "Mode switch",
                    vec![
                        LayerNode::Part { id: mode_toggle },
                        LayerNode::Label { id: mode_label },
                    ],
                ),
            ],
        ),
        layer_group(
            8,
            GroupKind::Organize,
            "Jacks",
            vec![
                layer_group(
                    9,
                    GroupKind::Part,
                    "Input jack",
                    vec![LayerNode::Part { id: input_jack }],
                ),
                layer_group(
                    10,
                    GroupKind::Part,
                    "Output jack",
                    vec![LayerNode::Part { id: output_jack }],
                ),
            ],
        ),
        layer_group(
            11,
            GroupKind::Organize,
            "Labels",
            vec![LayerNode::Label { id: title_label }],
        ),
    ];
    project
}

/// 1590A: one centred knob, LED under it, footswitch at the bottom.
fn mini_1_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "mini-1-knob",
        2,
        EnclosureMaterial::Powder,
        0x2c5e91,
        Finish::Nickel,
        0xf0e8d6,
        0x202227,
        0xf8f1e3,
    );
    b.organize("Knobs", |b| {
        b.part_group("Level", |b| {
            b.knob("Level", 0.0, -21.0, 18.0, 0, 0.62);
            b.label("LEVEL", 0.0, -8.0, 1.5);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 27.0);
            b.led("Status LED", 0.0, 1.0, 0x5ee08a);
            b.label("STATUS", 0.0, 8.5, 1.4);
        });
    });
    b.organize("Jacks", |b| {
        let hw = b.enclosure.w * 0.5;
        b.part_group("Input jack", |b| {
            b.jack_at("Input jack", -1, -hw, 8.0);
        });
        b.part_group("Output jack", |b| {
            b.jack_at("Output jack", 1, hw, 8.0);
        });
    });
    b.organize("Labels", |b| {
        b.label_font("BOOST", 0.0, -39.0, 2.8, 11);
    });
    finish_template(
        "mini-1-knob",
        "Mini 1-Knob",
        "Single-knob 1590A mini with straight side jacks — boost, buffer, treble booster or one-knob fuzz.",
        b,
    )
}

/// 125B: two stacked knobs, LED below, slanted side jacks (input high, output low).
fn vertical_2_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "vertical-2-knob",
        1,
        EnclosureMaterial::Powder,
        0x5b5f63,
        Finish::Nickel,
        0x1c1d20,
        0xe9e1cf,
        0xf3eee2,
    );
    b.organize("Knobs", |b| {
        b.part_group("Level", |b| {
            b.knob("Level", 0.0, -40.0, 15.0, 0, 0.62);
            b.label("LEVEL", 0.0, -50.0, 1.7);
        });
        b.part_group("Fuzz", |b| {
            b.knob("Fuzz", 0.0, -16.0, 19.0, 1, 0.7);
            b.label("FUZZ", 0.0, -29.0, 1.8);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 36.0);
            b.led("Status LED", 0.0, 2.0, 0xff3b2f);
            b.label("STATUS", 0.0, 9.5, 1.5);
        });
    });
    b.organize("Jacks", |b| {
        let hw = b.enclosure.w * 0.5;
        b.part_group("Input jack", |b| {
            b.jack_at("Input jack", -1, -hw, -14.0);
            b.label("IN", -27.0, -14.0, 1.3);
        });
        b.part_group("Output jack", |b| {
            b.jack_at("Output jack", 1, hw, 16.0);
            b.label("OUT", 27.0, 16.0, 1.3);
        });
    });
    b.organize("Labels", |b| {
        b.label_font("FUZZ", 0.0, -55.0, 3.0, 1);
    });
    finish_template(
        "vertical-2-knob",
        "Vertical 2-Knob",
        "Stacked knobs on a compact 125B with slanted side jacks — fuzz, boost or one-control-per-row builds.",
        b,
    )
}

/// 1590B: two knobs up top, one centred below, LED between the top knobs,
/// toggle left of the lower knob, straight side jacks.
fn triangle_3_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "triangle-3-knob",
        0,
        EnclosureMaterial::Powder,
        0x8b6f47,
        Finish::Brass,
        0xf0e8d6,
        0x202227,
        0xfaf4e5,
    );
    b.organize("Knobs", |b| {
        b.part_group("Volume", |b| {
            b.knob("Volume", -15.0, -37.0, 16.0, 0, 0.6);
            b.label("VOLUME", -15.0, -25.0, 1.6);
        });
        b.part_group("Tone", |b| {
            b.knob("Tone", 15.0, -37.0, 16.0, 1, 0.5);
            b.label("TONE", 15.0, -25.0, 1.6);
        });
        b.part_group("Gain", |b| {
            b.knob("Gain", 0.0, -10.0, 16.0, 0, 0.58);
            b.label("GAIN", 0.0, 1.5, 1.8);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 34.0);
            b.led("Status LED", 0.0, -37.0, 0xffd166);
            b.label("STATUS", 0.0, -25.0, 1.3);
        });
        b.part_group("Mode switch", |b| {
            b.toggle("Mode", -20.0, -10.0, true);
            b.label("MODE", -20.0, 1.5, 1.4);
        });
    });
    b.organize("Jacks", |b| {
        b.jacks_side_straight(8.0);
    });
    b.organize("Labels", |b| {
        b.label_font("DRIVE", 0.0, -53.0, 3.0, 0);
    });
    finish_template(
        "triangle-3-knob",
        "Triangle 3-Knob",
        "Two-up, one-down triangle with straight side jacks — the classic overdrive, distortion and fuzz layout.",
        b,
    )
}

/// 125B: three knobs in a row, LED + toggle, input/output on the top wall.
fn top_jack_3_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "top-jack-3-knob",
        1,
        EnclosureMaterial::Powder,
        0x2e6f56,
        Finish::Brass,
        0x1d2024,
        0xe7dfcc,
        0xf2ecdc,
    );
    b.organize("Knobs", |b| {
        b.part_group("Attack", |b| {
            b.knob("Attack", -19.0, -32.0, 15.0, 0, 0.4);
            b.label("ATTACK", -19.0, -21.0, 1.5);
        });
        b.part_group("Level", |b| {
            b.knob("Level", 0.0, -32.0, 15.0, 1, 0.62);
            b.label("LEVEL", 0.0, -21.0, 1.5);
        });
        b.part_group("Release", |b| {
            b.knob("Release", 19.0, -32.0, 15.0, 0, 0.5);
            b.label("RELEASE", 19.0, -21.0, 1.5);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 38.0);
            b.led("Status LED", -19.0, -8.0, 0x5ee08a);
            b.label("STATUS", -19.0, 3.0, 1.4);
        });
        b.part_group("Mode switch", |b| {
            b.toggle("Mode", 19.0, -8.0, true);
            b.label("MODE", 19.0, 3.0, 1.4);
        });
    });
    b.organize("Jacks", |b| {
        let hd = b.enclosure.d * 0.5;
        b.part_group("Input jack", |b| {
            b.jack_at("Input jack", -1, -10.0, -hd);
            b.label("IN", -10.0, -54.8, 1.4);
        });
        b.part_group("Output jack", |b| {
            b.jack_at("Output jack", 1, 10.0, -hd);
            b.label("OUT", 10.0, -54.8, 1.4);
        });
    });
    b.organize("Labels", |b| {
        b.label_font("COMP", 0.0, -47.0, 3.2, 11);
    });
    finish_template(
        "top-jack-3-knob",
        "Top-Jack 3-Knob",
        "Three knobs in a row with top-mounted input/output — board-friendly overdrive, compressor or clean boost.",
        b,
    )
}

/// 125B: five knobs in a two-column by three-row grid with the LED filling the
/// sixth slot, compact slanted side jacks.
fn grid_5_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "grid-5-knob-2x3",
        1,
        EnclosureMaterial::Powder,
        0x1d232c,
        Finish::Nickel,
        0x111418,
        0xe8e2d4,
        0xf2ede2,
    );
    b.organize("Knobs", |b| {
        b.part_group("Volume", |b| {
            b.knob("Volume", -15.5, -41.0, 13.0, 0, 0.55);
            b.label("VOL", -15.5, -31.0, 1.4);
        });
        b.part_group("Treble", |b| {
            b.knob("Treble", 15.5, -41.0, 13.0, 1, 0.5);
            b.label("TRE", 15.5, -31.0, 1.4);
        });
        b.part_group("Gain", |b| {
            b.knob("Gain", -15.5, -20.0, 13.0, 0, 0.58);
            b.label("GAIN", -15.5, -10.0, 1.4);
        });
        b.part_group("Mid", |b| {
            b.knob("Mid", 15.5, -20.0, 13.0, 1, 0.52);
            b.label("MID", 15.5, -10.0, 1.4);
        });
        b.part_group("Bass", |b| {
            b.knob("Bass", 15.5, 1.0, 13.0, 0, 0.5);
            b.label("BASS", 15.5, 11.0, 1.4);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 36.0);
            b.led("Status LED", -15.5, 1.0, 0x4fc3ff);
            b.label("LED", -15.5, 11.0, 1.3);
        });
    });
    b.organize("Jacks", |b| {
        let hw = b.enclosure.w * 0.5;
        b.part_group("Input jack", |b| {
            b.jack_at("Input jack", -1, -hw, -14.0);
            b.label("IN", -27.0, -14.0, 1.2);
        });
        b.part_group("Output jack", |b| {
            b.jack_at("Output jack", 1, hw, 16.0);
            b.label("OUT", 27.0, 16.0, 1.2);
        });
    });
    b.organize("Labels", |b| {
        b.label_font("PREAMP", 0.0, -55.0, 2.8, 0);
    });
    finish_template(
        "grid-5-knob-2x3",
        "5-Knob 2×3 Grid",
        "Compact two-column grid with an in-line LED and slanted side jacks — preamp, multi-band EQ or amp-in-a-box.",
        b,
    )
}

/// 1590B: four knobs in a 2×2 square, LED and toggle centred between the rows,
/// straight side jacks.
fn grid_4_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "grid-4-knob-2x2",
        0,
        EnclosureMaterial::Powder,
        0x6d3f8e,
        Finish::Nickel,
        0xeee7d7,
        0x1f2226,
        0xf5eedf,
    );
    b.organize("Knobs", |b| {
        b.part_group("Rate", |b| {
            b.knob("Rate", -14.0, -34.0, 15.0, 0, 0.42);
            b.label("RATE", -14.0, -22.0, 1.6);
        });
        b.part_group("Depth", |b| {
            b.knob("Depth", 14.0, -34.0, 15.0, 1, 0.55);
            b.label("DEPTH", 14.0, -22.0, 1.6);
        });
        b.part_group("Feedback", |b| {
            b.knob("Feedback", -14.0, -10.0, 15.0, 1, 0.35);
            b.label("FEEDBACK", -14.0, 1.5, 1.6);
        });
        b.part_group("Mix", |b| {
            b.knob("Mix", 14.0, -10.0, 15.0, 0, 0.5);
            b.label("MIX", 14.0, 1.5, 1.6);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 34.0);
            b.led("Status LED", 0.0, -22.0, 0x5ee08a);
        });
        b.part_group("Mode switch", |b| {
            b.toggle("Mode", 0.0, 1.5, true);
            b.label("MODE", 0.0, 11.5, 1.4);
        });
    });
    b.organize("Jacks", |b| {
        b.jacks_side_straight(8.0);
    });
    b.organize("Labels", |b| {
        b.label_font("CHORUS", 0.0, -53.0, 3.0, 0);
    });
    finish_template(
        "grid-4-knob-2x2",
        "4-Knob 2×2 Grid",
        "Square 2×2 knob grid with straight side jacks — modulation, compressor or reverb controls at a glance.",
        b,
    )
}

/// 1590B: four knobs in a row, LED + toggle, top-mounted input/output.
fn top_jack_4_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "top-jack-4-knob",
        0,
        EnclosureMaterial::Powder,
        0x20374c,
        Finish::Nickel,
        0xe9e1cf,
        0x1f2226,
        0xf5eedf,
    );
    b.organize("Knobs", |b| {
        b.part_group("Time", |b| {
            b.knob("Time", -21.0, -31.0, 13.0, 0, 0.55);
            b.label("TIME", -21.0, -20.0, 1.5);
        });
        b.part_group("Feedback", |b| {
            b.knob("Feedback", -7.0, -31.0, 13.0, 1, 0.45);
            b.label("FEEDBACK", -7.0, -20.0, 1.45);
        });
        b.part_group("Mix", |b| {
            b.knob("Mix", 7.0, -31.0, 13.0, 0, 0.5);
            b.label("MIX", 7.0, -20.0, 1.5);
        });
        b.part_group("Tone", |b| {
            b.knob("Tone", 21.0, -31.0, 13.0, 1, 0.52);
            b.label("TONE", 21.0, -20.0, 1.5);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 32.0);
            b.led("Status LED", -19.0, -6.0, 0xff3b2f);
            b.label("STATUS", -19.0, 5.0, 1.4);
        });
        b.part_group("Mode switch", |b| {
            b.toggle("Mode", 19.0, -6.0, true);
            b.label("MODE", 19.0, 5.0, 1.4);
        });
    });
    b.organize("Jacks", |b| {
        let hd = b.enclosure.d * 0.5;
        b.part_group("Input jack", |b| {
            b.jack_at("Input jack", -1, -8.0, -hd);
            b.label("IN", -8.0, -50.5, 1.4);
        });
        b.part_group("Output jack", |b| {
            b.jack_at("Output jack", 1, 8.0, -hd);
            b.label("OUT", 8.0, -50.5, 1.4);
        });
    });
    b.organize("Labels", |b| {
        b.label_font("DELAY", 0.0, -44.0, 3.0, 0);
    });
    finish_template(
        "top-jack-4-knob",
        "Top-Jack 4-Knob Row",
        "Four knobs across the top face with top-mounted jacks — delay, reverb, chorus or compressor on a tidy board.",
        b,
    )
}

/// 1590BB: five knobs in one wide row, straight side jacks.
fn row_5_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "row-5-knob",
        3,
        EnclosureMaterial::Powder,
        0x20242b,
        Finish::Brass,
        0xe9dfc8,
        0x1f2226,
        0xe8dcc0,
    );
    b.organize("Knobs", |b| {
        b.part_group("Gain", |b| {
            b.knob("Gain", -32.0, -40.0, 15.0, 0, 0.56);
            b.label("GAIN", -32.0, -28.0, 2.0);
        });
        b.part_group("Bass", |b| {
            b.knob("Bass", -16.0, -40.0, 15.0, 1, 0.5);
            b.label("BASS", -16.0, -28.0, 2.0);
        });
        b.part_group("Mid", |b| {
            b.knob("Mid", 0.0, -40.0, 15.0, 0, 0.52);
            b.label("MID", 0.0, -28.0, 2.0);
        });
        b.part_group("Treble", |b| {
            b.knob("Treble", 16.0, -40.0, 15.0, 1, 0.54);
            b.label("TREBLE", 16.0, -28.0, 2.0);
        });
        b.part_group("Level", |b| {
            b.knob("Level", 32.0, -40.0, 15.0, 0, 0.62);
            b.label("LEVEL", 32.0, -28.0, 2.0);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 34.0);
            b.led("Status LED", -32.0, -13.0, 0xff3b2f);
            b.label("STATUS", -32.0, -4.5, 1.6);
        });
        b.part_group("Voice switch", |b| {
            b.toggle("Voice", 32.0, -13.0, true);
            b.label("VOICE", 32.0, -4.5, 1.6);
        });
    });
    b.organize("Jacks", |b| {
        b.jacks_side_straight(10.0);
    });
    b.organize("Labels", |b| {
        b.label_font("PREAMP", 0.0, -55.0, 3.4, 0);
    });
    finish_template(
        "row-5-knob",
        "5-Knob Row",
        "Wide 1590BB single row with straight side jacks — preamp, amp-in-a-box or 3-band EQ with gain and level.",
        b,
    )
}

/// 125B: six knobs in a three-column by two-row grid, slanted side jacks.
fn grid_6_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "grid-6-knob-3x2",
        1,
        EnclosureMaterial::Powder,
        0x2c6a70,
        Finish::Brass,
        0xeee7d7,
        0x1f2226,
        0xf5eedf,
    );
    b.organize("Knobs", |b| {
        b.part_group("Mix", |b| {
            b.knob("Mix", -20.0, -36.0, 14.0, 0, 0.5);
            b.label("MIX", -20.0, -23.5, 1.5);
        });
        b.part_group("Decay", |b| {
            b.knob("Decay", 0.0, -36.0, 14.0, 1, 0.58);
            b.label("DECAY", 0.0, -23.5, 1.5);
        });
        b.part_group("Tone", |b| {
            b.knob("Tone", 20.0, -36.0, 14.0, 0, 0.52);
            b.label("TONE", 20.0, -23.5, 1.5);
        });
        b.part_group("Pre-delay", |b| {
            b.knob("Pre-delay", -20.0, -11.0, 14.0, 1, 0.35);
            b.label("PRE", -20.0, 1.5, 1.5);
        });
        b.part_group("Mod", |b| {
            b.knob("Mod", 0.0, -11.0, 14.0, 0, 0.4);
            b.label("MOD", 0.0, 1.5, 1.5);
        });
        b.part_group("Level", |b| {
            b.knob("Level", 20.0, -11.0, 14.0, 1, 0.6);
            b.label("LEVEL", 20.0, 1.5, 1.5);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 38.0);
            b.led("Status LED", -20.0, 13.0, 0xffb347);
        });
        b.part_group("Mode switch", |b| {
            b.toggle("Mode", 20.0, 13.0, true);
        });
    });
    b.organize("Jacks", |b| {
        let hw = b.enclosure.w * 0.5;
        b.part_group("Input jack", |b| {
            b.jack_at("Input jack", -1, -hw, -10.0);
            b.label("IN", -27.0, -10.0, 1.2);
        });
        b.part_group("Output jack", |b| {
            b.jack_at("Output jack", 1, hw, 16.0);
            b.label("OUT", 27.0, 16.0, 1.2);
        });
    });
    b.organize("Labels", |b| {
        b.label_font("REVERB", 0.0, -55.0, 3.0, 0);
    });
    finish_template(
        "grid-6-knob-3x2",
        "6-Knob 3×2 Grid",
        "Three columns by two rows with slanted side jacks — spacious modulation, reverb or delay controls.",
        b,
    )
}

/// 1590BB: six 60 mm sliders, straight side jacks.
fn six_band_sliders() -> PedalTemplate {
    let mut b = Builder::new(
        "six-band-sliders",
        3,
        EnclosureMaterial::Brushed,
        0xc7ccd2,
        Finish::Nickel,
        0x24262a,
        0xf4f1ea,
        0x16181c,
    );
    let bands = [
        ("100", "100 Hz", -36.25),
        ("200", "200 Hz", -21.75),
        ("400", "400 Hz", -7.25),
        ("800", "800 Hz", 7.25),
        ("1.6K", "1.6 kHz", 21.75),
        ("3.2K", "3.2 kHz", 36.25),
    ];
    b.organize("Sliders", |b| {
        for (name, group_name, x) in bands {
            b.part_group(group_name, |b| {
                b.slider(name, x, -12.0, 0.5);
                b.label(name, x, -45.0, 1.8);
            });
        }
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 36.0);
            b.led("Status LED", -28.0, 20.0, 0x65e08c);
            b.label("STATUS", -28.0, 27.5, 1.8);
        });
    });
    b.organize("Jacks", |b| {
        b.jacks_side_straight(0.0);
    });
    b.organize("Labels", |b| {
        b.label_font("SIX BAND EQ", 0.0, -54.0, 2.9, 8);
    });
    finish_template(
        "six-band-sliders",
        "6-Band Sliders",
        "Six 60 mm sliders in a 1590BB with straight side jacks — graphic EQ, filter bank or tone-sculpting panel.",
        b,
    )
}

/// 1590BB: two footswitches, four knobs above, one LED per switch.
fn dual_footswitch() -> PedalTemplate {
    let mut b = Builder::new(
        "dual-footswitch",
        3,
        EnclosureMaterial::Powder,
        0x39414b,
        Finish::Nickel,
        0xeee7d7,
        0x1f2226,
        0xf5eedf,
    );
    b.organize("Knobs", |b| {
        b.part_group("Time", |b| {
            b.knob("Time", -30.0, -40.0, 16.0, 0, 0.55);
            b.label("TIME", -30.0, -27.0, 2.0);
        });
        b.part_group("Feedback", |b| {
            b.knob("Feedback", -10.0, -40.0, 16.0, 1, 0.45);
            b.label("FEEDBACK", -10.0, -27.0, 1.95);
        });
        b.part_group("Mix", |b| {
            b.knob("Mix", 10.0, -40.0, 16.0, 0, 0.5);
            b.label("MIX", 10.0, -27.0, 2.0);
        });
        b.part_group("Tone", |b| {
            b.knob("Tone", 30.0, -40.0, 16.0, 1, 0.52);
            b.label("TONE", 30.0, -27.0, 2.0);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Bypass switch + status LED", |b| {
            b.footswitch("Bypass footswitch", -22.0, 36.0);
            b.led("Status LED", -30.0, -13.0, 0xff3b2f);
            b.label("STATUS", -30.0, -4.5, 1.6);
            b.label("BYPASS", -22.0, 16.0, 1.6);
        });
        b.part_group("Tap switch + tempo LED", |b| {
            b.footswitch("Tap footswitch", 22.0, 36.0);
            b.led("Tempo LED", 30.0, -13.0, 0xffb347);
            b.label("TEMPO", 30.0, -4.5, 1.6);
            b.label("TAP", 22.0, 16.0, 1.6);
        });
    });
    b.organize("Jacks", |b| {
        b.jacks_side_straight(8.0);
    });
    b.organize("Labels", |b| {
        b.label_font("TAP DELAY", 0.0, -55.0, 3.2, 0);
    });
    finish_template(
        "dual-footswitch",
        "Dual Footswitch",
        "Two footswitches with status and tempo LEDs — tap delay, looper, dual-channel or A/B utility.",
        b,
    )
}

/// 125B: three knobs stacked in one column, LED + toggle either side, straight
/// side jacks.
fn vertical_3_knob() -> PedalTemplate {
    let mut b = Builder::new(
        "vertical-3-knob",
        1,
        EnclosureMaterial::Powder,
        0xb24d2c,
        Finish::Brass,
        0xf0e8d6,
        0x202227,
        0xf8f1e3,
    );
    b.organize("Knobs", |b| {
        b.part_group("Rate", |b| {
            b.knob("Rate", 0.0, -38.0, 16.0, 0, 0.55);
            b.label("RATE", 0.0, -27.0, 1.3);
        });
        b.part_group("Depth", |b| {
            b.knob("Depth", 0.0, -16.0, 16.0, 1, 0.48);
            b.label("DEPTH", 0.0, -5.0, 1.3);
        });
        b.part_group("Level", |b| {
            b.knob("Level", 0.0, 6.0, 16.0, 0, 0.65);
            b.label("LEVEL", 0.0, 17.0, 1.3);
        });
    });
    b.organize("Switches", |b| {
        b.part_group("Footswitch + status LED", |b| {
            b.footswitch("Footswitch", 0.0, 38.0);
            b.led("Status LED", -19.0, -16.0, 0xffb347);
            b.label("STATUS", -19.0, -5.0, 1.2);
        });
        b.part_group("Wave switch", |b| {
            b.toggle("Mode", 19.0, -16.0, true);
            b.label("WAVE", 19.0, -5.0, 1.2);
        });
    });
    b.organize("Jacks", |b| {
        b.jacks_side_straight(4.0);
    });
    b.organize("Labels", |b| {
        b.label_font("TREMOLO", 0.0, -55.0, 3.0, 0);
    });
    finish_template(
        "vertical-3-knob",
        "Vertical 3-Knob",
        "Single vertical column with straight side jacks — one-knob-per-row tone, tremolo or compact amp controls.",
        b,
    )
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;
    use crate::model::{jack_placement, JackWall};

    fn collect_leaves(nodes: &[LayerNode], parts: &mut Vec<u64>, labels: &mut Vec<u64>, lights: &mut Vec<u64>) {
        for node in nodes {
            match node {
                LayerNode::Group { group } => {
                    collect_leaves(&group.children, parts, labels, lights);
                }
                LayerNode::Part { id } => parts.push(*id),
                LayerNode::Label { id } => labels.push(*id),
                LayerNode::Light { id } => lights.push(*id),
            }
        }
    }

    fn has_empty_group(nodes: &[LayerNode]) -> bool {
        for node in nodes {
            if let LayerNode::Group { group } = node {
                if group.children.is_empty() || has_empty_group(&group.children) {
                    return true;
                }
            }
        }
        false
    }

    fn find_part_group<'a>(nodes: &'a [LayerNode], part_id: u64) -> Option<&'a LayerGroup> {
        for node in nodes {
            if let LayerNode::Group { group } = node {
                if group.group_type == GroupKind::Part
                    && group.children.iter().any(|child| matches!(child, LayerNode::Part { id } if *id == part_id))
                {
                    return Some(group);
                }
                if let Some(found) = find_part_group(&group.children, part_id) {
                    return Some(found);
                }
            }
        }
        None
    }

    fn group_has_part(group: &LayerGroup, id: u64) -> bool {
        group
            .children
            .iter()
            .any(|child| matches!(child, LayerNode::Part { id: child_id } if *child_id == id))
    }

    fn group_has_label(group: &LayerGroup) -> bool {
        group
            .children
            .iter()
            .any(|child| matches!(child, LayerNode::Label { .. }))
    }

    fn group_has_name(nodes: &[LayerNode], name: &str) -> bool {
        nodes.iter().any(|node| match node {
            LayerNode::Group { group } => {
                group.name == name || group_has_name(&group.children, name)
            }
            _ => false,
        })
    }

    #[test]
    fn library_covers_distinct_layout_archetypes() {
        let list = templates();
        assert!(list.len() >= 12);
        let ids: HashSet<&str> = list.iter().map(|template| template.id.as_str()).collect();
        let names: HashSet<&str> = list.iter().map(|template| template.name.as_str()).collect();
        assert_eq!(ids.len(), list.len(), "template ids must be unique");
        assert_eq!(names.len(), list.len(), "template names must be unique");
        for id in [
            "blank",
            "mini-1-knob",
            "vertical-2-knob",
            "triangle-3-knob",
            "top-jack-3-knob",
            "grid-5-knob-2x3",
            "grid-4-knob-2x2",
            "top-jack-4-knob",
            "row-5-knob",
            "grid-6-knob-3x2",
            "six-band-sliders",
            "dual-footswitch",
            "vertical-3-knob",
        ] {
            assert!(ids.contains(id), "missing template {id}");
        }
    }

    #[test]
    fn template_projects_use_cad_hardware_and_stay_in_bounds() {
        for template in templates() {
            let mut project = template.project.clone();
            crate::validate_project(&mut project)
                .unwrap_or_else(|error| panic!("{} is invalid: {error}", template.id));
            assert_eq!(project.name, template.project.name);

            for part in &project.parts {
                let mut clamped = part.clone();
                crate::actions::clamp_part(&project.enclosure, &mut clamped);
                assert!(
                    (clamped.x - part.x).abs() < 1e-4 && (clamped.z - part.z).abs() < 1e-4,
                    "{} / {} is out of bounds",
                    template.id,
                    part.name
                );
            }

            for kind in [PartKind::Knob, PartKind::Toggle, PartKind::Footswitch] {
                for part in project.parts.iter().filter(|part| part.kind == kind) {
                    assert!(
                        !part.component.is_empty(),
                        "{} / {} uses the built-in model",
                        template.id,
                        part.name
                    );
                }
            }

            assert!(
                project.parts.iter().any(|part| part.kind == PartKind::Jack && part.side == -1),
                "{} has no input jack",
                template.id
            );
            assert!(
                project.parts.iter().any(|part| part.kind == PartKind::Jack && part.side == 1),
                "{} has no output jack",
                template.id
            );
            assert!(
                project.parts.iter().any(|part| part.kind == PartKind::Footswitch),
                "{} has no footswitch",
                template.id
            );
            assert!(
                project.parts.iter().any(|part| part.kind == PartKind::Led),
                "{} has no LED",
                template.id
            );
            assert!(!project.labels.is_empty(), "{} has no labels", template.id);
        }
    }

    #[test]
    fn template_layers_group_controls_labels_and_status_lights() {
        for template in templates() {
            let project = &template.project;
            assert!(
                !has_empty_group(&project.layers),
                "{} has an empty layer group",
                template.id
            );

            // Every item is represented exactly once.
            let mut parts = Vec::new();
            let mut labels = Vec::new();
            let mut lights = Vec::new();
            collect_leaves(&project.layers, &mut parts, &mut labels, &mut lights);
            let expected_parts: HashSet<u64> = project.parts.iter().map(|part| part.id).collect();
            let expected_labels: HashSet<u64> = project.labels.iter().map(|label| label.id).collect();
            let actual_parts: HashSet<u64> = parts.iter().copied().collect();
            let actual_labels: HashSet<u64> = labels.iter().copied().collect();
            assert_eq!(parts.len(), actual_parts.len(), "{} duplicates a part", template.id);
            assert_eq!(labels.len(), actual_labels.len(), "{} duplicates a label", template.id);
            assert_eq!(actual_parts, expected_parts, "{} misses a part", template.id);
            assert_eq!(actual_labels, expected_labels, "{} misses a label", template.id);
            assert!(lights.is_empty() && project.lights.is_empty(), "{} has unexpected lights", template.id);

            // Top-level folders are Organize groups and there is no empty light folder.
            for node in &project.layers {
                match node {
                    LayerNode::Group { group } => {
                        assert_eq!(
                            group.group_type,
                            GroupKind::Organize,
                            "{} top-level folder {} should be Organize",
                            template.id,
                            group.name
                        );
                    }
                    _ => panic!("{} has an ungrouped root layer", template.id),
                }
            }
            if project.lights.is_empty() {
                assert!(
                    !group_has_name(&project.layers, "Scene lights")
                        && !group_has_name(&project.layers, "Lights"),
                    "{} should not create a light folder",
                    template.id
                );
            }

            // Knobs / sliders live in Part groups with their matching label.
            for part in project
                .parts
                .iter()
                .filter(|part| matches!(part.kind, PartKind::Knob | PartKind::Slider))
            {
                let group = find_part_group(&project.layers, part.id).unwrap_or_else(|| {
                    panic!("{} / {} is not in a Part group", template.id, part.name)
                });
                assert!(
                    group_has_label(group),
                    "{} / {} has no label in its Part group",
                    template.id,
                    part.name
                );
            }

            // Toggles live in Part groups (paired with their label when present).
            for part in project.parts.iter().filter(|part| part.kind == PartKind::Toggle) {
                assert!(
                    find_part_group(&project.layers, part.id).is_some(),
                    "{} / {} is not in a Part group",
                    template.id,
                    part.name
                );
            }

            // Every footswitch is Part-grouped with its status LED and starts in sync.
            for part in project.parts.iter().filter(|part| part.kind == PartKind::Footswitch) {
                let group = find_part_group(&project.layers, part.id).unwrap_or_else(|| {
                    panic!("{} / {} is not in a Part group", template.id, part.name)
                });
                let led = project
                    .parts
                    .iter()
                    .find(|candidate| candidate.kind == PartKind::Led && group_has_part(group, candidate.id))
                    .unwrap_or_else(|| panic!("{} / {} has no paired LED", template.id, part.name));
                assert_eq!(
                    part.on, led.on,
                    "{} / {} and its LED start in different states",
                    template.id,
                    part.name
                );
            }

            // Every LED is paired with a footswitch in its Part group.
            for part in project.parts.iter().filter(|part| part.kind == PartKind::Led) {
                let group = find_part_group(&project.layers, part.id).unwrap_or_else(|| {
                    panic!("{} / {} is not in a Part group", template.id, part.name)
                });
                assert!(
                    project
                        .parts
                        .iter()
                        .any(|candidate| candidate.kind == PartKind::Footswitch && group_has_part(group, candidate.id)),
                    "{} / {} is not paired with a footswitch",
                    template.id,
                    part.name
                );
            }
        }
    }

    #[test]
    fn library_includes_top_straight_and_slanted_jack_layouts() {
        let mut top = 0;
        let mut straight = 0;
        let mut slanted = 0;
        for template in templates().iter().filter(|template| template.id != "blank") {
            let enc = &template.project.enclosure;
            let input = template
                .project
                .parts
                .iter()
                .find(|part| part.kind == PartKind::Jack && part.side < 0)
                .unwrap();
            let output = template
                .project
                .parts
                .iter()
                .find(|part| part.kind == PartKind::Jack && part.side > 0)
                .unwrap();
            let (_, in_z, in_wall) = jack_placement(input, enc);
            let (_, out_z, out_wall) = jack_placement(output, enc);
            if in_wall == JackWall::Top && out_wall == JackWall::Top {
                top += 1;
            } else if in_wall == JackWall::Left
                && out_wall == JackWall::Right
                && (in_z - out_z).abs() < 1e-3
            {
                straight += 1;
            } else if in_wall == JackWall::Left && out_wall == JackWall::Right {
                slanted += 1;
            }
        }
        assert!(top >= 2, "expected top-jack layouts, found {top}");
        assert!(straight >= 5, "expected straight side-jack layouts, found {straight}");
        assert!(slanted >= 3, "expected slanted side-jack layouts, found {slanted}");
    }

    #[test]
    fn every_template_renders_a_still_preview() {
        for template in templates() {
            let request = crate::preview::RenderRequest {
                project: template.project.clone(),
                view_3d: true,
                width: 128,
                height: 94,
                yaw: None,
                pitch: None,
                orthographic: true,
            };
            let bytes = crate::preview::render_preview(&request)
                .unwrap_or_else(|error| panic!("{} preview failed: {error}", template.id));
            assert!(bytes.len() > 4, "{} preview was empty", template.id);
        }
    }
}
