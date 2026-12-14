import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Bell, BellOff, FolderSearch, Send, X } from "lucide-react";
import { REVIEW_PRESETS } from "../ebbinghaus";
import {
  buildReminderContent,
  DEFAULT_REMINDER_ENABLED,
  normalizeReminderTime,
  sendDesktopNotification,
} from "../reminder";
import type { AppSettings, ReviewPreset } from "../types";

const REMINDER_TIME_PRESETS = [
  { value: "20:00", label: "20:00" },
  { value: "21:00", label: "21:00 (默认)" },
  { value: "22:00", label: "22:00" },
];

interface SettingsModalProps {
  settings: AppSettings;
  dueCount?: number;
  todayNewCount?: number;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void>;
}

export function SettingsModal({
  settings,
  dueCount = 0,
  todayNewCount = 0,
  onClose,
  onSave,
}: SettingsModalProps) {
  const [rootDir, setRootDir] = useState(settings.rootDir);
  const [reviewPreset, setReviewPreset] = useState<ReviewPreset>(
    settings.reviewPreset === "relaxed" ? "relaxed" : "standard"
  );
  const [dailyNewLimit, setDailyNewLimit] = useState<number>(
    settings.dailyNewLimit ?? 2
  );
  const [reminderEnabled, setReminderEnabled] = useState<boolean>(
    settings.reminderEnabled ?? DEFAULT_REMINDER_ENABLED
  );
  const [reminderTime, setReminderTime] = useState<string>(
    normalizeReminderTime(settings.reminderTime)
  );
  const [testingNotification, setTestingNotification] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const pickRootDir = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      defaultPath: rootDir,
      title: "选择 EnglishPod 资源根目录",
    });
    if (typeof selected === "string") {
      setRootDir(selected);
    }
  };

  const handleTestNotification = async () => {
    setTestingNotification(true);
    setTestStatus(null);
    try {
      const normalizedLimit = Math.max(1, Math.min(20, dailyNewLimit || 2));
      const { title, body } = buildReminderContent(
        dueCount,
        todayNewCount,
        normalizedLimit
      );
      const res = await sendDesktopNotification(`${title}（测试）`, body);
      if (res.delivered) {
        setTestStatus({
          ok: true,
          text: "测试通知已发送，请留意系统桌面通知。",
        });
      } else {
        setTestStatus({
          ok: false,
          text: res.reason
            ? `发送失败：${res.reason}`
            : "未能发送桌面通知，请检查系统通知权限。",
        });
      }
    } finally {
      setTestingNotification(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        rootDir: rootDir.trim(),
        reviewPreset,
        dailyNewLimit: Math.max(1, Math.min(20, dailyNewLimit || 2)),
        reminderEnabled,
        reminderTime: normalizeReminderTime(reminderTime),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <h2 className="text-base font-semibold text-slate-900">应用设置</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5 overflow-y-auto">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">
              资源扫描根目录
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={rootDir}
                onChange={(e) => setRootDir(e.target.value)}
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="Select or enter EnglishPod library folder path"
              />
              <button
                type="button"
                onClick={pickRootDir}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FolderSearch className="w-4 h-4" />
                浏览
              </button>
            </div>
            <p className="text-xs text-slate-400">
              音视频与 PDF 均使用系统默认应用打开。
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium text-slate-700">
              艾宾浩斯复习节奏
            </label>
            <div className="grid grid-cols-1 gap-2">
              {(Object.keys(REVIEW_PRESETS) as ReviewPreset[]).map((key) => {
                const preset = REVIEW_PRESETS[key];
                const active = reviewPreset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setReviewPreset(key)}
                    className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? "border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="text-sm font-medium text-slate-900">
                      {preset.label}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {preset.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">
              每日建议新学上限（课）
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={dailyNewLimit}
              onChange={(e) => setDailyNewLimit(Number(e.target.value))}
              className="w-28 px-3 py-1.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p className="text-xs text-slate-400">
              避免一次新学过多导致后续复习任务雪崩（仅温和提示，不强制限制）。
            </p>
          </div>

          <div className="space-y-3 pt-1 border-t border-slate-100">
            <div className="flex items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                {reminderEnabled ? (
                  <Bell className="w-4 h-4 text-indigo-600" />
                ) : (
                  <BellOff className="w-4 h-4 text-slate-400" />
                )}
                <div>
                  <div className="text-sm font-medium text-slate-700">
                    每日学习通知提醒
                  </div>
                  <div className="text-xs text-slate-400">
                    按设定时间发送桌面通知与应用内提醒
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={reminderEnabled}
                aria-label="开启每日学习通知提醒"
                onClick={() => setReminderEnabled((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  reminderEnabled ? "bg-indigo-600" : "bg-slate-300"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    reminderEnabled ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div
              className={`rounded-xl border p-3.5 space-y-3 transition-opacity ${
                reminderEnabled
                  ? "border-slate-200 bg-slate-50/70"
                  : "border-slate-200/70 bg-slate-50/40 opacity-60"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label
                  htmlFor="reminder-time-input"
                  className="text-xs font-medium text-slate-700"
                >
                  提醒时间
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    id="reminder-time-input"
                    type="time"
                    value={reminderTime}
                    disabled={!reminderEnabled}
                    onChange={(e) => setReminderTime(e.target.value)}
                    className="px-2.5 py-1 text-sm rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed"
                  />
                  <div className="flex items-center gap-1">
                    {REMINDER_TIME_PRESETS.map((preset) => {
                      const active = reminderTime === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          disabled={!reminderEnabled}
                          onClick={() => setReminderTime(preset.value)}
                          className={`px-2 py-1 rounded-md text-xs border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                            active
                              ? "border-indigo-500 bg-indigo-50 text-indigo-700 font-medium"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-[11px] text-slate-400">
                  默认每晚 21:00 提醒；应用运行期间（含最小化）准时触发。
                </p>
                <button
                  type="button"
                  disabled={!reminderEnabled || testingNotification}
                  onClick={handleTestNotification}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Send className="w-3 h-3" />
                  {testingNotification ? "发送中..." : "测试通知"}
                </button>
              </div>

              {testStatus && (
                <p
                  className={`text-xs ${
                    testStatus.ok ? "text-emerald-600" : "text-rose-600"
                  }`}
                >
                  {testStatus.text}
                </p>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {saving ? "保存中..." : "保存并应用"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
