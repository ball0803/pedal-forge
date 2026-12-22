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
        offset_x: 0.0,
        offset_y: 0.0,
        scale: 1.0,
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

// ----------------------------------------------------------------------------- box net

/// Unfolded enclosure box-net size in millimetres. The top face sits in the
/// centre with the four walls unfolded around it, so the net is wider than the
/// enclosure by one wall height on each side.
pub fn net_size(w: f32, d: f32, h: f32) -> [f32; 2] {
    [w + 2.0 * h, d + 2.0 * h]
}

/// Net coordinates for a point on the enclosure's top face: `x` runs right
/// across the width, `z` runs down the depth (both relative to the centre).
pub fn net_top_uv(x: f32, z: f32, w: f32, d: f32, h: f32) -> [f32; 2] {
    [h + x + w * 0.5, h + z + d * 0.5]
}

/// Which unfolded wall a perimeter point belongs to, from its outward normal.
/// 0 = back (z -), 1 = right (x +), 2 = front (z +), 3 = left (x -).
pub fn net_wall_side(nx: f32, nz: f32) -> u8 {
    if nz.abs() >= nx.abs() {
        if nz < 0.0 { 0 } else { 2 }
    } else if nx > 0.0 {
        1
    } else {
        3
    }
}

/// Net coordinates for a wall point: `(x, z)` is the perimeter position and
/// `drop` is the distance below the lid's top edge (0 at the top, `h` at the
/// base). Shared by the preview rasterizer and the Blender bake.
pub fn net_wall_uv(side: u8, x: f32, z: f32, drop: f32, w: f32, d: f32, h: f32) -> [f32; 2] {
    match side {
        0 => [h + x + w * 0.5, h - drop],
        1 => [h + w + drop, h + z + d * 0.5],
        2 => [h + x + w * 0.5, h + d + drop],
        _ => [h - drop, h + z + d * 0.5],
    }
}

/// Displayed image size in net millimetres for a fit mode. Rotated images swap
/// their width and height so the fit always targets the net's rectangle.
pub fn net_fit_dims(
    net_w: f32,
    net_h: f32,
    img_w: f32,
    img_h: f32,
    fit: ArtFit,
    rotation: u16,
) -> (f32, f32) {
    let rotated = matches!(rotation % 360, 90 | 270);
    let aspect = img_w.max(1.0) / img_h.max(1.0);
    if fit == ArtFit::Stretch {
        return if rotated { (net_h, net_w) } else { (net_w, net_h) };
    }
    let show_h = match fit {
        ArtFit::Cover => {
            if rotated {
                net_w.max(net_h / aspect)
            } else {
                net_h.max(net_w / aspect)
            }
        }
        _ => {
            if rotated {
                net_w.min(net_h / aspect)
            } else {
                net_h.min(net_w / aspect)
            }
        }
    };
    (show_h * aspect, show_h)
}

/// Maps a net point (millimetres, origin at the net's top-left) to image UV
/// coordinates (0..1, v down). The image is scaled by the fit mode, rotated
/// clockwise and panned by `(offset_x, offset_y)` in net millimetres.
#[allow(clippy::too_many_arguments)]
pub fn net_image_uv(
    net_u: f32,
    net_v: f32,
    w: f32,
    d: f32,
    enc_h: f32,
    img_w: f32,
    img_h: f32,
    fit: ArtFit,
    rotation: u16,
    offset_x: f32,
    offset_y: f32,
    scale: f32,
) -> [f32; 2] {
    let [net_w, net_h] = net_size(w, d, enc_h);
    let (fit_w, fit_h) = net_fit_dims(net_w, net_h, img_w, img_h, fit, rotation);
    let factor = scale.max(1e-4);
    let (show_w, show_h) = (fit_w * factor, fit_h * factor);
    let x = net_u - net_w * 0.5 - offset_x;
    let y = net_v - net_h * 0.5 - offset_y;
    let (rx, ry) = match rotation % 360 {
        90 => (y, -x),
        180 => (-x, -y),
        270 => (-y, x),
        _ => (x, y),
    };
    [rx / show_w.max(1e-4) + 0.5, ry / show_h.max(1e-4) + 0.5]
}

