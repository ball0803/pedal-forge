//! Custom label fonts: imported font files stored in a managed, content-addressed
//! folder (`$HOME/PedalForge/fonts/` by default) and referenced by file name from
//! the project.

use std::fs;
use std::path::PathBuf;

use base64::Engine as _;
use serde::{Deserialize, Serialize};

use crate::settings;

/// Maximum accepted font file size in bytes.
pub const MAX_FONT_BYTES: usize = 32 * 1024 * 1024;

/// Directory holding managed font files. `PEDAL_FORGE_FONT_DIR` overrides the
/// default (`$HOME/PedalForge/fonts`) for tests and the dev bridge.
pub fn fonts_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("PEDAL_FORGE_FONT_DIR") {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    settings::config_dir().join("fonts")
}

/// A safe managed file name: no path separators, no traversal, supported font extension.
pub fn valid_file_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 140 || name.starts_with('.') {
        return false;
    }
    if name.contains('/') || name.contains('\\') || name.contains("..") {
        return false;
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return false;
    }
    let Some((_, ext)) = name.rsplit_once('.') else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "ttf" | "otf" | "woff" | "woff2"
    )
}

/// Resolves a managed font file name to an existing path inside the fonts folder.
pub fn resolve_path(file: &str) -> Option<PathBuf> {
    if !valid_file_name(file) {
        return None;
    }
    let path = fonts_dir().join(file);
    if path.is_file() {
        Some(path)
    } else {
        None
    }
}

/// MIME type for a managed font file.
pub fn mime_for(file: &str) -> &'static str {
    let ext = file
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct FontInfo {
    pub file: String,
    pub name: String,
}

fn hash_bytes(bytes: &[u8]) -> u64 {
    // FNV-1a 64-bit: tiny, stable, and enough to content-address imported files.
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn cap_chars(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

fn clean_fallback_name(name: &str) -> String {
    let base = name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(name)
        .trim();
    let stem = base.rsplit_once('.').map(|(s, _)| s).unwrap_or(base);
    let replaced: String = stem
        .chars()
        .map(|c| match c {
            '_' | '-' => ' ',
            c => c,
        })
        .collect();
    let cleaned = cap_chars(replaced.trim(), 80);
    if cleaned.is_empty() {
        "Custom font".into()
    } else {
        cleaned
    }
}

fn family_name(face: &ttf_parser::Face<'_>) -> Option<String> {
    for wanted in [16u16, 1u16] {
        for name in face.names() {
            if name.name_id == wanted {
                if let Some(text) = name.to_string() {
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        return Some(cap_chars(trimmed, 80));
                    }
                }
            }
        }
    }
    None
}

/// Reads a font from a user-chosen path and imports it into the managed folder.
pub fn import_file(path: &str) -> Result<FontInfo, String> {
    let source = PathBuf::from(path);
    let size = fs::metadata(&source)
        .map_err(|e| format!("Could not read {}: {e}", source.display()))?
        .len();
    if size as usize > MAX_FONT_BYTES {
        return Err(format!(
            "That font is larger than {} MB.",
            MAX_FONT_BYTES / (1024 * 1024)
        ));
    }
    let bytes = fs::read(&source)
        .map_err(|e| format!("Could not read {}: {e}", source.display()))?;
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "font.ttf".into());
    import_bytes(&name, &bytes)
}

/// Validates and stores font bytes in the managed folder.
pub fn import_bytes(name: &str, bytes: &[u8]) -> Result<FontInfo, String> {
    if bytes.len() > MAX_FONT_BYTES {
        return Err(format!(
            "That font is larger than {} MB.",
            MAX_FONT_BYTES / (1024 * 1024)
        ));
    }
    let ext = name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "ttf" | "otf" | "woff" | "woff2") {
        return Err(format!(
            "Unsupported font format \".{ext}\". Use TTF, OTF, WOFF or WOFF2."
        ));
    }
    let sfnt_magic = bytes.starts_with(&[0x00, 0x01, 0x00, 0x00])
        || bytes.starts_with(b"OTTO")
        || bytes.starts_with(b"true")
        || bytes.starts_with(b"ttcf");
    let display_name = match ext.as_str() {
        "ttf" | "otf" => {
            if !sfnt_magic {
                return Err("Invalid font file: unrecognized header.".into());
            }
            let face = ttf_parser::Face::parse(bytes, 0)
                .map_err(|e| format!("Invalid font file: {e}"))?;
            family_name(&face).unwrap_or_else(|| clean_fallback_name(name))
        }
        "woff" => {
            if !bytes.starts_with(b"wOFF") {
                return Err("Invalid font file: WOFF header missing.".into());
            }
            clean_fallback_name(name)
        }
        "woff2" => {
            if !bytes.starts_with(b"wOF2") {
                return Err("Invalid font file: WOFF2 header missing.".into());
            }
            clean_fallback_name(name)
        }
        _ => unreachable!(),
    };
    let file = format!("font-{:016x}.{}", hash_bytes(bytes), ext);
    let dir = fonts_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let target = dir.join(&file);
    if !target.is_file() {
        settings::write_atomic(&target, bytes)?;
    }
    Ok(FontInfo {
        file,
        name: display_name,
    })
}

