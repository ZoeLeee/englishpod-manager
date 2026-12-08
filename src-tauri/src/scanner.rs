use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::time::Instant;

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::Accessor;
use regex::Regex;
use walkdir::{DirEntry, WalkDir};

use crate::models::{
    LessonItem, MediaTrack, PdfDoc, ScanResult, ScanStats, StandaloneMedia, StandalonePdf,
};
use crate::scenes::classify_lesson_scene;

const AUDIO_EXTS: &[&str] = &["mp3", "m4a", "wav", "flac", "ogg", "aac", "wma"];
const VIDEO_EXTS: &[&str] = &["mp4", "mkv", "avi", "mov", "webm", "wmv", "flv", "m4v"];

fn is_ignored_dir(entry: &DirEntry) -> bool {
    if !entry.file_type().is_dir() {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    matches!(
        name.as_ref(),
        "englishpod-manager"
            | "app"
            | "node_modules"
            | "target"
            | ".git"
            | ".vscode"
            | "$RECYCLE.BIN"
            | "System Volume Information"
    )
}

fn is_audio_ext(ext: &str) -> bool {
    AUDIO_EXTS.contains(&ext)
}

fn is_video_ext(ext: &str) -> bool {
    VIDEO_EXTS.contains(&ext)
}

struct AudioMeta {
    title: Option<String>,
    album: Option<String>,
    duration_secs: u64,
}

fn read_media_metadata(path: &Path) -> AudioMeta {
    let Ok(tagged_file) = Probe::open(path).and_then(|p| p.read()) else {
        return AudioMeta {
            title: None,
            album: None,
            duration_secs: 0,
        };
    };

    let duration_secs = tagged_file.properties().duration().as_secs();
    let tag = tagged_file
        .primary_tag()
        .or_else(|| tagged_file.first_tag());

    let (title, album) = if let Some(t) = tag {
        let title = t
            .title()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let album = t
            .album()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        (title, album)
    } else {
        (None, None)
    };

    AudioMeta {
        title,
        album,
        duration_secs,
    }
}

fn extract_section(root: &Path, file_path: &Path) -> String {
    if let Ok(rel) = file_path.strip_prefix(root) {
        if let Some(first) = rel.components().next() {
            let s = first.as_os_str().to_string_lossy().to_string();
            if rel.components().count() > 1 {
                return s;
            }
        }
    }
    "根目录".to_string()
}

fn clean_file_stem(file_name: &str) -> String {
    Path::new(file_name)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| file_name.to_string())
}

fn track_kind_label(kind: &str) -> String {
    match kind {
        "pb" => "主课讲解".to_string(),
        "dg" => "纯对话".to_string(),
        "rv" => "词汇复习".to_string(),
        "video" => "视频".to_string(),
        _ => "音频".to_string(),
    }
}

fn track_sort_order(kind: &str) -> u8 {
    match kind {
        "pb" => 0,
        "dg" => 1,
        "rv" => 2,
        "video" => 3,
        _ => 4,
    }
}

fn normalize_known_level(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "elementary" => Some("Elementary"),
        "intermediate" => Some("Intermediate"),
        "upper intermediate" | "upper-intermediate" => Some("Upper Intermediate"),
        "advanced" | "advance" => Some("Advanced"),
        "proficient" => Some("Proficient"),
        _ => None,
    }
}

fn extract_level_from_filename_code(code: char) -> Option<&'static str> {
    match code.to_ascii_uppercase() {
        'B' => Some("Elementary"),
        'C' => Some("Intermediate"),
        'D' => Some("Upper Intermediate"),
        'E' => Some("Advanced"),
        'F' => Some("Proficient"),
        _ => None,
    }
}

fn extract_level_from_title(title: &str) -> Option<&'static str> {
    // Pattern 1: "Calling In Sick | Elementary" -> part after '|'
    if let Some((_, suffix)) = title.rsplit_once('|') {
        if let Some(level) = normalize_known_level(suffix) {
            return Some(level);
        }
    }
    // Pattern 2: "Elementary - Difficult Customer" -> part before ' - '
    if let Some((prefix, _)) = title.split_once(" - ") {
        if let Some(level) = normalize_known_level(prefix) {
            return Some(level);
        }
    }
    None
}

fn extract_fallback_category_from_title(title: &str) -> Option<String> {
    if let Some((_, suffix)) = title.rsplit_once('|') {
        let trimmed = suffix.trim();
        if !trimmed.is_empty() && trimmed.len() <= 30 {
            return Some(trimmed.to_string());
        }
    }
    if let Some((prefix, _)) = title.split_once(" - ") {
        let trimmed = prefix.trim();
        if !trimmed.is_empty() && trimmed.len() <= 30 {
            return Some(trimmed.to_string());
        }
    }
    None
}