// ----------------------------------------------------------------------------- base template

/// Pixels per millimetre in the exported wrap base image. High enough for
/// detailed artwork while keeping every preset's net comfortably under 4k.
pub const TEMPLATE_PX_PER_MM: f32 = 10.0;
const TEMPLATE_MAX_PX: u32 = 4096;

const TEMPLATE_BG: [u8; 3] = [12, 15, 20];
const TEMPLATE_FACE: [u8; 3] = [17, 21, 28];
const TEMPLATE_DOT: [u8; 3] = [160, 175, 200];
const TEMPLATE_OUTLINE: [u8; 3] = [214, 224, 242];
const TEMPLATE_FOLD: [u8; 3] = [138, 154, 180];
const TEMPLATE_LABEL: [u8; 3] = [196, 208, 226];

struct TemplateCanvas {
    width: u32,
    height: u32,
    px: Vec<u8>,
}

impl TemplateCanvas {
    fn new(width: u32, height: u32) -> Self {
        let mut px = Vec::with_capacity((width * height * 4) as usize);
        for _ in 0..(width * height) {
            px.extend_from_slice(&[TEMPLATE_BG[0], TEMPLATE_BG[1], TEMPLATE_BG[2], 255]);
        }
        Self { width, height, px }
    }

    fn blend(&mut self, x: i32, y: i32, rgb: [u8; 3], alpha: f32) {
        if x < 0 || y < 0 || x >= self.width as i32 || y >= self.height as i32 {
            return;
        }
        let a = alpha.clamp(0.0, 1.0);
        if a <= 0.0 {
            return;
        }
        let i = ((y as u32 * self.width + x as u32) * 4) as usize;
        for k in 0..3 {
            let dst = self.px[i + k] as f32;
            let src = rgb[k] as f32;
            self.px[i + k] = (dst + (src - dst) * a + 0.5) as u8;
        }
    }

    fn fill_rect(&mut self, x0: f32, y0: f32, x1: f32, y1: f32, rgb: [u8; 3], alpha: f32) {
        let x0 = x0.round().max(0.0) as i32;
        let y0 = y0.round().max(0.0) as i32;
        let x1 = (x1.round() as i32).min(self.width as i32);
        let y1 = (y1.round() as i32).min(self.height as i32);
        for y in y0..y1 {
            for x in x0..x1 {
                self.blend(x, y, rgb, alpha);
            }
        }
    }

    fn dot(&mut self, cx: f32, cy: f32, radius: f32, rgb: [u8; 3], alpha: f32) {
        let x0 = (cx - radius - 0.5).floor() as i32;
        let x1 = (cx + radius + 0.5).ceil() as i32;
        let y0 = (cy - radius - 0.5).floor() as i32;
        let y1 = (cy + radius + 0.5).ceil() as i32;
        for y in y0..=y1 {
            for x in x0..=x1 {
                let dx = x as f32 + 0.5 - cx;
                let dy = y as f32 + 0.5 - cy;
                let coverage = (radius + 0.5 - (dx * dx + dy * dy).sqrt()).clamp(0.0, 1.0);
                if coverage > 0.0 {
                    self.blend(x, y, rgb, coverage * alpha);
                }
            }
        }
    }

