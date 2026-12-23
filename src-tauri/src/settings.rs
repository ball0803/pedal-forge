//! Persisted user preferences (`$HOME/PedalForge/settings.json`).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

/// Projection used by the Cycles export cameras.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RenderProjection {
    Perspective,
    #[default]
    Orthographic,
}

impl RenderProjection {
    /// Lowercase wire name shared with the interface and the Blender spec.
    pub fn as_str(self) -> &'static str {
        match self {
            RenderProjection::Perspective => "perspective",
            RenderProjection::Orthographic => "orthographic",
        }
    }
}

/// Cycles sampling preset shared by every PNG in an export bundle.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RenderQuality {
    Draft,
    #[default]
    Standard,
    High,
}

impl RenderQuality {
    /// Lowercase wire name shared with the interface and the Blender spec.
    pub fn as_str(self) -> &'static str {
        match self {
            RenderQuality::Draft => "draft",
            RenderQuality::Standard => "standard",
            RenderQuality::High => "high",
        }
    }
}

/// Bounds for the hero PNG. Keeps a typo from asking Blender for a 1 px or
/// 50k px render.
pub const RENDER_SIZE_MIN: u32 = 256;
pub const RENDER_SIZE_MAX: u32 = 4096;
pub const RENDER_DEFAULT_WIDTH: u32 = 1200;
pub const RENDER_DEFAULT_HEIGHT: u32 = 900;
/// Most recently opened or saved project files kept in the File menu.
pub const RECENT_PROJECTS_LIMIT: usize = 8;

/// Wraps a yaw angle into (-180, 180], matching the 3D preview orbit.
fn wrap_yaw(yaw: f32) -> f32 {
    let (default_yaw, _) = crate::raster::default_orbit();
    if !yaw.is_finite() {
        return default_yaw;
    }
    let mut wrapped = (yaw + 180.0).rem_euclid(360.0) - 180.0;
    if wrapped == -180.0 {
        wrapped = 180.0;
    }
    wrapped
}

