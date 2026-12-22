//! Importing SVG and transparent PNG symbol/icon assets for the Asset part.
//!
//! SVG images stay SVG: they are embedded in the project as
//! `data:image/svg+xml;base64,...` URLs, so they remain crisp at any size and
//! can be recoloured by the part's `color`. Raster PNG imports stay embedded as
//! `data:image/png;base64,...` URLs.

use std::io::Cursor;
use std::path::Path;

use base64::Engine;

pub struct LoadedAsset {
    pub data_url: String,
    pub aspect: f32,
    pub width: u32,
    pub height: u32,
    pub name: String,
}

const MAX_DIM: u32 = 512;

fn encode_png(w: u32, h: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut wr = enc.write_header().map_err(|e| format!("PNG encode error: {e}"))?;
        wr.write_image_data(rgba).map_err(|e| format!("PNG encode error: {e}"))?;
    }
    Ok(out)
}

/// Decodes any PNG supported by the `png` crate into straight RGBA8 at its native size.
fn decode_png_rgba(bytes: &[u8]) -> Result<(u32, u32, Vec<u8>), String> {
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("Could not read PNG: {e}"))?;
    let mut data = vec![0u8; reader.output_buffer_size()];
    let info = reader
        .next_frame(&mut data)
        .map_err(|e| format!("Could not decode PNG: {e}"))?;
    let (w, h) = (info.width, info.height);
    if w == 0 || h == 0 {
        return Err("Image has zero size".into());
    }
    let src = &data[..info.buffer_size()];
    let mut rgba = Vec::with_capacity((w * h * 4) as usize);
    match info.color_type {
        png::ColorType::Rgba => rgba.extend_from_slice(src),
        png::ColorType::Rgb => {
            for px in src.chunks_exact(3) {
                rgba.extend_from_slice(&[px[0], px[1], px[2], 255]);
            }
        }
        png::ColorType::Grayscale => {
            for &g in src {
                rgba.extend_from_slice(&[g, g, g, 255]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            for px in src.chunks_exact(2) {
                rgba.extend_from_slice(&[px[0], px[0], px[0], px[1]]);
            }
        }
        png::ColorType::Indexed => {
            return Err("Unsupported indexed PNG (expansion failed)".into());
        }
    }
    Ok((w, h, rgba))
}

/// Nearest-neighbour downscale for images larger than `max_dim` on their longest side.
fn limit_size(w: u32, h: u32, rgba: &[u8], max_dim: u32) -> (u32, u32, Vec<u8>) {
    let longest = w.max(h);
    if longest <= max_dim {
        return (w, h, rgba.to_vec());
    }
    let nw = ((w as f32) * (max_dim as f32 / longest as f32)).round().max(1.0) as u32;
    let nh = ((h as f32) * (max_dim as f32 / longest as f32)).round().max(1.0) as u32;
    let mut out = Vec::with_capacity((nw * nh * 4) as usize);
    for y in 0..nh {
        let sy = ((y as f32 + 0.5) * h as f32 / nh as f32) as u32;
        for x in 0..nw {
            let sx = ((x as f32 + 0.5) * w as f32 / nw as f32) as u32;
            let i = ((sy.min(h - 1) * w + sx.min(w - 1)) * 4) as usize;
            out.extend_from_slice(&rgba[i..i + 4]);
        }
    }
    (nw, nh, out)
}

/// Rasterizes an SVG document to straight RGBA8, limited to 512 px on the longest side.
fn rasterize_svg(bytes: &[u8]) -> Result<(u32, u32, Vec<u8>), String> {
    let opt = resvg::usvg::Options::default();
    let tree = resvg::usvg::Tree::from_data(bytes, &opt)
        .map_err(|e| format!("Could not parse SVG: {e}"))?;
    let size = tree.size().to_int_size();
    let (w0, h0) = (size.width().max(1), size.height().max(1));
    let longest = w0.max(h0) as f32;
    let scale = if longest > MAX_DIM as f32 {
        MAX_DIM as f32 / longest
    } else {
        1.0
    };
    // Render at 2x for small icons so they stay crisp in renders and textures.
    let boost = if longest <= 128.0 { 2.0 } else { 1.0 };
    let final_scale = scale * boost;
    let w = ((w0 as f32 * final_scale).round() as u32).max(1);
    let h = ((h0 as f32 * final_scale).round() as u32).max(1);
    let mut pixmap = resvg::tiny_skia::Pixmap::new(w, h)
        .ok_or_else(|| "Could not allocate SVG pixmap".to_string())?;
    let transform = resvg::tiny_skia::Transform::from_scale(
        w as f32 / w0 as f32,
        h as f32 / h0 as f32,
    );
    resvg::render(&tree, transform, &mut pixmap.as_mut());
    // tiny-skia stores premultiplied RGBA; convert to straight alpha for PNG.
    let src = pixmap.data();
    let mut rgba = Vec::with_capacity((w * h * 4) as usize);
    for px in src.chunks_exact(4) {
        let a = px[3];
        if a == 0 {
            rgba.extend_from_slice(&[0, 0, 0, 0]);
        } else if a == 255 {
            rgba.extend_from_slice(px);
        } else {
            let un = |c: u8| -> u8 { ((c as u16 * 255 + a as u16 / 2) / a as u16).min(255) as u8 };
            rgba.extend_from_slice(&[un(px[0]), un(px[1]), un(px[2]), a]);
        }
    }
    Ok((w, h, rgba))
}

/// Natural pixel dimensions of an SVG document.
fn svg_size(bytes: &[u8]) -> Result<(u32, u32), String> {
    let opt = resvg::usvg::Options::default();
    let tree = resvg::usvg::Tree::from_data(bytes, &opt)
        .map_err(|e| format!("Could not parse SVG: {e}"))?;
    let size = tree.size();
    let w = size.width().round().max(1.0) as u32;
    let h = size.height().round().max(1.0) as u32;
    Ok((w.max(1), h.max(1)))
}

fn svg_data_url(svg: &str) -> String {
    let b64 = base64::engine::general_purpose::STANDARD.encode(svg.as_bytes());
    format!("data:image/svg+xml;base64,{b64}")
}

/// Whether an embedded data URL contains an SVG document.
pub fn is_svg_data_url(data_url: &str) -> bool {
    data_url.starts_with("data:image/svg+xml")
}

fn percent_decode(input: &str) -> Vec<u8> {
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
        out.push(bytes[i]);
        i += 1;
    }
    out
}