    /// Draws a dashed segment by measuring each pixel's distance to the line
    /// and masking by the dash pattern along the segment.
    #[allow(clippy::too_many_arguments)]
    fn dashed_line(
        &mut self,
        ax: f32,
        ay: f32,
        bx: f32,
        by: f32,
        width: f32,
        dash: f32,
        gap: f32,
        rgb: [u8; 3],
        alpha: f32,
    ) {
        let dx = bx - ax;
        let dy = by - ay;
        let len = (dx * dx + dy * dy).sqrt();
        if len < 1e-4 {
            return;
        }
        let half = width * 0.5;
        let x0 = (ax.min(bx) - half - 1.0).floor() as i32;
        let x1 = (ax.max(bx) + half + 1.0).ceil() as i32;
        let y0 = (ay.min(by) - half - 1.0).floor() as i32;
        let y1 = (ay.max(by) + half + 1.0).ceil() as i32;
        let ux = dx / len;
        let uy = dy / len;
        let period = dash + gap;
        for y in y0..=y1 {
            for x in x0..=x1 {
                let px = x as f32 + 0.5 - ax;
                let py = y as f32 + 0.5 - ay;
                let along = px * ux + py * uy;
                if along < -half || along > len + half {
                    continue;
                }
                let clamped = along.clamp(0.0, len);
                let ox = px - ux * clamped;
                let oy = py - uy * clamped;
                let perp = (ox * ox + oy * oy).sqrt();
                let coverage = (half + 0.5 - perp).clamp(0.0, 1.0);
                if coverage <= 0.0 {
                    continue;
                }
                if period > 0.0 && (clamped % period) > dash {
                    continue;
                }
                self.blend(x, y, rgb, coverage * alpha);
            }
        }
    }

    fn stamp_glyph(&mut self, ch: char, x: i32, y: i32, scale: i32, rgb: [u8; 3], alpha: f32) {
        let Some(rows) = template_glyph(ch) else { return };
        for (row, line) in rows.iter().enumerate() {
            for (col, cell) in line.as_bytes().iter().enumerate() {
                if *cell != b'#' {
                    continue;
                }
                let px0 = x + col as i32 * scale;
                let py0 = y + row as i32 * scale;
                self.fill_rect(
                    px0 as f32,
                    py0 as f32,
                    (px0 + scale) as f32,
                    (py0 + scale) as f32,
                    rgb,
                    alpha,
                );
            }
        }
    }

    fn label(&mut self, text: &str, cx: f32, cy: f32, scale: i32, rgb: [u8; 3], alpha: f32) {
        let chars: Vec<char> = text.chars().collect();
        if chars.is_empty() {
            return;
        }
        let advance = 6 * scale;
        let width = (chars.len() as i32 - 1) * advance + 5 * scale;
        let height = 7 * scale;
        let x0 = cx.round() as i32 - width / 2;
        let y0 = cy.round() as i32 - height / 2;
        for (i, ch) in chars.iter().enumerate() {
            self.stamp_glyph(*ch, x0 + i as i32 * advance, y0, scale, rgb, alpha);
        }
    }
}

/// Minimal 5×7 pixel glyphs for the face labels on the exported base image.
fn template_glyph(ch: char) -> Option<[&'static str; 7]> {
    let rows = match ch {
        'A' => [" ### ", "#   #", "#   #", "#####", "#   #", "#   #", "#   #"],
        'B' => ["#### ", "#   #", "#   #", "#### ", "#   #", "#   #", "#### "],
        'C' => [" ### ", "#   #", "#    ", "#    ", "#    ", "#   #", " ### "],
        'E' => ["#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#####"],
        'F' => ["#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#    "],
        'G' => [" ### ", "#   #", "#    ", "# ###", "#   #", "#   #", " ### "],
        'H' => ["#   #", "#   #", "#   #", "#####", "#   #", "#   #", "#   #"],
        'I' => ["#####", "  #  ", "  #  ", "  #  ", "  #  ", "  #  ", "#####"],
        'K' => ["#   #", "#  # ", "# #  ", "##   ", "# #  ", "#  # ", "#   #"],
        'L' => ["#    ", "#    ", "#    ", "#    ", "#    ", "#    ", "#####"],
        'N' => ["#   #", "##  #", "# # #", "#  ##", "#   #", "#   #", "#   #"],
        'O' => [" ### ", "#   #", "#   #", "#   #", "#   #", "#   #", " ### "],
        'P' => ["#### ", "#   #", "#   #", "#### ", "#    ", "#    ", "#    "],
        'R' => ["#### ", "#   #", "#   #", "#### ", "# #  ", "#  # ", "#   #"],
        'T' => ["#####", "  #  ", "  #  ", "  #  ", "  #  ", "  #  ", "  #  "],
        ' ' => ["     ", "     ", "     ", "     ", "     ", "     ", "     "],
        _ => return None,
    };
    Some(rows)
}

