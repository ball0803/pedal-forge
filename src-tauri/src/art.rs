//! Enclosure artwork: imported PNG files, their decoded pixels and the UV
//! placement transform shared by the preview rasterizer and the Blender bake.
//!
//! Imported PNGs are copied into a managed, content-addressed folder
//! (`$HOME/PedalForge/artwork/` by default) and referenced from the project by
//! file name, so project JSON stays tiny while the image remains available to
//! the preview and the Cycles export.

use std::collections::HashMap;
use std::fs;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use crate::model::{ArtFit, EnclosureArt};
use crate::settings;

/// Maximum accepted PNG size in bytes.
pub const MAX_ART_BYTES: usize = 32 * 1024 * 1024;
/// Maximum accepted pixel count (limits decoded memory to ~256 MB of RGBA).
pub const MAX_ART_PIXELS: u64 = 64_000_000;

/// Decoded RGBA8 pixels, rows top to bottom (image v increases downward).
#[derive(Debug)]
pub struct DecodedArt {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// Directory holding managed artwork files. `PEDAL_FORGE_ARTWORK_DIR` overrides
/// the default (`$HOME/PedalForge/artwork`) for tests and the dev bridge.
pub fn artwork_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("PEDAL_FORGE_ARTWORK_DIR") {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    settings::config_dir().join("artwork")
}

/// A safe managed file name: no path separators, no traversal, ends in `.png`.
pub fn valid_file_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 128 || name.starts_with('.') {
        return false;
    }
    if !name.to_ascii_lowercase().ends_with(".png") {
        return false;
    }
    name.chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        && !name.contains("..")
}

