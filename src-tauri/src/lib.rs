#![recursion_limit = "256"]
//! Pedal Forge backend: the Rust core exposed to the Tauri interface.

pub mod actions;
pub mod art;
pub mod asset;
pub mod components;
pub mod cycles;
pub mod font;
pub mod layers;
pub mod managed_files;
pub mod model;
pub mod preview;
pub mod preview_html;
pub mod raster;
pub mod scales;
pub mod settings;
pub mod symbols;
pub mod templates;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use actions::{Action, Selection};
use model::{preset_infos, PresetInfo, Project};
use preview::RenderRequest;
use settings::Settings;
use templates::PedalTemplate;

// ----------------------------------------------------------------------------- IPC payloads

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BlenderInfo {
    pub found: bool,
    pub path: Option<String>,
    pub error: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Bootstrap {
    pub project: Project,
    pub presets: Vec<PresetInfo>,
    pub templates: Vec<PedalTemplate>,
    pub settings: Settings,
    pub blender: BlenderInfo,
    pub export_root: String,
    pub view3d: bool,
    pub is_desktop: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Preflight {
    pub ok: bool,
    pub blender: BlenderInfo,
    pub export_root: String,
    pub error: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BakeFile {
    pub path: String,
    pub bytes: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum BakeEvent {
    Progress {
        message: String,
    },
    Done {
        ok: bool,
        out_dir: Option<String>,
        summary: Option<String>,
        zip_path: Option<String>,
        files: Vec<BakeFile>,
        error: Option<String>,
        cancelled: bool,
    },
}

// ----------------------------------------------------------------------------- state

pub struct AppState {
    startup_view3d: bool,
    bake: Mutex<BakeState>,
}

struct BakeState {
    running: bool,
    cancel: Arc<AtomicBool>,
    pid: Arc<Mutex<Option<u32>>>,
}

impl AppState {
    fn new(startup_view3d: bool) -> Self {
        AppState {
            startup_view3d,
            bake: Mutex::new(BakeState {
                running: false,
                cancel: Arc::new(AtomicBool::new(false)),
                pid: Arc::new(Mutex::new(None)),
            }),
        }
    }
}

// ----------------------------------------------------------------------------- helpers

fn override_path_from_settings(settings: &Settings) -> Option<PathBuf> {
    settings
        .blender_path
        .as_ref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

/// Runs Blender + asset preflight and reports it in the shape the interface expects.
pub fn blender_info(settings: &Settings) -> BlenderInfo {
    let override_path = override_path_from_settings(settings);
    match cycles::preflight(override_path.as_deref()) {
        Ok(path) => BlenderInfo {
            found: true,
            path: Some(path.to_string_lossy().into_owned()),
            error: None,
        },
        Err(error) => BlenderInfo {
            found: false,
            path: None,
            error: Some(error),
        },
    }
}

/// Builds the bootstrap payload from current settings (shared with the dev bridge).
pub fn bootstrap_payload(view3d: bool, is_desktop: bool) -> Bootstrap {
    let settings = settings::load();
    let blender = blender_info(&settings);
    let export_root = settings::export_root(&settings).to_string_lossy().into_owned();
    Bootstrap {
        project: model::empty_project(),
        presets: preset_infos(),
        templates: templates::templates(),
        settings,
        blender,
        export_root,
        view3d,
        is_desktop,
    }
}

/// Saves normalized settings and returns a refreshed bootstrap payload.
pub fn save_settings_payload(settings: Settings) -> Result<Bootstrap, String> {
    let normalized = settings::normalize(settings);
    settings::save(&normalized)?;
    Ok(bootstrap_payload(true, false))
}

fn preflight_payload() -> Preflight {
    let settings = settings::load();
    let export_root = settings::export_root(&settings).to_string_lossy().into_owned();
    let blender = blender_info(&settings);
    let error = if blender.found { None } else { blender.error.clone() };
    Preflight {
        ok: blender.found,
        blender,
        export_root,
        error,
    }
}

fn collect_files(root: &Path) -> Result<Vec<BakeFile>, String> {
    fn walk(root: &Path, dir: &Path, out: &mut Vec<BakeFile>) -> Result<(), String> {
        let entries = fs::read_dir(dir).map_err(|e| format!("Could not list {}: {e}", dir.display()))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("Could not list {}: {e}", dir.display()))?;
            let path = entry.path();
            let ft = entry.file_type().map_err(|e| e.to_string())?;
            if ft.is_dir() {
                if entry.file_name() == "frames" {
                    continue;
                }
                walk(root, &path, out)?;
            } else if ft.is_file() {
                let rel = path.strip_prefix(root).map_err(|e| e.to_string())?;
                let rel = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect::<Vec<_>>()
                    .join("/");
                let bytes = entry.metadata().map_err(|e| e.to_string())?.len();
                out.push(BakeFile { path: rel, bytes });
            }
        }
        Ok(())
    }
    let mut out = Vec::new();
    walk(root, root, &mut out)?;
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

fn nan_nanos() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

fn finish_bake(app: &tauri::AppHandle) {
    let state = app.state::<AppState>();
    match state.bake.lock() {
        Ok(mut bake) => {
            bake.running = false;
            if let Ok(mut slot) = bake.pid.lock() {
                *slot = None;
            }
            drop(bake);
        }
        Err(_) => {}
    };
}

// ----------------------------------------------------------------------------- Tauri commands

#[tauri::command]
fn bootstrap(state: tauri::State<AppState>) -> Result<Bootstrap, String> {
    Ok(bootstrap_payload(state.startup_view3d, true))
}

#[tauri::command]
fn apply_action(project: Project, action: Action) -> Result<Project, String> {
    actions::apply(&project, &action)
}

/// Built-in symbol library for the Asset picker (id, name, category, SVG markup).
#[tauri::command]
fn symbol_library() -> Vec<symbols::SymbolInfo> {
    symbols::library()
}

#[tauri::command]
fn pick(project: Project, u: f32, v: f32) -> Option<Selection> {
    actions::pick(&project, u, v)
}

#[tauri::command]
async fn render_preview(request: RenderRequest) -> Result<tauri::ipc::Response, String> {
    let bytes = match tauri::async_runtime::spawn_blocking(move || preview::render_preview(&request)).await {
        Ok(result) => result?,
        Err(e) => return Err(format!("Preview render failed: {e}")),
    };
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn start_bake(
    app: tauri::AppHandle,
    state: tauri::State<AppState>,
    project: Project,
    on_event: tauri::ipc::Channel<BakeEvent>,
) -> Result<(), String> {
    let mut bake = state.bake.lock().map_err(|_| "Bake state is unavailable.".to_string())?;
    if bake.running {
        return Err("A bake is already running.".into());
    }
    let settings = settings::load();
    let override_path = override_path_from_settings(&settings);
    let blender = cycles::preflight(override_path.as_deref())?;
    let export_root = settings::export_root(&settings);
    let render_options = settings::RenderOptions::from_settings(&settings);

    let snapshot = project;
    bake.running = true;
    bake.cancel.store(false, Ordering::SeqCst);
    if let Ok(mut slot) = bake.pid.lock() {
        *slot = None;
    }
    let cancel = bake.cancel.clone();
    let pid_slot = bake.pid.clone();
    drop(bake);

    let app_handle = app.clone();
    std::thread::spawn(move || {
        let staging = export_root.join(format!(".staging-{}-{}", std::process::id(), nan_nanos()));

        let outcome: Result<(PathBuf, String, PathBuf, Vec<BakeFile>), String> = (|| {
            let slug = cycles::slug(&snapshot.name);
            let staged_dir = staging.join(&slug);

            let cancel_flag = cancel.clone();
            let cancelled = move || cancel_flag.load(Ordering::SeqCst);
            let progress_channel = on_event.clone();
            let mut progress = move |message: String| {
                let _ = progress_channel.send(BakeEvent::Progress { message });
            };
            let started_slot = pid_slot.clone();
            let mut on_started = move |pid: u32| {
                if let Ok(mut slot) = started_slot.lock() {
                    *slot = Some(pid);
                }
            };
            let finished_slot = pid_slot.clone();
            let mut on_finished = move || {
                if let Ok(mut slot) = finished_slot.lock() {
                    *slot = None;
                }
            };
            let hooks = cycles::BakeHooks {
                blender: blender.clone(),
                options: render_options,
                progress: &mut progress,
                cancelled: &cancelled,
                on_started: &mut on_started,
                on_finished: &mut on_finished,
            };
            let res = cycles::bake_cycles_with(&snapshot, &staging, hooks)?;

            let final_dir = export_root.join(&slug);
            if final_dir.exists() {
                fs::remove_dir_all(&final_dir)
                    .map_err(|e| format!("Could not replace existing export folder {}: {e}", final_dir.display()))?;
            }
            fs::create_dir_all(&export_root)
                .map_err(|e| format!("Could not create export folder {}: {e}", export_root.display()))?;
            fs::rename(&staged_dir, &final_dir)
                .map_err(|e| format!("Could not move export into {}: {e}", final_dir.display()))?;
            let _ = fs::remove_dir_all(&staging);

            let zip_name = res
                .zip_path
                .file_name()
                .map(|n| n.to_os_string())
                .ok_or_else(|| "The bake did not produce a ZIP archive.".to_string())?;
            let zip_path = final_dir.join(zip_name);
            let files = collect_files(&final_dir)?;
            Ok((final_dir, res.summary, zip_path, files))
        })();

        let _ = fs::remove_dir_all(&staging);

        let event = match outcome {
            Ok((out_dir, summary, zip_path, files)) => BakeEvent::Done {
                ok: true,
                out_dir: Some(out_dir.to_string_lossy().into_owned()),
                summary: Some(summary),
                zip_path: Some(zip_path.to_string_lossy().into_owned()),
                files,
                error: None,
                cancelled: false,
            },
            Err(e) => {
                let cancelled = e == "Cancelled";
                BakeEvent::Done {
                    ok: false,
                    out_dir: None,
                    summary: None,
                    zip_path: None,
                    files: Vec::new(),
                    error: if cancelled { None } else { Some(e) },
                    cancelled,
                }
            }
        };
        let _ = on_event.send(event);

        finish_bake(&app_handle);
    });

    Ok(())
}

#[tauri::command]
fn cancel_bake(state: tauri::State<AppState>) {
    let Ok(bake) = state.bake.lock() else {
        return;
    };
    bake.cancel.store(true, Ordering::SeqCst);
    let pid = bake.pid.lock().ok().and_then(|slot| *slot);
    if let Some(pid) = pid {
        #[cfg(unix)]
        {
            let _ = std::process::Command::new("kill").arg(pid.to_string()).status();
        }
        #[cfg(not(unix))]
        {
            let _ = pid;
        }
    }
}

#[tauri::command]
fn preflight() -> Preflight {
    preflight_payload()
}

#[tauri::command]
fn save_settings(state: tauri::State<AppState>, settings: Settings) -> Result<Bootstrap, String> {
    let normalized = settings::normalize(settings);
    settings::save(&normalized)?;
    Ok(bootstrap_payload(state.startup_view3d, true))
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let source = PathBuf::from(&path);
    let mut target = if source.exists() {
        source.canonicalize().unwrap_or(source)
    } else {
        source
    };
    if target.is_file() {
        if let Some(parent) = target.parent() {
            target = parent.to_path_buf();
        }
    }
    let mut cmd = std::process::Command::new("xdg-open");
    cmd.arg(&target)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open {}: {e}", target.display()))
}

#[tauri::command]
fn open_file(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.is_file() {
        return Err(format!("File does not exist: {}", target.display()));
    }
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&target);
        c
    };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("cmd");
        c.args(["/C", "start", ""]).arg(&target);
        c
    };
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&target);
        c
    };
    cmd.stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open {}: {e}", target.display()))
}

