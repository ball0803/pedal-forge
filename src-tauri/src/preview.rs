//! Fast CPU preview rendering plus label overlay metadata.
//!
//! Wire format (shared by the Tauri command and the browser dev bridge):
//! `[u32 LE meta_len][meta JSON UTF-8][RGBA8 pixels]`.

use std::sync::Mutex;
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::model::{Project, TextAlign, TextTransform};
use crate::raster;

#[derive(Deserialize, Clone)]
pub struct RenderRequest {
    pub project: Project,
    #[serde(rename = "view3d")]
    pub view_3d: bool,
    pub width: u32,
    #[serde(default)]
    pub height: u32,
    /// Horizontal orbit angle in degrees for the 3D preview (omitted = default 3/4 view).
    #[serde(default)]
    pub yaw: Option<f32>,
    /// Camera elevation in degrees for the 3D preview (clamped by the camera).
    #[serde(default)]
    pub pitch: Option<f32>,
    /// Use an orthographic projection for the 3D preview (perspective when false).
    #[serde(default)]
    pub orthographic: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LabelMeta {
    pub id: u64,
    pub text: String,
    pub u: f32,
    pub v: f32,
    pub font_rel: f32,
    pub rotation: f32,
    pub font: u8,
    pub font_file: Option<String>,
    pub font_weight: u16,
    pub italic: bool,
    pub underline: bool,
    pub strikethrough: bool,
    pub letter_spacing: f32,
    pub line_height: f32,
    pub text_align: TextAlign,
    pub text_transform: TextTransform,
    pub color: [f32; 3],
    pub visible: bool,
}

/// Camera of the 3D preview, so the interface can pick and drag parts in the
/// angled view (ray/plane intersection and projection in world millimetres).
/// Perspective uses `tan_w` / `tan_h`; orthographic uses the half extents.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CameraMeta {
    pub origin: [f32; 3],
    pub right: [f32; 3],
    pub up: [f32; 3],
    pub fwd: [f32; 3],
    pub tan_w: f32,
    pub tan_h: f32,
    #[serde(default)]
    pub orthographic: bool,
    #[serde(default)]
    pub ortho_half_w: f32,
    #[serde(default)]
    pub ortho_half_h: f32,
}

/// A symbol/icon image projected for the interface overlay.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AssetMeta {
    pub id: u64,
    pub u: f32,
    pub v: f32,
    /// Width and height as a fraction of the preview frame width.
    pub w_rel: f32,
    pub h_rel: f32,
    pub rotation: f32,
    pub data_url: String,
    pub visible: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct PreviewMeta {
    pub width: u32,
    pub height: u32,
    pub render_ms: f32,
    pub top_ppm: f32,
    pub labels: Vec<LabelMeta>,
    #[serde(default)]
    pub assets: Vec<AssetMeta>,
    /// Present for the 3D preview only (orthographic top view has none).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camera: Option<CameraMeta>,
}

pub const PREVIEW_MIN_WIDTH: u32 = 64;
pub const PREVIEW_MAX_WIDTH: u32 = 2048;

fn preview_dimensions(requested_width: u32) -> (usize, usize) {
    let width = requested_width.clamp(PREVIEW_MIN_WIDTH, PREVIEW_MAX_WIDTH);
    // Always keep the logical 1024:750 aspect ratio; the passed height is ignored.
    let height = (width as f32 * 750.0 / 1024.0).round() as usize;
    (width as usize, height.max(1))
}

/// Effective knob radius in mm (component knobs scale with `part.scale`).
pub fn knob_radius_mm(part: &crate::model::Part) -> f32 {
    if let Some(def) = crate::components::component_def(&part.component) {
        if part.kind == crate::model::PartKind::Knob {
            return def.diameter * crate::components::part_scale(part) * 0.5;
        }
    }
    part.size * 0.5
}

fn label_font_rel(cam: &raster::PreviewCam, size_mm: f32, depth_pt: f32) -> f32 {
    size_mm * cam.rel_scale(depth_pt) * 1.38
}

