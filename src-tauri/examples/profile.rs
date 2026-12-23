//! Ad-hoc micro-benchmark harness for profiling the Pedal Forge core.
//! Run with: cargo run --release --example profile -- [filter]

use std::hint::black_box;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use pedal_forge_lib::actions::{apply, pick, Action};
use pedal_forge_lib::model::{default_project, LightKind, PartKind, Project};
use pedal_forge_lib::preview::{render_preview, RenderRequest};
use pedal_forge_lib::settings::RenderProjection;
use pedal_forge_lib::{actions, art, asset, cycles, preview_html, raster, symbols, templates};

fn bench<F: FnMut() -> R, R>(name: &str, iters: usize, filter: &str, mut f: F) -> Duration {
    if !filter.is_empty() && !name.contains(filter) {
        return Duration::ZERO;
    }
    // Warm up caches.
    black_box(f());
    let mut best = Duration::MAX;
    let rounds = 3;
    for _ in 0..rounds {
        let t0 = Instant::now();
        for _ in 0..iters {
            black_box(f());
        }
        let elapsed = t0.elapsed() / iters as u32;
        if elapsed < best {
            best = elapsed;
        }
    }
    println!("{name:<52} {:>9.3} ms/op  ({iters} iters, best of {rounds})", best.as_secs_f64() * 1000.0);
    best
}

fn demo_components(mut project: Project) -> Project {
    let swaps: [(u64, &str); 6] = [
        (1, "grayhill-947705-017"),
        (2, "nkk-mrk112-a"),
        (3, "rotary-switch-knob"),
        (4, "led-bezel-square-5mm"),
        (5, "mts-102-a2"),
        (6, "3pdt-led-footswitch"),
    ];
    for (id, component) in swaps {
        if let Ok(next) = apply(&project, &Action::SetComponent { id, component: component.to_string() }) {
            project = next;
        }
    }
    project
}

fn with_symbol(project: Project) -> Project {
    apply(
        &project,
        &Action::AddSymbol { id: "jack-in".into(), x: Some(0.0), z: Some(0.0) },
    )
    .unwrap_or(project)
}

fn with_light(project: Project) -> Project {
    apply(
        &project,
        &Action::AddLight { kind: LightKind::Point, x: Some(0.0), z: Some(0.0) },
    )
    .unwrap_or(project)
}

fn render_req(project: &Project, width: u32, view3d: bool) -> RenderRequest {
    RenderRequest {
        project: project.clone(),
        view_3d: view3d,
        width,
        height: 0,
        yaw: None,
        pitch: None,
        orthographic: true,
    }
}

fn sample_layout() -> serde_json::Value {
    serde_json::json!({
        "version": 3,
        "name": "Velvet Drive",
        "renderer": "Cycles (Blender 4.5, GPU path tracing)",
        "projection": "orthographic",
        "quality": "standard",
        "canvas": { "width": 1024, "height": 750, "scale": 2.0 },
        "enclosure": { "width": 60.5, "depth": 112.0, "height": 31.0 },
        "assets": {
            "faceplate": "faceplate.png",
            "hero": "pedal-hero.png",
            "background": "background.png",
            "labels": "labels.png"
        },
        "parts": [
            { "id": "drive", "type": "knob", "name": "Drive", "x": 300.0, "y": 200.0, "diameterUi": 160.0, "frame": 180, "filmstrip": "sprites/drive.png", "frames": 101, "defaultValue": 0.58, "component": "" },
            { "id": "tone", "type": "knob", "name": "Tone", "x": 500.0, "y": 200.0, "diameterUi": 140.0, "frame": 180, "filmstrip": "sprites/tone.png", "frames": 101, "defaultValue": 0.46, "component": "" },
            { "id": "level", "type": "knob", "name": "Level", "x": 700.0, "y": 200.0, "diameterUi": 160.0, "frame": 180, "filmstrip": "sprites/level.png", "frames": 101, "defaultValue": 0.64, "component": "" },
            { "id": "slider", "type": "slider", "name": "Level", "x": 700.0, "y": 420.0, "width": 40.0, "frame": 160, "filmstrip": "sprites/level.png", "frames": 101, "defaultValue": 0.5, "component": "slidepot-60mm-alps" },
            { "id": "status-led", "type": "led", "name": "Status LED", "x": 520.0, "y": 300.0, "frame": 160, "off": "sprites/status-led-off.png", "on": "sprites/status-led-on.png", "defaultOn": true },
            { "id": "switch", "type": "toggle", "name": "Switch", "x": 520.0, "y": 150.0, "frame": 160, "off": "sprites/switch-off.png", "on": "sprites/switch-on.png", "defaultOn": false },
            { "id": "footswitch", "type": "footswitch", "name": "Footswitch", "x": 512.0, "y": 550.0, "frame": 220, "off": "sprites/footswitch-off.png", "on": "sprites/footswitch-on.png", "defaultOn": false },
            { "id": "jack-in", "type": "jack", "name": "Input", "x": 512.0, "y": 50.0, "side": "top", "wall": "top" }
        ]
    })
}