/// Decodes a text data URL (base64 or percent-encoded) into its text content.
pub fn decode_data_url_text(data_url: &str) -> Result<String, String> {
    let (header, body) = data_url
        .split_once(',')
        .ok_or_else(|| "Invalid asset data URL".to_string())?;
    let bytes = if header.contains(";base64") {
        base64::engine::general_purpose::STANDARD
            .decode(body.trim())
            .map_err(|e| format!("Invalid asset base64: {e}"))?
    } else {
        percent_decode(body)
    };
    String::from_utf8(bytes).map_err(|e| format!("Invalid asset text: {e}"))
}

fn css_hex(color: [f32; 3]) -> String {
    let byte = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("#{:02x}{:02x}{:02x}", byte(color[0]), byte(color[1]), byte(color[2]))
}

const PAINT_ATTRS: [&str; 6] = [
    "fill",
    "stroke",
    "stop-color",
    "flood-color",
    "lighting-color",
    "style",
];
const PAINT_STYLE_KEYS: [&str; 5] = [
    "fill",
    "stroke",
    "stop-color",
    "flood-color",
    "lighting-color",
];

fn is_recolorable_paint(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "none" | "transparent" | "inherit" | "initial" | "unset"
    ) {
        return false;
    }
    !lower.starts_with("url(")
}

