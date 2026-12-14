use std::fs;
use std::path::PathBuf;

use tauri::{AppHandle, Manager};

use crate::models::{AppSettings, ScanResult, UserProgress};

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败: {}", e))?;
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {}", e))?;
    }
    Ok(dir)
}

pub fn load_settings(app: &AppHandle) -> AppSettings {
    let Ok(dir) = data_dir(app) else {
        return AppSettings::default();
    };
    let path = dir.join("settings.json");
    if let Ok(content) = fs::read_to_string(path) {
        if let Ok(mut parsed) = serde_json::from_str::<AppSettings>(&content) {
            parsed.reminder_time = crate::models::normalize_reminder_time(&parsed.reminder_time);
            return parsed;
        }
    }
    AppSettings::default()
}

pub fn save_settings(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let dir = data_dir(app)?;
    let path = dir.join("settings.json");
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| format!("保存设置失败: {}", e))
}

pub fn load_progress(app: &AppHandle) -> UserProgress {
    let Ok(dir) = data_dir(app) else {
        return UserProgress::default();
    };
    let path = dir.join("progress.json");
    if let Ok(content) = fs::read_to_string(path) {
        if let Ok(parsed) = serde_json::from_str::<UserProgress>(&content) {
            return parsed;
        }
    }
    UserProgress::default()
}

pub fn save_progress(app: &AppHandle, progress: &UserProgress) -> Result<(), String> {
    let dir = data_dir(app)?;
    let path = dir.join("progress.json");
    let json = serde_json::to_string_pretty(progress).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| format!("保存学习记录失败: {}", e))
}

pub const CURRENT_CACHE_VERSION: u32 = 8;

pub fn load_scan_cache(app: &AppHandle, expected_root: &str) -> Option<ScanResult> {
    let dir = data_dir(app).ok()?;
    let path = dir.join("scan_cache.json");
    let content = fs::read_to_string(path).ok()?;
    let cached = serde_json::from_str::<ScanResult>(&content).ok()?;
    if cached.cache_version == CURRENT_CACHE_VERSION
        && cached.root_dir.eq_ignore_ascii_case(expected_root)
    {
        Some(cached)
    } else {
        None
    }
}

pub fn save_scan_cache(app: &AppHandle, result: &ScanResult) {
    let Ok(dir) = data_dir(app) else {
        return;
    };
    let path = dir.join("scan_cache.json");
    if let Ok(json) = serde_json::to_string(result) {
        let _ = fs::write(path, json);
    }
}