/// Resolves a managed artwork file name to an existing path inside the artwork folder.
pub fn resolve_path(file: &str) -> Option<PathBuf> {
    if !valid_file_name(file) {
        return None;
    }
    let path = artwork_dir().join(file);
    if path.is_file() {
        Some(path)
    } else {
        None
    }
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

fn clean_display_name(name: &str) -> String {
    let base = name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(name)
        .trim()
        .trim_matches('"');
    let mut out: String = base.chars().filter(|c| !c.is_control()).take(96).collect();
    if out.is_empty() {
        out = "artwork.png".into();
    }
    out
}

/// Decodes PNG bytes into RGBA8, accepting every non-animated PNG colour type
/// (greyscale, indexed/palette, RGB, RGBA, with or without tRNS alpha).
pub fn decode_png(bytes: &[u8]) -> Result<DecodedArt, String> {
    if bytes.len() > MAX_ART_BYTES {
        return Err(format!(
            "That PNG is larger than {} MB.",
            MAX_ART_BYTES / (1024 * 1024)
        ));
    }
    if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("Only PNG images can be imported as enclosure artwork.".into());
    }
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("Could not read PNG header: {e}"))?;
    let info = reader.info();
    let (width, height) = (info.width, info.height);
    if width == 0 || height == 0 {
        return Err("The PNG has no pixels.".into());
    }
    if width as u64 * height as u64 > MAX_ART_PIXELS {
        return Err(format!(
            "That PNG is too large to wrap ({} × {} px); use up to {} megapixels.",
            width,
            height,
            MAX_ART_PIXELS / 1_000_000
        ));
    }
    let out_size = reader.output_buffer_size();
    let mut buf = vec![0u8; out_size];
    let frame = reader
        .next_frame(&mut buf)
        .map_err(|e| format!("Could not decode PNG pixels: {e}"))?;
    let data = &buf[..frame.buffer_size()];
    let pixels = (width as usize) * (height as usize);
    let mut rgba = Vec::with_capacity(pixels * 4);
    match frame.color_type {
        png::ColorType::Rgba => {
            if data.len() < pixels * 4 {
                return Err("The PNG pixel data was truncated.".into());
            }
            rgba.extend_from_slice(&data[..pixels * 4]);
        }
        png::ColorType::Rgb => {
            if data.len() < pixels * 3 {
                return Err("The PNG pixel data was truncated.".into());
            }
            for px in data[..pixels * 3].chunks_exact(3) {
                rgba.extend_from_slice(&[px[0], px[1], px[2], 255]);
            }
        }
        png::ColorType::Grayscale => {
            if data.len() < pixels {
                return Err("The PNG pixel data was truncated.".into());
            }
            for &g in &data[..pixels] {
                rgba.extend_from_slice(&[g, g, g, 255]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            if data.len() < pixels * 2 {
                return Err("The PNG pixel data was truncated.".into());
            }
            for px in data[..pixels * 2].chunks_exact(2) {
                rgba.extend_from_slice(&[px[0], px[0], px[0], px[1]]);
            }
        }
        other => {
            return Err(format!("Unsupported PNG colour type: {other:?}"));
        }
    }
    Ok(DecodedArt {
        width,
        height,
        rgba,
    })
}

static CACHE: OnceLock<Mutex<HashMap<String, Arc<DecodedArt>>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<String, Arc<DecodedArt>>> {
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Loads (and caches) a managed artwork PNG by file name.
pub fn load(file: &str) -> Option<Arc<DecodedArt>> {
    if !valid_file_name(file) {
        return None;
    }
    if let Ok(map) = cache().lock() {
        if let Some(hit) = map.get(file) {
            return Some(hit.clone());
        }
    }
    let path = resolve_path(file)?;
    let bytes = fs::read(&path).ok()?;
    let decoded = Arc::new(decode_png(&bytes).ok()?);
    if let Ok(mut map) = cache().lock() {
        map.insert(file.to_string(), decoded.clone());
    }
    Some(decoded)
}

/// Validates, stores and describes PNG bytes as a new enclosure artwork.
pub fn import_bytes(name: &str, bytes: &[u8]) -> Result<EnclosureArt, String> {
    let decoded = decode_png(bytes)?;
    let file = format!("art-{:016x}.png", hash_bytes(bytes));
    let dir = artwork_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let target = dir.join(&file);
    if !target.is_file() {
        settings::write_atomic(&target, bytes)?;
    }
    let (width, height) = (decoded.width, decoded.height);
    if let Ok(mut map) = cache().lock() {
        map.insert(file.clone(), Arc::new(decoded));
    }
    Ok(EnclosureArt {
        file,
        name: clean_display_name(name),
        width,
        height,
        fit: ArtFit::Cover,
        rotation: 0,
        wrap_sides: true,
    })
}

/// Reads a PNG from a user-chosen path and imports it into the managed folder.
pub fn import_file(path: &str) -> Result<EnclosureArt, String> {
    let source = PathBuf::from(path);
    let size = fs::metadata(&source)
        .map_err(|e| format!("Could not read {}: {e}", source.display()))?
        .len();
    if size as usize > MAX_ART_BYTES {
        return Err(format!(
            "That PNG is larger than {} MB.",
            MAX_ART_BYTES / (1024 * 1024)
        ));
    }
    let bytes = fs::read(&source)
        .map_err(|e| format!("Could not read {}: {e}", source.display()))?;
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "artwork.png".into());
    import_bytes(&name, &bytes)
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

/// Returns a `data:` URL for the artwork so the interface can show its thumbnail
/// without exposing filesystem paths to the webview.
pub fn data_url(file: &str) -> Result<String, String> {
    let path = resolve_path(file).ok_or_else(|| "Artwork file not found.".to_string())?;
    let bytes = fs::read(&path).map_err(|e| format!("Could not read artwork: {e}"))?;
    if bytes.len() > MAX_ART_BYTES {
        return Err("Artwork file is too large to preview.".into());
    }
    Ok(format!("data:image/png;base64,{}", base64_encode(&bytes)))
}

/// Maps a point on the top face (u right, v down, both 0..1 across the
/// enclosure's top rectangle) to image UV coordinates (0..1, v down).
///
/// The same transform is implemented in `blender/bake_pedal.py`; both the
/// preview rasterizer and Cycles bake UVs with it so they match exactly.
pub fn image_uv(
    face_u: f32,
    face_v: f32,
    face_w: f32,
    face_d: f32,
    img_w: f32,
    img_h: f32,
    fit: ArtFit,
    rotation: u16,
) -> [f32; 2] {
    let x = (face_u - 0.5) * face_w;
    let z = (face_v - 0.5) * face_d;
    // A clockwise image rotation by `rot` maps image axes to face axes; the
    // inverse maps a face offset back into image millimetres.
    let (rx, rz) = match rotation % 360 {
        90 => (z, -x),
        180 => (-x, -z),
        270 => (-z, x),
        _ => (x, z),
    };
    let rotated = matches!(rotation % 360, 90 | 270);
    let (span_w, span_h) = if rotated {
        (face_d, face_w)
    } else {
        (face_w, face_d)
    };
    let aspect = img_w.max(1.0) / img_h.max(1.0);
    let (show_w, show_h) = match fit {
        ArtFit::Stretch => (span_w, span_h),
        ArtFit::Cover => {
            let h = span_h.max(span_w / aspect);
            (h * aspect, h)
        }
        ArtFit::Contain => {
            let h = span_h.min(span_w / aspect);
            (h * aspect, h)
        }
    };
    [rx / show_w.max(1e-4) + 0.5, rz / show_h.max(1e-4) + 0.5]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png_bytes(w: u32, h: u32, color: [u8; 4]) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, w, h);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            let mut wr = enc.write_header().unwrap();
            let mut data = Vec::new();
            for _ in 0..w * h {
                data.extend_from_slice(&color);
            }
            wr.write_image_data(&data).unwrap();
        }
        out
    }

    #[test]
    fn decodes_rgba_and_rejects_non_png() {
        let bytes = png_bytes(2, 2, [10, 20, 30, 255]);
        let dec = decode_png(&bytes).unwrap();
        assert_eq!((dec.width, dec.height), (2, 2));
        assert_eq!(&dec.rgba[..4], &[10, 20, 30, 255]);
        assert!(decode_png(b"not a png").is_err());
    }

    #[test]
    fn validates_managed_file_names() {
        assert!(valid_file_name("art-0123abcd.png"));
        assert!(!valid_file_name("../secret.png"));
        assert!(!valid_file_name("folder/art.png"));
        assert!(!valid_file_name("art.jpg"));
        assert!(!valid_file_name(".hidden.png"));
    }

    #[test]
    fn placement_cover_fills_and_contain_letterboxes() {
        // Portrait face 60×120 with a square image.
        let cover = image_uv(0.0, 0.5, 60.0, 120.0, 100.0, 100.0, ArtFit::Cover, 0);
        assert!((cover[0] - 0.25).abs() < 1e-6);
        assert!((cover[1] - 0.5).abs() < 1e-6);
        let contain = image_uv(0.0, 0.5, 60.0, 120.0, 100.0, 100.0, ArtFit::Contain, 0);
        assert!((contain[0] - 0.0).abs() < 1e-6);
        assert!((contain[1] - 0.5).abs() < 1e-6);
        let stretch = image_uv(0.0, 0.5, 60.0, 120.0, 100.0, 100.0, ArtFit::Stretch, 0);
        assert!((stretch[0] - 0.0).abs() < 1e-6);
    }

    #[test]
    fn rotation_90_swaps_axes() {
        // Face right edge centre maps to the top of a clockwise-rotated image.
        let hit = image_uv(1.0, 0.5, 60.0, 120.0, 100.0, 100.0, ArtFit::Stretch, 90);
        assert!((hit[0] - 0.5).abs() < 1e-5);
        assert!((hit[1] - 0.0).abs() < 1e-5);
        let r180 = image_uv(1.0, 0.5, 60.0, 120.0, 100.0, 100.0, ArtFit::Stretch, 180);
        assert!((r180[0] - 0.0).abs() < 1e-5);
        assert!((r180[1] - 0.5).abs() < 1e-5);
        let r270 = image_uv(1.0, 0.5, 60.0, 120.0, 100.0, 100.0, ArtFit::Stretch, 270);
        assert!((r270[0] - 0.5).abs() < 1e-5);
        assert!((r270[1] - 1.0).abs() < 1e-5);
    }

    #[test]
    fn imported_artwork_reaches_preview_and_cycles_spec() {
        let dir = std::env::temp_dir().join(format!("pf-artwork-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        // Only this test touches the override; artwork is None in the default project.
        std::env::set_var("PEDAL_FORGE_ARTWORK_DIR", &dir);
        let mut bytes_png = Vec::new();
        {
            let (w, h) = (8u32, 8u32);
            let mut enc = png::Encoder::new(&mut bytes_png, w, h);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            let mut wr = enc.write_header().unwrap();
            let mut data = Vec::new();
            for y in 0..h {
                for x in 0..w {
                    // Left half red, right half blue so the wrap visibly changes the face.
                    if x < w / 2 {
                        data.extend_from_slice(&[230, 30, 30, 255]);
                    } else {
                        data.extend_from_slice(&[30, 30, 230, 255]);
                    }
                }
                let _ = y;
            }
            wr.write_image_data(&data).unwrap();
        }
        let art = import_bytes("brand.png", &bytes_png).unwrap();
        assert_eq!((art.width, art.height), (8, 8));
        assert_eq!(art.fit, ArtFit::Cover);
        assert!(art.wrap_sides);

        let mut project = crate::model::default_project();
        let plain = crate::raster::render(&project, 256, 188, false).0;
        project.enclosure.art = Some(art.clone());
        let wrapped = crate::raster::render(&project, 256, 188, false).0;
        assert_ne!(plain, wrapped, "artwork must change the preview pixels");

        let spec = crate::cycles::spec_json(&project);
        let spec_path = spec["enclosure"]["art"]["path"].as_str().unwrap();
        assert!(std::path::Path::new(spec_path).is_file());
        assert_eq!(spec["enclosure"]["art"]["fit"], "Cover");

        // A different rotation changes the render too.
        let mut rotated = project.clone();
        let stored = rotated.enclosure.art.as_mut().unwrap();
        stored.rotation = 90;
        let turned = crate::raster::render(&rotated, 256, 188, false).0;
        assert_ne!(wrapped, turned, "rotation must change the wrapped preview");

        let data = data_url(&art.file).unwrap();
        assert!(data.starts_with("data:image/png;base64,"));
        std::env::remove_var("PEDAL_FORGE_ARTWORK_DIR");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn base64_encodes_padding() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
    }
}
