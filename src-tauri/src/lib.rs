mod launcher;
mod models;
mod practice;
mod scanner;
mod scenes;
mod store;

use models::{AppSettings, ScanResult, UserProgress};
use practice::LessonScriptPayload;
use tauri::AppHandle;

#[tauri::command]
fn get_settings(app: AppHandle) -> AppSettings {
    store::load_settings(&app)
}

#[tauri::command]
fn update_settings(app: AppHandle, mut settings: AppSettings) -> Result<AppSettings, String> {
    settings.reminder_time = models::normalize_reminder_time(&settings.reminder_time);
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
fn play_media(file_path: String) -> Result<String, String> {
    launcher::play_media_default(&file_path)
}

#[tauri::command]
fn open_pdf(file_path: String) -> Result<(), String> {
    launcher::open_with_default_app(&file_path)
}

#[tauri::command]
fn reveal_in_explorer(file_path: String) -> Result<(), String> {
    launcher::reveal_in_explorer(&file_path)
}

#[tauri::command]
async fn read_local_file(
    app: AppHandle,
    file_path: String,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || practice::read_local_file_bytes(&app, &file_path))
        .await
        .map_err(|e| format!("读取线程异常: {}", e))?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn load_lesson_script(
    app: AppHandle,
    srt_path: Option<String>,
    pdf_path: Option<String>,
) -> Result<LessonScriptPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        practice::load_lesson_script_data(&app, srt_path, pdf_path)
    })
    .await
    .map_err(|e| format!("解析线程异常: {}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            get_progress,
            update_progress,
            scan_library,
            play_media,
            open_pdf,
            reveal_in_explorer,
            read_local_file,
            load_lesson_script,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
