use serde::Serialize;
use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub name: String,
    pub path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub kind: String,
    pub size: u64,
    pub modified: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirInfo {
    pub path: String,
    pub parent: Option<String>,
    pub name: String,
    pub home: String,
    pub places: Vec<Place>,
    pub entries: Vec<Entry>,
}

/// 自定义协议 `ridgereel://` 允许直接流式读取的媒体扩展名
pub fn media_kind(path: &str) -> Option<&'static str> {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let dot = name.rfind('.')?;
    let ext = name[dot..].to_ascii_lowercase();
    match ext.as_str() {
        ".mp4" | ".mov" | ".m4v" | ".webm" => Some("video"),
        ".jpg" | ".jpeg" | ".png" | ".webp" | ".bmp" | ".gif" | ".avif" => Some("photo"),
        _ => None,
    }
}

fn home_dir() -> String {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| "C:\\".to_string())
}

fn join_path(base: &str, name: &str) -> String {
    let trimmed = base.trim_end_matches(['\\', '/']);
    if trimmed.is_empty() {
        return name.to_string();
    }
    let sep = if base.contains('\\') || cfg!(windows) { '\\' } else { '/' };
    format!("{trimmed}{sep}{name}")
}

fn normalize_path(raw: &str) -> String {
    let mut s = raw.trim().trim_matches('"').to_string();
    if s.is_empty() {
        return home_dir();
    }
    if s.len() == 2 && s.ends_with(':') {
        s.push('\\');
    }
    while s.len() > 3 && (s.ends_with('\\') || s.ends_with('/')) {
        s.pop();
    }
    s
}

fn basename(path: &str) -> String {
    let trimmed = path.trim_end_matches(['\\', '/']);
    if trimmed.len() == 2 && trimmed.ends_with(':') {
        return format!("{trimmed}\\");
    }
    match trimmed.rsplit(['\\', '/']).next() {
        Some(v) if !v.is_empty() => v.to_string(),
        _ => trimmed.to_string(),
    }
}

fn parent_of(path: &str) -> Option<String> {
    let p = Path::new(path);
    let parent = p.parent()?;
    let ps = parent.to_string_lossy().into_owned();
    if ps.is_empty() || ps == path {
        return None;
    }
    if ps.len() == 2 && ps.ends_with(':') {
        return Some(format!("{ps}\\"));
    }
    Some(ps)
}

fn lower_chars(s: &str) -> Vec<char> {
    s.to_lowercase().chars().collect()
}

fn natural_cmp(a: &str, b: &str) -> Ordering {
    let ac = lower_chars(a);
    let bc = lower_chars(b);
    let mut i = 0usize;
    let mut j = 0usize;
    while i < ac.len() && j < bc.len() {
        let ca = ac[i];
        let cb = bc[j];
        if ca.is_ascii_digit() && cb.is_ascii_digit() {
            let si = i;
            while i < ac.len() && ac[i].is_ascii_digit() {
                i += 1;
            }
            let sj = j;
            while j < bc.len() && bc[j].is_ascii_digit() {
                j += 1;
            }
            let na: String = ac[si..i].iter().collect();
            let nb: String = bc[sj..j].iter().collect();
            let ta = na.trim_start_matches('0');
            let tb = nb.trim_start_matches('0');
            let ord = ta.len().cmp(&tb.len()).then_with(|| ta.cmp(tb));
            if ord != Ordering::Equal {
                return ord;
            }
            continue;
        }
        if ca != cb {
            return ca.cmp(&cb);
        }
        i += 1;
        j += 1;
    }
    ac.len().cmp(&bc.len())
}

fn places(home: &str) -> Vec<Place> {
    let mut out = vec![Place { name: "主目录".into(), path: home.to_string() }];
    let shortcuts = [
        ("桌面", "Desktop"),
        ("下载", "Downloads"),
        ("图片", "Pictures"),
        ("视频", "Videos"),
        ("文档", "Documents"),
    ];
    for (label, dir) in shortcuts {
        let p = PathBuf::from(home).join(dir);
        if p.is_dir() {
            out.push(Place { name: label.into(), path: p.to_string_lossy().into_owned() });
        }
    }
    out
}

fn file_modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn list_dir(raw: Option<String>) -> Result<DirInfo, String> {
    let p = raw.map(|s| normalize_path(&s)).filter(|s| !s.is_empty()).unwrap_or_else(home_dir);
    let read = fs::read_dir(&p).map_err(|e| format!("无法打开文件夹：{e}"))?;
    let mut entries: Vec<Entry> = Vec::new();
    for item in read {
        let Ok(item) = item else { continue };
        let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name == "$RECYCLE.BIN" || name == "System Volume Information" {
            continue;
        }
        let path = join_path(&p, &name);
        let Ok(ft) = item.file_type() else { continue };
        if ft.is_dir() {
            entries.push(Entry {
                name,
                path,
                is_dir: true,
                kind: "dir".into(),
                size: 0,
                modified: 0,
            });
            continue;
        }
        if !ft.is_file() {
            continue;
        }
        let Some(kind) = media_kind(&name) else { continue };
        let Ok(meta) = item.metadata() else { continue };
        entries.push(Entry {
            name,
            path,
            is_dir: false,
            kind: kind.into(),
            size: meta.len(),
            modified: file_modified_ms(&meta),
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| natural_cmp(&a.name, &b.name))
    });
    let home = home_dir();
    Ok(DirInfo {
        parent: parent_of(&p),
        name: basename(&p),
        places: places(&home),
        home,
        path: p,
        entries,
    })
}

pub fn list_drives() -> Vec<Place> {
    #[cfg(not(windows))]
    {
        vec![Place { name: "/".into(), path: "/".into() }]
    }
    #[cfg(windows)]
    {
        let mut out = Vec::new();
        for ch in 'A'..='Z' {
            let p = format!("{ch}:\\");
            if Path::new(&p).exists() {
                out.push(Place { name: format!("{ch}:"), path: p });
            }
        }
        out.sort_by(|a, b| a.name.cmp(&b.name));
        out
    }
}
