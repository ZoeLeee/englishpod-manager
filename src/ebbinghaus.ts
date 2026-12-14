import type { AnkiRating, MediaTrack, ReviewPreset, ReviewRecord } from "./types";

export type BuiltinReviewPreset = "standard" | "relaxed";

export const DEFAULT_CUSTOM_INTERVALS = [1, 1, 2, 3, 8, 15];
export const MAX_CUSTOM_ROUNDS = 24;
export const MAX_INTERVAL_DAYS = 3650;

export const DEFAULT_ANKI_EASE = 2.5;
export const MIN_ANKI_EASE = 1.3;
export const MAX_ANKI_EASE = 3.0;
export const MAX_ANKI_INTERVAL = 365;

export const ANKI_RATING_LABELS: Record<AnkiRating, string> = {
  again: "重来",
  hard: "困难",
  good: "一般",
  easy: "简单",
};

export const REVIEW_PRESETS: Record<
  BuiltinReviewPreset,
  { label: string; description: string; intervals: number[] }
> = {
  standard: {
    label: "标准记忆曲线（6 轮）",
    description: "学习后第 1、2、4、7、15、30 天复习（间隔 1/1/2/3/8/15 天）",
    intervals: [1, 1, 2, 3, 8, 15],
  },
  relaxed: {
    label: "轻松浸泡模式（5 轮）",
    description: "学习后第 1、3、7、14、30 天复习（间隔 1/2/4/7/16 天）",
    intervals: [1, 2, 4, 7, 16],
  },
};

export function normalizeReviewPreset(raw: string | undefined): ReviewPreset {
  if (raw === "relaxed" || raw === "custom" || raw === "anki") return raw;
  return "standard";
}

export function normalizeCustomIntervals(raw?: number[] | null): number[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...DEFAULT_CUSTOM_INTERVALS];
  }
  const normalized = raw
    .map((n) => Math.round(Number(n)))
    .filter((n) => Number.isFinite(n))
    .map((n) => Math.max(1, Math.min(MAX_INTERVAL_DAYS, n)))
    .slice(0, MAX_CUSTOM_ROUNDS);
  return normalized.length > 0 ? normalized : [...DEFAULT_CUSTOM_INTERVALS];
}

export function getCumulativeDays(intervals: number[]): number[] {
  let sum = 0;
  return intervals.map((gap) => {
    sum += gap;
    return sum;
  });
}

export function parseCustomDaysInput(raw: string): {
  days: number[];
  intervals: number[];
  error: string | null;
} {
  const tokens = raw
    .trim()
    .split(/[,，、/\s]+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    return {
      days: [],
      intervals: [],
      error: "请至少输入 1 个复习天数，例如：1, 2, 4, 7, 15, 30, 60, 90",
    };
  }

  if (tokens.length > MAX_CUSTOM_ROUNDS) {
    return {
      days: [],
      intervals: [],
      error: `最多支持 ${MAX_CUSTOM_ROUNDS} 轮复习`,
    };
  }

  const days: number[] = [];
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) {
      return {
        days: [],
        intervals: [],
        error: "请输入正整数天数，并用逗号或空格分隔（如 1, 2, 4, 7, 15, 30, 60, 90）",
      };
    }
    const day = Number(token);
    if (day < 1 || day > MAX_INTERVAL_DAYS) {
      return {
        days: [],
        intervals: [],
        error: `天数需在 1 ~ ${MAX_INTERVAL_DAYS} 之间`,
      };
    }
    if (days.length > 0 && day <= days[days.length - 1]) {
      return {
        days: [],
        intervals: [],
        error: "请填写严格递增的复习天数（例如 1, 2, 4, 7, 15, 30, 60, 90）",
      };
    }
    days.push(day);
  }

  const intervals = days.map((day, idx) =>
    idx === 0 ? day : day - days[idx - 1]
  );
  return { days, intervals, error: null };
}

export function formatIntervalsSummary(intervals: number[]): string {
  const safe = normalizeCustomIntervals(intervals);
  const cumulative = getCumulativeDays(safe);
  return `学习后第 ${cumulative.join("、")} 天复习（间隔 ${safe.join("/")} 天）`;
}

export function getIntervals(
  preset: ReviewPreset | string | undefined,
  customIntervals?: number[] | null
): number[] {
  if (preset === "relaxed") return REVIEW_PRESETS.relaxed.intervals;
  if (preset === "custom") return normalizeCustomIntervals(customIntervals);
  if (preset === "anki") return [1, 4, 10, 25];
  return REVIEW_PRESETS.standard.intervals;
}

