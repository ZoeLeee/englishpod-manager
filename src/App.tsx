import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  CalendarCheck2,
  CalendarClock,
  Clock,
  Film,
  FolderOpen,
  Headphones,
  Loader2,
  NotebookPen,
  Play,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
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
import { NotePopover } from "./components/NotePopover";
import { PracticeStudioModal } from "./components/PracticeStudioModal";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import {
  addDays,
  advanceReviewRecord,
  ANKI_RATING_LABELS,
  diffDays,
  getIntervals,
  getLocalDateStr,
  isReviewDue,
  normalizeCustomIntervals,
  normalizeReviewPreset,
  parseDateStr,
  rateAnkiReviewRecord,
  repeatReviewRecord,
  rescheduleOverdueRecords,
  startReviewRecord,
} from "./ebbinghaus";
import {
  buildReminderContent,
  DEFAULT_REMINDER_ENABLED,
  getLastTriggeredReminder,
  markReminderTriggered,
  msUntilNextReminder,
  normalizeReminderTime,
  sendDesktopNotification,
  shouldTriggerReminderAt,
} from "./reminder";
import type {
  AnkiRating,
  AppSettings,
  DialogueTurnOverride,
  LessonItem,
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
    reviewRecords: {},
    notes: {},
    practiceRecords: {},
  });
  const [data, setData] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [category, setCategory] = useState<ViewCategory>({
    type: "all-lessons",
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [levelFilter, setLevelFilter] = useState<string>("ALL");
  const [sceneFilter, setSceneFilter] = useState<string>("ALL");
  const [showSettings, setShowSettings] = useState(false);
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const [practiceTarget, setPracticeTarget] = useState<{
    lesson: LessonItem;
    mode: "shadowing" | "roleplay";
  } | null>(null);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(
    null
  );
  const [activeReminder, setActiveReminder] = useState<{
    title: string;
    body: string;
  } | null>(null);
  const lastReminderCheckRef = useRef<number>(Date.now());
  const reminderContextRef = useRef<{
    dueCount: number;
    todayNewCount: number;
    dailyNewLimit: number;
  }>({ dueCount: 0, todayNewCount: 0, dailyNewLimit: 2 });

  const [today, setToday] = useState(() => getLocalDateStr());
  const [selectedForecastDate, setSelectedForecastDate] = useState<string>(() =>
    getLocalDateStr()
  );
  const intervals = getIntervals(
    settings?.reviewPreset,
    settings?.customIntervals
  );

  const normalizeLoadedSettings = (s: AppSettings): AppSettings => ({
    ...s,
    reviewPreset: normalizeReviewPreset(s.reviewPreset),
    customIntervals: normalizeCustomIntervals(s.customIntervals),
    reminderEnabled: s.reminderEnabled ?? DEFAULT_REMINDER_ENABLED,
    reminderTime: normalizeReminderTime(s.reminderTime),
  });

  useEffect(() => {
    const syncDate = () => {
      const current = getLocalDateStr();
      setToday((prev) => (prev === current ? prev : current));
      setSelectedForecastDate((prev) => (prev < current ? current : prev));
    };
    window.addEventListener("focus", syncDate);
    document.addEventListener("visibilitychange", syncDate);
    return () => {
      window.removeEventListener("focus", syncDate);
      document.removeEventListener("visibilitychange", syncDate);
    };
  }, []);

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
        const normalizedProgress: UserProgress = {
          learnedIds: p.learnedIds ?? [],
          favoriteIds: p.favoriteIds ?? [],
          lastPlayedId: p.lastPlayedId ?? null,
          reviewRecords: p.reviewRecords ?? {},
          notes: p.notes ?? {},
          practiceRecords: p.practiceRecords ?? {},
        };
        const normalizedSettings = normalizeLoadedSettings(s);
        setSettings(normalizedSettings);
        setProgress(normalizedProgress);

        if (!s.rootDir.trim()) {
          setShowSettings(true);
          return;
        }

        const scanned = await scanLibrary(s.rootDir, false);
        setData(scanned);

        const nowDate = getLocalDateStr();
        const hasDue = Object.values(normalizedProgress.reviewRecords).some((r) =>
          isReviewDue(r, nowDate)
        );
        if (hasDue) {
          setCategory({ type: "due-today" });
        }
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
    const rootChanged = settings?.rootDir !== next.rootDir;
    const saved = await updateSettings(next);
    const normalizedSaved = normalizeLoadedSettings(saved);
    lastReminderCheckRef.current = Date.now();
    setSettings(normalizedSaved);
    if (rootChanged) {
      await handleRefresh(normalizedSaved.rootDir);
    } else {
      notify(
        normalizedSaved.reminderEnabled
          ? `设置已更新（每日 ${normalizedSaved.reminderTime} 提醒）`
          : "设置已更新（每日提醒已关闭）"
      );
    }
  };

  const progressRef = useRef(progress);
  progressRef.current = progress;

  const saveProgress = async (
    updater: UserProgress | ((prev: UserProgress) => UserProgress)
  ) => {
    const next =
      typeof updater === "function" ? updater(progressRef.current) : updater;
    progressRef.current = next;
    setProgress(next);
    try {
      await updateProgress(next);
    } catch (e) {
      notify(`保存进度失败: ${String(e)}`, true);
    }
  };

  const handleRecordPractice = (
    lessonId: string,
    patch: {
      shadowingDelta?: number;
      roleplayDelta?: number;
      secsDelta?: number;
      lastRole?: string;
      customTurns?: DialogueTurnOverride[];
    }
  ) => {
    void saveProgress((prev) => {
      const prevMap = prev.practiceRecords ?? {};
      const existing = prevMap[lessonId] ?? {
        shadowingCount: 0,
        roleplayCount: 0,
        totalPracticeSecs: 0,
        lastPracticedAt: null,
        lastRole: null,
        customTurns: [],
      };
      const nextRec = {
        shadowingCount: existing.shadowingCount + (patch.shadowingDelta ?? 0),
        roleplayCount: existing.roleplayCount + (patch.roleplayDelta ?? 0),
        totalPracticeSecs: existing.totalPracticeSecs + (patch.secsDelta ?? 0),
        lastPracticedAt: today,
        lastRole: patch.lastRole ?? existing.lastRole,
        customTurns: patch.customTurns ?? existing.customTurns,
      };
      return {
        ...prev,
        practiceRecords: { ...prevMap, [lessonId]: nextRec },
      };
    });
  };

  const todayNewCount = useMemo(
    () =>
      Object.values(progress.reviewRecords).filter(
        (r) => r.firstLearnedAt === today
      ).length,
    [progress.reviewRecords, today]
  );

  const toggleLearned = (id: string) => {
    const exists = progress.learnedIds.includes(id);
    if (exists) {
      const learnedIds = progress.learnedIds.filter((x) => x !== id);
      const nextRecords = { ...progress.reviewRecords };
      delete nextRecords[id];
      saveProgress({ ...progress, learnedIds, reviewRecords: nextRecords });
      return;
    }

    const learnedIds = [...progress.learnedIds, id];
    const record = startReviewRecord(
      settings?.reviewPreset,
      today,
      settings?.customIntervals
    );
    const nextRecords = { ...progress.reviewRecords, [id]: record };
    saveProgress({ ...progress, learnedIds, reviewRecords: nextRecords });

    const firstDays = diffDays(today, record.nextReviewAt);
    const whenLabel = firstDays === 1 ? "明天" : `${firstDays} 天后`;
    const limit = settings?.dailyNewLimit ?? 2;
    if (todayNewCount + 1 > limit) {
      notify(
        `已开启 #${id} 艾宾浩斯计划（${whenLabel}首次复习）。提示：今日已新学 ${
          todayNewCount + 1
        } 课，超过建议上限 ${limit} 课，注意控制节奏哦`
      );
    } else {
      notify(
        `已标记 #${id} 已学，${whenLabel}（${record.nextReviewAt}）进入第 1 轮复习`
      );
    }
  };

  const enrollReview = (id: string) => {
    const record = startReviewRecord(
      settings?.reviewPreset,
      today,
      settings?.customIntervals
    );
    const nextRecords = { ...progress.reviewRecords, [id]: record };
    const learnedIds = progress.learnedIds.includes(id)
      ? progress.learnedIds
      : [...progress.learnedIds, id];
    saveProgress({ ...progress, learnedIds, reviewRecords: nextRecords });
    const firstDays = diffDays(today, record.nextReviewAt);
    const whenLabel = firstDays === 1 ? "明天" : `${firstDays} 天后`;
    notify(
      `#${id} 已加入艾宾浩斯计划，${whenLabel}（${record.nextReviewAt}）开始第 1 轮复习`
    );
  };

  const advanceReview = (id: string) => {
    const current = progress.reviewRecords[id];
    if (!current) return;
    const nextRec = advanceReviewRecord(
      current,
      settings?.reviewPreset,
      today,
      settings?.customIntervals
    );
    const nextRecords = { ...progress.reviewRecords, [id]: nextRec };
    saveProgress({ ...progress, reviewRecords: nextRecords });
    if (nextRec.graduated) {
      notify(`太棒了！#${id} 已完成全部 ${intervals.length} 轮复习，正式毕业`);
    } else {
      const days = diffDays(today, nextRec.nextReviewAt);
      notify(`#${id} 本轮复习完成，安排 ${days} 天后（${nextRec.nextReviewAt}）继续巩固`);
    }
  };

  const isAnkiMode = settings?.reviewPreset === "anki";

  const rateAnkiReview = (id: string, rating: AnkiRating) => {
    const current = progress.reviewRecords[id];
    if (!current) return;
    const nextRec = rateAnkiReviewRecord(current, rating, today);
    const nextRecords = { ...progress.reviewRecords, [id]: nextRec };
    saveProgress({ ...progress, reviewRecords: nextRecords });
    const days = diffDays(today, nextRec.nextReviewAt);
    const whenLabel = days === 1 ? "明天" : `${days} 天后`;
    notify(
      `#${id} 已标记「${ANKI_RATING_LABELS[rating]}」，安排 ${whenLabel}（${nextRec.nextReviewAt}）继续复习`
    );
  };

  const repeatReview = (id: string) => {
    const current = progress.reviewRecords[id];
    if (!current) return;
    const nextRec = repeatReviewRecord(current, today);
    const nextRecords = { ...progress.reviewRecords, [id]: nextRec };
    saveProgress({ ...progress, reviewRecords: nextRecords });
    notify(`#${id} 已安排明天（${nextRec.nextReviewAt}）重新听一遍巩固`);
  };

  const handleRescheduleOverdue = () => {
    const nextRecords = rescheduleOverdueRecords(progress.reviewRecords, today, 5);
    saveProgress({ ...progress, reviewRecords: nextRecords });
    notify("已将逾期积压课程平摊顺延至未来几天（每天最多 5 课）");
  };

  const toggleFavorite = (id: string) => {
    const exists = progress.favoriteIds.includes(id);
    const favoriteIds = exists
      ? progress.favoriteIds.filter((x) => x !== id)
      : [...progress.favoriteIds, id];
    saveProgress({ ...progress, favoriteIds });
  };

  const handleSaveNote = (
    id: string,
    note: string,
    options?: { silent?: boolean }
  ) => {
    const isEmpty = note.trim() === "";
    saveProgress((prev) => {
      const nextNotes = { ...prev.notes };
      if (isEmpty) {
        delete nextNotes[id];
      } else {
        nextNotes[id] = note;
      }
      return { ...prev, notes: nextNotes };
    });
    if (!options?.silent) {
      notify(isEmpty ? `已清空 #${id} 笔记` : `已保存 #${id} 笔记`);
    }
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

  const reviewStats = useMemo(() => {
    let dueCount = 0;
    let overdueCount = 0;
    let inProgressReviewCount = 0;
    let graduatedCount = 0;

    for (const rec of Object.values(progress.reviewRecords)) {
      if (rec.graduated) {
        graduatedCount += 1;
      } else {
        inProgressReviewCount += 1;
        if (rec.nextReviewAt <= today) {
          dueCount += 1;
          if (rec.nextReviewAt < today) {
            overdueCount += 1;
          }
        }
      }
    }
    return { dueCount, overdueCount, inProgressReviewCount, graduatedCount };
  }, [progress.reviewRecords, today]);

  const weekForecast = useMemo(() => {
    const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    const days = Array.from({ length: 7 }, (_, i) => {
      const dateStr = addDays(today, i);
      const dt = parseDateStr(dateStr);
      const shortDate = `${dt.getMonth() + 1}/${dt.getDate()}`;
      const weekday = weekdays[dt.getDay()];
      const label =
        i === 0 ? "今天" : i === 1 ? "明天" : i === 2 ? "后天" : weekday;
      const subLabel = `${shortDate} ${i <= 2 ? weekday : ""}`.trim();
      const count = Object.values(progress.reviewRecords).filter(
        (r) =>
          !r.graduated &&
          (i === 0 ? r.nextReviewAt <= today : r.nextReviewAt === dateStr)
      ).length;
      return { dateStr, label, subLabel, count };
    });
    return days;
  }, [progress.reviewRecords, today]);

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

  const availableScenes = useMemo(() => {
    if (!data) return [];
    const SCENE_ORDER: Record<string, number> = {
      职场与商务办公: 0,
      购物与生活服务: 1,
      餐饮与下厨: 2,
      出行与旅游住宿: 3,
      居家与房屋家务: 4,
      医疗健康与急救: 5,
      社交情感与家庭: 6,
      文娱运动与节日: 7,
      校园与自我成长: 8,
      时事财经与科普: 9,
    };
    const set = new Set<string>();
    data.lessons.forEach((l) => {
      if (l.scene) set.add(l.scene);
    });
    return Array.from(set).sort((a, b) => {
      if (a === "其他场景") return 1;
      if (b === "其他场景") return -1;
      const ra = SCENE_ORDER[a];
      const rb = SCENE_ORDER[b];
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.localeCompare(b);
    });
  }, [data]);

  const reminderEnabled = settings?.reminderEnabled ?? DEFAULT_REMINDER_ENABLED;
  const reminderTime = normalizeReminderTime(settings?.reminderTime);

  reminderContextRef.current = {
    dueCount: reviewStats.dueCount,
    todayNewCount,
    dailyNewLimit: settings?.dailyNewLimit ?? 2,
  };

  useEffect(() => {
    if (!settings || !reminderEnabled) return;

    const checkAndTrigger = () => {
      const now = new Date();
      const shouldFire = shouldTriggerReminderAt({
        enabled: true,
        timeStr: reminderTime,
        now,
        lastCheckedAtMs: lastReminderCheckRef.current,
        lastTriggered: getLastTriggeredReminder(),
      });
      lastReminderCheckRef.current = now.getTime();
      if (!shouldFire) return;

      markReminderTriggered(getLocalDateStr(now), reminderTime);
      const { dueCount, todayNewCount: newCount, dailyNewLimit } =
        reminderContextRef.current;
      const content = buildReminderContent(dueCount, newCount, dailyNewLimit);
      setActiveReminder(content);
      void sendDesktopNotification(content.title, content.body);
    };

    const delayMs = msUntilNextReminder(reminderTime) + 250;
    const timeoutId = window.setTimeout(checkAndTrigger, delayMs);
    const intervalId = window.setInterval(checkAndTrigger, 20_000);
    window.addEventListener("focus", checkAndTrigger);
    document.addEventListener("visibilitychange", checkAndTrigger);

    return () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", checkAndTrigger);
      document.removeEventListener("visibilitychange", checkAndTrigger);
    };
  }, [settings, reminderEnabled, reminderTime]);

  const activeForecastDay = useMemo(
    () =>
      weekForecast.find((d) => d.dateStr === selectedForecastDate) ??
      weekForecast[0],
    [weekForecast, selectedForecastDate]
  );
  const isViewingTodayForecast = selectedForecastDate === today;

  const notesCount = useMemo(
    () =>
      Object.values(progress.notes).filter((n) => n.trim().length > 0).length,
    [progress.notes]
  );

  const queryLower = searchQuery.trim().toLowerCase();

  const filteredLessons = useMemo(() => {
    if (!data) return [];
    const list = data.lessons.filter((lesson) => {
      if (category.type === "due-today") {
        const rec = progress.reviewRecords[lesson.id];
        if (selectedForecastDate === today) {
          if (!isReviewDue(rec, today)) return false;
        } else {
          if (!rec || rec.graduated || rec.nextReviewAt !== selectedForecastDate) {
            return false;
          }
        }
      }
      if (category.type === "favorites" && !favoriteSet.has(lesson.id)) {
        return false;
      }
      if (category.type === "notes") {
        const noteText = progress.notes[lesson.id] ?? "";
        if (noteText.trim().length === 0) return false;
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
      if (sceneFilter !== "ALL" && lesson.scene !== sceneFilter) {
        return false;
      }
      if (queryLower) {
        const matchId = lesson.id.toLowerCase().includes(queryLower);
        const matchTitle = lesson.title.toLowerCase().includes(queryLower);
        const matchScene = (lesson.scene ?? "").toLowerCase().includes(queryLower);
        const matchSec = lesson.section.toLowerCase().includes(queryLower);
        const matchFile = lesson.tracks.some((t) =>
          t.fileName.toLowerCase().includes(queryLower)
        );
        const matchNote = (progress.notes[lesson.id] ?? "")
          .toLowerCase()
          .includes(queryLower);
        return matchId || matchTitle || matchScene || matchSec || matchFile || matchNote;
      }
      return true;
    });

    if (category.type === "due-today") {
      return [...list].sort((a, b) => {
        const ra = progress.reviewRecords[a.id];
        const rb = progress.reviewRecords[b.id];
        const dateCmp = (ra?.nextReviewAt ?? "").localeCompare(
          rb?.nextReviewAt ?? ""
        );
        return dateCmp !== 0 ? dateCmp : a.lessonNum - b.lessonNum;
      });
    }

    return list;
  }, [
    data,
    category,
    levelFilter,
    sceneFilter,
    queryLower,
    learnedSet,
    favoriteSet,
    progress.reviewRecords,
    progress.notes,
    today,
    selectedForecastDate,
  ]);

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

  const viewTitle = useMemo(() => {
    switch (category.type) {
      case "due-today":
        return "今日待复习";
      case "all-lessons":
        return "全部课程";
      case "unlearned":
        return "未学课程";
      case "learned":
        return "已学课程";
      case "favorites":
        return "我的收藏";
      case "notes":
        return "我的笔记";
      case "standalone-media":
        return "合集音视频";
      case "section":
        return category.section;
    }
  }, [category]);

  const handleSelectCategory = (nextCat: ViewCategory) => {
    setCategory(nextCat);
    if (nextCat.type === "due-today") {
      setSelectedForecastDate(today);
    }
  };

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-slate-50 text-slate-900">
      <Sidebar
        data={data}
        category={category}
        onSelect={handleSelectCategory}
        learnedCount={progress.learnedIds.length}
        favoriteCount={progress.favoriteIds.length}
        notesCount={notesCount}
        dueCount={reviewStats.dueCount}
        inProgressReviewCount={reviewStats.inProgressReviewCount}
        graduatedCount={reviewStats.graduatedCount}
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
                placeholder="Search lesson #, title, filename, or notes..."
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
              category.type !== "notes" && (
                <>
                  <select
                    value={levelFilter}
                    onChange={(e) => setLevelFilter(e.target.value)}
                    aria-label="按难度过滤"
                    className="px-2.5 py-1.5 text-sm rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="ALL">全部难度</option>
                    {availableLevels.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>

                  <select
                    value={sceneFilter}
                    onChange={(e) => setSceneFilter(e.target.value)}
                    aria-label="按场景过滤"
                    className="px-2.5 py-1.5 text-sm rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="ALL">全部场景</option>
                    {availableScenes.map((scene) => (
                      <option key={scene} value={scene}>
                        {scene}
                      </option>
                    ))}
                  </select>
                </>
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
              title={
                reminderEnabled
                  ? `每日 ${reminderTime} 学习提醒已开启（点击修改）`
                  : "每日学习提醒已关闭（点击修改）"
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                reminderEnabled
                  ? "border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100/70"
                  : "border-slate-200 bg-slate-50 text-slate-400 hover:bg-slate-100"
              }`}
            >
              {reminderEnabled ? (
                <Bell className="w-3.5 h-3.5" />
              ) : (
                <BellOff className="w-3.5 h-3.5" />
              )}
              <span>{reminderEnabled ? reminderTime : "提醒关闭"}</span>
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

        {activeReminder && (
          <div className="bg-indigo-600 text-white px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-sm">
            <div className="flex items-center gap-2.5 min-w-0">
              <Bell className="w-4 h-4 shrink-0 text-amber-300" />
              <div className="text-xs sm:text-sm min-w-0">
                <span className="font-semibold mr-2">{activeReminder.title}：</span>
                <span className="text-indigo-100">{activeReminder.body}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {reviewStats.dueCount > 0 && category.type !== "due-today" && (
                <button
                  type="button"
                  onClick={() => {
                    handleSelectCategory({ type: "due-today" });
                    setActiveReminder(null);
                  }}
                  className="px-2.5 py-1 rounded-md text-xs font-medium bg-white text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                >
                  去复习 ({reviewStats.dueCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveReminder(null)}
                className="px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-500/80 text-white hover:bg-indigo-500 cursor-pointer"
              >
                知道了
              </button>
            </div>
          </div>
        )}

        {/* Content List */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
              <p className="text-sm">正在扫描媒体目录并解析标题...</p>
            </div>
          ) : !data ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-3">
              <FolderOpen className="w-10 h-10 text-indigo-500" />
              <p className="text-sm font-medium text-slate-700">
                请先选择本地 EnglishPod 学习资料目录
              </p>
              <button
                onClick={() => setShowSettings(true)}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
              >
                打开设置选择目录
              </button>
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
          ) : category.type === "notes" ? (
            <div className="space-y-3 max-w-5xl mx-auto">
              {filteredLessons.length === 0 ? (
                <div className="text-center py-16 space-y-2">
                  <NotebookPen className="w-10 h-10 text-slate-300 mx-auto" />
                  <p className="text-sm font-medium text-slate-600">
                    暂无匹配的课程笔记
                  </p>
                  <p className="text-xs text-slate-400">
                    点击任意课程卡片右上角的笔记图标即可随时记录单词、短语或心得。
                  </p>
                </div>
              ) : (
                filteredLessons.map((lesson) => {
                  const noteText = progress.notes[lesson.id] ?? "";
                  const isOpen = openNoteId === lesson.id;
                  return (
                    <div
                      key={lesson.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 hover:shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                            #{lesson.id}
                          </span>
                          <span className="text-xs font-medium text-slate-500 truncate select-text">
                            {lesson.title}
                          </span>
                        </div>
                        <div className="relative shrink-0">
                          <button
                            data-note-trigger={lesson.id}
                            onClick={() =>
                              setOpenNoteId((prev) =>
                                prev === lesson.id ? null : lesson.id
                              )
                            }
                            title="编辑笔记"
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border transition-colors cursor-pointer ${
                              isOpen
                                ? "bg-indigo-50 border-indigo-300 text-indigo-600"
                                : "bg-white border-slate-200 text-slate-500 hover:text-indigo-600 hover:border-indigo-200"
                            }`}
                          >
                            <NotebookPen className="w-3.5 h-3.5" />
                            编辑
                          </button>
                          {isOpen && (
                            <NotePopover
                              lessonId={lesson.id}
                              initialNote={noteText}
                              onClose={() => setOpenNoteId(null)}
                              onSave={handleSaveNote}
                            />
                          )}
                        </div>
                      </div>
                      <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed select-text">
                        {noteText}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="space-y-3 max-w-5xl mx-auto">
              {category.type === "due-today" && (
                <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/90 via-white to-amber-50/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <CalendarClock className="w-4 h-4 text-indigo-600" />
                        {isViewingTodayForecast ? (
                          <span>
                            今日待复习 {reviewStats.dueCount} 课
                            {reviewStats.overdueCount > 0 && (
                              <span className="text-rose-600 ml-1.5">
                                （其中 {reviewStats.overdueCount} 课已逾期）
                              </span>
                            )}
                          </span>
                        ) : (
                          <span>
                            {activeForecastDay?.label}（{activeForecastDay?.subLabel}）计划复习{" "}
                            {activeForecastDay?.count ?? 0} 课
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        已按复习阶段自动推荐「纯对话 / 词汇复习」短音轨 · 今日新学{" "}
                        {todayNewCount}/{settings?.dailyNewLimit ?? 2} 课
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!isViewingTodayForecast && (
                        <button
                          onClick={() => setSelectedForecastDate(today)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                        >
                          回到今天
                        </button>
                      )}
                      {isViewingTodayForecast && reviewStats.overdueCount > 0 && (
                        <button
                          onClick={handleRescheduleOverdue}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-amber-300 text-amber-800 hover:bg-amber-50 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                          一键顺延逾期课程
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-medium text-slate-500">
                      未来 7 天复习日程（点击日期可查看当天课程）
                    </div>
                    <div className="grid grid-cols-7 gap-2">
                      {weekForecast.map((day) => {
                        const selected = day.dateStr === selectedForecastDate;
                        return (
                          <button
                            key={day.dateStr}
                            type="button"
                            onClick={() => setSelectedForecastDate(day.dateStr)}
                            title={`${day.dateStr}：待复习 ${day.count} 课`}
                            className={`rounded-lg px-2 py-1.5 text-center border transition-colors cursor-pointer ${
                              selected
                                ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                                : "bg-white/80 text-slate-700 border-slate-200 hover:bg-indigo-50/70 hover:border-indigo-300"
                            }`}
                          >
                            <div className="text-[11px] font-medium truncate">
                              {day.label}
                            </div>
                            <div className="text-[10px] opacity-75">
                              {day.subLabel}
                            </div>
                            <div className="text-sm font-bold mt-0.5">
                              {day.count}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {filteredLessons.length === 0 ? (
                category.type === "due-today" ? (
                  <div className="text-center py-16 space-y-2">
                    <CalendarCheck2 className="w-10 h-10 text-emerald-500 mx-auto" />
                    <p className="text-sm font-medium text-slate-700">
                      {isViewingTodayForecast
                        ? "今日艾宾浩斯复习已全部清空！"
                        : `${activeForecastDay?.label}（${activeForecastDay?.subLabel}）暂无复习安排`}
                    </p>
                    <p className="text-xs text-slate-400">
                      {isViewingTodayForecast
                        ? "去「未学课程」标记新课已学，即可自动安排明天第 1 轮复习。"
                        : "点击上方「今天」或「回到今天」查看当前待复习课程。"}
                    </p>
                  </div>
                ) : (
                  <div className="text-center py-16 text-slate-400 text-sm">
                    未找到符合条件的课程
                  </div>
                )
              ) : (
                filteredLessons.map((lesson) => (
                  <LessonCard
                    key={lesson.id}
                    lesson={lesson}
                    isLearned={learnedSet.has(lesson.id)}
                    isFavorite={favoriteSet.has(lesson.id)}
                    isLastPlayed={progress.lastPlayedId === lesson.id}
                    reviewRecord={progress.reviewRecords[lesson.id]}
                    practiceRecord={progress.practiceRecords?.[lesson.id]}
                    note={progress.notes[lesson.id] ?? ""}
                    isNoteOpen={openNoteId === lesson.id}
                    totalStages={intervals.length}
                    isAnkiMode={isAnkiMode}
                    today={today}
                    onPlayTrack={handlePlay}
                    onOpenPractice={(l, mode) =>
                      setPracticeTarget({ lesson: l, mode })
                    }
                    onOpenPdf={handleOpenPdf}
                    onReveal={handleReveal}
                    onToggleLearned={toggleLearned}
                    onToggleFavorite={toggleFavorite}
                    onAdvanceReview={advanceReview}
                    onRepeatReview={repeatReview}
                    onRateAnki={rateAnkiReview}
                    onEnrollReview={enrollReview}
                    onToggleNote={(id) =>
                      setOpenNoteId((prev) => (prev === id ? null : id))
                    }
                    onCloseNote={() => setOpenNoteId(null)}
                    onSaveNote={handleSaveNote}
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
          dueCount={reviewStats.dueCount}
          todayNewCount={todayNewCount}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
        />
      )}

      {practiceTarget && (
        <PracticeStudioModal
          lesson={practiceTarget.lesson}
          initialMode={practiceTarget.mode}
          reviewRecord={progress.reviewRecords[practiceTarget.lesson.id]}
          practiceRecord={progress.practiceRecords?.[practiceTarget.lesson.id]}
          isAnkiMode={isAnkiMode}
          today={today}
          onClose={() => setPracticeTarget(null)}
          onOpenPdf={handleOpenPdf}
          onAdvanceReview={advanceReview}
          onRepeatReview={repeatReview}
          onRateAnki={rateAnkiReview}
          onRecordPractice={handleRecordPractice}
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
