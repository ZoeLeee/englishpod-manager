import type { DialogueTurn, SrtCue } from "../types";
import { findDialogueAnchorInSrt, normalizeTextForMatch } from "./srtParser";

export interface ParsedPdfLesson {
  turns: Array<{ speaker: string; text: string }>;
  keyVocab: string[];
}

function cleanPdfText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/ﬁ/g, "fi")
    .replace(/ﬂ/g, "fl")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\r\n/g, "\n")
    .replace(/Visit the Online Review[^\n]*\n?/gi, "")
    .replace(/[^\n]*Praxis Language Ltd\.?[^\n]*\n?/gi, "")
    .replace(/([A-Za-z])-\n([A-Za-z])/g, "$1$2");
}

/**
 * Extracts structured dialogue turns (with speaker labels) and key vocabulary
 * from an EnglishPod lesson PDF's extracted plain text.
 */
export function parsePdfDialogue(rawPdfText: string): ParsedPdfLesson {
  const text = cleanPdfText(rawPdfText);
  const lines = text.split("\n").map((l) => l.trim());

  const turns: Array<{ speaker: string; text: string }> = [];
  const keyVocab: string[] = [];

  let section: "before" | "dialogue" | "key_vocab" | "supp_vocab" = "before";
  const speakerRegex = /^([A-Za-z][A-Za-z0-9 .'-]{0,20}):\s*(.+)$/;

  for (const line of lines) {
    if (!line) continue;

    if (/^Key Vocabulary$/i.test(line)) {
      section = "key_vocab";
      continue;
    }
    if (/^Supplementary Vocabulary$/i.test(line) || /^Further Vocabulary$/i.test(line)) {
      section = "supp_vocab";
      continue;
    }

    if (section === "key_vocab") {
      // Lines like "still working on Phrase not yet completed..."
      const vocabMatch = line.match(
        /^([A-Za-z][A-Za-z0-9\s'/-]{1,36}?)\s+(?:Noun|Verb|Adjective|Adverb|Phrase|Preposition|Conjunction|Pronoun|Interjection|Idiom)\b/i
      );
      if (vocabMatch) {
        keyVocab.push(vocabMatch[1].trim());
      }
      continue;
    }

    if (section === "supp_vocab") {
      continue;
    }

    const spMatch = line.match(speakerRegex);
    if (spMatch) {
      const speaker = spMatch[1].trim();
      const utterance = spMatch[2].trim();
      // Ignore header metadata like "Elementary - Difficult Customer (B0001)"
      if (speaker.length <= 20 && utterance.length > 0) {
        section = "dialogue";
        turns.push({ speaker, text: utterance });
        continue;
      }
    }

    if (section === "dialogue" && turns.length > 0) {
      // Continuation line of the previous speaker turn
      const prev = turns[turns.length - 1];
      prev.text = `${prev.text} ${line}`.replace(/\s+/g, " ").trim();
    }
  }

  return { turns, keyVocab };
}

function tokenizeWords(text: string): string[] {
  const norm = normalizeTextForMatch(text);
  return norm ? norm.split(" ") : [];
}

function wordDiceScore(aWords: string[], bWords: string[]): number {
  if (aWords.length === 0 || bWords.length === 0) return 0;
  const bCounts = new Map<string, number>();
  for (const w of bWords) {
    bCounts.set(w, (bCounts.get(w) ?? 0) + 1);
  }
  let overlap = 0;
  for (const w of aWords) {
    const c = bCounts.get(w) ?? 0;
    if (c > 0) {
      overlap += 1;
      bCounts.set(w, c - 1);
    }
  }
  return (2 * overlap) / (aWords.length + bWords.length);
}

function findBestStartCueIndex(
  firstTurnText: string,
  cues: SrtCue[],
  anchorIdx: number
): number {
  const turnWords = tokenizeWords(firstTurnText);
  if (turnWords.length === 0 || cues.length === 0) return anchorIdx;

  // Search near anchor first, or first 40% of the podcast if no anchor phrase matched
  const searchStart = anchorIdx > 0 ? Math.max(0, anchorIdx - 4) : 0;
  const searchEnd =
    anchorIdx > 0
      ? Math.min(cues.length - 1, anchorIdx + 20)
      : Math.min(cues.length - 1, Math.floor(cues.length * 0.45));

  let bestIdx = anchorIdx;
  let bestScore = -1;

  for (let i = searchStart; i <= searchEnd; i++) {
    // Compare 1..6 cues starting at i against firstTurnText
    for (let k = 1; k <= 6 && i + k - 1 < cues.length; k++) {
      const sliceText = cues
        .slice(i, i + k)
        .map((c) => c.text)
        .join(" ");
      const score = wordDiceScore(turnWords, tokenizeWords(sliceText));
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }

  return bestScore >= 0.3 ? bestIdx : anchorIdx;
}

/**
 * Aligns structured PDF dialogue turns to `pb` SRT timestamps.
 * Falls back cleanly to SRT-only dialogue extraction when PDF text is unavailable.
 */
export function alignDialogueToSrt(
  pdfTurns: Array<{ speaker: string; text: string }>,
  srtCues: SrtCue[]
): DialogueTurn[] {
  if (srtCues.length === 0 && pdfTurns.length === 0) return [];

  if (srtCues.length === 0) {
    // No SRT: create synthetic 4s turns so user can still read/practice the script
    return pdfTurns.map((t, idx) => ({
      id: `turn-${idx}`,
      speaker: t.speaker,
      text: t.text,
      startMs: idx * 4000,
      endMs: (idx + 1) * 4000,
      confidence: "pdf-aligned",
    }));
  }

  const anchorIdx = findDialogueAnchorInSrt(srtCues);

  if (pdfTurns.length === 0) {
    return buildSrtOnlyDialogue(srtCues, anchorIdx);
  }

  let cursor = findBestStartCueIndex(pdfTurns[0].text, srtCues, anchorIdx);
  const aligned: DialogueTurn[] = [];

  for (let tIdx = 0; tIdx < pdfTurns.length; tIdx++) {
    const turn = pdfTurns[tIdx];
    const turnWords = tokenizeWords(turn.text);
    const nextTurnWords =
      tIdx + 1 < pdfTurns.length ? tokenizeWords(pdfTurns[tIdx + 1].text) : [];

    if (cursor >= srtCues.length) {
      const lastEnd = aligned[aligned.length - 1]?.endMs ?? 0;
      aligned.push({
        id: `turn-${tIdx}`,
        speaker: turn.speaker,
        text: turn.text,
        startMs: lastEnd,
        endMs: lastEnd + 3000,
        confidence: "pdf-aligned",
      });
      continue;
    }

    // Look ahead up to 3 cues in case a Whisper artifact/filler cue sits between turns
    let bestStart = cursor;
    let bestEnd = cursor;
    let bestScore = -1;

    for (let offset = 0; offset <= 3 && cursor + offset < srtCues.length; offset++) {
      const start = cursor + offset;
      for (let len = 1; len <= 6 && start + len - 1 < srtCues.length; len++) {
        const end = start + len - 1;
        const candidateText = srtCues
          .slice(start, end + 1)
          .map((c) => c.text)
          .join(" ");
        const score = wordDiceScore(turnWords, tokenizeWords(candidateText));

        // Penalize skipping cues unless score improves meaningfully
        const adjusted = score - offset * 0.08;
        if (adjusted > bestScore) {
          bestScore = adjusted;
          bestStart = start;
          bestEnd = end;
        }
      }
    }

    // Prevent absorbing a cue at bestEnd if it strongly belongs to the next turn
    while (bestEnd > bestStart && nextTurnWords.length > 0) {
      const tailWords = tokenizeWords(srtCues[bestEnd].text);
      const tailMatchCur = wordDiceScore(tailWords, turnWords);
      const tailMatchNext = wordDiceScore(tailWords, nextTurnWords);
      if (tailMatchNext > tailMatchCur + 0.15 && tailMatchNext >= 0.4) {
        bestEnd -= 1;
      } else {
        break;
      }
    }

    const startMs = srtCues[bestStart].startMs;
    const endMs = srtCues[bestEnd].endMs;

    aligned.push({
      id: `turn-${tIdx}`,
      speaker: turn.speaker,
      text: turn.text,
      startMs,
      endMs: Math.max(startMs + 500, endMs),
      confidence: "pdf-aligned",
    });

    cursor = bestEnd + 1;
  }

  return aligned;
}

function buildSrtOnlyDialogue(cues: SrtCue[], anchorIdx: number): DialogueTurn[] {
  const result: DialogueTurn[] = [];
  const startTime = cues[anchorIdx]?.startMs ?? 0;

  for (let i = anchorIdx; i < cues.length && result.length < 36; i++) {
    const cue = cues[i];
    const lower = cue.text.toLowerCase();
    // Stop when hosts return to discuss the dialogue
    if (
      i > anchorIdx + 3 &&
      (lower.includes("language takeaway") ||
        lower.includes("vocabulary preview") ||
        lower.includes("fluency builder") ||
        lower.includes("we're back") ||
        lower.includes("we are back") ||
        lower.includes("what a ") ||
        lower.includes("let's take a look"))
    ) {
      break;
    }
    if (cue.startMs - startTime > 125_000) {
      break;
    }
    result.push({
      id: `turn-${result.length}`,
      speaker: result.length % 2 === 0 ? "A" : "B",
      text: cue.text,
      startMs: cue.startMs,
      endMs: cue.endMs,
      confidence: "srt-only",
    });
  }

  return result;
}

export type MaskMode = "full" | "keywords" | "blind";

const STOP_WORDS = new Set([
  "i",
  "you",
  "he",
  "she",
  "we",
  "they",
  "it",
  "me",
  "him",
  "her",
  "us",
  "them",
  "my",
  "your",
  "his",
  "our",
  "their",
  "a",
  "an",
  "the",
  "is",
  "am",
  "are",
  "was",
  "were",
  "be",
  "been",
  "do",
  "does",
  "did",
  "to",
  "of",
  "in",
  "on",
  "at",
  "for",
  "with",
  "and",
  "or",
  "but",
  "so",
  "not",
  "no",
  "yes",
  "oh",
  "hi",
  "hello",
  "sir",
  "ill",
  "im",
  "youre",
  "whats",
  "thats",
  "dont",
  "cant",
]);

/**
 * Formats dialogue text according to the user's chosen hint/masking level:
 * - "full": full original text
 * - "keywords": keeps short glue words & key vocabulary cues; masks other words with first-letter hints
 * - "blind": masks all words (revealed on hold/peek)
 */
export function formatMaskedText(
  text: string,
  mode: MaskMode,
  keyVocab: string[] = [],
  peeking = false
): string {
  if (mode === "full" || peeking) return text;
  if (mode === "blind") {
    return text.replace(/[A-Za-z0-9]/g, "•");
  }

  const vocabTokens = new Set<string>();
  for (const phrase of keyVocab) {
    for (const w of normalizeTextForMatch(phrase).split(" ")) {
      if (w.length > 2) vocabTokens.add(w);
    }
  }

  return text
    .split(/(\s+)/)
    .map((token) => {
      if (/^\s+$/.test(token)) return token;
      const clean = normalizeTextForMatch(token);
      if (!clean) return token;
      if (STOP_WORDS.has(clean) || vocabTokens.has(clean)) {
        return token;
      }
      // Keep first letter and punctuation, mask remaining letters
      let seenAlpha = false;
      return token.replace(/[A-Za-z]/g, (ch) => {
        if (!seenAlpha) {
          seenAlpha = true;
          return ch;
        }
        return "_";
      });
    })
    .join("");
}