fn label_visible(
    cam: &raster::PreviewCam,
    depth: &[f32],
    w: usize,
    h: usize,
    u: f32,
    v: f32,
    depth_pt: f32,
    font_rel: f32,
) -> bool {
    let mut visible = (0.0..=1.0).contains(&u) && (0.0..=1.0).contains(&v);
    if !cam.top {
        if visible && !depth.is_empty() && w > 0 && h > 0 {
            let ix = ((u * w as f32) as isize).clamp(0, w as isize - 1) as usize;
            let iy = ((v * h as f32) as isize).clamp(0, h as isize - 1) as usize;
            let d = depth[iy * w + ix];
            if d > 0.0 && d < depth_pt - 1.5 {
                visible = false;
            }
        }
        if !(font_rel * 1024.0 >= 3.0) {
            visible = false;
        }
    }
    visible
}

fn build_labels(project: &Project, cam: &raster::PreviewCam, depth: &[f32], w: usize, h: usize) -> Vec<LabelMeta> {
    let mut labels = Vec::new();
    let top_y = project.enclosure.h + 0.25;
    let flags = crate::layers::effective_flags(project);
    for l in crate::layers::labels_in_draw_order(project) {
        if l.text.trim().is_empty() || flags.hidden_labels.contains(&l.id) {
            continue;
        }
        let Some((u, v, depth_pt)) = cam.project([l.x, top_y, l.z]) else {
            continue;
        };
        let mut visible = (0.0..=1.0).contains(&u) && (0.0..=1.0).contains(&v);

        // Font size as a fraction of the preview width, matching the old egui overlay.
        let font_rel = label_font_rel(cam, l.size, depth_pt);

        if !cam.top {
            // In the 3/4 preview, hide labels covered by geometry (knobs, switches).
            if visible && !depth.is_empty() && w > 0 && h > 0 {
                let ix = ((u * w as f32) as isize).clamp(0, w as isize - 1) as usize;
                let iy = ((v * h as f32) as isize).clamp(0, h as isize - 1) as usize;
                let d = depth[iy * w + ix];
                if d > 0.0 && d < depth_pt - 1.5 {
                    visible = false;
                }
            }
            // Labels that would be sub-pixel in the 3/4 view are hidden.
            if !(font_rel * 1024.0 >= 3.0) {
                visible = false;
            }
        }

        labels.push(LabelMeta {
            id: l.id,
            text: l.text.clone(),
            u,
            v,
            font_rel,
            rotation: l.rotation,
            font: l.font,
            font_file: l.font_file.clone(),
            font_weight: l.font_weight,
            italic: l.italic,
            underline: l.underline,
            strikethrough: l.strikethrough,
            letter_spacing: l.letter_spacing,
            line_height: l.line_height,
            text_align: l.text_align,
            text_transform: l.text_transform,
            color: l.color,
            visible,
        });
    }
    // Knob indicator MIN / MAX marks are generated labels (read-only overlay, baked
    // as text geometry in the Cycles scene).
    for part in &project.parts {
        if flags.hidden_parts.contains(&part.id) {
            continue;
        }
        if part.kind != crate::model::PartKind::Knob || !part.indicator_minmax {
            continue;
        }
        let r = knob_radius_mm(part).max(1.0);
        let font_mm = (r * 0.20).max(1.2);
        let ring = r * 1.26;
        let tick = (r * 0.12).max(0.7) * 1.5;
        let dist = ring + tick * 0.8 + font_mm * 0.5;
        let dirs = [(-0.70710678f32, 0.70710678f32, "MIN"), (0.70710678f32, 0.70710678f32, "MAX")];
        for (k, (dx, dz, text)) in dirs.iter().enumerate() {
            if let Some((u, v, depth_pt)) = cam.project([part.x + dx * dist, top_y, part.z + dz * dist]) {
                let font_rel = label_font_rel(cam, font_mm, depth_pt);
                let visible = label_visible(cam, depth, w, h, u, v, depth_pt, font_rel);
                labels.push(LabelMeta {
                    id: 1_000_000 + part.id * 2 + k as u64,
                    text: (*text).to_string(),
                    u,
                    v,
                    font_rel,
                    rotation: 0.0,
                    font: 0,
                    font_file: None,
                    font_weight: 0,
                    italic: false,
                    underline: false,
                    strikethrough: false,
                    letter_spacing: 0.0,
                    line_height: 1.2,
                    text_align: TextAlign::Center,
                    text_transform: TextTransform::None,
                    color: part.aux_color,
                    visible,
                });
            }
        }
    }
    labels
}

