//! Standard hardware components sourced from real CAD models (STEP -> `.pfb` meshes).
//!
//! Canonical local coordinates (mm): X right, Y = up-screen (top-view), Z = up from
//! the panel surface. Z = 0 is the model's mounting plane; positive `embed` on a part
//! sinks the component below the panel surface.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};

use crate::cycles::resource_dir;
use crate::model::{Part, PartKind};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum CompRole {
    /// Hardware finish (brass / nickel / black oxide)
    Metal,
    /// Painted body / knob / cap colour (`part.color`)
    BodyColor,
    /// Accent / LED ring (`part.aux_color`, glows when the part is on)
    Accent,
}

impl CompRole {
    pub fn as_str(self) -> &'static str {
        match self {
            CompRole::Metal => "Metal",
            CompRole::BodyColor => "BodyColor",
            CompRole::Accent => "Accent",
        }
    }
}

pub struct CompMeshDef {
    pub file: &'static str,
    pub role: CompRole,
    /// vertical offset of this mesh above the panel plane (mm)
    pub z_offset: f32,
    /// rotates with the knob value
    pub rotates: bool,
    /// moves down when the part is pressed (footswitch cap / plunger top)
    pub press: bool,
    /// tilts with the toggle state; mesh coordinates are relative to `pivot`
    pub tilt: bool,
    /// tilt pivot in canonical panel coordinates (mm, unscaled)
    pub pivot: [f32; 3],
    /// slides along the part's travel axis with `value` (slider cap and lever)
    pub slides: bool,
}

const fn mesh(
    file: &'static str,
    role: CompRole,
    z_offset: f32,
    rotates: bool,
    press: bool,
) -> CompMeshDef {
    CompMeshDef {
        file,
        role,
        z_offset,
        rotates,
        press,
        tilt: false,
        pivot: [0.0, 0.0, 0.0],
        slides: false,
    }
}

/// Mesh that follows the slider's travel with the part value.
const fn slider_mesh(file: &'static str, role: CompRole) -> CompMeshDef {
    CompMeshDef {
        file,
        role,
        z_offset: 0.0,
        rotates: false,
        press: false,
        tilt: false,
        pivot: [0.0, 0.0, 0.0],
        slides: true,
    }
}

/// Geometry shared by every 60 mm slide-pot component: travel range, faceplate
/// groove envelope and cap footprint (mm, unscaled).
#[derive(Clone, Copy, Debug)]
pub struct SliderSpec {
    /// Total cap travel along the top-view vertical axis (mm).
    pub slide_travel: f32,
    /// Half width / half length of the routed faceplate groove (mm).
    pub groove_half_w: f32,
    pub groove_half_l: f32,
    /// Cap footprint half extents (mm).
    pub cap_half_w: f32,
    pub cap_half_l: f32,
    /// Highest point of the cap above the component mounting plane (mm).
    pub top_z: f32,
}

pub const DEFAULT_SLIDER_COMPONENT: &str = "slidepot-60mm-alps";

/// The groove is a narrow faceplate slot around the 1.1 mm lever stick: 2.5 mm wide,
/// 52 mm long — the lever's travel range with a little clearance all round.
const SLIDER_GROOVE_HALF_W: f32 = 1.25;
const SLIDER_GROOVE_HALF_L: f32 = 26.0;

pub fn slider_spec(component_id: &str) -> Option<SliderSpec> {
    let (cap_half_w, cap_half_l, top_z) = match component_id {
        "slidepot-60mm-akai" => (9.5, 6.425, 14.6),
        "slidepot-60mm-alps" => (6.5, 12.3, 10.42),
        "slidepot-60mm-grove" => (5.115, 10.765, 12.0),
        "slidepot-60mm-bouton" => (7.5, 12.7, 11.47),
        _ => return None,
    };
    Some(SliderSpec {
        slide_travel: 46.0,
        groove_half_w: SLIDER_GROOVE_HALF_W,
        groove_half_l: SLIDER_GROOVE_HALF_L,
        cap_half_w,
        cap_half_l,
        top_z,
    })
}

