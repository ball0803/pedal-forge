//! Dial and fader scale geometry shared by the CPU preview and Cycles export.
//!
//! Coordinates are millimetres relative to the part centre in top view:
//! x right, y down (matching the interface's SVG coordinates). The
//! TypeScript module `src/lib/scales.ts` mirrors this geometry for the Fast
//! view.

use serde::Serialize;

use crate::components;
use crate::model::{Part, PartKind, TextAlign};

pub const MAX_DIAL_SCALE_STYLE: u8 = 8;
pub const MAX_FADER_SCALE_STYLE: u8 = 5;
pub const SCALE_STEPS_MIN: u8 = 2;
pub const SCALE_STEPS_MAX: u8 = 20;
pub const SCALE_SIZE_MIN: f32 = 0.7;
pub const SCALE_SIZE_MAX: f32 = 1.5;

#[derive(Serialize, Clone, Debug, Default)]
pub struct ScaleLine {
    pub x1: f32,
    pub y1: f32,
    pub x2: f32,
    pub y2: f32,
    pub width: f32,
    pub major: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct ScaleCircle {
    pub cx: f32,
    pub cy: f32,
    pub r: f32,
    pub width: f32,
    pub fill: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct ScaleLabel {
    pub x: f32,
    pub y: f32,
    pub text: String,
    pub size: f32,
    pub align: TextAlign,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct ScaleGeometry {
    pub lines: Vec<ScaleLine>,
    pub circles: Vec<ScaleCircle>,
    pub labels: Vec<ScaleLabel>,
}

fn clamp_style(value: u8, max: u8) -> u8 {
    value.min(max)
}

fn clamp_steps(value: u8) -> u8 {
    value.clamp(SCALE_STEPS_MIN, SCALE_STEPS_MAX)
}

fn clamp_size(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(SCALE_SIZE_MIN, SCALE_SIZE_MAX)
    } else {
        1.0
    }
}

fn deg_to_rad(deg: f32) -> f32 {
    deg.to_radians()
}

fn sweep_angle(t: f32) -> f32 {
    deg_to_rad(135.0 + 270.0 * t)
}

fn full_angle(t: f32) -> f32 {
    deg_to_rad(-90.0 + 360.0 * t)
}

fn top_arc_angle(t: f32) -> f32 {
    deg_to_rad(-155.0 + 130.0 * t)
}

fn add_circle(geom: &mut ScaleGeometry, r: f32, width: f32) {
    if r > 0.0 {
        geom.circles.push(ScaleCircle { cx: 0.0, cy: 0.0, r, width, fill: false });
    }
}

fn add_dot(geom: &mut ScaleGeometry, x: f32, y: f32, r: f32) {
    if r > 0.0 {
        geom.circles.push(ScaleCircle { cx: x, cy: y, r, width: 0.0, fill: true });
    }
}

fn add_radial_line(
    geom: &mut ScaleGeometry,
    angle_fn: fn(f32) -> f32,
    t: f32,
    radius: f32,
    length: f32,
    width: f32,
    major: bool,
    from_inner: bool,
) {
    let a = angle_fn(t);
    let dx = a.cos();
    let dy = a.sin();
    let (inner, outer) = if from_inner {
        (radius, radius + length)
    } else {
        (radius - length * 0.5, radius + length * 0.5)
    };
    geom.lines.push(ScaleLine {
        x1: dx * inner,
        y1: dy * inner,
        x2: dx * outer,
        y2: dy * outer,
        width,
        major,
    });
}

#[allow(clippy::too_many_arguments)]
fn add_label(
    geom: &mut ScaleGeometry,
    angle_fn: fn(f32) -> f32,
    t: f32,
    dist: f32,
    text: impl Into<String>,
    size: f32,
    align: TextAlign,
) {
    let a = angle_fn(t);
    geom.labels.push(ScaleLabel {
        x: a.cos() * dist,
        y: a.sin() * dist,
        text: text.into(),
        size,
        align,
    });
}

/// Geometry for the dial scale around a knob.
pub fn dial_scale(p: &Part) -> ScaleGeometry {
    let mut geom = ScaleGeometry::default();
    let style = clamp_style(p.dial_scale_style, MAX_DIAL_SCALE_STYLE);
    if style == 0 || p.kind != PartKind::Knob {
        return geom;
    }
    let r = (components::part_size(p) * 0.5).max(1.0);
    let steps = clamp_steps(p.dial_scale_steps) as usize;
    let size = clamp_size(p.dial_scale_size);
    let labels_on = p.dial_scale_labels;

    let base_len = (r * 0.12).max(0.7) * size;
    let tick_w = (r * 0.035).max(0.25) * size;
    let dot_r = (r * 0.038).max(0.34) * size;
    let font = (r * 0.19).max(1.15) * size;
    let ring_w = (r * 0.025).max(0.25) * size;
    let major_len = base_len * 1.5;

    match style {
        1 => {
            let ring = r * 1.26 * size;
            for i in 0..=steps {
                let major = i == 0 || i == steps;
                add_radial_line(
                    &mut geom,
                    sweep_angle,
                    i as f32 / steps as f32,
                    ring,
                    base_len * if major { 1.5 } else { 1.0 },
                    tick_w * if major { 1.4 } else { 1.0 },
                    major,
                    false,
                );
            }
            if labels_on {
                let dist = ring + major_len * 0.8 + font * 0.5;
                add_label(&mut geom, sweep_angle, 0.0, dist, "MIN", font, TextAlign::Center);
                add_label(&mut geom, sweep_angle, 1.0, dist, "MAX", font, TextAlign::Center);
            }
        }
        2 => {
            let ring = r * 1.16 * size;
            add_circle(&mut geom, ring, ring_w);
            for i in 0..=steps {
                let major = i == 0 || i == steps;
                add_radial_line(
                    &mut geom,
                    sweep_angle,
                    i as f32 / steps as f32,
                    ring,
                    base_len * if major { 1.35 } else { 0.9 },
                    tick_w * if major { 1.3 } else { 0.9 },
                    major,
                    true,
                );
            }
            if labels_on {
                let dist = ring + base_len * 1.35 + font * 0.7;
                for i in 0..=steps {
                    add_label(
                        &mut geom,
                        sweep_angle,
                        i as f32 / steps as f32,
                        dist,
                        i.to_string(),
                        font,
                        TextAlign::Center,
                    );
                }
            }
        }
        3 => {
            let ring = r * 1.26 * size;
            for i in 0..=steps {
                let major = i == 0 || i == steps;
                let a = sweep_angle(i as f32 / steps as f32);
                let radius = dot_r * if major { 1.55 } else { 1.0 };
                add_dot(&mut geom, a.cos() * ring, a.sin() * ring, radius);
            }
            if labels_on {
                let dist = ring + dot_r * 1.55 + font * 0.6;
                add_label(&mut geom, sweep_angle, 0.0, dist, "MIN", font, TextAlign::Center);
                add_label(&mut geom, sweep_angle, 1.0, dist, "MAX", font, TextAlign::Center);
            }
        }
        4 => {
            let ring = r * 1.28 * size;
            let inner_ring = r * 1.14 * size;
            add_circle(&mut geom, inner_ring, ring_w);
            let mid = ((steps as f32 / 2.0).round() as usize) % steps.max(1);
            for i in 0..steps {
                let major = i == 0 || i == mid;
                add_radial_line(
                    &mut geom,
                    full_angle,
                    i as f32 / steps as f32,
                    ring,
                    base_len * if major { 1.5 } else { 0.95 },
                    tick_w * if major { 1.35 } else { 0.9 },
                    major,
                    false,
                );
            }
            if labels_on {
                let dist = ring + major_len * 0.5 + font * 0.7;
                for i in 0..steps {
                    add_label(
                        &mut geom,
                        full_angle,
                        i as f32 / steps as f32,
                        dist,
                        (i + 1).to_string(),
                        font,
                        TextAlign::Center,
                    );
                }
            }
        }
        5 => {
            let inner_ring = r * 1.16 * size;
            let outer_ring = r * 1.36 * size;
            add_circle(&mut geom, inner_ring, (r * 0.022).max(0.22) * size);
            add_circle(&mut geom, outer_ring, (r * 0.022).max(0.22) * size);
            for i in 0..=steps {
                let major = i == 0 || i == steps;
                let len = outer_ring - inner_ring + if major { base_len * 0.55 } else { 0.0 };
                add_radial_line(
                    &mut geom,
                    sweep_angle,
                    i as f32 / steps as f32,
                    inner_ring,
                    len,
                    tick_w * if major { 1.25 } else { 0.9 },
                    major,
                    true,
                );
            }
            if labels_on {
                let dist = outer_ring + base_len * 0.55 + font * 0.5;
                add_label(&mut geom, sweep_angle, 0.0, dist, "MIN", font, TextAlign::Center);
                add_label(&mut geom, sweep_angle, 1.0, dist, "MAX", font, TextAlign::Center);
            }
        }
        6 => {
            let ring = r * 1.28 * size;
            let block_len = (r * 0.22).max(1.2) * size;
            let block_w = (r * 0.1).max(0.65) * size;
            for i in 0..=steps {
                let major = i == 0 || i == steps;
                add_radial_line(
                    &mut geom,
                    sweep_angle,
                    i as f32 / steps as f32,
                    ring,
                    block_len * if major { 1.12 } else { 0.92 },
                    block_w * if major { 1.08 } else { 0.92 },
                    major,
                    false,
                );
            }
            if labels_on {
                let dist = ring + block_len * 0.5 + font * 0.55;
                add_label(&mut geom, sweep_angle, 0.0, dist, "MIN", font, TextAlign::Center);
                add_label(&mut geom, sweep_angle, 1.0, dist, "MAX", font, TextAlign::Center);
            }
        }
        7 => {
            let ring = r * 1.26 * size;
            add_circle(&mut geom, ring, (r * 0.03).max(0.3) * size);
            for i in 0..=steps {
                let major = i == 0 || i == steps;
                let len = base_len * if major { 1.5 } else { 0.85 };
                let a = sweep_angle(i as f32 / steps as f32);
                let dx = a.cos();
                let dy = a.sin();
                geom.lines.push(ScaleLine {
                    x1: dx * ring,
                    y1: dy * ring,
                    x2: dx * (ring - len),
                    y2: dy * (ring - len),
                    width: tick_w * if major { 1.3 } else { 0.85 },
                    major,
                });
            }
            if labels_on {
                let dist = ring + font * 0.65;
                add_label(&mut geom, sweep_angle, 0.0, dist, "MIN", font, TextAlign::Center);
                add_label(&mut geom, sweep_angle, 1.0, dist, "MAX", font, TextAlign::Center);
            }
        }
        8 => {
            let ring = r * 1.26 * size;
            for i in 0..=steps {
                let major = i == 0 || i == steps;
                add_radial_line(
                    &mut geom,
                    top_arc_angle,
                    i as f32 / steps as f32,
                    ring,
                    base_len * if major { 1.4 } else { 0.85 },
                    tick_w * if major { 1.25 } else { 0.85 },
                    major,
                    false,
                );
            }
            if labels_on {
                let dist = ring + base_len * 1.4 * 0.8 + font * 0.5;
                add_label(&mut geom, top_arc_angle, 0.0, dist, "MIN", font, TextAlign::Center);
                add_label(&mut geom, top_arc_angle, 1.0, dist, "MAX", font, TextAlign::Center);
            }
        }
        _ => {}
    }
    geom
}

/// Geometry for the fader scale beside a slider.
pub fn fader_scale(p: &Part) -> ScaleGeometry {
    let mut geom = ScaleGeometry::default();
    let style = clamp_style(p.fader_scale_style, MAX_FADER_SCALE_STYLE);
    if style == 0 || p.kind != PartKind::Slider {
        return geom;
    }
    let s = components::part_scale(p);
    let spec = components::slider_spec(&p.component);
    let cap_half_w = spec.map(|s| s.cap_half_w).unwrap_or(6.5);
    let travel = spec.map(|s| s.slide_travel).unwrap_or(46.0) * s;
    let steps = clamp_steps(p.fader_scale_steps) as usize;
    let size = clamp_size(p.fader_scale_size);
    let labels_on = p.fader_scale_labels;

    let side_offset = cap_half_w * s + 1.4;
    let major_len = (cap_half_w * s * 0.28).max(1.5) * size;
    let minor_len = major_len * 0.55;
    let tick_w = (0.28 * size).max(0.22);
    let font = (1.55 * size).max(1.1);

    let sides: &[bool] = if style == 1 { &[true] } else { &[true, true] };
    let y_at = |t: f32| travel * 0.5 - travel * t;

    let add_tick = |geom: &mut ScaleGeometry,
                        t: f32,
                        length: f32,
                        width: f32,
                        right: bool| {
        let y = y_at(t);
        let major = length >= major_len * 0.9;
        if right {
            geom.lines.push(ScaleLine {
                x1: side_offset,
                y1: y,
                x2: side_offset + length,
                y2: y,
                width,
                major,
            });
        } else {
            geom.lines.push(ScaleLine {
                x1: -side_offset,
                y1: y,
                x2: -side_offset - length,
                y2: y,
                width,
                major,
            });
        }
    };

    for &right in sides {
        for i in 0..=steps {
            let t = i as f32 / steps as f32;
            let detent_bonus = if style == 4 && i * 2 == steps { 1.25 } else { 1.0 };
            add_tick(&mut geom, t, major_len * detent_bonus, tick_w, right);
        }
        for i in 0..steps {
            let t = (i as f32 + 0.5) / steps as f32;
            add_tick(&mut geom, t, minor_len, tick_w * 0.8, right);
        }
    }

    if style == 4 {
        let band = (travel * 0.035).max(0.8);
        let edge = side_offset + major_len * 1.05;
        for sign in [-1.0f32, 1.0f32] {
            geom.lines.push(ScaleLine {
                x1: -edge,
                y1: sign * band,
                x2: edge,
                y2: sign * band,
                width: tick_w * 0.8,
                major: true,
            });
        }
    }

    if style == 5 {
        for x in [-side_offset, side_offset] {
            geom.lines.push(ScaleLine {
                x1: x,
                y1: -travel * 0.5,
                x2: x,
                y2: travel * 0.5,
                width: tick_w * 0.7,
                major: true,
            });
        }
    }

    if labels_on {
        let label_dist = side_offset + major_len + 0.9;
        for i in 0..=steps {
            let y = y_at(i as f32 / steps as f32);
            let sides_iter: &[bool] = if style == 3 { &[false, true] } else { &[true] };
            for &right in sides_iter {
                geom.labels.push(ScaleLabel {
                    x: if right { label_dist } else { -label_dist },
                    y,
                    text: i.to_string(),
                    size: font,
                    align: if right { TextAlign::Left } else { TextAlign::Right },
                });
            }
        }
    }
    geom
}

/// Effective sRGB colour of a part's scale marks and labels.
pub fn scale_color(p: &Part) -> [f32; 3] {
    match p.kind {
        PartKind::Knob => p.dial_scale_color.unwrap_or(p.aux_color),
        PartKind::Slider => p.fader_scale_color.unwrap_or(p.aux_color),
        _ => p.aux_color,
    }
}

/// True when the scale uses a dedicated colour instead of the aux colour.
pub fn scale_color_overridden(p: &Part) -> bool {
    match p.kind {
        PartKind::Knob => p.dial_scale_color.is_some(),
        PartKind::Slider => p.fader_scale_color.is_some(),
        _ => false,
    }
}

/// Scale geometry for any part (empty for kinds without a scale).
pub fn part_scale_geometry(p: &Part) -> ScaleGeometry {
    match p.kind {
        PartKind::Knob => dial_scale(p),
        PartKind::Slider => fader_scale(p),
        _ => ScaleGeometry::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::default_project;

    fn knob() -> Part {
        default_project()
            .parts
            .into_iter()
            .find(|p| p.kind == PartKind::Knob)
            .unwrap()
    }

    #[test]
    fn dial_scales_cover_every_style_and_label_toggle() {
        let mut p = knob();
        p.dial_scale_style = 0;
        assert!(dial_scale(&p).lines.is_empty() && dial_scale(&p).labels.is_empty());
        for style in 1..=MAX_DIAL_SCALE_STYLE {
            p.dial_scale_style = style;
            p.dial_scale_steps = 4;
            p.dial_scale_labels = true;
            let geom = dial_scale(&p);
            assert!(
                !geom.lines.is_empty() || !geom.circles.is_empty(),
                "style {style} drew no marks"
            );
            assert!(!geom.labels.is_empty(), "style {style} had no labels");
            p.dial_scale_labels = false;
            assert!(dial_scale(&p).labels.is_empty());
        }
        p.dial_scale_style = 1;
        p.dial_scale_steps = 4;
        p.dial_scale_labels = true;
        assert_eq!(dial_scale(&p).lines.len(), 5);
    }

    #[test]
    fn fader_scales_cover_side_layouts_and_labels() {
        let mut p = knob();
        p.kind = PartKind::Slider;
        p.component = components::DEFAULT_SLIDER_COMPONENT.to_string();
        p.fader_scale_style = 0;
        assert!(fader_scale(&p).lines.is_empty());
        for style in 1..=MAX_FADER_SCALE_STYLE {
            p.fader_scale_style = style;
            p.fader_scale_steps = 4;
            p.fader_scale_labels = true;
            let geom = fader_scale(&p);
            assert!(!geom.lines.is_empty(), "style {style} drew no ticks");
            assert!(!geom.labels.is_empty(), "style {style} had no labels");
        }
        p.fader_scale_style = 1;
        p.fader_scale_labels = true;
        let right = fader_scale(&p);
        assert_eq!(right.labels.len(), 5);
        assert!(right.labels.iter().all(|l| l.x > 0.0 && l.align == TextAlign::Left));
        assert!(right.lines.iter().all(|l| l.x1 > 0.0 && l.x2 > 0.0));

        p.fader_scale_style = 3;
        p.fader_scale_labels = true;
        let dual = fader_scale(&p);
        assert_eq!(dual.labels.len(), 10);
        assert!(dual.labels.iter().any(|l| l.x < 0.0 && l.align == TextAlign::Right));
        p.fader_scale_labels = false;
        assert!(fader_scale(&p).labels.is_empty());
    }

    #[test]
    fn part_geometry_is_empty_for_other_kinds() {
        let mut p = knob();
        p.kind = PartKind::Led;
        assert!(part_scale_geometry(&p).lines.is_empty());
    }

    #[test]
    fn scale_colour_uses_override_or_falls_back_to_aux() {
        let mut p = knob();
        p.aux_color = [0.2, 0.4, 0.6];
        p.dial_scale_color = None;
        assert_eq!(scale_color(&p), p.aux_color);
        assert!(!scale_color_overridden(&p));
        p.dial_scale_color = Some([1.0, 0.0, 0.0]);
        assert_eq!(scale_color(&p), [1.0, 0.0, 0.0]);
        assert!(scale_color_overridden(&p));

        p.kind = PartKind::Slider;
        p.aux_color = [0.1, 0.2, 0.3];
        p.fader_scale_color = Some([0.0, 1.0, 0.0]);
        assert_eq!(scale_color(&p), [0.0, 1.0, 0.0]);
        p.fader_scale_color = None;
        assert_eq!(scale_color(&p), p.aux_color);
    }
}
