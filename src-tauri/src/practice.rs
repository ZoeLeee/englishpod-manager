use std::fs;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::AppHandle;

use crate::store;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonScriptPayload {
    pub srt_text: Option<String>,
    pub pdf_text: Option<String>,
    pub pdf_error: Option<String>,
}

fn validate_path_under_root(root_dir: &str, file_path: &str) -> Result<PathBuf, String> {
    let target = Path::new(file_path);
    if !target.exists() || !target.is_file() {
        return Err(format!("文件不存在: {}", file_path));
    }

    let canon_target = fs::canonicalize(target)
        .map_err(|e| format!("无法解析文件路径: {}", e))?;

    let root = Path::new(root_dir);
    if root_dir.trim().is_empty() || !root.exists() {
        return Err("尚未配置有效的资源根目录".to_string());
    }
    let canon_root = fs::canonicalize(root)
        .map_err(|e| format!("无法解析根目录: {}", e))?;

    if !canon_target.starts_with(&canon_root) {
        return Err("拒绝访问资源根目录之外的文件".to_string());
    }

    Ok(canon_target)
}

pub fn read_local_file_bytes(app: &AppHandle, file_path: &str) -> Result<Vec<u8>, String> {
    let settings = store::load_settings(app);
    let valid_path = validate_path_under_root(&settings.root_dir, file_path)?;
    fs::read(&valid_path).map_err(|e| format!("读取文件失败: {}", e))
}

pub fn extract_pdf_text_safe(path: &Path) -> Result<String, String> {
    let path_buf = path.to_path_buf();
    let res = catch_unwind(AssertUnwindSafe(move || pdf_extract::extract_text(&path_buf)));
    match res {
        Ok(Ok(text)) => Ok(text),
        Ok(Err(e)) => Err(format!("PDF 文本解析失败: {}", e)),
        Err(_) => Err("PDF 文本解析遇到异常编码".to_string()),
    }
}

pub fn load_lesson_script_data(
    app: &AppHandle,
    srt_path: Option<String>,
    pdf_path: Option<String>,
) -> Result<LessonScriptPayload, String> {
    let settings = store::load_settings(app);

    let srt_text = match srt_path {
        Some(p) if !p.trim().is_empty() => {
            let valid = validate_path_under_root(&settings.root_dir, &p)?;
            let raw = fs::read(&valid).map_err(|e| format!("读取字幕失败: {}", e))?;
            let text = String::from_utf8_lossy(&raw)
                .trim_start_matches('\u{feff}')
                .to_string();
            Some(text)
        }
        _ => None,
    };

    let (pdf_text, pdf_error) = match pdf_path {
        Some(p) if !p.trim().is_empty() => match validate_path_under_root(&settings.root_dir, &p) {
            Ok(valid) => match extract_pdf_text_safe(&valid) {
                Ok(t) => (Some(t), None),
                Err(err) => (None, Some(err)),
            },
            Err(err) => (None, Some(err)),
        },
        _ => (None, None),
    };

    Ok(LessonScriptPayload {
        srt_text,
        pdf_text,
        pdf_error,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reject_path_outside_root() {
        let root = r"H:\Learn\EnglishPod\english_pod\srt";
        if !Path::new(root).exists() {
            return;
        }
        let outside = r"H:\Learn\EnglishPod\englishpod-manager\package.json";
        if Path::new(outside).exists() {
            let res = validate_path_under_root(root, outside);
            assert!(res.is_err());
        }
    }

    #[test]
    fn extract_sample_lesson_pdf() {
        let p1 = Path::new(r"H:\Learn\EnglishPod\01、Englishpod博客 001~030\001-030\0001\englishpod_B0001.pdf");
        if p1.exists() {
            let text = extract_pdf_text_safe(p1).expect("pdf_extract should read B0001.pdf");
            println!("=== B0001 PDF TEXT ===\n{}\n=== END ===", &text[..text.len().min(1500)]);
            assert!(text.to_lowercase().contains("fabio"));
        }
    }
}