fn recolor_style(style: &str, color: &str) -> String {
    style
        .split(';')
        .map(|decl| {
            let Some((name, value)) = decl.split_once(':') else {
                return decl.to_string();
            };
            let key = name.trim().to_ascii_lowercase();
            if PAINT_STYLE_KEYS.contains(&key.as_str()) && is_recolorable_paint(value) {
                format!("{name}:{color}")
            } else {
                decl.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(";")
}

fn attr_boundary(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b':'
}

fn ascii_eq_ignore_case(bytes: &[u8], pos: usize, needle: &[u8]) -> bool {
    pos + needle.len() <= bytes.len()
        && bytes[pos..pos + needle.len()]
            .iter()
            .zip(needle)
            .all(|(a, b)| a.to_ascii_lowercase() == *b)
}

fn recolor_attributes(tag: &str, color: &str) -> String {
    let bytes = tag.as_bytes();
    let mut out = String::with_capacity(tag.len());
    let mut i = 0;
    while i < bytes.len() {
        let mut handled = false;
        for name in PAINT_ATTRS {
            let needle = name.as_bytes();
            if ascii_eq_ignore_case(bytes, i, needle) {
                let prev_ok = i == 0 || !attr_boundary(bytes[i - 1]);
                let next_pos = i + needle.len();
                let next_ok = next_pos == bytes.len() || !attr_boundary(bytes[next_pos]);
                if prev_ok && next_ok {
                    let mut j = next_pos;
                    while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    if j < bytes.len() && bytes[j] == b'=' {
                        j += 1;
                        while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                            j += 1;
                        }
                        if j < bytes.len() && (bytes[j] == b'"' || bytes[j] == b'\'') {
                            let quote = bytes[j] as char;
                            let vstart = j + 1;
                            let mut vend = vstart;
                            while vend < bytes.len() && bytes[vend] != bytes[j] {
                                vend += 1;
                            }
                            if vend < bytes.len() {
                                let value = &tag[vstart..vend];
                                let replacement = if name == "style" {
                                    recolor_style(value, color)
                                } else if is_recolorable_paint(value) {
                                    color.to_string()
                                } else {
                                    value.to_string()
                                };
                                out.push_str(&tag[i..vstart]);
                                out.push_str(&replacement);
                                out.push(quote);
                                i = vend + 1;
                                handled = true;
                                break;
                            }
                        }
                    }
                }
            }
        }
        if handled {
            continue;
        }
        let ch = tag[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn has_attribute(tag: &str, target: &str) -> bool {
    let bytes = tag.as_bytes();
    let needle = target.as_bytes();
    if needle.is_empty() {
        return false;
    }
    for i in 0..bytes.len() {
        if ascii_eq_ignore_case(bytes, i, needle) {
            let prev_ok = i == 0 || !attr_boundary(bytes[i - 1]);
            let next_pos = i + needle.len();
            let next_ok = next_pos == bytes.len() || !attr_boundary(bytes[next_pos]);
            if prev_ok && next_ok {
                let mut j = next_pos;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && bytes[j] == b'=' {
                    return true;
                }
            }
        }
    }
    false
}

/// Recolours a monochrome SVG document by rewriting explicit paint colours and
/// filling shapes that rely on the default black fill. `none`, `transparent`
/// and `url(...)` paints are preserved.
pub fn recolor_svg(svg: &str, color: [f32; 3]) -> String {
    let hex = css_hex(color);
    let bytes = svg.as_bytes();
    let mut out = String::with_capacity(svg.len() + 32);
    let mut i = 0;
    let mut root_done = false;
    while i < bytes.len() {
        if bytes[i] != b'<' {
            let ch = svg[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
            continue;
        }
        let rest = &svg[i..];
        let skip = if rest.starts_with("<!--") {
            rest.find("-->").map(|p| p + 3)
        } else if rest.starts_with("<![CDATA[") {
            rest.find("]]>").map(|p| p + 3)
        } else if rest.starts_with("<?") {
            rest.find("?>").map(|p| p + 2)
        } else {
            None
        };
        if let Some(len) = skip {
            out.push_str(&rest[..len]);
            i += len;
            continue;
        }
        let mut j = i + 1;
        let mut quote: Option<u8> = None;
        while j < bytes.len() {
            let b = bytes[j];
            if let Some(q) = quote {
                if b == q {
                    quote = None;
                }
            } else if b == b'"' || b == b'\'' {
                quote = Some(b);
            } else if b == b'>' {
                j += 1;
                break;
            }
            j += 1;
        }
        if j <= i + 1 || bytes.get(j - 1) != Some(&b'>') {
            out.push_str(&svg[i..]);
            break;
        }
        let tag = &svg[i..j];
        let is_root = !root_done
            && ascii_eq_ignore_case(tag.as_bytes(), 0, b"<svg")
            && (tag.len() == 4 || !attr_boundary(tag.as_bytes()[4]));
        let mut processed = recolor_attributes(tag, &hex);
        if is_root {
            root_done = true;
            if !has_attribute(&processed, "fill") {
                let insert_at = if processed.ends_with("/>") {
                    processed.len() - 2
                } else {
                    processed.len() - 1
                };
                processed.insert_str(insert_at, &format!(" fill=\"{hex}\""));
            }
        }
        out.push_str(&processed);
        i = j;
    }
    out
}

/// Returns the asset data URL with its SVG colour replaced by `color`.
/// Raster PNG data URLs are returned unchanged.
pub fn colored_asset_data_url(data_url: &str, color: [f32; 3]) -> String {
    if !is_svg_data_url(data_url) {
        return data_url.to_string();
    }
    match decode_data_url_text(data_url) {
        Ok(svg) => svg_data_url(&recolor_svg(&svg, color)),
        Err(_) => data_url.to_string(),
    }
}

/// Rasterizes an asset data URL to embedded PNG bytes (used by Cycles exports).
/// SVG assets are recoloured with `color` before rasterizing.
pub fn asset_png_bytes(data_url: &str, color: [f32; 3]) -> Result<Vec<u8>, String> {
    if is_svg_data_url(data_url) {
        let svg = decode_data_url_text(data_url)?;
        let svg = recolor_svg(&svg, color);
        let (w, h, rgba) = rasterize_svg(svg.as_bytes())?;
        let (w, h, rgba) = limit_size(w, h, &rgba, MAX_DIM);
        encode_png(w, h, &rgba)
    } else {
        decode_data_url(data_url)
    }
}

/// PNG data URL version of [`asset_png_bytes`], for the Blender scene spec.
pub fn asset_png_data_url(data_url: &str, color: [f32; 3]) -> Result<String, String> {
    if !is_svg_data_url(data_url) {
        return Ok(data_url.to_string());
    }
    let png = asset_png_bytes(data_url, color)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png);
    Ok(format!("data:image/png;base64,{b64}"))
}

/// Loads a PNG or SVG file into an embedded data URL. SVG stays SVG.
pub fn load_asset_file(path: &Path) -> Result<LoadedAsset, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    if bytes.is_empty() {
        return Err("Image file is empty".into());
    }
    let is_svg = path
        .extension()
        .map(|e| e.to_string_lossy().eq_ignore_ascii_case("svg"))
        .unwrap_or(false)
        || bytes.windows(4).take(256).any(|w| w.eq_ignore_ascii_case(b"<svg"));
    let name = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "asset".into());
    if is_svg {
        let svg = std::str::from_utf8(&bytes)
            .map_err(|_| format!("{}: SVG file is not valid UTF-8", path.display()))?;
        let (w, h) = svg_size(&bytes)?;
        return Ok(LoadedAsset {
            data_url: svg_data_url(svg),
            aspect: w as f32 / h as f32,
            width: w,
            height: h,
            name,
        });
    }
    let (w, h, rgba) = decode_png_rgba(&bytes)
        .map_err(|e| format!("{}: {e} (use a PNG or SVG image)", path.display()))?;
    let (w, h, rgba) = limit_size(w, h, &rgba, MAX_DIM);
    let png_bytes = encode_png(w, h, &rgba)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
    Ok(LoadedAsset {
        data_url: format!("data:image/png;base64,{b64}"),
        aspect: w as f32 / h as f32,
        width: w,
        height: h,
        name,
    })
}

/// Embeds an inline SVG document (built-in symbol) as an SVG data URL.
pub fn svg_to_loaded_asset(name: &str, svg: &str) -> Result<LoadedAsset, String> {
    let (w, h) = svg_size(svg.as_bytes())?;
    Ok(LoadedAsset {
        data_url: svg_data_url(svg),
        aspect: w as f32 / h as f32,
        width: w,
        height: h,
        name: name.to_string(),
    })
}

/// Extracts the raw bytes from an embedded base64 data URL.
pub fn decode_data_url(data_url: &str) -> Result<Vec<u8>, String> {
    let b64 = data_url
        .split_once(',')
        .map(|(_, b)| b)
        .ok_or_else(|| "Invalid asset data URL".to_string())?;
    base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("Invalid asset base64: {e}"))
}

/// PNG pixel dimensions read from the file header.
pub fn png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 24 || &bytes[12..16] != b"IHDR" {
        return None;
    }
    let w = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
    let h = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
    Some((w, h))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_png_and_keeps_svg_as_svg() {
        // 2x2 red PNG generated in-memory with the png crate.
        let png = encode_png(2, 2, &[255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 1, 2, 3, 0]).unwrap();
        let dir = std::env::temp_dir().join("pf_asset_test");
        std::fs::create_dir_all(&dir).unwrap();
        let png_path = dir.join("dot.png");
        std::fs::write(&png_path, &png).unwrap();
        let loaded = load_asset_file(&png_path).unwrap();
        assert_eq!((loaded.width, loaded.height), (2, 2));
        assert!((loaded.aspect - 1.0).abs() < 1e-6);
        assert_eq!(loaded.name, "dot");
        assert!(loaded.data_url.starts_with("data:image/png;base64,"));
        let bytes = decode_data_url(&loaded.data_url).unwrap();
        assert_eq!(png_dimensions(&bytes), Some((2, 2)));

        // SVG stays an embedded SVG document instead of being rasterized.
        let p = dir.join("plus.svg");
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" fill="none" stroke="#000" stroke-width="2"><path d="M2 8h13M8 2v13"/></svg>"##;
        std::fs::write(&p, svg).unwrap();
        let svg_loaded = load_asset_file(&p).unwrap();
        assert_eq!((svg_loaded.width, svg_loaded.height), (17, 17));
        assert!(svg_loaded.data_url.starts_with("data:image/svg+xml;base64,"));
        assert_eq!(decode_data_url_text(&svg_loaded.data_url).unwrap(), svg);
        // Exports still rasterize SVG assets to PNG.
        let png_bytes = asset_png_bytes(&svg_loaded.data_url, [1.0, 0.0, 0.0]).unwrap();
        let (w, h) = png_dimensions(&png_bytes).unwrap();
        assert_eq!(w, h);
        assert!(w >= 17);
    }

    #[test]
    fn recolors_svg_paint_without_touching_none_or_urls() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="#0a0806"><path d="M0 0h10" style="fill:red;stroke:none"/><rect fill="url(#g)"/></svg>"##;
        let colored = recolor_svg(svg, [1.0, 0.0, 0.0]);
        assert!(colored.contains("stroke=\"#ff0000\""), "{colored}");
        assert!(colored.contains("fill=\"none\""), "{colored}");
        assert!(colored.contains("style=\"fill:#ff0000;stroke:none\""), "{colored}");
        assert!(colored.contains("fill=\"url(#g)\""), "{colored}");
        assert!(!colored.contains("#0a0806"));
        assert!(!colored.contains("fill:red"));

        // A root without a fill attribute gets the recoloured default fill.
        let plain = recolor_svg(r##"<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h4"/></svg>"##, [0.0, 0.5, 1.0]);
        assert!(plain.contains("<svg xmlns=\"http://www.w3.org/2000/svg\" fill=\"#0080ff\">"), "{plain}");
    }

    #[test]
    fn colored_data_url_recolors_base64_svg() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0h8" stroke="#000"/></svg>"##;
        let url = svg_data_url(svg);
        let colored = colored_asset_data_url(&url, [0.0, 1.0, 0.0]);
        assert!(colored.starts_with("data:image/svg+xml;base64,"));
        let text = decode_data_url_text(&colored).unwrap();
        assert!(text.contains("stroke=\"#00ff00\""), "{text}");
        // Raster PNG assets pass through unchanged.
        let png_url = "data:image/png;base64,AAAA";
        assert_eq!(colored_asset_data_url(png_url, [0.0, 1.0, 0.0]), png_url);
    }
}
