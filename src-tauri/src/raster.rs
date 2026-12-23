//! Low-cost real-time preview renderer for the GUI.
//!
//! This is NOT the final renderer. It is a small CPU triangle rasterizer with a
//! z-buffer, smooth normals and an analytic studio shader, so the app can show an
//! accurate 3D view of the pedal in milliseconds while editing. Final asset
//! renders are path traced with Cycles (see `cycles.rs`).

use std::sync::{Arc, Mutex, OnceLock};

use crate::art::{self, DecodedArt};
use crate::components::{self, CompRole};
use crate::model::{
    srgb_to_linear, ArtFit, EnclosureMaterial, Finish, Gradient, GradientKind, GradientStop,
    LightKind, Part, PartKind, Project,
};
use crate::cycles::px_per_mm;

/// Panel-plane rectangle (millimetres) a gradient is mapped across.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GradientFrame {
    pub cx: f32,
    pub cz: f32,
    pub hx: f32,
    pub hz: f32,
}

/// Reference from a material to a prepared gradient plus its object frame.
#[derive(Clone, Copy)]
pub struct MatGradient {
    pub index: u16,
    pub frame: GradientFrame,
}

#[derive(Clone, Copy)]
pub struct Mat {
    pub base: [f32; 3], // linear rgb
    pub metallic: f32,
    pub rough: f32,
    pub emissive: Option<([f32; 3], f32)>,
    pub gradient: Option<MatGradient>,
}

#[derive(Clone, Copy)]
pub struct Tri {
    pub p: [[f32; 3]; 3],
    pub n: [[f32; 3]; 3],
    /// Planar texture coordinates (u right, v down) for the enclosure artwork.
    pub uv: [[f32; 2]; 3],
    pub mat: u16,
    /// Closed CAD meshes can skip back-facing triangles; procedural surfaces
    /// (flat marks, discs) stay two-sided.
    pub cull: bool,
}

/// The imported enclosure artwork plus the transform that maps unfolded box
/// net coordinates (millimetres) into the PNG's pixel grid. The texture is
/// sampled for `mat` only.
#[derive(Clone)]
pub struct ArtLayer {
    pub mat: u16,
    pub tex: Arc<DecodedArt>,
    pub face_w: f32,
    pub face_d: f32,
    pub enc_h: f32,
    pub fit: ArtFit,
    pub rotation: u16,
    pub offset_x: f32,
    pub offset_y: f32,
    pub scale: f32,
}

/// Bilinear sample of a decoded PNG at clamped image UV (0..1, v down).
/// Returns sRGB RGB (0..1) and alpha (0..1).
fn bilinear_sample(tex: &DecodedArt, u: f32, v: f32) -> ([f32; 3], f32) {
    let u = u.clamp(0.0, 1.0);
    let v = v.clamp(0.0, 1.0);
    let w = tex.width as f32;
    let h = tex.height as f32;
    let x = u * w - 0.5;
    let y = v * h - 0.5;
    let x0 = x.floor() as i32;
    let y0 = y.floor() as i32;
    let tx = x - x0 as f32;
    let ty = y - y0 as f32;
    let max_x = tex.width as i32 - 1;
    let max_y = tex.height as i32 - 1;
    let texel = |xi: i32, yi: i32| -> [f32; 4] {
        let px = xi.clamp(0, max_x) as usize;
        let py = yi.clamp(0, max_y) as usize;
        let i = (py * tex.width as usize + px) * 4;
        [
            tex.rgba[i] as f32 / 255.0,
            tex.rgba[i + 1] as f32 / 255.0,
            tex.rgba[i + 2] as f32 / 255.0,
            tex.rgba[i + 3] as f32 / 255.0,
        ]
    };
    let c00 = texel(x0, y0);
    let c10 = texel(x0 + 1, y0);
    let c01 = texel(x0, y0 + 1);
    let c11 = texel(x0 + 1, y0 + 1);
    let mut out = [0.0f32; 4];
    for k in 0..4 {
        let top = c00[k] + (c10[k] - c00[k]) * tx;
        let bottom = c01[k] + (c11[k] - c01[k]) * tx;
        out[k] = top + (bottom - top) * ty;
    }
    ([out[0], out[1], out[2]], out[3])
}

impl ArtLayer {
    fn sample(&self, net_uv: [f32; 2]) -> Option<([f32; 3], f32)> {
        let uv = art::net_image_uv(
            net_uv[0],
            net_uv[1],
            self.face_w,
            self.face_d,
            self.enc_h,
            self.tex.width as f32,
            self.tex.height as f32,
            self.fit,
            self.rotation,
            self.offset_x,
            self.offset_y,
            self.scale,
        );
        let (u, v) = (uv[0], uv[1]);
        let eps = 1e-4;
        if !(-eps..=1.0 + eps).contains(&u) || !(-eps..=1.0 + eps).contains(&v) {
            return None;
        }
        let (srgb, alpha) = bilinear_sample(&self.tex, u, v);
        Some((srgb_to_linear(srgb), alpha))
    }
}

/// Outer radius of the halo drawn around a lit LED, as a multiple of the lens
/// radius. Shared with the Cycles halo billboard in `bake_pedal.py`.
const LED_GLOW_RADIUS_FACTOR: f32 = 4.2;
/// Peak screen-space opacity of the LED halo at the lens centre.
const LED_GLOW_STRENGTH: f32 = 0.9;

/// A lit LED's screen-space glow source, prepared from the project model.
#[derive(Clone, Copy)]
struct LedGlow {
    center: [f32; 3],
    radius_mm: f32,
    /// sRGB 0..1.
    color: [f32; 3],
}

/// Collects the lit LEDs that should cast a circular glow in the preview.
fn led_glows(project: &Project) -> Vec<LedGlow> {
    let flags = crate::layers::effective_flags(project);
    let top = project.enclosure.h;
    let mut glows = Vec::new();
    for p in &project.parts {
        if p.kind != PartKind::Led || !p.on || flags.hidden_parts.contains(&p.id) {
            continue;
        }
        let def = if p.component.is_empty() {
            None
        } else {
            components::component_def(&p.component)
        };
        let (center, radius_mm) = if let Some(def) = def {
            let s = components::part_scale(p);
            let r = (components::part_size(p) * 0.5).max(0.5);
            let h = components::component_top_z(def) * s;
            ([p.x, top - p.embed + (h * 0.65).max(0.5), p.z], r)
        } else {
            let r0 = (p.size * 0.5).max(2.5);
            let s = r0 / 4.0;
            ([p.x, top + 3.5 * s, p.z], 3.25 * s)
        };
        let color = p
            .color_gradient
            .as_ref()
            .and_then(PreparedGradient::from_model)
            .map(|g| g.sample_object(&part_gradient_frame(p), [p.x, top, p.z]))
            .unwrap_or(p.color);
        glows.push(LedGlow { center, radius_mm, color });
    }
    glows
}

/// Adds each lit LED's soft radial halo to the finished framebuffer. The glow
/// is a screen-space pass so it reads as light blooming around the lens in
/// every camera projection instead of a flat disc painted onto the panel.
fn apply_led_glows(
    glows: &[LedGlow],
    cam: &PreviewCam,
    project_point: impl Fn(f32, f32, f32) -> [f32; 3],
    w: usize,
    h: usize,
    fb: &mut [u8],
) {
    if glows.is_empty() || w == 0 || h == 0 {
        return;
    }
    let wf = w as f32;
    let hf = h as f32;
    for glow in glows {
        let c = project_point(glow.center[0], glow.center[1], glow.center[2]);
        if !c.iter().all(|v| v.is_finite()) || c[2] <= 1.0 {
            continue;
        }
        let edge = project_point(
            glow.center[0] + cam.right[0] * glow.radius_mm,
            glow.center[1] + cam.right[1] * glow.radius_mm,
            glow.center[2] + cam.right[2] * glow.radius_mm,
        );
        let radius_px = ((edge[0] - c[0]).powi(2) + (edge[1] - c[1]).powi(2)).sqrt();
        if !radius_px.is_finite() || radius_px <= 0.0 {
            continue;
        }
        let outer = radius_px * LED_GLOW_RADIUS_FACTOR;
        let left = (c[0] - outer).floor();
        let right = (c[0] + outer).ceil();
        let top_y = (c[1] - outer).floor();
        let bottom_y = (c[1] + outer).ceil();
        if right < 0.0 || bottom_y < 0.0 || left > wf - 1.0 || top_y > hf - 1.0 {
            continue;
        }
        let x0 = left.max(0.0) as usize;
        let x1 = right.min(wf - 1.0) as usize;
        let y0 = top_y.max(0.0) as usize;
        let y1 = bottom_y.min(hf - 1.0) as usize;
        for y in y0..=y1 {
            for x in x0..=x1 {
                let dx = x as f32 + 0.5 - c[0];
                let dy = y as f32 + 0.5 - c[1];
                let t = (dx * dx + dy * dy).sqrt() / outer;
                if t >= 1.0 {
                    continue;
                }
                // Fade in from the lens centre so the emissive lens and its
                // hotspot stay visible, then decay softly to the outer radius.
                let core = smoothstep(0.0, 0.35, t);
                let falloff = (1.0 - t).powf(2.2) * LED_GLOW_STRENGTH * core;
                let a = falloff.clamp(0.0, 1.0);
                let i = (y * w + x) * 4;
                let alpha = fb[i + 3];
                for channel in 0..3 {
                    let color = glow.color[channel].clamp(0.0, 1.0);
                    let base = fb[i + channel] as f32 / 255.0;
                    let out = base * (1.0 - a) + color * a;
                    fb[i + channel] = srgb_to_byte(out);
                }
                fb[i + 3] = alpha.max(srgb_to_byte(a));
            }
        }
    }
}

/// A scene light prepared for the analytic preview shader.
#[derive(Clone, Copy, PartialEq)]
pub struct PreviewLight {
    pub kind: LightKind,
    pub pos: [f32; 3],
    /// Unit emission direction.
    pub dir: [f32; 3],
    /// Linear RGB.
    pub color: [f32; 3],
    pub power: f32,
    /// Cosine of the outer spot cone half-angle.
    pub spot_cos: f32,
    /// Cosine of the inner spot cone half-angle.
    pub spot_inner_cos: f32,
}

/// Gradient paint prepared for the normalized backdrop/floor frame.
#[derive(Clone, PartialEq)]
pub struct PreparedGradient {
    pub kind: GradientKind,
    pub angle: f32,
    /// Sorted, clamped sRGB stops (2..=8).
    pub stops: Vec<GradientStop>,
    /// Linear gradient direction precomputed: (sin, cos, |sin| + |cos| clamped).
    linear: (f32, f32, f32),
}

impl PreparedGradient {
    fn from_model(g: &Gradient) -> Option<Self> {
        let mut stops: Vec<GradientStop> = g
            .stops
            .iter()
            .filter(|s| s.position.is_finite() && s.color.iter().all(|c| c.is_finite()))
            .map(|s| GradientStop {
                position: s.position.clamp(0.0, 100.0),
                color: [
                    s.color[0].clamp(0.0, 1.0),
                    s.color[1].clamp(0.0, 1.0),
                    s.color[2].clamp(0.0, 1.0),
                ],
            })
            .take(8)
            .collect();
        if stops.len() < 2 {
            return None;
        }
        stops.sort_by(|a, b| a.position.total_cmp(&b.position));
        let angle = if g.angle.is_finite() { g.angle } else { 180.0 };
        let a = angle.to_radians();
        let (sin_a, cos_a) = a.sin_cos();
        let denom = (sin_a.abs() + cos_a.abs()).max(1e-5);
        Some(PreparedGradient {
            kind: g.kind,
            angle,
            stops,
            linear: (sin_a, cos_a, denom),
        })
    }

    /// Copies the gradient with each sRGB stop colour passed through `map`.
    fn mapped(&self, map: impl Fn([f32; 3]) -> [f32; 3]) -> Self {
        PreparedGradient {
            kind: self.kind,
            angle: self.angle,
            stops: self
                .stops
                .iter()
                .map(|s| GradientStop {
                    position: s.position,
                    color: map(s.color),
                })
                .collect(),
            linear: self.linear,
        }
    }

    /// Samples the gradient in panel space (x right, z down) across `frame`.
    fn sample_object(&self, frame: &GradientFrame, pos: [f32; 3]) -> [f32; 3] {
        let u = if frame.hx > 1e-6 {
            0.5 + (pos[0] - frame.cx) / (2.0 * frame.hx)
        } else {
            0.5
        };
        let v = if frame.hz > 1e-6 {
            0.5 + (pos[2] - frame.cz) / (2.0 * frame.hz)
        } else {
            0.5
        };
        self.sample(u, v)
    }

    /// Samples the gradient at normalized frame coordinates (u right, v down).
    fn sample(&self, u: f32, v: f32) -> [f32; 3] {
        let t = match self.kind {
            GradientKind::Linear => {
                let (sin_a, cos_a, denom) = self.linear;
                let raw = 0.5 + ((u - 0.5) * sin_a + (v - 0.5) * (-cos_a)) / denom;
                raw.clamp(0.0, 1.0)
            }
            GradientKind::Radial => {
                let d = ((u - 0.5) * (u - 0.5) + (v - 0.5) * (v - 0.5)).sqrt();
                (d / (0.5_f32).sqrt()).clamp(0.0, 1.0)
            }
        } * 100.0;
        let first = &self.stops[0];
        if t <= first.position {
            return first.color;
        }
        let last = &self.stops[self.stops.len() - 1];
        if t >= last.position {
            return last.color;
        }
        for pair in self.stops.windows(2) {
            let (a, b) = (&pair[0], &pair[1]);
            if t <= b.position {
                let span = b.position - a.position;
                if span <= 1e-6 {
                    return b.color;
                }
                let k = (t - a.position) / span;
                return [
                    a.color[0] + (b.color[0] - a.color[0]) * k,
                    a.color[1] + (b.color[1] - a.color[1]) * k,
                    a.color[2] + (b.color[2] - a.color[2]) * k,
                ];
            }
        }
        last.color
    }
}

/// Prepared backdrop + studio floor parameters for the analytic background fill.
/// The decoded background image is shared via `Arc`, so cloning a `Scene` stays cheap.
#[derive(Clone)]
pub struct Backdrop {
    pub color: [f32; 3],
    pub gradient: Option<PreparedGradient>,
    pub image: Option<Arc<DecodedArt>>,
    pub image_fit: ArtFit,
    pub image_rotation: u16,
    pub floor: bool,
    pub shadow: f32,
    pub visible: bool,
    pub enc_w: f32,
    pub enc_d: f32,
    pub enc_h: f32,
}

#[derive(Clone)]
pub struct Scene {
    pub tris: Vec<Tri>,
    pub mats: Vec<Mat>,
    pub gradients: Vec<PreparedGradient>,
    pub art: Option<ArtLayer>,
    pub lights: Vec<PreviewLight>,
    pub backdrop: Backdrop,
    /// Conservative floor-plane shadow bounds `[min_x, max_x, min_z, max_z]`
    /// for each studio rig light, used to skip shadow rays far from the pedal.
    shadow_bounds: [[f32; 4]; 3],
}

impl Scene {
    fn new(backdrop: Backdrop) -> Self {
        Scene {
            tris: Vec::with_capacity(32_000),
            mats: Vec::new(),
            gradients: Vec::new(),
            art: None,
            lights: Vec::new(),
            backdrop,
            shadow_bounds: [[0.0; 4]; 3],
        }
    }

    fn mat(&mut self, m: Mat) -> u16 {
        self.mats.push(m);
        (self.mats.len() - 1) as u16
    }

    fn push_gradient(&mut self, gradient: &Gradient, frame: GradientFrame) -> Option<MatGradient> {
        let prepared = PreparedGradient::from_model(gradient)?;
        self.gradients.push(prepared);
        Some(MatGradient {
            index: (self.gradients.len() - 1) as u16,
            frame,
        })
    }

    /// Stores a material with an optional gradient paint sampled across `frame`.
    fn mat_painted(
        &mut self,
        mut m: Mat,
        gradient: Option<(&Gradient, GradientFrame)>,
    ) -> u16 {
        if let Some((g, frame)) = gradient {
            m.gradient = self.push_gradient(g, frame);
        }
        self.mat(m)
    }

    /// Like `mat_painted`, but maps every gradient stop through `map` first.
    fn mat_painted_mapped(
        &mut self,
        mut m: Mat,
        gradient: Option<(&Gradient, GradientFrame)>,
        map: impl Fn([f32; 3]) -> [f32; 3],
    ) -> u16 {
        if let Some((g, frame)) = gradient {
            if let Some(prepared) = PreparedGradient::from_model(g) {
                self.gradients.push(prepared.mapped(map));
                m.gradient = Some(MatGradient {
                    index: (self.gradients.len() - 1) as u16,
                    frame,
                });
            }
        }
        self.mat(m)
    }

    fn tri_flat(&mut self, a: [f32; 3], b: [f32; 3], c: [f32; 3], mat: u16) {
        let n = cross(sub(b, a), sub(c, a));
        let l = len(n);
        if l < 1e-9 {
            return;
        }
        let n = scale(n, 1.0 / l);
        self.tris.push(Tri { p: [a, b, c], n: [n, n, n], uv: [[0.0; 2]; 3], mat, cull: false });
    }

    /// Flat-shaded triangle with per-corner planar UVs (enclosure artwork wrap).
    fn tri_flat_uv(
        &mut self,
        a: [f32; 3],
        b: [f32; 3],
        c: [f32; 3],
        ua: [f32; 2],
        ub: [f32; 2],
        uc: [f32; 2],
        mat: u16,
    ) {
        let n = cross(sub(b, a), sub(c, a));
        let l = len(n);
        if l < 1e-9 {
            return;
        }
        let n = scale(n, 1.0 / l);
        self.tris.push(Tri { p: [a, b, c], n: [n, n, n], uv: [ua, ub, uc], mat, cull: false });
    }

    fn tri_smooth(&mut self, p: [[f32; 3]; 3], n: [[f32; 3]; 3], mat: u16) {
        self.tris.push(Tri { p, n, uv: [[0.0; 2]; 3], mat, cull: false });
    }

    fn quad_flat(&mut self, a: [f32; 3], b: [f32; 3], c: [f32; 3], d: [f32; 3], mat: u16) {
        self.tri_flat(a, b, c, mat);
        self.tri_flat(a, c, d, mat);
    }

    /// Cylinder with base centre `base`, extending `len` along `w` (mutually perpendicular `u`, `v`, `w`).
    fn cyl_basis(
        &mut self,
        base: [f32; 3],
        u: [f32; 3],
        v: [f32; 3],
        w: [f32; 3],
        radius: f32,
        len: f32,
        segs: usize,
        mat: u16,
        smooth: bool,
    ) {
        let ring = |off: f32, i: usize| -> [f32; 3] {
            let a = std::f32::consts::TAU * i as f32 / segs as f32;
            let (c, s) = (a.cos(), a.sin());
            add(
                add(base, scale(w, off)),
                add(scale(u, radius * c), scale(v, radius * s)),
            )
        };
        let nrm = |i: usize| -> [f32; 3] {
            let a = std::f32::consts::TAU * i as f32 / segs as f32;
            let (c, s) = (a.cos(), a.sin());
            add(scale(u, c), scale(v, s))
        };
        for i in 0..segs {
            let j = (i + 1) % segs;
            let b0 = ring(0.0, i);
            let b1 = ring(0.0, j);
            let t0 = ring(len, i);
            let t1 = ring(len, j);
            if smooth {
                let (n0, n1) = (nrm(i), nrm(j));
                self.tri_smooth([b0, b1, t1], [n0, n1, n1], mat);
                self.tri_smooth([b0, t1, t0], [n0, n1, n0], mat);
            } else {
                self.quad_flat(b0, b1, t1, t0, mat);
            }
            // caps
            let n0 = scale(w, -1.0);
            let n1 = w;
            self.tri_smooth([add(base, scale(w, 0.0)), b0, b1], [n0, n0, n0], mat);
            self.tri_smooth(
                [add(base, scale(w, len)), t0, t1],
                [n1, n1, n1],
                mat,
            );
        }
    }

    /// Cylinder with base centre `base`, extending `len` along `axis` (0=x,1=y,2=z).
    fn cyl(
        &mut self,
        base: [f32; 3],
        axis: u8,
        radius: f32,
        len: f32,
        segs: usize,
        mat: u16,
        smooth: bool,
    ) {
        let (u, v, w) = axis_basis(axis);
        self.cyl_basis(base, u, v, w, radius, len, segs, mat, smooth);
    }

    /// Disc facing along `w` at the plane offset `off`.
    fn disc_basis(
        &mut self,
        base: [f32; 3],
        u: [f32; 3],
        v: [f32; 3],
        w: [f32; 3],
        off: f32,
        radius: f32,
        segs: usize,
        mat: u16,
    ) {
        let c = add(base, scale(w, off));
        for i in 0..segs {
            let a0 = std::f32::consts::TAU * i as f32 / segs as f32;
            let a1 = std::f32::consts::TAU * (i + 1) as f32 / segs as f32;
            let p0 = add(c, add(scale(u, radius * a0.cos()), scale(v, radius * a0.sin())));
            let p1 = add(c, add(scale(u, radius * a1.cos()), scale(v, radius * a1.sin())));
            let n = w;
            self.tri_smooth([c, p0, p1], [n, n, n], mat);
        }
    }

