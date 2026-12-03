import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { CheckCircle2, FolderSearch, PlayCircle, X } from "lucide-react";
import { testPlayerResolution } from "../api";
import type { AppSettings } from "../types";

interface SettingsModalProps {
  settings: AppSettings;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void>;
}

export function SettingsModal({ settings, onClose, onSave }: SettingsModalProps) {
  const [rootDir, setRootDir] = useState(settings.rootDir);
  const [playerPath, setPlayerPath] = useState(settings.playerPath);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [testError, setTestError] = useState(false);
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

  const pickPlayer = async () => {
    const selected = await open({
      multiple: false,
      defaultPath: playerPath,
      filters: [{ name: "可执行文件或快捷方式", extensions: ["lnk", "exe"] }],
      title: "选择 WorkAudioBook 快捷方式或可执行文件",
    });
    if (typeof selected === "string") {
      setPlayerPath(selected);
    }
  };

  const handleTest = async () => {
    try {
      const msg = await testPlayerResolution(playerPath);
      setTestMsg(msg);
      setTestError(false);
    } catch (e) {
      setTestMsg(String(e));
      setTestError(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ rootDir: rootDir.trim(), playerPath: playerPath.trim() });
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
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
                placeholder="H:\Learn\EnglishPod"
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
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">
              WorkAudioBook 播放器路径（`.lnk` 或 `.exe`）
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={playerPath}
                onChange={(e) => setPlayerPath(e.target.value)}
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="C:\Users\lizhou\Desktop\WorkAudioBook.lnk"
              />
              <button
                type="button"
                onClick={pickPlayer}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <PlayCircle className="w-4 h-4" />
                选择
              </button>
            </div>
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={handleTest}
                className="text-xs text-indigo-600 hover:text-indigo-700 font-medium cursor-pointer"
              >
                检测快捷方式解析目标
              </button>
            </div>
            {testMsg && (
              <div
                className={`text-xs px-3 py-2 rounded-lg flex items-start gap-2 ${
                  testError
                    ? "bg-rose-50 text-rose-700 border border-rose-200"
                    : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-all">{testMsg}</span>
              </div>
            )}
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
              {saving ? "保存中..." : "保存并重新扫描"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
