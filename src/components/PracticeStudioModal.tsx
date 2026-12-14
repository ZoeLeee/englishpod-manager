import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Headphones,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Speaker,
  Square,
  Theater,
  Volume2,
  X,
} from "lucide-react";
import {
  formatDuration,
  loadLessonScript,
  readLocalFileBytes,
} from "../api";
import {
  alignDialogueToSrt,
  formatMaskedText,
  parsePdfDialogue,
  type MaskMode,
} from "../practice/scriptAligner";
import { AnkiRatingButtons } from "./AnkiRatingButtons";
import {
  compareSpokenWords,
  getSpeechRecognitionCtor,
  type SpeechRecognitionLike,
} from "../practice/speechCompare";
import { parseSrt } from "../practice/srtParser";
import { extractWaveformPeaks } from "../practice/vad";
import type {
  AnkiRating,
  DialogueTurn,
  DialogueTurnOverride,
  LessonItem,
  MediaTrack,
  PracticeRecord,
  ReviewRecord,
} from "../types";
import { WaveformCanvas } from "./WaveformCanvas";

type StudioMode = "shadowing" | "roleplay";
type RolePlayState = "idle" | "playing-system" | "waiting-user" | "completed";
type EchoGapPreset = "1x" | "1.25x" | "3s";
type SinkAudioElement = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

const STORAGE_AUDIO_INPUT_KEY = "englishpod_audio_input_id";
const STORAGE_AUDIO_OUTPUT_KEY = "englishpod_audio_output_id";