    fn sphere(&mut self, center: [f32; 3], r: f32, y_scale: f32, u_seg: usize, v_seg: usize, mat: u16) {
        let point = |i: usize, j: usize| -> ([f32; 3], [f32; 3]) {
            let th = std::f32::consts::TAU * i as f32 / u_seg as f32;
            let ph = std::f32::consts::PI * j as f32 / v_seg as f32;
            let (st, ct) = (th.sin(), th.cos());
            let (sp, cp) = (ph.sin(), ph.cos());
            let n = [sp * ct, cp, sp * st];
            (add(center, [n[0] * r, n[1] * r * y_scale, n[2] * r]), n)
        };
        for j in 0..v_seg {
            for i in 0..u_seg {
                let (p00, n00) = point(i, j);
                let (p10, n10) = point(i + 1, j);
                let (p01, n01) = point(i, j + 1);
                let (p11, n11) = point(i + 1, j + 1);
                if j + 1 < v_seg {
                    self.tri_smooth([p00, p10, p11], [n00, n10, n11], mat);
                }
                if j > 0 {
                    self.tri_smooth([p00, p11, p01], [n00, n11, n01], mat);
                }
            }
        }
    }
}

fn axis_basis(axis: u8) -> ([f32; 3], [f32; 3], [f32; 3]) {
    match axis {
        0 => ([0.0, 0.0, 1.0], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0]),
        2 => ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]),
        _ => ([1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0]),
    }
}

fn add(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn scale(a: [f32; 3], s: f32) -> [f32; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}
fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn len(a: [f32; 3]) -> f32 {
    dot(a, a).sqrt()
}
fn norm(a: [f32; 3]) -> [f32; 3] {
    let l = len(a);
    if l < 1e-9 {
        [0.0, 1.0, 0.0]
    } else {
        scale(a, 1.0 / l)
    }
}
fn mix3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

/// Rounded-rectangle perimeter `(x, z, nx, nz)` with outward corner normals.
fn rounded_rect(hw: f32, hd: f32, r: f32, seg: usize) -> Vec<(f32, f32, f32, f32)> {
    let r = r.min(hw).min(hd);
    let corners = [
        (hw - r, hd - r, 0.0_f32),
        (-(hw - r), hd - r, 90.0),
        (-(hw - r), -(hd - r), 180.0),
        (hw - r, -(hd - r), 270.0),
    ];
    let mut pts = Vec::new();
    for (cx, cz, start) in corners {
        for i in 0..=seg {
            let a = (start + 90.0 * i as f32 / seg as f32).to_radians();
            pts.push((cx + r * a.cos(), cz + r * a.sin(), a.cos(), a.sin()));
        }
    }
    pts
}

/// Axis-aligned faceplate groove (recess) cut into the enclosure top face.
#[derive(Clone, Copy)]
struct GrooveRect {
    x0: f32,
    x1: f32,
    z0: f32,
    z1: f32,
    depth: f32,
}

/// Vertical extent of a convex 2D polygon (x, z) at a given x.
fn polygon_z_range(pts: &[(f32, f32)], x: f32) -> Option<(f32, f32)> {
    let n = pts.len();
    let mut lo = f32::INFINITY;
    let mut hi = f32::NEG_INFINITY;
    let mut found = false;
    for i in 0..n {
        let (x1, z1) = pts[i];
        let (x2, z2) = pts[(i + 1) % n];
        let (lo_x, hi_x) = if x1 <= x2 { (x1, x2) } else { (x2, x1) };
        if x < lo_x - 1e-5 || x > hi_x + 1e-5 {
            continue;
        }
        let z = if (x2 - x1).abs() < 1e-9 {
            // Vertical edge: both endpoints belong to the boundary at this x.
            lo = lo.min(z1.min(z2));
            hi = hi.max(z1.max(z2));
            found = true;
            continue;
        } else {
            let t = (x - x1) / (x2 - x1);
            z1 + (z2 - z1) * t.clamp(0.0, 1.0)
        };
        lo = lo.min(z);
        hi = hi.max(z);
        found = true;
    }
    if found {
        Some((lo, hi))
    } else {
        None
    }
}

#[allow(clippy::too_many_arguments)]
fn emit_top_piece(
    scene: &mut Scene,
    xa: f32,
    xb: f32,
    lo_a: f32,
    lo_b: f32,
    hi_a: f32,
    hi_b: f32,
    lower: Option<f32>,
    upper: Option<f32>,
    y: f32,
    mat: u16,
    uv_face: Option<(f32, f32, f32)>,
) {
    let z_lo_a = lower.unwrap_or(lo_a);
    let z_lo_b = lower.unwrap_or(lo_b);
    let z_hi_a = upper.unwrap_or(hi_a);
    let z_hi_b = upper.unwrap_or(hi_b);
    let area = (xb - xa) * ((z_hi_a - z_lo_a).max(0.0) + (z_hi_b - z_lo_b).max(0.0)) * 0.5;
    if area < 1e-6 {
        return;
    }
    let a0 = [xa, y, z_lo_a];
    let a1 = [xa, y, z_hi_a];
    let b1 = [xb, y, z_hi_b];
    let b0 = [xb, y, z_lo_b];
    if let Some((fw, fd, fh)) = uv_face {
        let ua0 = art::net_top_uv(xa, z_lo_a, fw, fd, fh);
        let ua1 = art::net_top_uv(xa, z_hi_a, fw, fd, fh);
        let ub1 = art::net_top_uv(xb, z_hi_b, fw, fd, fh);
        let ub0 = art::net_top_uv(xb, z_lo_b, fw, fd, fh);
        scene.tri_flat_uv(a0, a1, b1, ua0, ua1, ub1, mat);
        scene.tri_flat_uv(a0, b1, b0, ua0, ub1, ub0, mat);
    } else {
        scene.tri_flat(a0, a1, b1, mat);
        scene.tri_flat(a0, b1, b0, mat);
    }
}

/// Triangulates the enclosure's convex top face minus axis-aligned rectangular
/// groove openings using vertical slab decomposition. With no grooves this is
/// the original centre fan.
#[allow(clippy::too_many_arguments)]
fn emit_top_face(
    scene: &mut Scene,
    pts: &[(f32, f32)],
    y: f32,
    mat: u16,
    uv_face: Option<(f32, f32, f32)>,
    holes: &[GrooveRect],
) {
    if holes.is_empty() {
        let n = pts.len();
        for i in 0..n {
            let a = pts[i];
            let b = pts[(i + 1) % n];
            if let Some((fw, fd, fh)) = uv_face {
                let uc = art::net_top_uv(0.0, 0.0, fw, fd, fh);
                let ua = art::net_top_uv(a.0, a.1, fw, fd, fh);
                let ub = art::net_top_uv(b.0, b.1, fw, fd, fh);
                scene.tri_flat_uv([0.0, y, 0.0], [a.0, y, a.1], [b.0, y, b.1], uc, ua, ub, mat);
            } else {
                scene.tri_flat([0.0, y, 0.0], [a.0, y, a.1], [b.0, y, b.1], mat);
            }
        }
        return;
    }
    let mut xs: Vec<f32> = pts.iter().map(|p| p.0).collect();
    for h in holes {
        xs.push(h.x0);
        xs.push(h.x1);
    }
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mut breaks: Vec<f32> = Vec::with_capacity(xs.len());
    for x in xs {
        if breaks.last().map(|&prev| (x - prev).abs() > 1e-4).unwrap_or(true) {
            breaks.push(x);
        }
    }
    for pair in breaks.windows(2) {
        let (xa, xb) = (pair[0], pair[1]);
        if xb - xa < 1e-4 {
            continue;
        }
        let (Some((loa, hia)), Some((lob, hib))) = (polygon_z_range(pts, xa), polygon_z_range(pts, xb)) else {
            continue;
        };
        let xm = (xa + xb) * 0.5;
        let mut spans: Vec<(f32, f32)> = holes
            .iter()
            .filter(|h| h.x0 <= xm && xm <= h.x1)
            .map(|h| (h.z0, h.z1))
            .collect();
        spans.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
        let mut merged: Vec<(f32, f32)> = Vec::new();
        for (s0, s1) in spans {
            if let Some(last) = merged.last_mut() {
                if s0 <= last.1 + 1e-4 {
                    last.1 = last.1.max(s1);
                    continue;
                }
            }
            merged.push((s0, s1));
        }
        let lo_mid = (loa + lob) * 0.5;
        let hi_mid = (hia + hib) * 0.5;
        let mut lower: Option<f32> = None;
        for (h0, h1) in merged {
            let z0 = h0.max(lo_mid);
            let z1 = h1.min(hi_mid);
            if z1 <= z0 + 1e-5 {
                continue;
            }
            emit_top_piece(scene, xa, xb, loa, lob, hia, hib, lower, Some(z0), y, mat, uv_face);
            lower = Some(z1);
        }
        emit_top_piece(scene, xa, xb, loa, lob, hia, hib, lower, None, y, mat, uv_face);
    }
}

/// Rounded prism with an optional planar UV projection over `uv_face`
/// (full enclosure width × depth, in mm). Top, bottom and side faces can use
/// different materials so the artwork covers the face (and sides when wrapped)
/// while the underside keeps the plain enclosure material. `top_holes` cuts
/// rectangular recesses out of the top face (slider grooves).
#[allow(clippy::too_many_arguments)]
fn rounded_prism(
    scene: &mut Scene,
    w: f32,
    d: f32,
    thickness: f32,
    corner: f32,
    z0: f32,
    top_mat: u16,
    bottom_mat: u16,
    side_mat: u16,
    uv_face: Option<(f32, f32, f32)>,
    top_holes: &[GrooveRect],
) {
    let boundary = rounded_rect(w * 0.5, d * 0.5, corner, 5);
    let pts: Vec<(f32, f32)> = boundary.iter().map(|(x, z, _, _)| (*x, *z)).collect();
    let n = pts.len();
    let top = z0 + thickness;
    emit_top_face(scene, &pts, top, top_mat, uv_face, top_holes);
    // Wall vertices unfold onto their side flap of the box net.
    let wall_uv = |x: f32, z: f32, y: f32, nx: f32, nz: f32, face: (f32, f32, f32)| -> [f32; 2] {
        let side = art::net_wall_side(nx, nz);
        let drop = (face.2 - y).max(0.0);
        art::net_wall_uv(side, x, z, drop, face.0, face.1, face.2)
    };
    // bottom face: triangle fan from the centre (convex)
    for i in 0..n {
        let a = pts[i];
        let b = pts[(i + 1) % n];
        if let Some((fw, fd, fh)) = uv_face {
            let uc = art::net_top_uv(0.0, 0.0, fw, fd, fh);
            let ua = art::net_top_uv(a.0, a.1, fw, fd, fh);
            let ub = art::net_top_uv(b.0, b.1, fw, fd, fh);
            scene.tri_flat_uv([0.0, z0, 0.0], [b.0, z0, b.1], [a.0, z0, a.1], uc, ub, ua, bottom_mat);
        } else {
            scene.tri_flat([0.0, z0, 0.0], [b.0, z0, b.1], [a.0, z0, a.1], bottom_mat);
        }
    }
    for i in 0..n {
        let a = pts[i];
        let b = pts[(i + 1) % n];
        let (_, _, nxa, nza) = boundary[i];
        let (_, _, nxb, nzb) = boundary[(i + 1) % n];
        if let Some(face) = uv_face {
            let ua_lo = wall_uv(a.0, a.1, z0, nxa, nza, face);
            let ub_lo = wall_uv(b.0, b.1, z0, nxb, nzb, face);
            let ua_hi = wall_uv(a.0, a.1, top, nxa, nza, face);
            let ub_hi = wall_uv(b.0, b.1, top, nxb, nzb, face);
            scene.tri_flat_uv(
                [a.0, z0, a.1],
                [b.0, z0, b.1],
                [b.0, top, b.1],
                ua_lo,
                ub_lo,
                ub_hi,
                side_mat,
            );
            scene.tri_flat_uv(
                [a.0, z0, a.1],
                [b.0, top, b.1],
                [a.0, top, a.1],
                ua_lo,
                ub_hi,
                ua_hi,
                side_mat,
            );
        } else {
            scene.quad_flat(
                [a.0, z0, a.1],
                [b.0, z0, b.1],
                [b.0, top, b.1],
                [a.0, top, a.1],
                side_mat,
            );
        }
    }
}

fn torus_y(scene: &mut Scene, center: [f32; 3], major: f32, minor: f32, seg_major: usize, seg_minor: usize, mat: u16) {
    let point = |i: usize, j: usize| -> ([f32; 3], [f32; 3]) {
        let a = std::f32::consts::TAU * i as f32 / seg_major as f32;
        let b = std::f32::consts::TAU * j as f32 / seg_minor as f32;
        let r = major + minor * b.cos();
        let nx = a.cos() * b.cos();
        let ny = b.sin();
        let nz = a.sin() * b.cos();
        let p = [center[0] + r * a.cos(), center[1] + minor * b.sin(), center[2] + r * a.sin()];
        (p, norm([nx, ny, nz]))
    };
    for i in 0..seg_major {
        for j in 0..seg_minor {
            let (p00, n00) = point(i, j);
            let (p10, n10) = point(i + 1, j);
            let (p01, n01) = point(i, j + 1);
            let (p11, n11) = point(i + 1, j + 1);
            scene.tri_smooth([p00, p10, p11], [n00, n10, n11], mat);
            scene.tri_smooth([p00, p11, p01], [n00, n11, n01], mat);
        }
    }
}

// ----------------------------------------------------------------------------- materials

fn hardware_mat(scene: &mut Scene, finish: Finish) -> u16 {
    let m = match finish {
        Finish::Brass => Mat {
            base: srgb_to_linear([0.82, 0.64, 0.34]),
            metallic: 1.0,
            rough: 0.22,
            emissive: None,
            gradient: None,
        },
        Finish::Nickel => Mat {
            base: srgb_to_linear([0.86, 0.87, 0.88]),
            metallic: 1.0,
            rough: 0.12,
            emissive: None,
            gradient: None,
        },
        Finish::BlackOxide => Mat {
            base: srgb_to_linear([0.09, 0.09, 0.10]),
            metallic: 0.9,
            rough: 0.36,
            emissive: None,
            gradient: None,
        },
    };
    scene.mat(m)
}

fn enc_material(material: EnclosureMaterial, color: [f32; 3]) -> Mat {
    let base = srgb_to_linear(color);
    match material {
        EnclosureMaterial::Powder => Mat {
            base,
            metallic: 0.08,
            rough: 0.48,
            emissive: None,
            gradient: None,
        },
        EnclosureMaterial::Brushed => Mat {
            base: srgb_to_linear([0.66, 0.67, 0.69]),
            metallic: 1.0,
            rough: 0.3,
            emissive: None,
            gradient: None,
        },
        EnclosureMaterial::DarkSteel => Mat {
            base: srgb_to_linear([0.28, 0.28, 0.29]),
            metallic: 1.0,
            rough: 0.45,
            emissive: None,
            gradient: None,
        },
        EnclosureMaterial::Cream => Mat {
            base,
            metallic: 0.0,
            rough: 0.42,
            emissive: None,
            gradient: None,
        },
        EnclosureMaterial::Gloss => Mat {
            base,
            metallic: 0.0,
            rough: 0.16,
            emissive: None,
            gradient: None,
        },
        EnclosureMaterial::Rubber => Mat {
            base,
            metallic: 0.0,
            rough: 0.85,
            emissive: None,
            gradient: None,
        },
    }
}

// ----------------------------------------------------------------------------- geometry build

/// Panel-plane frame a part's gradients span; mirrors `partHalfExtents` in TS.
pub(crate) fn part_gradient_frame(p: &Part) -> GradientFrame {
    let s = components::part_scale(p);
    let (hx, hz) = match p.kind {
        PartKind::Knob => {
            let r = components::part_size(p) * 0.5;
            (r, r)
        }
        PartKind::Toggle => {
            let r = 8.0 * s;
            (r, r)
        }
        PartKind::Led => {
            let r = if !p.component.is_empty() && components::component_def(&p.component).is_some() {
                components::part_size(p) * 0.5
            } else {
                p.size.max(8.0) * 0.6
            };
            (r, r)
        }
        PartKind::Footswitch => {
            let r = 14.0 * s;
            (r, r)
        }
        PartKind::Slider => components::slider_footprint(p).unwrap_or((8.0, 36.0)),
        _ => {
            let r = (components::part_size(p) * 0.5).max(1.0);
            (r, r)
        }
    };
    GradientFrame {
        cx: p.x,
        cz: p.z,
        hx: hx.max(0.05),
        hz: hz.max(0.05),
    }
}

fn build_enclosure(scene: &mut Scene, project: &Project) {
    let enc = &project.enclosure;
    let (w, d, h, corner) = (enc.w, enc.d, enc.h, enc.corner);
    let base = enc_material(enc.material, enc.color);
    let grad_frame = GradientFrame {
        cx: 0.0,
        cz: 0.0,
        hx: (w * 0.5).max(0.05),
        hz: (d * 0.5).max(0.05),
    };
    let grad = if enc.material.uses_color() {
        enc.gradient.as_ref().map(|g| (g, grad_frame))
    } else {
        None
    };
    let base_mat = scene.mat_painted(base, grad);
    let (top_mat, side_mat, uv_face) = match enc
        .art
        .as_ref()
        .and_then(|art_cfg| art::load(&art_cfg.file).map(|tex| (art_cfg.clone(), tex)))
    {
        Some((art_cfg, tex)) => {
            let art_mat = scene.mat_painted(base, grad);
            scene.art = Some(ArtLayer {
                mat: art_mat,
                tex,
                face_w: w,
                face_d: d,
                enc_h: h,
                fit: art_cfg.fit,
                rotation: art_cfg.rotation,
                offset_x: art_cfg.offset_x,
                offset_y: art_cfg.offset_y,
                scale: art_cfg.scale,
            });
            (
                art_mat,
                if art_cfg.wrap_sides { art_mat } else { base_mat },
                Some((w, d, h)),
            )
        }
        None => (base_mat, base_mat, None),
    };
    let seam_mat = scene.mat(Mat {
        base: srgb_to_linear([0.03, 0.03, 0.035]),
        metallic: 0.0,
        rough: 0.8,
        emissive: None,
        gradient: None,
    });
    let screw_mat = scene.mat(Mat {
        base: srgb_to_linear([0.55, 0.55, 0.56]),
        metallic: 1.0,
        rough: 0.28,
        emissive: None,
        gradient: None,
    });
    let socket_mat = scene.mat(Mat {
        base: srgb_to_linear([0.02, 0.02, 0.022]),
        metallic: 0.3,
        rough: 0.6,
        emissive: None,
        gradient: None,
    });
    let seam_y = h * 0.70;
    let gap = 0.9;
    let lid_thickness = h - seam_y - gap;
    // Slider grooves: routed recesses in the lid top matching each visible slider's footprint.
    let flags = crate::layers::effective_flags(project);
    let mut grooves: Vec<GrooveRect> = Vec::new();
    for p in &project.parts {
        if p.kind != PartKind::Slider || flags.hidden_parts.contains(&p.id) {
            continue;
        }
        let Some(spec) = components::slider_spec(&p.component) else {
            continue;
        };
        let s = components::part_scale(p);
        let hw = spec.groove_half_w * s;
        let hl = spec.groove_half_l * s;
        let depth = p.embed.clamp(0.0, (lid_thickness - 0.5).max(0.0));
        if depth > 0.05 {
            grooves.push(GrooveRect {
                x0: p.x - hw,
                x1: p.x + hw,
                z0: p.z - hl,
                z1: p.z + hl,
                depth,
            });
        }
    }
    rounded_prism(
        scene,
        w,
        d,
        seam_y,
        corner,
        0.0,
        top_mat,
        base_mat,
        side_mat,
        uv_face,
        &[],
    );
    rounded_prism(
        scene,
        w,
        d,
        lid_thickness,
        corner,
        seam_y + gap,
        top_mat,
        base_mat,
        side_mat,
        uv_face,
        &grooves,
    );
    rounded_prism(
        scene,
        w - 0.8,
        d - 0.8,
        gap + 0.5,
        (corner - 0.4).max(0.3),
        seam_y - 0.15,
        seam_mat,
        seam_mat,
        seam_mat,
        None,
        &[],
    );
    if !grooves.is_empty() {
        let mut gm = enc_material(enc.material, enc.color);
        gm.base = [gm.base[0] * 0.16, gm.base[1] * 0.16, gm.base[2] * 0.16];
        let groove_mat = scene.mat_painted_mapped(gm, grad, |c| {
            [c[0] * 0.16, c[1] * 0.16, c[2] * 0.16]
        });
        for g in &grooves {
            let floor = h - g.depth;
            // floor (normal +Y)
            scene.quad_flat(
                [g.x0, floor, g.z0],
                [g.x0, floor, g.z1],
                [g.x1, floor, g.z1],
                [g.x1, floor, g.z0],
                groove_mat,
            );
            // inner walls from the top surface down to the floor
            let mut wall = |a: [f32; 3], b: [f32; 3], c: [f32; 3], d: [f32; 3]| {
                scene.quad_flat(a, b, c, d, groove_mat);
            };
            // -X wall (faces +X)
            wall(
                [g.x0, floor, g.z1],
                [g.x0, floor, g.z0],
                [g.x0, h, g.z0],
                [g.x0, h, g.z1],
            );
            // +X wall (faces -X)
            wall(
                [g.x1, floor, g.z0],
                [g.x1, floor, g.z1],
                [g.x1, h, g.z1],
                [g.x1, h, g.z0],
            );
            // -Z wall (faces +Z)
            wall(
                [g.x0, floor, g.z0],
                [g.x1, floor, g.z0],
                [g.x1, h, g.z0],
                [g.x0, h, g.z0],
            );
            // +Z wall (faces -Z)
            wall(
                [g.x1, floor, g.z1],
                [g.x0, floor, g.z1],
                [g.x0, h, g.z1],
                [g.x1, h, g.z1],
            );
        }
    }
    if enc.screws {
        let ix = (w * 0.5 - (corner + 2.6)).max(2.0);
        let iz = (d * 0.5 - (corner + 2.6)).max(2.0);
        for sx in [-1.0f32, 1.0] {
            for sz in [-1.0f32, 1.0] {
                let base = [sx * ix, h - 0.3, sz * iz];
                scene.cyl(base, 1, 2.35, 1.1, 24, screw_mat, false);
                scene.cyl([sx * ix, h + 0.78, sz * iz], 1, 1.25, 0.1, 6, socket_mat, false);
            }
        }
    }
}

fn rot_y(p: [f32; 3], theta: f32) -> [f32; 3] {
    // rotation about the vertical axis matching the Cycles/Blender knob spin
    let (s, c) = theta.sin_cos();
    [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]
}

fn build_knob(scene: &mut Scene, p: &Part, top: f32) {
    let r = p.size * 0.5;
    let height = (r * 1.38).max(6.0);
    let style = p.style;
    let color = p.color;
    let cap_col = [
        (color[0] * 1.18 + 0.05).min(1.0),
        (color[1] * 1.18 + 0.05).min(1.0),
        (color[2] * 1.18 + 0.05).min(1.0),
    ];
    let gframe = part_gradient_frame(p);
    let cg = p.color_gradient.as_ref().map(|g| (g, gframe));
    let ag = p.aux_gradient.as_ref().map(|g| (g, gframe));
    let body_mat = scene.mat_painted(
        Mat {
            base: srgb_to_linear(color),
            metallic: p.color_metallic.clamp(0.0, 1.0),
            rough: p.color_roughness.clamp(0.0, 1.0),
            emissive: None,
            gradient: None,
        },
        cg,
    );
    let cap_mat = scene.mat_painted_mapped(
        Mat {
            base: srgb_to_linear(cap_col),
            metallic: p.color_metallic.clamp(0.0, 1.0),
            rough: p.color_roughness.clamp(0.0, 1.0),
            emissive: None,
            gradient: None,
        },
        cg,
        |c| {
            [
                (c[0] * 1.18 + 0.05).min(1.0),
                (c[1] * 1.18 + 0.05).min(1.0),
                (c[2] * 1.18 + 0.05).min(1.0),
            ]
        },
    );
    let ptr_mat = scene.mat_painted(
        Mat {
            base: srgb_to_linear(p.aux_color),
            metallic: p.aux_metallic.clamp(0.0, 1.0),
            rough: p.aux_roughness.clamp(0.0, 1.0),
            emissive: None,
            gradient: None,
        },
        ag,
    );

    let theta = (135.0 - 270.0 * p.value.clamp(0.0, 1.0)).to_radians();
    let base = [p.x, top - 0.3, p.z];
    let xf = |v: [f32; 3]| -> [f32; 3] { add(base, rot_y(v, theta)) };

    let seg = 64usize;
    let flutes = match style {
        0 => 22,
        1 => 20,
        _ => 0,
    };
    let depth = match style {
        0 => r * 2.0 * 0.028,
        1 => r * 2.0 * 0.024,
        _ => 0.0,
    };
    let rings: [(f32, f32); 10] = [
        (0.0, 1.0),
        (0.08, 1.0),
        (0.16, 1.0),
        (0.76, 1.0),
        (0.86, 0.975),
        (0.92, 0.93),
        (0.955, 0.86),
        (0.975, 0.72),
        (0.985, 0.5),
        (0.99, 0.2),
    ];
    // precompute vertices + normals (approx radial normal) per ring
    let mut verts: Vec<Vec<([f32; 3], [f32; 3])>> = Vec::new();
    let mut prev_r: Option<Vec<f32>> = None;
    for (idx, (t, rs)) in rings.iter().enumerate() {
        let y = height * t;
        let mut ring = Vec::with_capacity(seg);
        let mut radii = Vec::with_capacity(seg);
        for i in 0..seg {
            let a = std::f32::consts::TAU * i as f32 / seg as f32;
            let mut rr = r * rs;
            if flutes > 0 && (0.18..=0.80).contains(t) {
                let k = if style == 0 {
                    0.5 - 0.5 * (a * flutes as f32).cos()
                } else {
                    let k1 = 0.5 - 0.5 * (a * flutes as f32 + y * 0.55).cos();
                    let k2 = 0.5 - 0.5 * (a * flutes as f32 - y * 0.55).cos();
                    k1.min(k2)
                };
                rr -= depth * k;
            }
            radii.push(rr);
            let pos = [rr * a.cos(), y, rr * a.sin()];
            // normal from profile slope + radial direction
            let n = if let Some(prev_radii) = &prev_r {
                let prev_y = height * rings[idx - 1].0;
                let dr = (radii[i] - prev_radii[i]) / (y - prev_y).max(1e-4);
                let radial = [a.cos(), 0.0, a.sin()];
                norm([radial[0], -dr, radial[2]])
            } else {
                [a.cos(), 0.0, a.sin()]
            };
            ring.push((pos, n));
        }
        prev_r = Some(radii);
        verts.push(ring);
    }
    for ri in 0..rings.len() - 1 {
        for i in 0..seg {
            let j = (i + 1) % seg;
            let (p00, n00) = verts[ri][i];
            let (p01, n01) = verts[ri][j];
            let (p10, n10) = verts[ri + 1][i];
            let (p11, n11) = verts[ri + 1][j];
            scene.tri_smooth([xf(p00), xf(p01), xf(p11)], [rot_y(n00, theta), rot_y(n01, theta), rot_y(n11, theta)], body_mat);
            scene.tri_smooth([xf(p00), xf(p11), xf(p10)], [rot_y(n00, theta), rot_y(n11, theta), rot_y(n10, theta)], body_mat);
        }
    }
    // bottom and top caps
    let top_r = verts.last().unwrap();
    for i in 0..seg {
        let j = (i + 1) % seg;
        let n_down = rot_y([0.0, -1.0, 0.0], theta);
        let n_up = rot_y([0.0, 1.0, 0.0], theta);
        // bottom (ring index 0)
        let (p0, _) = verts[0][i];
        let (p1, _) = verts[0][j];
        scene.tri_smooth([xf([0.0, 0.0, 0.0]), xf(p1), xf(p0)], [n_down, n_down, n_down], body_mat);
        // top
        let (t0, _) = top_r[i];
        let (t1, _) = top_r[j];
        scene.tri_smooth([xf([0.0, height, 0.0]), xf(t0), xf(t1)], [n_up, n_up, n_up], body_mat);
    }
    // top cap disc, lifted slightly above the body top so the pointer sits cleanly on it
    let cap_r = r * 0.82;
    let cap_y = height - 0.18;
    let cap_top = height + 0.72;
    for i in 0..48 {
        let j = (i + 1) % 48;
        let a0 = std::f32::consts::TAU * i as f32 / 48.0;
        let a1 = std::f32::consts::TAU * j as f32 / 48.0;
        let c = xf([0.0, cap_top, 0.0]);
        let p0 = xf([cap_r * a0.cos(), cap_top, cap_r * a0.sin()]);
        let p1 = xf([cap_r * a1.cos(), cap_top, cap_r * a1.sin()]);
        let n = rot_y([0.0, 1.0, 0.0], theta);
        scene.tri_smooth([c, p0, p1], [n, n, n], cap_mat);
        // cap side
        let n0 = rot_y([a0.cos(), 0.0, a0.sin()], theta);
        let n1 = rot_y([a1.cos(), 0.0, a1.sin()], theta);
        let s0 = xf([cap_r * a0.cos(), cap_y, cap_r * a0.sin()]);
        let s1 = xf([cap_r * a1.cos(), cap_y, cap_r * a1.sin()]);
        scene.tri_smooth([s0, s1, p1], [n0, n1, n1], cap_mat);
        scene.tri_smooth([s0, p1, p0], [n0, n1, n0], cap_mat);
    }
    // pointer bar (size controlled by pointer_scale, sits clearly above the cap)
    let ps = p.pointer_scale.clamp(0.3, 2.5);
    let pw = (r * 0.075 * ps).max(0.5);
    let inner = r * 0.06;
    let len = r * 0.50 * ps;
    let cy = -(inner + len * 0.5);
    let pl = len * 0.5;
    let y0 = height + 0.75;
    let y1 = height + 1.02;
    let z0 = cy - pl;
    let z1 = cy + pl;
    let corners = [
        [-pw, y0, z0],
        [pw, y0, z0],
        [pw, y0, z1],
        [-pw, y0, z1],
        [-pw, y1, z0],
        [pw, y1, z0],
        [pw, y1, z1],
        [-pw, y1, z1],
    ];
    let faces: [(usize, usize, usize, usize); 6] = [
        (0, 1, 2, 3),
        (4, 6, 7, 5),
        (0, 4, 5, 1),
        (2, 3, 7, 6),
        (0, 2, 6, 4),
        (1, 5, 7, 3),
    ];
    for (a, b, c, d) in faces {
        let q = [xf(corners[a]), xf(corners[b]), xf(corners[c]), xf(corners[d])];
        scene.quad_flat(q[0], q[1], q[2], q[3], ptr_mat);
    }

    // base collar (nut + bushing under the knob so it seats on the panel)
    let hw = hardware_mat(scene, p.finish);
    scene.cyl([p.x, top - 0.35, p.z], 1, r * 0.45, 0.5, 24, hw, true);
}

fn build_toggle(scene: &mut Scene, p: &Part, top: f32) {
    // The built-in toggle is all hardware finish, lever included.
    let hw = hardware_mat(scene, p.finish);
    let lever_mat = hw;
    let x = p.x;
    let z = p.z;
    // Circular stepped base matching the built-in blueprint: washer disc, round
    // nut tier and short collar. No tall bushing ring around the lever.
    scene.cyl([x, top, z], 1, 7.5, 0.9, 32, hw, true);
    scene.cyl([x, top + 0.75, z], 1, 4.5, 1.25, 32, hw, true);
    scene.cyl([x, top + 1.9, z], 1, 2.8, 1.0, 32, hw, true);
    if p.style != 0 {
        torus_y(scene, [x, top + 2.3, z], 3.65, 0.55, 32, 8, hw);
    }
    // lever: pivot at y = top + 2.9, tilted around the pedal depth (z) axis
    let tilt: f32 = if p.on { -0.34 } else { 0.34 };
    let pivot = [x, top + 2.9, z];
    let (st, ct) = tilt.sin_cos();
    // rotation about Blender Y = rotation about our z axis: x' = c*x + s*y ; y' = -s*x + c*y
    let lever_xf = |v: [f32; 3]| -> [f32; 3] {
        [pivot[0] + ct * v[0] + st * v[1], pivot[1] - st * v[0] + ct * v[1], pivot[2] + v[2]]
    };
    let lever_n = |n: [f32; 3]| -> [f32; 3] {
        [ct * n[0] + st * n[1], -st * n[0] + ct * n[1], n[2]]
    };
    // slim stem from y=-0.5 (inside the collar) to y=6.8, r 0.85 -> 0.78
    let seg = 24usize;
    let (y0, y1) = (-0.5f32, 6.8f32);
    let (r0, r1) = (0.85f32, 0.78f32);
    for i in 0..seg {
        let j = (i + 1) % seg;
        let a0 = std::f32::consts::TAU * i as f32 / seg as f32;
        let a1 = std::f32::consts::TAU * j as f32 / seg as f32;
        let bn0 = [a0.cos(), 0.0, a0.sin()];
        let bn1 = [a1.cos(), 0.0, a1.sin()];
        let b0 = lever_xf([r0 * a0.cos(), y0, r0 * a0.sin()]);
        let b1 = lever_xf([r0 * a1.cos(), y0, r0 * a1.sin()]);
        let t0 = lever_xf([r1 * a0.cos(), y1, r1 * a0.sin()]);
        let t1 = lever_xf([r1 * a1.cos(), y1, r1 * a1.sin()]);
        scene.tri_smooth([b0, b1, t1], [lever_n(bn0), lever_n(bn1), lever_n(bn1)], lever_mat);
        scene.tri_smooth([b0, t1, t0], [lever_n(bn0), lever_n(bn1), lever_n(bn0)], lever_mat);
    }
    // ball tip: a clear round handle on a thin stem, as in the blueprint
    let ball_c = lever_xf([0.0, 8.85, 0.0]);
    scene.sphere(ball_c, 2.35, 1.0, 20, 12, lever_mat);
}

fn build_footswitch(scene: &mut Scene, p: &Part, top: f32) {
    let hw = hardware_mat(scene, p.finish);
    let gframe = part_gradient_frame(p);
    let cg = p.color_gradient.as_ref().map(|g| (g, gframe));
    let ag = p.aux_gradient.as_ref().map(|g| (g, gframe));
    let ring_mat = scene.mat_painted(
        Mat {
            base: srgb_to_linear(p.aux_color),
            metallic: p.aux_metallic.clamp(0.0, 1.0),
            rough: p.aux_roughness.clamp(0.0, 1.0),
            emissive: None,
            gradient: None,
        },
        ag,
    );
    let cap_mat = scene.mat_painted(
        Mat {
            base: srgb_to_linear(p.color),
            metallic: p.color_metallic.clamp(0.0, 1.0),
            rough: p.color_roughness.clamp(0.0, 1.0),
            emissive: None,
            gradient: None,
        },
        cg,
    );
    let (x, z) = (p.x, p.z);
    let s = components::part_scale(p);
    let y = |v: f32| top + v * s;
    scene.cyl([x, y(0.0), z], 1, 13.9 * s, 1.5 * s, 64, ring_mat, true);
    scene.cyl([x, y(1.0), z], 1, 11.4 * s, 3.0 * s, 6, hw, false);
    scene.cyl([x, y(3.8), z], 1, 9.2 * s, 4.4 * s, 64, hw, true);
    torus_y(scene, [x, y(7.95), z], 8.55 * s, 0.5 * s, 64, 10, hw);
    let dip = if p.on { -components::FOOTSWITCH_PRESS_TRAVEL * s } else { 0.0 };
    // cap body is hardware finish; only the circular top insert takes the cap colour
    scene.cyl([x, y(7.8) + dip, z], 1, 7.25 * s, 3.8 * s, 64, hw, true);
    scene.sphere([x, y(11.55) + dip, z], 7.25 * s, 0.05, 48, 8, hw);
    let tip_mat = if p.cap_top_color { cap_mat } else { hw };
    scene.cyl([x, y(11.6) + dip, z], 1, 5.1 * s, 0.38 * s, 48, tip_mat, true);
    scene.sphere([x, y(11.98) + dip, z], 5.1 * s, 0.045, 32, 6, tip_mat);
}

fn build_led(scene: &mut Scene, p: &Part, top: f32) {
    let r0 = (p.size * 0.5).max(2.5);
    let s = r0 / 4.0;
    let bezel = hardware_mat(scene, p.finish);
    let gframe = part_gradient_frame(p);
    let off_mat = scene.mat_painted(
        Mat {
            base: srgb_to_linear(p.aux_color),
            metallic: 0.0,
            rough: 0.16,
            emissive: None,
            gradient: None,
        },
        p.aux_gradient.as_ref().map(|g| (g, gframe)),
    );
    let on_mat = scene.mat_painted(
        Mat {
            base: srgb_to_linear(p.color),
            metallic: 0.0,
            rough: 0.12,
            emissive: Some((srgb_to_linear(p.color), 4.0)),
            gradient: None,
        },
        p.color_gradient.as_ref().map(|g| (g, gframe)),
    );
    let lens_mat = if p.on { on_mat } else { off_mat };
    let (x, z) = (p.x, p.z);
    scene.cyl([x, top, z], 1, 4.3 * s, 1.1 * s, 32, bezel, true);
    torus_y(scene, [x, top + 1.75 * s, z], 3.85 * s, 0.82 * s, 32, 8, bezel);
    scene.cyl([x, top + 0.5 * s, z], 1, 3.25 * s, 3.0 * s, 32, lens_mat, true);
    scene.sphere([x, top + 3.5 * s, z], 3.25 * s, 0.62, 24, 12, lens_mat);
}

fn build_jack(scene: &mut Scene, p: &Part, project: &Project) {
    let enc = &project.enclosure;
    let (cx, cz, wall) = crate::model::jack_placement(p, enc);
    let center = [cx, enc.h * 0.55, cz];
    let normal = wall.normal();
    let (u, v) = match wall {
        crate::model::JackWall::Left | crate::model::JackWall::Right => {
            ([0.0, 0.0, 1.0], [0.0, 1.0, 0.0])
        }
        _ => ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0]),
    };
    let hw = hardware_mat(scene, p.finish);
    let bore = scene.mat(Mat {
        base: srgb_to_linear([0.015, 0.015, 0.018]),
        metallic: 0.0,
        rough: 0.7,
        emissive: None,
        gradient: None,
    });
    // lx = distance outward from the enclosure wall along the wall normal
    let at = |lx: f32| -> [f32; 3] {
        [
            center[0] + normal[0] * lx,
            center[1] + normal[1] * lx,
            center[2] + normal[2] * lx,
        ]
    };
    // flush panel jack: washer + hex nut + short chamfered collar with a dark recessed bore
    scene.cyl_basis(at(0.0), u, v, normal, 6.2, 0.7, 36, hw, true);
    scene.cyl_basis(at(0.55), u, v, normal, 5.7, 1.5, 6, hw, false);
    scene.cyl_basis(at(1.65), u, v, normal, 4.6, 1.7, 40, hw, true);
    // dark bore opening on the outer collar face (proud of the end cap by 0.04 mm)
    scene.disc_basis(at(3.39), u, v, normal, 0.0, 3.25, 36, bore);
}

