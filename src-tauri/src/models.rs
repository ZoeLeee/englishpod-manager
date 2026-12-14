use std::collections::HashMap;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaTrack {
    pub id: String,
    pub path: String,
    pub file_name: String,
    pub extension: String,
    pub kind: String, // "pb" | "dg" | "rv" | "video" | "audio"
    pub kind_label: String,
    pub title: Option<String>,
    pub album: Option<String>,
    pub duration_secs: u64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfDoc {
    pub path: String,
    pub file_name: String,
    pub label: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonItem {
    pub id: String,          // e.g., "0001"
    pub lesson_num: u32,     // numeric sort key
    pub title: String,       // resolved title e.g., "Elementary - Difficult Customer"
    pub level: String,       // e.g., "Elementary", "The Office", etc.
    #[serde(default)]
    pub scene: String,       // practical scenario category e.g., "职场与商务办公"
    pub section: String,     // top-level folder e.g., "01、Englishpod博客 001~030"
    pub folder_path: String, // folder containing the lesson files
    pub tracks: Vec<MediaTrack>,
    pub lesson_pdf: Option<PdfDoc>,
    pub transcript_pdf: Option<PdfDoc>,
    #[serde(default)]
    pub srt_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandaloneMedia {
    pub id: String,
    pub title: String,
    pub section: String,
    pub media_type: String, // "audio" | "video"
    pub track: MediaTrack,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandalonePdf {
    pub id: String,
    pub title: String,
    pub section: String,
    pub pdf: PdfDoc,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanStats {
    pub total_lessons: usize,
    pub total_media_files: usize,
    pub total_video_files: usize,
    pub total_audio_files: usize,
    pub total_pdf_files: usize,
    pub scan_duration_ms: u128,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    #[serde(default)]
    pub cache_version: u32,
    pub root_dir: String,
    pub sections: Vec<String>,
    pub lessons: Vec<LessonItem>,
    pub standalone_media: Vec<StandaloneMedia>,
    pub standalone_pdfs: Vec<StandalonePdf>,
    pub stats: ScanStats,
}

fn default_review_preset() -> String {
    "standard".to_string()
}

fn default_custom_intervals() -> Vec<u32> {
    vec![1, 1, 2, 3, 8, 15]
}

fn default_daily_new_limit() -> u32 {
    2
}

fn default_reminder_enabled() -> bool {
    true
}

fn default_reminder_time() -> String {
    "21:00".to_string()
}

pub fn normalize_review_preset(raw: &str) -> String {
    match raw.trim() {
        "relaxed" => "relaxed".to_string(),
        "custom" => "custom".to_string(),
        "anki" => "anki".to_string(),
        _ => default_review_preset(),
    }
}

pub fn normalize_custom_intervals(raw: &[u32]) -> Vec<u32> {
    let normalized: Vec<u32> = raw
        .iter()
        .copied()
        .map(|d| d.clamp(1, 3650))
        .take(24)
        .collect();
    if normalized.is_empty() {
        default_custom_intervals()
    } else {
        normalized
    }
}

pub fn normalize_reminder_time(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some((h_str, m_str)) = trimmed.split_once(':') {
        if let (Ok(h), Ok(m)) = (h_str.parse::<u32>(), m_str.parse::<u32>()) {
            if h < 24 && m < 60 {
                return format!("{:02}:{:02}", h, m);
            }
        }
    }
    default_reminder_time()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub root_dir: String,
    #[serde(default = "default_review_preset")]
    pub review_preset: String,
    #[serde(default = "default_custom_intervals")]
    pub custom_intervals: Vec<u32>,
    #[serde(default = "default_daily_new_limit")]
    pub daily_new_limit: u32,
    #[serde(default = "default_reminder_enabled")]
    pub reminder_enabled: bool,
    #[serde(default = "default_reminder_time")]
    pub reminder_time: String,
}

impl AppSettings {
    pub fn normalize(&mut self) {
        self.review_preset = normalize_review_preset(&self.review_preset);
        self.custom_intervals = normalize_custom_intervals(&self.custom_intervals);
        self.reminder_time = normalize_reminder_time(&self.reminder_time);
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        #[cfg(target_os = "windows")]
        let root_dir = r"H:\Learn\EnglishPod".to_string();
        #[cfg(not(target_os = "windows"))]
        let root_dir = String::new();

        Self {
            root_dir,
            review_preset: default_review_preset(),
            custom_intervals: default_custom_intervals(),
            daily_new_limit: default_daily_new_limit(),
            reminder_enabled: default_reminder_enabled(),
            reminder_time: default_reminder_time(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewRecord {
    pub stage: usize,
    pub first_learned_at: String,
    pub last_reviewed_at: String,
    pub next_review_at: String,
    #[serde(default)]
    pub graduated: bool,
    #[serde(default)]
    pub interval_days: Option<u32>,
    #[serde(default)]
    pub ease_factor: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DialogueTurnOverride {
    pub speaker: String,
    pub text: String,
    pub start_ms: u64,
    pub end_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PracticeRecord {
    #[serde(default)]
    pub shadowing_count: u32,
    #[serde(default)]
    pub roleplay_count: u32,
    #[serde(default)]
    pub total_practice_secs: u64,
    #[serde(default)]
    pub last_practiced_at: Option<String>,
    #[serde(default)]
    pub last_role: Option<String>,
    #[serde(default)]
    pub custom_turns: Vec<DialogueTurnOverride>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UserProgress {
    #[serde(default)]
    pub learned_ids: Vec<String>,
    #[serde(default)]
    pub favorite_ids: Vec<String>,
    #[serde(default)]
    pub last_played_id: Option<String>,
    #[serde(default)]
    pub review_records: HashMap<String, ReviewRecord>,
    #[serde(default)]
    pub notes: HashMap<String, String>,
    #[serde(default)]
    pub practice_records: HashMap<String, PracticeRecord>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserialize_legacy_settings_and_progress() {
        let old_settings = r#"{"rootDir":"H:\\Learn\\EnglishPod","playerPath":"C:\\foo.lnk"}"#;
        let parsed_settings: AppSettings = serde_json::from_str(old_settings).unwrap();
        assert_eq!(parsed_settings.review_preset, "standard");
        assert_eq!(parsed_settings.custom_intervals, vec![1, 1, 2, 3, 8, 15]);
        assert_eq!(parsed_settings.daily_new_limit, 2);
        assert!(parsed_settings.reminder_enabled);
        assert_eq!(parsed_settings.reminder_time, "21:00");

        let old_progress = r#"{"learnedIds":["0001"],"favoriteIds":[],"lastPlayedId":null}"#;
        let parsed_progress: UserProgress = serde_json::from_str(old_progress).unwrap();
        assert_eq!(parsed_progress.learned_ids, vec!["0001"]);
        assert!(parsed_progress.review_records.is_empty());
        assert!(parsed_progress.notes.is_empty());
    }

    #[test]
    fn normalize_reminder_time_validates_and_formats() {
        assert_eq!(normalize_reminder_time("9:5"), "09:05");
        assert_eq!(normalize_reminder_time(" 21:30 "), "21:30");
        assert_eq!(normalize_reminder_time("24:00"), "21:00");
        assert_eq!(normalize_reminder_time("12:60"), "21:00");
        assert_eq!(normalize_reminder_time("invalid"), "21:00");
    }

    #[test]
    fn normalize_custom_intervals_clamps_and_falls_back() {
        assert_eq!(normalize_custom_intervals(&[]), vec![1, 1, 2, 3, 8, 15]);
        assert_eq!(normalize_custom_intervals(&[0, 5, 5000]), vec![1, 5, 3650]);
        assert_eq!(normalize_review_preset("custom"), "custom");
        assert_eq!(normalize_review_preset("anki"), "anki");
        assert_eq!(normalize_review_preset("unknown"), "standard");
    }
}
