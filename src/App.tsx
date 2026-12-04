import { useEffect, useMemo, useState } from "react";
import {
  Clock,
  FileText,
  Film,
  FolderOpen,
  Headphones,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Settings,
  X,
} from "lucide-react";
import {
  formatDuration,
  formatSize,
  getProgress,
  getSettings,
  openPdf,
  playMedia,
  revealInExplorer,
  scanLibrary,
  updateProgress,
  updateSettings,
} from "./api";
import { LessonCard } from "./components/LessonCard";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import type {
  AppSettings,
  MediaTrack,
  ScanResult,
  UserProgress,
  ViewCategory,
} from "./types";

export function App() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [progress, setProgress] = useState<UserProgress>({
    learnedIds: [],
    favoriteIds: [],
    lastPlayedId: null,
  });
  const [data, setData] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [category, setCategory] = useState<ViewCategory>({ type: "all-lessons" });
  const [searchQuery, setSearchQuery] = useState("");
  const [levelFilter, setLevelFilter] = useState<string>("ALL");
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(
    null
  );

  const notify = (text: string, isError = false) => {
    setToast({ text, isError });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  useEffect(() => {
    (async () => {
      try {
        const [s, p] = await Promise.all([getSettings(), getProgress()]);
        setSettings(s);
        setProgress(p);
        const scanned = await scanLibrary(s.rootDir, false);
        setData(scanned);
      } catch (e) {
        notify(`初始化失败: ${String(e)}`, true);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleRefresh = async (rootOverride?: string) => {
    setScanning(true);
    try {
      const targetRoot = rootOverride ?? settings?.rootDir;
      const scanned = await scanLibrary(targetRoot, true);
      setData(scanned);
      notify(
        `扫描完成：${scanned.stats.totalLessons} 课，${scanned.stats.totalMediaFiles} 个音视频，${scanned.stats.totalPdfFiles} 个 PDF（耗时 ${scanned.stats.scanDurationMs} ms）`
      );
    } catch (e) {
      notify(`扫描失败: ${String(e)}`, true);
    } finally {
      setScanning(false);
    }
  };

  const handleSaveSettings = async (next: AppSettings) => {
    const saved = await updateSettings(next);
    setSettings(saved);
    await handleRefresh(saved.rootDir);
  };

  const saveProgress = async (next: UserProgress) => {
    setProgress(next);
    try {
      await updateProgress(next);
    } catch (e) {
      notify(`保存进度失败: ${String(e)}`, true);
    }
  };

  const toggleLearned = (id: string) => {
    const exists = progress.learnedIds.includes(id);
    const learnedIds = exists
      ? progress.learnedIds.filter((x) => x !== id)
      : [...progress.learnedIds, id];
    saveProgress({ ...progress, learnedIds });
  };

  const toggleFavorite = (id: string) => {
    const exists = progress.favoriteIds.includes(id);
    const favoriteIds = exists
      ? progress.favoriteIds.filter((x) => x !== id)
      : [...progress.favoriteIds, id];
    saveProgress({ ...progress, favoriteIds });
  };

  const handlePlay = async (itemId: string, track: MediaTrack) => {
    try {
      const msg = await playMedia(track.path);
      saveProgress({ ...progress, lastPlayedId: itemId });
      notify(`${msg}：${track.fileName}`);
    } catch (e) {
      notify(String(e), true);
    }
  };

  const handleOpenPdf = async (path: string) => {
    try {
      await openPdf(path);
    } catch (e) {
      notify(`打开 PDF 失败: ${String(e)}`, true);
    }
  };

  const handleReveal = async (path: string) => {
    try {
      await revealInExplorer(path);
    } catch (e) {
      notify(`打开位置失败: ${String(e)}`, true);
    }
  };

  const learnedSet = useMemo(
    () => new Set(progress.learnedIds),
    [progress.learnedIds]
  );
  const favoriteSet = useMemo(
    () => new Set(progress.favoriteIds),
    [progress.favoriteIds]
  );

  const availableLevels = useMemo(() => {
    if (!data) return [];
    const LEVEL_ORDER: Record<string, number> = {
      Elementary: 0,
      Intermediate: 1,
      "Upper Intermediate": 2,
      Advanced: 3,
      Proficient: 4,
    };
    const set = new Set<string>();
    data.lessons.forEach((l) => set.add(l.level));
    return Array.from(set).sort((a, b) => {
      if (a === "未分类") return 1;
      if (b === "未分类") return -1;
      const ra = LEVEL_ORDER[a];
      const rb = LEVEL_ORDER[b];
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.localeCompare(b);
    });
  }, [data]);

  const queryLower = searchQuery.trim().toLowerCase();

  const filteredLessons = useMemo(() => {
    if (!data) return [];
    return data.lessons.filter((lesson) => {
      if (category.type === "favorites" && !favoriteSet.has(lesson.id)) {
        return false;
      }
      if (category.type === "learned" && !learnedSet.has(lesson.id)) {
        return false;
      }
      if (category.type === "unlearned" && learnedSet.has(lesson.id)) {
        return false;
      }
      if (
        category.type === "section" &&
        lesson.section !== category.section
      ) {
        return false;
      }
      if (levelFilter !== "ALL" && lesson.level !== levelFilter) {
        return false;
      }
      if (queryLower) {
        const matchId = lesson.id.toLowerCase().includes(queryLower);
        const matchTitle = lesson.title.toLowerCase().includes(queryLower);
        const matchSec = lesson.section.toLowerCase().includes(queryLower);
        const matchFile = lesson.tracks.some((t) =>
          t.fileName.toLowerCase().includes(queryLower)
        );
        return matchId || matchTitle || matchSec || matchFile;
      }
      return true;
    });
  }, [data, category, levelFilter, queryLower, learnedSet, favoriteSet]);

  const filteredStandaloneMedia = useMemo(() => {
    if (!data) return [];
    if (!queryLower) return data.standaloneMedia;
    return data.standaloneMedia.filter(
      (item) =>
        item.title.toLowerCase().includes(queryLower) ||
        item.section.toLowerCase().includes(queryLower) ||
        item.track.fileName.toLowerCase().includes(queryLower)
    );
  }, [data, queryLower]);

  const filteredStandalonePdfs = useMemo(() => {
    if (!data) return [];
    if (!queryLower) return data.standalonePdfs;
    return data.standalonePdfs.filter(
      (item) =>
        item.title.toLowerCase().includes(queryLower) ||
        item.section.toLowerCase().includes(queryLower) ||
        item.pdf.fileName.toLowerCase().includes(queryLower)
    );
  }, [data, queryLower]);

  const viewTitle = useMemo(() => {
    switch (category.type) {
      case "all-lessons":
        return "全部课程";
      case "unlearned":
        return "未学课程";
      case "learned":
        return "已学课程";
      case "favorites":
        return "我的收藏";
      case "standalone-media":
        return "合集音视频";
      case "standalone-pdfs":
        return "其他 PDF 文档";
      case "section":
        return category.section;
    }
  }, [category]);

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-slate-50 text-slate-900">
      <Sidebar
        data={data}
        category={category}
        onSelect={setCategory}
        learnedCount={progress.learnedIds.length}
        favoriteCount={progress.favoriteIds.length}
      />

      <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Toolbar */}
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 truncate">
              {viewTitle}
            </h2>
            {data && (
              <p className="text-xs text-slate-500 truncate">
                目录：{data.rootDir} · 共 {data.stats.totalLessons} 课 /{" "}
                {data.stats.totalMediaFiles} 个音视频 /{" "}
                {data.stats.totalPdfFiles} 个 PDF
              </p>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索课号、标题或文件名..."
                className="pl-9 pr-8 py-1.5 w-64 text-sm rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {category.type !== "standalone-media" &&
              category.type !== "standalone-pdfs" && (
                <select
                  value={levelFilter}
                  onChange={(e) => setLevelFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-sm rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="ALL">全部难度</option>
                  {availableLevels.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              )}

            <button
              onClick={() => handleRefresh()}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${scanning ? "animate-spin" : ""}`}
              />
              重新扫描
            </button>

            <button
              onClick={() => setShowSettings(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              设置
            </button>
          </div>
        </header>

        {/* Content List */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
              <p className="text-sm">正在扫描媒体目录并解析标题...</p>
            </div>
          ) : category.type === "standalone-media" ? (
            <div className="space-y-3 max-w-5xl mx-auto">
              {filteredStandaloneMedia.length === 0 ? (
                <div className="text-center py-16 text-slate-400 text-sm">
                  暂无匹配的合集音视频
                </div>
              ) : (
                filteredStandaloneMedia.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-4 hover:shadow-sm"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {item.mediaType === "video" ? (
                            <Film className="w-3.5 h-3.5" />
                          ) : (
                            <Headphones className="w-3.5 h-3.5" />
                          )}
                          {item.track.kindLabel}
                        </span>
                        <span className="text-xs text-slate-400">
                          {item.section}
                        </span>
                        <span className="text-xs text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDuration(item.track.durationSecs)}
                        </span>
                        <span className="text-xs text-slate-400">
                          {formatSize(item.track.sizeBytes)}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 truncate select-text">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-400 truncate">
                        {item.track.fileName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => handleReveal(item.track.path)}
                        title="在文件夹中定位"
                        className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 cursor-pointer"
                      >
                        <FolderOpen className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handlePlay(item.id, item.track)}
                        title={`使用系统默认播放器播放 ${item.track.fileName}`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        播放
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : category.type === "standalone-pdfs" ? (
            <div className="space-y-3 max-w-5xl mx-auto">
              {filteredStandalonePdfs.length === 0 ? (
                <div className="text-center py-16 text-slate-400 text-sm">
                  暂无匹配的 PDF 文档
                </div>
              ) : (
                filteredStandalonePdfs.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-4 hover:shadow-sm"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200">
                          <FileText className="w-3.5 h-3.5" />
                          PDF
                        </span>
                        <span className="text-xs text-slate-400">
                          {item.section}
                        </span>
                        <span className="text-xs text-slate-400">
                          {formatSize(item.pdf.sizeBytes)}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 truncate select-text">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-400 truncate">
                        {item.pdf.fileName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => handleReveal(item.pdf.path)}
                        title="在文件夹中定位"
                        className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 cursor-pointer"
                      >
                        <FolderOpen className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleOpenPdf(item.pdf.path)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-rose-500" />
                        打开 PDF
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="space-y-3 max-w-5xl mx-auto">
              {filteredLessons.length === 0 ? (
                <div className="text-center py-16 text-slate-400 text-sm">
                  未找到符合条件的课程
                </div>
              ) : (
                filteredLessons.map((lesson) => (
                  <LessonCard
                    key={lesson.id}
                    lesson={lesson}
                    isLearned={learnedSet.has(lesson.id)}
                    isFavorite={favoriteSet.has(lesson.id)}
                    isLastPlayed={progress.lastPlayedId === lesson.id}
                    onPlayTrack={handlePlay}
                    onOpenPdf={handleOpenPdf}
                    onReveal={handleReveal}
                    onToggleLearned={toggleLearned}
                    onToggleFavorite={toggleFavorite}
                  />
                ))
              )}
            </div>
          )}
        </div>
      </main>

      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-md px-4 py-3 rounded-xl shadow-lg text-sm font-medium border ${
            toast.isError
              ? "bg-rose-600 text-white border-rose-700"
              : "bg-slate-900 text-white border-slate-800"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default App;