fn aux_mat(scene: &mut Scene, p: &Part) -> u16 {
    let gframe = part_gradient_frame(p);
    scene.mat_painted(
        Mat {
            base: srgb_to_linear(p.aux_color),
            metallic: p.aux_metallic.clamp(0.0, 1.0),
            rough: p.aux_roughness.clamp(0.0, 1.0),
            emissive: None,
            gradient: None,
        },
        p.aux_gradient.as_ref().map(|g| (g, gframe)),
    )
}

/// Flat line segment (used for scale ticks and rings) lying on the panel top.
fn flat_line(
    scene: &mut Scene,
    x1: f32,
    z1: f32,
    x2: f32,
    z2: f32,
    width: f32,
    y: f32,
    mat: u16,
) {
    let dx = x2 - x1;
    let dz = z2 - z1;
    let len = (dx * dx + dz * dz).sqrt();
    if len < 1e-5 || width <= 0.0 {
        return;
    }
    let nx = -dz / len * width * 0.5;
    let nz = dx / len * width * 0.5;
    scene.quad_flat(
        [x1 + nx, y, z1 + nz],
        [x1 - nx, y, z1 - nz],
        [x2 - nx, y, z2 - nz],
        [x2 + nx, y, z2 + nz],
        mat,
    );
}

fn flat_disc(scene: &mut Scene, cx: f32, cz: f32, r: f32, y: f32, mat: u16) {
    let segs = 24usize;
    for i in 0..segs {
        let a0 = std::f32::consts::TAU * i as f32 / segs as f32;
        let a1 = std::f32::consts::TAU * (i + 1) as f32 / segs as f32;
        scene.tri_flat(
            [cx, y, cz],
            [cx + r * a0.cos(), y, cz + r * a0.sin()],
            [cx + r * a1.cos(), y, cz + r * a1.sin()],
            mat,
        );
    }
}

fn flat_ring(scene: &mut Scene, cx: f32, cz: f32, r: f32, width: f32, y: f32, mat: u16) {
    let segs = ((r * 8.0).ceil() as usize).clamp(24, 72);
    for i in 0..segs {
        let a0 = std::f32::consts::TAU * i as f32 / segs as f32;
        let a1 = std::f32::consts::TAU * (i + 1) as f32 / segs as f32;
        flat_line(
            scene,
            cx + r * a0.cos(),
            cz + r * a0.sin(),
            cx + r * a1.cos(),
            cz + r * a1.sin(),
            width,
            y,
            mat,
        );
    }
}

