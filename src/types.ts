export interface MediaTrack {
  id: string;
  path: string;
  fileName: string;
  extension: string;
  kind: "pb" | "dg" | "rv" | "video" | "audio" | string;
  kindLabel: string;
  title: string | null;
  album: string | null;
  durationSecs: number;
  sizeBytes: number;
}

export interface PdfDoc {
  path: string;
  fileName: string;
  label: string;
  sizeBytes: number;
}

export interface LessonItem {
  id: string;
  lessonNum: number;
  title: string;
  level: string;
  section: string;
  folderPath: string;
  tracks: MediaTrack[];
  lessonPdf: PdfDoc | null;
  transcriptPdf: PdfDoc | null;
}

export interface StandaloneMedia {
  id: string;
  title: string;
  section: string;
  mediaType: "audio" | "video" | string;
  track: MediaTrack;
}

export interface StandalonePdf {
  id: string;
  title: string;
  section: string;
  pdf: PdfDoc;
}

export interface ScanStats {
  totalLessons: number;
  totalMediaFiles: number;
  totalVideoFiles: number;
  totalAudioFiles: number;
  totalPdfFiles: number;
  scanDurationMs: number;
}

export interface ScanResult {
  rootDir: string;
  sections: string[];
  lessons: LessonItem[];
  standaloneMedia: StandaloneMedia[];
  standalonePdfs: StandalonePdf[];
  stats: ScanStats;
}

export interface AppSettings {
  rootDir: string;
  playerPath: string;
}

export interface UserProgress {
  learnedIds: string[];
  favoriteIds: string[];
  lastPlayedId: string | null;
}

export type ViewCategory =
  | { type: "all-lessons" }
  | { type: "favorites" }
  | { type: "unlearned" }
  | { type: "learned" }
  | { type: "section"; section: string }
  | { type: "standalone-media" }
  | { type: "standalone-pdfs" };
