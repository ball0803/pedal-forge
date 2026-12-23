//! Deterministic output-hash matrix for verifying optimizations preserve behavior.
//! Run: cargo run --release --example verify

use pedal_forge_lib::actions::{apply, Action};
use pedal_forge_lib::model::{
    default_project, ArtFit, Gradient, GradientKind, GradientStop, LightKind, Project,
};
use pedal_forge_lib::preview::{decode_preview, render_preview, RenderRequest};
use pedal_forge_lib::settings::RenderProjection;
use pedal_forge_lib::{art, cycles, templates};

fn fnv(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn hash_preview(project: &Project, width: u32, view3d: bool, yaw: Option<f32>, pitch: Option<f32>, ortho: bool) -> String {
    let req = RenderRequest {
        project: project.clone(),
        view_3d: view3d,
        width,
        height: 0,
        yaw,
        pitch,
        orthographic: ortho,
    };
    let bytes = render_preview(&req).unwrap();
    let (mut meta, pixels) = decode_preview(&bytes).unwrap();
    meta.render_ms = 0.0;
    let meta_json = serde_json::to_vec(&meta).unwrap();
    format!("{:016x}/{:016x}/{}", fnv(&meta_json), fnv(pixels), meta.labels.len())
}

fn write_png_bytes(w: u32, h: u32) -> Vec<u8> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut data = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let i = ((y * w + x) * 4) as usize;
                let fx = x as f32 / w as f32;
                let fy = y as f32 / h as f32;
                data[i] = (fx * 255.0) as u8;
                data[i + 1] = (fy * 255.0) as u8;
                data[i + 2] = (((x / 8 + y / 8) % 2) * 200) as u8;
                data[i + 3] = if (x as i32 - w as i32 / 2).pow(2) + (y as i32 - h as i32 / 2).pow(2)
                    < (w.min(h) as i32 / 2).pow(2)
                {
                    255
                } else {
                    0
                };
            }
        }
        enc.write_header().unwrap().write_image_data(&data).unwrap();
    }
    out
}

fn gradients(mut project: Project) -> Project {
    let line = Gradient {
        kind: GradientKind::Linear,
        angle: 35.0,
        stops: vec![
            GradientStop { position: 0.0, color: [0.15, 0.55, 0.35] },
            GradientStop { position: 40.0, color: [0.85, 0.65, 0.2] },
            GradientStop { position: 100.0, color: [0.2, 0.15, 0.45] },
        ],
    };
    let radial = Gradient {
        kind: GradientKind::Radial,
        angle: 0.0,
        stops: vec![
            GradientStop { position: 0.0, color: [0.9, 0.85, 0.7] },
            GradientStop { position: 100.0, color: [0.05, 0.08, 0.15] },
        ],
    };
    project = apply(&project, &Action::SetBackgroundGradient { gradient: Some(radial) }).unwrap();
    project = apply(&project, &Action::SetEnclosureGradient { gradient: Some(line) }).unwrap();
    project
}

fn artwork(project: Project) -> Project {
    let bytes = write_png_bytes(96, 64);
    let imported = art::import_bytes("verify.png", &bytes).unwrap();
    let mut imported = imported;
    imported.rotation = 90;
    imported.fit = ArtFit::Cover;
    let p = apply(&project, &Action::SetEnclosureArt { art: imported.clone() }).unwrap();
    let mut bg = imported;
    bg.wrap_sides = false;
    bg.fit = ArtFit::Contain;
    apply(&p, &Action::SetBackgroundImage { art: bg }).unwrap()
}

fn main() {
    let _ = std::fs::remove_dir_all("/tmp/opencode/verify-art");
    std::env::set_var("PEDAL_FORGE_ARTWORK_DIR", "/tmp/opencode/verify-art");
    std::env::set_var("HOME", "/tmp/opencode/profhome");
    let _ = std::fs::create_dir_all("/tmp/opencode/profhome");

    let templates = templates::templates();
    println!("templates-json {:016x}", fnv(&serde_json::to_vec(&templates).unwrap()));

    for t in &templates {
        let p = &t.project;
        println!(
            "tpl:{:<18} 320:3d {}",
            t.id,
            hash_preview(p, 320, true, None, None, true)
        );
        println!("tpl:{:<18} 512:top {}", t.id, hash_preview(p, 512, false, None, None, true));
    }
    for id in ["blank", "mini-1-knob", "triangle-3-knob", "grid-6-knob-3x2", "six-band-sliders", "dual-footswitch"] {
        if let Some(t) = templates.iter().find(|t| t.id == id) {
            println!("tpl:{:<18} 1024:3d {}", id, hash_preview(&t.project, 1024, true, None, None, true));
            println!(
                "tpl:{:<18} 1024:persp35/55 {}",
                id,
                hash_preview(&t.project, 1024, true, Some(35.0), Some(55.0), false)
            );
            println!(
                "tpl:{:<18} 512:ortho-60/20 {}",
                id,
                hash_preview(&t.project, 512, true, Some(-60.0), Some(20.0), true)
            );
            println!("tpl:{:<18} 512:bottom {}", id, hash_preview(&t.project, 512, true, Some(0.0), Some(-72.0), true));
            println!("tpl:{:<18} 512:side {}", id, hash_preview(&t.project, 512, true, Some(90.0), Some(10.0), true));
        }
    }

    let default = default_project();
    let mut light_project = default.clone();
    light_project = apply(&light_project, &Action::AddLight { kind: LightKind::Point, x: Some(0.0), z: Some(0.0) }).unwrap();
    light_project = apply(&light_project, &Action::AddLight { kind: LightKind::Sun, x: Some(0.0), z: Some(0.0) }).unwrap();
    light_project = apply(&light_project, &Action::AddLight { kind: LightKind::Spot, x: Some(20.0), z: Some(-15.0) }).unwrap();
    light_project = apply(&light_project, &Action::AddLight { kind: LightKind::Area, x: Some(-20.0), z: Some(10.0) }).unwrap();
    let mut symbol_project = apply(
        &default,
        &Action::AddSymbol { id: "jack-in".into(), x: Some(5.0), z: Some(10.0) },
    )
    .unwrap();
    symbol_project = apply(
        &symbol_project,
        &Action::AddSymbol { id: "arrow-right".into(), x: Some(-10.0), z: Some(20.0) },
    )
    .unwrap();
    let grad_project = gradients(light_project.clone());
    let art_project = artwork(default.clone());

    for (name, p) in [
        ("default", &default),
        ("lights", &light_project),
        ("symbols", &symbol_project),
        ("gradients", &grad_project),
        ("artwork", &art_project),
    ] {
        println!("scene:{name:<12} 512:3d {}", hash_preview(p, 512, true, None, None, true));
        println!("scene:{name:<12} 512:top {}", hash_preview(p, 512, false, None, None, true));
        println!(
            "scene:{name:<12} 512:persp35/55 {}",
            hash_preview(p, 512, true, Some(35.0), Some(55.0), false)
        );
        println!(
            "scene:{name:<12} 1024:3d {}",
            hash_preview(p, 1024, true, None, None, true)
        );
    }

    // Non-raster outputs that share the core.
    println!("wrap-template {:016x}", fnv(&art::wrap_template_png(60.5, 112.0, 31.0).unwrap()));
    for (name, p) in [("default", &default), ("grid", &templates[5].project)] {
        let spec = cycles::spec_json_with_projection(p, RenderProjection::Orthographic);
        println!("cycles-spec:{name} {:016x}", fnv(&serde_json::to_vec(&spec).unwrap()));
    }
}