/// Draws the dial or fader scale of a part as flat marks on the panel top.
fn build_part_scale(scene: &mut Scene, p: &Part, top: f32) {
    let geom = crate::scales::part_scale_geometry(p);
    if geom.lines.is_empty() && geom.circles.is_empty() {
        return;
    }
    let mat = if crate::scales::scale_color_overridden(p) {
        scene.mat(Mat {
            base: srgb_to_linear(crate::scales::scale_color(p)),
            metallic: p.aux_metallic.clamp(0.0, 1.0),
            rough: p.aux_roughness.clamp(0.0, 1.0),
            emissive: None,
            gradient: None,
        })
    } else {
        aux_mat(scene, p)
    };
    let y = top + 0.06;
    for line in &geom.lines {
        flat_line(
            scene,
            p.x + line.x1,
            p.z + line.y1,
            p.x + line.x2,
            p.z + line.y2,
            line.width,
            y,
            mat,
        );
    }
    for circle in &geom.circles {
        if circle.fill {
            flat_disc(scene, p.x + circle.cx, p.z + circle.cy, circle.r, y, mat);
        } else {
            flat_ring(
                scene,
                p.x + circle.cx,
                p.z + circle.cy,
                circle.r,
                circle.width,
                y,
                mat,
            );
        }
    }
}

/// Builds a standard component (knob, toggle, LED housing, footswitch or slider) from
/// its `.pfb` CAD meshes. `embed` sinks the model below the panel surface.
fn build_component(scene: &mut Scene, p: &Part, top: f32) {
    let Some(def) = components::component_def(&p.component) else {
        return;
    };
    let metal = hardware_mat(scene, p.finish);
    let gframe = part_gradient_frame(p);
    let cg = p.color_gradient.as_ref().map(|g| (g, gframe));
    let ag = p.aux_gradient.as_ref().map(|g| (g, gframe));
    let body = scene.mat_painted(
        Mat {
            base: srgb_to_linear(p.color),
            metallic: p.color_metallic.clamp(0.0, 1.0),
            rough: p.color_roughness.clamp(0.0, 1.0),
            emissive: None,
            gradient: None,
        },
        cg,
    );
    let accent = if p.kind == PartKind::Led {
        // LED lens: dark off colour until lit, then the LED colour glows.
        let led = srgb_to_linear(p.color);
        let off = srgb_to_linear(p.aux_color);
        scene.mat_painted(
            Mat {
                base: if p.on { led } else { off },
                metallic: 0.0,
                rough: 0.16,
                emissive: if p.on { Some((led, 4.0)) } else { None },
                gradient: None,
            },
            if p.on { cg } else { ag },
        )
    } else {
        // Footswitch LED ring (and slider pointers): pressing only moves the cap;
        // keep the accent material identical in both states so lighting does not
        // make the ring look darker when the part is on.
        let accent_base = srgb_to_linear(p.aux_color);
        scene.mat_painted(
            Mat {
                base: accent_base,
                metallic: p.aux_metallic.clamp(0.0, 1.0),
                rough: p.aux_roughness.clamp(0.0, 1.0),
                emissive: None,
                gradient: None,
            },
            ag,
        )
    };
    let cap_plain = p.kind == PartKind::Footswitch && !p.cap_top_color;
    // sink the model's panel plane 0.04 mm below the enclosure surface: avoids coplanar
    // z-fighting and keeps hidden body faces under the panel
    let y_base = top - p.embed - 0.04;
    let s = components::part_scale(p);
    let knob_theta = (135.0 - 270.0 * p.value.clamp(0.0, 1.0)).to_radians();
    let tilt_angle: f32 = if p.on { -0.34 } else { 0.34 };
    let (knob_sn, knob_cs) = knob_theta.sin_cos();
    let (tilt_sn, tilt_cs) = tilt_angle.sin_cos();
    let slide_travel = components::slider_spec(&p.component).map(|spec| spec.slide_travel).unwrap_or(0.0);
    let slide_offset = slide_travel * (p.value.clamp(0.0, 1.0) - 0.5);
    for m in def.meshes {
        let mat = match (m.role, cap_plain) {
            (CompRole::Metal, _) => metal,
            (CompRole::BodyColor, true) => metal,
            (CompRole::BodyColor, false) => body,
            (CompRole::Accent, _) => accent,
        };
        let raw = components::load_mesh(m.file);
        let pressed = m.press && p.on;
        let z_off = (m.z_offset + if pressed { -components::FOOTSWITCH_PRESS_TRAVEL } else { 0.0 }) * s;
        scene.tris.reserve(raw.len());
        let push = |scene: &mut Scene, wp: [[f32; 3]; 3], wn: [[f32; 3]; 3]| {
            scene.tris.push(Tri { p: wp, n: wn, uv: [[0.0; 2]; 3], mat, cull: true });
        };
        if m.rotates && !m.tilt && !m.slides {
            // Knob models: scale then rotate around the mounting axis.
            for t in raw.iter() {
                let map_pos = |v: [f32; 3]| -> [f32; 3] {
                    let x = v[0] * s;
                    let y = v[1] * s;
                    let z = v[2] * s;
                    let nx = knob_cs * x - knob_sn * y;
                    let ny = knob_sn * x + knob_cs * y;
                    [p.x + nx, y_base + z + z_off, p.z - ny]
                };
                let map_nrm = |v: [f32; 3]| -> [f32; 3] {
                    let x = v[0] * s;
                    let y = v[1] * s;
                    let z = v[2] * s;
                    let nx = knob_cs * x - knob_sn * y;
                    let ny = knob_sn * x + knob_cs * y;
                    [nx, z, -ny]
                };
                let wp = [map_pos(t.p[0]), map_pos(t.p[1]), map_pos(t.p[2])];
                let wn = [map_nrm(t.n[0]), map_nrm(t.n[1]), map_nrm(t.n[2])];
                push(scene, wp, wn);
            }
        } else if m.tilt && !m.rotates && !m.slides {
            // Toggle lever: tilt around the pivot; normals ignore the pivot translation.
            for t in raw.iter() {
                let map = |v: [f32; 3], normal: bool| -> [f32; 3] {
                    let x = v[0] * s;
                    let y = v[1] * s;
                    let z = v[2] * s;
                    let nx = tilt_cs * x + tilt_sn * z;
                    let nz = -tilt_sn * x + tilt_cs * z;
                    if normal {
                        [nx, nz, -y]
                    } else {
                        let px = nx + m.pivot[0] * s;
                        let py = y + m.pivot[1] * s;
                        let pz = nz + m.pivot[2] * s;
                        [p.x + px, y_base + pz + z_off, p.z - py]
                    }
                };
                let wp = [map(t.p[0], false), map(t.p[1], false), map(t.p[2], false)];
                let wn = [map(t.n[0], true), map(t.n[1], true), map(t.n[2], true)];
                push(scene, wp, wn);
            }
        } else if m.slides && !m.rotates && !m.tilt {
            // Slider caps / levers: offset along the travel axis.
            let slide = slide_offset * s;
            for t in raw.iter() {
                let map_pos = |v: [f32; 3]| -> [f32; 3] {
                    let x = v[0] * s;
                    let mut y = v[1] * s;
                    let z = v[2] * s;
                    y += slide;
                    [p.x + x, y_base + z + z_off, p.z - y]
                };
                let map_nrm = |v: [f32; 3]| -> [f32; 3] {
                    let x = v[0] * s;
                    let y = v[1] * s;
                    let z = v[2] * s;
                    [x, z, -y]
                };
                let wp = [map_pos(t.p[0]), map_pos(t.p[1]), map_pos(t.p[2])];
                let wn = [map_nrm(t.n[0]), map_nrm(t.n[1]), map_nrm(t.n[2])];
                push(scene, wp, wn);
            }
        } else if !m.rotates && !m.tilt && !m.slides {
            // Static component bodies: scale and offset only.
            for t in raw.iter() {
                let map = |v: [f32; 3], normal: bool| -> [f32; 3] {
                    let x = v[0] * s;
                    let y = v[1] * s;
                    let z = v[2] * s;
                    if normal {
                        [x, z, -y]
                    } else {
                        [p.x + x, y_base + z + z_off, p.z - y]
                    }
                };
                let wp = [map(t.p[0], false), map(t.p[1], false), map(t.p[2], false)];
                let wn = [map(t.n[0], true), map(t.n[1], true), map(t.n[2], true)];
                push(scene, wp, wn);
            }
        } else {
            let place = |v: [f32; 3], is_normal: bool| -> [f32; 3] {
                let (mut x, mut y, mut z) = (v[0] * s, v[1] * s, v[2] * s);
                if m.slides && !is_normal {
                    y += slide_offset * s;
                }
                if m.rotates {
                    let nx = knob_cs * x - knob_sn * y;
                    let ny = knob_sn * x + knob_cs * y;
                    x = nx;
                    y = ny;
                }
                if m.tilt {
                    let nx = tilt_cs * x + tilt_sn * z;
                    let nz = -tilt_sn * x + tilt_cs * z;
                    x = nx;
                    z = nz;
                    if !is_normal {
                        x += m.pivot[0] * s;
                        y += m.pivot[1] * s;
                        z += m.pivot[2] * s;
                    }
                }
                if is_normal {
                    [x, z, -y]
                } else {
                    [p.x + x, y_base + z + z_off, p.z - y]
                }
            };
            for t in raw.iter() {
                let wp = [place(t.p[0], false), place(t.p[1], false), place(t.p[2], false)];
                let wn = [place(t.n[0], true), place(t.n[1], true), place(t.n[2], true)];
                push(scene, wp, wn);
            }
        }
    }
    // The MTS-102-A2 CAD base has an open bushing bore; plug it just below the rim
    // with a dark mat so the faceplate colour does not show through around the lever.
    if p.component == "mts-102-a2" {
        let bore = scene.mat(Mat {
            base: srgb_to_linear([0.015, 0.015, 0.018]),
            metallic: 0.0,
            rough: 0.7,
            emissive: None,
            gradient: None,
        });
        scene.cyl(
            [p.x, y_base + 4.70 * s, p.z],
            1,
            2.3 * s,
            0.25 * s,
            32,
            bore,
            true,
        );
    }
    // Knob indicator mark (Henson dot / Asato bar / Forge arrow) drawn on the knob top,
    // rotating with the knob value and scaling with the component.
    if def.kind == PartKind::Knob && p.indicator_style > 0 {
        let mat = aux_mat(scene, p);
        let knob_zoff = def.meshes.iter().find(|m| m.rotates).map(|m| m.z_offset).unwrap_or(0.0);
        let (sn, cs) = (knob_sn, knob_cs);
        if p.component == "grayhill-947705-017" {
            // The Grayhill model's pointer is its raised triangle bump on the rim.
            // Mark that bump directly instead of floating an arrow over the top.
            let zb = y_base + (knob_zoff + 1.4732) * s + 0.04;
            let map_bump = |lx: f32, ly: f32| -> [f32; 3] {
                let rx = cs * lx - sn * ly;
                let ry = sn * lx + cs * ly;
                [p.x + rx, zb, p.z - ry]
            };
            let tip = map_bump(0.0, 4.7244 * s);
            let l = map_bump(-1.1938 * s, 2.921 * s);
            let r = map_bump(1.1938 * s, 2.921 * s);
            scene.tri_flat(tip, l, r, mat);
        } else {
            let rt = def.indicator_top_radius * s;
            let ztop = y_base + (knob_zoff + def.indicator_top_z) * s + 0.06;
            let map = |lx: f32, ly: f32, lz: f32| -> [f32; 3] {
                // local knob plane: lx right, ly up-screen (pointer +Y at rest), lz up
                let rx = cs * lx - sn * ly;
                let ry = sn * lx + cs * ly;
                [p.x + rx, ztop + lz, p.z - ry]
            };
            match p.indicator_style {
                1 => {
                    // Henson: small dot near the rim
                    let c = map(0.0, rt * 0.62, 0.0);
                    scene.cyl([c[0], ztop + 0.02, c[2]], 1, (rt * 0.16).max(0.45), 0.16, 20, mat, true);
                }
                2 => {
                    // Asato: slim rounded bar from near the centre to the rim
                    let bw = (rt * 0.065).max(0.25);
                    let y0 = rt * 0.10;
                    let y1 = rt * 0.72;
                    let z0 = 0.02;
                    let z1 = 0.16;
                    let q = [
                        map(-bw, y0, z0), map(bw, y0, z0), map(bw, y1, z0), map(-bw, y1, z0),
                        map(-bw, y0, z1), map(bw, y0, z1), map(bw, y1, z1), map(-bw, y1, z1),
                    ];
                    let faces: [(usize, usize, usize, usize); 6] = [
                        (4, 5, 6, 7), (0, 3, 2, 1), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (0, 4, 7, 3),
                    ];
                    for (a, b, c, d) in faces {
                        scene.quad_flat(q[a], q[b], q[c], q[d], mat);
                    }
                }
                _ => {
                    // Forge: tapered arrowhead pointing outwards
                    let tip = map(0.0, rt * 0.82, 0.0);
                    let l = map(-rt * 0.24, rt * 0.30, 0.0);
                    let r = map(rt * 0.24, rt * 0.30, 0.0);
                    let up = |v: [f32; 3]| -> [f32; 3] { [v[0], v[1] + 0.14, v[2]] };
                    let (t2, l2, r2) = (up(tip), up(l), up(r));
                    let down = |v: [f32; 3]| -> [f32; 3] { [v[0], v[1] + 0.02, v[2]] };
                    let (t0, l0, r0) = (down(tip), down(l), down(r));
                    for tri in [[t2, l2, r2], [t0, r0, l0]] {
                        scene.tri_flat(tri[0], tri[1], tri[2], mat);
                    }
                    scene.quad_flat(t2, l2, l0, t0, mat);
                    scene.quad_flat(l2, r2, r0, l0, mat);
                    scene.quad_flat(r2, t2, t0, r0, mat);
                }
            }
        }
    }
}

fn preview_lights(project: &Project, flags: &crate::layers::LayerFlags) -> Vec<PreviewLight> {
    project
        .lights
        .iter()
        .filter(|l| l.enabled && !flags.hidden_lights.contains(&l.id))
        .map(|l| {
            let half = (l.spot_angle * 0.5).to_radians().clamp(0.02, 1.52);
            let blend = l.spot_blend.clamp(0.0, 1.0);
            let inner = (half * (1.0 - blend)).max(0.001);
            PreviewLight {
                kind: l.kind,
                pos: [l.x, l.y, l.z],
                dir: l.direction(),
                color: srgb_to_linear(l.color),
                power: l.power,
                spot_cos: half.cos(),
                spot_inner_cos: inner.cos(),
            }
        })
        .collect()
}

/// Rotates a range of triangles around the vertical axis through (cx, cz).
/// Positive degrees match the clockwise top-view rotation used by the UI.
fn rotate_tris_y(tris: &mut [Tri], cx: f32, cz: f32, theta: f32) {
    let (s, c) = theta.sin_cos();
    for tri in tris {
        for point in tri.p.iter_mut() {
            let dx = point[0] - cx;
            let dz = point[2] - cz;
            point[0] = cx + dx * c - dz * s;
            point[2] = cz + dx * s + dz * c;
        }
        for normal in tri.n.iter_mut() {
            let dx = normal[0];
            let dz = normal[2];
            normal[0] = dx * c - dz * s;
            normal[2] = dx * s + dz * c;
        }
    }
}

/// Rotates a vector around a unit axis by `theta` (Rodrigues' formula).
fn rotate_vec_axis(v: [f32; 3], axis: [f32; 3], theta: f32) -> [f32; 3] {
    let (s, c) = theta.sin_cos();
    let k = cross(axis, v);
    let kd = dot(axis, v) * (1.0 - c);
    [
        v[0] * c + k[0] * s + axis[0] * kd,
        v[1] * c + k[1] * s + axis[1] * kd,
        v[2] * c + k[2] * s + axis[2] * kd,
    ]
}

/// Rotates a range of triangles around `axis` through `pivot` (used by jacks
/// mounted on any enclosure wall).
fn rotate_tris_axis(tris: &mut [Tri], pivot: [f32; 3], axis: [f32; 3], theta: f32) {
    for tri in tris {
        for point in tri.p.iter_mut() {
            let rel = sub(*point, pivot);
            *point = add(pivot, rotate_vec_axis(rel, axis, theta));
        }
        for normal in tri.n.iter_mut() {
            *normal = rotate_vec_axis(*normal, axis, theta);
        }
    }
}

/// Uniformly scales a range of triangles around a pivot (normals unchanged).
fn scale_tris(tris: &mut [Tri], pivot: [f32; 3], s: f32) {
    for tri in tris {
        for point in tri.p.iter_mut() {
            for axis in 0..3 {
                point[axis] = pivot[axis] + (point[axis] - pivot[axis]) * s;
            }
        }
    }
}

fn build_backdrop(project: &Project) -> Backdrop {
    let bg = &project.background;
    let mut image = None;
    let mut image_fit = ArtFit::Cover;
    let mut image_rotation = 0;
    if let Some(art_ref) = &bg.image {
        image_fit = art_ref.fit;
        image_rotation = art_ref.rotation;
        image = art::load(&art_ref.file);
    }
    Backdrop {
        color: bg.color,
        gradient: bg.gradient.as_ref().and_then(PreparedGradient::from_model),
        image,
        image_fit,
        image_rotation,
        floor: bg.floor,
        shadow: bg.shadow.clamp(0.0, 1.0),
        visible: bg.visible,
        enc_w: project.enclosure.w,
        enc_d: project.enclosure.d,
        enc_h: project.enclosure.h,
    }
}

pub fn build_scene(project: &Project) -> Scene {
    let mut scene = Scene::new(build_backdrop(project));
    fill_scene(&mut scene, project);
    scene
}

/// Rebuilds `scene` in place, keeping its vertex buffer capacity so repeated
/// preview frames do not re-fault tens of megabytes of triangle memory.
fn fill_scene(scene: &mut Scene, project: &Project) {
    scene.tris.clear();
    scene.mats.clear();
    scene.gradients.clear();
    scene.art = None;
    scene.lights.clear();
    scene.backdrop = build_backdrop(project);
    scene.shadow_bounds = rig_shadow_bounds(
        scene.backdrop.enc_w,
        scene.backdrop.enc_d,
        scene.backdrop.enc_h,
    );
    let flags = crate::layers::effective_flags(project);
    scene.lights = preview_lights(project, &flags);
    build_enclosure(scene, project);
    let extra_tris: usize = project
        .parts
        .iter()
        .filter(|p| !flags.hidden_parts.contains(&p.id))
        .filter_map(|p| {
            let def = components::component_def(&p.component)?;
            Some(def.meshes.iter().map(|m| components::load_mesh(m.file).len()).sum::<usize>())
        })
        .sum();
    if extra_tris > 0 {
        scene.tris.reserve(extra_tris);
    }
    let top = project.enclosure.h;
    for p in &project.parts {
        if flags.hidden_parts.contains(&p.id) {
            continue;
        }
        let start = scene.tris.len();
        let is_component = !p.component.is_empty() && components::component_def(&p.component).is_some();
        if is_component {
            build_component(scene, p, top);
        } else {
            match p.kind {
                PartKind::Knob => build_knob(scene, p, top),
                PartKind::Toggle => build_toggle(scene, p, top),
                PartKind::Led => build_led(scene, p, top),
                PartKind::Footswitch => build_footswitch(scene, p, top),
                PartKind::Jack => build_jack(scene, p, project),
                // Asset symbols are drawn by the interface overlay in the preview and
                // baked into the plates by Cycles. Slider components always take the
                // CAD component path above.
                PartKind::Asset | PartKind::Slider => {}
            }
        }
        if matches!(p.kind, PartKind::Knob | PartKind::Slider) {
            build_part_scale(scene, p, top);
        }
        // Built-in toggles and jacks resize through `scale` the same way the
        // Fast view does; component models scale inside `build_component`.
        if !is_component {
            let s = components::part_scale(p);
            if (s - 1.0).abs() > 1e-6 && matches!(p.kind, PartKind::Toggle | PartKind::Jack) {
                let pivot = if p.kind == PartKind::Jack {
                    let (cx, cz, _) = crate::model::jack_placement(p, &project.enclosure);
                    [cx, project.enclosure.h * 0.55, cz]
                } else {
                    [p.x, top, p.z]
                };
                scale_tris(&mut scene.tris[start..], pivot, s);
            }
        }
        let rotation = p.rotation.to_radians();
        if rotation.abs() > 1e-6 {
            if p.kind == PartKind::Jack {
                let (cx, cz, wall) = crate::model::jack_placement(p, &project.enclosure);
                let pivot = [cx, project.enclosure.h * 0.55, cz];
                rotate_tris_axis(&mut scene.tris[start..], pivot, wall.normal(), -rotation);
            } else {
                rotate_tris_y(&mut scene.tris[start..], p.x, p.z, rotation);
            }
        }
    }
}

// ----------------------------------------------------------------------------- camera

