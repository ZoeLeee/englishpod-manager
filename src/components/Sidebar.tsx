import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  CircleDot,
  FileText,
  Film,
  Folder,
  Headphones,
  Layers,
  Star,
} from "lucide-react";
import type { ScanResult, ViewCategory } from "../types";

interface SidebarProps {
  data: ScanResult | null;
  category: ViewCategory;
  onSelect: (cat: ViewCategory) => void;
  learnedCount: number;
  favoriteCount: number;
  dueCount: number;
  inProgressReviewCount: number;
  graduatedCount: number;
}

export function Sidebar({
  data,
  category,
  onSelect,
  learnedCount,
  favoriteCount,
  dueCount,
  inProgressReviewCount,
  graduatedCount,
}: SidebarProps) {
  const totalLessons = data?.lessons.length ?? 0;
  const unlearnedCount = Math.max(0, totalLessons - learnedCount);
  const standaloneMediaCount = data?.standaloneMedia.length ?? 0;
  const standalonePdfCount = data?.standalonePdfs.length ?? 0;

  const isSelected = (target: ViewCategory) => {
    if (target.type !== category.type) return false;
    if (target.type === "section" && category.type === "section") {
      return target.section === category.section;
    }
    return true;
  };

  const navBtn = (
    target: ViewCategory,
    label: string,
    icon: React.ReactNode,
    count?: number,
    highlightBadge = false
  ) => {
    const active = isSelected(target);
    return (
      <button
        key={target.type === "section" ? `sec-${target.section}` : target.type}
        onClick={() => onSelect(target)}
        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors text-left cursor-pointer ${
          active
            ? "bg-indigo-600 text-white font-medium shadow-sm"
            : "text-slate-700 hover:bg-slate-200/70"
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="shrink-0">{icon}</span>
          <span className="truncate">{label}</span>
        </span>
        {count !== undefined && (
          <span
            className={`ml-2 text-xs px-1.5 py-0.5 rounded-full shrink-0 ${
              active
                ? "bg-indigo-500 text-white"
                : highlightBadge && count > 0
                ? "bg-amber-500 text-white font-semibold"
                : "bg-slate-200/80 text-slate-600"
            }`}
          >
            {count}
          </span>
        )}
      </button>
    );
  };

  const lessonSections = (data?.sections ?? []).filter((sec) =>
    data?.lessons.some((l) => l.section === sec)
  );

  return (
    <aside className="w-64 shrink-0 bg-slate-100/80 border-r border-slate-200 flex flex-col h-full overflow-hidden">
      <div className="p-4 border-b border-slate-200 bg-white/60">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Headphones className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-slate-900 text-sm truncate">
              EnglishPod 管理器
            </h1>
            <p className="text-xs text-slate-500 truncate">
              艾宾浩斯记忆联动版
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-5">
        <div className="space-y-1">
          <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            学习视图
          </div>
          {navBtn(
            { type: "due-today" },
            "今日待复习",
            <CalendarClock className="w-4 h-4" />,
            dueCount,
            true
          )}
          {navBtn(
            { type: "all-lessons" },
            "全部课程",
            <Layers className="w-4 h-4" />,
            totalLessons
          )}
          {navBtn(
            { type: "unlearned" },
            "未学课程",
            <CircleDot className="w-4 h-4" />,
            unlearnedCount
          )}
          {navBtn(
            { type: "learned" },
            "已学课程",
            <CheckCircle2 className="w-4 h-4" />,
            learnedCount
          )}
          {navBtn(
            { type: "favorites" },
            "我的收藏",
            <Star className="w-4 h-4" />,
            favoriteCount
          )}
        </div>

        {(standaloneMediaCount > 0 || standalonePdfCount > 0) && (
          <div className="space-y-1">
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              合集与独立资源
            </div>
            {standaloneMediaCount > 0 &&
              navBtn(
                { type: "standalone-media" },
                "合集音视频",
                <Film className="w-4 h-4" />,
                standaloneMediaCount
              )}
            {standalonePdfCount > 0 &&
              navBtn(
                { type: "standalone-pdfs" },
                "其他 PDF 文档",
                <FileText className="w-4 h-4" />,
                standalonePdfCount
              )}
          </div>
        )}

        {lessonSections.length > 0 && (
          <div className="space-y-1">
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              目录分册
            </div>
            {lessonSections.map((sec) => {
              const count =
                data?.lessons.filter((l) => l.section === sec).length ?? 0;
              return navBtn(
                { type: "section", section: sec },
                sec,
                <Folder className="w-4 h-4" />,
                count
              );
            })}
          </div>
        )}
      </div>

      {data && (
        <div className="p-3 border-t border-slate-200 bg-white/60 text-xs text-slate-500 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
              进度 {totalLessons > 0 ? Math.round((learnedCount / totalLessons) * 100) : 0}%
            </span>
            <span>
              {learnedCount}/{totalLessons}
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-600 rounded-full transition-all"
              style={{
                width: `${totalLessons > 0 ? (learnedCount / totalLessons) * 100 : 0}%`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
            <span>复习中 {inProgressReviewCount}</span>
            <span>已毕业 {graduatedCount}</span>
          </div>
        </div>
      )}
    </aside>
  );
}
