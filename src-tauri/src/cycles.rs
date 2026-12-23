use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;

use crate::model::{EnclosureMaterial, Gradient, GradientKind, PartKind, Project};
use crate::raster::part_gradient_frame;

/// Serializes an optional model gradient into the wire shape consumed by Blender.
fn gradient_json(gradient: Option<&Gradient>) -> serde_json::Value {
    let Some(g) = gradient else {
        return serde_json::Value::Null;
    };
    let kind = match g.kind {
        GradientKind::Linear => "linear",
        GradientKind::Radial => "radial",
    };
    let stops: Vec<serde_json::Value> = g
        .stops
        .iter()
        .map(|s| serde_json::json!({ "position": s.position, "color": s.color }))
        .collect();
    serde_json::json!({
        "kind": kind,
        "angle": g.angle,
        "stops": stops,
    })
}

/// Resource root override supplied by the application at startup (bundled app resources).
static RESOURCE_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Logical canvas scale: fits a 60.5 × 112 mm 1590B inside the 1024 × 750 UI canvas.
pub fn px_per_mm(w: f32, d: f32) -> f32 {
    ((1024.0 - 90.0) / (w + 36.0)).min((750.0 - 84.0) / (d + 36.0))
}

pub fn slug(s: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in s.to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
    }
    let t = out.trim_matches('-').to_string();
    if t.is_empty() { "pedal".into() } else { t }
}

pub fn part_ids(project: &Project) -> Vec<String> {
    let mut used = std::collections::HashSet::new();
    let mut ids = Vec::new();
    for (i, p) in project.parts.iter().enumerate() {
        let kind = match p.kind {
            PartKind::Knob => "knob",
            PartKind::Toggle => "toggle",
            PartKind::Led => "led",
            PartKind::Footswitch => "footswitch",
            PartKind::Jack => "jack",
            PartKind::Asset => "asset",
            PartKind::Slider => "slider",
        };
        let mut base = if p.kind == PartKind::Jack {
            let lower = p.name.to_lowercase();
            if lower.contains("input") {
                "jack-in".to_string()
            } else if lower.contains("output") {
                "jack-out".to_string()
            } else {
                slug(&p.name)
            }
        } else {
            slug(&p.name)
        };
        if base.is_empty() {
            base = format!("{}-{}", kind, i + 1);
        }
        let mut id = base.clone();
        let mut n = 2;
        while !used.insert(id.clone()) {
            id = format!("{}-{}", base, n);
            n += 1;
        }
        ids.push(id);
    }
    ids
}

/// Scene light objects in the wire shape shared by the Cycles spec and `pedal.json`.
pub fn lights_json(project: &Project) -> Vec<serde_json::Value> {
    project
        .lights
        .iter()
        .map(|l| {
            let kind = match l.kind {
                crate::model::LightKind::Point => "Point",
                crate::model::LightKind::Sun => "Sun",
                crate::model::LightKind::Spot => "Spot",
                crate::model::LightKind::Area => "Area",
            };
            serde_json::json!({
                "id": l.id, "name": l.name, "kind": kind,
                "x": l.x, "y": l.y, "z": l.z,
                "yaw": l.yaw, "pitch": l.pitch,
                "color": l.color, "power": l.power, "size": l.size,
                "spot_angle": l.spot_angle, "spot_blend": l.spot_blend,
                "enabled": l.enabled,
            })
        })
        .collect()
}

/// The canonical angled export camera (front-elevated, yaw 0 / pitch 72 deg), orthographic by default.
pub fn asset_camera(project: &Project) -> crate::raster::PreviewCam {
    asset_camera_projection(project, crate::settings::RenderProjection::Orthographic)
}

/// The canonical angled export camera with the requested projection.
pub fn asset_camera_projection(
    project: &Project,
    projection: crate::settings::RenderProjection,
) -> crate::raster::PreviewCam {
    let (yaw, pitch) = crate::raster::default_orbit();
    crate::raster::make_cam_orbit_ex(
        project,
        true,
        yaw,
        pitch,
        projection == crate::settings::RenderProjection::Orthographic,
    )
}

/// Projects a part's 3D footprint through the angled camera and returns
/// `(center_x, center_y, frame_logical, bbox_width)` in 1024x750 logical canvas units.
pub fn sprite_metrics(
    part: &crate::model::Part,
    project: &Project,
    cam: &crate::raster::PreviewCam,
) -> Option<(f32, f32, f32, f32)> {
    let enc = &project.enclosure;
    let scale = crate::components::part_scale(part);
    let comp = crate::components::component_def(&part.component);
    if part.kind == PartKind::Slider {
        let (hw, hl) = crate::components::slider_footprint(part).unwrap_or((8.0, 36.0));
        let top_z = crate::components::slider_spec(&part.component)
            .map(|spec| spec.top_z)
            .unwrap_or(15.0)
            * scale;
        let y0 = enc.h - part.embed;
        let mut min_x = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        for (dx, dz) in [(-hw, -hl), (-hw, hl), (hw, hl), (hw, -hl)] {
            for y in [y0, y0 + top_z.max(1.0)] {
                if let Some((u, v, _)) = cam.project([part.x + dx, y, part.z + dz]) {
                    let lx = u * 1024.0;
                    let ly = v * 750.0;
                    min_x = min_x.min(lx);
                    max_x = max_x.max(lx);
                    min_y = min_y.min(ly);
                    max_y = max_y.max(ly);
                }
            }
        }
        if !min_x.is_finite() {
            return None;
        }
        let bw = max_x - min_x;
        let bh = max_y - min_y;
        let cx = (min_x + max_x) * 0.5;
        let cy = (min_y + max_y) * 0.5;
        let extent = bw.max(bh) * 1.08;
        let frame = ((extent / 2.0).ceil() * 2.0).clamp(24.0, 420.0);
        return Some((cx, cy, frame, bw));
    }
    let (wx, wz, radius, height) = match part.kind {
        PartKind::Knob => {
            if let Some(def) = comp {
                let zoff = def
                    .meshes
                    .iter()
                    .find(|m| m.rotates)
                    .map(|m| m.z_offset)
                    .unwrap_or(0.0);
                let r = def.diameter * scale * 0.5;
                let top = (zoff + def.indicator_top_z).max(def.indicator_top_z);
                (part.x, part.z, r * 1.02, top * scale + 0.8)
            } else {
                let r = part.size * 0.5;
                let hk = (r * 1.38).max(6.0) + 1.1;
                (part.x, part.z, r * 1.02, hk)
            }
        }
        PartKind::Toggle => {
            let top = if comp.is_some() { 16.6 * scale } else { 18.6 * scale };
            (part.x, part.z, 8.2 * scale, top)
        }
        PartKind::Footswitch => {
            let top = if comp.is_some() { 17.9 * scale } else { 13.2 * scale };
            (part.x, part.z, 14.2 * scale, top)
        }
        PartKind::Led => {
            // The on sprite includes the soft radial halo (4.2 × lens radius),
            // so the window has to contain the whole glow rather than just the
            // lens and bezel.
            let (lens_r, height) = if let Some(def) = comp {
                let r = def.diameter * scale * 0.5;
                (r, crate::components::component_top_z(def) * scale + 0.5)
            } else {
                let r0 = (part.size * 0.5).max(2.5);
                (r0 * 0.8125, part.size * 1.45)
            };
            let r = lens_r * 4.2 * 1.05;
            (part.x, part.z, r, height)
        }
        PartKind::Slider => return None,
        _ => return None,
    };
    let mut min_x = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut sample = |x: f32, y: f32, z: f32| {
        if let Some((u, v, _)) = cam.project([x, y, z]) {
            let lx = u * 1024.0;
            let ly = v * 750.0;
            min_x = min_x.min(lx);
            max_x = max_x.max(lx);
            min_y = min_y.min(ly);
            max_y = max_y.max(ly);
        }
    };
    let segs = 20usize;
    for i in 0..segs {
        let a = std::f32::consts::TAU * i as f32 / segs as f32;
        let (c, sn) = (a.cos(), a.sin());
        let sx = wx + radius * c;
        let sz = wz + radius * sn;
        sample(sx, enc.h - 0.1, sz);
        sample(sx, enc.h + height, sz);
    }
    sample(wx, enc.h, wz);
    sample(wx, enc.h + height, wz);
    if !min_x.is_finite() {
        return None;
    }
    let bw = max_x - min_x;
    let bh = max_y - min_y;
    let cx = (min_x + max_x) * 0.5;
    let cy = (min_y + max_y) * 0.5;
    let extent = bw.max(bh) * 1.14;
    let frame = ((extent / 2.0).ceil() * 2.0).clamp(24.0, 420.0);
    Some((cx, cy, frame, bw))
}

