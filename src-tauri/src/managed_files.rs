//! Shared helpers for content-addressed managed file folders (artwork, fonts)
//! and URL percent-decoding.

use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine as _;

/// FNV-1a 64-bit: tiny, stable, and enough to content-address imported files.
pub fn hash_bytes(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

pub fn cap_chars(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

/// A safe managed file name: no path separators, no traversal, and an accepted
/// extension.
pub fn valid_file_name(name: &str, max_len: usize, extension: impl Fn(&str) -> bool) -> bool {
    if name.is_empty() || name.len() > max_len || name.starts_with('.') {
        return false;
    }
    if name.contains("..") {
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
    extension(&ext.to_ascii_lowercase())
}

/// Resolves a managed file name to an existing path inside `dir`.
pub fn resolve_path(dir: &Path, file: &str, valid: impl Fn(&str) -> bool) -> Option<PathBuf> {
    if !valid(file) {
        return None;
    }
    let path = dir.join(file);
    if path.is_file() {
        Some(path)
    } else {
        None
    }
}

/// Reads a file from a user-chosen path with a size limit and hands its bytes
/// and file name to `import`.
pub fn import_file<T>(
    path: &str,
    max_bytes: usize,
    noun: &str,
    fallback_name: &str,
    import: impl FnOnce(&str, &[u8]) -> Result<T, String>,
) -> Result<T, String> {
    let source = PathBuf::from(path);
    let size = fs::metadata(&source)
        .map_err(|e| format!("Could not read {}: {e}", source.display()))?
        .len();
    if size as usize > max_bytes {
        return Err(format!(
            "That {noun} is larger than {} MB.",
            max_bytes / (1024 * 1024)
        ));
    }
    let bytes = fs::read(&source)
        .map_err(|e| format!("Could not read {}: {e}", source.display()))?;
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| fallback_name.into());
    import(&name, &bytes)
}

pub fn base64_encode(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// Resolves a managed file, reads it within the size limit and returns a data
/// URL with the supplied MIME type.
pub fn managed_data_url(
    dir: &Path,
    file: &str,
    valid: impl Fn(&str) -> bool,
    max_bytes: usize,
    not_found: &str,
    read_noun: &str,
    too_large: &str,
    mime: impl FnOnce(&str) -> String,
) -> Result<String, String> {
    let path = resolve_path(dir, file, valid).ok_or_else(|| not_found.to_string())?;
    let bytes = fs::read(&path).map_err(|e| format!("Could not read {read_noun}: {e}"))?;
    if bytes.len() > max_bytes {
        return Err(too_large.to_string());
    }
    Ok(format!(
        "data:{};base64,{}",
        mime(file),
        base64_encode(&bytes)
    ))
}

/// Decodes percent-encoded URL text. Query parameters treat `+` as a space;
/// data URLs do not.
pub fn percent_decode(input: &str, plus_as_space: bool) -> Vec<u8> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(hi), Some(lo)) = (hi, lo) {
                out.push(((hi << 4) | lo) as u8);
                i += 3;
                continue;
            }
        }
        out.push(if plus_as_space && bytes[i] == b'+' {
            b' '
        } else {
            bytes[i]
        });
        i += 1;
    }
    out
}
