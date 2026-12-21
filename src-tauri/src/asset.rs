//! Importing SVG and transparent PNG symbol/icon assets for the Asset part.
//!
//! Every imported image is normalized to an RGBA8 PNG embedded in the project as a
//! `data:image/png;base64,...` URL, so saved projects and the browser bridge stay
//! self-contained.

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

/// Loads a PNG or SVG file into an embedded PNG data URL.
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
    let (w, h, rgba) = if is_svg {
        rasterize_svg(&bytes)?
    } else {
        decode_png_rgba(&bytes).map_err(|e| format!("{}: {e} (use a PNG or SVG image)", path.display()))?
    };
    let (w, h, rgba) = limit_size(w, h, &rgba, MAX_DIM);
    let png_bytes = encode_png(w, h, &rgba)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
    let name = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "asset".into());
    Ok(LoadedAsset {
        data_url: format!("data:image/png;base64,{b64}"),
        aspect: w as f32 / h as f32,
        width: w,
        height: h,
        name,
    })
}

/// Rasterizes an inline SVG document (built-in symbol) to an embedded PNG asset.
pub fn svg_to_loaded_asset(name: &str, svg: &str) -> Result<LoadedAsset, String> {
    let (w, h, rgba) = rasterize_svg(svg.as_bytes())?;
    let (w, h, rgba) = limit_size(w, h, &rgba, MAX_DIM);
    let png_bytes = encode_png(w, h, &rgba)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
    Ok(LoadedAsset {
        data_url: format!("data:image/png;base64,{b64}"),
        aspect: w as f32 / h as f32,
        width: w,
        height: h,
        name: name.to_string(),
    })
}

/// Extracts the PNG bytes from an embedded `data:image/png;base64,...` URL.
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
    fn decodes_png_and_svg_to_data_urls() {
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

        // SVG plus.svg from the Henson reference resources if present, else inline SVG.
        let svg_path = Path::new("/home/camel/Desktop/Project/henson-ui-preview/public/henson/svg/plus.svg");
        let svg_loaded = if svg_path.exists() {
            load_asset_file(svg_path).unwrap()
        } else {
            let p = dir.join("plus.svg");
            std::fs::write(&p, r##"<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17"><path d="M2 8h13M8 2v13" stroke="#000" stroke-width="2"/></svg>"##).unwrap();
            load_asset_file(&p).unwrap()
        };
        assert!(svg_loaded.width == svg_loaded.height && svg_loaded.width >= 17);
        assert!(svg_loaded.data_url.starts_with("data:image/png;base64,"));
        let bytes = decode_data_url(&svg_loaded.data_url).unwrap();
        let (w, h) = png_dimensions(&bytes).unwrap();
        assert_eq!((w, h), (svg_loaded.width, svg_loaded.height));
    }
}