fn build_assets(project: &Project, cam: &raster::PreviewCam, depth: &[f32], w: usize, h: usize) -> Vec<AssetMeta> {
    let mut out = Vec::new();
    let top_y = project.enclosure.h + 0.2;
    let flags = crate::layers::effective_flags(project);
    for part in &project.parts {
        if flags.hidden_parts.contains(&part.id) {
            continue;
        }
        if part.kind != crate::model::PartKind::Asset || part.asset_data.is_empty() {
            continue;
        }
        let Some((u, v, depth_pt)) = cam.project([part.x, top_y, part.z]) else {
            continue;
        };
        let scale_per_mm = cam.rel_scale(depth_pt);
        let aspect = part.asset_aspect.max(0.05);
        let w_rel = part.size * aspect * scale_per_mm;
        let h_rel = part.size * scale_per_mm;
        let mut visible = (0.0..=1.0).contains(&u) && (0.0..=1.0).contains(&v);
        if !cam.top {
            if visible && !depth.is_empty() && w > 0 && h > 0 {
                let ix = ((u * w as f32) as isize).clamp(0, w as isize - 1) as usize;
                let iy = ((v * h as f32) as isize).clamp(0, h as isize - 1) as usize;
                let d = depth[iy * w + ix];
                if d > 0.0 && d < depth_pt - 1.5 {
                    visible = false;
                }
            }
            if h_rel * 1024.0 < 4.0 {
                visible = false;
            }
        }
        out.push(AssetMeta {
            id: part.id,
            u,
            v,
            w_rel,
            h_rel,
            rotation: part.rotation,
            data_url: crate::asset::colored_asset_data_url(&part.asset_data, part.color),
            visible,
        });
    }
    out
}

/// Reusable frame buffers for the preview path. Previews are single-flight in
/// the application; concurrent callers simply take turns on the lock.
static PREVIEW_SCRATCH: Mutex<(Vec<u8>, Vec<f32>)> = Mutex::new((Vec::new(), Vec::new()));

/// Renders the preview and returns the binary payload expected by the interface.
pub fn render_preview(request: &RenderRequest) -> Result<Vec<u8>, String> {
    let (w, h) = preview_dimensions(request.width);
    let t0 = Instant::now();
    let (default_yaw, default_pitch) = raster::default_orbit();
    let yaw = request.yaw.filter(|value| value.is_finite()).unwrap_or(default_yaw);
    let pitch = request.pitch.filter(|value| value.is_finite()).unwrap_or(default_pitch);
    let mut scratch = PREVIEW_SCRATCH.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (fb, zbuf) = &mut *scratch;
    let cam = raster::render_ex_orbit_into(
        &request.project,
        w,
        h,
        request.view_3d,
        yaw,
        pitch,
        request.orthographic,
        fb,
        zbuf,
    );
    let rgba: &[u8] = fb.as_slice();
    let depth: &[f32] = zbuf.as_slice();
    let render_ms = ((t0.elapsed().as_secs_f32() * 1000.0) * 10.0).round() / 10.0;
    if !render_ms.is_finite() {
        return Err("Preview render time was not finite".into());
    }
    if rgba.len() != w * h * 4 {
        return Err(format!(
            "Preview rasterizer returned {} bytes for a {}×{} frame",
            rgba.len(),
            w,
            h
        ));
    }

    let labels = build_labels(&request.project, &cam, depth, w, h);
    let assets = build_assets(&request.project, &cam, depth, w, h);
    let camera = if cam.top {
        None
    } else {
        Some(CameraMeta {
            origin: cam.origin,
            right: cam.right,
            up: cam.up,
            fwd: cam.fwd,
            tan_w: cam.tan_w,
            tan_h: cam.tan_h,
            orthographic: cam.ortho,
            ortho_half_w: cam.ortho_half_w,
            ortho_half_h: cam.ortho_half_h,
        })
    };
    let meta = PreviewMeta {
        width: w as u32,
        height: h as u32,
        render_ms,
        top_ppm: cam.ppm,
        labels,
        assets,
        camera,
    };
    let meta_json = serde_json::to_vec(&meta).map_err(|e| format!("Could not encode preview metadata: {e}"))?;
    let meta_len = u32::try_from(meta_json.len()).map_err(|_| "Preview metadata is too large".to_string())?;

    let mut out = Vec::with_capacity(4 + meta_json.len() + rgba.len());
    out.extend_from_slice(&meta_len.to_le_bytes());
    out.extend_from_slice(&meta_json);
    out.extend_from_slice(rgba);
    Ok(out)
}

