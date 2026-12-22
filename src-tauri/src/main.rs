use std::path::PathBuf;
use std::time::Instant;

use pedal_forge_lib::actions::{apply, Action};
use pedal_forge_lib::cycles;
use pedal_forge_lib::model::{default_project, Project};
use pedal_forge_lib::raster;

fn arg_val(args: &[String], key: &str) -> Option<String> {
    args.iter().position(|a| a == key).and_then(|i| args.get(i + 1).cloned())
}

/// The default pedal, optionally swapped to the CAD component models / demo assets for CLI tests.
fn demo_project(args: &[String]) -> Project {
    let mut project = default_project();
    let patch = |p: Project, id: u64, patch: pedal_forge_lib::actions::PartPatch| -> Project {
        apply(&p, &Action::UpdatePart { id, patch }).unwrap_or(p)
    };
    if args.iter().any(|a| a == "--demo-components") {
        let swaps: [(u64, &str); 6] = [
            (1, "grayhill-947705-017"),
            (2, "nkk-mrk112-a"),
            (3, "rotary-switch-knob"),
            (4, "led-bezel-square-5mm"),
            (5, "mts-102-a2"),
            (6, "3pdt-led-footswitch"),
        ];
        for (id, component) in swaps {
            if let Ok(next) = apply(
                &project,
                &Action::SetComponent { id, component: component.to_string() },
            ) {
                project = next;
            }
        }
        // Indicator demos: triangle on the Grayhill knob's model bump; Asato bar on
        // the MRK knob (set by SetComponent); ticks + MIN/MAX scale on all three knobs.
        project = patch(
            project,
            1,
            pedal_forge_lib::actions::PartPatch { indicator_style: Some(3.0), ..Default::default() },
        );
        for id in [1u64, 2, 3] {
            project = patch(
                project,
                id,
                pedal_forge_lib::actions::PartPatch {
                    dial_scale_style: Some(1.0),
                    dial_scale_labels: Some(true),
                    dial_scale_steps: Some(10.0),
                    ..Default::default()
                },
            );
        }
    }
    if args.iter().any(|a| a == "--demo-assets") {
        let base = PathBuf::from("/home/camel/Desktop/Project/henson-ui-preview/public");
        let files = [
            base.join("henson/svg/plus.svg"),
            base.join("asato/png/AsatoPreLEDON.png"),
            base.join("henson/svg/greenArrowRight.svg"),
        ];
        let placements = [
            (22.0f32, -51.0f32, 5.0f32, 0.0f32),
            (23.0, 20.0, 7.0, 15.0),
            (0.0, 14.0, 9.0, 0.0),
        ];
        for (i, path) in files.iter().enumerate() {
            if !path.exists() {
                continue;
            }
            if let Ok(next) = apply(
                &project,
                &Action::AddAsset { path: path.to_string_lossy().into_owned(), x: None, z: None },
            ) {
                project = next;
                let new_id = project.parts.iter().filter(|p| p.kind == pedal_forge_lib::model::PartKind::Asset).map(|p| p.id).max().unwrap_or(0);
                let (x, z, size, rotation) = placements[i.min(placements.len() - 1)];
                project = patch(
                    project,
                    new_id,
                    pedal_forge_lib::actions::PartPatch {
                        x: Some(x), z: Some(z), size: Some(size), rotation: Some(rotation),
                        ..Default::default()
                    },
                );
            }
        }
    }
    project
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    // Orthographic is the default render mode; `--perspective` opts into perspective.
    let projection = if args.iter().any(|a| a == "--perspective") {
        pedal_forge_lib::settings::RenderProjection::Perspective
    } else {
        pedal_forge_lib::settings::RenderProjection::Orthographic
    };
    if let Some(spec_out) = arg_val(&args, "--spec-out") {
        let project = demo_project(&args);
        let spec = cycles::spec_json_with_projection(&project, projection);
        std::fs::write(&spec_out, serde_json::to_string_pretty(&spec).unwrap()).unwrap();
        println!("spec -> {}", spec_out);
        return;
    }
    if let Some(out) = arg_val(&args, "--blender-bake") {
        let project = demo_project(&args);
        let t0 = Instant::now();
        let res = cycles::bake_cycles_with_projection(&project, &PathBuf::from(&out), projection, &mut |p| {
            println!("{}", p)
        });
        match res {
            Ok(r) => println!("DONE {} -> {} ({:.1}s)", r.summary, r.out_dir.display(), t0.elapsed().as_secs_f32()),
            Err(e) => {
                eprintln!("BAKE FAILED:\n{}", e);
                std::process::exit(1);
            }
        }
        return;
    }
    if let Some(out) = arg_val(&args, "--raster-test") {
        let view3d = args.iter().any(|a| a == "--3d");
        let project = demo_project(&args);
        let (w, h) = if view3d { (640usize, 480usize) } else { (512usize, 375usize) };
        let t0 = Instant::now();
        let (rgba, _cam) = if args.iter().any(|a| a == "--ortho") {
            let (yaw, pitch) = raster::default_orbit();
            let (rgba, cam, _depth) = raster::render_ex_orbit(&project, w, h, view3d, yaw, pitch, true);
            (rgba, cam)
        } else {
            raster::render(&project, w, h, view3d)
        };
        let ms = t0.elapsed().as_secs_f32() * 1000.0;
        let file = std::fs::File::create(&out).unwrap();
        let mut enc = png::Encoder::new(std::io::BufWriter::new(file), w as u32, h as u32);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        enc.write_header().unwrap().write_image_data(&rgba).unwrap();
        println!("raster {}x{} in {:.1} ms -> {}", w, h, ms, out);
        return;
    }
    // The angled 3D view is the default; `--top` starts in the flat layout view.
    let start_3d = !args.iter().any(|a| a == "--top");
    pedal_forge_lib::run(start_3d);
}
