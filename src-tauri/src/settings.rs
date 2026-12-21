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

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Settings {
    pub blender_path: Option<String>,
    pub export_dir: Option<String>,
    /// Camera projection for the Cycles export (faceplate, sprites, hero).
    pub render_projection: RenderProjection,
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

/// Turns blank strings into `None` so the interface treats them as unset.
pub fn normalize(mut settings: Settings) -> Settings {
    settings.blender_path = settings
        .blender_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    settings.export_dir = settings
        .export_dir
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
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
    fn missing_settings_load_defaults() {
        // The real settings path normally does not exist in a clean environment;
        // missing files must never fail.
        let loaded = load();
        let _ = loaded.blender_path;
        let _ = loaded.export_dir;
    }
}