#[tauri::command]
fn write_project(path: String, project: Project) -> Result<(), String> {
    let mut target = PathBuf::from(&path);
    if target.extension().is_none() {
        target.set_extension("json");
    }
    let json = serde_json::to_string_pretty(&project).map_err(|e| format!("Could not encode project: {e}"))?;
    settings::write_atomic(&target, format!("{json}\n").as_bytes())
}

#[tauri::command]
fn read_project(path: String) -> Result<Project, String> {
    let text = fs::read_to_string(&path).map_err(|e| format!("Could not read project file {path}: {e}"))?;
    let mut project: Project =
        serde_json::from_str(&text).map_err(|e| format!("Could not parse project file {path}: {e}"))?;
    validate_project(&mut project)?;
    Ok(project)
}

/// Validates and imports a user-chosen PNG into the managed artwork folder.
#[tauri::command]
fn import_artwork(path: String) -> Result<model::EnclosureArt, String> {
    art::import_file(&path)
}

/// Returns a data URL for a managed artwork file, for the Wrap dock thumbnail.
#[tauri::command]
fn artwork_data_url(file: String) -> Result<String, String> {
    art::data_url(&file)
}

/// Renders the unfolded enclosure box net and writes it as a PNG base image.
#[tauri::command]
fn write_wrap_template(path: String, w: f32, d: f32, h: f32) -> Result<(), String> {
    let mut target = PathBuf::from(&path);
    if target.extension().is_none() {
        target.set_extension("png");
    }
    let bytes = art::wrap_template_png(w, d, h)?;
    settings::write_atomic(&target, &bytes)
}

