import { normalizeTextForMatch } from "./srtParser";

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface WordMatchItem {
  word: string;
  matched: boolean;
}

const CONTRACTION_EXPANSIONS: Array<[RegExp, string]> = [
  [/\bi'm\b/gi, "i am"],
  [/\byou're\b/gi, "you are"],
  [/\bwe're\b/gi, "we are"],
  [/\bthey're\b/gi, "they are"],
  [/\bhe's\b/gi, "he is"],
  [/\bshe's\b/gi, "she is"],
  [/\bit's\b/gi, "it is"],
  [/\bthat's\b/gi, "that is"],
  [/\bwhat's\b/gi, "what is"],
  [/\bi'll\b/gi, "i will"],
  [/\byou'll\b/gi, "you will"],
  [/\bwe'll\b/gi, "we will"],
  [/\bi've\b/gi, "i have"],
  [/\byou've\b/gi, "you have"],
  [/\bdon't\b/gi, "do not"],
  [/\bdoesn't\b/gi, "does not"],
  [/\bdidn't\b/gi, "did not"],
  [/\bcan't\b/gi, "cannot"],
  [/\bwon't\b/gi, "will not"],
  [/\bisn't\b/gi, "is not"],
  [/\baren't\b/gi, "are not"],
  [/\blet's\b/gi, "let us"],
];

function expandTextForMatch(text: string): string {
  let out = text.replace(/[’‘]/g, "'");
  for (const [re, rep] of CONTRACTION_EXPANSIONS) {
    out = out.replace(re, rep);
  }
  return normalizeTextForMatch(out);
}

/**
 * Compares recognized English words against the reference sentence
 * and computes a simple coverage score (0..100).
 */
export function compareSpokenWords(
  referenceText: string,
  recognizedText: string
): { score: number; refWords: WordMatchItem[]; spokenWords: WordMatchItem[] } {
  const refNorm = expandTextForMatch(referenceText);
  const spokenNorm = expandTextForMatch(recognizedText);

  const refRaw = referenceText.trim().split(/\s+/).filter(Boolean);
  const spokenRaw = recognizedText.trim().split(/\s+/).filter(Boolean);

  const refTokens = refNorm ? refNorm.split(" ") : [];
  const spokenTokens = spokenNorm ? spokenNorm.split(" ") : [];

  const refSet = new Set(refTokens);
  const spokenSet = new Set(spokenTokens);

  const refWords: WordMatchItem[] = refRaw.map((word) => {
    const clean = expandTextForMatch(word);
    const parts = clean ? clean.split(" ") : [];
    return {
      word,
      matched: parts.length > 0 && parts.every((p) => spokenSet.has(p)),
    };
  });

  const spokenWords: WordMatchItem[] = spokenRaw.map((word) => {
    const clean = expandTextForMatch(word);
    const parts = clean ? clean.split(" ") : [];
    return {
      word,
      matched: parts.length > 0 && parts.every((p) => refSet.has(p)),
    };
  });

  const matchedRefCount = refTokens.filter((t) => spokenSet.has(t)).length;
  const score =
    refTokens.length > 0
      ? Math.round((matchedRefCount / refTokens.length) * 100)
      : 0;

  return { score, refWords, spokenWords };
}