fn clamp_pitch(pitch: f32) -> f32 {
    let (_, default_pitch) = crate::raster::default_orbit();
    if pitch.is_finite() {
        pitch.clamp(crate::raster::ORBIT_PITCH_MIN, crate::raster::ORBIT_PITCH_MAX)
    } else {
        default_pitch
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Settings {
    pub blender_path: Option<String>,
    pub export_dir: Option<String>,
    /// Camera projection for the Cycles export (faceplate, sprites, hero).
    pub render_projection: RenderProjection,
    /// Hero render camera yaw, in degrees.
    pub render_yaw: f32,
    /// Hero render camera elevation, in degrees (-90..90).
    pub render_pitch: f32,
    /// Hero PNG width in pixels.
    pub render_width: u32,
    /// Hero PNG height in pixels.
    pub render_height: u32,
    /// Cycles sampling quality for the PNG passes.
    pub render_quality: RenderQuality,
    /// Render the studio background and floor into the exported images.
    #[serde(default = "default_true")]
    pub render_background: bool,
    /// Recently opened or saved project files, newest first.
    pub recent_projects: Vec<String>,
}

fn default_true() -> bool {
    true
}

impl Default for Settings {
    fn default() -> Self {
        let (yaw, pitch) = crate::raster::default_orbit();
        Settings {
            blender_path: None,
            export_dir: None,
            render_projection: RenderProjection::Orthographic,
            render_yaw: yaw,
            render_pitch: pitch,
            render_width: RENDER_DEFAULT_WIDTH,
            render_height: RENDER_DEFAULT_HEIGHT,
            render_quality: RenderQuality::Standard,
            render_background: true,
            recent_projects: Vec::new(),
        }
    }
}

/// Sanitized render options handed to the Cycles spec and Blender script.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RenderOptions {
    pub projection: RenderProjection,
    pub hero_yaw: f32,
    pub hero_pitch: f32,
    pub hero_width: u32,
    pub hero_height: u32,
    pub quality: RenderQuality,
    pub render_background: bool,
}

impl RenderOptions {
    /// Reads the persisted render options, clamping every value to the safe range.
    pub fn from_settings(settings: &Settings) -> Self {
        RenderOptions {
            projection: settings.render_projection,
            hero_yaw: wrap_yaw(settings.render_yaw),
            hero_pitch: clamp_pitch(settings.render_pitch),
            hero_width: settings.render_width.clamp(RENDER_SIZE_MIN, RENDER_SIZE_MAX),
            hero_height: settings.render_height.clamp(RENDER_SIZE_MIN, RENDER_SIZE_MAX),
            quality: settings.render_quality,
            render_background: settings.render_background,
        }
    }

    /// Defaults, with only the projection overridden (keeps the older API shape).
    pub fn with_projection(projection: RenderProjection) -> Self {
        RenderOptions {
            projection,
            ..RenderOptions::default()
        }
    }

    /// Scalar applied to faceplate, sprite and filmstrip pixel sizes relative
    /// to the 1200×900 baseline hero size.
    pub fn asset_scale(&self) -> f32 {
        self.hero_width as f32 / RENDER_DEFAULT_WIDTH as f32
    }
}

impl Default for RenderOptions {
    fn default() -> Self {
        let (yaw, pitch) = crate::raster::default_orbit();
        RenderOptions {
            projection: RenderProjection::Orthographic,
            hero_yaw: yaw,
            hero_pitch: pitch,
            hero_width: RENDER_DEFAULT_WIDTH,
            hero_height: RENDER_DEFAULT_HEIGHT,
            quality: RenderQuality::Standard,
            render_background: true,
        }
    }
}

/// Home directory, falling back to `.` when `HOME` is unset.
pub fn home_dir() -> PathBuf {
    match std::env::var("HOME") {
        Ok(h) if !h.trim().is_empty() => PathBuf::from(h),
        _ => PathBuf::from("."),
    }
}

pub fn config_dir() -> PathBuf {
    home_dir().join("PedalForge")
}

pub fn settings_path() -> PathBuf {
    config_dir().join("settings.json")
}

/// Loads preferences; a missing or corrupt file yields the defaults.
pub fn load() -> Settings {
    let path = settings_path();
    let Ok(text) = fs::read_to_string(&path) else {
        return Settings::default();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

/// Atomically writes preferences (temp file in the same directory + rename).
pub fn save(settings: &Settings) -> Result<(), String> {
    let dir = config_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let path = settings_path();
    let json = serde_json::to_string_pretty(settings).map_err(|e| format!("Could not encode settings: {e}"))?;
    write_atomic(&path, json.as_bytes())
}

/// Writes `bytes` to a temporary sibling of `path` and renames it into place.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().filter(|p| !p.as_os_str().is_empty()).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "file".into());
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let tmp = dir.join(format!(".{name}.tmp-{}-{nanos}", std::process::id()));
    if let Err(e) = fs::write(&tmp, bytes) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Could not write {}: {e}", tmp.display()));
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Could not replace {}: {e}", path.display()));
    }
    Ok(())
}

/// Where Cycle exports are written: the configured directory if set, else `$HOME/PedalForge/exports`.
pub fn export_root(settings: &Settings) -> PathBuf {
    if let Some(dir) = &settings.export_dir {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    config_dir().join("exports")
}

/// Turns blank strings into `None` so the interface treats them as unset and
/// clamps the render options to their safe ranges.
pub fn normalize(mut settings: Settings) -> Settings {
    settings.blender_path = settings
        .blender_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    settings.export_dir = settings
        .export_dir
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let render = RenderOptions::from_settings(&settings);
    settings.render_yaw = render.hero_yaw;
    settings.render_pitch = render.hero_pitch;
    settings.render_width = render.hero_width;
    settings.render_height = render.hero_height;
    let mut recent = Vec::new();
    for path in settings.recent_projects {
        let path = path.trim().to_string();
        if !path.is_empty() && !recent.contains(&path) {
            recent.push(path);
        }
    }
    recent.truncate(RECENT_PROJECTS_LIMIT);
    settings.recent_projects = recent;
    settings
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_root_uses_dir_or_default() {
        let home = home_dir();
        let empty = Settings::default();
        assert_eq!(export_root(&empty), home.join("PedalForge").join("exports"));
        let blank = Settings { blender_path: None, export_dir: Some("   ".into()), ..Default::default() };
        assert_eq!(export_root(&blank), home.join("PedalForge").join("exports"));
        let custom = Settings { blender_path: None, export_dir: Some("/tmp/pf-exports".into()), ..Default::default() };
        assert_eq!(export_root(&custom), PathBuf::from("/tmp/pf-exports"));
    }

    #[test]
    fn normalize_cleans_and_caps_recent_projects() {
        let mut paths = vec![" /tmp/a.json ".into(), "".into(), "/tmp/a.json".into()];
        for index in 0..12 {
            paths.push(format!("/tmp/{index}.json"));
        }
        let settings = normalize(Settings {
            recent_projects: paths,
            ..Default::default()
        });
        assert_eq!(settings.recent_projects[0], "/tmp/a.json");
        assert_eq!(settings.recent_projects.len(), RECENT_PROJECTS_LIMIT);
        assert!(!settings.recent_projects.contains(&String::new()));
        assert_eq!(
            settings
                .recent_projects
                .iter()
                .filter(|path| path.as_str() == "/tmp/a.json")
                .count(),
            1
        );
    }

    #[test]
    fn normalize_trims_blank_strings() {
        let s = normalize(Settings {
            blender_path: Some("  ".into()),
            export_dir: Some(" /tmp/out ".into()),
            ..Default::default()
        });
        assert_eq!(s.blender_path, None);
        assert_eq!(s.export_dir, Some("/tmp/out".into()));
    }

    #[test]
    fn render_projection_wire_names_and_defaults() {
        assert_eq!(Settings::default().render_projection, RenderProjection::Orthographic);
        assert_eq!(RenderProjection::Perspective.as_str(), "perspective");
        assert_eq!(RenderProjection::Orthographic.as_str(), "orthographic");
        let json = r#"{"render_projection":"perspective"}"#;
        let parsed: Settings = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.render_projection, RenderProjection::Perspective);
        // Older settings files without the field default to orthographic.
        let legacy: Settings = serde_json::from_str(r#"{"export_dir":"/tmp/out"}"#).unwrap();
        assert_eq!(legacy.render_projection, RenderProjection::Orthographic);
    }

    #[test]
    fn render_option_defaults_and_wire_names() {
        let defaults = Settings::default();
        assert_eq!(defaults.render_yaw, 0.0);
        assert_eq!(defaults.render_pitch, 72.0);
        assert_eq!(defaults.render_width, RENDER_DEFAULT_WIDTH);
        assert_eq!(defaults.render_height, RENDER_DEFAULT_HEIGHT);
        assert_eq!(defaults.render_quality, RenderQuality::Standard);
        assert!(defaults.render_background);
        assert_eq!(RenderQuality::Draft.as_str(), "draft");
        assert_eq!(RenderQuality::Standard.as_str(), "standard");
        assert_eq!(RenderQuality::High.as_str(), "high");

        let parsed: Settings = serde_json::from_str(
            r#"{"render_projection":"perspective","render_yaw":45.0,"render_pitch":30.0,"render_width":2400,"render_height":1800,"render_quality":"high","render_background":false}"#,
        )
        .unwrap();
        assert_eq!(parsed.render_yaw, 45.0);
        assert_eq!(parsed.render_pitch, 30.0);
        assert_eq!(parsed.render_width, 2400);
        assert_eq!(parsed.render_height, 1800);
        assert_eq!(parsed.render_quality, RenderQuality::High);
        assert!(!parsed.render_background);

        // Older settings files keep the default camera, size and quality.
        let legacy: Settings = serde_json::from_str(r#"{"export_dir":"/tmp/out"}"#).unwrap();
        assert_eq!(legacy.render_yaw, 0.0);
        assert_eq!(legacy.render_pitch, 72.0);
        assert_eq!(legacy.render_width, RENDER_DEFAULT_WIDTH);
        assert_eq!(legacy.render_height, RENDER_DEFAULT_HEIGHT);
        assert_eq!(legacy.render_quality, RenderQuality::Standard);
        assert!(legacy.render_background);
    }

    #[test]
    fn normalize_clamps_render_options() {
        let extreme = normalize(Settings {
            render_yaw: 540.0,
            render_pitch: 140.0,
            render_width: 10,
            render_height: 99999,
            ..Default::default()
        });
        assert_eq!(extreme.render_yaw, 180.0);
        assert_eq!(extreme.render_pitch, 90.0);
        assert_eq!(extreme.render_width, RENDER_SIZE_MIN);
        assert_eq!(extreme.render_height, RENDER_SIZE_MAX);

        let wrapped = normalize(Settings { render_yaw: -270.0, ..Default::default() });
        assert_eq!(wrapped.render_yaw, 90.0);

        let non_finite = normalize(Settings {
            render_yaw: f32::NAN,
            render_pitch: f32::INFINITY,
            ..Default::default()
        });
        assert_eq!(non_finite.render_yaw, 0.0);
        assert_eq!(non_finite.render_pitch, 72.0);

        let options = RenderOptions::from_settings(&Settings {
            render_projection: RenderProjection::Perspective,
            render_yaw: -45.0,
            render_pitch: -90.0,
            render_width: 3600,
            render_height: 2700,
            render_quality: RenderQuality::Draft,
            render_background: false,
            ..Default::default()
        });
        assert_eq!(options.projection, RenderProjection::Perspective);
        assert_eq!(options.hero_yaw, -45.0);
        assert_eq!(options.hero_pitch, -90.0);
        assert_eq!(options.hero_width, 3600);
        assert_eq!(options.hero_height, 2700);
        assert_eq!(options.quality, RenderQuality::Draft);
        assert!(!options.render_background);
        assert!((options.asset_scale() - 3.0).abs() < 1e-5);
        assert!((RenderOptions::default().asset_scale() - 1.0).abs() < 1e-5);
    }

    #[test]
    fn missing_settings_load_defaults() {
        // The real settings path normally does not exist in a clean environment;
        // missing files must never fail.
        let loaded = load();
        let _ = loaded.blender_path;
        let _ = loaded.export_dir;
    }
}
