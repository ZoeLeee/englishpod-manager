import type { SrtCue } from "../types";

function parseTimestampToMs(raw: string): number {
  const m = raw
    .trim()
    .match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return 0;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  const seconds = Number(m[3]);
  const millis = Number(m[4].padEnd(3, "0"));
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

export function normalizeTextForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseSrt(rawSrt: string): SrtCue[] {
  const cleaned = rawSrt.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];

  const blocks = cleaned.split(/\n\s*\n/);
  const cues: SrtCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    let timeLineIdx = 0;
    let index = cues.length + 1;

    if (/^\d+$/.test(lines[0])) {
      index = Number(lines[0]);
      timeLineIdx = 1;
    }

    if (timeLineIdx >= lines.length) continue;
    const timeLine = lines[timeLineIdx];
    const arrowParts = timeLine.split("-->");
    if (arrowParts.length !== 2) continue;

    const startMs = parseTimestampToMs(arrowParts[0]);
    const endMs = parseTimestampToMs(arrowParts[1].trim().split(/\s+/)[0] ?? "");
    const text = lines
      .slice(timeLineIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!text || endMs <= startMs) continue;
    cues.push({ index, startMs, endMs, text });
  }

  return deduplicateWhisperCues(cues);
}

/**
 * Collapses consecutive Whisper hallucination loops (e.g. the same short line
 * repeated 3+ times back-to-back within short intervals, as seen in lesson 0150).
 */
export function deduplicateWhisperCues(cues: SrtCue[]): SrtCue[] {
  if (cues.length <= 2) return cues;
  const result: SrtCue[] = [];
  let i = 0;

  while (i < cues.length) {
    const cur = cues[i];
    const norm = normalizeTextForMatch(cur.text);
    let j = i + 1;

    while (
      j < cues.length &&
      norm.length > 0 &&
      normalizeTextForMatch(cues[j].text) === norm &&
      cues[j].startMs - cues[j - 1].endMs <= 1200
    ) {
      j++;
    }

    const repeatCount = j - i;
    if (repeatCount >= 3) {
      // Keep only the first occurrence of a Whisper hallucination run
      result.push(cur);
      i = j;
    } else {
      result.push(cur);
      i += 1;
    }
  }

  return result;
}

/**
 * Finds the best cue index in a `pb` SRT where the first dialogue playthrough begins.
 */
export function findDialogueAnchorInSrt(cues: SrtCue[]): number {
  const limit = Math.min(cues.length, 45);
  for (let i = 0; i < limit; i++) {
    const t = cues[i].text.toLowerCase();
    if (
      t.includes("listen to this dialogue") ||
      t.includes("listen to the dialogue") ||
      t.includes("jump right into this dialogue") ||
      t.includes("jump into this dialogue") ||
      (t.includes("let's listen") && i >= 3)
    ) {
      // Skip a trailing wrap-up fragment like "on." if the intro sentence split across cues
      let nextIdx = i + 1;
      while (
        nextIdx < cues.length &&
        cues[nextIdx].text.trim().split(/\s+/).length <= 2 &&
        cues[nextIdx].startMs - cues[nextIdx - 1].endMs <= 200 &&
        /^(on|it|dialogue)\.?$/i.test(cues[nextIdx].text.trim())
      ) {
        nextIdx++;
      }
      return Math.min(nextIdx, cues.length - 1);
    }
  }
  return 0;
}
