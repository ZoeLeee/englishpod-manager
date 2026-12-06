import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderSearch, X } from "lucide-react";
import { REVIEW_PRESETS } from "../ebbinghaus";
import type { AppSettings, ReviewPreset } from "../types";

interface SettingsModalProps {
  settings: AppSettings;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void>;
}

export function SettingsModal({ settings, onClose, onSave }: SettingsModalProps) {
  const [rootDir, setRootDir] = useState(settings.rootDir);
  const [reviewPreset, setReviewPreset] = useState<ReviewPreset>(
    settings.reviewPreset === "relaxed" ? "relaxed" : "standard"
  );
  const [dailyNewLimit, setDailyNewLimit] = useState<number>(
    settings.dailyNewLimit ?? 2
  );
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        rootDir: rootDir.trim(),
        reviewPreset,
        dailyNewLimit: Math.max(1, Math.min(20, dailyNewLimit || 2)),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">应用设置</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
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
