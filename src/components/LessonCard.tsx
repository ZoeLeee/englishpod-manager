import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  FileText,
  FolderOpen,
  Headphones,
  NotebookPen,
  Play,
  RotateCcw,
  Sparkles,
  Star,
} from "lucide-react";
import { formatDuration, formatSize } from "../api";
import { diffDays, pickRecommendedTrack } from "../ebbinghaus";
import type {
  AnkiRating,
  LessonItem,
  MediaTrack,
  PracticeRecord,
  ReviewRecord,
} from "../types";
import { AnkiRatingButtons } from "./AnkiRatingButtons";
import { NotePopover } from "./NotePopover";

interface LessonCardProps {
  lesson: LessonItem;
  isLearned: boolean;
  isFavorite: boolean;
  isLastPlayed: boolean;
  reviewRecord?: ReviewRecord;
  practiceRecord?: PracticeRecord;
  note: string;
  isNoteOpen: boolean;
  totalStages: number;
  isAnkiMode?: boolean;
  today: string;
  onPlayTrack: (lessonId: string, track: MediaTrack) => void;
  onOpenPractice: (lesson: LessonItem, mode: "shadowing" | "roleplay") => void;
  onOpenPdf: (path: string) => void;
  onReveal: (path: string) => void;
  onToggleLearned: (lessonId: string) => void;
  onToggleFavorite: (lessonId: string) => void;
  onAdvanceReview: (lessonId: string) => void;
  onRepeatReview: (lessonId: string) => void;
  onRateAnki?: (lessonId: string, rating: AnkiRating) => void;
  onEnrollReview: (lessonId: string) => void;
  onToggleNote: (lessonId: string) => void;
  onCloseNote: () => void;
  onSaveNote: (
    lessonId: string,
    note: string,
    options?: { silent?: boolean }
  ) => void;
}

export function LessonCard({
  lesson,
  isLearned,
  isFavorite,
  isLastPlayed,
  reviewRecord,
  practiceRecord,
  note,
  isNoteOpen,
  totalStages,
  isAnkiMode = false,
  today,
  onPlayTrack,
  onOpenPractice,
  onOpenPdf,
  onReveal,
  onToggleLearned,
  onToggleFavorite,
  onAdvanceReview,
  onRepeatReview,
  onRateAnki,
  onEnrollReview,
  onToggleNote,
  onCloseNote,
  onSaveNote,
}: LessonCardProps) {
  const hasNote = note.trim().length > 0;
  const recommendedTrack = pickRecommendedTrack(
    lesson.tracks,
    reviewRecord,
    today
  );
  const [selectedTrackId, setSelectedTrackId] = useState<string>(
    recommendedTrack?.id ?? ""
  );

  useEffect(() => {
    const nextRec = pickRecommendedTrack(lesson.tracks, reviewRecord, today);
    if (nextRec) {
      setSelectedTrackId(nextRec.id);
    }
  }, [lesson.id, reviewRecord?.stage, reviewRecord?.nextReviewAt, reviewRecord?.graduated, today]);

  const activeTrack =
    lesson.tracks.find((t) => t.id === selectedTrackId) ?? recommendedTrack;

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

  const renderReviewBadge = () => {
    if (!reviewRecord) {
      if (isLearned) {
        return (
          <button
            onClick={() => onEnrollReview(lesson.id)}
            title="将此已学课程纳入艾宾浩斯复习计划"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            加入艾宾浩斯
          </button>
        );
      }
      return null;
    }

    if (reviewRecord.graduated) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-emerald-100 text-emerald-800 border border-emerald-200">
          艾宾浩斯已毕业 ({totalStages}/{totalStages})
        </span>
      );
    }

    const daysLeft = diffDays(today, reviewRecord.nextReviewAt);
    const roundLabel = isAnkiMode
      ? `Anki · 第 ${reviewRecord.stage + 1} 次`
      : `第 ${Math.min(reviewRecord.stage + 1, totalStages)}/${totalStages} 轮`;

    if (daysLeft < 0) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-rose-100 text-rose-700 border border-rose-200">
          {roundLabel} · 已逾期 {-daysLeft} 天
        </span>
      );
    }
    if (daysLeft === 0) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
          {roundLabel} · 今日待复习
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-sky-50 text-sky-700 border border-sky-200">
        {roundLabel} · {daysLeft} 天后复习
      </span>
    );
  };

  const isDueNow =
    Boolean(reviewRecord && !reviewRecord.graduated && reviewRecord.nextReviewAt <= today);

  return (
    <div
      className={`group rounded-xl border bg-white p-4 transition-all hover:shadow-md ${
        isLastPlayed
          ? "border-indigo-400 ring-2 ring-indigo-100"
          : isDueNow
          ? "border-amber-300 bg-amber-50/15"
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
            {lesson.scene && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-teal-50 text-teal-700 border border-teal-200">
                {lesson.scene}
              </span>
            )}
            {renderReviewBadge()}
            {(practiceRecord?.shadowingCount || practiceRecord?.roleplayCount) ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
                跟读 {practiceRecord.shadowingCount} · 对戏 {practiceRecord.roleplayCount}
              </span>
            ) : lesson.srtPath ? (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                SRT
              </span>
            ) : null}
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
                const isRec = isDueNow && recommendedTrack?.id === track.id;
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
                    <span>
                      {track.kindLabel}
                      {isRec ? " · 推荐" : ""}
                    </span>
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
          <div className="flex items-center gap-1 relative">
            <button
              data-note-trigger={lesson.id}
              onClick={() => onToggleNote(lesson.id)}
              title={hasNote ? "查看或编辑笔记" : "添加课程笔记"}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isNoteOpen || hasNote
                  ? "bg-indigo-50 border-indigo-300 text-indigo-600"
                  : "bg-white border-slate-200 text-slate-400 hover:text-indigo-600 hover:border-indigo-200"
              }`}
            >
              <NotebookPen className="w-4 h-4" />
            </button>
            {isNoteOpen && (
              <NotePopover
                lessonId={lesson.id}
                initialNote={note}
                onClose={onCloseNote}
                onSave={onSaveNote}
              />
            )}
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
              title={isLearned ? "取消已学并退出复习计划" : "标记已学并开启艾宾浩斯复习"}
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
            {isDueNow && reviewRecord && (
              isAnkiMode && onRateAnki ? (
                <AnkiRatingButtons
                  reviewRecord={reviewRecord}
                  onRate={(rating) => onRateAnki(lesson.id, rating)}
                />
              ) : (
                <>
                  <button
                    onClick={() => onRepeatReview(lesson.id)}
                    title="有点生疏，回退一轮并安排明天再复习"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
                    重听
                  </button>
                  <button
                    onClick={() => onAdvanceReview(lesson.id)}
                    title="完成本轮复习，按艾宾浩斯曲线安排下一轮"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs transition-colors cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    记住啦
                  </button>
                </>
              )
            )}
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
            {lesson.tracks.length > 0 && (
              <button
                onClick={() => onOpenPractice(lesson, "shadowing")}
                title="打开影子跟读与情景对戏工作台"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
              >
                <Headphones className="w-3.5 h-3.5" />
                跟读/对戏
              </button>
            )}
            {activeTrack && (
              <button
                onClick={() => onPlayTrack(lesson.id, activeTrack)}
                title={`使用系统默认播放器播放 ${activeTrack.fileName}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 active:bg-indigo-800 shadow-sm transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                播放
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
