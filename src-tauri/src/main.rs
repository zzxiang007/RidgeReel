#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod file_nav;
mod media_server;

use file_nav::{DirInfo, Place};
use std::fs;
use std::path::PathBuf;

#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn list_media_dir(path: Option<String>) -> Result<DirInfo, String> {
    tauri::async_runtime::spawn_blocking(move || file_nav::list_dir(path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn list_media_drives() -> Vec<Place> {
    file_nav::list_drives()
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.').trim();
    if trimmed.is_empty() {
        "山野Vlog".to_string()
    } else {
        trimmed.chars().take(80).collect()
    }
}

fn export_dir() -> Result<PathBuf, String> {
    let home = std::env::var("USERPROFILE").map_err(|_| "无法读取用户目录".to_string())?;
    Ok(PathBuf::from(home).join("Videos").join("山野Vlog"))
}

/// 接收前端导出的 MP4 原始字节流并写入 `视频\山野Vlog\<工程名>.mp4`
#[tauri::command]
fn save_export(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes,
        _ => return Err("导出数据格式无效".to_string()),
    };
    if bytes.is_empty() {
        return Err("导出数据为空".to_string());
    }
    let raw_name = request
        .headers()
        .get("x-filename")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("山野Vlog");
    let name = sanitize_filename(&percent_decode(raw_name));
    let dir = export_dir()?;
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建导出目录：{e}"))?;
    let path = dir.join(format!("{name}.mp4"));
    fs::write(&path, bytes).map_err(|e| format!("写入导出文件失败：{e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn reveal_export(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err("导出文件不存在".to_string());
    }
    std::process::Command::new("explorer")
        .arg(format!("/select,{}", target.to_string_lossy()))
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("无法打开资源管理器：{e}"))
}

fn main() {
    tauri::Builder::default()
        .register_uri_scheme_protocol("ridgereel", |_ctx, request| media_server::handle(&request))
        .invoke_handler(tauri::generate_handler![
            app_version,
            list_media_dir,
            list_media_drives,
            save_export,
            reveal_export
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
