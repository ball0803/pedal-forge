//! HTTP development bridge for the browser preview.
//!
//! Serves the exact same Rust core functions as the Tauri application over a
//! small std-only HTTP/1.1 server. It is used only by `scripts/browser.sh` via
//! the Vite `/api` proxy; the desktop application never starts it.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;
use std::time::Duration;

use pedal_forge_lib::actions::{self, Action};
use pedal_forge_lib::art;
use pedal_forge_lib::font;
use pedal_forge_lib::model::Project;
use pedal_forge_lib::preview::{self, RenderRequest};
use pedal_forge_lib::settings::{self, Settings};
use pedal_forge_lib::{bootstrap_payload, blender_info};

const MAX_BODY: usize = 40 * 1024 * 1024;

const CORS_HEADERS: &str = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: content-type\r\nAccess-Control-Allow-Methods: GET,POST,OPTIONS\r\n";

struct Response {
    status: u16,
    content_type: &'static str,
    body: Vec<u8>,
}

impl Response {
    fn json(status: u16, value: &serde_json::Value) -> Self {
        Response {
            status,
            content_type: "application/json",
            body: serde_json::to_vec(value).unwrap_or_else(|_| b"{\"error\":\"encoding failed\"}".to_vec()),
        }
    }

    fn ok_json<T: serde::Serialize>(value: &T) -> Self {
        match serde_json::to_vec(value) {
            Ok(body) => Response { status: 200, content_type: "application/json", body },
            Err(e) => Response::json(500, &serde_json::json!({ "error": format!("encoding failed: {e}") })),
        }
    }

    fn error(status: u16, message: impl Into<String>) -> Self {
        Response::json(status, &serde_json::json!({ "error": message.into() }))
    }

    fn bytes(body: Vec<u8>) -> Self {
        Response { status: 200, content_type: "application/octet-stream", body }
    }

    fn png(body: Vec<u8>) -> Self {
        Response { status: 200, content_type: "image/png", body }
    }

    fn empty(status: u16) -> Self {
        Response { status, content_type: "text/plain", body: Vec::new() }
    }

    fn reason(&self) -> &'static str {
        match self.status {
            200 => "OK",
            204 => "No Content",
            400 => "Bad Request",
            404 => "Not Found",
            405 => "Method Not Allowed",
            413 => "Payload Too Large",
            500 => "Internal Server Error",
            _ => "OK",
        }
    }

    fn write_to(&self, stream: &mut TcpStream) -> std::io::Result<()> {
        let head = format!(
            "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n{}\r\n",
            self.status,
            self.reason(),
            self.content_type,
            self.body.len(),
            CORS_HEADERS
        );
        stream.write_all(head.as_bytes())?;
        if !self.body.is_empty() {
            stream.write_all(&self.body)?;
        }
        stream.flush()
    }
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(v) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((name, value)) = pair.split_once('=') {
            if name == key {
                return Some(percent_decode(value));
            }
        }
    }
    None
}

fn handle_artwork_import(body: &[u8], name: &str) -> Response {
    match art::import_bytes(name, body) {
        Ok(imported) => Response::ok_json(&imported),
        Err(e) => Response::error(400, e),
    }
}

/// Saves an uploaded SVG/PNG for an Asset part and returns its temp path so the
/// core action `addAsset` / `replaceAsset` can read it like a desktop file path.
fn handle_asset_upload(body: &[u8], name: &str) -> Response {
    let safe: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' { c } else { '_' })
        .collect();
    let file = if safe.is_empty() { "asset.png".to_string() } else { safe };
    let dir = std::env::temp_dir().join("pedal-forge-uploads");
    if let Err(e) = std::fs::create_dir_all(&dir) {
        return Response::error(500, format!("Could not create upload folder: {e}"));
    }
    let path = dir.join(&file);
    match std::fs::write(&path, body) {
        Ok(()) => Response::ok_json(&serde_json::json!({ "path": path.to_string_lossy() })),
        Err(e) => Response::error(500, format!("Could not save upload: {e}")),
    }
}

