import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { getLocalDateStr, parseDateStr } from "./ebbinghaus";

export const DEFAULT_REMINDER_ENABLED = true;
export const DEFAULT_REMINDER_TIME = "21:00";

const LAST_TRIGGERED_KEY = "englishpod_reminder_last_triggered";

export interface ReminderTriggerRecord {
  date: string;
  time: string;
}

export interface NotificationDeliveryResult {
  delivered: boolean;
  channel: "tauri" | "web" | "none";
  reason?: string;
}

/**
 * Validates and formats a time string into 24-hour "HH:mm" form.
 * Falls back to the default 21:00 when invalid.
 */
export function normalizeReminderTime(raw?: string | null): string {
  const trimmed = (raw ?? "").trim();
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(trimmed);
  if (!match) return DEFAULT_REMINDER_TIME;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return DEFAULT_REMINDER_TIME;
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Builds a local Date at the specified YYYY-MM-DD and HH:mm.
 */
export function parseTimeOnDate(dateStr: string, timeStr: string): Date {
  const base = parseDateStr(dateStr);
  const normalized = normalizeReminderTime(timeStr);
  const [h, m] = normalized.split(":").map(Number);
  base.setHours(h, m, 0, 0);
  return base;
}

export function buildReminderContent(
  dueCount: number,
  todayNewCount: number,
  dailyNewLimit: number
): { title: string; body: string } {
  const title = "EnglishPod 学习提醒";
  if (dueCount > 0) {
    return {
      title,
      body: `今日还有 ${dueCount} 课待艾宾浩斯复习，花几分钟巩固一下吧！`,
    };
  }
  if (todayNewCount === 0) {
    return {
      title,
      body: "今日复习已清空，来新学 1 节 EnglishPod 保持语感吧！",
    };
  }
  return {
    title,
    body: `今日已新学 ${todayNewCount}/${dailyNewLimit} 课且复习全部完成，继续保持！`,
  };
}

export function getLastTriggeredReminder(): ReminderTriggerRecord | null {
  try {
    const raw = window.localStorage.getItem(LAST_TRIGGERED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReminderTriggerRecord>;
    if (typeof parsed.date === "string" && typeof parsed.time === "string") {
      return { date: parsed.date, time: parsed.time };
    }
    return null;
  } catch {
    return null;
  }
}

export function markReminderTriggered(date: string, time: string): void {
  try {
    window.localStorage.setItem(
      LAST_TRIGGERED_KEY,
      JSON.stringify({ date, time: normalizeReminderTime(time) })
    );
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

/**
 * Returns true when the scheduled reminder time for today fell in (lastCheckedAtMs, now]
 * and has not already been triggered for the same (date, time) pair.
 */
export function shouldTriggerReminderAt(params: {
  enabled: boolean;
  timeStr: string;
  now: Date;
  lastCheckedAtMs: number;
  lastTriggered: ReminderTriggerRecord | null;
}): boolean {
  const { enabled, timeStr, now, lastCheckedAtMs, lastTriggered } = params;
  if (!enabled) return false;

  const normalizedTime = normalizeReminderTime(timeStr);
  const todayStr = getLocalDateStr(now);
  if (
    lastTriggered &&
    lastTriggered.date === todayStr &&
    lastTriggered.time === normalizedTime
  ) {
    return false;
  }

  const targetMs = parseTimeOnDate(todayStr, normalizedTime).getTime();
  return lastCheckedAtMs < targetMs && now.getTime() >= targetMs;
}

/**
 * Computes milliseconds from `now` until the next scheduled occurrence (today or tomorrow).
 */
export function msUntilNextReminder(timeStr: string, now = new Date()): number {
  const normalizedTime = normalizeReminderTime(timeStr);
  const todayStr = getLocalDateStr(now);
  const target = parseTimeOnDate(todayStr, normalizedTime);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return Math.max(1000, target.getTime() - now.getTime());
}

/**
 * Dispatches an OS-level desktop notification via Tauri, falling back to Web Notifications
 * when running outside the Tauri runtime.
 */
export async function sendDesktopNotification(
  title: string,
  body: string
): Promise<NotificationDeliveryResult> {
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const permission = await requestPermission();
      granted = permission === "granted";
    }
    if (!granted) {
      return {
        delivered: false,
        channel: "tauri",
        reason: "系统通知权限未授予",
      };
    }
    sendNotification({ title, body });
    return { delivered: true, channel: "tauri" };
  } catch {
    if (typeof window !== "undefined" && "Notification" in window) {
      try {
        let permission = Notification.permission;
        if (permission === "default") {
          permission = await Notification.requestPermission();
        }
        if (permission === "granted") {
          new Notification(title, { body });
          return { delivered: true, channel: "web" };
        }
        return {
          delivered: false,
          channel: "web",
          reason: "浏览器通知权限未授予",
        };
      } catch (err) {
        return {
          delivered: false,
          channel: "none",
          reason: String(err),
        };
      }
    }
    return {
      delivered: false,
      channel: "none",
      reason: "当前环境不支持桌面通知",
    };
  }
}
