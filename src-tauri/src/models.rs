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
    pub section: String,     // top-level folder e.g., "01、Englishpod博客 001~030"
    pub folder_path: String, // folder containing the lesson files
    pub tracks: Vec<MediaTrack>,
    pub lesson_pdf: Option<PdfDoc>,
    pub transcript_pdf: Option<PdfDoc>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub root_dir: String,
    pub player_path: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            root_dir: r"H:\Learn\EnglishPod".to_string(),
            player_path: r"C:\Users\lizhou\Desktop\WorkAudioBook.lnk".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UserProgress {
    pub learned_ids: Vec<String>,
    pub favorite_ids: Vec<String>,
    pub last_played_id: Option<String>,
}