fn handle_wrap_template(query: &str) -> Response {
    let parse = |key: &str| query_param(query, key).and_then(|v| v.parse::<f32>().ok());
    let (Some(w), Some(d), Some(h)) = (parse("w"), parse("d"), parse("h")) else {
        return Response::error(400, "Missing enclosure dimensions");
    };
    match art::wrap_template_png(w, d, h) {
        Ok(bytes) => Response::png(bytes),
        Err(e) => Response::error(400, e),
    }
}

fn handle_artwork_get(file: &str) -> Response {
    let Some(path) = art::resolve_path(file) else {
        return Response::error(404, "Artwork file not found");
    };
    match std::fs::read(&path) {
        Ok(bytes) => Response::png(bytes),
        Err(e) => Response::error(500, format!("Could not read artwork: {e}")),
    }
}

fn handle_font_import(body: &[u8], name: &str) -> Response {
    match font::import_bytes(name, body) {
        Ok(imported) => Response::ok_json(&imported),
        Err(e) => Response::error(400, e),
    }
}

fn handle_font_get(file: &str) -> Response {
    let Some(path) = font::resolve_path(file) else {
        return Response::error(404, "Font file not found");
    };
    match std::fs::read(&path) {
        Ok(bytes) => Response {
            status: 200,
            content_type: font::mime_for(file),
            body: bytes,
        },
        Err(e) => Response::error(500, format!("Could not read font: {e}")),
    }
}

fn response_for(method: &str, target: &str, body: &[u8]) -> Response {
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if method == "OPTIONS" {
        return Response::empty(204);
    }
    match (method, path) {
        ("GET", "/bootstrap") => Response::ok_json(&bootstrap_payload(true, false)),
        ("GET", "/symbols") => Response::ok_json(&pedal_forge_lib::symbols::library()),
        ("POST", "/apply_action") => handle_apply_action(body),
        ("POST", "/pick") => handle_pick(body),
        ("POST", "/render") => handle_render(body),
        ("POST", "/preflight") => handle_preflight(),
        ("POST", "/save_settings") => handle_save_settings(body),
        ("POST", "/asset/upload") => {
            let name = query_param(query, "name").unwrap_or_else(|| "asset.png".into());
            handle_asset_upload(body, &name)
        }
        ("POST", "/artwork/import") => {
            let name = query_param(query, "name").unwrap_or_else(|| "artwork.png".into());
            handle_artwork_import(body, &name)
        }
        ("GET", "/artwork") => match query_param(query, "file") {
            Some(file) => handle_artwork_get(&file),
            None => Response::error(400, "Missing artwork file"),
        },
        ("GET", "/wrap-template") => handle_wrap_template(query),
        ("POST", "/font/import") => {
            let name = query_param(query, "name").unwrap_or_else(|| "font.ttf".into());
            handle_font_import(body, &name)
        }
        ("GET", "/font") => match query_param(query, "file") {
            Some(file) => handle_font_get(&file),
            None => Response::error(400, "Missing font file"),
        },
        _ => Response::error(404, "not found"),
    }
}

fn handle_apply_action(body: &[u8]) -> Response {
    #[derive(serde::Deserialize)]
    struct Payload {
        project: Project,
        action: Action,
    }
    let payload: Payload = match serde_json::from_slice(body) {
        Ok(p) => p,
        Err(e) => return Response::error(400, format!("Invalid request: {e}")),
    };
    match actions::apply(&payload.project, &payload.action) {
        Ok(project) => Response::ok_json(&project),
        Err(e) => Response::error(400, e),
    }
}

fn handle_pick(body: &[u8]) -> Response {
    #[derive(serde::Deserialize)]
    struct Payload {
        project: Project,
        u: f32,
        v: f32,
    }
    let payload: Payload = match serde_json::from_slice(body) {
        Ok(p) => p,
        Err(e) => return Response::error(400, format!("Invalid request: {e}")),
    };
    let selection = actions::pick(&payload.project, payload.u, payload.v);
    match serde_json::to_value(&selection) {
        Ok(value) => Response::json(200, &value),
        Err(e) => Response::error(500, format!("Could not encode selection: {e}")),
    }
}