interface PracticeStudioModalProps {
  lesson: LessonItem;
  initialMode?: StudioMode;
  reviewRecord?: ReviewRecord;
  practiceRecord?: PracticeRecord;
  isAnkiMode?: boolean;
  today: string;
  onClose: () => void;
  onOpenPdf: (path: string) => void;
  onAdvanceReview?: (lessonId: string) => void;
  onRepeatReview?: (lessonId: string) => void;
  onRateAnki?: (lessonId: string, rating: AnkiRating) => void;
  onRecordPractice: (
    lessonId: string,
    patch: {
      shadowingDelta?: number;
      roleplayDelta?: number;
      secsDelta?: number;
      lastRole?: string;
      customTurns?: DialogueTurnOverride[];
    }
  ) => void;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  const tenths = Math.floor((Math.max(0, ms) % 1000) / 100);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${tenths}`;
}

export function PracticeStudioModal({
  lesson,
  initialMode = "shadowing",
  reviewRecord,
  practiceRecord,
  isAnkiMode = false,
  today,
  onClose,
  onOpenPdf,
  onAdvanceReview,
  onRepeatReview,
  onRateAnki,
  onRecordPractice,
}: PracticeStudioModalProps) {
  const pbTrack = useMemo(
    () => lesson.tracks.find((t) => t.kind === "pb") ?? lesson.tracks[0] ?? null,
    [lesson.tracks]
  );

  const [mode, setMode] = useState<StudioMode>(initialMode);
  const [selectedTrack, setSelectedTrack] = useState<MediaTrack | null>(pbTrack);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [durationMs, setDurationMs] = useState(0);
  const [currentMs, setCurrentMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [focusDialogue, setFocusDialogue] = useState(true);

  // Script & alignment state
  const [scriptLoading, setScriptLoading] = useState(true);
  const [turns, setTurns] = useState<DialogueTurn[]>([]);
  const [keyVocab, setKeyVocab] = useState<string[]>([]);
  const [scriptNotice, setScriptNotice] = useState<string | null>(null);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [editingSpeakers, setEditingSpeakers] = useState(false);

  // Masking & hints
  const [maskMode, setMaskMode] = useState<MaskMode>("full");
  const [peeking, setPeeking] = useState(false);

  // Shadowing controls: A-B loop & Echo Gap
  const [abLoop, setAbLoop] = useState<{ aMs: number | null; bMs: number | null }>({
    aMs: null,
    bMs: null,
  });
  const [echoGapEnabled, setEchoGapEnabled] = useState(false);
  const [echoGapPreset, setEchoGapPreset] = useState<EchoGapPreset>("1x");
  const [repeatSingleTurn, setRepeatSingleTurn] = useState(false);
  const [echoWait, setEchoWait] = useState<{
    remainingMs: number;
    totalMs: number;
    nextAction: "replay" | "next";
  } | null>(null);

  // Role-play state
  const speakers = useMemo(() => {
    const set = new Set<string>();
    turns.forEach((t) => set.add(t.speaker));
    const list = Array.from(set);
    return list.length > 0 ? list : ["A", "B"];
  }, [turns]);

  const [myRole, setMyRole] = useState<string>(
    practiceRecord?.lastRole ?? "B"
  );
  const [rpState, setRpState] = useState<RolePlayState>("idle");
  const [rpTurnIndex, setRpTurnIndex] = useState<number>(0);
  const [autoRecordUser, setAutoRecordUser] = useState(true);

  // Microphone recording & comparison playback
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTurnId, setRecordingTurnId] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [recordedMap, setRecordedMap] = useState<Record<string, string>>({});
  const [comparingTurnId, setComparingTurnId] = useState<string | null>(null);
  const [ensemblePlaying, setEnsemblePlaying] = useState(false);

  // Real-time English speech-to-text subtitles (Web Speech API)
  const speechRecognitionSupported = useMemo(
    () => Boolean(getSpeechRecognitionCtor()),
    []
  );
  const [sttEnabled, setSttEnabled] = useState<boolean>(() =>
    Boolean(getSpeechRecognitionCtor())
  );
  const [recognizedMap, setRecognizedMap] = useState<Record<string, string>>({});
  const [liveTranscript, setLiveTranscript] = useState<{
    turnId: string;
    text: string;
    isFinal: boolean;
  } | null>(null);
  const [sttNotice, setSttNotice] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const liveTranscriptRef = useRef<{
    turnId: string;
    text: string;
    isFinal: boolean;
  } | null>(null);
  liveTranscriptRef.current = liveTranscript;

  // Audio input / output devices
  const supportsOutputSelect =
    typeof HTMLMediaElement !== "undefined" &&
    "setSinkId" in HTMLMediaElement.prototype;
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_AUDIO_INPUT_KEY) || "default";
    } catch {
      return "default";
    }
  });
  const [selectedOutputId, setSelectedOutputId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_AUDIO_OUTPUT_KEY) || "default";
    } catch {
      return "default";
    }
  });
  const [deviceRefreshing, setDeviceRefreshing] = useState(false);
  const [sidebarBottomTab, setSidebarBottomTab] = useState<"devices" | "shortcuts">("devices");

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const userAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const streamDeviceIdRef = useRef<string>("default");
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTurnIdRef = useRef<string | null>(null);
  const recordedUrlsRef = useRef<Record<string, string>>({});
  const audioObjectUrlRef = useRef<string | null>(null);
  const turnListRef = useRef<HTMLDivElement | null>(null);
  const sessionStartRef = useRef<number>(Date.now());
  const shadowingCountedRef = useRef(false);

  // Keep refs synced for high-frequency timer callbacks
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const rpStateRef = useRef(rpState);
  rpStateRef.current = rpState;
  const rpTurnIndexRef = useRef(rpTurnIndex);
  rpTurnIndexRef.current = rpTurnIndex;
  const myRoleRef = useRef(myRole);
  myRoleRef.current = myRole;

  const isDueNow = Boolean(
    reviewRecord && !reviewRecord.graduated && reviewRecord.nextReviewAt <= today
  );

  // Save elapsed practice seconds on close
  useEffect(() => {
    sessionStartRef.current = Date.now();
    return () => {
      const secs = Math.round((Date.now() - sessionStartRef.current) / 1000);
      if (secs >= 5) {
        onRecordPractice(lesson.id, { secsDelta: secs });
      }
      if (audioObjectUrlRef.current) {
        URL.revokeObjectURL(audioObjectUrlRef.current);
      }
      Object.values(recordedUrlsRef.current).forEach((u) => URL.revokeObjectURL(u));
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore abort error
      }
    };
  }, [lesson.id]);

  // Ensure myRole stays valid when speakers update
  useEffect(() => {
    if (speakers.length === 0) return;
    if (!speakers.includes(myRole)) {
      setMyRole(speakers[1] ?? speakers[0]);
    }
  }, [speakers, myRole]);

  // Load SRT + PDF script once per lesson
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setScriptLoading(true);
      setScriptNotice(null);
      try {
        if (practiceRecord?.customTurns && practiceRecord.customTurns.length > 0) {
          const restored: DialogueTurn[] = practiceRecord.customTurns.map(
            (ct, i) => ({
              id: `turn-${i}`,
              speaker: ct.speaker,
              text: ct.text,
              startMs: ct.startMs,
              endMs: ct.endMs,
              confidence: "custom",
            })
          );
          if (!cancelled) {
            setTurns(restored);
            setActiveTurnId(restored[0]?.id ?? null);
          }
        }

        const payload = await loadLessonScript(
          lesson.srtPath,
          lesson.lessonPdf?.path ?? lesson.transcriptPdf?.path
        );
        if (cancelled) return;

        const cues = payload.srtText ? parseSrt(payload.srtText) : [];
        const parsedPdf = payload.pdfText
          ? parsePdfDialogue(payload.pdfText)
          : { turns: [], keyVocab: [] };

        setKeyVocab(parsedPdf.keyVocab);

        // Only overwrite turns if user has no saved custom overrides
        if (!practiceRecord?.customTurns || practiceRecord.customTurns.length === 0) {
          const aligned = alignDialogueToSrt(parsedPdf.turns, cues);
          setTurns(aligned);
          setActiveTurnId(aligned[0]?.id ?? null);

          if (!payload.srtText && parsedPdf.turns.length === 0) {
            setScriptNotice("未找到本课 .srt 字幕与可提取文本，可使用波形和手动 A-B 循环跟读。");
          } else if (!payload.srtText) {
            setScriptNotice("未匹配到本课 .srt 字幕，当前展示讲义提取剧本。");
          } else if (parsedPdf.turns.length === 0) {
            setScriptNotice(
              payload.pdfError
                ? `讲义 PDF 未能自动分角色（${payload.pdfError}），已按 .srt 自动交替标为 A/B，可点击角色名微调。`
                : "已从 .srt 自动提取对话片段，可点击角色徽标快速调整 A/B 说话人。"
            );
          }
        }
      } catch (e) {
        if (!cancelled) {
          setScriptNotice(`加载剧本失败: ${String(e)}`);
        }
      } finally {
        if (!cancelled) setScriptLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lesson.id, lesson.srtPath, lesson.lessonPdf?.path, lesson.transcriptPdf?.path]);

  // Load selected audio track bytes -> Blob URL + Waveform peaks
  useEffect(() => {
    if (!selectedTrack) return;
    let cancelled = false;
    (async () => {
      setAudioLoading(true);
      setAudioError(null);
      setIsPlaying(false);
      setEchoWait(null);
      try {
        const bytes = await readLocalFileBytes(selectedTrack.path);
        if (cancelled) return;
        const mime =
          selectedTrack.extension === "wav"
            ? "audio/wav"
            : selectedTrack.extension === "m4a"
            ? "audio/mp4"
            : "audio/mpeg";
        const blob = new Blob([bytes], { type: mime });
        const nextUrl = URL.createObjectURL(blob);
        if (audioObjectUrlRef.current) {
          URL.revokeObjectURL(audioObjectUrlRef.current);
        }
        audioObjectUrlRef.current = nextUrl;
        setAudioUrl(nextUrl);

        const wave = await extractWaveformPeaks(bytes, 240);
        if (!cancelled) {
          setPeaks(wave.peaks);
          setDurationMs(Math.round(wave.durationSec * 1000));
        }
      } catch (e) {
        if (!cancelled) {
          setAudioError(`音频加载失败: ${String(e)}`);
        }
      } finally {
        if (!cancelled) setAudioLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedTrack?.path]);

  // Apply playbackRate & pitch preservation
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
    (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
  }, [playbackRate, audioUrl]);

  // Enumerate audio input/output devices & listen to device changes
  const refreshAudioDevices = useCallback(async (requestPermission = false) => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    setDeviceRefreshing(true);
    try {
      if (requestPermission && navigator.mediaDevices.getUserMedia) {
        const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        tempStream.getTracks().forEach((t) => t.stop());
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === "audioinput");
      const outputs = devices.filter((d) => d.kind === "audiooutput");
      setAudioInputs(inputs);
      setAudioOutputs(outputs);

      setSelectedInputId((prev) =>
        prev === "default" || inputs.some((d) => d.deviceId === prev)
          ? prev
          : "default"
      );
      setSelectedOutputId((prev) =>
        prev === "default" || outputs.some((d) => d.deviceId === prev)
          ? prev
          : "default"
      );
    } catch (e) {
      if (requestPermission) {
        setMicError(`获取音频设备名称失败：${String(e)}`);
      }
    } finally {
      setDeviceRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refreshAudioDevices(false);
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const onChange = () => {
      void refreshAudioDevices(false);
    };
    md.addEventListener("devicechange", onChange);
    return () => md.removeEventListener("devicechange", onChange);
  }, [refreshAudioDevices]);

  // Apply selected audio output device (sinkId) to both lesson and user audio elements
  useEffect(() => {
    if (!supportsOutputSelect) return;
    const applySink = async (el: SinkAudioElement | null) => {
      if (!el || typeof el.setSinkId !== "function") return;
      try {
        await el.setSinkId(selectedOutputId || "default");
      } catch {
        // Ignore if device is unavailable; browser falls back to default output
      }
    };
    void applySink(audioRef.current as SinkAudioElement | null);
    void applySink(userAudioRef.current as SinkAudioElement | null);
  }, [selectedOutputId, audioUrl, supportsOutputSelect]);

  // When turns load on pb track, jump playhead to first dialogue turn for instant start
  useEffect(() => {
    if (
      selectedTrack?.kind === "pb" &&
      turns.length > 0 &&
      audioRef.current &&
      currentMs === 0
    ) {
      const startSec = turns[0].startMs / 1000;
      audioRef.current.currentTime = startSec;
      setCurrentMs(turns[0].startMs);
    }
  }, [turns.length, audioUrl, selectedTrack?.kind]);

  const stopSpeechRecognition = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore stop error
      }
    }
    const cur = liveTranscriptRef.current;
    if (cur && cur.text.trim()) {
      setRecognizedMap((prev) => ({
        ...prev,
        [cur.turnId]: cur.text.trim(),
      }));
    }
    setLiveTranscript(null);
  }, []);

  const startSpeechRecognitionForTurn = useCallback(
    (turnId: string) => {
      stopSpeechRecognition();
      if (!sttEnabled) return;
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) return;

      try {
        setSttNotice(null);
        const rec = new Ctor();
        rec.lang = "en-US";
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (ev) => {
          let finalPart = "";
          let interimPart = "";
          for (let i = 0; i < ev.results.length; i++) {
            const res = ev.results[i];
            const transcript = res[0]?.transcript ?? "";
            if (res.isFinal) {
              finalPart += (finalPart ? " " : "") + transcript.trim();
            } else {
              interimPart += (interimPart ? " " : "") + transcript.trim();
            }
          }
          const combined = [finalPart, interimPart].filter(Boolean).join(" ").trim();
          const nextState = {
            turnId,
            text: combined,
            isFinal: interimPart.length === 0 && finalPart.length > 0,
          };
          setLiveTranscript(nextState);
          if (combined) {
            setRecognizedMap((prev) => ({ ...prev, [turnId]: combined }));
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === "no-speech" || ev.error === "aborted") return;
          setSttNotice(
            `实时字幕识别不可用（${ev.error}）：WebView2 在线语音服务受限或未联网时会出现该错误，但不影响录音与合演；如需离线识别可后续接入本地 Whisper。`
          );
        };

        rec.onend = () => {
          recognitionRef.current = null;
        };

        recognitionRef.current = rec;
        setLiveTranscript({ turnId, text: "", isFinal: false });
        rec.start();
      } catch (e) {
        setSttNotice(`启动实时识别失败：${String(e)}`);
      }
    },
    [stopSpeechRecognition, sttEnabled]
  );

  const stopRecordingAsync = useCallback((): Promise<string | null> => {
    stopSpeechRecognition();
    return new Promise((resolve) => {
      const rec = mediaRecorderRef.current;
      if (!rec || rec.state === "inactive") {
        setIsRecording(false);
        setRecordingTurnId(null);
        recordingTurnIdRef.current = null;
        resolve(null);
        return;
      }

      const targetTurnId = recordingTurnIdRef.current;
      rec.onstop = () => {
        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        setIsRecording(false);
        setRecordingTurnId(null);
        recordingTurnIdRef.current = null;
        if (chunks.length > 0 && targetTurnId) {
          const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
          const url = URL.createObjectURL(blob);
          if (recordedUrlsRef.current[targetTurnId]) {
            URL.revokeObjectURL(recordedUrlsRef.current[targetTurnId]);
          }
          recordedUrlsRef.current[targetTurnId] = url;
          setRecordedMap((prev) => ({ ...prev, [targetTurnId]: url }));
          resolve(url);
        } else {
          resolve(null);
        }
      };

      try {
        rec.stop();
      } catch {
        setIsRecording(false);
        setRecordingTurnId(null);
        recordingTurnIdRef.current = null;
        resolve(null);
      }
    });
  }, []);

  const startRecordingForTurn = useCallback(
    async (turnId: string): Promise<boolean> => {
      try {
        setMicError(null);
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
          await stopRecordingAsync();
        }
        let stream = mediaStreamRef.current;
        if (
          !stream ||
          stream.getTracks().every((t) => t.readyState === "ended") ||
          streamDeviceIdRef.current !== selectedInputId
        ) {
          stream?.getTracks().forEach((t) => t.stop());
          const audioConstraint: boolean | MediaTrackConstraints =
            selectedInputId && selectedInputId !== "default"
              ? { deviceId: { exact: selectedInputId } }
              : true;
          stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraint,
          });
          mediaStreamRef.current = stream;
          streamDeviceIdRef.current = selectedInputId;
          void refreshAudioDevices(false);
        }
        const recorder = new MediaRecorder(stream);
        recordedChunksRef.current = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
        };
        mediaRecorderRef.current = recorder;
        recordingTurnIdRef.current = turnId;
        setRecordingTurnId(turnId);
        setIsRecording(true);
        recorder.start();
        if (sttEnabled) {
          startSpeechRecognitionForTurn(turnId);
        }
        return true;
      } catch (e) {
        setMicError(`无法开启麦克风：${String(e)}（仍可无录音直接跟读/对戏）`);
        setIsRecording(false);
        setRecordingTurnId(null);
        recordingTurnIdRef.current = null;
        return false;
      }
    },
    [refreshAudioDevices, selectedInputId, startSpeechRecognitionForTurn, stopRecordingAsync, sttEnabled]
  );

  const playSegmentMs = useCallback((startMs: number) => {
    const el = audioRef.current;
    if (!el) return;
    setEchoWait(null);
    el.currentTime = Math.max(0, startMs / 1000);
    setCurrentMs(startMs);
    el.play().catch(() => {});
    if (!shadowingCountedRef.current && modeRef.current === "shadowing") {
      shadowingCountedRef.current = true;
      onRecordPractice(lesson.id, { shadowingDelta: 1 });
    }
  }, [lesson.id, onRecordPractice]);

  const enterRolePlayTurn = useCallback(
    async (idx: number) => {
      const list = turnsRef.current;
      if (idx >= list.length) {
        audioRef.current?.pause();
        setRpState("completed");
        onRecordPractice(lesson.id, {
          roleplayDelta: 1,
          lastRole: myRoleRef.current,
        });
        return;
      }

      const turn = list[idx];
      setRpTurnIndex(idx);
      setActiveTurnId(turn.id);

      if (turn.speaker === myRoleRef.current) {
        audioRef.current?.pause();
        setRpState("waiting-user");
        setCurrentMs(turn.startMs);
        if (autoRecordUser) {
          await startRecordingForTurn(turn.id);
        } else if (sttEnabled) {
          startSpeechRecognitionForTurn(turn.id);
        }
      } else {
        setRpState("playing-system");
        const el = audioRef.current;
        if (el) {
          el.currentTime = Math.max(0, turn.startMs / 1000);
          setCurrentMs(turn.startMs);
          el.play().catch(() => {});
        }
      }
    },
    [autoRecordUser, lesson.id, onRecordPractice, startRecordingForTurn, startSpeechRecognitionForTurn, sttEnabled]
  );

  const finishUserRolePlayTurn = useCallback(async () => {
    if (rpStateRef.current !== "waiting-user") return;
    stopSpeechRecognition();
    if (isRecording) {
      await stopRecordingAsync();
    }
    await enterRolePlayTurn(rpTurnIndexRef.current + 1);
  }, [enterRolePlayTurn, isRecording, stopRecordingAsync, stopSpeechRecognition]);

  const startRolePlay = useCallback(
    async (fromIdx = 0) => {
      if (turns.length === 0) return;
      setEnsemblePlaying(false);
      if (pbTrack && selectedTrack?.id !== pbTrack.id) {
        setSelectedTrack(pbTrack);
        return;
      }
      setEchoWait(null);
      await enterRolePlayTurn(fromIdx);
    },
    [enterRolePlayTurn, pbTrack, selectedTrack?.id, turns.length]
  );

  const stopRolePlay = useCallback(async () => {
    audioRef.current?.pause();
    stopSpeechRecognition();
    if (isRecording) {
      await stopRecordingAsync();
    }
    setRpState("idle");
  }, [isRecording, stopRecordingAsync, stopSpeechRecognition]);

  // High-frequency playback monitor for A-B loop, Echo Gap, and Role-Play boundaries
  useEffect(() => {
    const id = window.setInterval(() => {
      const el = audioRef.current;
      if (!el) return;
      const ms = Math.round(el.currentTime * 1000);

      if (!el.paused) {
        setCurrentMs(ms);

        // Role-Play boundary check
        if (modeRef.current === "roleplay" && rpStateRef.current === "playing-system") {
          const curTurn = turnsRef.current[rpTurnIndexRef.current];
          if (curTurn && ms >= curTurn.endMs) {
            el.pause();
            void enterRolePlayTurn(rpTurnIndexRef.current + 1);
          }
          return;
        }

        // Shadowing mode: update active turn highlight
        if (selectedTrack?.kind === "pb" && turnsRef.current.length > 0) {
          const matched = turnsRef.current.find(
            (t) => ms >= t.startMs && ms <= t.endMs
          );
          if (matched && matched.id !== activeTurnId && !echoGapEnabled) {
            setActiveTurnId(matched.id);
          }
        }

        // Shadowing A-B loop check
        if (
          modeRef.current === "shadowing" &&
          abLoop.aMs !== null &&
          abLoop.bMs !== null &&
          abLoop.bMs > abLoop.aMs &&
          ms >= abLoop.bMs
        ) {
          el.currentTime = abLoop.aMs / 1000;
          setCurrentMs(abLoop.aMs);
          return;
        }

        // Shadowing Echo Gap check on active turn
        if (
          modeRef.current === "shadowing" &&
          echoGapEnabled &&
          activeTurnId &&
          !echoWait
        ) {
          const curTurn = turnsRef.current.find((t) => t.id === activeTurnId);
          if (curTurn && ms >= curTurn.endMs) {
            el.pause();
            const turnLen = Math.max(1200, curTurn.endMs - curTurn.startMs);
            const waitMs =
              echoGapPreset === "3s"
                ? 3000
                : echoGapPreset === "1.25x"
                ? Math.round(turnLen * 1.25)
                : turnLen;
            setEchoWait({
              remainingMs: waitMs,
              totalMs: waitMs,
              nextAction: repeatSingleTurn ? "replay" : "next",
            });
          }
        }
      }
    }, 45);

    return () => window.clearInterval(id);
  }, [
    abLoop.aMs,
    abLoop.bMs,
    activeTurnId,
    echoGapEnabled,
    echoGapPreset,
    echoWait,
    enterRolePlayTurn,
    repeatSingleTurn,
    selectedTrack?.kind,
  ]);

  // Echo Gap countdown timer
  const echoWaitActive = echoWait !== null;
  useEffect(() => {
    if (!echoWaitActive) return;
    const timer = window.setInterval(() => {
      setEchoWait((prev) => {
        if (!prev) return null;
        const nextRemaining = prev.remainingMs - 60;
        return { ...prev, remainingMs: Math.max(0, nextRemaining) };
      });
    }, 60);
    return () => window.clearInterval(timer);
  }, [echoWaitActive]);

  useEffect(() => {
    if (!echoWait || echoWait.remainingMs > 0) return;
    const action = echoWait.nextAction;
    setEchoWait(null);
    const curIdx = turnsRef.current.findIndex((t) => t.id === activeTurnId);
    if (curIdx >= 0) {
      if (action === "replay") {
        playSegmentMs(turnsRef.current[curIdx].startMs);
      } else if (curIdx + 1 < turnsRef.current.length) {
        const nextTurn = turnsRef.current[curIdx + 1];
        setActiveTurnId(nextTurn.id);
        playSegmentMs(nextTurn.startMs);
      }
    }
  }, [echoWait, activeTurnId, playSegmentMs]);

  // Auto-scroll active turn into view
  useEffect(() => {
    if (!activeTurnId || !turnListRef.current) return;
    const el = turnListRef.current.querySelector(
      `[data-turn-id="${activeTurnId}"]`
    ) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeTurnId]);

  const togglePlayPause = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    setEchoWait(null);
    if (el.paused) {
      el.play().catch(() => {});
      if (!shadowingCountedRef.current && modeRef.current === "shadowing") {
        shadowingCountedRef.current = true;
        onRecordPractice(lesson.id, { shadowingDelta: 1 });
      }
    } else {
      el.pause();
    }
  }, [lesson.id, onRecordPractice]);

  const seekByMs = useCallback(
    (deltaMs: number) => {
      const el = audioRef.current;
      if (!el) return;
      const next = Math.max(0, Math.min(durationMs, Math.round(el.currentTime * 1000) + deltaMs));
      el.currentTime = next / 1000;
      setCurrentMs(next);
    },
    [durationMs]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        if (modeRef.current === "roleplay" && rpStateRef.current === "waiting-user") {
          void finishUserRolePlayTurn();
        } else if (modeRef.current === "shadowing") {
          togglePlayPause();
        }
        return;
      }
      if (e.key === "h" || e.key === "H") {
        setPeeking(true);
        return;
      }
      if (modeRef.current === "shadowing") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          seekByMs(-2000);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          seekByMs(2000);
        } else if (e.key === "r" || e.key === "R") {
          const cur = turnsRef.current.find((t) => t.id === activeTurnId);
          if (cur) playSegmentMs(cur.startMs);
        } else if (e.key === "[") {
          setAbLoop((prev) => ({ ...prev, aMs: currentMs }));
        } else if (e.key === "]") {
          setAbLoop((prev) => ({ ...prev, bMs: currentMs }));
        } else if (e.key === "\\") {
          setAbLoop({ aMs: null, bMs: null });
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "h" || e.key === "H") {
        setPeeking(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    activeTurnId,
    currentMs,
    finishUserRolePlayTurn,
    onClose,
    playSegmentMs,
    seekByMs,
    togglePlayPause,
  ]);

  const handleTurnClick = (turn: DialogueTurn) => {
    setActiveTurnId(turn.id);
    if (mode === "roleplay") {
      if (rpState !== "idle") {
        const idx = turns.findIndex((t) => t.id === turn.id);
        if (idx >= 0) void enterRolePlayTurn(idx);
      }
      return;
    }
    playSegmentMs(turn.startMs);
  };

  const cycleSpeakerForTurn = (turnId: string) => {
    const palette = speakers.length >= 2 ? speakers : ["A", "B"];
    const nextTurns = turns.map((t) => {
      if (t.id !== turnId) return t;
      const idx = palette.indexOf(t.speaker);
      const nextSpeaker = palette[(idx + 1) % palette.length];
      return { ...t, speaker: nextSpeaker, confidence: "custom" as const };
    });
    setTurns(nextTurns);
    onRecordPractice(lesson.id, {
      customTurns: nextTurns.map((t) => ({
        speaker: t.speaker,
        text: t.text,
        startMs: t.startMs,
        endMs: t.endMs,
      })),
    });
  };

  // Compare original turn audio -> user's recording
  const playComparison = async (turn: DialogueTurn) => {
    const recUrl = recordedMap[turn.id];
    const el = audioRef.current;
    if (!recUrl || !el) return;

    setComparingTurnId(turn.id);
    setActiveTurnId(turn.id);
    el.currentTime = turn.startMs / 1000;
    await el.play().catch(() => {});

    await new Promise<void>((resolve) => {
      const check = window.setInterval(() => {
        if (!el || el.paused || el.currentTime * 1000 >= turn.endMs) {
          el?.pause();
          window.clearInterval(check);
          resolve();
        }
      }, 45);
    });

    const userEl = userAudioRef.current;
    if (userEl) {
      userEl.src = recUrl;
      await new Promise<void>((resolve) => {
        userEl.onended = () => resolve();
        userEl.onerror = () => resolve();
        userEl.play().catch(() => resolve());
      });
    }
    setComparingTurnId(null);
  };

  // Play full ensemble: system original turns + user recorded turns in sequence
  const ensembleStopRef = useRef(false);
  const playFullEnsemble = async () => {
    if (ensemblePlaying) {
      ensembleStopRef.current = true;
      audioRef.current?.pause();
      userAudioRef.current?.pause();
      setEnsemblePlaying(false);
      return;
    }
    const el = audioRef.current;
    const userEl = userAudioRef.current;
    if (!el || !userEl || turns.length === 0) return;

    ensembleStopRef.current = false;
    setEnsemblePlaying(true);

    for (let i = 0; i < turns.length; i++) {
      if (ensembleStopRef.current) break;
      const turn = turns[i];
      setActiveTurnId(turn.id);
      setRpTurnIndex(i);

      if (turn.speaker === myRole && recordedMap[turn.id]) {
        userEl.src = recordedMap[turn.id];
        await new Promise<void>((resolve) => {
          userEl.onended = () => resolve();
          userEl.onerror = () => resolve();
          userEl.play().catch(() => resolve());
        });
      } else {
        el.currentTime = turn.startMs / 1000;
        await el.play().catch(() => {});
        await new Promise<void>((resolve) => {
          const check = window.setInterval(() => {
            if (
              ensembleStopRef.current ||
              el.paused ||
              el.currentTime * 1000 >= turn.endMs
            ) {
              el.pause();
              window.clearInterval(check);
              resolve();
            }
          }, 45);
        });
      }
    }
    setEnsemblePlaying(false);
  };

  const viewRangeMs = useMemo(() => {
    if (
      focusDialogue &&
      selectedTrack?.kind === "pb" &&
      turns.length > 0
    ) {
      const startMs = Math.max(0, turns[0].startMs - 1500);
      const endMs = Math.min(
        durationMs || turns[turns.length - 1].endMs + 2000,
        turns[turns.length - 1].endMs + 1500
      );
      if (endMs > startMs) return { startMs, endMs };
    }
    return null;
  }, [durationMs, focusDialogue, selectedTrack?.kind, turns]);

  const recordedCount = Object.keys(recordedMap).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 md:p-6">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-3">
            <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-indigo-600 text-white">
              #{lesson.id}
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                {lesson.title}
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>{lesson.level}</span>
                {lesson.scene && <span>· {lesson.scene}</span>}
                {lesson.srtPath ? (
                  <span className="text-emerald-600 font-medium">· 已关联 SRT 字幕</span>
                ) : (
                  <span className="text-amber-600">· 无 SRT 字幕</span>
                )}
              </div>
            </div>
          </div>

          {/* Mode Switcher */}
          <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl">
            <button
              onClick={() => {
                void stopRolePlay();
                setMode("shadowing");
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === "shadowing"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              影子跟读
            </button>
            <button
              onClick={() => {
                setEchoWait(null);
                audioRef.current?.pause();
                setMode("roleplay");
                if (pbTrack && selectedTrack?.id !== pbTrack.id) {
                  setSelectedTrack(pbTrack);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === "roleplay"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Theater className="w-3.5 h-3.5" />
              情景对话 Role-Play
            </button>
          </div>

          <div className="flex items-center gap-2">
            {isDueNow && reviewRecord && (
              isAnkiMode && onRateAnki ? (
                <AnkiRatingButtons
                  reviewRecord={reviewRecord}
                  compact
                  onRate={(rating) => onRateAnki(lesson.id, rating)}
                />
              ) : (
                onRepeatReview &&
                onAdvanceReview && (
                  <>
                    <button
                      onClick={() => onRepeatReview(lesson.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
                      重听
                    </button>
                    <button
                      onClick={() => onAdvanceReview(lesson.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      记住啦
                    </button>
                  </>
                )
              )
            )}
            <button
              onClick={onClose}
              title="关闭工作台 (Esc)"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Hidden HTML Audio elements */}
        {audioUrl && (
          <audio
            ref={audioRef}
            src={audioUrl}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
          />
        )}
        <audio ref={userAudioRef} className="hidden" />

        {/* Main Split Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Left / Main Area */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 p-5 gap-4 overflow-hidden">
            {/* Track & Masking Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center flex-wrap gap-1.5">
                {lesson.tracks.map((track) => {
                  const active = selectedTrack?.id === track.id;
                  const disabled = mode === "roleplay" && track.kind !== "pb";
                  return (
                    <button
                      key={track.id}
                      disabled={disabled}
                      onClick={() => setSelectedTrack(track)}
                      title={
                        disabled
                          ? "情景对话基于 pb 主课 SRT 精确时间轴"
                          : track.fileName
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                        disabled
                          ? "opacity-40 cursor-not-allowed bg-slate-50 text-slate-400 border-slate-200"
                          : active
                          ? "bg-slate-800 text-white border-slate-800 font-medium cursor-pointer"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50 cursor-pointer"
                      }`}
                    >
                      {track.kindLabel} ({formatDuration(track.durationSecs)})
                    </button>
                  );
                })}

                {selectedTrack?.kind === "pb" && turns.length > 0 && (
                  <button
                    onClick={() => setFocusDialogue((v) => !v)}
                    className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${
                      focusDialogue
                        ? "bg-indigo-50 text-indigo-700 border-indigo-200 font-medium"
                        : "bg-white text-slate-600 border-slate-200"
                    }`}
                  >
                    {focusDialogue ? "波形聚焦：对话段" : "波形：完整主课"}
                  </button>
                )}
              </div>

              {/* 3-Tier Mask Mode Selector */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-400">文本提示：</span>
                {(
                  [
                    { id: "full", label: "全显原文" },
                    { id: "keywords", label: "关键词提示" },
                    { id: "blind", label: "全盲说" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => setMaskMode(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${
                      maskMode === opt.id
                        ? "bg-amber-50 text-amber-800 border-amber-300 font-medium"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                {maskMode !== "full" && (
                  <button
                    onMouseDown={() => setPeeking(true)}
                    onMouseUp={() => setPeeking(false)}
                    onMouseLeave={() => setPeeking(false)}
                    title="按住鼠标或键盘 H 键临时偷看原文"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border border-indigo-200 bg-indigo-50 text-indigo-700 cursor-pointer select-none"
                  >
                    {peeking ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    按住偷看 (H)
                  </button>
                )}
              </div>
            </div>

            {/* Waveform + Time Readout */}
            <div className="space-y-1.5 shrink-0">
              {audioLoading ? (
                <div className="h-20 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                  正在解码音频并生成波形...
                </div>
              ) : audioError ? (
                <div className="h-20 rounded-xl border border-rose-200 bg-rose-50 flex items-center justify-center text-xs text-rose-600 px-4">
                  {audioError}
                </div>
              ) : (
                <WaveformCanvas
                  peaks={peaks}
                  durationMs={durationMs}
                  currentMs={currentMs}
                  turns={selectedTrack?.kind === "pb" ? turns : []}
                  activeTurnId={activeTurnId}
                  abLoop={abLoop}
                  viewRangeMs={viewRangeMs}
                  onSeekMs={(ms) => {
                    if (audioRef.current) {
                      audioRef.current.currentTime = ms / 1000;
                      setCurrentMs(ms);
                    }
                  }}
                />
              )}
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                <span>当前 {formatMs(currentMs)}</span>
                {echoWait && (
                  <span className="text-amber-600 font-semibold animate-pulse">
                    跟读留白中 {(echoWait.remainingMs / 1000).toFixed(1)}s（开口复述）
                  </span>
                )}
                <span>总长 {formatMs(durationMs)}</span>
              </div>
            </div>

            {/* Mode-Specific Control Bar */}
            {mode === "shadowing" ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => seekByMs(-2000)}
                    title="后退 2 秒 (←)"
                    className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    onClick={togglePlayPause}
                    title="播放 / 暂停 (Space)"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                    {isPlaying ? "暂停" : "播放"}
                  </button>
                  <button
                    onClick={() => seekByMs(2000)}
                    title="前进 2 秒 (→)"
                    className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>

                {/* Speed Controls */}
                <div className="flex items-center gap-1">
                  {[0.6, 0.75, 0.85, 1.0, 1.15, 1.25].map((r) => (
                    <button
                      key={r}
                      onClick={() => setPlaybackRate(r)}
                      className={`px-2 py-1 rounded-md text-xs font-mono cursor-pointer ${
                        playbackRate === r
                          ? "bg-slate-800 text-white font-semibold"
                          : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {r}x
                    </button>
                  ))}
                </div>

                {/* A-B Loop & Echo Gap */}
                <div className="flex items-center flex-wrap gap-1.5">
                  <button
                    onClick={() => setAbLoop((p) => ({ ...p, aMs: currentMs }))}
                    title="设为循环起点 A ([)"
                    className={`px-2 py-1 rounded-lg text-xs border cursor-pointer ${
                      abLoop.aMs !== null
                        ? "bg-amber-100 border-amber-300 text-amber-800 font-medium"
                        : "bg-white border-slate-200 text-slate-600"
                    }`}
                  >
                    设 A
                  </button>
                  <button
                    onClick={() => setAbLoop((p) => ({ ...p, bMs: currentMs }))}
                    title="设为循环终点 B (])"
                    className={`px-2 py-1 rounded-lg text-xs border cursor-pointer ${
                      abLoop.bMs !== null
                        ? "bg-amber-100 border-amber-300 text-amber-800 font-medium"
                        : "bg-white border-slate-200 text-slate-600"
                    }`}
                  >
                    设 B
                  </button>
                  {(abLoop.aMs !== null || abLoop.bMs !== null) && (
                    <button
                      onClick={() => setAbLoop({ aMs: null, bMs: null })}
                      title="清除 A-B 循环 (\)"
                      className="px-2 py-1 rounded-lg text-xs border border-slate-200 bg-white text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      清 A-B
                    </button>
                  )}

                  <button
                    onClick={() => setEchoGapEnabled((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${
                      echoGapEnabled
                        ? "bg-emerald-600 text-white border-emerald-600 font-medium"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    留白跟读
                  </button>
                  {echoGapEnabled && (
                    <>
                      <select
                        value={echoGapPreset}
                        onChange={(e) => setEchoGapPreset(e.target.value as EchoGapPreset)}
                        className="px-2 py-1 rounded-lg text-xs border border-slate-200 bg-white text-slate-700"
                      >
                        <option value="1x">留白 1.0x 句长</option>
                        <option value="1.25x">留白 1.25x 句长</option>
                        <option value="3s">固定 3 秒</option>
                      </select>
                      <button
                        onClick={() => setRepeatSingleTurn((v) => !v)}
                        className={`px-2 py-1 rounded-lg text-xs border cursor-pointer ${
                          repeatSingleTurn
                            ? "bg-indigo-100 text-indigo-700 border-indigo-300"
                            : "bg-white text-slate-600 border-slate-200"
                        }`}
                      >
                        {repeatSingleTurn ? "单句循环" : "顺延下句"}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              /* Role-Play Control Bar */
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2.5 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      我扮演的角色：
                    </span>
                    {speakers.map((sp) => (
                      <button
                        key={sp}
                        disabled={rpState !== "idle" && rpState !== "completed"}
                        onClick={() => setMyRole(sp)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                          myRole === sp
                            ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                        } ${
                          rpState !== "idle" && rpState !== "completed"
                            ? "opacity-60 cursor-not-allowed"
                            : "cursor-pointer"
                        }`}
                      >
                        {sp}
                      </button>
                    ))}
                    <button
                      onClick={() => setAutoRecordUser((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${
                        autoRecordUser
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-white text-slate-500 border-slate-200"
                      }`}
                    >
                      {autoRecordUser ? (
                        <Mic className="w-3.5 h-3.5" />
                      ) : (
                        <MicOff className="w-3.5 h-3.5" />
                      )}
                      {autoRecordUser ? "回合自动录音" : "静音无录音"}
                    </button>
                    <button
                      disabled={!speechRecognitionSupported}
                      onClick={() => setSttEnabled((v) => !v)}
                      title={
                        speechRecognitionSupported
                          ? "开启/关闭说话实时英文识别字幕"
                          : "当前 WebView 内核不支持 Web Speech API"
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border ${
                        !speechRecognitionSupported
                          ? "bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed"
                          : sttEnabled
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 cursor-pointer"
                          : "bg-white text-slate-500 border-slate-200 cursor-pointer"
                      }`}
                    >
                      {speechRecognitionSupported
                        ? sttEnabled
                          ? "识别字幕：开"
                          : "识别字幕：关"
                        : "内核不支持在线识别"}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {rpState === "idle" || rpState === "completed" ? (
                      <>
                        <button
                          onClick={() => void startRolePlay(0)}
                          disabled={turns.length === 0 || audioLoading}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {rpState === "completed" ? "再来一遍对戏" : "开始情景对戏"}
                        </button>
                        {recordedCount > 0 && (
                          <button
                            onClick={() => void playFullEnsemble()}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                              ensemblePlaying
                                ? "bg-rose-600 text-white border-rose-600"
                                : "bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700"
                            }`}
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            {ensemblePlaying ? "停止合演回放" : "全剧合演回放"}
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        onClick={() => void stopRolePlay()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-white hover:bg-slate-900 cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        结束对戏
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Role-Play Prompt Banner */}
                {rpState === "playing-system" && turns[rpTurnIndex] && (
                  <div className="rounded-lg bg-white border border-indigo-200 px-3.5 py-2 flex items-center justify-between text-xs">
                    <span className="text-indigo-700 font-semibold">
                      对方（{turns[rpTurnIndex].speaker}）正在说话...（第 {rpTurnIndex + 1}/{turns.length} 句）
                    </span>
                    <span className="text-slate-400">聆听原声中</span>
                  </div>
                )}

                {rpState === "waiting-user" && turns[rpTurnIndex] && (
                  <div className="rounded-lg bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-amber-900 flex items-center gap-2">
                        <span>
                          轮到你（{myRole}）开口！（第 {rpTurnIndex + 1}/{turns.length} 句）
                        </span>
                        {isRecording && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] animate-pulse">
                            <Mic className="w-3 h-3" /> 录音中
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-900 font-medium">
                        {formatMaskedText(
                          turns[rpTurnIndex].text,
                          maskMode,
                          keyVocab,
                          peeking
                        )}
                      </p>
                      {sttEnabled && (
                        <div className="pt-1 text-xs flex flex-wrap items-center gap-1">
                          <span className="text-slate-500 shrink-0">你说的识别字幕：</span>
                          {liveTranscript?.turnId === turns[rpTurnIndex].id &&
                          liveTranscript.text ? (
                            compareSpokenWords(
                              turns[rpTurnIndex].text,
                              liveTranscript.text
                            ).spokenWords.map((item, wi) => (
                              <span
                                key={`${wi}-${item.word}`}
                                className={`px-1 rounded ${
                                  item.matched
                                    ? "bg-emerald-100 text-emerald-800 font-medium"
                                    : "bg-rose-100 text-rose-700"
                                }`}
                              >
                                {item.word}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400 italic">
                              {speechRecognitionSupported
                                ? "正在聆听你的英语发音..."
                                : "当前内核不支持实时识别"}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => void finishUserRolePlayTurn()}
                      className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer shrink-0"
                    >
                      说完了 → 下一句 (Space)
                    </button>
                  </div>
                )}

                {rpState === "completed" && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 flex items-center justify-between text-xs text-emerald-800">
                    <span className="font-semibold">
                      本轮情景对话完成！已为你记录本次练习（共录制 {recordedCount} 句台词）。
                    </span>
                    {recordedCount > 0 && (
                      <span className="text-emerald-700">
                        点击右上「全剧合演回放」可连播原声与你的配音。
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {(scriptNotice || micError || sttNotice) && (
              <div className="text-xs px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 shrink-0">
                {micError ?? sttNotice ?? scriptNotice}
              </div>
            )}

            {/* Dialogue Turn List */}
            <div className="flex items-center justify-between text-xs text-slate-500 shrink-0">
              <span>
                对话台词（共 {turns.length} 轮）· 点击任意一句即可从该句开始播放
              </span>
              <button
                onClick={() => setEditingSpeakers((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${
                  editingSpeakers
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200 font-medium"
                    : "bg-white text-slate-500 border-slate-200 hover:text-slate-700"
                }`}
              >
                <Edit3 className="w-3 h-3" />
                {editingSpeakers ? "完成说话人调整" : "调整说话人"}
              </button>
            </div>

            <div
              ref={turnListRef}
              className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-0"
            >
              {scriptLoading ? (
                <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
                  正在解析课程剧本与 SRT 时间戳...
                </div>
              ) : turns.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  暂无分段台词，可直接使用上方波形与 A-B 循环练习。
                </div>
              ) : (
                turns.map((turn, idx) => {
                  const isActive = turn.id === activeTurnId;
                  const isUserTurn = mode === "roleplay" && turn.speaker === myRole;
                  const recUrl = recordedMap[turn.id];
                  const isThisRecording = isRecording && recordingTurnId === turn.id;
                  const displayText = formatMaskedText(
                    turn.text,
                    maskMode,
                    keyVocab,
                    peeking
                  );

                  return (
                    <div
                      key={turn.id}
                      data-turn-id={turn.id}
                      onClick={() => handleTurnClick(turn)}
                      className={`rounded-xl border p-3 transition-all cursor-pointer flex items-start justify-between gap-3 ${
                        isActive
                          ? "border-indigo-400 bg-indigo-50/70 ring-1 ring-indigo-200"
                          : isUserTurn
                          ? "border-amber-200 bg-amber-50/30 hover:bg-amber-50/60"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-slate-400">
                            #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (editingSpeakers) {
                                cycleSpeakerForTurn(turn.id);
                              }
                            }}
                            title={editingSpeakers ? "点击切换此句说话人" : turn.speaker}
                            className={`px-2 py-0.5 rounded-md text-xs font-semibold ${
                              isUserTurn
                                ? "bg-amber-500 text-white"
                                : "bg-slate-800 text-white"
                            } ${editingSpeakers ? "ring-2 ring-indigo-400 cursor-pointer" : ""}`}
                          >
                            {turn.speaker}
                            {isUserTurn ? "（我）" : ""}
                          </button>
                          <span className="text-[11px] font-mono text-slate-400">
                            {formatMs(turn.startMs)} → {formatMs(turn.endMs)}
                          </span>
                        </div>
                        <p className="text-sm text-slate-800 leading-relaxed select-text">
                          {displayText}
                        </p>
                        {recognizedMap[turn.id] && (() => {
                          const cmp = compareSpokenWords(
                            turn.text,
                            recognizedMap[turn.id]
                          );
                          return (
                            <div className="pt-1.5 mt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-1 text-xs">
                              <span className="text-slate-400 shrink-0">
                                识别结果（匹配度 {cmp.score}%）：
                              </span>
                              {cmp.spokenWords.map((item, wi) => (
                                <span
                                  key={`${wi}-${item.word}`}
                                  className={`px-1 py-0.5 rounded ${
                                    item.matched
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : "bg-rose-50 text-rose-700 border border-rose-200"
                                  }`}
                                >
                                  {item.word}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Per-turn Recording & Comparison */}
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          onClick={() => {
                            if (isThisRecording) {
                              void stopRecordingAsync();
                            } else {
                              setActiveTurnId(turn.id);
                              void startRecordingForTurn(turn.id);
                            }
                          }}
                          title={isThisRecording ? "停止录音" : "录制这一句的跟读"}
                          className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
                            isThisRecording
                              ? "bg-rose-600 text-white border-rose-600 animate-pulse"
                              : "bg-white text-slate-500 border-slate-200 hover:text-rose-600 hover:border-rose-200"
                          }`}
                        >
                          {isThisRecording ? (
                            <Square className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Mic className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {recUrl && (
                          <button
                            onClick={() => void playComparison(turn)}
                            disabled={comparingTurnId === turn.id}
                            title="先放原声，紧接着放我的录音对比"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-medium hover:bg-emerald-100 cursor-pointer"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            {comparingTurnId === turn.id ? "对比中" : "原声对比"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Reference Sidebar: Key Vocabulary, PDF, Shortcuts */}
          <aside className="w-full lg:w-72 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50/70 p-4 flex flex-col gap-4 overflow-y-auto shrink-0">
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                本课资料与练习统计
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>影子跟读次数</span>
                  <span className="font-semibold text-slate-900">
                    {practiceRecord?.shadowingCount ?? 0} 次
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>情景对话次数</span>
                  <span className="font-semibold text-slate-900">
                    {practiceRecord?.roleplayCount ?? 0} 次
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>累计开口/跟读</span>
                  <span className="font-semibold text-slate-900">
                    {Math.round((practiceRecord?.totalPracticeSecs ?? 0) / 60)} 分钟
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                {lesson.lessonPdf && (
                  <button
                    onClick={() => onOpenPdf(lesson.lessonPdf!.path)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-rose-500" />
                    打开课程讲义 PDF
                  </button>
                )}
                {lesson.transcriptPdf && (
                  <button
                    onClick={() => onOpenPdf(lesson.transcriptPdf!.path)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-amber-500" />
                    打开主持人文本 PDF
                  </button>
                )}
              </div>
            </div>

            {keyVocab.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  核心词汇提示 ({keyVocab.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {keyVocab.map((word) => (
                    <span
                      key={word}
                      className="px-2 py-1 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700"
                    >
                      {word}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Bottom-Right Tabbed Panel: Audio Devices & Shortcuts */}
            <div className="mt-auto pt-3 border-t border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg flex-1">
                  <button
                    type="button"
                    onClick={() => setSidebarBottomTab("devices")}
                    className={`flex-1 py-1 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      sidebarBottomTab === "devices"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    音频设备
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarBottomTab("shortcuts")}
                    className={`flex-1 py-1 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      sidebarBottomTab === "shortcuts"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    快捷键
                  </button>
                </div>
                {sidebarBottomTab === "devices" && (
                  <button
                    type="button"
                    onClick={() => void refreshAudioDevices(true)}
                    disabled={deviceRefreshing}
                    title="刷新设备列表（若名称显示为默认编号，点击可授权获取完整设备名）"
                    className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] text-indigo-600 hover:bg-indigo-50 disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${deviceRefreshing ? "animate-spin" : ""}`}
                    />
                    刷新
                  </button>
                )}
              </div>

              {sidebarBottomTab === "devices" ? (
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5 text-xs">
                  <div className="space-y-1">
                    <label className="flex items-center gap-1 text-slate-600 font-medium">
                      <Mic className="w-3.5 h-3.5 text-rose-500" />
                      输入设备（麦克风）
                    </label>
                    <select
                      value={selectedInputId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedInputId(val);
                        try {
                          localStorage.setItem(STORAGE_AUDIO_INPUT_KEY, val);
                        } catch {
                          // ignore storage error
                        }
                        if (!isRecording) {
                          mediaStreamRef.current
                            ?.getTracks()
                            .forEach((t) => t.stop());
                          mediaStreamRef.current = null;
                        }
                      }}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="default">系统默认麦克风</option>
                      {audioInputs
                        .filter((d) => d.deviceId && d.deviceId !== "default")
                        .map((d, idx) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label || `麦克风设备 ${idx + 1}`}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="flex items-center gap-1 text-slate-600 font-medium">
                      <Speaker className="w-3.5 h-3.5 text-indigo-500" />
                      输出设备（耳机/扬声器）
                    </label>
                    {supportsOutputSelect ? (
                      <select
                        value={selectedOutputId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSelectedOutputId(val);
                          try {
                            localStorage.setItem(STORAGE_AUDIO_OUTPUT_KEY, val);
                          } catch {
                            // ignore storage error
                          }
                        }}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="default">系统默认输出</option>
                        {audioOutputs
                          .filter((d) => d.deviceId && d.deviceId !== "default")
                          .map((d, idx) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label || `输出设备 ${idx + 1}`}
                            </option>
                          ))}
                      </select>
                    ) : (
                      <div className="text-[11px] text-slate-400">
                        当前 WebView 内核不支持独立切换输出设备，将跟随系统默认输出。
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 text-[11px] text-slate-600">
                  <div>`Space`：播放暂停 / 完成本句对戏</div>
                  <div>`←` / `→`：后退 / 前进 2 秒</div>
                  <div>`R`：重播当前句 · `H`：按住偷看原文</div>
                  <div>`[` / `]` / `\`：设 A 点 / B 点 / 清除</div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