/// Renders the unfolded enclosure box net as a dark dot-grid PNG that artists
/// can paint over. Its pixel bounds match the net rectangle, so importing it
/// with the default Cover fit lines the printed outline up with the wrap.
pub fn wrap_template_png(w: f32, d: f32, h: f32) -> Result<Vec<u8>, String> {
    for (name, value) in [("width", w), ("depth", d), ("height", h)] {
        if !value.is_finite() || value <= 0.0 || value > 500.0 {
            return Err(format!("Enclosure {name} is not valid for a wrap template."));
        }
    }
    let [net_w, net_h] = net_size(w, d, h);
    let width = ((net_w * TEMPLATE_PX_PER_MM).ceil() as u32).max(1);
    let height = ((net_h * TEMPLATE_PX_PER_MM).ceil() as u32).max(1);
    if width > TEMPLATE_MAX_PX || height > TEMPLATE_MAX_PX {
        return Err("This enclosure is too large to export a wrap base image.".into());
    }
    let px = |mm: f32| mm * TEMPLATE_PX_PER_MM;
    let mut canvas = TemplateCanvas::new(width, height);

    // Unfolded cross: top face in the centre, walls on each side.
    let (top_x0, top_y0, top_x1, top_y1) = (px(h), px(h), px(h + w), px(h + d));
    let faces = [
        (top_x0, top_y0, top_x1, top_y1),
        (top_x0, px(0.0), top_x1, top_y0),         // back
        (top_x0, top_y1, top_x1, px(h + d + h)),   // front
        (px(0.0), top_y0, top_x0, top_y1),         // left
        (top_x1, top_y0, px(w + h + h), top_y1),   // right
    ];
    for (x0, y0, x1, y1) in faces {
        canvas.fill_rect(x0, y0, x1, y1, TEMPLATE_FACE, 1.0);
    }

    // Dot grid over the whole sheet, matching the stage preview board.
    let spacing = px(5.0);
    let mut gy = spacing * 0.5;
    while gy < height as f32 {
        let mut gx = spacing * 0.5;
        while gx < width as f32 {
            canvas.dot(gx, gy, 1.35, TEMPLATE_DOT, 0.14);
            gx += spacing;
        }
        gy += spacing;
    }

    let pad = 2.0_f32;
    let clamp_x = |value: f32| value.clamp(pad, width as f32 - pad);
    let clamp_y = |value: f32| value.clamp(pad, height as f32 - pad);
    // Dashed folds: the four creases around the top face.
    let folds = [
        ((top_x0, top_y0), (top_x1, top_y0)),
        ((top_x1, top_y0), (top_x1, top_y1)),
        ((top_x1, top_y1), (top_x0, top_y1)),
        ((top_x0, top_y1), (top_x0, top_y0)),
    ];
    for ((ax, ay), (bx, by)) in folds {
        canvas.dashed_line(ax, ay, bx, by, 1.4, 9.0, 9.0, TEMPLATE_FOLD, 0.55);
    }

    // Dashed outer cut line (inset slightly so the stroke stays inside the sheet).
    let outline = [
        (clamp_x(top_x0), clamp_y(px(0.0))),
        (clamp_x(top_x1), clamp_y(px(0.0))),
        (clamp_x(top_x1), clamp_y(top_y0)),
        (clamp_x(px(w + h + h)), clamp_y(top_y0)),
        (clamp_x(px(w + h + h)), clamp_y(top_y1)),
        (clamp_x(top_x1), clamp_y(top_y1)),
        (clamp_x(top_x1), clamp_y(px(h + d + h))),
        (clamp_x(top_x0), clamp_y(px(h + d + h))),
        (clamp_x(top_x0), clamp_y(top_y1)),
        (clamp_x(px(0.0)), clamp_y(top_y1)),
        (clamp_x(px(0.0)), clamp_y(top_y0)),
        (clamp_x(top_x0), clamp_y(top_y0)),
        (clamp_x(top_x0), clamp_y(px(0.0))),
    ];
    for pair in outline.windows(2) {
        let (ax, ay) = pair[0];
        let (bx, by) = pair[1];
        canvas.dashed_line(ax, ay, bx, by, 2.2, 18.0, 12.0, TEMPLATE_OUTLINE, 0.95);
    }

    // Face names in the middle of each panel.
    let scale = 4;
    canvas.label("BACK", (top_x0 + top_x1) * 0.5, (px(0.0) + top_y0) * 0.5, scale, TEMPLATE_LABEL, 0.5);
    canvas.label("FRONT", (top_x0 + top_x1) * 0.5, (top_y1 + px(h + d + h)) * 0.5, scale, TEMPLATE_LABEL, 0.5);
    canvas.label("LEFT", (px(0.0) + top_x0) * 0.5, (top_y0 + top_y1) * 0.5, scale, TEMPLATE_LABEL, 0.5);
    canvas.label("RIGHT", (top_x1 + px(w + h + h)) * 0.5, (top_y0 + top_y1) * 0.5, scale, TEMPLATE_LABEL, 0.5);
    canvas.label("TOP", (top_x0 + top_x1) * 0.5, (top_y0 + top_y1) * 0.5, scale + 1, TEMPLATE_LABEL, 0.55);

    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, width, height);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc
            .write_header()
            .map_err(|e| format!("Could not write wrap base image: {e}"))?;
        writer
            .write_image_data(&canvas.px)
            .map_err(|e| format!("Could not write wrap base image: {e}"))?;
    }
    Ok(out)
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

        // Panning the image across the net changes the render and reaches Cycles.
        let mut panned = project.clone();
        let stored = panned.enclosure.art.as_mut().unwrap();
        stored.offset_x = 14.0;
        stored.offset_y = -9.0;
        let shifted = crate::raster::render(&panned, 256, 188, false).0;
        assert_ne!(wrapped, shifted, "offset must change the wrapped preview");
        let spec = crate::cycles::spec_json(&panned);
        assert_eq!(spec["enclosure"]["art"]["offset_x"], 14.0);
        assert_eq!(spec["enclosure"]["art"]["offset_y"], -9.0);

        // Resizing the image changes the render too.
        let mut scaled = project.clone();
        scaled.enclosure.art.as_mut().unwrap().scale = 1.75;
        let zoomed = crate::raster::render(&scaled, 256, 188, false).0;
        assert_ne!(wrapped, zoomed, "scale must change the wrapped preview");
        assert_eq!(crate::cycles::spec_json(&scaled)["enclosure"]["art"]["scale"], 1.75);

        let data = data_url(&art.file).unwrap();
        assert!(data.starts_with("data:image/png;base64,"));
        std::env::remove_var("PEDAL_FORGE_ARTWORK_DIR");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn net_layout_unfolds_all_four_walls() {
        let (w, d, h) = (60.0, 100.0, 30.0);
        assert_eq!(net_size(w, d, h), [120.0, 160.0]);
        assert_eq!(net_top_uv(0.0, 0.0, w, d, h), [60.0, 80.0]);
        // Wall top edges coincide with the matching top-face edges.
        assert_eq!(
            net_wall_uv(0, 10.0, -d * 0.5, 0.0, w, d, h),
            net_top_uv(10.0, -d * 0.5, w, d, h)
        );
        assert_eq!(
            net_wall_uv(1, w * 0.5, 12.0, 0.0, w, d, h),
            net_top_uv(w * 0.5, 12.0, w, d, h)
        );
        assert_eq!(
            net_wall_uv(2, -5.0, d * 0.5, 0.0, w, d, h),
            net_top_uv(-5.0, d * 0.5, w, d, h)
        );
        assert_eq!(
            net_wall_uv(3, -w * 0.5, -12.0, 0.0, w, d, h),
            net_top_uv(-w * 0.5, -12.0, w, d, h)
        );
        // Dropping down the walls unfolds the flaps outward by the drop.
        assert_eq!(net_wall_uv(0, 0.0, -d * 0.5, 7.0, w, d, h), [60.0, h - 7.0]);
        assert_eq!(net_wall_uv(2, 0.0, d * 0.5, 7.0, w, d, h), [60.0, h + d + 7.0]);
        assert_eq!(net_wall_uv(1, w * 0.5, 0.0, 7.0, w, d, h), [h + w + 7.0, h + d * 0.5]);
        assert_eq!(net_wall_uv(3, -w * 0.5, 0.0, 7.0, w, d, h), [h - 7.0, h + d * 0.5]);
        assert_eq!(net_wall_side(0.0, -1.0), 0);
        assert_eq!(net_wall_side(1.0, 0.0), 1);
        assert_eq!(net_wall_side(0.0, 1.0), 2);
        assert_eq!(net_wall_side(-1.0, 0.0), 3);
    }

    #[test]
    fn net_image_uv_supports_fit_rotation_and_pan() {
        let (w, d, h) = (60.0, 100.0, 30.0);
        let (net_w, net_h) = (120.0, 160.0);
        let centre = net_image_uv(
            net_w * 0.5, net_h * 0.5, w, d, h, 100.0, 100.0, ArtFit::Cover, 0, 0.0, 0.0, 1.0,
        );
        assert!((centre[0] - 0.5).abs() < 1e-6 && (centre[1] - 0.5).abs() < 1e-6);
        // Cover on a 120x160 net with a square image shows 160x160 (crop vertically).
        let left =
            net_image_uv(0.0, net_h * 0.5, w, d, h, 100.0, 100.0, ArtFit::Cover, 0, 0.0, 0.0, 1.0);
        assert!((left[0] - (0.5 - 60.0 / 160.0)).abs() < 1e-6);
        assert!((left[1] - 0.5).abs() < 1e-6);
        // Contain fits 120x120 so the net's left edge is the image edge.
        let contain = net_image_uv(
            0.0, net_h * 0.5, w, d, h, 100.0, 100.0, ArtFit::Contain, 0, 0.0, 0.0, 1.0,
        );
        assert!((contain[0] - 0.0).abs() < 1e-6);
        // Panning the image right moves the sampled content at the centre left.
        let pan = net_image_uv(
            net_w * 0.5, net_h * 0.5, w, d, h, 100.0, 100.0, ArtFit::Stretch, 0, 12.0, 0.0, 1.0,
        );
        assert!((pan[0] - (0.5 - 12.0 / net_w)).abs() < 1e-6);
        assert!((pan[1] - 0.5).abs() < 1e-6);
        // A 90° clockwise turn maps right-of-centre on the net to the image top.
        let rot = net_image_uv(
            net_w * 0.5 + 10.0, net_h * 0.5, w, d, h, 100.0, 100.0, ArtFit::Stretch, 90, 0.0, 0.0,
            1.0,
        );
        assert!((rot[0] - 0.5).abs() < 1e-6);
        assert!((rot[1] - (0.5 - 10.0 / net_w)).abs() < 1e-6);
        // Resizing to 2× halves the net span sampled from the image.
        let zoom = net_image_uv(
            net_w * 0.5 + 10.0, net_h * 0.5, w, d, h, 100.0, 100.0, ArtFit::Stretch, 0, 0.0, 0.0,
            2.0,
        );
        assert!((zoom[0] - (0.5 + 10.0 / (net_w * 2.0))).abs() < 1e-6);
        assert!((zoom[1] - 0.5).abs() < 1e-6);
    }

    #[test]
    fn wrap_template_png_matches_net_and_changes_with_preset() {
        let a = wrap_template_png(20.0, 30.0, 10.0).unwrap();
        let dec = decode_png(&a).unwrap();
        assert_eq!((dec.width, dec.height), (400, 500));
        let brightest = dec
            .rgba
            .chunks_exact(4)
            .map(|px| px[0].max(px[1]).max(px[2]))
            .max()
            .unwrap();
        assert!(brightest > 150, "template should draw visible outline and labels");
        let b = wrap_template_png(30.0, 40.0, 10.0).unwrap();
        let dec_b = decode_png(&b).unwrap();
        assert_eq!((dec_b.width, dec_b.height), (500, 600));
        assert_ne!(a, b);
        assert!(wrap_template_png(0.0, 30.0, 10.0).is_err());
    }

    #[test]
    fn base64_encodes_padding() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
    }
}
