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

fn extract_level_from_title(title: &str) -> String {
    if let Some((prefix, _)) = title.split_once(" - ") {
        let trimmed = prefix.trim();
        if !trimmed.is_empty() && trimmed.len() <= 30 {
            return trimmed.to_string();
        }
    }
    "未分类".to_string()
}

#[derive(Default)]
struct LessonAcc {
    lesson_num: u32,
    section: String,
    folder_path: String,
    tracks: Vec<MediaTrack>,
    lesson_pdf: Option<PdfDoc>,
    transcript_pdf: Option<PdfDoc>,
    transcript_title: Option<String>,
}

pub fn scan_directory(root_dir: &str) -> Result<ScanResult, String> {
    let start = Instant::now();
    let root = Path::new(root_dir);
    if !root.exists() || !root.is_dir() {
        return Err(format!("目录不存在或无法访问: {}", root_dir));
    }

    // Regexes for EnglishPod file naming conventions
    let re_ep_media = Regex::new(r"(?i)^englishpod_[a-z]?(\d{3,4})(pb|dg|rv)$").unwrap();
    let re_ep_pdf = Regex::new(r"(?i)^englishpod_[a-z]?(\d{3,4})$").unwrap();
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

        if !is_audio && !is_video && !is_pdf {
            continue;
        }

        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let stem = clean_file_stem(&file_name);
        let section = extract_section(root, path);
        sections_set.insert(section.clone());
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
                    let raw_num: u32 = caps[1].parse().unwrap_or(0);
                    let id = format!("{:04}", raw_num);
                    let kind = caps[2].to_lowercase();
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
                let raw_num: u32 = caps[1].parse().unwrap_or(0);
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
                acc.lesson_pdf = Some(PdfDoc {
                    path: path_str,
                    file_name,
                    label: "课程讲义 PDF".to_string(),
                    size_bytes,
                });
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

            let title = id3_title
                .or_else(|| acc.transcript_title.clone())
                .unwrap_or_else(|| format!("Lesson {}", id));

            let level = extract_level_from_title(&title);

            LessonItem {
                id,
                lesson_num: acc.lesson_num,
                title,
                level,
                section: acc.section,
                folder_path: acc.folder_path,
                tracks: acc.tracks,
                lesson_pdf: acc.lesson_pdf,
                transcript_pdf: acc.transcript_pdf,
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
        assert!(first.lesson_pdf.is_some());
        assert!(first.transcript_pdf.is_some());
    }
}