/// Validates and imports a user-chosen font into the managed fonts folder.
#[tauri::command]
fn import_font(path: String) -> Result<font::FontInfo, String> {
    font::import_file(&path)
}

/// Returns a data URL for a managed font file so the interface can preview it.
#[tauri::command]
fn font_data_url(file: String) -> Result<String, String> {
    font::data_url(&file)
}

// ----------------------------------------------------------------------------- project validation

fn ensure_finite(v: f32, what: &str) -> Result<(), String> {
    if v.is_finite() {
        Ok(())
    } else {
        Err(format!("Project contains a non-finite number in {what}."))
    }
}

fn ensure_rgb(c: [f32; 3], what: &str) -> Result<(), String> {
    for (i, ch) in c.iter().enumerate() {
        ensure_finite(*ch, &format!("{what}[{i}]"))?;
    }
    Ok(())
}

/// Normalizes a stored gradient, dropping it when its stops are not usable.
fn normalize_stored_gradient(slot: &mut Option<model::Gradient>) {
    if let Some(gradient) = slot.clone() {
        match crate::actions::normalize_gradient(&gradient) {
            Ok(normalized) => *slot = Some(normalized),
            Err(_) => *slot = None,
        }
    }
}

fn validate_project(project: &mut Project) -> Result<(), String> {
    if project.schema_version > model::SCHEMA_VERSION {
        return Err(format!(
            "Unsupported project schema version {} (this app supports up to {}).",
            project.schema_version,
            model::SCHEMA_VERSION
        ));
    }
    ensure_finite(project.enclosure.w, "enclosure.w")?;
    ensure_finite(project.enclosure.d, "enclosure.d")?;
    ensure_finite(project.enclosure.h, "enclosure.h")?;
    ensure_finite(project.enclosure.corner, "enclosure.corner")?;
    ensure_rgb(project.enclosure.color, "enclosure.color")?;
    normalize_stored_gradient(&mut project.enclosure.gradient);
    if let Some(art) = project.enclosure.art.clone() {
        let valid = art::valid_file_name(&art.file)
            && art.width > 0
            && art.height > 0
            && art.width as u64 * art.height as u64 <= art::MAX_ART_PIXELS;
        if !valid {
            project.enclosure.art = None;
        } else if let Some(current) = project.enclosure.art.as_mut() {
            if !matches!(current.rotation, 0 | 90 | 180 | 270) {
                current.rotation = 0;
            }
        }
    }
    ensure_rgb(project.background.color, "background.color")?;
    ensure_finite(project.background.shadow, "background.shadow")?;
    project.background.shadow = project.background.shadow.clamp(0.0, 1.0);
    normalize_stored_gradient(&mut project.background.gradient);
    if let Some(image) = project.background.image.clone() {
        let valid = art::valid_file_name(&image.file)
            && image.width > 0
            && image.height > 0
            && image.width as u64 * image.height as u64 <= art::MAX_ART_PIXELS;
        if !valid {
            project.background.image = None;
        } else if let Some(current) = project.background.image.as_mut() {
            if !matches!(current.rotation, 0 | 90 | 180 | 270) {
                current.rotation = 0;
            }
        }
    }
    for (i, part) in project.parts.iter_mut().enumerate() {
        let what = format!("parts[{i}]");
        ensure_finite(part.x, &format!("{what}.x"))?;
        ensure_finite(part.z, &format!("{what}.z"))?;
        ensure_finite(part.size, &format!("{what}.size"))?;
        ensure_finite(part.value, &format!("{what}.value"))?;
        ensure_finite(part.embed, &format!("{what}.embed"))?;
        ensure_finite(part.rotation, &format!("{what}.rotation"))?;
        ensure_finite(part.asset_aspect, &format!("{what}.asset_aspect"))?;
        if !(part.asset_aspect.is_finite() && part.asset_aspect > 0.0) {
            part.asset_aspect = 1.0;
        }
        if part.indicator_style > 3 {
            part.indicator_style = 0;
        }
        // Migrate the old standalone knob tick / MIN-MAX flags to a dial scale.
        if part.dial_scale_style == 0 && (part.indicator_ticks || part.indicator_minmax) {
            part.dial_scale_style = 1;
            part.dial_scale_steps = part.indicator_steps.clamp(2, 20);
            part.dial_scale_labels = part.indicator_minmax;
        }
        part.indicator_ticks = false;
        part.indicator_minmax = false;
        ensure_finite(part.dial_scale_size, &format!("{what}.dial_scale_size"))?;
        ensure_finite(part.fader_scale_size, &format!("{what}.fader_scale_size"))?;
        if let Some(color) = part.dial_scale_color {
            ensure_rgb(color, &format!("{what}.dial_scale_color"))?;
        }
        if let Some(color) = part.fader_scale_color {
            ensure_rgb(color, &format!("{what}.fader_scale_color"))?;
        }
        if part.dial_scale_style > crate::scales::MAX_DIAL_SCALE_STYLE {
            part.dial_scale_style = 0;
        }
        part.dial_scale_steps = part
            .dial_scale_steps
            .clamp(crate::scales::SCALE_STEPS_MIN, crate::scales::SCALE_STEPS_MAX);
        part.dial_scale_size = part.dial_scale_size.clamp(
            crate::scales::SCALE_SIZE_MIN,
            crate::scales::SCALE_SIZE_MAX,
        );
        if part.fader_scale_style > crate::scales::MAX_FADER_SCALE_STYLE {
            part.fader_scale_style = 0;
        }
        part.fader_scale_steps = part
            .fader_scale_steps
            .clamp(crate::scales::SCALE_STEPS_MIN, crate::scales::SCALE_STEPS_MAX);
        part.fader_scale_size = part.fader_scale_size.clamp(
            crate::scales::SCALE_SIZE_MIN,
            crate::scales::SCALE_SIZE_MAX,
        );
        part.indicator_steps = part.indicator_steps.clamp(2, 20);
        ensure_rgb(part.color, &format!("{what}.color"))?;
        ensure_rgb(part.aux_color, &format!("{what}.aux_color"))?;
        normalize_stored_gradient(&mut part.color_gradient);
        normalize_stored_gradient(&mut part.aux_gradient);
        // Drop component ids that are unknown or belong to another part kind.
        if !part.component.is_empty() {
            let ok = crate::components::component_def(&part.component)
                .map(|d| d.kind == part.kind)
                .unwrap_or(false);
            if !ok {
                part.component.clear();
                part.embed = 0.0;
            }
        }
        // Sliders have no procedural fallback: restore the default slide-pot model.
        if part.kind == crate::model::PartKind::Slider && part.component.is_empty() {
            if let Some(def) = crate::components::component_def(crate::components::DEFAULT_SLIDER_COMPONENT) {
                part.component = def.id.to_string();
                part.embed = def.default_embed;
            }
        }
        part.indicator_style =
            crate::components::constrain_indicator_style(&part.component, part.indicator_style);
    }
    for (i, label) in project.labels.iter_mut().enumerate() {
        let what = format!("labels[{i}]");
        ensure_finite(label.x, &format!("{what}.x"))?;
        ensure_finite(label.z, &format!("{what}.z"))?;
        ensure_finite(label.size, &format!("{what}.size"))?;
        ensure_finite(label.rotation, &format!("{what}.rotation"))?;
        ensure_rgb(label.color, &format!("{what}.color"))?;
        normalize_stored_gradient(&mut label.gradient);
        if label.font >= model::FONT_COUNT {
            label.font = 0;
        }
        if let Some(file) = label.font_file.clone() {
            if !font::valid_file_name(&file) {
                label.font_file = None;
                label.font_name = None;
            }
        } else {
            label.font_name = None;
        }
        ensure_finite(label.letter_spacing, &format!("{what}.letter_spacing"))?;
        ensure_finite(label.line_height, &format!("{what}.line_height"))?;
        label.letter_spacing = label.letter_spacing.clamp(-0.2, 1.0);
        label.line_height = label.line_height.clamp(0.5, 3.0);
        if label.font_weight != 0 {
            label.font_weight = label.font_weight.clamp(100, 900);
        }
    }

    crate::layers::normalize(project);

    let max_id = project
        .parts
        .iter()
        .map(|p| p.id)
        .chain(project.labels.iter().map(|l| l.id))
        .chain(project.lights.iter().map(|l| l.id))
        .max()
        .unwrap_or(0);
    if project.next_id == 0 || project.next_id <= max_id {
        project.next_id = max_id + 1;
    }
    Ok(())
}

