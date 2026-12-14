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
  scene: string;
  section: string;
  folderPath: string;
  tracks: MediaTrack[];
  lessonPdf: PdfDoc | null;
  transcriptPdf: PdfDoc | null;
  srtPath?: string | null;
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

export type ReviewPreset = "standard" | "relaxed" | "custom" | "anki";

export type AnkiRating = "again" | "hard" | "good" | "easy";

export interface AppSettings {
  rootDir: string;
  reviewPreset: ReviewPreset;
  customIntervals: number[];
  dailyNewLimit: number;
  reminderEnabled: boolean;
  reminderTime: string;
}

export interface ReviewRecord {
  stage: number;
  firstLearnedAt: string;
  lastReviewedAt: string;
  nextReviewAt: string;
  graduated: boolean;
  intervalDays?: number;
  easeFactor?: number;
}

export interface DialogueTurnOverride {
  speaker: string;
  text: string;
  startMs: number;
  endMs: number;
}

export interface PracticeRecord {
  shadowingCount: number;
  roleplayCount: number;
  totalPracticeSecs: number;
  lastPracticedAt: string | null;
  lastRole: string | null;
  customTurns: DialogueTurnOverride[];
}

export interface UserProgress {
  learnedIds: string[];
  favoriteIds: string[];
  lastPlayedId: string | null;
  reviewRecords: Record<string, ReviewRecord>;
  notes: Record<string, string>;
  practiceRecords?: Record<string, PracticeRecord>;
}

export interface LessonScriptPayload {
  srtText: string | null;
  pdfText: string | null;
  pdfError: string | null;
}

export interface SrtCue {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

export interface DialogueTurn {
  id: string;
  speaker: string;
  text: string;
  startMs: number;
  endMs: number;
  confidence: "pdf-aligned" | "srt-only" | "custom";
}

export type ViewCategory =
  | { type: "due-today" }
  | { type: "all-lessons" }
  | { type: "favorites" }
  | { type: "notes" }
  | { type: "unlearned" }
  | { type: "learned" }
  | { type: "section"; section: string }
  | { type: "standalone-media" };
