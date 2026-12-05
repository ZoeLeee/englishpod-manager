import type { MediaTrack, ReviewPreset, ReviewRecord } from "./types";

export const REVIEW_PRESETS: Record<
  ReviewPreset,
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

export function getIntervals(preset: ReviewPreset | string | undefined): number[] {
  if (preset === "relaxed") return REVIEW_PRESETS.relaxed.intervals;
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
  today = getLocalDateStr()
): ReviewRecord {
  const intervals = getIntervals(preset);
  return {
    stage: 0,
    firstLearnedAt: today,
    lastReviewedAt: today,
    nextReviewAt: addDays(today, intervals[0]),
    graduated: false,
  };
}

export function advanceReviewRecord(
  record: ReviewRecord,
  preset: ReviewPreset | undefined,
  today = getLocalDateStr()
): ReviewRecord {
  const intervals = getIntervals(preset);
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
