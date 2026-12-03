mod launcher;
mod models;
mod scanner;
mod store;

use models::{AppSettings, ScanResult, UserProgress};
use tauri::AppHandle;

#[tauri::command]
fn get_settings(app: AppHandle) -> AppSettings {
    store::load_settings(&app)
}

#[tauri::command]
fn update_settings(app: AppHandle, settings: AppSettings) -> Result<AppSettings, String> {
    store::save_settings(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
fn get_progress(app: AppHandle) -> UserProgress {
    store::load_progress(&app)
}

#[tauri::command]
fn update_progress(app: AppHandle, progress: UserProgress) -> Result<UserProgress, String> {
    store::save_progress(&app, &progress)?;
    Ok(progress)
}

#[tauri::command]
async fn scan_library(
    app: AppHandle,
    root_dir: Option<String>,
    force_refresh: Option<bool>,
) -> Result<ScanResult, String> {
    let settings = store::load_settings(&app);
    let target_root = root_dir.unwrap_or(settings.root_dir);
    let force = force_refresh.unwrap_or(false);

    if !force {
        if let Some(cached) = store::load_scan_cache(&app, &target_root) {
            return Ok(cached);
        }
    }

    let root_clone = target_root.clone();
    let result = tauri::async_runtime::spawn_blocking(move || scanner::scan_directory(&root_clone))
        .await
        .map_err(|e| format!("扫描线程异常: {}", e))??;

    store::save_scan_cache(&app, &result);
    Ok(result)
}

#[tauri::command]
fn play_with_workaudiobook(app: AppHandle, file_path: String) -> Result<String, String> {
    let settings = store::load_settings(&app);
    launcher::play_media_with_player(&file_path, &settings.player_path)
}

#[tauri::command]
fn test_player_resolution(player_path: String) -> Result<String, String> {
    let resolved = launcher::resolve_player_path(&player_path)?;
    match resolved.exe_path {
        Some(exe) => Ok(format!("已解析到播放器程序: {}", exe.display())),
        None => Ok("未解析到 .exe，将尝试通过快捷方式直接启动".to_string()),
    }
}

#[tauri::command]
fn open_pdf(file_path: String) -> Result<(), String> {
    launcher::open_with_default_app(&file_path)
}

#[tauri::command]
fn reveal_in_explorer(file_path: String) -> Result<(), String> {
    launcher::reveal_in_explorer(&file_path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            get_progress,
            update_progress,
            scan_library,
            play_with_workaudiobook,
            test_player_resolution,
            open_pdf,
            reveal_in_explorer,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