/// Returns a `data:` URL for the managed font so the interface can preview it.
pub fn data_url(file: &str) -> Result<String, String> {
    let path = resolve_path(file).ok_or_else(|| "Font file not found.".to_string())?;
    let bytes = fs::read(&path).map_err(|e| format!("Could not read font: {e}"))?;
    if bytes.len() > MAX_FONT_BYTES {
        return Err("Font file is too large to preview.".into());
    }
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{};base64,{}", mime_for(file), encoded))
}

#[cfg(test)]
mod tests {
    use super::*;

    const BARLOW: &[u8] = include_bytes!("../../assets/fonts/BarlowCondensed-SemiBold.ttf");

    #[test]
    fn imports_valid_font_and_serves_data_url() {
        let dir = std::env::temp_dir().join(format!("pf-font-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        std::env::set_var("PEDAL_FORGE_FONT_DIR", &dir);

        let result = (|| -> Result<(), String> {
            let info = import_bytes("Barlow_Medium.ttf", BARLOW)?;
            assert!(info.file.starts_with("font-"));
            assert!(info.file.ends_with(".ttf"));
            assert_eq!(info.file.len(), "font-".len() + 16 + ".ttf".len());
            assert!(!info.name.is_empty());
            assert!(valid_file_name(&info.file));
            assert!(resolve_path(&info.file).is_some());
            let url = data_url(&info.file)?;
            assert!(url.starts_with("data:font/ttf;base64,"));

            // Importing the same bytes again is content-addressed and stable.
            let again = import_bytes("another-name.ttf", BARLOW)?;
            assert_eq!(again.file, info.file);

            // MIME types for the supported extensions.
            assert_eq!(mime_for("a.ttf"), "font/ttf");
            assert_eq!(mime_for("a.otf"), "font/otf");
            assert_eq!(mime_for("a.woff"), "font/woff");
            assert_eq!(mime_for("a.woff2"), "font/woff2");
            assert_eq!(mime_for("a.bin"), "application/octet-stream");
            Ok(())
        })();

        let _ = fs::remove_dir_all(&dir);
        std::env::remove_var("PEDAL_FORGE_FONT_DIR");
        result.unwrap();
    }

    #[test]
    fn rejects_invalid_font_bytes_and_extensions() {
        assert!(import_bytes("notes.txt", b"hello").is_err());
        assert!(import_bytes("fake.ttf", b"not a font at all").is_err());
        // Unsupported extension carries a clear message.
        let err = import_bytes("notes.txt", b"hello").unwrap_err();
        assert!(err.contains("Unsupported font format"), "unexpected error: {err}");
        // Mismatched extension/magic is rejected.
        assert!(import_bytes("fake.ttf", b"wOFFxxxx").is_err());
        assert!(import_bytes("fake.woff", BARLOW).is_err());
        assert!(import_bytes("fake.woff2", b"wOFFxxxx").is_err());
        assert!(import_bytes("fake.ttf", b"").is_err());
        // Filename fallback when no readable family can be parsed is only used
        // for formats without a name table (WOFF here has only the magic checked).
        assert!(import_bytes("bad.otf", b"OTTO").is_err());
    }

    #[test]
    fn valid_file_name_rejects_traversal() {
        assert!(valid_file_name("font-0123456789abcdef.ttf"));
        assert!(valid_file_name("My_Font-2.OTF"));
        assert!(!valid_file_name(""));
        assert!(!valid_file_name("../font.ttf"));
        assert!(!valid_file_name("fonts/font.ttf"));
        assert!(!valid_file_name("fonts\\font.ttf"));
        assert!(!valid_file_name("a..ttf"));
        assert!(!valid_file_name(".hidden.ttf"));
        assert!(!valid_file_name("font.ttf "));
        assert!(!valid_file_name("font"));
        assert!(!valid_file_name("font.exe"));
        assert!(!valid_file_name(&format!("{}.ttf", "a".repeat(140))));
        assert!(!resolve_path("../escape.ttf").is_some());
    }
}