fn handle_render(body: &[u8]) -> Response {
    let request: RenderRequest = match serde_json::from_slice(body) {
        Ok(r) => r,
        Err(e) => return Response::error(400, format!("Invalid render request: {e}")),
    };
    match preview::render_preview(&request) {
        Ok(bytes) => Response::bytes(bytes),
        Err(e) => Response::error(400, e),
    }
}

fn handle_preflight() -> Response {
    let settings = settings::load();
    let blender = blender_info(&settings);
    let export_root = settings::export_root(&settings).to_string_lossy().into_owned();
    Response::json(
        200,
        &serde_json::json!({
            "ok": false,
            "blender": blender,
            "export_root": export_root,
            "error": "Path-traced export runs in the desktop application.",
        }),
    )
}

fn handle_save_settings(body: &[u8]) -> Response {
    #[derive(serde::Deserialize)]
    struct Payload {
        settings: Settings,
    }
    let payload: Payload = match serde_json::from_slice(body) {
        Ok(p) => p,
        Err(e) => return Response::error(400, format!("Invalid request: {e}")),
    };
    let normalized = settings::normalize(payload.settings);
    if let Err(e) = settings::save(&normalized) {
        return Response::error(500, e);
    }
    Response::ok_json(&bootstrap_payload(true, false))
}

fn handle_connection(stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));
    let mut writer = match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    };
    let mut reader = BufReader::new(stream);

    // Request line.
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("").to_string();

    // Headers.
    let mut content_length: Option<usize> = None;
    let mut chunked = false;
    let mut header_count = 0usize;
    loop {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {}
            Err(_) => {
                let _ = Response::error(400, "Malformed request").write_to(&mut writer);
                return;
            }
        }
        if line == "\r\n" || line == "\n" {
            break;
        }
        header_count += 1;
        if header_count > 200 {
            let _ = Response::error(400, "Too many headers").write_to(&mut writer);
            return;
        }
        if let Some((name, value)) = line.split_once(':') {
            let name = name.trim().to_ascii_lowercase();
            let value = value.trim();
            if name == "content-length" {
                match value.parse::<usize>() {
                    Ok(n) => content_length = Some(n),
                    Err(_) => {
                        let _ = Response::error(400, "Invalid Content-Length").write_to(&mut writer);
                        return;
                    }
                }
            } else if name == "transfer-encoding" && value.to_ascii_lowercase().contains("chunked") {
                chunked = true;
            }
        }
    }

    if chunked {
        let _ = Response::error(400, "Chunked request bodies are not supported").write_to(&mut writer);
        return;
    }

    let length = content_length.unwrap_or(0);
    if length > MAX_BODY {
        let _ = Response::error(413, "Request body is too large").write_to(&mut writer);
        return;
    }
    let mut body = vec![0u8; length];
    if length > 0 && reader.read_exact(&mut body).is_err() {
        let _ = Response::error(400, "Incomplete request body").write_to(&mut writer);
        return;
    }

    let response = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| response_for(&method, &target, &body))) {
        Ok(r) => r,
        Err(_) => Response::error(500, "Internal bridge error"),
    };
    let _ = response.write_to(&mut writer);
}

fn main() {
    let port: u16 = std::env::args()
        .nth(1)
        .or_else(|| std::env::var("BRIDGE_PORT").ok())
        .and_then(|s| s.trim().parse::<u16>().ok())
        .unwrap_or(1433);

    let addr = format!("127.0.0.1:{port}");
    let listener = match TcpListener::bind(&addr) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("devserver could not bind {addr}: {e}");
            std::process::exit(1);
        }
    };
    println!("devserver listening on http://127.0.0.1:{port}");
    let _ = std::io::stdout().flush();

    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                thread::spawn(move || handle_connection(stream));
            }
            Err(_) => continue,
        }
    }
}