fn write_test_png(path: &std::path::Path, w: u32, h: u32) {
    if path.exists() {
        return;
    }
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let file = std::fs::File::create(path).unwrap();
    let mut enc = png::Encoder::new(std::io::BufWriter::new(file), w, h);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    let mut data = vec![0u8; (w * h * 4) as usize];
    // opaque circle-ish blob in the middle
    for y in (h / 4)..(3 * h / 4) {
        for x in (w / 4)..(3 * w / 4) {
            let i = ((y * w + x) * 4) as usize;
            data[i] = 200;
            data[i + 1] = 100;
            data[i + 2] = 50;
            data[i + 3] = 255;
        }
    }
    enc.write_header().unwrap().write_image_data(&data).unwrap();
}

fn main() {
    let filter: String = std::env::args().skip(1).find(|a| !a.starts_with("--")).unwrap_or_default();
    // Isolate settings/art/font side effects from the real user home.
    let home = PathBuf::from("/tmp/opencode/profhome");
    let _ = std::fs::create_dir_all(&home);
    std::env::set_var("HOME", &home);

    let default = default_project();
    let components = demo_components(default.clone());
    let all_templates = templates::templates();
    let grid = all_templates
        .iter()
        .find(|t| t.id == "grid-6-knob-3x2")
        .map(|t| t.project.clone())
        .unwrap_or_else(|| default.clone());
    let sliders = all_templates
        .iter()
        .find(|t| t.id == "six-band-sliders")
        .map(|t| t.project.clone())
        .unwrap_or_else(|| grid.clone());
    let feature = with_light(with_symbol(grid.clone()));

    println!("--- project sizes ---");
    for (name, p) in [("default", &default), ("components", &components), ("grid", &grid), ("sliders", &sliders), ("feature", &feature)] {
        let json = serde_json::to_vec(p).unwrap();
        let scene = raster::build_scene(p);
        println!(
            "{name:<12} parts={:<3} labels={:<3} lights={:<2} tris={} mats={} json={} bytes",
            p.parts.len(), p.labels.len(), p.lights.len(), scene.tris.len(), scene.mats.len(), json.len()
        );
    }

    println!("\n--- bootstrap / templates / symbols ---");
    bench("bootstrap_payload", 3, &filter, || {
        let b = pedal_forge_lib::bootstrap_payload(false, true);
        serde_json::to_vec(&b).unwrap()
    });
    bench("templates::templates()", 20, &filter, || templates::templates());
    bench("symbols::library()", 100, &filter, || symbols::library());
    bench("templates JSON+parts access", 20, &filter, || {
        let t = templates::templates();
        let n: usize = t.iter().map(|x| x.project.parts.len() + x.project.labels.len() + x.project.layers.len()).sum();
        black_box(n)
    });

    println!("\n--- json (IPC payloads) ---");
    for (name, p) in [("default", &default), ("grid", &grid), ("feature", &feature)] {
        bench(&format!("serde_json::to_vec {name}"), 200, &filter, || serde_json::to_vec(p).unwrap());
        let bytes = serde_json::to_vec(p).unwrap();
        bench(&format!("serde_json::from_slice {name}"), 200, &filter, || {
            serde_json::from_slice::<Project>(&bytes).unwrap()
        });
    }

    println!("\n--- actions (clone + apply) ---");
    for (name, p) in [("default", &default), ("grid", &grid), ("feature", &feature)] {
        let part_id = p.parts[0].id;
        let label_id = p.labels.first().map(|l| l.id).unwrap_or(0);
        let light_id = p.lights.first().map(|l| l.id).unwrap_or(0);
        bench(&format!("apply MovePart  {name}"), 300, &filter, || {
            apply(p, &Action::MovePart { id: part_id, x: 1.5, z: 2.5 }).unwrap()
        });
        bench(&format!("apply UpdatePart {name}"), 300, &filter, || {
            apply(p, &Action::UpdatePart { id: part_id, patch: actions::PartPatch { value: Some(0.42), ..Default::default() } }).unwrap()
        });
        if !p.labels.is_empty() {
            bench(&format!("apply UpdateLabel {name}"), 300, &filter, || {
                apply(p, &Action::UpdateLabel { id: label_id, patch: actions::LabelPatch { text: Some("CHANGED".into()), ..Default::default() } }).unwrap()
            });
        }
        if !p.lights.is_empty() {
            bench(&format!("apply UpdateLight {name}"), 300, &filter, || {
                apply(p, &Action::UpdateLight { id: light_id, patch: actions::LightPatch { power: Some(42.0), ..Default::default() } }).unwrap()
            });
        }
        bench(&format!("apply SetEnclosure {name}"), 300, &filter, || {
            apply(p, &Action::SetEnclosure { patch: actions::EnclosurePatch { color: Some([0.2, 0.3, 0.4]), ..Default::default() } }).unwrap()
        });
        bench(&format!("apply AddPart {name}"), 300, &filter, || {
            apply(p, &Action::AddPart { kind: PartKind::Knob, x: Some(0.0), z: Some(0.0) }).unwrap()
        });
        bench(&format!("apply AddLight {name}"), 300, &filter, || {
            apply(p, &Action::AddLight { kind: LightKind::Point, x: Some(0.0), z: Some(0.0) }).unwrap()
        });
        bench(&format!("pick top {name}"), 1000, &filter, || {
            pick(p, 0.5, 0.5)
        });
    }

    println!("\n--- scene build ---");
    for (name, p) in [
        ("default", &default),
        ("components", &components),
        ("grid", &grid),
        ("sliders", &sliders),
        ("feature", &feature),
    ] {
        bench(&format!("build_scene {name}"), 100, &filter, || {
            let s = raster::build_scene(p);
            s.tris.len()
        });
    }

    println!("\n--- preview render ---");
    for (name, p) in [
        ("default", &default),
        ("components", &components),
        ("grid", &grid),
        ("sliders", &sliders),
        ("feature", &feature),
    ] {
        bench(&format!("render_preview 512 3d {name}"), 20, &filter, || {
            render_preview(&render_req(p, 512, true)).unwrap()
        });
        bench(&format!("render_preview 1024 3d {name}"), 10, &filter, || {
            render_preview(&render_req(p, 1024, true)).unwrap()
        });
        bench(&format!("render_preview 512 top {name}"), 20, &filter, || {
            render_preview(&render_req(p, 512, false)).unwrap()
        });
    }
    bench("render_preview 1024 3d default (yaw 35)", 10, &filter, || {
        let mut r = render_req(&default, 1024, true);
        r.yaw = Some(35.0);
        r.pitch = Some(55.0);
        render_preview(&r).unwrap()
    });
    let mut orbit_yaw = 0.0f32;
    bench("ORBIT_grid_512_3d", 20, &filter, || {
        orbit_yaw = (orbit_yaw + 37.0) % 360.0;
        let mut r = render_req(&grid, 512, true);
        r.yaw = Some(orbit_yaw);
        r.pitch = Some(72.0);
        render_preview(&r).unwrap()
    });
    bench("raster render_ex_orbit 512 alloc", 20, &filter, || {
        let (rgba, _cam, depth) = raster::render_ex_orbit(&default, 512, 375, true, 0.0, 72.0, true);
        (rgba.len(), depth.len())
    });

    println!("\n--- preview labels / assets metadata ---");
    // The feature project has a symbol asset + lights + labels.
    bench("render_preview feature 512 (labels+asset)", 20, &filter, || {
        render_preview(&render_req(&feature, 512, true)).unwrap()
    });

    println!("\n--- preview html ---");
    let dir = PathBuf::from("/tmp/opencode/prof-html");
    let layout = sample_layout();
    for name in [
        "sprites/status-led-off.png",
        "sprites/switch-off.png",
        "sprites/footswitch-off.png",
        "sprites/switch-on.png",
    ] {
        write_test_png(&dir.join(name), 256, 256);
    }
    bench("attach_hit_boxes (4 png sprites)", 30, &filter, || {
        let mut l = layout.clone();
        preview_html::attach_hit_boxes(&mut l, &dir);
        l
    });
    bench("render_preview_html", 100, &filter, || {
        preview_html::render_preview_html(&layout).unwrap()
    });

    println!("\n--- assets ---");
    let loaded = asset::svg_to_loaded_asset(
        "jack-in",
        &symbols::symbol_svg(symbols::symbol_def("jack-in").unwrap()),
    ).unwrap();
    println!("symbol svg data url len = {}", loaded.data_url.len());
    bench("colored_asset_data_url (svg)", 500, &filter, || {
        asset::colored_asset_data_url(&loaded.data_url, [0.2, 0.6, 0.3])
    });
    bench("asset_png_bytes (svg -> raster)", 5, &filter, || {
        asset::asset_png_bytes(&loaded.data_url, [0.2, 0.6, 0.3]).unwrap()
    });

    println!("\n--- art ---");
    bench("art::wrap_template_png 1590B", 5, &filter, || {
        art::wrap_template_png(60.5, 112.0, 31.0).unwrap()
    });

    println!("\n--- cycles spec ---");
    for (name, p) in [("default", &default), ("grid", &grid), ("feature", &feature)] {
        bench(&format!("cycles spec_json {name}"), 10, &filter, || {
            let spec = cycles::spec_json_with_projection(p, RenderProjection::Orthographic);
            serde_json::to_vec(&spec).unwrap()
        });
    }

    // Suppress unused warnings.
    let _ = default_project;
    let _ = bench::<fn() -> (), ()>;
}