/// Splits a preview payload into metadata and pixels (useful for tests and the dev bridge).
pub fn decode_preview(bytes: &[u8]) -> Result<(PreviewMeta, &[u8]), String> {
    if bytes.len() < 4 {
        return Err("Preview payload is empty".into());
    }
    let meta_len = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as usize;
    if 4 + meta_len > bytes.len() {
        return Err("Preview payload is truncated".into());
    }
    let meta: PreviewMeta =
        serde_json::from_slice(&bytes[4..4 + meta_len]).map_err(|e| format!("Invalid preview metadata: {e}"))?;
    let pixels = &bytes[4 + meta_len..];
    Ok((meta, pixels))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::default_project;

    fn request(width: u32, view_3d: bool) -> RenderRequest {
        RenderRequest {
            project: default_project(),
            view_3d,
            width,
            height: 0,
            yaw: None,
            pitch: None,
            orthographic: false,
        }
    }

    #[test]
    fn top_view_payload_layout_and_labels() {
        let req = request(512, false);
        let bytes = render_preview(&req).unwrap();
        assert!(bytes.len() > 4);
        let meta_len = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as usize;
        assert_eq!(bytes.len(), 4 + meta_len + 512 * 375 * 4);

        let meta: PreviewMeta = serde_json::from_slice(&bytes[4..4 + meta_len]).unwrap();
        assert_eq!(meta.width, 512);
        assert_eq!(meta.height, 375);
        assert!(meta.render_ms >= 0.0);
        assert!(meta.top_ppm > 0.0);
        assert_eq!(meta.labels.len(), 6);
        assert!(meta.labels.iter().any(|l| l.visible), "at least one label should be visible in the top view");
        assert!(meta.labels.iter().any(|l| l.text == "VELVET DRIVE" && l.id == 9));
        for l in &meta.labels {
            assert!(l.u >= 0.0 && l.u <= 1.0, "label {} u out of range: {}", l.id, l.u);
            assert!(l.v >= 0.0 && l.v <= 1.0, "label {} v out of range: {}", l.id, l.v);
            assert!(l.font_rel > 0.0);
            assert!(l.font < crate::model::FONT_COUNT);
            assert_eq!(l.color.len(), 3);
            assert!(l.font_file.is_none());
            assert_eq!(l.font_weight, 0);
            assert!(!l.italic && !l.underline && !l.strikethrough);
            assert_eq!(l.letter_spacing, 0.0);
            assert_eq!(l.line_height, 1.2);
            assert_eq!(l.text_align, TextAlign::Center);
            assert_eq!(l.text_transform, TextTransform::None);
        }
        let raw_meta: serde_json::Value = serde_json::from_slice(&bytes[4..4 + meta_len]).unwrap();
        let first = &raw_meta["labels"][0];
        for key in [
            "font_file",
            "font_weight",
            "italic",
            "underline",
            "strikethrough",
            "letter_spacing",
            "line_height",
            "text_align",
            "text_transform",
        ] {
            assert!(first.get(key).is_some(), "preview label metadata missing {key}");
        }
        assert_eq!(first["text_align"], "Center");
        assert_eq!(first["text_transform"], "None");

        // The RGBA payload follows directly after the metadata.
        let (decoded, pixels) = decode_preview(&bytes).unwrap();
        assert_eq!(decoded, meta);
        assert_eq!(pixels.len(), 512 * 375 * 4);
        // Pixels are opaque RGBA.
        assert!(pixels.chunks_exact(4).all(|px| px[3] == 255));
    }

    #[test]
    fn three_d_view_renders_with_labels() {
        let req = request(256, true);
        let bytes = render_preview(&req).unwrap();
        let (meta, pixels) = decode_preview(&bytes).unwrap();
        assert_eq!(meta.width, 256);
        assert_eq!(meta.height, (256.0_f32 * 750.0 / 1024.0).round() as u32);
        assert_eq!(pixels.len(), meta.width as usize * meta.height as usize * 4);
        assert!(!meta.labels.is_empty());
        // Every label has sane metadata even when hidden by geometry.
        for l in &meta.labels {
            assert!(l.font_rel.is_finite());
            assert!(l.u.is_finite() && l.v.is_finite());
        }
    }

    #[test]
    fn extreme_widths_are_clamped_without_panicking() {
        let tiny = render_preview(&request(0, false)).unwrap();
        let (meta, pixels) = decode_preview(&tiny).unwrap();
        assert_eq!(meta.width, 64);
        assert_eq!(meta.height, (64.0_f32 * 750.0 / 1024.0).round() as u32);
        assert_eq!(pixels.len(), meta.width as usize * meta.height as usize * 4);

        let huge = render_preview(&request(u32::MAX, false)).unwrap();
        let (meta, pixels) = decode_preview(&huge).unwrap();
        assert_eq!(meta.width, 2048);
        assert_eq!(meta.height, 1500);
        assert_eq!(pixels.len(), 2048 * 1500 * 4);

        // A height value in the request is ignored in favour of the 1024:750 aspect.
        let mut odd = request(512, false);
        odd.height = 9999;
        let (meta, _) = decode_preview(&render_preview(&odd).unwrap()).unwrap();
        assert_eq!((meta.width, meta.height), (512, 375));
    }

    #[test]
    fn empty_and_whitespace_labels_are_omitted() {
        let mut req = request(256, false);
        req.project.labels[1].text = "   ".into();
        req.project.labels[0].text = "".into();
        let (meta, _) = decode_preview(&render_preview(&req).unwrap()).unwrap();
        assert_eq!(meta.labels.len(), 4);
        assert!(meta.labels.iter().all(|l| l.id != 9 && l.id != 10));
    }
    #[test]
    fn orbit_changes_the_3d_view_and_keeps_labels_sane() {
        let base = request(256, true);
        let base_bytes = render_preview(&base).unwrap();
        let (_, base_pixels) = decode_preview(&base_bytes).unwrap();
        let mut orbited = request(256, true);
        orbited.yaw = Some(120.0);
        orbited.pitch = Some(55.0);
        let orbited_bytes = render_preview(&orbited).unwrap();
        let (meta, orbited_pixels) = decode_preview(&orbited_bytes).unwrap();
        assert_ne!(base_pixels, orbited_pixels, "a different orbit must change the image");
        for l in &meta.labels {
            assert!(l.font_rel.is_finite());
            assert!(l.u.is_finite() && l.v.is_finite());
        }
    }
    #[test]
    fn omitted_and_non_finite_orbit_fall_back_to_the_default_camera() {
        let base = request(128, true);
        let base_bytes = render_preview(&base).unwrap();
        let (_, base_pixels) = decode_preview(&base_bytes).unwrap();
        let mut bad = request(128, true);
        bad.yaw = Some(f32::NAN);
        bad.pitch = Some(f32::INFINITY);
        let bad_bytes = render_preview(&bad).unwrap();
        let (_, bad_pixels) = decode_preview(&bad_bytes).unwrap();
        assert_eq!(base_pixels, bad_pixels);
    }
    #[test]
    fn pitch_is_clamped_to_the_camera_limits() {
        let mut low = request(128, true);
        low.pitch = Some(-90.0);
        let mut at_min = request(128, true);
        at_min.pitch = Some(crate::raster::ORBIT_PITCH_MIN);
        let low_bytes = render_preview(&low).unwrap();
        let (_, low_pixels) = decode_preview(&low_bytes).unwrap();
        let min_bytes = render_preview(&at_min).unwrap();
        let (_, min_pixels) = decode_preview(&min_bytes).unwrap();
        assert_eq!(low_pixels, min_pixels);
    }
    #[test]
    fn default_orbit_is_the_elevated_front_angle() {
        let (yaw, pitch) = crate::raster::default_orbit();
        assert!(yaw.abs() < 0.1, "yaw {yaw}");
        assert!((pitch - 72.0).abs() < 0.1, "pitch {pitch}");
        let cam_default = crate::raster::make_cam(&default_project(), true);
        let cam_orbit = crate::raster::make_cam_orbit(&default_project(), true, 0.0, 90.0);
        assert_ne!(cam_default.origin, cam_orbit.origin);
        // Camera metadata is sent for the 3D view so the interface can pick and drag
        // parts, and omitted for the orthographic top view.
        let bytes3d = render_preview(&request(128, true)).unwrap();
        let (meta3d, _) = decode_preview(&bytes3d).unwrap();
        assert!(meta3d.camera.is_some());
        let (_, pixels3d) = decode_preview(&bytes3d).unwrap();
        assert_eq!(pixels3d.len(), 128 * 94 * 4);
        let bytes_top = render_preview(&request(128, false)).unwrap();
        let (meta_top, _) = decode_preview(&bytes_top).unwrap();
        assert!(meta_top.camera.is_none());
    }

    #[test]
    fn orthographic_3d_preview_reports_ortho_camera_and_sane_labels() {
        let mut req = request(256, true);
        req.orthographic = true;
        let bytes = render_preview(&req).unwrap();
        let (meta, pixels) = decode_preview(&bytes).unwrap();
        assert_eq!(pixels.len(), (meta.width * meta.height * 4) as usize);
        let cam = meta.camera.expect("3D ortho preview carries camera metadata");
        assert!(cam.orthographic);
        assert!(cam.ortho_half_w > 0.0 && cam.ortho_half_h > 0.0);
        assert!(meta.labels.iter().all(|l| l.u.is_finite() && l.v.is_finite() && l.font_rel.is_finite()));
        assert!(meta.assets.iter().all(|a| a.w_rel > 0.0 && a.h_rel > 0.0));

        // The default perspective request must stay perspective.
        let (meta_persp, _) = decode_preview(&render_preview(&request(256, true)).unwrap()).unwrap();
        let cam_persp = meta_persp.camera.unwrap();
        assert!(!cam_persp.orthographic);
        // Orthographic and perspective frames differ.
        let persp_bytes = render_preview(&request(256, true)).unwrap();
        let (_, persp_pixels) = decode_preview(&persp_bytes).unwrap();
        assert_ne!(pixels, persp_pixels);
    }

    #[test]
    fn hidden_layers_are_skipped_in_preview_metadata() {
        let mut req = request(256, false);
        req.project.labels[0].visible = false;
        let hidden_id = req.project.labels[0].id;
        let bytes = render_preview(&req).unwrap();
        let (meta, _) = decode_preview(&bytes).unwrap();
        assert!(meta.labels.iter().all(|label| label.id != hidden_id));

        // Hiding the Labels group hides every child via the layer tree.
        let mut hidden_group = request(256, false);
        if let crate::model::LayerNode::Group { group } = &mut hidden_group.project.layers[1] {
            group.visible = false;
        }
        let bytes = render_preview(&hidden_group).unwrap();
        let (meta, _) = decode_preview(&bytes).unwrap();
        assert!(meta.labels.is_empty());
    }
}