pub const MTS_TILT_PIVOT: [f32; 3] = [0.0, 0.0, 3.5];

/// Footswitch cap travel when pressed (mm, unscaled).
pub const FOOTSWITCH_PRESS_TRAVEL: f32 = 3.0;

pub struct ComponentDef {
    pub id: &'static str,
    pub label: &'static str,
    pub kind: PartKind,
    /// outer diameter in mm for knobs (used for defaults and frame sizing)
    pub diameter: f32,
    pub default_embed: f32,
    /// Knob indicator mark used when this component is chosen (0 none, 1 dot, 2 bar, 3 arrow).
    pub default_indicator: u8,
    /// Height of the knob top face above the mesh base (mm, unscaled) for indicator marks.
    pub indicator_top_z: f32,
    /// Radius of the knob top face (mm, unscaled) for indicator marks.
    pub indicator_top_radius: f32,
    pub meshes: &'static [CompMeshDef],
}

pub const COMPONENTS: &[ComponentDef] = &[
    ComponentDef {
        id: "grayhill-947705-017",
        label: "Grayhill 947705-017 knob",
        kind: PartKind::Knob,
        diameter: 9.4,
        default_embed: 0.0,
        default_indicator: 3,
        indicator_top_z: 5.33,
        indicator_top_radius: 4.4,
        meshes: &[mesh("knob_grayhill.pfb", CompRole::BodyColor, 0.0, true, false)],
    },
    ComponentDef {
        id: "nkk-mrk112-a",
        label: "NKK MRK knob",
        kind: PartKind::Knob,
        diameter: 19.0,
        default_embed: 0.0,
        default_indicator: 2,
        indicator_top_z: 13.0,
        indicator_top_radius: 5.4,
        meshes: &[mesh("knob_mrk.pfb", CompRole::BodyColor, 0.0, true, false)],
    },
    ComponentDef {
        id: "rotary-switch-knob",
        label: "Rotary switch wing knob",
        kind: PartKind::Knob,
        diameter: 27.0,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 23.47,
        indicator_top_radius: 5.4,
        meshes: &[mesh("knob_rotary.pfb", CompRole::BodyColor, 0.0, true, false)],
    },
    ComponentDef {
        id: "mts-102-a2",
        label: "MTS-102-A2 mini toggle",
        kind: PartKind::Toggle,
        diameter: 0.0,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("toggle_mts102a2_base.pfb", CompRole::Metal, 0.0, false, false),
            CompMeshDef {
                file: "toggle_mts102a2_lever.pfb",
                role: CompRole::Metal,
                z_offset: 0.0,
                rotates: false,
                press: false,
                tilt: true,
                pivot: MTS_TILT_PIVOT,
                slides: false,
            },
        ],
    },
    ComponentDef {
        id: "3pdt-led-footswitch",
        label: "3PDT LED footswitch",
        kind: PartKind::Footswitch,
        diameter: 0.0,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            // fixed assembly: threaded bushing, hex nut and the inner guide ring
            mesh("footswitch_led_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("footswitch_led_ring.pfb", CompRole::Accent, 0.0, false, false),
            // moving assembly: the cap and plunger stab only (hardware finish; the
            // circular top insert caps the colour)
            mesh("footswitch_led_cap.pfb", CompRole::Metal, 0.0, false, true),
            mesh("footswitch_led_captip.pfb", CompRole::BodyColor, 0.0, false, true),
        ],
    },
    ComponentDef {
        id: "3pdt-footswitch",
        label: "3PDT footswitch",
        kind: PartKind::Footswitch,
        diameter: 0.0,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("footswitch_3pdt_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("footswitch_3pdt_plunger.pfb", CompRole::Metal, 0.0, false, true),
            // cap body is hardware finish; only the circular top insert takes the cap colour
            mesh("footswitch_3pdt_cap.pfb", CompRole::Metal, 0.0, false, true),
            mesh("footswitch_3pdt_captip.pfb", CompRole::BodyColor, 0.0, false, true),
        ],
    },
    ComponentDef {
        id: "3pdt-nut-footswitch",
        label: "3PDT footswitch with hex nut",
        kind: PartKind::Footswitch,
        diameter: 0.0,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("footswitch_3pdt_nut_body.pfb", CompRole::Metal, 0.0, false, false),
            // cap body is hardware finish; only the circular top insert takes the cap colour
            mesh("footswitch_3pdt_nut_cap.pfb", CompRole::Metal, 0.0, false, true),
            mesh("footswitch_3pdt_nut_captip.pfb", CompRole::BodyColor, 0.0, false, true),
        ],
    },
    ComponentDef {
        id: "momentary-footswitch",
        label: "Momentary footswitch cover",
        kind: PartKind::Footswitch,
        diameter: 0.0,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("footswitch_cover_bottom.pfb", CompRole::Metal, 0.0, false, false),
            mesh("footswitch_cover_cover.pfb", CompRole::Metal, 0.0, false, false),
            mesh("footswitch_cover_head.pfb", CompRole::BodyColor, 0.0, false, true),
        ],
    },
    ComponentDef {
        id: "led-bezel-round-5mm",
        label: "Round 5 mm LED housing",
        kind: PartKind::Led,
        diameter: 9.5,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("led_bezel_round_5mm_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("led_bezel_round_5mm_lens.pfb", CompRole::Accent, 0.0, false, false),
        ],
    },
    ComponentDef {
        id: "led-bezel-round-3mm",
        label: "Round 3 mm LED housing",
        kind: PartKind::Led,
        diameter: 6.4,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("led_bezel_round_3mm_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("led_bezel_round_3mm_lens.pfb", CompRole::Accent, 0.0, false, false),
        ],
    },
    ComponentDef {
        id: "led-bezel-domed-5mm",
        label: "Domed 5 mm LED housing",
        kind: PartKind::Led,
        diameter: 9.9,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("led_bezel_domed_5mm_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("led_bezel_domed_5mm_lens.pfb", CompRole::Accent, 0.0, false, false),
        ],
    },
    ComponentDef {
        id: "led-bezel-square-5mm",
        label: "Square 5 mm LED housing",
        kind: PartKind::Led,
        diameter: 10.5,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("led_bezel_square_5mm_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("led_bezel_square_5mm_lens.pfb", CompRole::Accent, 0.0, false, false),
        ],
    },
    ComponentDef {
        id: "led-bezel-square-3mm",
        label: "Square 3 mm LED housing",
        kind: PartKind::Led,
        diameter: 8.0,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("led_bezel_square_3mm_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("led_bezel_square_3mm_lens.pfb", CompRole::Accent, 0.0, false, false),
        ],
    },
    ComponentDef {
        id: "led-holder-plastic-5mm",
        label: "Raised 5 mm LED holder",
        kind: PartKind::Led,
        diameter: 9.2,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("led_holder_plastic_5mm_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("led_holder_plastic_5mm_lens.pfb", CompRole::Accent, 0.0, false, false),
        ],
    },
    ComponentDef {
        id: "led-bezel-hex-5mm",
        label: "Hex 5 mm LED housing",
        kind: PartKind::Led,
        diameter: 10.6,
        default_embed: 0.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("led_bezel_hex_5mm_body.pfb", CompRole::Metal, 0.0, false, false),
            mesh("led_bezel_hex_5mm_lens.pfb", CompRole::Accent, 0.0, false, false),
        ],
    },
    ComponentDef {
        id: "slidepot-60mm-alps",
        label: "60 mm slide pot + ALPS fader knob",
        kind: PartKind::Slider,
        diameter: 0.0,
        default_embed: 2.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("slidepot_60mm_body.pfb", CompRole::Metal, 0.0, false, false),
            slider_mesh("slidepot_60mm_lever.pfb", CompRole::Metal),
            slider_mesh("fader_cap_alps.pfb", CompRole::BodyColor),
            slider_mesh("fader_cap_alps_pointer.pfb", CompRole::Accent),
        ],
    },
    ComponentDef {
        id: "slidepot-60mm-akai",
        label: "60 mm slide pot + Akai APC40 cap",
        kind: PartKind::Slider,
        diameter: 0.0,
        default_embed: 2.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("slidepot_60mm_body.pfb", CompRole::Metal, 0.0, false, false),
            slider_mesh("slidepot_60mm_lever.pfb", CompRole::Metal),
            slider_mesh("fader_cap_akai.pfb", CompRole::BodyColor),
            slider_mesh("fader_cap_akai_pointer.pfb", CompRole::Accent),
        ],
    },
    ComponentDef {
        id: "slidepot-60mm-grove",
        label: "60 mm slide pot + Grove fader cap",
        kind: PartKind::Slider,
        diameter: 0.0,
        default_embed: 2.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("slidepot_60mm_body.pfb", CompRole::Metal, 0.0, false, false),
            slider_mesh("slidepot_60mm_lever.pfb", CompRole::Metal),
            slider_mesh("fader_cap_grove.pfb", CompRole::BodyColor),
            slider_mesh("fader_cap_grove_pointer.pfb", CompRole::Accent),
        ],
    },
    ComponentDef {
        id: "slidepot-60mm-bouton",
        label: "60 mm slide pot + Bouton fader cap",
        kind: PartKind::Slider,
        diameter: 0.0,
        default_embed: 2.0,
        default_indicator: 0,
        indicator_top_z: 0.0,
        indicator_top_radius: 0.0,
        meshes: &[
            mesh("slidepot_60mm_body.pfb", CompRole::Metal, 0.0, false, false),
            slider_mesh("slidepot_60mm_lever.pfb", CompRole::Metal),
            slider_mesh("fader_cap_bouton.pfb", CompRole::BodyColor),
            slider_mesh("fader_cap_bouton_pointer.pfb", CompRole::Accent),
        ],
    },
];