// ----------------------------------------------------------------------------- app entry

/// Starts the desktop application.
pub fn run(startup_view3d: bool) {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new(startup_view3d))
        .setup(|app| {
            if let Ok(dir) = app.path().resource_dir() {
                if dir.join("blender").join("bake_pedal.py").exists() {
                    cycles::set_resource_dir(dir);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            apply_action,
            symbol_library,
            pick,
            render_preview,
            start_bake,
            cancel_bake,
            preflight,
            save_settings,
            open_folder,
            open_file,
            write_project,
            read_project,
            import_artwork,
            artwork_data_url,
            write_wrap_template,
            import_font,
            font_data_url,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start the Pedal Forge application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::default_project;

    #[test]
    fn bake_event_json_matches_contract() {
        let progress = BakeEvent::Progress { message: "Rendering".into() };
        assert_eq!(serde_json::to_value(&progress).unwrap(), serde_json::json!({"type":"progress","message":"Rendering"}));

        let done = BakeEvent::Done {
            ok: true,
            out_dir: Some("/tmp/out".into()),
            summary: Some("8 parts".into()),
            zip_path: Some("/tmp/out/pedal-assets.zip".into()),
            files: vec![BakeFile { path: "pedal.json".into(), bytes: 10 }],
            error: None,
            cancelled: false,
        };
        assert_eq!(
            serde_json::to_value(&done).unwrap(),
            serde_json::json!({
                "type": "done",
                "ok": true,
                "out_dir": "/tmp/out",
                "summary": "8 parts",
                "zip_path": "/tmp/out/pedal-assets.zip",
                "files": [{"path": "pedal.json", "bytes": 10}],
                "error": null,
                "cancelled": false
            })
        );
    }

    #[test]
    fn bootstrap_payload_shape() {
        let b = bootstrap_payload(false, false);
        let v = serde_json::to_value(&b).unwrap();
        assert_eq!(v["is_desktop"], false);
        assert_eq!(v["view3d"], false);
        assert!(v["project"]["parts"].as_array().unwrap().is_empty());
        assert!(v["project"]["labels"].as_array().unwrap().is_empty());
        assert!(v["presets"].as_array().unwrap().len() == 5);
        assert!(!v["templates"].as_array().unwrap().is_empty());
        assert!(v["export_root"].is_string());
        assert!(v["blender"]["found"].is_boolean());
        // Round-trips through the TS-facing shape.
        let back: Bootstrap = serde_json::from_value(v).unwrap();
        assert_eq!(back.project, model::empty_project());
        assert_eq!(back.templates, templates::templates());
    }

    #[test]
    fn validate_project_repairs_next_id() {
        let mut p = default_project();
        p.next_id = 0;
        validate_project(&mut p).unwrap();
        assert_eq!(p.next_id, 15);

        let mut p = default_project();
        p.next_id = 3;
        validate_project(&mut p).unwrap();
        assert_eq!(p.next_id, 15);

        let mut p = default_project();
        p.next_id = 99;
        validate_project(&mut p).unwrap();
        assert_eq!(p.next_id, 99);
    }

    #[test]
    fn validate_project_rejects_future_schema_and_non_finite() {
        let mut p = default_project();
        p.schema_version = 2;
        let err = validate_project(&mut p).unwrap_err();
        assert!(err.contains("schema version"), "unexpected error: {err}");

        let mut p = default_project();
        p.parts[0].x = f32::NAN;
        let err = validate_project(&mut p).unwrap_err();
        assert!(err.contains("non-finite"), "unexpected error: {err}");

        let mut p = default_project();
        p.labels[0].rotation = f32::INFINITY;
        let err = validate_project(&mut p).unwrap_err();
        assert!(err.contains("non-finite"), "unexpected error: {err}");
    }

    #[test]
    fn validate_project_migrates_and_repairs_layers() {
        use crate::model::{LayerGroup, LayerNode, LayerRef};
        let mut legacy = default_project();
        legacy.layers.clear();
        validate_project(&mut legacy).unwrap();
        assert_eq!(legacy.layers.len(), 3);
        assert!(layers::contains_ref(&legacy.layers, &LayerRef::Part { id: 1 }));
        assert!(layers::contains_ref(&legacy.layers, &LayerRef::Label { id: 9 }));

        let mut broken = default_project();
        broken.layers = vec![
            LayerNode::Group {
                group: LayerGroup {
                    id: 5,
                    group_type: crate::model::GroupKind::Organize,
                    name: "".into(),
                    collapsed: false,
                    visible: true,
                    locked: false,
                    color_tag: 0,
                    children: vec![
                        LayerNode::Part { id: 1 },
                        LayerNode::Part { id: 1 },
                        LayerNode::Part { id: 999 },
                        LayerNode::Label { id: 9 },
                    ],
                },
            },
            LayerNode::Group {
                group: LayerGroup {
                    id: 5,
                    group_type: crate::model::GroupKind::Organize,
                    name: "Dup".into(),
                    collapsed: false,
                    visible: true,
                    locked: false,
                    color_tag: 0,
                    children: vec![],
                },
            },
        ];
        validate_project(&mut broken).unwrap();
        let first = match broken.layers.iter().find_map(|node| match node {
            LayerNode::Group { group } if group.id == 5 => Some(group),
            _ => None,
        }) {
            Some(group) => group,
            None => panic!("expected the first group to survive"),
        };
        let second = match broken.layers.iter().find_map(|node| match node {
            LayerNode::Group { group } if group.name == "Dup" => Some(group),
            _ => None,
        }) {
            Some(group) => group,
            None => panic!("expected the duplicate group to survive"),
        };
        assert_ne!(first.id, second.id);
        assert!(!first.name.is_empty());
        fn count_leaves(nodes: &[LayerNode], parts: &mut usize, labels: &mut usize) {
            for node in nodes {
                match node {
                    LayerNode::Group { group } => count_leaves(&group.children, parts, labels),
                    LayerNode::Part { .. } => *parts += 1,
                    LayerNode::Label { .. } => *labels += 1,
                    LayerNode::Light { .. } => {}
                }
            }
        }
        let (mut part_count, mut label_count) = (0, 0);
        count_leaves(&broken.layers, &mut part_count, &mut label_count);
        assert_eq!(part_count, broken.parts.len());
        assert_eq!(label_count, broken.labels.len());
    }

    #[test]
    fn open_file_rejects_missing_paths() {
        let err = open_file("/definitely/not/a/real/preview.html".into()).unwrap_err();
        assert!(err.contains("File does not exist"), "unexpected error: {err}");
    }

    #[test]
    fn collect_files_skips_frames_and_sorts() {
        let root = std::env::temp_dir().join(format!("pf-collect-test-{}-{}", std::process::id(), nan_nanos()));
        fs::create_dir_all(root.join("sprites")).unwrap();
        fs::create_dir_all(root.join("frames").join("drive")).unwrap();
        fs::write(root.join("pedal.json"), b"{}").unwrap();
        fs::write(root.join("sprites").join("drive.png"), b"1234").unwrap();
        fs::write(root.join("frames").join("drive").join("0000.png"), b"x").unwrap();
        fs::write(root.join("demo-assets.zip"), b"zip").unwrap();
        let files = collect_files(&root).unwrap();
        let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, vec!["demo-assets.zip", "pedal.json", "sprites/drive.png"]);
        assert_eq!(files[2].bytes, 4);
        let _ = fs::remove_dir_all(&root);
    }
}
