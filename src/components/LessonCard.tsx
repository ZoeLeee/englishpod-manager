import { useState } from "react";
import {
  CheckCircle2,
  Clock,
  FileText,
  FolderOpen,
  Play,
  Star,
} from "lucide-react";
import { formatDuration, formatSize } from "../api";
import type { LessonItem, MediaTrack } from "../types";

interface LessonCardProps {
  lesson: LessonItem;
  isLearned: boolean;
  isFavorite: boolean;
  isLastPlayed: boolean;
  onPlayTrack: (lessonId: string, track: MediaTrack) => void;
  onOpenPdf: (path: string) => void;
  onReveal: (path: string) => void;
  onToggleLearned: (lessonId: string) => void;
  onToggleFavorite: (lessonId: string) => void;
}

export function LessonCard({
  lesson,
  isLearned,
  isFavorite,
  isLastPlayed,
  onPlayTrack,
  onOpenPdf,
  onReveal,
  onToggleLearned,
  onToggleFavorite,
}: LessonCardProps) {
  const defaultTrack =
    lesson.tracks.find((t) => t.kind === "pb") ?? lesson.tracks[0] ?? null;
  const [selectedTrackId, setSelectedTrackId] = useState<string>(
    defaultTrack?.id ?? ""
  );

  const activeTrack =
    lesson.tracks.find((t) => t.id === selectedTrackId) ?? defaultTrack;

  const levelBadgeColor = (level: string) => {
    const l = level.toLowerCase();
    if (l.includes("elementary")) return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (l.includes("upper")) return "bg-amber-50 text-amber-700 border-amber-200";
    if (l.includes("intermediate")) return "bg-sky-50 text-sky-700 border-sky-200";
    if (l.includes("advanced")) return "bg-rose-50 text-rose-700 border-rose-200";
    if (l.includes("proficient")) return "bg-purple-50 text-purple-700 border-purple-200";
    if (l.includes("office")) return "bg-violet-50 text-violet-700 border-violet-200";
    return "bg-slate-100 text-slate-600 border-slate-200";
  };

  return (
    <div
      className={`group rounded-xl border bg-white p-4 transition-all hover:shadow-md ${
        isLastPlayed
          ? "border-indigo-400 ring-2 ring-indigo-100"
          : isLearned
          ? "border-emerald-200/90 bg-emerald-50/15"
          : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center flex-wrap gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
              #{lesson.id}
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${levelBadgeColor(
                lesson.level
              )}`}
            >
              {lesson.level}
            </span>
            {isLastPlayed && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-indigo-600 text-white">
                上次播放
              </span>
            )}
            <span className="text-xs text-slate-400 truncate">
              {lesson.section}
            </span>
          </div>

          <h3 className="text-base font-semibold text-slate-900 leading-snug select-text">
            {lesson.title}
          </h3>

          {lesson.tracks.length > 0 && (
            <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
              {lesson.tracks.map((track) => {
                const active = activeTrack?.id === track.id;
                return (
                  <button
                    key={track.id}
                    onClick={() => setSelectedTrackId(track.id)}
                    title={`${track.fileName} (${formatSize(track.sizeBytes)})`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition-colors cursor-pointer ${
                      active
                        ? "bg-slate-800 text-white border-slate-800 font-medium"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    <span>{track.kindLabel}</span>
                    <span className="opacity-75 flex items-center gap-0.5">
                      <Clock className="w-3 h-3" />
                      {formatDuration(track.durationSecs)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-1">
            <button
              onClick={() => onToggleFavorite(lesson.id)}
              title={isFavorite ? "取消收藏" : "收藏课程"}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isFavorite
                  ? "bg-amber-50 border-amber-200 text-amber-500"
                  : "bg-white border-slate-200 text-slate-400 hover:text-amber-500 hover:border-amber-200"
              }`}
            >
              <Star
                className="w-4 h-4"
                fill={isFavorite ? "currentColor" : "none"}
              />
            </button>
            <button
              onClick={() => onToggleLearned(lesson.id)}
              title={isLearned ? "标记为未学" : "标记为已学"}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isLearned
                  ? "bg-emerald-50 border-emerald-300 text-emerald-600"
                  : "bg-white border-slate-200 text-slate-400 hover:text-emerald-600 hover:border-emerald-200"
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
            </button>
            <button
              onClick={() =>
                onReveal(
                  activeTrack?.path ??
                    lesson.lessonPdf?.path ??
                    lesson.folderPath
                )
              }
              title="在文件管理器中定位"
              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center flex-wrap justify-end gap-1.5">
            {lesson.lessonPdf && (
              <button
                onClick={() => onOpenPdf(lesson.lessonPdf!.path)}
                title={`打开 ${lesson.lessonPdf.fileName}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-rose-500" />
                讲义 PDF
              </button>
            )}
            {lesson.transcriptPdf && (
              <button
                onClick={() => onOpenPdf(lesson.transcriptPdf!.path)}
                title={`打开 ${lesson.transcriptPdf.fileName}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-amber-500" />
                对话文本 PDF
              </button>
            )}
            {activeTrack && (
              <button
                onClick={() => onPlayTrack(lesson.id, activeTrack)}
                title={`使用 WorkAudioBook 播放 ${activeTrack.fileName}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 active:bg-indigo-800 shadow-sm transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                WorkAudioBook 播放
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