#[derive(Clone, PartialEq)]
pub struct PreviewCam {
    pub top: bool,
    /// Orthographic 3D camera (same angled direction as the perspective view).
    pub ortho: bool,
    /// Half extents of the orthographic 3D view at the target plane, in mm.
    pub ortho_half_w: f32,
    pub ortho_half_h: f32,
    pub ppm: f32,
    pub origin: [f32; 3],
    pub right: [f32; 3],
    pub up: [f32; 3],
    pub fwd: [f32; 3],
    pub tan_h: f32,
    pub tan_w: f32,
}

impl PreviewCam {
    /// Projects a world point (mm) to normalized view coordinates (0..1, y down) + depth.
    pub fn project(&self, p: [f32; 3]) -> Option<(f32, f32, f32)> {
        if self.top {
            let u = 0.5 + p[0] * self.ppm / 1024.0;
            let v = 0.5 + p[2] * self.ppm / 750.0;
            Some((u, v, 1000.0 - p[1]))
        } else {
            let rel = sub(p, self.origin);
            let cz = dot(rel, self.fwd);
            if cz <= 1.0 {
                return None;
            }
            let cx = dot(rel, self.right);
            let cy = dot(rel, self.up);
            if self.ortho {
                Some((
                    0.5 + 0.5 * cx / self.ortho_half_w,
                    0.5 - 0.5 * cy / self.ortho_half_h,
                    cz,
                ))
            } else {
                Some((
                    0.5 + 0.5 * (cx / cz) / self.tan_w,
                    0.5 - 0.5 * (cy / cz) / self.tan_h,
                    cz,
                ))
            }
        }
    }

    /// Scale of one millimetre as a fraction of the preview image width.
    pub fn rel_scale(&self, depth: f32) -> f32 {
        if self.top {
            self.ppm / 1024.0
        } else if self.ortho {
            0.5 / self.ortho_half_w
        } else {
            0.5 / (self.tan_w * depth)
        }
    }

    pub fn cam_pos(&self) -> [f32; 3] {
        if self.top {
            [0.0, 1000.0, 0.0]
        } else {
            self.origin
        }
    }
}

/// The default 3/4 preview direction, as orbit angles in degrees.
pub fn default_orbit() -> (f32, f32) {
    // Reference angle: front-elevated view (from the footswitch side), high enough
    // that the top face reads like a layout while the hardware still shows its 3D height.
    (0.0, 72.0)
}
/// Lowest and highest camera elevation for the 3D preview, in degrees.
/// The poles (±90°) are the exact top and bottom views.
pub const ORBIT_PITCH_MIN: f32 = -90.0;
pub const ORBIT_PITCH_MAX: f32 = 90.0;
/// Sanitizes orbit angles so a bad value can never poison the camera.
pub fn sanitize_orbit(yaw: f32, pitch: f32) -> (f32, f32) {
    let (default_yaw, default_pitch) = default_orbit();
    let yaw = if yaw.is_finite() { yaw } else { default_yaw };
    let pitch = if pitch.is_finite() {
        pitch.clamp(ORBIT_PITCH_MIN, ORBIT_PITCH_MAX)
    } else {
        default_pitch
    };
    (yaw, pitch)
}
pub fn make_cam(project: &Project, view_3d: bool) -> PreviewCam {
    let (yaw, pitch) = default_orbit();
    // Orthographic projection is the default for the 3D view.
    make_cam_orbit_ex(project, view_3d, yaw, pitch, true)
}
/// Builds the preview camera. In the 3D view `yaw_deg` turns around the
/// enclosure and `pitch_deg` raises the camera above the panel; the top view
/// ignores both.
pub fn make_cam_orbit(project: &Project, view_3d: bool, yaw_deg: f32, pitch_deg: f32) -> PreviewCam {
    make_cam_orbit_ex(project, view_3d, yaw_deg, pitch_deg, false)
}
/// Like `make_cam_orbit`, with an optional orthographic projection for the 3D
/// view. The orthographic camera shares the perspective camera's direction,
/// target and framing extent at the target plane, so toggling projection keeps
/// the pedal in the same place on screen.
pub fn make_cam_orbit_ex(
    project: &Project,
    view_3d: bool,
    yaw_deg: f32,
    pitch_deg: f32,
    orthographic: bool,
) -> PreviewCam {
    let enc = &project.enclosure;
    let ppm = px_per_mm(enc.w, enc.d);
    if !view_3d {
        PreviewCam {
            top: true,
            ortho: false,
            ortho_half_w: 0.0,
            ortho_half_h: 0.0,
            ppm,
            origin: [0.0, 1000.0, 0.0],
            right: [1.0, 0.0, 0.0],
            up: [0.0, 0.0, -1.0],
            fwd: [0.0, -1.0, 0.0],
            tan_h: 1.0,
            tan_w: 1.0,
        }
    } else {
        let radius = 0.5 * (enc.w * enc.w + enc.d * enc.d + enc.h * enc.h).sqrt();
        let dist = radius / 15.0_f32.to_radians().sin() * 1.08 + 26.0;
        let (yaw, pitch) = sanitize_orbit(yaw_deg, pitch_deg);
        let yaw_rad = yaw.to_radians();
        let pitch_rad = pitch.to_radians();
        let dir = [
            pitch_rad.cos() * yaw_rad.sin(),
            pitch_rad.sin(),
            pitch_rad.cos() * yaw_rad.cos(),
        ];
        let target = [0.0, enc.h * 0.36, 0.0];
        let origin = add(target, scale(dir, dist));
        let fwd = norm(sub(target, origin));
        // Right follows yaw directly, so the basis stays finite at the exact
        // top and bottom poles where `cross(fwd, up)` would collapse.
        let right = [yaw_rad.cos(), 0.0, -yaw_rad.sin()];
        let up = cross(right, fwd);
        let tan_h = 15.0_f32.to_radians().tan();
        let tan_w = tan_h * (1024.0 / 750.0);
        PreviewCam {
            top: false,
            ortho: orthographic,
            ortho_half_w: dist * tan_w,
            ortho_half_h: dist * tan_h,
            ppm,
            origin,
            right,
            up,
            fwd,
            tan_h,
            tan_w,
        }
    }
}

// ----------------------------------------------------------------------------- shading

/// Small scenes fit in cache and benefit from front-to-back depth sorting;
/// dense CAD meshes stream faster in scene order with tie-break depth tests.
const DEPTH_SORT_MAX_TRIS: usize = 16_384;

const KEY_DIR: [f32; 3] = [0.5, 0.82, 0.42];
const KEY_COL: [f32; 3] = [1.0, 0.96, 0.88];
const FILL_DIR: [f32; 3] = [-0.72, 0.42, 0.5];
const FILL_COL: [f32; 3] = [0.75, 0.85, 1.0];
const RIM_DIR: [f32; 3] = [0.15, 0.55, -0.82];
const RIM_COL: [f32; 3] = [1.0, 0.97, 0.92];

/// Precomputed ray-box slab data for a fixed light direction.
#[derive(Clone, Copy)]
struct BoxRayDir {
    inv: [f32; 3],
    parallel: [bool; 3],
    /// All three direction components are non-zero, so the slab path needs no
    /// parallel-axis checks.
    simple: bool,
}

impl BoxRayDir {
    fn new(dir: [f32; 3]) -> Self {
        let mut inv = [0.0f32; 3];
        let mut parallel = [false; 3];
        for axis in 0..3 {
            parallel[axis] = dir[axis].abs() < 1e-8;
            inv[axis] = 1.0 / dir[axis];
        }
        BoxRayDir {
            inv,
            parallel,
            simple: !(parallel[0] || parallel[1] || parallel[2]),
        }
    }
}

/// One fixed studio rig light with its unit direction and precomputed floor
/// shadow-tap basis.
#[derive(Clone, Copy)]
struct RigLight {
    dir: [f32; 3],
    col: [f32; 3],
    intensity: f32,
    offsets: [[f32; 3]; 4],
    ray: BoxRayDir,
}

impl RigLight {
    fn new(dir_raw: [f32; 3], col: [f32; 3], intensity: f32) -> Self {
        let dir = norm(dir_raw);
        let (tu, tv) = floor_tangents(dir);
        let offsets = floor_offsets(tu, tv);
        RigLight {
            dir,
            col,
            intensity,
            offsets,
            ray: BoxRayDir::new(dir),
        }
    }
}

/// Tangent basis used by the soft floor shadow taps.
fn floor_tangents(light_dir: [f32; 3]) -> ([f32; 3], [f32; 3]) {
    let ref_up = if light_dir[1].abs() < 0.95 {
        [0.0, 1.0, 0.0]
    } else {
        [1.0, 0.0, 0.0]
    };
    let tu = norm(cross(light_dir, ref_up));
    let tv = cross(light_dir, tu);
    (tu, tv)
}

/// The four offset tap origins around `p` for the soft floor shadow.
fn floor_offsets(tu: [f32; 3], tv: [f32; 3]) -> [[f32; 3]; 4] {
    let radius = 5.0_f32;
    let taps = [(1.0_f32, 0.0_f32), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)];
    let mut offsets = [[0.0f32; 3]; 4];
    for (i, (su, sv)) in taps.into_iter().enumerate() {
        offsets[i] = add(scale(tu, radius * su), scale(tv, radius * sv));
    }
    offsets
}

/// The fixed three-light studio rig, computed once.
fn rig_lights() -> &'static [RigLight; 3] {
    static RIG: OnceLock<[RigLight; 3]> = OnceLock::new();
    RIG.get_or_init(|| {
        [
            RigLight::new(KEY_DIR, KEY_COL, 2.2),
            RigLight::new(FILL_DIR, FILL_COL, 0.8),
            RigLight::new(RIM_DIR, RIM_COL, 1.0),
        ]
    })
}

/// Conservative floor-plane bounds `[min_x, max_x, min_z, max_z]` of a rig
/// light's cast shadow, widened for the five soft-shadow taps. Outside these
/// bounds every tap misses the enclosure box, so the shadow rays are skipped.
fn rig_shadow_bounds(enc_w: f32, enc_d: f32, enc_h: f32) -> [[f32; 4]; 3] {
    const TAP_MARGIN: f32 = 8.0;
    let hw = enc_w * 0.5;
    let hd = enc_d * 0.5;
    let mut out = [[0.0f32; 4]; 3];
    for (i, light) in rig_lights().iter().enumerate() {
        let d = light.dir;
        if d[1] <= 1e-6 {
            out[i] = [f32::INFINITY, f32::NEG_INFINITY, f32::INFINITY, f32::NEG_INFINITY];
            continue;
        }
        let rx = d[0] / d[1];
        let rz = d[2] / d[1];
        let y_lo = -TAP_MARGIN;
        let y_hi = enc_h + TAP_MARGIN;
        let (shift_min_x, shift_max_x) = if rx >= 0.0 {
            (rx * y_lo, rx * y_hi)
        } else {
            (rx * y_hi, rx * y_lo)
        };
        let (shift_min_z, shift_max_z) = if rz >= 0.0 {
            (rz * y_lo, rz * y_hi)
        } else {
            (rz * y_hi, rz * y_lo)
        };
        out[i] = [
            -hw - TAP_MARGIN - shift_max_x,
            hw + TAP_MARGIN - shift_min_x,
            -hd - TAP_MARGIN - shift_max_z,
            hd + TAP_MARGIN - shift_min_z,
        ];
    }
    out
}

fn env_color(r: [f32; 3], key_dir: [f32; 3]) -> [f32; 3] {
    let t = r[1].clamp(-1.0, 1.0);
    let zenith = [0.55, 0.6, 0.72];
    let horizon = [0.28, 0.3, 0.36];
    let ground = [0.05, 0.05, 0.06];
    let mut c = if t >= 0.0 {
        mix3(horizon, zenith, t.powf(0.6))
    } else {
        mix3(horizon, ground, (-t).powf(0.5))
    };
    let k = dot(r, key_dir).max(0.0);
    let glint = if k > 0.0 {
        k.powf(40.0) * 3.0 + k.powf(8.0) * 0.5
    } else {
        0.0
    };
    c[0] += glint * 0.9;
    c[1] += glint * 0.86;
    c[2] += glint * 0.78;
    c
}

/// Unit direction from `pos` toward a scene light and its attenuation.
/// Mirrors the Cycles scale (100 mm = 1 Blender unit) and light kind shaping.
fn scene_light_at(light: &PreviewLight, pos: [f32; 3]) -> Option<([f32; 3], f32)> {
    if light.kind == LightKind::Sun {
        return Some((scale(light.dir, -1.0), light.power * 0.3));
    }
    let dvec = sub(light.pos, pos);
    let dist = len(dvec);
    if dist < 1e-3 {
        return None;
    }
    let to_l = scale(dvec, 1.0 / dist);
    let dbu = (dist / 100.0).max(0.04);
    let mut a = 0.22 * light.power / (4.0 * std::f32::consts::PI * dbu * dbu);
    let from_light = scale(to_l, -1.0);
    match light.kind {
        LightKind::Point => {}
        LightKind::Spot => {
            let cos_a = dot(light.dir, from_light);
            let t = ((cos_a - light.spot_cos)
                / (light.spot_inner_cos - light.spot_cos).max(1e-5))
                .clamp(0.0, 1.0);
            a *= t * t * (3.0 - 2.0 * t);
        }
        LightKind::Area => {
            let facing = dot(light.dir, from_light).clamp(0.0, 1.0);
            a *= facing.sqrt();
        }
        LightKind::Sun => unreachable!(),
    }
    if a <= 0.0 {
        None
    } else {
        Some((to_l, a))
    }
}

/// Per-material constants hoisted out of the per-pixel shader.
#[derive(Clone, Copy)]
struct PreparedMat {
    base: [f32; 3],
    metallic: f32,
    rough: f32,
    emissive: Option<([f32; 3], f32)>,
    gradient: Option<MatGradient>,
    has_art: bool,
    /// Base colour / metallic are constant, so reflection terms can be baked.
    constant: bool,
    f0: [f32; 3],
    diff_col: [f32; 3],
    shin: f32,
    spec_norm: f32,
    env_k: f32,
    emissive_static: Option<[f32; 3]>,
}

