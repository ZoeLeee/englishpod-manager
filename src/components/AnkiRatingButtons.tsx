import { ANKI_RATING_LABELS, previewAnkiIntervals } from "../ebbinghaus";
import type { AnkiRating, ReviewRecord } from "../types";

interface AnkiRatingButtonsProps {
  reviewRecord: ReviewRecord;
  compact?: boolean;
  onRate: (rating: AnkiRating) => void;
}

const ANKI_BUTTON_STYLES: Record<
  AnkiRating,
  { className: string; title: string }
> = {
  again: {
    className:
      "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100",
    title: "忘记或生疏，重置节奏并尽快复习",
  },
  hard: {
    className:
      "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
    title: "记得但较吃力，小幅延长间隔",
  },
  good: {
    className:
      "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700",
    title: "正常记住，按当前记忆系数安排下次复习",
  },
  easy: {
    className:
      "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100",
    title: "非常轻松，大幅延长下次复习间隔",
  },
};

const RATING_ORDER: AnkiRating[] = ["again", "hard", "good", "easy"];

export function AnkiRatingButtons({
  reviewRecord,
  compact = false,
  onRate,
}: AnkiRatingButtonsProps) {
  const previews = previewAnkiIntervals(reviewRecord);

  return (
    <div className="flex items-center flex-wrap gap-1.5">
      {RATING_ORDER.map((rating) => {
        const days = previews[rating];
        const style = ANKI_BUTTON_STYLES[rating];
        return (
          <button
            key={rating}
            type="button"
            onClick={() => onRate(rating)}
            title={`${style.title}（+${days} 天）`}
            className={`inline-flex items-center gap-1 rounded-lg border font-medium transition-colors cursor-pointer ${
              compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"
            } ${style.className}`}
          >
            <span>{ANKI_RATING_LABELS[rating]}</span>
            <span className="opacity-80">+{days}天</span>
          </button>
        );
      })}
    </div>
  );
}