pub fn component_def(id: &str) -> Option<&'static ComponentDef> {
    COMPONENTS.iter().find(|c| c.id == id)
}

/// The Grayhill knob has a physical triangle pointer bump, so it only offers
/// the triangle (Forge arrow) indicator mark. Any non-zero style maps to it.
pub fn constrain_indicator_style(component: &str, style: u8) -> u8 {
    if component == "grayhill-947705-017" && style != 0 {
        3
    } else {
        style
    }
}

pub fn components_for(kind: PartKind) -> Vec<&'static ComponentDef> {
    COMPONENTS.iter().filter(|c| c.kind == kind).collect()
}

/// Visual scale clamped to the supported range.
pub fn part_scale(p: &Part) -> f32 {
    p.scale.clamp(0.5, 2.0)
}

/// Outer size in mm used for frame sizing, clamping and layout metadata.
pub fn part_size(p: &Part) -> f32 {
    if matches!(p.kind, PartKind::Knob | PartKind::Led) {
        if let Some(d) = component_def(&p.component) {
            return d.diameter * part_scale(p);
        }
    }
    p.size
}

/// Highest point of a component's meshes above its mounting plane (mm, unscaled).
pub fn component_top_z(def: &ComponentDef) -> f32 {
    def.meshes
        .iter()
        .map(|m| {
            let top = load_mesh(m.file)
                .iter()
                .map(|t| t.p[0][2].max(t.p[1][2]).max(t.p[2][2]))
                .fold(f32::NEG_INFINITY, f32::max);
            m.z_offset + top
        })
        .fold(0.0, f32::max)
}