impl PreparedMat {
    fn new(m: &Mat, has_art: bool) -> Self {
        let constant = m.gradient.is_none() && !has_art;
        let base_col = m.base;
        let metallic = m.metallic;
        let f0 = mix3([0.04, 0.04, 0.04], base_col, metallic);
        let diff_col = scale(base_col, 1.0 - metallic);
        let shin = (2.0 / (m.rough * m.rough + 0.002)).min(500.0);
        let spec_norm = (shin + 8.0) / 40.0;
        let env_k = 1.0 - 0.7 * m.rough;
        let emissive_static = if constant {
            m.emissive.map(|(ec, ei)| {
                let mut out = [ec[0] * ei, ec[1] * ei, ec[2] * ei];
                out[0] += base_col[0] * 0.15;
                out[1] += base_col[1] * 0.15;
                out[2] += base_col[2] * 0.15;
                out
            })
        } else {
            None
        };
        PreparedMat {
            base: m.base,
            metallic: m.metallic,
            rough: m.rough,
            emissive: m.emissive,
            gradient: m.gradient,
            has_art,
            constant,
            f0,
            diff_col,
            shin,
            spec_norm,
            env_k,
            emissive_static,
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn shade_prepared(
    scene: &Scene,
    pm: &PreparedMat,
    rig: &[RigLight; 3],
    pos: [f32; 3],
    n_in: [f32; 3],
    cam_pos: [f32; 3],
    uv: [f32; 2],
) -> [f32; 3] {
    let mut n = norm(n_in);
    let v = norm(sub(cam_pos, pos));
    if dot(n, v) < 0.0 {
        n = scale(n, -1.0);
    }
    let (f0, diff_col, shin, spec_norm, env_k) = if pm.constant {
        if let Some(out) = pm.emissive_static {
            return out;
        }
        (pm.f0, pm.diff_col, pm.shin, pm.spec_norm, pm.env_k)
    } else {
        // A paint gradient replaces the flat base colour at this surface point.
        let gradient_linear = pm.gradient.map(|g| {
            srgb_to_linear(scene.gradients[g.index as usize].sample_object(&g.frame, pos))
        });
        // Artwork replaces the base colour where its pixels are opaque and softens
        // metallic response so printed ink reads as paint rather than bare metal.
        let mut base_col = gradient_linear.unwrap_or(pm.base);
        let mut metallic = pm.metallic;
        if pm.has_art {
            if let Some(layer) = &scene.art {
                if let Some((rgb, alpha)) = layer.sample(uv) {
                    let a = alpha.clamp(0.0, 1.0);
                    base_col = mix3(base_col, rgb, a);
                    metallic *= 1.0 - a * 0.85;
                }
            }
        }
        if let Some((ec, ei)) = pm.emissive {
            let e = gradient_linear.unwrap_or(ec);
            let mut out = [e[0] * ei, e[1] * ei, e[2] * ei];
            out[0] += base_col[0] * 0.15;
            out[1] += base_col[1] * 0.15;
            out[2] += base_col[2] * 0.15;
            return out;
        }
        let f0 = mix3([0.04, 0.04, 0.04], base_col, metallic);
        let diff_col = scale(base_col, 1.0 - metallic);
        let shin = (2.0 / (pm.rough * pm.rough + 0.002)).min(500.0);
        let spec_norm = (shin + 8.0) / 40.0;
        let env_k = 1.0 - 0.7 * pm.rough;
        (f0, diff_col, shin, spec_norm, env_k)
    };
    let ndv = dot(n, v).clamp(0.0, 1.0);
    let fres_pow = (1.0 - ndv).powi(5);
    let fresnel = [
        f0[0] + (1.0 - f0[0]) * fres_pow,
        f0[1] + (1.0 - f0[1]) * fres_pow,
        f0[2] + (1.0 - f0[2]) * fres_pow,
    ];
    let amb = 0.35 * (0.5 + 0.5 * n[1].max(0.0));
    let mut col = [
        diff_col[0] * amb * 0.85,
        diff_col[1] * amb * 0.9,
        diff_col[2] * amb * 1.0,
    ];
    for light in rig {
        let (ld, lc, li) = (light.dir, light.col, light.intensity);
        let nl = dot(n, ld).max(0.0);
        if nl > 0.0 {
            col[0] += diff_col[0] * lc[0] * li * nl;
            col[1] += diff_col[1] * lc[1] * li * nl;
            col[2] += diff_col[2] * lc[2] * li * nl;
            let h = norm(add(ld, v));
            let ndh = dot(n, h).max(0.0);
            let s = ndh.powf(shin) * spec_norm;
            if s > 1e-4 {
                let k = li * nl * s * 0.35;
                col[0] += fresnel[0] * lc[0] * k;
                col[1] += fresnel[1] * lc[1] * k;
                col[2] += fresnel[2] * lc[2] * k;
            }
        }
    }
    // Scene light objects (Blender-style Point / Sun / Spot / Area), additive
    // to the fixed studio rig above. Without lights this loop is a no-op.
    for light in &scene.lights {
        let lc = light.color;
        let Some((to_light, atten)) = scene_light_at(light, pos) else {
            continue;
        };
        if atten <= 0.0 {
            continue;
        }
        let nl = dot(n, to_light).max(0.0);
        if nl > 0.0 {
            col[0] += diff_col[0] * lc[0] * atten * nl;
            col[1] += diff_col[1] * lc[1] * atten * nl;
            col[2] += diff_col[2] * lc[2] * atten * nl;
            let h = norm(add(to_light, v));
            let ndh = dot(n, h).max(0.0);
            let s = ndh.powf(shin) * spec_norm;
            if s > 1e-4 {
                let k = atten * nl * s * 0.35;
                col[0] += fresnel[0] * lc[0] * k;
                col[1] += fresnel[1] * lc[1] * k;
                col[2] += fresnel[2] * lc[2] * k;
            }
        }
    }
    // environment reflection (what makes metal read as metal in preview)
    let r = sub(scale(n, 2.0 * ndv), v);
    let e = env_color(r, rig[0].dir);
    let w = env_k * (0.55 + 0.45 * ndv);
    col[0] += e[0] * fresnel[0] * w;
    col[1] += e[1] * fresnel[1] * w;
    col[2] += e[2] * fresnel[2] * w;
    col
}

/// Reference tone-map used to derive the exact byte thresholds below.
fn tonemap_reference(a: f32) -> u8 {
    let g = a.clamp(0.0, 1.0).powf(1.0 / 2.2);
    (g * 255.0 + 0.5) as u8
}

/// Byte-boundary thresholds for the monotonic tone-map curve: output byte `k`
/// is reached at the smallest f32 `a` for which `tonemap_reference(a) >= k`.
/// Looking the byte up with 8 comparisons removes the per-channel `powf`.
fn tonemap_thresholds() -> &'static [f32; 256] {
    static THRESHOLDS: OnceLock<[f32; 256]> = OnceLock::new();
    THRESHOLDS.get_or_init(|| {
        let mut table = [0.0f32; 256];
        for k in 1..=255usize {
            let mut lo = 0u32;
            let mut hi = 1.0f32.to_bits();
            while lo < hi {
                let mid = lo + (hi - lo) / 2;
                let value = f32::from_bits(mid);
                if tonemap_reference(value.clamp(0.0, 1.0)) >= k as u8 {
                    hi = mid;
                } else {
                    lo = mid + 1;
                }
            }
            table[k] = f32::from_bits(lo);
        }
        table
    })
}

#[inline]
fn tonemap_from_a(a: f32) -> u8 {
    let a = a.clamp(0.0, 1.0);
    let thresholds = tonemap_thresholds();
    let mut lo = 0usize;
    let mut hi = 256usize;
    while lo + 1 < hi {
        let mid = (lo + hi) / 2;
        if a >= thresholds[mid] {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    lo as u8
}

#[inline]
fn tonemap(c: f32) -> u8 {
    let x = (c * 1.15).max(0.0);
    let a = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    tonemap_from_a(a)
}

#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let span = edge1 - edge0;
    if span.abs() < 1e-9 {
        return if x >= edge1 { 1.0 } else { 0.0 };
    }
    let t = ((x - edge0) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn srgb_to_byte(c: f32) -> u8 {
    (c.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

/// Paint colour (sRGB 0..1) at normalized frame coordinates (u right, v down).
fn paint_at(b: &Backdrop, u: f32, v: f32) -> [f32; 3] {
    match &b.gradient {
        Some(g) => g.sample(u, v),
        None => b.color,
    }
}

/// Background colour (sRGB 0..1) for a pixel, before any floor shading.
fn background_srgb(b: &Backdrop, x: usize, y: usize, w: usize, h: usize) -> [f32; 3] {
    let u = (x as f32 + 0.5) / w as f32;
    let v = (y as f32 + 0.5) / h as f32;
    let fallback = paint_at(b, u, v);
    if let Some(tex) = &b.image {
        let uv = art::image_uv(
            u,
            v,
            w as f32,
            h as f32,
            tex.width as f32,
            tex.height as f32,
            b.image_fit,
            b.image_rotation,
        );
        let eps = 1e-4;
        if (-eps..=1.0 + eps).contains(&uv[0]) && (-eps..=1.0 + eps).contains(&uv[1]) {
            let (img, alpha) = bilinear_sample(tex, uv[0], uv[1]);
            let a = alpha.clamp(0.0, 1.0);
            return [
                fallback[0] + (img[0] - fallback[0]) * a,
                fallback[1] + (img[1] - fallback[1]) * a,
                fallback[2] + (img[2] - fallback[2]) * a,
            ];
        }
    }
    fallback
}

/// Builds a world-space camera ray for pixel centre (u, v) in 0..1.
/// Returns (origin, unit direction).
#[inline]
fn pixel_ray(cam: &PreviewCam, u: f32, v: f32) -> ([f32; 3], [f32; 3]) {
    let nx = 2.0 * u - 1.0;
    let ny = 1.0 - 2.0 * v;
    if cam.ortho {
        let origin = add(
            cam.origin,
            add(
                scale(cam.right, nx * cam.ortho_half_w),
                scale(cam.up, ny * cam.ortho_half_h),
            ),
        );
        (origin, cam.fwd)
    } else {
        let dir = norm(add(
            cam.fwd,
            add(
                scale(cam.right, nx * cam.tan_w),
                scale(cam.up, ny * cam.tan_h),
            ),
        ));
        (cam.origin, dir)
    }
}

#[inline]
fn ray_slab(
    o: f32,
    inv: f32,
    min: f32,
    max: f32,
    tmin: &mut f32,
    tmax: &mut f32,
) -> bool {
    let mut t1 = (min - o) * inv;
    let mut t2 = (max - o) * inv;
    if t1 > t2 {
        std::mem::swap(&mut t1, &mut t2);
    }
    if t1 > *tmin {
        *tmin = t1;
    }
    if t2 < *tmax {
        *tmax = t2;
    }
    !(*tmin > *tmax)
}

#[inline]
fn ray_hits_box_dir(o: [f32; 3], ray: &BoxRayDir, min: [f32; 3], max: [f32; 3]) -> bool {
    let mut tmin = 0.0_f32;
    let mut tmax = f32::INFINITY;
    if ray.simple {
        for axis in 0..3 {
            if !ray_slab(o[axis], ray.inv[axis], min[axis], max[axis], &mut tmin, &mut tmax) {
                return false;
            }
        }
        return tmax > 0.0 && tmin <= tmax;
    }
    for axis in 0..3 {
        if ray.parallel[axis] {
            if o[axis] < min[axis] || o[axis] > max[axis] {
                return false;
            }
        } else if !ray_slab(o[axis], ray.inv[axis], min[axis], max[axis], &mut tmin, &mut tmax) {
            return false;
        }
    }
    tmax > 0.0 && tmin <= tmax
}

/// Soft cast-shadow visibility (0..1) for a floor point toward a light whose
/// shadow-tap basis and slab inverses are already prepared.
#[inline]
fn floor_visibility_pre(
    light_dir: [f32; 3],
    offsets: &[[f32; 3]; 4],
    ray: &BoxRayDir,
    p: [f32; 3],
    bmin: [f32; 3],
    bmax: [f32; 3],
    shadow: f32,
) -> f32 {
    if shadow <= 0.0 || light_dir[1] <= 0.0 {
        return 1.0;
    }
    let mut hits = 0u32;
    if ray_hits_box_dir(p, ray, bmin, bmax) {
        hits += 1;
    }
    for offset in offsets {
        let o = add(p, *offset);
        if ray_hits_box_dir(o, ray, bmin, bmax) {
            hits += 1;
        }
    }
    let occlusion = hits as f32 / 5.0;
    1.0 - shadow * (1.0 - occlusion)
}

/// Soft cast-shadow visibility for a per-pixel (position-dependent) scene light.
#[inline]
fn floor_visibility_dynamic(
    light_dir: [f32; 3],
    p: [f32; 3],
    bmin: [f32; 3],
    bmax: [f32; 3],
    shadow: f32,
) -> f32 {
    if shadow <= 0.0 || light_dir[1] <= 0.0 {
        return 1.0;
    }
    let (tu, tv) = floor_tangents(light_dir);
    let offsets = floor_offsets(tu, tv);
    let ray = BoxRayDir::new(light_dir);
    floor_visibility_pre(light_dir, &offsets, &ray, p, bmin, bmax, shadow)
}

/// Linear-lit studio floor colour at a world-space point on the plane y = 0.
fn shade_floor(scene: &Scene, p: [f32; 3]) -> [f32; 3] {
    let b = &scene.backdrop;
    let hw = b.enc_w * 0.5;
    let hd = b.enc_d * 0.5;
    let max_dim = b.enc_w.max(b.enc_d);
    let face_u = if max_dim > 1e-4 {
        0.5 + p[0] / (2.0 * max_dim)
    } else {
        0.5
    };
    let face_v = if max_dim > 1e-4 {
        0.5 + p[2] / (2.0 * max_dim)
    } else {
        0.5
    };
    let mut base = srgb_to_linear(paint_at(b, face_u, face_v));
    if let Some(tex) = &b.image {
        if max_dim > 1e-4 {
            let uv = art::image_uv(
                face_u,
                face_v,
                2.0 * max_dim,
                2.0 * max_dim,
                tex.width as f32,
                tex.height as f32,
                b.image_fit,
                b.image_rotation,
            );
            let eps = 1e-4;
            if (-eps..=1.0 + eps).contains(&uv[0]) && (-eps..=1.0 + eps).contains(&uv[1]) {
                let (img, alpha) = bilinear_sample(tex, uv[0], uv[1]);
                let img = srgb_to_linear(img);
                let a = alpha.clamp(0.0, 1.0);
                base = [
                    base[0] + (img[0] - base[0]) * a,
                    base[1] + (img[1] - base[1]) * a,
                    base[2] + (img[2] - base[2]) * a,
                ];
            }
        }
    }
    let bmin = [-hw, 0.0, -hd];
    let bmax = [hw, b.enc_h, hd];

    // Hemisphere ambient + contact AO around the enclosure footprint.
    let mut amb = 0.35 * (0.5 + 0.5 * 1.0);
    let dx = (p[0].abs() - hw).max(0.0);
    let dz = (p[2].abs() - hd).max(0.0);
    let d_out = (dx * dx + dz * dz).sqrt();
    let contact = smoothstep(0.0, 18.0, d_out);
    amb *= 0.35 + 0.65 * contact;
    let mut col = [base[0] * amb, base[1] * amb, base[2] * amb];

    // Fixed studio rig (same constants and intensities as `shade`).
    for (i, light) in rig_lights().iter().enumerate() {
        let (ld, lc, li) = (light.dir, light.col, light.intensity);
        let nl = ld[1].max(0.0);
        if nl <= 0.0 {
            continue;
        }
        let bounds = &scene.shadow_bounds[i];
        let in_shadow_region = b.shadow > 0.0
            && p[0] >= bounds[0]
            && p[0] <= bounds[1]
            && p[2] >= bounds[2]
            && p[2] <= bounds[3];
        // Outside the shadow bounds no tap hits the enclosure, so the
        // occlusion term is zero and visibility is exactly `1 - shadow`.
        let vis = if in_shadow_region {
            floor_visibility_pre(ld, &light.offsets, &light.ray, p, bmin, bmax, b.shadow)
        } else {
            1.0 - b.shadow
        };
        let k = li * nl * vis;
        col[0] += base[0] * lc[0] * k;
        col[1] += base[1] * lc[1] * k;
        col[2] += base[2] * lc[2] * k;
    }

    // Scene lights, reusing the same kind/attenuation shaping as `shade`.
    for light in &scene.lights {
        let Some((to_light, atten)) = scene_light_at(light, p) else {
            continue;
        };
        if atten <= 0.0 {
            continue;
        }
        let nl = to_light[1].max(0.0);
        if nl <= 0.0 {
            continue;
        }
        let vis = floor_visibility_dynamic(to_light, p, bmin, bmax, b.shadow);
        let k = atten * nl * vis;
        col[0] += base[0] * light.color[0] * k;
        col[1] += base[1] * light.color[1] * k;
        col[2] += base[2] * light.color[2] * k;
    }
    col
}

/// Shaded floor pixel to blend over the backdrop, or `None` if the ray misses
/// the floor or lands outside the radial studio pool.
#[inline]
fn floor_pixel(scene: &Scene, cam: &PreviewCam, u: f32, v: f32) -> Option<([f32; 3], f32)> {
    if cam.top || !scene.backdrop.floor || !scene.backdrop.visible {
        return None;
    }
    let max_dim = scene.backdrop.enc_w.max(scene.backdrop.enc_d);
    if max_dim <= 1e-4 {
        return None;
    }
    let (origin, dir) = pixel_ray(cam, u, v);
    if dir[1] >= -1e-6 {
        return None;
    }
    let t = -origin[1] / dir[1];
    if t <= 0.0 {
        return None;
    }
    let p = add(origin, scale(dir, t));
    let r = (p[0] * p[0] + p[2] * p[2]).sqrt();
    let r_in = 0.55 * max_dim;
    let r_out = 1.0 * max_dim;
    if r >= r_out {
        return None;
    }
    let alpha = 1.0 - smoothstep(r_in, r_out, r);
    if alpha <= 0.0 {
        return None;
    }
    let lin = shade_floor(scene, [p[0], 0.0, p[2]]);
    let srgb = [
        tonemap(lin[0]) as f32 / 255.0,
        tonemap(lin[1]) as f32 / 255.0,
        tonemap(lin[2]) as f32 / 255.0,
    ];
    Some((srgb, alpha))
}

// ----------------------------------------------------------------------------- rasterizer

pub fn render(project: &Project, w: usize, h: usize, view_3d: bool) -> (Vec<u8>, PreviewCam) {
    let (rgba, cam, _depth) = render_ex(project, w, h, view_3d);
    (rgba, cam)
}

/// Like `render`, but also returns the per-pixel depth buffer (mm along the
/// view, +∞ where nothing was drawn) so the UI can hide labels that sit behind
/// geometry in the 3/4 preview.
pub fn render_ex(project: &Project, w: usize, h: usize, view_3d: bool) -> (Vec<u8>, PreviewCam, Vec<f32>) {
    let cam = make_cam(project, view_3d);
    render_with_cam(project, w, h, cam)
}
/// Like `render_ex`, with an explicit orbit (degrees) and projection for the 3D preview.
pub fn render_ex_orbit(
    project: &Project,
    w: usize,
    h: usize,
    view_3d: bool,
    yaw_deg: f32,
    pitch_deg: f32,
    orthographic: bool,
) -> (Vec<u8>, PreviewCam, Vec<f32>) {
    let cam = make_cam_orbit_ex(project, view_3d, yaw_deg, pitch_deg, orthographic);
    render_with_cam(project, w, h, cam)
}
/// Screen-space triangle prepared for the scan-conversion pass.
#[derive(Clone, Copy)]
struct ProjTri {
    /// Index into `Scene::tris`.
    tri: u32,
    sx: [f32; 3],
    sy: [f32; 3],
    /// Depth values interpolated with the barycentric weights (mm or 1/d).
    iz: [f32; 3],
    inv_area: f32,
    minx: usize,
    maxx: usize,
    miny: usize,
    maxy: usize,
}

/// Conservative horizontal pixel span of a triangle on scanline `fy`.
/// `edge` holds affine barycentric planes `[c, kx, ky]` in f64; it is used
/// only for clipping, while the exact f32 barycentrics are evaluated per
/// pixel so the result matches the reference rasterizer bit for bit.
#[inline]
fn row_span(edge: &[[f64; 3]; 3], minx: usize, maxx: usize, fy: f64) -> Option<(usize, usize)> {
    const EPS: f64 = 1e-4;
    let mut lo = minx as f64;
    let mut hi = maxx as f64;
    for e in edge {
        // w = c + kx * fx >= -EPS
        let rhs = -EPS - (e[0] + e[2] * fy);
        let kx = e[1];
        if kx.abs() < 1e-9 {
            if rhs > 0.0 {
                return None;
            }
        } else {
            let bound = rhs / kx;
            if kx > 0.0 {
                if bound > lo {
                    lo = bound;
                }
            } else if bound < hi {
                hi = bound;
            }
        }
    }
    if lo > hi {
        return None;
    }
    // Convert the fx interval to pixel indices and widen by one pixel on each
    // side so f32 rounding can never drop a pixel the reference would accept.
    let lo_px = ((lo - 0.5).floor() - 1.0).max(minx as f64) as usize;
    let hi_px = ((hi - 0.5).ceil() + 1.0).min(maxx as f64) as usize;
    if lo_px > hi_px {
        None
    } else {
        Some((lo_px, hi_px))
    }
}

#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn raster_fragment(
    scene: &Scene,
    _prepared: &[PreparedMat],
    rig: &[RigLight; 3],
    cam_pos: [f32; 3],
    linear_depth: bool,
    tri: &Tri,
    pmat: &PreparedMat,
    iz: [f32; 3],
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    x2: f32,
    y2: f32,
    inv_area: f32,
    pxi: usize,
    row_off: usize,
    fy: f32,
    tie_key: u32,
    zbuf: &mut [f32],
    zkey: &mut [u32],
    fb: &mut [u8],
) {
    let fx = pxi as f32 + 0.5;
    let w0 = ((x1 - fx) * (y2 - fy) - (x2 - fx) * (y1 - fy)) * inv_area;
    let w1 = ((x2 - fx) * (y0 - fy) - (x0 - fx) * (y2 - fy)) * inv_area;
    let w2 = 1.0 - w0 - w1;
    if w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4 {
        return;
    }
    let (depth, bw) = if linear_depth {
        let depth = w0 * iz[0] + w1 * iz[1] + w2 * iz[2];
        if depth <= 0.0 {
            return;
        }
        (depth, [w0, w1, w2])
    } else {
        let invd = w0 * iz[0] + w1 * iz[1] + w2 * iz[2];
        if invd <= 0.0 {
            return;
        }
        let depth = 1.0 / invd;
        (depth, [w0 * iz[0] * depth, w1 * iz[1] * depth, w2 * iz[2] * depth])
    };
    let idx = row_off + pxi;
    // Match front-to-back stable depth-sort order for coincident depths: the
    // earlier sorted triangle (smaller sortable key, then earlier scene index)
    // keeps the pixel.
    if depth > zbuf[idx] {
        return;
    }
    if depth == zbuf[idx] && tie_key >= zkey[idx] {
        return;
    }
    zbuf[idx] = depth;
    zkey[idx] = tie_key;
    let pos = [
        bw[0] * tri.p[0][0] + bw[1] * tri.p[1][0] + bw[2] * tri.p[2][0],
        bw[0] * tri.p[0][1] + bw[1] * tri.p[1][1] + bw[2] * tri.p[2][1],
        bw[0] * tri.p[0][2] + bw[1] * tri.p[1][2] + bw[2] * tri.p[2][2],
    ];
    let n = [
        bw[0] * tri.n[0][0] + bw[1] * tri.n[1][0] + bw[2] * tri.n[2][0],
        bw[0] * tri.n[0][1] + bw[1] * tri.n[1][1] + bw[2] * tri.n[2][1],
        bw[0] * tri.n[0][2] + bw[1] * tri.n[1][2] + bw[2] * tri.n[2][2],
    ];
    let uv = if pmat.has_art {
        [
            bw[0] * tri.uv[0][0] + bw[1] * tri.uv[1][0] + bw[2] * tri.uv[2][0],
            bw[0] * tri.uv[0][1] + bw[1] * tri.uv[1][1] + bw[2] * tri.uv[2][1],
        ]
    } else {
        [0.0, 0.0]
    };
    let c = shade_prepared(scene, pmat, rig, pos, n, cam_pos, uv);
    let i = idx * 4;
    fb[i] = tonemap(c[0]);
    fb[i + 1] = tonemap(c[1]);
    fb[i + 2] = tonemap(c[2]);
    fb[i + 3] = 255;
}

#[allow(clippy::too_many_arguments)]
fn raster_rows(
    scene: &Scene,
    cam: &PreviewCam,
    scene_tris: &[Tri],
    proj: &[ProjTri],
    tri_list: &[u32],
    prepared: &[PreparedMat],
    rig: &[RigLight; 3],
    w: usize,
    h: usize,
    row_start: usize,
    row_end: usize,
    cam_pos: [f32; 3],
    linear_depth: bool,
    draw_background: bool,
    mut bg_cache: Option<&mut [u8]>,
    fb: &mut [u8],
    zbuf: &mut [f32],
    zkey: &mut [u32],
) {
    // Background: project-driven backdrop plus analytic studio floor. Drawn
    // before triangles so the pedal geometry naturally covers it.
    zbuf.fill(f32::INFINITY);
    if draw_background {
        // A uniform backdrop without a visible floor is a constant pixel fill.
        let solid = if !scene.backdrop.visible {
            Some([0u8, 0, 0, 0])
        } else if scene.backdrop.gradient.is_none()
            && scene.backdrop.image.is_none()
            && (cam.top || !scene.backdrop.floor)
        {
            let c = scene.backdrop.color;
            Some([srgb_to_byte(c[0]), srgb_to_byte(c[1]), srgb_to_byte(c[2]), 255])
        } else {
            None
        };
        if let Some(px) = solid {
            for r in 0..(row_end - row_start) {
                let start = r * w * 4;
                let end = start + w * 4;
                for chunk in fb[start..end].chunks_exact_mut(4) {
                    chunk.copy_from_slice(&px);
                }
                if let Some(cache) = bg_cache.as_deref_mut() {
                    cache[start..end].copy_from_slice(&fb[start..end]);
                }
            }
        } else {
            let wf = w.max(1) as f32;
            let hf = h.max(1) as f32;
            for r in 0..(row_end - row_start) {
                let y = row_start + r;
                let off = r * w * 4;
                for x in 0..w {
                    let i = off + x * 4;
                    if !scene.backdrop.visible {
                        fb[i] = 0;
                        fb[i + 1] = 0;
                        fb[i + 2] = 0;
                        fb[i + 3] = 0;
                        if let Some(cache) = bg_cache.as_deref_mut() {
                            cache[i] = 0;
                            cache[i + 1] = 0;
                            cache[i + 2] = 0;
                            cache[i + 3] = 0;
                        }
                        continue;
                    }
                    let mut bg = background_srgb(&scene.backdrop, x, y, w, h);
                    if let Some((floor, alpha)) =
                        floor_pixel(scene, cam, (x as f32 + 0.5) / wf, (y as f32 + 0.5) / hf)
                    {
                        bg[0] += (floor[0] - bg[0]) * alpha;
                        bg[1] += (floor[1] - bg[1]) * alpha;
                        bg[2] += (floor[2] - bg[2]) * alpha;
                    }
                    let px = [
                        srgb_to_byte(bg[0]),
                        srgb_to_byte(bg[1]),
                        srgb_to_byte(bg[2]),
                        255,
                    ];
                    fb[i] = px[0];
                    fb[i + 1] = px[1];
                    fb[i + 2] = px[2];
                    fb[i + 3] = px[3];
                    if let Some(cache) = bg_cache.as_deref_mut() {
                        cache[i] = px[0];
                        cache[i + 1] = px[1];
                        cache[i + 2] = px[2];
                        cache[i + 3] = px[3];
                    }
                }
            }
        }
    }

    for &pi in tri_list {
        let pt = &proj[pi as usize];
        if pt.maxy < row_start || pt.miny >= row_end {
            continue;
        }
        let tri = &scene_tris[pt.tri as usize];
        let pmat = &prepared[tri.mat as usize];
        let (x0, y0) = (pt.sx[0], pt.sy[0]);
        let (x1, y1) = (pt.sx[1], pt.sy[1]);
        let (x2, y2) = (pt.sx[2], pt.sy[2]);
        let iz = pt.iz;
        let inv_area = pt.inv_area;
        let key_f = if linear_depth {
            iz[0].min(iz[1]).min(iz[2])
        } else {
            -(iz[0].max(iz[1]).max(iz[2]))
        };
        let key_bits = key_f.to_bits();
        let tie_key = if key_bits & 0x8000_0000 != 0 {
            !key_bits
        } else {
            key_bits ^ 0x8000_0000
        };
        let y_lo = pt.miny.max(row_start);
        let y_hi = pt.maxy.min(row_end - 1);
        let span_w = pt.maxx - pt.minx + 1;
        let span_h = pt.maxy - pt.miny + 1;
        // Sub-pixel CAD triangles dominate dense component meshes; testing the
        // tiny box directly avoids the f64 edge-plane setup and row clipping.
        if span_w * span_h <= 4 {
            for py in y_lo..=y_hi {
                let fy = py as f32 + 0.5;
                let row_off = (py - row_start) * w;
                for pxi in pt.minx..=pt.maxx {
                    raster_fragment(
                        scene,
                        prepared,
                        rig,
                        cam_pos,
                        linear_depth,
                        tri,
                        pmat,
                        iz,
                        x0,
                        y0,
                        x1,
                        y1,
                        x2,
                        y2,
                        inv_area,
                        pxi,
                        row_off,
                        fy,
                        tie_key,
                        zbuf,
                        zkey,
                        fb,
                    );
                }
            }
            continue;
        }
        let inv = inv_area as f64;
        let (fx0, fy0) = (x0 as f64, y0 as f64);
        let (fx1, fy1) = (x1 as f64, y1 as f64);
        let (fx2, fy2) = (x2 as f64, y2 as f64);
        let e0 = [
            (fx1 * fy2 - fx2 * fy1) * inv,
            (fy1 - fy2) * inv,
            (fx2 - fx1) * inv,
        ];
        let e1 = [
            (fx2 * fy0 - fx0 * fy2) * inv,
            (fy2 - fy0) * inv,
            (fx0 - fx2) * inv,
        ];
        let e2 = [1.0 - e0[0] - e1[0], -e0[1] - e1[1], -e0[2] - e1[2]];
        let edge = [e0, e1, e2];
        for py in y_lo..=y_hi {
            let fy = py as f32 + 0.5;
            let Some((lo_x, hi_x)) = row_span(&edge, pt.minx, pt.maxx, fy as f64) else {
                continue;
            };
            let row_off = (py - row_start) * w;
            for pxi in lo_x..=hi_x {
                raster_fragment(
                    scene,
                    prepared,
                    rig,
                    cam_pos,
                    linear_depth,
                    tri,
                    pmat,
                    iz,
                    x0,
                    y0,
                    x1,
                    y1,
                    x2,
                    y2,
                    inv_area,
                    pxi,
                    row_off,
                    fy,
                    tie_key,
                    zbuf,
                    zkey,
                    fb,
                );
            }
        }
    }
}

fn render_with_cam(project: &Project, w: usize, h: usize, cam: PreviewCam) -> (Vec<u8>, PreviewCam, Vec<f32>) {
    let mut fb = Vec::new();
    let mut zbuf = Vec::new();
    render_cam_into(project, w, h, cam.clone(), &mut fb, &mut zbuf);
    (fb, cam, zbuf)
}

/// Like `render_ex_orbit`, but reuses caller-owned buffers so repeated preview
/// frames do not allocate and page-fault several megabytes each time.
/// `fb` receives RGBA8 pixels, `zbuf` the per-pixel depth buffer (+∞ = background).
pub(crate) fn render_ex_orbit_into(
    project: &Project,
    w: usize,
    h: usize,
    view_3d: bool,
    yaw_deg: f32,
    pitch_deg: f32,
    orthographic: bool,
    fb: &mut Vec<u8>,
    zbuf: &mut Vec<f32>,
) -> PreviewCam {
    let cam = make_cam_orbit_ex(project, view_3d, yaw_deg, pitch_deg, orthographic);
    render_cam_into(project, w, h, cam.clone(), fb, zbuf);
    cam
}

/// Inputs that determine the backdrop + studio-floor pixel layer. When they
/// are unchanged between frames (e.g. editing parts), the shaded background is
/// reused instead of recomputing the floor and cast shadow for every pixel.
#[derive(Clone, PartialEq)]
struct BackgroundKey {
    w: usize,
    h: usize,
    cam: PreviewCam,
    color: [f32; 3],
    gradient: Option<PreparedGradient>,
    image: Option<(usize, ArtFit, u16)>,
    floor: bool,
    shadow: f32,
    visible: bool,
    enc_w: f32,
    enc_d: f32,
    enc_h: f32,
    lights: Vec<PreviewLight>,
}

impl BackgroundKey {
    fn new(scene: &Scene, cam: &PreviewCam, w: usize, h: usize) -> Self {
        let b = &scene.backdrop;
        BackgroundKey {
            w,
            h,
            cam: cam.clone(),
            color: b.color,
            gradient: b.gradient.clone(),
            image: b
                .image
                .as_ref()
                .map(|tex| (Arc::as_ptr(tex) as usize, b.image_fit, b.image_rotation)),
            floor: b.floor,
            shadow: b.shadow,
            visible: b.visible,
            enc_w: b.enc_w,
            enc_d: b.enc_d,
            enc_h: b.enc_h,
            lights: scene.lights.clone(),
        }
    }
}

/// Reusable per-render working memory (scene vertices, projected triangles,
/// depth order and per-stripe buckets). Keeps allocations out of the frame path.
struct RenderScratch {
    scene: Scene,
    proj: Vec<ProjTri>,
    order: Vec<u32>,
    order_tmp: Vec<u32>,
    keys: Vec<u32>,
    buckets: Vec<Vec<u32>>,
    bg_key: Option<BackgroundKey>,
    bg_pixels: Vec<u8>,
    zkey: Vec<u32>,
}

impl RenderScratch {
    fn new() -> Self {
        RenderScratch {
            scene: Scene::new(Backdrop {
                color: [0.0; 3],
                gradient: None,
                image: None,
                image_fit: ArtFit::Cover,
                image_rotation: 0,
                floor: false,
                shadow: 0.0,
                visible: false,
                enc_w: 0.0,
                enc_d: 0.0,
                enc_h: 0.0,
            }),
            proj: Vec::new(),
            order: Vec::new(),
            order_tmp: Vec::new(),
            keys: Vec::new(),
            buckets: Vec::new(),
            bg_key: None,
            bg_pixels: Vec::new(),
            zkey: Vec::new(),
        }
    }
}

static SCRATCH_POOL: Mutex<Vec<RenderScratch>> = Mutex::new(Vec::new());

#[cfg(test)]
static CULL_DISABLED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn acquire_scratch() -> RenderScratch {
    let mut pool = SCRATCH_POOL
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    pool.pop().unwrap_or_else(RenderScratch::new)
}

fn release_scratch(scratch: RenderScratch) {
    let mut pool = SCRATCH_POOL
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if pool.len() < 2 {
        pool.push(scratch);
    }
}

fn render_cam_into(
    project: &Project,
    w: usize,
    h: usize,
    cam: PreviewCam,
    fb_out: &mut Vec<u8>,
    zbuf_out: &mut Vec<f32>,
) {
    let mut scratch = acquire_scratch();
    render_cam_scratch(project, w, h, cam, fb_out, zbuf_out, &mut scratch);
    release_scratch(scratch);
}

fn render_cam_scratch(
    project: &Project,
    w: usize,
    h: usize,
    cam: PreviewCam,
    fb_out: &mut Vec<u8>,
    zbuf_out: &mut Vec<f32>,
    scratch: &mut RenderScratch,
) {
    let RenderScratch {
        scene,
        proj,
        order,
        order_tmp,
        keys,
        buckets,
        bg_key,
        bg_pixels,
        zkey,
    } = scratch;
    fill_scene(scene, project);
    let scene: &Scene = scene;
    let cam_pos = cam.cam_pos();
    let linear_depth = cam.top || cam.ortho;
    let rig = rig_lights();
    let art_mat = scene.art.as_ref().map(|layer| layer.mat);
    let prepared: Vec<PreparedMat> = scene
        .mats
        .iter()
        .enumerate()
        .map(|(index, m)| PreparedMat::new(m, art_mat == Some(index as u16)))
        .collect();
    let bg_key_now = BackgroundKey::new(scene, &cam, w, h);
    let bg_cached = bg_key.as_ref() == Some(&bg_key_now) && bg_pixels.len() == w * h * 4;

    let px = |cx: f32, cy: f32, cz: f32| -> ([f32; 3], f32) {
        if cam.top {
            let sx = (0.5 + cx * cam.ppm / 1024.0) * w as f32;
            let sy = (0.5 + cz * cam.ppm / 750.0) * h as f32;
            let depth = 1000.0 - cy;
            ([sx, sy, depth], depth)
        } else {
            let rel = [cx - cam.origin[0], cy - cam.origin[1], cz - cam.origin[2]];
            let d = dot(rel, cam.fwd);
            let rx = dot(rel, cam.right);
            let ry = dot(rel, cam.up);
            if cam.ortho {
                let sx = (0.5 + 0.5 * rx / cam.ortho_half_w) * w as f32;
                let sy = (0.5 - 0.5 * ry / cam.ortho_half_h) * h as f32;
                ([sx, sy, d], d)
            } else {
                let sx = (0.5 + 0.5 * (rx / d) / cam.tan_w) * w as f32;
                let sy = (0.5 - 0.5 * (ry / d) / cam.tan_h) * h as f32;
                ([sx, sy, d], 1.0 / d.max(1e-3))
            }
        }
    };

    // Project every triangle once; the per-band raster threads share this list.
    proj.clear();
    proj.reserve(scene.tris.len());
    let w_max = (w - 1) as f32;
    let h_max = (h - 1) as f32;
    for (ti, tri) in scene.tris.iter().enumerate() {
        #[cfg(test)]
        let cull_disabled = CULL_DISABLED.load(std::sync::atomic::Ordering::Relaxed);
        #[cfg(not(test))]
        let cull_disabled = false;
        // Closed CAD meshes: reject clearly back-facing triangles before the
        // per-vertex projection. Borderline triangles fall through to the exact
        // screen-space area test below.
        if tri.cull && !cull_disabled && !cam.top {
            let e1 = sub(tri.p[1], tri.p[0]);
            let e2 = sub(tri.p[2], tri.p[0]);
            let n = cross(e1, e2);
            let view = if cam.ortho {
                cam.fwd
            } else {
                sub(tri.p[0], cam.origin)
            };
            let facing = dot(n, view);
            let scale = (n[0].abs() + n[1].abs() + n[2].abs())
                * (view[0].abs() + view[1].abs() + view[2].abs());
            if facing > 1e-4 * scale + 1e-12 {
                continue;
            }
        }
        let (sp0, iz0) = px(tri.p[0][0], tri.p[0][1], tri.p[0][2]);
        let (sp1, iz1) = px(tri.p[1][0], tri.p[1][1], tri.p[1][2]);
        let (sp2, iz2) = px(tri.p[2][0], tri.p[2][1], tri.p[2][2]);
        let sp = [sp0, sp1, sp2];
        let iz = [iz0, iz1, iz2];
        if sp[0][2] <= 1.0 || sp[1][2] <= 1.0 || sp[2][2] <= 1.0 {
            continue;
        }
        let (x0, y0) = (sp[0][0], sp[0][1]);
        let (x1, y1) = (sp[1][0], sp[1][1]);
        let (x2, y2) = (sp[2][0], sp[2][1]);
        let area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if area.abs() < 1e-6 {
            continue;
        }
        if tri.cull && !cull_disabled && area > 0.0 {
            continue;
        }
        let min_x_f = x0.min(x1).min(x2);
        let minx = if min_x_f <= 0.0 { 0 } else { min_x_f as usize };
        let max_x_f = x0.max(x1).max(x2);
        let maxx = if max_x_f.is_nan() || max_x_f >= w_max {
            w - 1
        } else if max_x_f <= 0.0 {
            0
        } else {
            let t = max_x_f as usize;
            if (t as f32) < max_x_f {
                (t + 1).min(w - 1)
            } else {
                t.min(w - 1)
            }
        };
        let min_y_f = y0.min(y1).min(y2);
        let miny = if min_y_f <= 0.0 { 0 } else { min_y_f as usize };
        let max_y_f = y0.max(y1).max(y2);
        let maxy = if max_y_f.is_nan() || max_y_f >= h_max {
            h - 1
        } else if max_y_f <= 0.0 {
            0
        } else {
            let t = max_y_f as usize;
            if (t as f32) < max_y_f {
                (t + 1).min(h - 1)
            } else {
                t.min(h - 1)
            }
        };
        if minx > maxx || miny > maxy {
            continue;
        }
        let inv_area = 1.0 / area;
        proj.push(ProjTri {
            tri: ti as u32,
            sx: [x0, x1, x2],
            sy: [y0, y1, y2],
            iz,
            inv_area,
            minx,
            maxx,
            miny,
            maxy,
        });
    }

    // Draw nearest triangles first so occluded surfaces are rejected by the
    // depth test before they are interpolated and shaded.
    order.clear();
    order.extend(0..proj.len() as u32);
    if proj.len() > 1 && proj.len() <= DEPTH_SORT_MAX_TRIS {
        // Stable LSD radix sort on order-preserving f32 keys. Equal depths keep
        // their insertion order, matching the stable comparison sort this
        // replaces while removing comparison overhead for dense meshes.
        let key = |pt: &ProjTri| -> u32 {
            let k = if linear_depth {
                pt.iz[0].min(pt.iz[1]).min(pt.iz[2])
            } else {
                -(pt.iz[0].max(pt.iz[1]).max(pt.iz[2]))
            };
            let bits = k.to_bits();
            if bits & 0x8000_0000 != 0 {
                !bits
            } else {
                bits ^ 0x8000_0000
            }
        };
        keys.clear();
        keys.extend(proj.iter().map(key));
        order_tmp.clear();
        order_tmp.resize(order.len(), 0);
        for shift in [0u32, 8, 16, 24] {
            let mut counts = [0u32; 256];
            for &idx in order.iter() {
                let bucket = ((keys[idx as usize] >> shift) & 0xff) as usize;
                counts[bucket] += 1;
            }
            let mut sum = 0u32;
            for count in counts.iter_mut() {
                let n = *count;
                *count = sum;
                sum += n;
            }
            for &idx in order.iter() {
                let bucket = ((keys[idx as usize] >> shift) & 0xff) as usize;
                let pos = counts[bucket] as usize;
                counts[bucket] += 1;
                order_tmp[pos] = idx;
            }
            std::mem::swap(order, order_tmp);
        }
    }

    fb_out.resize(w * h * 4, 0);
    zbuf_out.resize(w * h, f32::INFINITY);
    if bg_cached {
        fb_out.copy_from_slice(bg_pixels.as_slice());
    } else {
        bg_pixels.resize(w * h * 4, 0);
    }
    let draw_background = !bg_cached;
    zkey.resize(w * h, 0);
    let fb: &mut [u8] = fb_out.as_mut_slice();
    let zbuf: &mut [f32] = zbuf_out.as_mut_slice();

    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .min(12)
        .min(h);
    if threads <= 1 || proj.is_empty() {
        let bg_slice = if draw_background {
            Some(bg_pixels.as_mut_slice())
        } else {
            None
        };
        raster_rows(
            scene,
            &cam,
            &scene.tris,
            proj.as_slice(),
            order.as_slice(),
            &prepared,
            rig,
            w,
            h,
            0,
            h,
            cam_pos,
            linear_depth,
            draw_background,
            bg_slice,
            fb,
            zbuf,
            zkey.as_mut_slice(),
        );
    } else {
        // Horizontal stripes claimed dynamically by the workers, so rows with
        // heavy hardware geometry do not leave other workers idle.
        let target = threads * 4;
        let rows_per_stripe = (h.div_ceil(target)).max(4);
        let stripe_count = h.div_ceil(rows_per_stripe);
        // Bucket triangles per stripe once in the global depth order. Each
        // stripe then visits only the triangles overlapping its rows instead of
        // scanning the whole mesh, and the relative draw order stays identical.
        if buckets.len() == stripe_count {
            for bucket in buckets.iter_mut() {
                bucket.clear();
            }
        } else {
            buckets.clear();
            buckets.resize_with(stripe_count, Vec::new);
        }
        for &pi in order.iter() {
            let pt = &proj[pi as usize];
            let s0 = (pt.miny / rows_per_stripe).min(stripe_count - 1);
            let s1 = (pt.maxy / rows_per_stripe).min(stripe_count - 1);
            for bucket in &mut buckets[s0..=s1] {
                bucket.push(pi);
            }
        }
        let next_stripe = std::sync::atomic::AtomicUsize::new(0);

        // Stripe row ranges are disjoint and each stripe is claimed once, so
        // workers can write directly into the shared framebuffer/depth slices.
        struct SharedPtr<T>(*mut T);
        unsafe impl<T> Send for SharedPtr<T> {}
        unsafe impl<T> Sync for SharedPtr<T> {}
        let fb_ptr = SharedPtr(fb.as_mut_ptr());
        let z_ptr = SharedPtr(zbuf.as_mut_ptr());
        let bg_ptr = SharedPtr(bg_pixels.as_mut_ptr());
        let zk_ptr = SharedPtr(zkey.as_mut_ptr());

        std::thread::scope(|scope| {
            for _ in 0..threads {
                let next_ref = &next_stripe;
                let fb_ref = &fb_ptr;
                let z_ref = &z_ptr;
                let bg_ref = &bg_ptr;
                let zk_ref = &zk_ptr;
                let scene_ref: &Scene = scene;
                let cam_ref = &cam;
                let proj_ref: &[ProjTri] = proj;
                let buckets_ref: &[Vec<u32>] = buckets;
                let prepared_ref: &[PreparedMat] = &prepared;
                let rig_ref = rig;
                let draw_bg = draw_background;
                scope.spawn(move || loop {
                    let stripe = next_ref.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    if stripe >= stripe_count {
                        break;
                    }
                    let row_start = stripe * rows_per_stripe;
                    let rows = rows_per_stripe.min(h - row_start);
                    let row_end = row_start + rows;
                    // SAFETY: stripe indices are claimed atomically and each
                    // stripe owns a disjoint row range of all three buffers.
                    let (fb_slice, z_slice, zk_slice, bg_slice) = unsafe {
                        (
                            std::slice::from_raw_parts_mut(
                                fb_ref.0.add(row_start * w * 4),
                                rows * w * 4,
                            ),
                            std::slice::from_raw_parts_mut(
                                z_ref.0.add(row_start * w),
                                rows * w,
                            ),
                            std::slice::from_raw_parts_mut(
                                zk_ref.0.add(row_start * w),
                                rows * w,
                            ),
                            if draw_bg {
                                Some(std::slice::from_raw_parts_mut(
                                    bg_ref.0.add(row_start * w * 4),
                                    rows * w * 4,
                                ))
                            } else {
                                None
                            },
                        )
                    };
                    raster_rows(
                        scene_ref,
                        cam_ref,
                        &scene_ref.tris,
                        proj_ref,
                        &buckets_ref[stripe],
                        prepared_ref,
                        rig_ref,
                        w,
                        h,
                        row_start,
                        row_end,
                        cam_pos,
                        linear_depth,
                        draw_bg,
                        bg_slice,
                        fb_slice,
                        z_slice,
                        zk_slice,
                    );
                });
            }
        });
    }
    if !bg_cached {
        *bg_key = Some(bg_key_now);
    }

    let glows = led_glows(project);
    apply_led_glows(
        &glows,
        &cam,
        |cx, cy, cz| px(cx, cy, cz).0,
        w,
        h,
        fb,
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{default_project, EnclosureArt, Light, LightKind};

    #[test]
    fn diagnostic_culling_diff_size() {
        let views: [(Option<f32>, Option<f32>, bool); 6] = [
            (None, None, true),
            (None, None, false),
            (Some(35.0), Some(55.0), false),
            (Some(-60.0), Some(20.0), true),
            (Some(90.0), Some(10.0), true),
            (Some(0.0), Some(-72.0), true),
        ];
        let mut projects: Vec<(String, crate::model::Project)> = crate::templates::templates()
            .into_iter()
            .map(|t| (t.id, t.project))
            .collect();
        projects.push(("default".into(), default_project()));
        for (name, project) in projects {
            for (yaw, pitch, persp) in views {
                let req = preview_request(&project, 320, yaw, pitch, persp);
                CULL_DISABLED.store(true, std::sync::atomic::Ordering::Relaxed);
                let bytes_a = crate::preview::render_preview(&req).unwrap();
                CULL_DISABLED.store(false, std::sync::atomic::Ordering::Relaxed);
                let bytes_b = crate::preview::render_preview(&req).unwrap();
                let (_, px_a) = crate::preview::decode_preview(&bytes_a).unwrap();
                let (_, px_b) = crate::preview::decode_preview(&bytes_b).unwrap();
                let diff = px_a.chunks_exact(4).zip(px_b.chunks_exact(4)).filter(|(a, b)| a != b).count();
                if diff > 0 {
                    println!("{name} yaw={yaw:?} pitch={pitch:?} persp={persp}: diff={diff}");
                }
            }
        }
        CULL_DISABLED.store(false, std::sync::atomic::Ordering::Relaxed);
    }

    fn preview_request(
        project: &crate::model::Project,
        width: u32,
        yaw: Option<f32>,
        pitch: Option<f32>,
        ortho: bool,
    ) -> crate::preview::RenderRequest {
        crate::preview::RenderRequest {
            project: project.clone(),
            view_3d: true,
            width,
            height: 0,
            yaw,
            pitch,
            orthographic: ortho,
        }
    }

    #[test]
    fn orthographic_projection_is_parallel_and_changes_the_frame() {
        let p = default_project();
        let cam = make_cam_orbit_ex(&p, true, 0.0, 72.0, true);
        assert!(cam.ortho);
        assert!(cam.ortho_half_w > cam.ortho_half_h);
        let center = [0.0, p.enclosure.h, 0.0];
        let a = cam.project(center).unwrap();
        // Shifting along the view direction leaves the screen position unchanged.
        let shifted = add(center, scale(cam.fwd, 50.0));
        let b = cam.project(shifted).unwrap();
        assert!((a.0 - b.0).abs() < 1e-4 && (a.1 - b.1).abs() < 1e-4);
        assert!((b.2 - a.2 - 50.0).abs() < 1e-2);
        // The same camera in perspective changes screen position with depth.
        let persp = make_cam_orbit_ex(&p, true, 0.0, 72.0, false);
        let pa = persp.project(center).unwrap();
        let pb = persp.project(shifted).unwrap();
        assert!((pa.0 - pb.0).abs() > 1e-3 || (pa.1 - pb.1).abs() > 1e-3);
        // Both projections render the pedal, and the images differ.
        let (ortho_px, ocam, _) = render_ex_orbit(&p, 128, 94, true, 0.0, 72.0, true);
        let (persp_px, _, _) = render_ex_orbit(&p, 128, 94, true, 0.0, 72.0, false);
        assert!(ocam.ortho);
        assert_eq!(ortho_px.len(), 128 * 94 * 4);
        assert_ne!(ortho_px, persp_px);
    }

    #[test]
    fn top_and_bottom_axis_views_have_a_finite_basis_and_render() {
        let p = default_project();
        assert_eq!(sanitize_orbit(0.0, 200.0), (0.0, 90.0));
        assert_eq!(sanitize_orbit(0.0, -200.0), (0.0, -90.0));

        let top = make_cam_orbit_ex(&p, true, 0.0, 90.0, true);
        assert!((top.fwd[1] + 1.0).abs() < 1e-4);
        assert!((top.right[0] - 1.0).abs() < 1e-4);
        assert!((top.up[2] + 1.0).abs() < 1e-4);
        let a = top.project([10.0, p.enclosure.h, -20.0]).unwrap();
        let b = top.project(add([10.0, p.enclosure.h, -20.0], scale(top.fwd, 10.0))).unwrap();
        assert!((a.0 - b.0).abs() < 1e-4 && (a.1 - b.1).abs() < 1e-4);
        let (top_px, _, _) = render_ex_orbit(&p, 128, 94, true, 0.0, 90.0, true);
        assert_eq!(top_px.len(), 128 * 94 * 4);
        assert!(top_px.iter().any(|&v| v != 0));

        let bottom = make_cam_orbit_ex(&p, true, 0.0, -90.0, false);
        assert!(bottom.fwd[1] > 0.99);
        assert!(bottom.right[0] > 0.99);
        let (bottom_px, _, _) = render_ex_orbit(&p, 128, 94, true, 0.0, -90.0, false);
        assert_eq!(bottom_px.len(), 128 * 94 * 4);
        assert!(bottom_px.iter().any(|&v| v != 0));
    }

    #[test]
    fn part_rotation_rotates_built_geometry() {
        let base = default_project();
        let original = build_scene(&base);
        let mut rotated_project = base.clone();
        let part = rotated_project
            .parts
            .iter_mut()
            .find(|p| !matches!(p.kind, PartKind::Jack))
            .expect("default project has a top-face part");
        part.rotation = 90.0;
        let rotated = build_scene(&rotated_project);
        assert_eq!(original.tris.len(), rotated.tris.len());
        let changed = original.tris.iter().zip(&rotated.tris).any(|(a, b)| {
            (0..3).any(|i| (a.p[i][0] - b.p[i][0]).abs() > 0.05 || (a.p[i][2] - b.p[i][2]).abs() > 0.05)
        });
        assert!(changed, "rotating a part should rotate its preview triangles");
    }

    #[test]
    fn scene_lights_change_the_preview_and_disabled_lights_do_not() {
        let base = default_project();
        let (base_px, _) = render(&base, 128, 94, true);
        let mut lit = base.clone();
        lit.lights.push(Light {
            id: 99,
            name: "Test light".into(),
            kind: LightKind::Spot,
            x: 45.0,
            y: 90.0,
            z: 55.0,
            yaw: -37.0,
            pitch: 43.0,
            color: [1.0, 0.2, 0.1],
            power: 400.0,
            size: 20.0,
            spot_angle: 50.0,
            spot_blend: 0.2,
            enabled: true,
            visible: true,
            locked: false,
            color_tag: 0,
        });
        let (lit_px, _) = render(&lit, 128, 94, true);
        assert_ne!(base_px, lit_px, "an enabled light should change the shaded pedal");
        let mut off = lit.clone();
        off.lights[0].enabled = false;
        let (off_px, _) = render(&off, 128, 94, true);
        assert_eq!(base_px, off_px, "disabled lights are ignored by the preview");
    }

    fn rgb_at(px: &[u8], w: usize, x: usize, y: usize) -> [u8; 3] {
        let i = (y * w + x) * 4;
        [px[i], px[i + 1], px[i + 2]]
    }

    #[test]
    fn lit_led_draws_a_soft_radial_glow_in_the_preview() {
        let mut on = default_project();
        on.background.floor = false;
        on.background.gradient = None;
        on.background.image = None;
        on.background.color = [0.02, 0.02, 0.03];
        let led = on
            .parts
            .iter()
            .find(|p| p.kind == PartKind::Led && p.on)
            .expect("default project has a lit LED")
            .clone();
        let mut off = on.clone();
        for part in off.parts.iter_mut() {
            if part.id == led.id {
                part.on = false;
            }
        }
        let r0 = (led.size * 0.5).max(2.5);
        let s = r0 / 4.0;
        let lens_r = 3.25 * s;
        let center = [led.x, on.enclosure.h + 3.5 * s, led.z];

        let w = 256usize;
        let h = 188usize;
        // Top view is deterministic: the LED sits straight below its model centre.
        let cam = make_cam(&on, false);
        let (u, v, _) = cam.project(center).unwrap();
        let cx = u * w as f32;
        let cy = v * h as f32;
        let scale_px = w as f32 * cam.ppm / 1024.0;
        let (on_px, _) = render(&on, w, h, false);
        let (off_px, _) = render(&off, w, h, false);
        // Sample at 2.2× the lens radius: outside the bezel (1.32×), inside the halo (4.2×).
        for (dx, dy) in [(1.0_f32, 0.0_f32), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)] {
            let r = lens_r * 2.2 * scale_px;
            let x = (cx + dx * r).round() as usize;
            let y = (cy + dy * r).round() as usize;
            let a = rgb_at(&on_px, w, x, y);
            let b = rgb_at(&off_px, w, x, y);
            let distance = (a[0] as i32 - b[0] as i32).abs()
                + (a[1] as i32 - b[1] as i32).abs()
                + (a[2] as i32 - b[2] as i32).abs();
            assert!(
                distance > 20,
                "the lit LED should add a halo at ({x}, {y}): on {a:?} vs off {b:?}"
            );
            // Glow takes the LED colour, so red rises far more than blue here.
            assert!(
                a[0] as i32 - b[0] as i32 > a[2] as i32 - b[2] as i32,
                "the halo should be tinted by the LED colour: on {a:?} vs off {b:?}"
            );
        }
        // Far outside the halo radius (4.2× lens) the pixels are untouched.
        let far_r = lens_r * 7.0 * scale_px;
        let fx = (cx + far_r).round().min((w - 1) as f32) as usize;
        let fy = cy.round() as usize;
        assert_eq!(
            rgb_at(&on_px, w, fx, fy),
            rgb_at(&off_px, w, fx, fy),
            "the halo should fade out beyond its outer radius"
        );

        // The same glow pass runs for the angled 3D preview: the on/off delta
        // in an annulus outside the bezel must be positive.
        let cam3d = make_cam(&on, true);
        let (w3, h3) = (256usize, 188usize);
        let (u3, v3, _) = cam3d.project(center).unwrap();
        let (on3, _) = render(&on, w3, h3, true);
        let (off3, _) = render(&off, w3, h3, true);
        let mut red_delta = 0i64;
        let mut changed = 0usize;
        let radius_px = lens_r * 2.5 * w3 as f32 * cam3d.ppm / 1024.0;
        for k in 0..16 {
            let a = std::f32::consts::TAU * k as f32 / 16.0;
            let x = ((u3 * w3 as f32) + a.cos() * radius_px).round();
            let y = ((v3 * h3 as f32) + a.sin() * radius_px).round();
            if x < 0.0 || y < 0.0 || x >= w3 as f32 || y >= h3 as f32 {
                continue;
            }
            let (x, y) = (x as usize, y as usize);
            let a = rgb_at(&on3, w3, x, y);
            let b = rgb_at(&off3, w3, x, y);
            if a != b {
                changed += 1;
            }
            red_delta += a[0] as i64 - b[0] as i64;
        }
        assert!(
            changed > 0 && red_delta > 0,
            "the angled 3D preview should show the LED halo too (changed {changed}, red delta {red_delta})"
        );
    }

    #[test]
    fn solid_background_fills_rendered_pixels() {
        let mut p = default_project();
        p.background.floor = false;
        p.background.color = [0.8, 0.2, 0.1];
        let (px, _) = render(&p, 32, 24, false);
        assert_eq!(rgb_at(&px, 32, 0, 0), [204, 51, 26]);
        assert_eq!(rgb_at(&px, 32, 31, 23), [204, 51, 26]);
    }

    #[test]
    fn hidden_background_renders_transparent_pixels() {
        let mut p = default_project();
        p.background.floor = false;
        p.background.visible = false;
        let (px, _) = render(&p, 32, 24, false);
        assert_eq!(&px[0..4], &[0, 0, 0, 0]);
        let last = px.len() - 4;
        assert_eq!(&px[last..last + 4], &[0, 0, 0, 0]);
    }

    #[test]
    fn default_background_is_a_uniform_solid_colour() {

        let def = default_project();
        let (dpx, _) = render(&def, 16, 16, false);
        assert_eq!(rgb_at(&dpx, 16, 0, 0), [22, 26, 34]);
        assert_eq!(rgb_at(&dpx, 16, 0, 15), [22, 26, 34]);
    }

    #[test]
    fn floor_and_shadow_change_the_3d_preview() {
        let mut base = default_project();
        base.background.floor = true;
        base.background.shadow = 0.0;
        let (with_floor, _, _) = render_ex_orbit(&base, 160, 120, true, 0.0, 72.0, true);
        let mut no_floor = base.clone();
        no_floor.background.floor = false;
        let (without_floor, _, _) = render_ex_orbit(&no_floor, 160, 120, true, 0.0, 72.0, true);
        assert_ne!(with_floor, without_floor, "the studio floor should be visible");

        let mut full_shadow = base.clone();
        full_shadow.background.shadow = 1.0;
        let (shaded, _, _) = render_ex_orbit(&full_shadow, 160, 120, true, 0.0, 72.0, true);
        assert_ne!(with_floor, shaded, "cast shadow strength should change the floor");
        let darker = (0..160 * 120).any(|i| {
            let o = i * 4;
            let lum_a = with_floor[o] as u32 + with_floor[o + 1] as u32 + with_floor[o + 2] as u32;
            let lum_b = shaded[o] as u32 + shaded[o + 1] as u32 + shaded[o + 2] as u32;
            lum_b < lum_a
        });
        assert!(darker, "shadow=1 should darken at least one floor pixel");

        // Top view skips the floor but still renders the configurable backdrop.
        let (top_floor, _) = render(&base, 64, 48, false);
        let (top_no_floor, _) = render(&no_floor, 64, 48, false);
        assert_eq!(top_floor, top_no_floor);
    }

    #[test]
    fn image_background_with_missing_file_falls_back_to_colour() {
        let mut p = default_project();
        p.background.floor = false;
        p.background.color = [0.2, 0.4, 0.6];
        p.background.image = Some(EnclosureArt {
            file: "missing-preview-background-test-file.png".into(),
            name: "missing.png".into(),
            width: 4,
            height: 4,
            fit: ArtFit::Cover,
            rotation: 0,
            wrap_sides: false,
            offset_x: 0.0,
            offset_y: 0.0,
            scale: 1.0,
        });
        let (px, _) = render(&p, 16, 16, false);
        assert_eq!(rgb_at(&px, 16, 0, 0), [51, 102, 153]);
        assert_eq!(rgb_at(&px, 16, 0, 15), [51, 102, 153]);
    }

    fn test_gradient(kind: crate::model::GradientKind, angle: f32, stops: Vec<([f32; 3], f32)>) -> crate::model::BackgroundGradient {
        crate::model::BackgroundGradient {
            kind,
            angle,
            stops: stops
                .into_iter()
                .map(|(color, position)| crate::model::GradientStop { position, color })
                .collect(),
        }
    }

    #[test]
    fn linear_gradient_backdrop_varies_top_to_bottom() {
        let mut p = default_project();
        p.background.floor = false;
        p.background.gradient = Some(test_gradient(
            crate::model::GradientKind::Linear,
            180.0,
            vec![([1.0, 0.0, 0.0], 0.0), ([0.0, 0.0, 1.0], 100.0)],
        ));
        let (px, _) = render(&p, 32, 24, false);
        let top = rgb_at(&px, 32, 0, 0);
        let bottom = rgb_at(&px, 32, 0, 23);
        assert_ne!(top, bottom, "linear gradient 180° should change from top to bottom");
        assert!(top[0] > 240 && top[2] < 16, "top pixel should be near the first stop: {top:?}");
        assert!(bottom[2] > 240 && bottom[0] < 16, "bottom pixel should be near the last stop: {bottom:?}");

        // Rotating to 90° makes the gradient vary left-to-right instead.
        p.background.gradient = Some(test_gradient(
            crate::model::GradientKind::Linear,
            90.0,
            vec![([1.0, 0.0, 0.0], 0.0), ([0.0, 0.0, 1.0], 100.0)],
        ));
        let (px, _) = render(&p, 32, 24, false);
        let left = rgb_at(&px, 32, 0, 10);
        let right = rgb_at(&px, 32, 31, 10);
        assert!(left[0] > 240 && left[2] < 16, "left pixel should be near the first stop: {left:?}");
        assert!(right[2] > 240 && right[0] < 16, "right pixel should be near the last stop: {right:?}");
    }

    #[test]
    fn radial_gradient_backdrop_differs_between_centre_and_corner() {
        let mut p = default_project();
        p.background.floor = false;
        p.background.gradient = Some(test_gradient(
            crate::model::GradientKind::Radial,
            0.0,
            vec![([1.0, 0.0, 0.0], 0.0), ([0.0, 0.0, 1.0], 100.0)],
        ));
        let b = build_backdrop(&p);
        let center = background_srgb(&b, 31, 31, 64, 64);
        let corner = background_srgb(&b, 0, 0, 64, 64);
        assert_ne!(center, corner, "radial gradient should differ between centre and corner");
        assert!(center[0] > corner[0]);
        assert!(corner[2] > center[2]);
    }

    #[test]
    fn enclosure_and_part_gradients_change_rendered_pixels() {
        let mut base = default_project();
        base.background.visible = false;
        base.labels.clear();
        base.lights.clear();

        let plain_enc = render_ex_orbit(&base, 96, 72, true, 0.0, 72.0, true).0;
        let mut graded_enc = base.clone();
        graded_enc.enclosure.gradient = Some(test_gradient(
            crate::model::GradientKind::Linear,
            90.0,
            vec![([1.0, 0.0, 0.0], 0.0), ([0.0, 0.0, 1.0], 100.0)],
        ));
        let graded_enc_px = render_ex_orbit(&graded_enc, 96, 72, true, 0.0, 72.0, true).0;
        assert_ne!(
            plain_enc, graded_enc_px,
            "enclosure gradient should change rendered pixels"
        );

        let mut part_base = base.clone();
        part_base.parts.truncate(1);
        let plain_part = render_ex_orbit(&part_base, 96, 72, true, 0.0, 72.0, true).0;
        let mut graded_part = part_base.clone();
        graded_part.parts[0].color_gradient = Some(test_gradient(
            crate::model::GradientKind::Linear,
            180.0,
            vec![([1.0, 0.0, 0.0], 0.0), ([0.0, 1.0, 0.0], 100.0)],
        ));
        let graded_part_px = render_ex_orbit(&graded_part, 96, 72, true, 0.0, 72.0, true).0;
        assert_ne!(
            plain_part, graded_part_px,
            "part colour gradient should change rendered pixels"
        );
    }

    #[test]
    fn floor_uses_background_gradient() {
        let mut base = default_project();
        base.background.floor = true;
        base.background.shadow = 0.0;
        base.background.gradient = Some(test_gradient(
            crate::model::GradientKind::Linear,
            180.0,
            vec![([1.0, 0.0, 0.0], 0.0), ([0.0, 0.0, 1.0], 100.0)],
        ));
        let scene_a = build_scene(&base);
        let floor_a = shade_floor(&scene_a, [0.0, 0.0, 40.0]);

        let mut changed = base.clone();
        changed.background.gradient = Some(test_gradient(
            crate::model::GradientKind::Linear,
            0.0,
            vec![([0.0, 1.0, 0.0], 0.0), ([1.0, 1.0, 0.0], 100.0)],
        ));
        let scene_b = build_scene(&changed);
        let floor_b = shade_floor(&scene_b, [0.0, 0.0, 40.0]);
        assert_ne!(floor_a, floor_b, "floor shading should sample the gradient paint");

        let (px_a, _, _) = render_ex_orbit(&base, 160, 120, true, 0.0, 72.0, true);
        let (px_b, _, _) = render_ex_orbit(&changed, 160, 120, true, 0.0, 72.0, true);
        assert_ne!(px_a, px_b, "changing the gradient should alter gradient-lit floor pixels");
    }

    #[test]
    fn tonemap_table_matches_reference_bytes() {
        // Dense sweep plus the exact neighbourhood of every byte threshold.
        let mut values: Vec<f32> = Vec::new();
        for i in 0..=20_000 {
            values.push(i as f32 / 20_000.0);
        }
        for threshold in tonemap_thresholds().iter().skip(1) {
            let bits = threshold.to_bits();
            for delta in -2i32..=2 {
                let b = bits.wrapping_add(delta as u32);
                values.push(f32::from_bits(b));
            }
        }
        for a in values {
            let g = a.clamp(0.0, 1.0).powf(1.0 / 2.2);
            let expected = (g * 255.0 + 0.5) as u8;
            assert_eq!(tonemap_from_a(a), expected, "a={a}");
        }
    }

    #[test]
    fn shadow_bounds_cover_every_occluded_floor_point() {
        let p = default_project();
        let scene = build_scene(&p);
        let b = &scene.backdrop;
        let hw = b.enc_w * 0.5;
        let hd = b.enc_d * 0.5;
        let bmin = [-hw, 0.0, -hd];
        let bmax = [hw, b.enc_h, hd];
        let ext = (b.enc_w.max(b.enc_d) * 1.5).ceil() as i32;
        for yi in -ext..=ext {
            for xi in -ext..=ext {
                let point = [xi as f32, 0.0, yi as f32];
                for (i, light) in rig_lights().iter().enumerate() {
                    let vis = floor_visibility_pre(
                        light.dir,
                        &light.offsets,
                        &light.ray,
                        point,
                        bmin,
                        bmax,
                        b.shadow,
                    );
                    let bounds = &scene.shadow_bounds[i];
                    let inside = point[0] >= bounds[0]
                        && point[0] <= bounds[1]
                        && point[2] >= bounds[2]
                        && point[2] <= bounds[3];
                    let open = 1.0 - b.shadow;
                    if vis != open {
                        assert!(inside, "point {point:?} light {i} vis={vis} outside bounds {bounds:?}");
                    }
                }
            }
        }
    }
}
