import { useEffect, useRef } from "react";
import type { DialogueTurn } from "../types";

interface WaveformCanvasProps {
  peaks: number[];
  durationMs: number;
  currentMs: number;
  turns: DialogueTurn[];
  activeTurnId: string | null;
  abLoop: { aMs: number | null; bMs: number | null };
  viewRangeMs?: { startMs: number; endMs: number } | null;
  onSeekMs: (ms: number) => void;
}

export function WaveformCanvas({
  peaks,
  durationMs,
  currentMs,
  turns,
  activeTurnId,
  abLoop,
  viewRangeMs,
  onSeekMs,
}: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const rangeStart = viewRangeMs?.startMs ?? 0;
  const rangeEnd =
    viewRangeMs && viewRangeMs.endMs > rangeStart
      ? viewRangeMs.endMs
      : Math.max(durationMs, 1);
  const rangeSpan = Math.max(1, rangeEnd - rangeStart);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(200, Math.floor(rect.width));
    const height = Math.max(64, Math.floor(rect.height));

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Background
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, width, height);

    const msToX = (ms: number) => ((ms - rangeStart) / rangeSpan) * width;

    // Draw dialogue turn regions
    for (const turn of turns) {
      if (turn.endMs < rangeStart || turn.startMs > rangeEnd) continue;
      const x1 = Math.max(0, msToX(turn.startMs));
      const x2 = Math.min(width, msToX(turn.endMs));
      const isActive = turn.id === activeTurnId;
      ctx.fillStyle = isActive
        ? "rgba(79, 70, 229, 0.16)"
        : "rgba(148, 163, 184, 0.10)";
      ctx.fillRect(x1, 0, Math.max(1, x2 - x1), height);

      if (isActive) {
        ctx.fillStyle = "rgba(79, 70, 229, 0.7)";
        ctx.fillRect(x1, 0, Math.max(1, x2 - x1), 3);
      }
    }

    // Draw A-B loop selection
    if (abLoop.aMs !== null && abLoop.bMs !== null && abLoop.bMs > abLoop.aMs) {
      const ax = Math.max(0, msToX(abLoop.aMs));
      const bx = Math.min(width, msToX(abLoop.bMs));
      ctx.fillStyle = "rgba(245, 158, 11, 0.18)";
      ctx.fillRect(ax, 0, Math.max(2, bx - ax), height);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ax, 0);
      ctx.lineTo(ax, height);
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx, height);
      ctx.stroke();
    } else if (abLoop.aMs !== null) {
      const ax = msToX(abLoop.aMs);
      if (ax >= 0 && ax <= width) {
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(ax, 0);
        ctx.lineTo(ax, height);
        ctx.stroke();
      }
    }

    // Draw amplitude bars mapped to visible range
    if (peaks.length > 0 && durationMs > 0) {
      const barCount = Math.floor(width / 4);
      const midY = height / 2;
      for (let i = 0; i < barCount; i++) {
        const barMs = rangeStart + (i / barCount) * rangeSpan;
        const peakIdx = Math.min(
          peaks.length - 1,
          Math.max(0, Math.floor((barMs / durationMs) * peaks.length))
        );
        const amp = peaks[peakIdx] ?? 0.08;
        const barH = Math.max(4, amp * (height - 16));
        const x = i * 4 + 1;
        const played = barMs <= currentMs;
        ctx.fillStyle = played ? "#4f46e5" : "#cbd5e1";
        ctx.fillRect(x, midY - barH / 2, 2.2, barH);
      }
    }

    // Playhead cursor
    const cursorX = msToX(currentMs);
    if (cursorX >= 0 && cursorX <= width) {
      ctx.strokeStyle = "#e11d48";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cursorX, 0);
      ctx.lineTo(cursorX, height);
      ctx.stroke();
    }

    ctx.restore();
  }, [peaks, durationMs, currentMs, turns, activeTurnId, abLoop, rangeStart, rangeEnd, rangeSpan]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const targetMs = Math.round(rangeStart + ratio * rangeSpan);
    onSeekMs(targetMs);
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      title="点击波形任意位置跳转"
      className="w-full h-20 rounded-xl border border-slate-200 cursor-pointer block"
    />
  );
}
