use std::borrow::Cow;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use tauri::http::{Request, Response, StatusCode};

fn mime_for_path(path: &str) -> Option<&'static str> {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let dot = name.rfind('.')?;
    let ext = name[dot..].to_ascii_lowercase();
    Some(match ext.as_str() {
        ".mp4" => "video/mp4",
        ".m4v" => "video/x-m4v",
        ".mov" => "video/quicktime",
        ".webm" => "video/webm",
        ".jpg" | ".jpeg" => "image/jpeg",
        ".png" => "image/png",
        ".webp" => "image/webp",
        ".bmp" => "image/bmp",
        ".gif" => "image/gif",
        ".avif" => "image/avif",
        _ => return None,
    })
}

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push((hi * 16 + lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn parse_range(header: &str, len: usize) -> Option<(usize, usize)> {
    let spec = header.trim().strip_prefix("bytes=")?;
    if len == 0 {
        return None;
    }
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;
    if start_s.is_empty() {
        let suffix: usize = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = len.saturating_sub(suffix);
        return Some((start, len - 1));
    }
    let start: usize = start_s.parse().ok()?;
    if start >= len {
        return None;
    }
    let end = if end_s.is_empty() {
        len - 1
    } else {
        end_s.parse::<usize>().ok()?.min(len - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

fn cors_headers(mut builder: tauri::http::response::Builder) -> tauri::http::response::Builder {
    builder = builder
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        .header("Access-Control-Allow-Headers", "Range, Content-Type")
        .header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges");
    builder
}

fn text_response(status: StatusCode, body: &'static str) -> Response<Cow<'static, [u8]>> {
    cors_headers(Response::builder())
        .status(status)
        .header("Content-Type", "text/plain; charset=utf-8")
        .header("Cache-Control", "no-store")
        .body(Cow::Borrowed(body.as_bytes()))
        .unwrap()
}

/// 自定义协议 `ridgereel://`：流式返回本地媒体文件，支持 Range 以便 `<video>` 拖动定位
pub fn handle(request: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    if request.method() == "OPTIONS" {
        return cors_headers(Response::builder())
            .status(StatusCode::NO_CONTENT)
            .header("Access-Control-Max-Age", "86400")
            .header("Content-Length", "0")
            .body(Cow::Borrowed(b"" as &'static [u8]))
            .unwrap();
    }
    let method = request.method().as_str();
    if method != "GET" && method != "HEAD" {
        return text_response(StatusCode::METHOD_NOT_ALLOWED, "Method not allowed");
    }

    let raw = request.uri().path().trim_start_matches('/');
    let Some(decoded) = percent_decode(raw) else {
        return text_response(StatusCode::BAD_REQUEST, "Bad request");
    };
    if decoded.is_empty() {
        return text_response(StatusCode::NOT_FOUND, "Not found");
    }
    #[cfg(windows)]
    let path = decoded;
    #[cfg(not(windows))]
    let path = if decoded.starts_with('/') {
        decoded
    } else {
        format!("/{decoded}")
    };
    let Some(mime) = mime_for_path(&path) else {
        return text_response(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Unsupported media type");
    };
    let meta = match fs::metadata(PathBuf::from(&path)) {
        Ok(m) if m.is_file() => m,
        _ => return text_response(StatusCode::NOT_FOUND, "Not found"),
    };
    let total = meta.len() as usize;

    if let Some(range_hdr) = request.headers().get("range").and_then(|v| v.to_str().ok()) {
        if let Some((start, end)) = parse_range(range_hdr, total) {
            if method == "HEAD" {
                return cors_headers(Response::builder())
                    .status(StatusCode::PARTIAL_CONTENT)
                    .header("Content-Type", mime)
                    .header("Cache-Control", "no-store")
                    .header("Accept-Ranges", "bytes")
                    .header("Content-Range", format!("bytes {start}-{end}/{total}"))
                    .header("Content-Length", (end - start + 1).to_string())
                    .body(Cow::Borrowed(b"" as &'static [u8]))
                    .unwrap();
            }
            let read = (|| -> std::io::Result<Vec<u8>> {
                let mut f = File::open(&path)?;
                f.seek(SeekFrom::Start(start as u64))?;
                let mut buf = vec![0u8; end - start + 1];
                f.read_exact(&mut buf)?;
                Ok(buf)
            })();
            let Ok(buf) = read else {
                return text_response(StatusCode::INTERNAL_SERVER_ERROR, "Read failed");
            };
            return cors_headers(Response::builder())
                .status(StatusCode::PARTIAL_CONTENT)
                .header("Content-Type", mime)
                .header("Cache-Control", "no-store")
                .header("Accept-Ranges", "bytes")
                .header("Content-Range", format!("bytes {start}-{end}/{total}"))
                .header("Content-Length", buf.len().to_string())
                .body(Cow::Owned(buf))
                .unwrap();
        }
    }

    if method == "HEAD" {
        return cors_headers(Response::builder())
            .status(StatusCode::OK)
            .header("Content-Type", mime)
            .header("Cache-Control", "no-store")
            .header("Accept-Ranges", "bytes")
            .header("Content-Length", total.to_string())
            .body(Cow::Borrowed(b"" as &'static [u8]))
            .unwrap();
    }
    let Ok(buf) = fs::read(&path) else {
        return text_response(StatusCode::INTERNAL_SERVER_ERROR, "Read failed");
    };
    cors_headers(Response::builder())
        .status(StatusCode::OK)
        .header("Content-Type", mime)
        .header("Cache-Control", "no-store")
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", buf.len().to_string())
        .body(Cow::Owned(buf))
        .unwrap()
}