export function getLocalDateStr(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(dateStr: string, days: number): string {
  const dt = parseDateStr(dateStr);
  dt.setDate(dt.getDate() + days);
  return getLocalDateStr(dt);
}

export function diffDays(fromStr: string, toStr: string): number {
  const a = parseDateStr(fromStr).getTime();
  const b = parseDateStr(toStr).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function startReviewRecord(
  preset: ReviewPreset | undefined,
  today = getLocalDateStr(),
  customIntervals?: number[] | null
): ReviewRecord {
  const intervals = getIntervals(preset, customIntervals);
  const firstInterval = intervals[0];
  return {
    stage: 0,
    firstLearnedAt: today,
    lastReviewedAt: today,
    nextReviewAt: addDays(today, firstInterval),
    graduated: false,
    ...(preset === "anki"
      ? { intervalDays: firstInterval, easeFactor: DEFAULT_ANKI_EASE }
      : {}),
  };
}

export function previewAnkiIntervals(
  record: ReviewRecord
): Record<AnkiRating, number> {
  const rawPrev =
    record.intervalDays ?? diffDays(record.lastReviewedAt, record.nextReviewAt);
  const prevInterval = Math.max(1, rawPrev);
  const ease = Math.max(
    MIN_ANKI_EASE,
    Math.min(MAX_ANKI_EASE, record.easeFactor ?? DEFAULT_ANKI_EASE)
  );

  if (record.stage === 0 || prevInterval <= 1) {
    return {
      again: 1,
      hard: 2,
      good: 4,
      easy: 7,
    };
  }

  const hard = Math.min(
    MAX_ANKI_INTERVAL,
    Math.max(prevInterval + 1, Math.round(prevInterval * 1.2))
  );
  const good = Math.min(
    MAX_ANKI_INTERVAL,
    Math.max(hard + 1, Math.round(prevInterval * ease))
  );
  const easy = Math.min(
    MAX_ANKI_INTERVAL,
    Math.max(good + 1, Math.round(prevInterval * ease * 1.3))
  );

  return {
    again: 1,
    hard,
    good,
    easy,
  };
}

export function rateAnkiReviewRecord(
  record: ReviewRecord,
  rating: AnkiRating,
  today = getLocalDateStr()
): ReviewRecord {
  const previews = previewAnkiIntervals(record);
  const nextInterval = previews[rating];
  const baseEase = Math.max(
    MIN_ANKI_EASE,
    Math.min(MAX_ANKI_EASE, record.easeFactor ?? DEFAULT_ANKI_EASE)
  );

  let nextEase = baseEase;
  let nextStage = record.stage + 1;

  if (rating === "again") {
    nextEase = Math.max(MIN_ANKI_EASE, Number((baseEase - 0.2).toFixed(2)));
    nextStage = 0;
  } else if (rating === "hard") {
    nextEase = Math.max(MIN_ANKI_EASE, Number((baseEase - 0.15).toFixed(2)));
  } else if (rating === "easy") {
    nextEase = Math.min(MAX_ANKI_EASE, Number((baseEase + 0.15).toFixed(2)));
  }

  return {
    ...record,
    stage: nextStage,
    lastReviewedAt: today,
    nextReviewAt: addDays(today, nextInterval),
    graduated: false,
    intervalDays: nextInterval,
    easeFactor: nextEase,
  };
}

export function advanceReviewRecord(
  record: ReviewRecord,
  preset: ReviewPreset | undefined,
  today = getLocalDateStr(),
  customIntervals?: number[] | null
): ReviewRecord {
  const intervals = getIntervals(preset, customIntervals);
  const nextStage = record.stage + 1;
  if (nextStage >= intervals.length) {
    return {
      ...record,
      stage: intervals.length,
      lastReviewedAt: today,
      nextReviewAt: today,
      graduated: true,
    };
  }
  return {
    ...record,
    stage: nextStage,
    lastReviewedAt: today,
    nextReviewAt: addDays(today, intervals[nextStage]),
    graduated: false,
  };
}

export function repeatReviewRecord(
  record: ReviewRecord,
  today = getLocalDateStr()
): ReviewRecord {
  const nextStage = Math.max(0, record.stage - 1);
  return {
    ...record,
    stage: nextStage,
    lastReviewedAt: today,
    nextReviewAt: addDays(today, 1),
    graduated: false,
  };
}

export function isReviewDue(record: ReviewRecord | undefined, today = getLocalDateStr()): boolean {
  if (!record || record.graduated) return false;
  return record.nextReviewAt <= today;
}

/**
 * Recommends the best track for a lesson's current learning/review stage:
 * - Unlearned / graduated: main podcast ("pb")
 * - Early review stages (0..2): short dialogue ("dg") or vocabulary review ("rv")
 * - Later blind-listening stages (3+): pure dialogue ("dg")
 */
export function pickRecommendedTrack(
  tracks: MediaTrack[],
  record: ReviewRecord | undefined,
  today = getLocalDateStr()
): MediaTrack | null {
  if (tracks.length === 0) return null;
  const byKind = (k: string) => tracks.find((t) => t.kind === k);

  if (record && !record.graduated && record.nextReviewAt <= today) {
    if (record.stage <= 2) {
      return byKind("dg") ?? byKind("rv") ?? byKind("pb") ?? tracks[0];
    }
    return byKind("dg") ?? byKind("pb") ?? tracks[0];
  }

  return byKind("pb") ?? tracks[0];
}

/**
 * Evenly redistributes overdue review items across upcoming days starting tomorrow
 * (at most `perDay` items per day) to prevent backlog burnout.
 */
export function rescheduleOverdueRecords(
  records: Record<string, ReviewRecord>,
  today = getLocalDateStr(),
  perDay = 5
): Record<string, ReviewRecord> {
  const overdueIds = Object.entries(records)
    .filter(([, rec]) => !rec.graduated && rec.nextReviewAt < today)
    .sort((a, b) => a[1].nextReviewAt.localeCompare(b[1].nextReviewAt))
    .map(([id]) => id);

  if (overdueIds.length === 0) return records;

  const next = { ...records };
  overdueIds.forEach((id, idx) => {
    const offsetDays = Math.floor(idx / Math.max(1, perDay)) + 1;
    next[id] = {
      ...next[id],
      nextReviewAt: addDays(today, offsetDays),
    };
  });
  return next;
}