pub fn spec_json(project: &Project) -> serde_json::Value {
    spec_json_with_options(project, crate::settings::RenderOptions::default())
}

pub fn spec_json_with_projection(
    project: &Project,
    projection: crate::settings::RenderProjection,
) -> serde_json::Value {
    spec_json_with_options(project, crate::settings::RenderOptions::with_projection(projection))
}

/// Full Cycles scene spec: projection plus the hero camera, size and quality
/// options. Faceplate and sprite windows always use the canonical 3/4 camera.
pub fn spec_json_with_options(
    project: &Project,
    options: crate::settings::RenderOptions,
) -> serde_json::Value {
    let projection = options.projection;
    let visible = crate::layers::visible_project(project);
    let project = &visible;
    let ids = part_ids(project);
    let cam = asset_camera_projection(project, projection);
    let parts: Vec<serde_json::Value> = project
        .parts
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let kind = match p.kind {
                PartKind::Knob => "Knob",
                PartKind::Toggle => "Toggle",
                PartKind::Led => "Led",
                PartKind::Footswitch => "Footswitch",
                PartKind::Jack => "Jack",
                PartKind::Asset => "Asset",
                PartKind::Slider => "Slider",
            };
            let finish = match p.finish {
                crate::model::Finish::Brass => "Brass",
                crate::model::Finish::Nickel => "Nickel",
                crate::model::Finish::BlackOxide => "BlackOxide",
            };
            let comp = crate::components::component_def(&p.component);
            let component_kind = comp
                .map(|d| match d.kind {
                    PartKind::Knob => "knob",
                    PartKind::Toggle => "toggle",
                    PartKind::Led => "led",
                    PartKind::Footswitch => "footswitch",
                    PartKind::Slider => "slider",
                    _ => "",
                })
                .unwrap_or("");
            let slider = crate::components::slider_spec(&p.component);
            let cap_plain = p.kind == PartKind::Footswitch && !p.cap_top_color;
            let meshes: Vec<serde_json::Value> = comp
                .map(|d| {
                    d.meshes
                        .iter()
                        .map(|m| {
                            let role = if cap_plain && m.role == crate::components::CompRole::BodyColor {
                                "Metal"
                            } else {
                                m.role.as_str()
                            };
                            serde_json::json!({
                                "file": m.file, "role": role,
                                "z": m.z_offset, "rotates": m.rotates, "press": m.press,
                                "tilt": m.tilt, "pivot": m.pivot, "slides": m.slides,
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            let frame = part_gradient_frame(p);
            // Blender loads the asset as a raster image, so rasterize SVG assets
            // (with the part colour applied) before handing the scene spec over.
            let asset_data = if p.kind == PartKind::Asset && !p.asset_data.is_empty() {
                crate::asset::asset_png_data_url(&p.asset_data, p.color)
                    .unwrap_or_else(|_| p.asset_data.clone())
            } else {
                p.asset_data.clone()
            };
            let mut obj = serde_json::json!({
                "id": ids[i], "kind": kind, "name": p.name,
                "x": p.x, "z": p.z, "size": crate::components::part_size(p), "style": p.style,
                "finish": finish, "color": p.color, "aux_color": p.aux_color,
                "color_gradient": gradient_json(p.color_gradient.as_ref()),
                "aux_gradient": gradient_json(p.aux_gradient.as_ref()),
                "gradient_frame": {
                    "cx": frame.cx, "cz": frame.cz, "hx": frame.hx, "hz": frame.hz,
                },
                "on": p.on, "side": p.side, "value": p.value,
                "component": p.component, "component_kind": component_kind,
                "embed": p.embed, "component_meshes": meshes,
                "press_travel": crate::components::FOOTSWITCH_PRESS_TRAVEL,
                "scale": crate::components::part_scale(p),
                "pointer_scale": p.pointer_scale,
                "cap_top_color": p.cap_top_color,
                "color_metallic": p.color_metallic, "color_roughness": p.color_roughness,
                "aux_metallic": p.aux_metallic, "aux_roughness": p.aux_roughness,
                "rotation": p.rotation, "asset_data": asset_data, "asset_aspect": p.asset_aspect,
                "indicator_style": p.indicator_style,
                "scale_geometry": serde_json::to_value(crate::scales::part_scale_geometry(p))
                    .unwrap_or(serde_json::Value::Null),
                "scale_color": crate::scales::scale_color(p),
                "scale_gradient": if crate::scales::scale_color_overridden(p) {
                    serde_json::Value::Null
                } else {
                    gradient_json(p.aux_gradient.as_ref())
                },
                "knob_top_z": comp.map(|d| d.indicator_top_z).unwrap_or(0.0),
                "knob_top_radius": comp.map(|d| d.indicator_top_radius).unwrap_or(0.0),
                "slide_travel": slider.map(|s| s.slide_travel).unwrap_or(0.0),
                "groove_half_w": slider.map(|s| s.groove_half_w).unwrap_or(0.0),
                "groove_half_l": slider.map(|s| s.groove_half_l).unwrap_or(0.0),
                "cap_half_w": slider.map(|s| s.cap_half_w).unwrap_or(0.0),
                "cap_half_l": slider.map(|s| s.cap_half_l).unwrap_or(0.0),
                "slider_top_z": slider.map(|s| s.top_z).unwrap_or(0.0),
            });
            if let Some((cx, cy, frame, bw)) = sprite_metrics(p, project, &cam) {
                obj["sprite_x"] = serde_json::json!(cx);
                obj["sprite_y"] = serde_json::json!(cy);
                obj["frame_logical"] = serde_json::json!(frame);
                obj["sprite_w"] = serde_json::json!(bw);
            }
            if p.kind == PartKind::Jack {
                let (jx, jz, wall) = crate::model::jack_placement(p, &project.enclosure);
                obj["x"] = serde_json::json!(jx);
                obj["z"] = serde_json::json!(jz);
                obj["wall"] = serde_json::json!(wall.as_str());
            }
            obj
        })
        .collect();
    let labels: Vec<serde_json::Value> = project
        .labels
        .iter()
        .map(|l| {
            let font_path = l
                .font_file
                .as_ref()
                .and_then(|f| crate::font::resolve_path(f))
                .map(|p| p.to_string_lossy().into_owned());
            serde_json::json!({
                "text": l.text, "x": l.x, "z": l.z, "size": l.size,
                "color": l.color, "gradient": gradient_json(l.gradient.as_ref()),
                "rotation": l.rotation, "font": l.font,
                "font_file": l.font_file, "font_path": font_path, "font_name": l.font_name,
                "font_weight": l.font_weight, "italic": l.italic, "underline": l.underline,
                "strikethrough": l.strikethrough, "letter_spacing": l.letter_spacing,
                "line_height": l.line_height,
                "text_align": l.text_align.label(), "text_transform": l.text_transform.label(),
            })
        })
        .collect();
    let mat = match project.enclosure.material {
        EnclosureMaterial::Powder => "Powder",
        EnclosureMaterial::Brushed => "Brushed",
        EnclosureMaterial::DarkSteel => "DarkSteel",
        EnclosureMaterial::Cream => "Cream",
        EnclosureMaterial::Gloss => "Gloss",
        EnclosureMaterial::Rubber => "Rubber",
    };
    let art = project.enclosure.art.as_ref().and_then(|art| {
        let path = crate::art::resolve_path(&art.file)?;
        let fit = match art.fit {
            crate::model::ArtFit::Cover => "Cover",
            crate::model::ArtFit::Contain => "Contain",
            crate::model::ArtFit::Stretch => "Stretch",
        };
        Some(serde_json::json!({
            "path": path.to_string_lossy(),
            "fit": fit,
            "rotation": art.rotation,
            "wrap_sides": art.wrap_sides,
            "offset_x": art.offset_x,
            "offset_y": art.offset_y,
            "scale": art.scale,
            "width": art.width,
            "height": art.height,
        }))
    });
    let bg = &project.background;
    let bg_image = bg.image.as_ref().and_then(|art| {
        let path = crate::art::resolve_path(&art.file)?;
        let fit = match art.fit {
            crate::model::ArtFit::Cover => "Cover",
            crate::model::ArtFit::Contain => "Contain",
            crate::model::ArtFit::Stretch => "Stretch",
        };
        Some(serde_json::json!({
            "path": path.to_string_lossy(),
            "fit": fit,
            "rotation": art.rotation,
            "width": art.width,
            "height": art.height,
        }))
    });
    let bg_gradient = gradient_json(bg.gradient.as_ref());
    serde_json::json!({
        "name": project.name,
        "projection": projection.as_str(),
        "hero_camera": {
            "yaw": options.hero_yaw,
            "pitch": options.hero_pitch,
        },
        "hero": {
            "width": options.hero_width,
            "height": options.hero_height,
        },
        "asset_scale": options.asset_scale(),
        "quality": options.quality.as_str(),
        "render_background": options.render_background,
        "enclosure": {
            "w": project.enclosure.w, "d": project.enclosure.d, "h": project.enclosure.h,
            "corner": project.enclosure.corner, "material": mat,
            "color": project.enclosure.color,
            "gradient": gradient_json(project.enclosure.gradient.as_ref()),
            "screws": project.enclosure.screws,
            "art": art,
        },
        "background": {
            "color": bg.color,
            "gradient": bg_gradient,
            "floor": bg.floor,
            "shadow": bg.shadow,
            "visible": bg.visible,
            "locked": bg.locked,
            "image": bg_image,
        },
        "parts": parts,
        "labels": labels,
        "lights": lights_json(project),
    })
}

fn has_bake_script(dir: &Path) -> bool {
    dir.join("blender").join("bake_pedal.py").exists()
}

/// Sets an explicit resource root (only accepted when it contains `blender/bake_pedal.py`).
pub fn set_resource_dir(path: PathBuf) {
    if has_bake_script(&path) {
        let _ = RESOURCE_DIR.set(path);
    }
}

pub fn resource_dir() -> PathBuf {
    if let Ok(env_dir) = std::env::var("PEDAL_FORGE_RESOURCE_DIR") {
        let pb = PathBuf::from(env_dir);
        if has_bake_script(&pb) {
            return pb;
        }
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    // Running from a source checkout (debug / `tauri dev`): the live project
    // resources are the source of truth. This avoids picking up a stale copy
    // of the Blender script that an earlier build left next to the binary.
    if cfg!(debug_assertions) {
        if let Some(root) = manifest.parent() {
            if has_bake_script(root) {
                return root.to_path_buf();
            }
        }
    }
    if let Some(pb) = RESOURCE_DIR.get() {
        if has_bake_script(pb) {
            return pb.clone();
        }
    }
    if manifest.join("blender").exists() {
        return manifest;
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let mut cur = Some(dir.to_path_buf());
            while let Some(d) = cur {
                if d.join("blender").join("bake_pedal.py").exists() {
                    return d;
                }
                cur = d.parent().map(|p| p.to_path_buf());
            }
        }
    }
    manifest
}

/// Resolves Blender, preferring an explicit override path when it exists.
pub fn find_blender_with(override_path: Option<&Path>) -> Option<PathBuf> {
    if let Some(p) = override_path {
        if !p.as_os_str().is_empty() && p.exists() {
            return Some(p.to_path_buf());
        }
    }
    if let Ok(p) = std::env::var("PEDAL_FORGE_BLENDER") {
        let pb = PathBuf::from(p);
        if pb.exists() {
            return Some(pb);
        }
    }
    let home = std::env::var("HOME").unwrap_or_default();
    for cand in [
        format!("{}/.local/opt/blender-4.5.9-linux-x64/blender", home),
        format!("{}/.local/opt/blender-4.5.9-linux-x64/blender", home),
        "/usr/bin/blender".into(),
        "/usr/local/bin/blender".into(),
    ] {
        let pb = PathBuf::from(cand);
        if pb.exists() {
            return Some(pb);
        }
    }
    if let Ok(path) = std::env::var("PATH") {
        for dir in path.split(':') {
            let pb = PathBuf::from(dir).join("blender");
            if pb.exists() {
                return Some(pb);
            }
        }
    }
    None
}

pub fn find_blender() -> Option<PathBuf> {
    find_blender_with(None)
}

/// Checks that Blender and the bundled assets needed for a Cycles bake are available.
pub fn preflight(blender_override: Option<&Path>) -> Result<PathBuf, String> {
    let blender = find_blender_with(blender_override).ok_or_else(|| {
        "Blender not found. Install Blender 4.5+ or set its path in Preferences (File → Preferences).".to_string()
    })?;
    let res_dir = resource_dir();
    let script = res_dir.join("blender").join("bake_pedal.py");
    if !script.exists() {
        return Err(format!(
            "Missing Blender script {}. Reinstall Pedal Forge or point PEDAL_FORGE_RESOURCE_DIR at the project folder.",
            script.display()
        ));
    }
    for font in [
        "BarlowCondensed-SemiBold.ttf",
        "Anton-Regular.ttf",
        "Montserrat-Regular.ttf",
        "Montserrat-Bold.ttf",
        "Fredoka-Regular.ttf",
        "Fredoka-Bold.ttf",
        "PlayfairDisplay-Regular.ttf",
        "PlayfairDisplay-Bold.ttf",
        "EBGaramond-Regular.ttf",
        "EBGaramond-Bold.ttf",
        "AlfaSlabOne-Regular.ttf",
        "Rye-Regular.ttf",
        "SpaceMono-Regular.ttf",
        "SpaceMono-Bold.ttf",
        "KaushanScript-Regular.ttf",
        "Righteous-Regular.ttf",
        "Orbitron-Regular.ttf",
        "Orbitron-Bold.ttf",
        "StardosStencil-Regular.ttf",
        "StardosStencil-Bold.ttf",
    ] {
        let p = res_dir.join("assets").join("fonts").join(font);
        if !p.exists() {
            return Err(format!("Missing font asset {}. Reinstall Pedal Forge.", p.display()));
        }
    }
    let hdri = res_dir.join("assets").join("env").join("studio_small_08_1k.hdr");
    if !hdri.exists() {
        return Err(format!("Missing environment map {}. Reinstall Pedal Forge.", hdri.display()));
    }
    let comp_dir = res_dir.join("assets").join("components");
    let missing = crate::components::missing_assets(&comp_dir);
    if !missing.is_empty() {
        return Err(format!(
            "Missing component meshes in {}: {}. Reinstall Pedal Forge.",
            comp_dir.display(),
            missing.join(", ")
        ));
    }
    Ok(blender)
}

pub struct CyclesResult {
    pub out_dir: PathBuf,
    pub summary: String,
    pub zip_path: PathBuf,
}

/// Callbacks for a cancellable bake, supplied by the application.
pub struct BakeHooks<'a> {
    pub blender: PathBuf,
    pub options: crate::settings::RenderOptions,
    pub progress: &'a mut dyn FnMut(String),
    pub cancelled: &'a dyn Fn() -> bool,
    pub on_started: &'a mut dyn FnMut(u32), // child pid
    pub on_finished: &'a mut dyn FnMut(),
}

fn assemble_knob_strip(frames_dir: &Path, out_path: &Path) -> Result<(), String> {
    let mut frames: Vec<(usize, Vec<u8>, u32, u32)> = Vec::new();
    for i in 0..101 {
        let p = frames_dir.join(format!("{:04}.png", i));
        if !p.exists() {
            return Err(format!("missing knob frame {}", p.display()));
        }
        let mut f = File::open(&p).map_err(|e| e.to_string())?;
        let mut buf = Vec::new();
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        let mut rdr = std::io::Cursor::new(&buf);
        let dec = png::Decoder::new(&mut rdr);
        let mut reader = dec.read_info().map_err(|e| e.to_string())?;
        let mut data = vec![0u8; reader.output_buffer_size()];
        let info = reader.next_frame(&mut data).map_err(|e| e.to_string())?;
        let (w, h) = (info.width, info.height);
        // normalize to RGBA8
        let rgba = match info.color_type {
            png::ColorType::Rgba => data[..info.buffer_size()].to_vec(),
            png::ColorType::Rgb => {
                let mut v = Vec::with_capacity((w * h * 4) as usize);
                for px in data[..info.buffer_size()].chunks_exact(3) {
                    v.extend_from_slice(&[px[0], px[1], px[2], 255]);
                }
                v
            }
            _ => return Err("unexpected frame colour type".into()),
        };
        frames.push((i, rgba, w, h));
    }
    let (w, h) = (frames[0].2, frames[0].3);
    let mut strip = vec![0u8; (w * h * 101 * 4) as usize];
    for (i, rgba, fw, fh) in &frames {
        if *fw != w || *fh != h {
            return Err("frame size mismatch".into());
        }
        let off = (*i as usize) * (w as usize) * (h as usize) * 4;
        strip[off..off + rgba.len()].copy_from_slice(rgba);
    }
    let file = File::create(out_path).map_err(|e| e.to_string())?;
    let mut enc = png::Encoder::new(std::io::BufWriter::new(file), w, h * 101);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    let mut wr = enc.write_header().map_err(|e| e.to_string())?;
    wr.write_image_data(&strip).map_err(|e| e.to_string())?;
    Ok(())
}

fn kill_and_reap(child: &mut std::process::Child) {
    let _ = child.kill();
    let _ = child.wait();
}

pub fn bake_cycles_with(
    project: &Project,
    out_root: &Path,
    hooks: BakeHooks<'_>,
) -> Result<CyclesResult, String> {
    let visible = crate::layers::visible_project(project);
    let project = &visible;
    let blender = hooks.blender.clone();
    let options = hooks.options;
    let projection = options.projection;
    let res_dir = resource_dir();
    let script = res_dir.join("blender").join("bake_pedal.py");
    let fonts = res_dir.join("assets").join("fonts");
    let hdri = res_dir.join("assets").join("env").join("studio_small_08_1k.hdr");
    let comps = res_dir.join("assets").join("components");
    if !script.exists() {
        return Err(format!("missing Blender script {}", script.display()));
    }
    let out_dir = out_root.join(slug(&project.name));
    fs::create_dir_all(out_dir.join("sprites")).map_err(|e| e.to_string())?;
    let spec_path = out_dir.join("spec.json");
    fs::write(
        &spec_path,
        serde_json::to_string_pretty(&spec_json_with_options(project, options))
            .map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;

    (hooks.progress)("Launching Cycles renderer (Blender headless, GPU)…".into());
    let mut cmd = std::process::Command::new(&blender);
    cmd.arg("--background")
        .arg("--factory-startup")
        .arg("--python")
        .arg(&script)
        .arg("--")
        .arg("--spec")
        .arg(&spec_path)
        .arg("--out")
        .arg(&out_dir)
        .arg("--fonts")
        .arg(&fonts)
        .arg("--hdri")
        .arg(&hdri)
        .arg("--comps")
        .arg(&comps)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("failed to start Blender: {e}"))?;
    (hooks.on_started)(child.id());
    let stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let err_thread = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        s
    });

    if (hooks.cancelled)() {
        kill_and_reap(&mut child);
        let _ = err_thread.join();
        (hooks.on_finished)();
        return Err("Cancelled".into());
    }

    let reader = BufReader::new(stdout);
    let mut last_lines: Vec<String> = Vec::new();
    let mut cancelled_in_loop = false;
    for line in reader.lines() {
        if (hooks.cancelled)() {
            kill_and_reap(&mut child);
            cancelled_in_loop = true;
            break;
        }
        let line = match line {
            Ok(l) => l,
            Err(_) => break,
        };
        if let Some(p) = line.strip_prefix("PF_PROGRESS ") {
            (hooks.progress)(p.to_string());
        } else if line.starts_with("PF_ERROR") {
            last_lines.push(line);
        } else if line.trim().is_empty() {
            continue;
        } else if last_lines.len() < 400 {
            last_lines.push(line);
        }
    }
    if cancelled_in_loop {
        let _ = err_thread.join();
        (hooks.on_finished)();
        return Err("Cancelled".into());
    }
    let status = match child.wait() {
        Ok(s) => s,
        Err(e) => {
            (hooks.on_finished)();
            return Err(e.to_string());
        }
    };
    (hooks.on_finished)();
    let stderr_text = err_thread.join().unwrap_or_default();
    if (hooks.cancelled)() {
        return Err("Cancelled".into());
    }
    if !status.success() {
        let tail = format!("{}\n{}", last_lines.join("\n"), stderr_text);
        let tail: String = tail.chars().rev().take(3000).collect::<String>().chars().rev().collect();
        return Err(format!("Cycles bake failed:\n{}", tail));
    }

    let ids = part_ids(project);
    let include_background = options.render_background && project.background.visible;
    let has_labels = !project.labels.is_empty();
    let mut files: Vec<String> = vec!["faceplate.png".into(), "pedal-hero.png".into()];
    if include_background {
        files.push("background.png".into());
    }
    if has_labels {
        files.push("labels.png".into());
    }
    let mut json_parts = Vec::new();
    let ppm = px_per_mm(project.enclosure.w, project.enclosure.d);
    for (idx, part) in project.parts.iter().enumerate() {
        let id = &ids[idx];
        match part.kind {
            PartKind::Knob => {
                let frames_dir = out_dir.join("frames").join(id);
                let strip_path = out_dir.join("sprites").join(format!("{}.png", id));
                (hooks.progress)(format!("Assembling filmstrip {} (101 frames)…", part.name));
                assemble_knob_strip(&frames_dir, &strip_path)?;
                let _ = fs::remove_dir_all(&frames_dir);
                files.push(format!("sprites/{}.png", id));
                let cam = asset_camera_projection(project, projection);
                let (cx, cy, frame_f, bw) = sprite_metrics(part, project, &cam)
                    .unwrap_or((part.x * ppm + 512.0, part.z * ppm + 375.0, 64.0, part.size * ppm));
                let frame_logical = frame_f as usize;
                json_parts.push(serde_json::json!({
                    "id": id, "type": "knob", "name": part.name,
                    "x": cx, "y": cy,
                    "diameterUi": bw, "frame": frame_logical,
                    "filmstrip": format!("sprites/{}.png", id), "frames": 101,
                    "defaultValue": part.value,
                    "component": part.component,
                }));
            }
            PartKind::Slider => {
                let frames_dir = out_dir.join("frames").join(id);
                let strip_path = out_dir.join("sprites").join(format!("{}.png", id));
                (hooks.progress)(format!("Assembling filmstrip {} (101 frames)…", part.name));
                assemble_knob_strip(&frames_dir, &strip_path)?;
                let _ = fs::remove_dir_all(&frames_dir);
                files.push(format!("sprites/{}.png", id));
                let cam = asset_camera_projection(project, projection);
                let (cx, cy, frame_f, bw) = sprite_metrics(part, project, &cam)
                    .unwrap_or((part.x * ppm + 512.0, part.z * ppm + 375.0, 96.0, 12.0 * ppm));
                let frame_logical = frame_f as usize;
                json_parts.push(serde_json::json!({
                    "id": id, "type": "slider", "name": part.name,
                    "x": cx, "y": cy,
                    "width": bw, "frame": frame_logical,
                    "filmstrip": format!("sprites/{}.png", id), "frames": 101,
                    "defaultValue": part.value,
                    "component": part.component,
                }));
            }
            PartKind::Toggle | PartKind::Led | PartKind::Footswitch => {
                let cam = asset_camera_projection(project, projection);
                let (cx, cy, frame_f, _) = sprite_metrics(part, project, &cam)
                    .unwrap_or((part.x * ppm + 512.0, part.z * ppm + 375.0, 64.0, 0.0));
                let frame_logical = frame_f as usize;
                files.push(format!("sprites/{}-off.png", id));
                files.push(format!("sprites/{}-on.png", id));
                let t = match part.kind {
                    PartKind::Toggle => "toggle",
                    PartKind::Led => "led",
                    _ => "footswitch",
                };
                json_parts.push(serde_json::json!({
                    "id": id, "type": t, "name": part.name,
                    "x": cx, "y": cy,
                    "frame": frame_logical,
                    "off": format!("sprites/{}-off.png", id), "on": format!("sprites/{}-on.png", id),
                    "defaultOn": part.on,
                }));
            }
            PartKind::Jack => {
                let (jx, jz, wall) = crate::model::jack_placement(part, &project.enclosure);
                json_parts.push(serde_json::json!({
                    "id": id, "type": "jack", "name": part.name,
                    "x": (jx * ppm + 512.0), "y": (jz * ppm + 375.0),
                    "side": wall.as_str(), "wall": wall.as_str(),
                }));
            }
            PartKind::Asset => {
                let bytes = crate::asset::asset_png_bytes(&part.asset_data, part.color)?;
                let assets_dir = out_dir.join("assets");
                fs::create_dir_all(&assets_dir).map_err(|e| e.to_string())?;
                let rel = format!("assets/{}.png", id);
                fs::write(out_dir.join(&rel), &bytes).map_err(|e| e.to_string())?;
                files.push(rel.clone());
                let w_px = part.size * part.asset_aspect.max(0.05) * ppm;
                let h_px = part.size * ppm;
                json_parts.push(serde_json::json!({
                    "id": id, "type": "asset", "name": part.name,
                    "x": (part.x * ppm + 512.0), "y": (part.z * ppm + 375.0),
                    "width": w_px, "height": h_px, "rotation": part.rotation,
                    "image": rel,
                }));
            }
        }
    }
    let _ = fs::remove_dir_all(out_dir.join("frames"));
    let labels_json: Vec<serde_json::Value> = project
        .labels
        .iter()
        .map(|l| {
            let font_path = l
                .font_file
                .as_ref()
                .and_then(|f| crate::font::resolve_path(f))
                .map(|p| p.to_string_lossy().into_owned());
            serde_json::json!({
                "text": l.text, "x": l.x, "z": l.z, "size": l.size,
                "rotation": l.rotation, "gradient": gradient_json(l.gradient.as_ref()),
                "font": l.font,
                "font_file": l.font_file, "font_path": font_path, "font_name": l.font_name,
                "font_weight": l.font_weight, "italic": l.italic, "underline": l.underline,
                "strikethrough": l.strikethrough, "letter_spacing": l.letter_spacing,
                "line_height": l.line_height,
                "text_align": l.text_align.label(), "text_transform": l.text_transform.label(),
            })
        })
        .collect();
    let asset_scale = options.asset_scale();
    let mut layout = serde_json::json!({
        "version": 3,
        "name": project.name,
        "renderer": "Cycles (Blender 4.5, GPU path tracing)",
        "projection": projection.as_str(),
        "hero_camera": { "yaw": options.hero_yaw, "pitch": options.hero_pitch },
        "hero": { "width": options.hero_width, "height": options.hero_height },
        "asset_scale": asset_scale,
        "quality": options.quality.as_str(),
        "canvas": { "width": 1024, "height": 750, "scale": 2.0 * asset_scale },
        "enclosure": {
            "preset": project.enclosure.preset,
            "width": project.enclosure.w, "depth": project.enclosure.d, "height": project.enclosure.h,
            "material": format!("{:?}", project.enclosure.material), "color": project.enclosure.color,
            "gradient": gradient_json(project.enclosure.gradient.as_ref()),
        },
        "assets": {
            "faceplate": "faceplate.png",
            "hero": "pedal-hero.png",
            "background": if include_background { Some("background.png") } else { None },
            "labels": if has_labels { Some("labels.png") } else { None },
            "preview": "preview.html",
        },
        "parts": json_parts,
        "labels": labels_json,
        "lights": lights_json(project),
    });
    crate::preview_html::attach_hit_boxes(&mut layout, &out_dir);
    fs::write(out_dir.join("pedal.json"), serde_json::to_string_pretty(&layout).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    files.push("pedal.json".into());
    (hooks.progress)("Writing interactive plugin preview (preview.html)…".into());
    crate::preview_html::write_preview_html(&layout, &out_dir)?;
    files.push("preview.html".into());
    let _ = fs::remove_file(&spec_path);

    let zip_path = out_dir.join(format!("{}-assets.zip", slug(&project.name)));
    {
        let file = File::create(&zip_path).map_err(|e| e.to_string())?;
        let mut zip = zip::ZipWriter::new(file);
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for f in &files {
            let data = fs::read(out_dir.join(f)).map_err(|e| e.to_string())?;
            zip.start_file(format!("{}/{}", slug(&project.name), f), opts).map_err(|e| e.to_string())?;
            zip.write_all(&data).map_err(|e| e.to_string())?;
        }
        zip.finish().map_err(|e| e.to_string())?;
    }
    let summary = format!("{} parts · {} files · Cycles path traced", project.parts.len(), files.len());
    (hooks.progress)(format!("Done — {}", out_dir.display()));
    Ok(CyclesResult { out_dir, summary, zip_path })
}

/// Bakes the assets with automatic Blender discovery and no cancellation (CLI path).
pub fn bake_cycles(
    project: &Project,
    out_root: &Path,
    progress: &mut dyn FnMut(String),
) -> Result<CyclesResult, String> {
    bake_cycles_with_projection(
        project,
        out_root,
        crate::settings::RenderProjection::Orthographic,
        progress,
    )
}

/// Like `bake_cycles`, with an explicit camera projection.
pub fn bake_cycles_with_projection(
    project: &Project,
    out_root: &Path,
    projection: crate::settings::RenderProjection,
    progress: &mut dyn FnMut(String),
) -> Result<CyclesResult, String> {
    bake_cycles_with_options(
        project,
        out_root,
        crate::settings::RenderOptions::with_projection(projection),
        progress,
    )
}

/// Runs a full bake with explicit render options (hero camera, size and quality).
pub fn bake_cycles_with_options(
    project: &Project,
    out_root: &Path,
    options: crate::settings::RenderOptions,
    progress: &mut dyn FnMut(String),
) -> Result<CyclesResult, String> {
    let blender = find_blender().ok_or_else(|| {
        "Blender not found. Install Blender (its Cycles renderer is used for final renders) or set PEDAL_FORGE_BLENDER.".to_string()
    })?;
    let never = || false;
    let mut noop_started = |_pid: u32| {};
    let mut noop_finished = || {};
    let hooks = BakeHooks {
        blender,
        options,
        progress,
        cancelled: &never,
        on_started: &mut noop_started,
        on_finished: &mut noop_finished,
    };
    bake_cycles_with(project, out_root, hooks)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::default_project;

    #[test]
    fn resource_dir_contains_bake_script() {
        let dir = resource_dir();
        assert!(dir.join("blender").join("bake_pedal.py").exists(), "resource dir was {}", dir.display());
    }

    #[test]
    fn find_blender_with_prefers_existing_override() {
        let exe = std::env::current_exe().unwrap();
        assert_eq!(find_blender_with(Some(&exe)), Some(exe.clone()));
        // A non-existent override falls through to normal discovery without panicking.
        let missing = Path::new("/definitely/not/a/real/blender-binary-xyz");
        let _ = find_blender_with(Some(missing));
    }

    #[test]
    fn set_resource_dir_rejects_dirs_without_script() {
        // Must not override the valid discovered resource dir.
        set_resource_dir(PathBuf::from("/tmp"));
        let dir = resource_dir();
        assert!(dir.join("blender").join("bake_pedal.py").exists());
    }

    #[test]
    fn preflight_reports_missing_blender_clearly() {
        // Either real discovery finds a Blender (then preflight succeeds) or the
        // error carries a clear human-readable message.
        let missing = Path::new("/definitely/not/a/real/blender-binary-xyz");
        match preflight(Some(missing)) {
            Ok(path) => assert!(path.exists()),
            Err(e) => assert!(e.contains("Blender not found") || e.contains("Missing"), "unexpected error: {e}"),
        }
    }

    #[test]
    fn spec_has_angled_sprite_windows() {
        let p = default_project();
        let spec = spec_json(&p);
        let parts = spec["parts"].as_array().unwrap();
        let knob = parts.iter().find(|x| x["kind"] == "Knob").unwrap();
        let fs = parts.iter().find(|x| x["kind"] == "Footswitch").unwrap();
        // Footswitch sits lower on screen than the knobs in the angled camera.
        assert!(fs["sprite_y"].as_f64().unwrap() > knob["sprite_y"].as_f64().unwrap() + 100.0);
        // Every dynamic part carries a projected centre and square frame window.
        for kind in ["Knob", "Toggle", "Led", "Footswitch"] {
            let part = parts.iter().find(|x| x["kind"] == kind).unwrap();
            let frame = part["frame_logical"].as_f64().unwrap();
            assert!((24.0..=420.0).contains(&frame), "{kind} frame {frame}");
            assert_eq!(frame % 2.0, 0.0);
            assert!(part["sprite_x"].as_f64().unwrap().is_finite());
            assert!(part["sprite_y"].as_f64().unwrap().is_finite());
        }
        // Camera used for the assets matches the preview camera orientation (ortho default).
        let cam = asset_camera(&p);
        assert!(!cam.top);
        assert!(cam.ortho);
        assert!((cam.fwd[1] + 72.0_f32.to_radians().sin()).abs() < 0.2);
    }

    #[test]
    fn orthographic_spec_uses_the_ortho_camera_and_sprite_windows() {
        use crate::settings::RenderProjection;
        let p = default_project();
        let ortho = spec_json(&p);
        assert_eq!(ortho["projection"], "orthographic");
        let persp = spec_json_with_projection(&p, RenderProjection::Perspective);
        assert_eq!(persp["projection"], "perspective");

        let cam = asset_camera_projection(&p, RenderProjection::Orthographic);
        assert!(cam.ortho);
        assert!(cam.ortho_half_w > cam.ortho_half_h);

        let find = |spec: &serde_json::Value, kind: &str| {
            spec["parts"].as_array().unwrap().iter().find(|x| x["kind"] == kind).unwrap().clone()
        };
        let knob_o = find(&ortho, "Knob");
        let knob_p = find(&persp, "Knob");
        // Orthographic framing is different from perspective, but still valid.
        let frame = knob_o["frame_logical"].as_f64().unwrap();
        assert!((24.0..=420.0).contains(&frame));
        assert_eq!(frame % 2.0, 0.0);
        assert!(knob_o["sprite_x"].as_f64().unwrap().is_finite());
        assert!(knob_o["sprite_y"].as_f64().unwrap().is_finite());
        assert!(
            knob_o["sprite_y"].as_f64().unwrap() != knob_p["sprite_y"].as_f64().unwrap()
                || knob_o["frame_logical"].as_f64().unwrap() != knob_p["frame_logical"].as_f64().unwrap()
        );
    }

    #[test]
    fn spec_carries_hero_options_and_defaults() {
        use crate::settings::{RenderOptions, RenderProjection, RenderQuality, Settings};
        let p = default_project();
        let defaults = spec_json(&p);
        assert_eq!(defaults["hero_camera"]["yaw"], 0.0);
        assert_eq!(defaults["hero_camera"]["pitch"], 72.0);
        assert_eq!(defaults["hero"]["width"], 1200);
        assert_eq!(defaults["hero"]["height"], 900);
        assert_eq!(defaults["asset_scale"], 1.0);
        assert_eq!(defaults["quality"], "standard");

        let options = RenderOptions::from_settings(&Settings {
            render_projection: RenderProjection::Orthographic,
            render_yaw: -45.0,
            render_pitch: 30.0,
            render_width: 2400,
            render_height: 1800,
            render_quality: RenderQuality::High,
            ..Default::default()
        });
        let custom = spec_json_with_options(&p, options);
        assert_eq!(custom["projection"], "orthographic");
        assert_eq!(custom["hero_camera"]["yaw"], -45.0);
        assert_eq!(custom["hero_camera"]["pitch"], 30.0);
        assert_eq!(custom["hero"]["width"], 2400);
        assert_eq!(custom["hero"]["height"], 1800);
        assert_eq!(custom["asset_scale"], 2.0);
        assert_eq!(custom["quality"], "high");
        // Hero options must not move the canonical sprite windows.
        let knob_default = defaults["parts"].as_array().unwrap().iter().find(|x| x["kind"] == "Knob").unwrap();
        let knob_custom = custom["parts"].as_array().unwrap().iter().find(|x| x["kind"] == "Knob").unwrap();
        assert_eq!(knob_default["sprite_x"], knob_custom["sprite_x"]);
        assert_eq!(knob_default["sprite_y"], knob_custom["sprite_y"]);
    }

    #[test]
    fn slug_and_part_ids_are_stable() {
        let p = default_project();
        let ids = part_ids(&p);
        assert_eq!(ids.len(), p.parts.len());
        assert_eq!(ids[0], "drive");
        assert_eq!(ids[3], "status-led");
        assert_eq!(ids[6], "jack-in");
        assert_eq!(ids[7], "jack-out");
        let spec = spec_json(&p);
        assert_eq!(spec["parts"].as_array().unwrap().len(), p.parts.len());
        assert_eq!(spec["enclosure"]["w"], 60.5);
    }

    #[test]
    fn hidden_layers_are_omitted_from_the_cycles_spec() {
        let mut p = default_project();
        p.parts[0].visible = false;
        if let crate::model::LayerNode::Group { group } = &mut p.layers[1] {
            group.visible = false;
        }
        let spec = spec_json(&p);
        assert_eq!(spec["parts"].as_array().unwrap().len(), p.parts.len() - 1);
        assert!(spec["labels"].as_array().unwrap().is_empty());
    }

    #[test]
    fn spec_includes_entity_gradients_and_part_frames() {
        let mut p = default_project();
        let base = spec_json(&p);
        assert!(base["enclosure"]["gradient"].is_null());
        assert!(base["parts"][0]["color_gradient"].is_null());
        assert!(base["parts"][0]["aux_gradient"].is_null());
        assert!(base["labels"][0]["gradient"].is_null());

        let gradient = crate::model::Gradient {
            kind: crate::model::GradientKind::Linear,
            angle: 180.0,
            stops: vec![
                crate::model::GradientStop { position: 0.0, color: [1.0, 0.0, 0.0] },
                crate::model::GradientStop { position: 100.0, color: [0.0, 0.0, 1.0] },
            ],
        };
        p.enclosure.gradient = Some(gradient.clone());
        p.parts[0].color_gradient = Some(gradient.clone());
        p.parts[0].aux_gradient = Some(gradient.clone());
        p.labels[0].gradient = Some(gradient);

        let spec = spec_json(&p);
        assert_eq!(spec["enclosure"]["gradient"]["kind"], "linear");
        assert_eq!(spec["parts"][0]["color_gradient"]["stops"].as_array().unwrap().len(), 2);
        assert_eq!(spec["parts"][0]["aux_gradient"]["angle"], 180.0);
        assert!(spec["parts"][0]["gradient_frame"]["hx"].as_f64().unwrap() > 0.0);
        assert!(spec["parts"][0]["gradient_frame"]["hz"].as_f64().unwrap() > 0.0);
        assert_eq!(spec["labels"][0]["gradient"]["kind"], "linear");
    }

    #[test]
    fn spec_includes_label_typography_fields() {
        let mut p = default_project();
        let spec = spec_json(&p);
        let label = &spec["labels"][0];
        assert!(label.get("font_file").is_some());
        assert!(label["font_file"].is_null());
        assert!(label.get("font_path").is_some());
        assert!(label["font_path"].is_null());
        assert!(label.get("font_name").is_some());
        assert_eq!(label["font_weight"], 0);
        assert_eq!(label["italic"], false);
        assert_eq!(label["underline"], false);
        assert_eq!(label["strikethrough"], false);
        assert_eq!(label["letter_spacing"], 0.0);
        assert!((label["line_height"].as_f64().unwrap() - 1.2).abs() < 1e-5);
        assert_eq!(label["text_align"], "Center");
        assert_eq!(label["text_transform"], "None");

        p.labels[0].font_file = Some("font-missing-typography-test.ttf".into());
        p.labels[0].font_name = Some("Test Font".into());
        p.labels[0].font_weight = 600;
        p.labels[0].italic = true;
        p.labels[0].underline = true;
        p.labels[0].strikethrough = true;
        p.labels[0].letter_spacing = 0.15;
        p.labels[0].line_height = 1.5;
        p.labels[0].text_align = crate::model::TextAlign::Left;
        p.labels[0].text_transform = crate::model::TextTransform::Uppercase;
        let custom = spec_json(&p);
        let label = &custom["labels"][0];
        assert_eq!(label["font_file"], "font-missing-typography-test.ttf");
        assert!(label["font_path"].is_null());
        assert_eq!(label["font_name"], "Test Font");
        assert_eq!(label["font_weight"], 600);
        assert_eq!(label["italic"], true);
        assert_eq!(label["underline"], true);
        assert_eq!(label["strikethrough"], true);
        assert!((label["letter_spacing"].as_f64().unwrap() - 0.15).abs() < 1e-5);
        assert_eq!(label["line_height"], 1.5);
        assert_eq!(label["text_align"], "Left");
        assert_eq!(label["text_transform"], "Uppercase");
    }

    #[test]
    fn spec_includes_background_defaults_and_resolved_image() {
        let mut p = default_project();
        let spec = spec_json(&p);
        let bg = &spec["background"];
        assert!(bg.get("mode").is_none());
        assert!(bg.get("top").is_none());
        assert!(bg.get("bottom").is_none());
        assert!(bg.get("floor_color").is_none());
        assert_eq!(bg["floor"], true);
        assert_eq!(bg["visible"], true);
        assert_eq!(spec["render_background"], true);
        assert!((bg["shadow"].as_f64().unwrap() - 0.65).abs() < 1e-6);
        let color = bg["color"].as_array().unwrap();
        assert!((color[0].as_f64().unwrap() - 22.0 / 255.0).abs() < 1e-6);
        assert!((color[1].as_f64().unwrap() - 26.0 / 255.0).abs() < 1e-6);
        assert!((color[2].as_f64().unwrap() - 34.0 / 255.0).abs() < 1e-6);
        assert!(bg["image"].is_null());
        assert!(bg["gradient"].is_null());

        p.background.gradient = Some(crate::model::BackgroundGradient {
            kind: crate::model::GradientKind::Radial,
            angle: 135.0,
            stops: vec![
                crate::model::GradientStop { position: 0.0, color: [0.8, 0.2, 0.1] },
                crate::model::GradientStop { position: 100.0, color: [0.1, 0.2, 0.9] },
            ],
        });
        let with_gradient = spec_json(&p);
        let gradient = &with_gradient["background"]["gradient"];
        assert_eq!(gradient["kind"], "radial");
        assert!((gradient["angle"].as_f64().unwrap() - 135.0).abs() < 1e-6);
        let stops = gradient["stops"].as_array().unwrap();
        assert_eq!(stops.len(), 2);
        assert!((stops[0]["position"].as_f64().unwrap() - 0.0).abs() < 1e-6);
        assert_eq!(stops[0]["color"].as_array().unwrap().len(), 3);
        assert!((stops[0]["color"][0].as_f64().unwrap() - 0.8).abs() < 1e-6);
        assert!((stops[1]["position"].as_f64().unwrap() - 100.0).abs() < 1e-6);
        assert!((stops[1]["color"][2].as_f64().unwrap() - 0.9).abs() < 1e-6);

        // A managed image that is missing resolves to null.
        p.background.image = Some(crate::model::EnclosureArt {
            file: "art-definitely-missing-bg.png".into(),
            name: "backdrop.png".into(),
            width: 320,
            height: 200,
            fit: crate::model::ArtFit::Contain,
            rotation: 90,
            wrap_sides: false,
            offset_x: 0.0,
            offset_y: 0.0,
            scale: 1.0,
        });
        let missing = spec_json(&p);
        assert!(missing["background"]["image"].is_null());

        // An existing managed image includes its absolute path and placement.
        let file_name = format!("art-pf-bgtest-{}.png", std::process::id());
        p.background.image.as_mut().unwrap().file = file_name.clone();
        let mut resolved = false;
        for _ in 0..80 {
            let dir = crate::art::artwork_dir();
            let _ = fs::create_dir_all(&dir);
            let file_path = dir.join(&file_name);
            let _ = fs::write(&file_path, b"png");
            let spec = spec_json(&p);
            if let Some(path) = spec["background"]["image"]["path"].as_str() {
                assert!(Path::new(path).is_file());
                assert_eq!(spec["background"]["image"]["fit"], "Contain");
                assert_eq!(spec["background"]["image"]["rotation"], 90);
                assert_eq!(spec["background"]["image"]["width"], 320);
                assert_eq!(spec["background"]["image"]["height"], 200);
                let _ = fs::remove_file(&file_path);
                let _ = fs::remove_file(path);
                resolved = true;
                break;
            }
            let _ = fs::remove_file(&file_path);
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        assert!(resolved, "background image path did not resolve");

        let mut options = crate::settings::RenderOptions::default();
        options.render_background = false;
        let without_bg = spec_json_with_options(&p, options);
        assert_eq!(without_bg["render_background"], false);
    }
}

