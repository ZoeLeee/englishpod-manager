import { useEffect, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";

interface NotePopoverProps {
  lessonId: string;
  initialNote: string;
  onClose: () => void;
  onSave: (lessonId: string, note: string) => void;
}

export function NotePopover({
  lessonId,
  initialNote,
  onClose,
  onSave,
}: NotePopoverProps) {
  const [draft, setDraft] = useState(initialNote);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target || !rootRef.current) return;
      if (rootRef.current.contains(target)) return;
      // Ignore clicks on the trigger button itself (handled by its own onClick toggle)
      if (
        target instanceof Element &&
        target.closest(`[data-note-trigger="${lessonId}"]`)
      ) {
        return;
      }
      onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [lessonId, onClose]);

  const handleSave = (e?: React.FormEvent) => {
    e?.preventDefault();
    onSave(lessonId, draft.trim() === "" ? "" : draft);
    onClose();
  };

  const handleClear = () => {
    onSave(lessonId, "");
    onClose();
  };

  return (
    <div
      ref={rootRef}
      className="absolute right-full top-0 mr-2 z-30 w-80 rounded-xl border border-slate-200 bg-white shadow-xl p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">
          #{lessonId} 笔记
        </span>
        <button
          type="button"
          onClick={onClose}
          title="关闭"
          className="p-0.5 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <form onSubmit={handleSave} className="space-y-2">
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              handleSave();
            } else if (e.key === "Escape") {
              onClose();
            }
          }}
          rows={4}
          placeholder="Write down words, phrases, timestamps, or study notes..."
          className="w-full px-2.5 py-2 text-xs leading-relaxed rounded-lg border border-slate-300 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y select-text"
        />

        <div className="flex items-center justify-between">
          <div>
            {(initialNote.trim().length > 0 || draft.trim().length > 0) && (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                清空
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-md text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              className="px-3 py-1 rounded-md text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
            >
              保存
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