/// Placement footprint of a slider in mm (scaled): spans the cap over its full travel.
pub fn slider_footprint(p: &Part) -> Option<(f32, f32)> {
    if p.kind != PartKind::Slider {
        return None;
    }
    let spec = slider_spec(&p.component)?;
    let s = part_scale(p);
    let hw = spec.groove_half_w.max(spec.cap_half_w) * s;
    let hl = spec.groove_half_l.max(spec.slide_travel * 0.5 + spec.cap_half_l) * s;
    Some((hw, hl))
}

/// Names of component mesh files missing from `dir`.
pub fn missing_assets(dir: &Path) -> Vec<String> {
    let mut missing = Vec::new();
    for c in COMPONENTS {
        for m in c.meshes {
            let p = dir.join(m.file);
            if !p.exists() {
                missing.push(m.file.to_string());
            }
        }
    }
    missing
}

#[derive(Clone, Copy)]
pub struct RawTri {
    pub p: [[f32; 3]; 3],
    pub n: [[f32; 3]; 3],
}

static CACHE: OnceLock<Mutex<HashMap<String, Arc<Vec<RawTri>>>>> = OnceLock::new();

/// Load a `.pfb` mesh (binary: "PFB1", u32 ntris, then per corner 3 f32 pos + 3 f32 normal).
pub fn load_mesh(file: &str) -> Arc<Vec<RawTri>> {
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(m) = cache.lock().unwrap().get(file) {
        return m.clone();
    }
    let path = resource_dir().join("assets").join("components").join(file);
    let data = std::fs::read(&path).unwrap_or_else(|e| panic!("cannot read component mesh {}: {}", path.display(), e));
    assert!(data.len() >= 8 && &data[0..4] == b"PFB1", "bad pfb header in {}", path.display());
    let ntri = u32::from_le_bytes(data[4..8].try_into().unwrap()) as usize;
    let body = &data[8..];
    assert!(body.len() >= ntri * 3 * 6 * 4, "truncated pfb {}", path.display());
    let mut tris = Vec::with_capacity(ntri);
    let f = |off: usize| -> f32 { f32::from_le_bytes(body[off..off + 4].try_into().unwrap()) };
    for t in 0..ntri {
        let mut p = [[0.0f32; 3]; 3];
        let mut n = [[0.0f32; 3]; 3];
        for c in 0..3 {
            let base = (t * 3 + c) * 24;
            p[c] = [f(base), f(base + 4), f(base + 8)];
            n[c] = [f(base + 12), f(base + 16), f(base + 20)];
        }
        tris.push(RawTri { p, n });
    }
    let arc = Arc::new(tris);
    cache.lock().unwrap().insert(file.to_string(), arc.clone());
    arc
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn standard_components_have_meshes() {
        for c in COMPONENTS {
            assert!(!c.meshes.is_empty(), "{} has no meshes", c.id);
            for m in c.meshes {
                let tris = load_mesh(m.file);
                assert!(!tris.is_empty(), "{} mesh {} is empty", c.id, m.file);
            }
        }
        assert!(component_def("grayhill-947705-017").is_some());
        assert!(component_def("nkk-mrk112-a").is_some());
        assert!(component_def("nkk-mrk206-a").is_none());
        assert!(component_def("rotary-switch-knob").is_some());
        assert!(component_def("mts-102-a2").is_some());
        assert!(component_def("3pdt-led-footswitch").is_some());
        assert!(component_def("3pdt-footswitch").is_some());
        assert!(component_def("3pdt-nut-footswitch").is_some());
        assert!(component_def("momentary-footswitch").is_some());
        for id in [
            "led-bezel-round-5mm",
            "led-bezel-round-3mm",
            "led-bezel-domed-5mm",
            "led-bezel-square-5mm",
            "led-bezel-square-3mm",
            "led-holder-plastic-5mm",
            "led-bezel-hex-5mm",
        ] {
            assert!(component_def(id).is_some(), "{id}");
        }
        // Only the circular top insert takes the cap colour; the cap body stays metal.
        for id in ["3pdt-footswitch", "3pdt-nut-footswitch"] {
            let def = component_def(id).unwrap();
            let colored: Vec<&str> = def
                .meshes
                .iter()
                .filter(|m| matches!(m.role, CompRole::BodyColor))
                .map(|m| m.file)
                .collect();
            assert_eq!(colored.len(), 1, "{id} should have one cap-top insert mesh");
            assert!(colored[0].ends_with("_captip.pfb"), "{id}: {colored:?}");
            assert!(def.meshes.iter().any(|m| m.press && matches!(m.role, CompRole::Metal)));
        }
        assert_eq!(components_for(PartKind::Knob).len(), 3);
        // Grayhill only offers the triangle indicator, drawn on its rim bump.
        let grayhill = component_def("grayhill-947705-017").unwrap();
        assert_eq!(grayhill.default_indicator, 3);
        assert_eq!(constrain_indicator_style("grayhill-947705-017", 0), 0);
        assert_eq!(constrain_indicator_style("grayhill-947705-017", 1), 3);
        assert_eq!(constrain_indicator_style("grayhill-947705-017", 2), 3);
        assert_eq!(constrain_indicator_style("grayhill-947705-017", 3), 3);
        assert_eq!(constrain_indicator_style("nkk-mrk112-a", 2), 2);
        // The rotary knob indicator sits above its wing top instead of inside.
        let rotary = component_def("rotary-switch-knob").unwrap();
        assert!(rotary.indicator_top_z > 20.0);
        assert!(rotary.indicator_top_radius > 0.0);
        assert_eq!(components_for(PartKind::Footswitch).len(), 4);
        assert_eq!(components_for(PartKind::Slider).len(), 4);
        assert_eq!(components_for(PartKind::Led).len(), 7);
        assert!(component_def(DEFAULT_SLIDER_COMPONENT).is_some());
        for c in components_for(PartKind::Slider) {
            let spec = slider_spec(c.id).expect("slider spec");
            assert!(spec.slide_travel > 0.0);
            // Narrow slot around the 1.1 mm lever stick, not the whole pot body.
            assert!(spec.groove_half_w > 0.55 && spec.groove_half_w < 2.0);
            assert!(spec.groove_half_l >= spec.slide_travel * 0.5 + 2.5);
            assert!(spec.groove_half_l < 27.0);
            assert!(c.meshes.iter().any(|m| m.slides));
            assert!(c.meshes.iter().any(|m| !m.slides), "slider body should be static");
            assert!(
                c.meshes.iter().any(|m| m.slides && matches!(m.role, CompRole::Accent)),
                "{} must carry the pointer-colour mesh",
                c.id
            );
        }
    }

    #[test]
    fn footswitch_led_pressed_mesh_excludes_inner_ring() {
        // The moving cap mesh may only carry the cap and plunger stab: the inner
        // guide ring stays with the fixed body, so the cap mesh starts at the
        // stab's bottom face (z = 7.5 mm) instead of reaching into the body.
        let def = component_def("3pdt-led-footswitch").unwrap();
        let cap = def.meshes.iter().find(|m| m.press && m.role == CompRole::Metal).unwrap();
        let min_z = load_mesh(cap.file)
            .iter()
            .flat_map(|t| t.p.iter().map(|p| p[2]))
            .fold(f32::INFINITY, f32::min);
        assert!((min_z - 7.5).abs() < 0.05, "cap mesh starts at z={min_z}, expected the stab bottom 7.5");

        let body = def.meshes.iter().find(|m| !m.press && m.file == "footswitch_led_body.pfb").unwrap();
        let body_max_z = load_mesh(body.file)
            .iter()
            .flat_map(|t| t.p.iter().map(|p| p[2]))
            .fold(f32::NEG_INFINITY, f32::max);
        assert!((body_max_z - 7.5).abs() < 0.05, "fixed body should keep the inner ring top at z=7.5");
    }
}
