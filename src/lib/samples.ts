import { SAMPLE_RATE } from "@/lib/constants";
import { encodeStereoWav } from "@/lib/wav";

export function makeGroove(options: { bpm: number; beats: number; rootHz: number; motif: number }) {
  const beatFrames = Math.round((SAMPLE_RATE * 60) / options.bpm);
  const frames = beatFrames * options.beats;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let beat = 0; beat < options.beats; beat += 1) {
    const start = beat * beatFrames;
    const kickLength = Math.min(Math.floor(SAMPLE_RATE * 0.18), frames - start);
    for (let i = 0; i < kickLength; i += 1) {
      const env = Math.exp(-i / (SAMPLE_RATE * 0.04));
      const frequency = 120 * Math.exp(-i / (SAMPLE_RATE * 0.025)) + 48;
      const sample = Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE) * env * 0.9;
      left[start + i] = (left[start + i] ?? 0) + sample;
      right[start + i] = (right[start + i] ?? 0) + sample;
    }
    const hatAt = start + Math.floor(beatFrames / 2);
    const hatLength = Math.min(Math.floor(SAMPLE_RATE * 0.035), frames - hatAt);
    for (let i = 0; i < hatLength; i += 1) {
      const env = Math.exp(-i / (SAMPLE_RATE * 0.007));
      const noise = (((i * 17 + beat * 13) % 100) / 100 - 0.5) * env * 0.16;
      left[hatAt + i] = (left[hatAt + i] ?? 0) + noise * 0.55;
      right[hatAt + i] = (right[hatAt + i] ?? 0) + noise;
    }
    if (beat % 2 === 0) {
      const bassLength = Math.min(beatFrames, frames - start);
      for (let i = 0; i < bassLength; i += 1) {
        const env = Math.exp(-i / (SAMPLE_RATE * 0.18));
        const sample = Math.sin((2 * Math.PI * options.rootHz * i) / SAMPLE_RATE) * env * 0.32;
        left[start + i] = (left[start + i] ?? 0) + sample;
        right[start + i] = (right[start + i] ?? 0) + sample;
      }
    }
    if ((beat + options.motif) % 4 === 2) {
      const note = options.rootHz * (options.motif % 2 === 0 ? 4 : 5);
      const noteLength = Math.min(Math.floor(SAMPLE_RATE * 0.22), frames - start);
      for (let i = 0; i < noteLength; i += 1) {
        const env = Math.exp(-i / (SAMPLE_RATE * 0.09));
        const sample = Math.sin((2 * Math.PI * note * i) / SAMPLE_RATE) * env * 0.16;
        left[start + i] = (left[start + i] ?? 0) + sample;
        right[start + i] = (right[start + i] ?? 0) + sample * 0.75;
      }
    }
  }
  let peak = 0;
  for (let i = 0; i < frames; i += 1) peak = Math.max(peak, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
  if (peak > 0.9) {
    const scale = 0.9 / peak;
    for (let i = 0; i < frames; i += 1) {
      left[i] = (left[i] ?? 0) * scale;
      right[i] = (right[i] ?? 0) * scale;
    }
  }
  return encodeStereoWav(left, right, SAMPLE_RATE);
}

export const PRACTICE_TRACKS = [
  { title: "Copper Kick", artist: "Remix Room", member: "Noor", bpm: 102, rootHz: 110, motif: 0 },
  { title: "Night Window", artist: "Remix Room", member: "Dev", bpm: 106, rootHz: 146, motif: 1 },
  { title: "Second Train", artist: "Remix Room", member: "Hana", bpm: 110, rootHz: 164, motif: 2 },
  { title: "Soft Lamp", artist: "Remix Room", member: "Luis", bpm: 114, rootHz: 220, motif: 3 },
] as const;
