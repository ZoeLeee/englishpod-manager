export interface WaveformAnalysis {
  durationSec: number;
  peaks: number[];
}

/**
 * Decodes an audio ArrayBuffer and downsamples it into normalized amplitude peaks
 * for lightweight Canvas waveform rendering.
 */
export async function extractWaveformPeaks(
  audioBytes: ArrayBuffer,
  bucketCount = 220
): Promise<WaveformAnalysis> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    // decodeAudioData detaches the passed ArrayBuffer, so pass a copy
    const decoded = await ctx.decodeAudioData(audioBytes.slice(0));
    const channel = decoded.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / bucketCount));
    const peaks: number[] = new Array(bucketCount).fill(0);

    let maxPeak = 0.001;
    for (let b = 0; b < bucketCount; b++) {
      const start = b * step;
      const end = Math.min(channel.length, start + step);
      let peak = 0;
      for (let i = start; i < end; i += 4) {
        const abs = Math.abs(channel[i]);
        if (abs > peak) peak = abs;
      }
      peaks[b] = peak;
      if (peak > maxPeak) maxPeak = peak;
    }

    return {
      durationSec: decoded.duration,
      peaks: peaks.map((p) => Math.min(1, p / maxPeak)),
    };
  } finally {
    await ctx.close();
  }
}
