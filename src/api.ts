import { invoke } from "@tauri-apps/api/core";
import type { AppSettings, ScanResult, UserProgress } from "./types";

export async function getSettings(): Promise<AppSettings> {
  return invoke("get_settings");
}

export async function updateSettings(settings: AppSettings): Promise<AppSettings> {
  return invoke("update_settings", { settings });
}

export async function getProgress(): Promise<UserProgress> {
  return invoke("get_progress");
}

export async function updateProgress(progress: UserProgress): Promise<UserProgress> {
  return invoke("update_progress", { progress });
}

export async function scanLibrary(
  rootDir?: string,
  forceRefresh = false
): Promise<ScanResult> {
  return invoke("scan_library", { rootDir, forceRefresh });
}

export async function playWithWorkAudioBook(filePath: string): Promise<string> {
  return invoke("play_with_workaudiobook", { filePath });
}

export async function testPlayerResolution(playerPath: string): Promise<string> {
  return invoke("test_player_resolution", { playerPath });
}

export async function openPdf(filePath: string): Promise<void> {
  return invoke("open_pdf", { filePath });
}

export async function revealInExplorer(filePath: string): Promise<void> {
  return invoke("reveal_in_explorer", { filePath });
}

export function formatDuration(secs: number): string {
  if (!secs || secs <= 0) return "--:--";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