#[derive(Default)]
struct LessonAcc {
    lesson_num: u32,
    section: String,
    folder_path: String,
    level_code: Option<char>,
    tracks: Vec<MediaTrack>,
    lesson_pdf: Option<PdfDoc>,
    transcript_pdf: Option<PdfDoc>,
    transcript_title: Option<String>,
    srt_path: Option<String>,
}

pub fn scan_directory(root_dir: &str) -> Result<ScanResult, String> {
    let start = Instant::now();
    let root = Path::new(root_dir);
    if !root.exists() || !root.is_dir() {
        return Err(format!("目录不存在或无法访问: {}", root_dir));
    }

    // Regexes for EnglishPod file naming conventions
    let re_ep_media = Regex::new(r"(?i)^englishpod_([a-z])?(\d{3,4})(pb|dg|rv)$").unwrap();
    let re_ep_pdf = Regex::new(r"(?i)^englishpod_([a-z])?(\d{3,4})$").unwrap();
    let re_ep_srt = Regex::new(r"(?i)^englishpod_([a-z])?(\d{3,4})$").unwrap();
    let re_host_pdf = Regex::new(r"^(\d{3,4})\s*-\s*(.+)$").unwrap();

    let mut lesson_map: BTreeMap<String, LessonAcc> = BTreeMap::new();
    let mut standalone_media: Vec<StandaloneMedia> = Vec::new();
    let mut standalone_pdfs: Vec<StandalonePdf> = Vec::new();
    let mut sections_set: BTreeSet<String> = BTreeSet::new();

    let mut total_media_files = 0usize;
    let mut total_video_files = 0usize;
    let mut total_audio_files = 0usize;
    let mut total_pdf_files = 0usize;

    let walker = WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| !is_ignored_dir(e));

    for entry in walker.flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();

        let is_audio = is_audio_ext(&ext);
        let is_video = is_video_ext(&ext);
        let is_pdf = ext == "pdf";
        let is_srt = ext == "srt";

        if !is_audio && !is_video && !is_pdf && !is_srt {
            continue;
        }

        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let stem = clean_file_stem(&file_name);
        let section = extract_section(root, path);
        if !is_srt {
            sections_set.insert(section.clone());
        }
        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let path_str = path.to_string_lossy().to_string();

        if is_audio || is_video {
            total_media_files += 1;
            if is_video {
                total_video_files += 1;
            } else {
                total_audio_files += 1;
            }

            let meta = read_media_metadata(path);

            if is_audio {
                if let Some(caps) = re_ep_media.captures(&stem) {
                    let level_code = caps.get(1).and_then(|m| m.as_str().chars().next());
                    let raw_num: u32 = caps[2].parse().unwrap_or(0);
                    let id = format!("{:04}", raw_num);
                    let kind = caps[3].to_lowercase();
                    let folder_path = path
                        .parent()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_default();

                    let acc = lesson_map.entry(id.clone()).or_insert_with(|| LessonAcc {
                        lesson_num: raw_num,
                        section: section.clone(),
                        folder_path: folder_path.clone(),
                        ..Default::default()
                    });
                    if acc.section.is_empty() || acc.section.eq_ignore_ascii_case("english_pod") {
                        acc.section = section.clone();
                        acc.folder_path = folder_path.clone();
                    }
                    if acc.level_code.is_none() {
                        acc.level_code = level_code;
                    }
                    if acc.folder_path.is_empty() {
                        acc.folder_path = folder_path;
                    }
                    acc.tracks.push(MediaTrack {
                        id: format!("{}-{}", id, kind),
                        path: path_str,
                        file_name,
                        extension: ext,
                        kind: kind.clone(),
                        kind_label: track_kind_label(&kind),
                        title: meta.title,
                        album: meta.album,
                        duration_secs: meta.duration_secs,
                        size_bytes,
                    });
                    continue;
                }
            }

            let kind = if is_video { "video" } else { "audio" };
            let title = meta.title.clone().unwrap_or_else(|| stem.clone());
            standalone_media.push(StandaloneMedia {
                id: path_str.clone(),
                title,
                section,
                media_type: kind.to_string(),
                track: MediaTrack {
                    id: path_str.clone(),
                    path: path_str,
                    file_name,
                    extension: ext,
                    kind: kind.to_string(),
                    kind_label: track_kind_label(kind),
                    title: meta.title,
                    album: meta.album,
                    duration_secs: meta.duration_secs,
                    size_bytes,
                },
            });
        } else if is_pdf {
            total_pdf_files += 1;

            if let Some(caps) = re_ep_pdf.captures(&stem) {
                let level_code = caps.get(1).and_then(|m| m.as_str().chars().next());
                let raw_num: u32 = caps[2].parse().unwrap_or(0);
                let id = format!("{:04}", raw_num);
                let folder_path = path
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_default();

                let acc = lesson_map.entry(id).or_insert_with(|| LessonAcc {
                    lesson_num: raw_num,
                    section: section.clone(),
                    folder_path: folder_path.clone(),
                    ..Default::default()
                });
                if (acc.section.is_empty() || acc.section.eq_ignore_ascii_case("english_pod"))
                    && !section.eq_ignore_ascii_case("english_pod")
                {
                    acc.section = section.clone();
                    acc.folder_path = folder_path;
                }
                if acc.level_code.is_none() {
                    acc.level_code = level_code;
                }
                let should_set_pdf = acc.lesson_pdf.is_none()
                    || !section.eq_ignore_ascii_case("english_pod");
                if should_set_pdf {
                    acc.lesson_pdf = Some(PdfDoc {
                        path: path_str,
                        file_name,
                        label: "课程讲义 PDF".to_string(),
                        size_bytes,
                    });
                }
            } else if section.contains("主持人对话文本") {
                if let Some(caps) = re_host_pdf.captures(&stem) {
                    let raw_num: u32 = caps[1].parse().unwrap_or(0);
                    let pdf_title = caps[2].trim().to_string();
                    if raw_num > 0 {
                        let id = format!("{:04}", raw_num);
                        let acc = lesson_map.entry(id).or_insert_with(|| LessonAcc {
                            lesson_num: raw_num,
                            section: section.clone(),
                            folder_path: path
                                .parent()
                                .map(|p| p.to_string_lossy().to_string())
                                .unwrap_or_default(),
                            ..Default::default()
                        });
                        acc.transcript_title = Some(pdf_title);
                        acc.transcript_pdf = Some(PdfDoc {
                            path: path_str,
                            file_name,
                            label: "主持人对话文本".to_string(),
                            size_bytes,
                        });
                        continue;
                    }
                }
                standalone_pdfs.push(StandalonePdf {
                    id: path_str.clone(),
                    title: stem,
                    section,
                    pdf: PdfDoc {
                        path: path_str,
                        file_name,
                        label: "PDF 文档".to_string(),
                        size_bytes,
                    },
                });
            } else {
                standalone_pdfs.push(StandalonePdf {
                    id: path_str.clone(),
                    title: stem,
                    section,
                    pdf: PdfDoc {
                        path: path_str,
                        file_name,
                        label: "PDF 文档".to_string(),
                        size_bytes,
                    },
                });
            }
        } else if is_srt {
            if let Some(caps) = re_ep_srt.captures(&stem) {
                let raw_num: u32 = caps[2].parse().unwrap_or(0);
                if raw_num > 0 {
                    let id = format!("{:04}", raw_num);
                    let folder_path = path
                        .parent()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_default();
                    let acc = lesson_map.entry(id).or_insert_with(|| LessonAcc {
                        lesson_num: raw_num,
                        section: section.clone(),
                        folder_path,
                        ..Default::default()
                    });
                    if acc.srt_path.is_none() {
                        acc.srt_path = Some(path_str);
                    }
                }
            }
        }
    }

    let mut lessons: Vec<LessonItem> = lesson_map
        .into_iter()
        .map(|(id, mut acc)| {
            acc.tracks
                .sort_by_key(|t| track_sort_order(&t.kind));

            // Title priority: pb track ID3 title -> any track ID3 title -> transcript PDF title -> fallback
            let id3_title = acc
                .tracks
                .iter()
                .find(|t| t.kind == "pb" && t.title.is_some())
                .and_then(|t| t.title.clone())
                .or_else(|| acc.tracks.iter().find_map(|t| t.title.clone()));

            let raw_title = id3_title
                .or_else(|| acc.transcript_title.clone())
                .unwrap_or_else(|| format!("Lesson {}", id));

            let level = extract_level_from_title(&raw_title)
                .map(str::to_string)
                .or_else(|| {
                    acc.level_code
                        .and_then(extract_level_from_filename_code)
                        .map(str::to_string)
                })
                .or_else(|| extract_fallback_category_from_title(&raw_title))
                .unwrap_or_else(|| "未分类".to_string());
            let title = raw_title
                .trim_end()
                .strip_suffix('|')
                .map(|s| s.trim().to_string())
                .unwrap_or(raw_title);
            let scene = classify_lesson_scene(acc.lesson_num, &title);

            LessonItem {
                id,
                lesson_num: acc.lesson_num,
                title,
                level,
                scene,
                section: acc.section,
                folder_path: acc.folder_path,
                tracks: acc.tracks,
                lesson_pdf: acc.lesson_pdf,
                transcript_pdf: acc.transcript_pdf,
                srt_path: acc.srt_path,
            }
        })
        .collect();

    lessons.sort_by_key(|l| l.lesson_num);

    // Natural-ish sort for standalone items (numbers first if prefixed)
    standalone_media.sort_by(|a, b| a.section.cmp(&b.section).then_with(|| a.title.cmp(&b.title)));
    standalone_pdfs.sort_by(|a, b| a.section.cmp(&b.section).then_with(|| a.title.cmp(&b.title)));

    let sections: Vec<String> = sections_set.into_iter().collect();
    let total_lessons = lessons.len();
    let scan_duration_ms = start.elapsed().as_millis();

    Ok(ScanResult {
        cache_version: crate::store::CURRENT_CACHE_VERSION,
        root_dir: root_dir.to_string(),
        sections,
        lessons,
        standalone_media,
        standalone_pdfs,
        stats: ScanStats {
            total_lessons,
            total_media_files,
            total_video_files,
            total_audio_files,
            total_pdf_files,
            scan_duration_ms,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_englishpod_library() {
        let root = r"H:\Learn\EnglishPod";
        if !Path::new(root).exists() {
            return;
        }
        let res = scan_directory(root).expect("scan should succeed");
        assert!(res.stats.total_lessons >= 300);
        assert!(res.stats.total_media_files >= 1000);
        assert!(res.stats.total_pdf_files >= 500);

        let first = res.lessons.first().expect("should have first lesson");
        println!(
            "First lesson: #{} | {} | tracks={} | pdf={} | transcript={}",
            first.id,
            first.title,
            first.tracks.len(),
            first.lesson_pdf.is_some(),
            first.transcript_pdf.is_some()
        );
        println!(
            "Stats: lessons={}, media={}, pdf={}, time={}ms",
            res.stats.total_lessons,
            res.stats.total_media_files,
            res.stats.total_pdf_files,
            res.stats.scan_duration_ms
        );
        assert_eq!(first.title, "Elementary - Difficult Customer");
        assert_eq!(first.scene, "购物与生活服务");
        assert!(first.lesson_pdf.is_some());
        assert!(first.transcript_pdf.is_some());
        assert!(first.srt_path.is_some());

        let srt_count = res.lessons.iter().filter(|l| l.srt_path.is_some()).count();
        println!("Lessons with SRT matched: {}", srt_count);
        assert_eq!(srt_count, 365);

        let second = res.lessons.iter().find(|l| l.id == "0002").expect("should have lesson 0002");
        assert_eq!(second.title, "Calling In Sick | Elementary");
        assert_eq!(second.level, "Elementary");
        assert_eq!(second.scene, "医疗健康与急救");

        let uncategorized_scene_count = res.lessons.iter().filter(|l| l.scene == "其他场景").count();
        assert_eq!(uncategorized_scene_count, 0);

        let eleven = res.lessons.iter().find(|l| l.id == "0011").expect("should have lesson 0011");
        assert_eq!(eleven.level, "Intermediate");

        let mut level_counts: std::collections::BTreeMap<String, usize> = std::collections::BTreeMap::new();
        for l in &res.lessons {
            *level_counts.entry(l.level.clone()).or_insert(0) += 1;
        }
        println!("Levels: {:?}", level_counts);
        assert_eq!(level_counts.get("未分类").copied().unwrap_or(0), 0);
        let seventy = res.lessons.iter().find(|l| l.id == "0070").expect("should have lesson 0070");
        assert_eq!(seventy.level, "Proficient");
        let lesson_331 = res.lessons.iter().find(|l| l.id == "0331").expect("should have lesson 0331");
        assert_eq!(lesson_331.level, "Intermediate");
        let lesson_332 = res.lessons.iter().find(|l| l.id == "0332").expect("should have lesson 0332");
        assert_eq!(lesson_332.level, "Daily Life");
    }

    #[test]
    fn parse_pipe_and_dash_levels() {
        assert_eq!(
            extract_level_from_title("Calling In Sick | Elementary"),
            Some("Elementary")
        );
        assert_eq!(
            extract_level_from_title("Emergency Room | Upper-Intermediate"),
            Some("Upper Intermediate")
        );
        assert_eq!(
            extract_level_from_title("Elementary - Difficult Customer"),
            Some("Elementary")
        );
        assert_eq!(
            extract_level_from_title("The Office - Small Talk 9 - Talking About The Weather"),
            None
        );
        assert_eq!(
            extract_level_from_title("Daily Life - Cleaning The House"),
            None
        );
        assert_eq!(
            extract_level_from_title("Opening a Bank Account | Dialog"),
            None
        );
        assert_eq!(extract_level_from_title("New Guy in Town |"), None);
        assert_eq!(extract_level_from_filename_code('B'), Some("Elementary"));
        assert_eq!(extract_level_from_filename_code('C'), Some("Intermediate"));
        assert_eq!(
            extract_level_from_filename_code('D'),
            Some("Upper Intermediate")
        );
        assert_eq!(extract_level_from_filename_code('E'), Some("Advanced"));
        assert_eq!(extract_level_from_filename_code('F'), Some("Proficient"));
    }
}
