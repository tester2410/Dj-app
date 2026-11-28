import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { DECODE_SECONDS, HOOK_SECONDS, SAMPLE_RATE } from "@/lib/constants";
import { runFfmpeg } from "@/lib/ffmpeg";
import { loadWav, openWav, readInterleaved, WavWriter } from "@/lib/wav";

export class BlendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlendError";
  }
}

export type TrackInput = {
  path: string;
  title: string;
  artist: string;
  member: string;
};

export type TransitionReport = {
  from: string;
  to: string;
  seconds: number;
  locked: boolean;
  detail: string;
};

export type BlendReport = {
  targetBpm: number | null;
  durationSec: number;
  order: { title: string; artist: string; member: string; bpm: number | null }[];
  transitions: TransitionReport[];
};

type Prepared = TrackInput & {
  hookPath: string;
  bpm: number | null;
  stretched: boolean;
};

type Loaded = Prepared & {
  samples: Float32Array;
  frames: number;
};

export function joinGains(frameCount: number) {
  const outHigh = new Float32Array(frameCount);
  const inHigh = new Float32Array(frameCount);
  const outLow = new Float32Array(frameCount);
  const inLow = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i += 1) {
    const t = frameCount === 1 ? 1 : i / (frameCount - 1);
    outHigh[i] = Math.cos((t * Math.PI) / 2);
    inHigh[i] = Math.sin((t * Math.PI) / 2);
    outLow[i] = t <= 0.4 ? 1 : t >= 0.75 ? 0 : 1 - (t - 0.4) / 0.35;
    inLow[i] = t <= 0.35 ? 0 : t >= 0.7 ? 1 : (t - 0.35) / 0.35;
  }
  return { outHigh, inHigh, outLow, inLow };
}

export function overlapFrameCount(framesA: number, framesB: number, sampleRate: number, bpm: number | null) {
  const tempo = bpm && bpm >= 70 && bpm <= 180 ? bpm : 120;
  const beat = Math.max(1, Math.round((sampleRate * 60) / tempo));
  const cap = Math.floor(Math.min(framesA, framesB) * 0.42);
  const fit = Math.floor(cap / beat);
  if (fit < 2) return Math.max(0, Math.min(cap, beat));
  return Math.min(16, fit) * beat;
}

export function bpmFromEnvelope(envelope: Float32Array, envelopeRate: number) {
  if (envelope.length < 8 || envelopeRate <= 0) return null;
  const minLag = Math.max(1, Math.floor((envelopeRate * 60) / 175));
  const maxLag = Math.min(envelope.length - 1, Math.floor((envelopeRate * 60) / 75));
  let bestLag = 0;
  let best = 0;
  const step = envelope.length > 5000 ? 2 : 1;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    for (let i = 0; i + lag < envelope.length; i += step) sum += (envelope[i] ?? 0) * (envelope[i + lag] ?? 0);
    if (sum > best) {
      best = sum;
      bestLag = lag;
    }
  }
  if (bestLag === 0 || best <= 0) return null;
  const longer = bestLag * 2;
  if (longer <= maxLag) {
    let sum = 0;
    for (let i = 0; i + longer < envelope.length; i += step) sum += (envelope[i] ?? 0) * (envelope[i + longer] ?? 0);
    if (sum > best * 0.82) bestLag = longer;
  }
  const bpm = (60 * envelopeRate) / bestLag;
  if (bpm < 70 || bpm > 180) return null;
  return Math.round(bpm * 10) / 10;
}

export function bestDelay(reference: Float32Array, incoming: Float32Array, maxShift: number, step = 1) {
  let best = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let shift = -maxShift; shift <= maxShift; shift += Math.max(1, step)) {
    let score = 0;
    let count = 0;
    const stride = reference.length > 20000 ? 4 : 1;
    for (let i = 0; i < reference.length; i += stride) {
      const j = i - shift;
      if (j < 0 || j >= incoming.length) continue;
      score += (reference[i] ?? 0) * (incoming[j] ?? 0);
      count += 1;
    }
    if (count > 0 && score > bestScore) {
      bestScore = score;
      best = shift;
    }
  }
  return best;
}

export function orderForBlend<T extends { member: string; bpm: number | null }>(songs: T[]): T[] {
  if (songs.length <= 1) return [...songs];
  const known = songs.map((song) => song.bpm).filter((bpm): bpm is number => bpm != null);
  const middle = known.length ? [...known].sort((a, b) => a - b)[Math.floor(known.length / 2)] ?? 120 : 120;
  const remaining = [...songs].sort(
    (a, b) => Math.abs((a.bpm ?? middle) - middle) - Math.abs((b.bpm ?? middle) - middle),
  );
  const sequence: T[] = [];
  const first = remaining.shift();
  if (!first) return sequence;
  sequence.push(first);
  let current = first;
  while (remaining.length) {
    const others = remaining.filter((song) => song.member !== current.member);
    const pool = others.length ? others : remaining;
    const anchor = current.bpm ?? middle;
    const close = pool.filter((song) => Math.abs((song.bpm ?? anchor) - anchor) <= 12);
    const pickFrom = close.length ? close : pool;
    pickFrom.sort((a, b) => Math.abs((a.bpm ?? anchor) - anchor) - Math.abs((b.bpm ?? anchor) - anchor));
    const next = pickFrom[0];
    if (!next) break;
    remaining.splice(remaining.indexOf(next), 1);
    sequence.push(next);
    current = next;
  }
  return sequence;
}

function average(values: number[]) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function stretchRatio(bpm: number | null, target: number | null) {
  if (!bpm || !target) return null;
  const ratio = target / bpm;
  if (ratio < 0.93 || ratio > 1.085) return null;
  if (Math.abs(ratio - 1) < 0.01) return null;
  return ratio;
}

function temposLock(a: number | null, b: number | null) {
  if (!a || !b) return false;
  const ratio = a / b;
  return ratio > 0.97 && ratio < 1.03;
}

function trackLabel(song: { title: string; member: string }) {
  return `${song.title} — ${song.member}`;
}

async function analyzeWav(filePath: string) {
  const wav = await openWav(filePath);
  try {
    const hop = 512;
    const hops = Math.floor(wav.frames / hop);
    const envelope = new Float32Array(hops);
    let sumSquares = 0;
    let count = 0;
    let loudStart = 0;
    let found = false;
    for (let hopIndex = 0; hopIndex < hops; hopIndex += 1) {
      const chunk = await readInterleaved(wav, hopIndex * hop, hop);
      let peak = 0;
      let hopEnergy = 0;
      for (let i = 0; i < chunk.length; i += 1) {
        const value = chunk[i] ?? 0;
        peak = Math.max(peak, Math.abs(value));
        hopEnergy += Math.abs(value);
        sumSquares += value * value;
        count += 1;
      }
      envelope[hopIndex] = hopEnergy / Math.max(1, chunk.length);
      if (!found && peak > 0.08) {
        found = true;
        loudStart = Math.max(0, hopIndex * hop - hop);
      }
    }
    return {
      bpm: bpmFromEnvelope(envelope, wav.sampleRate / hop),
      loudStart,
      frames: wav.frames,
      sampleRate: wav.sampleRate,
      rms: Math.sqrt(sumSquares / Math.max(1, count)),
    };
  } finally {
    await wav.fh.close();
  }
}

function lowpassStereo(samples: Float32Array, sampleRate: number) {
  const low = new Float32Array(samples.length);
  const a = 1 / sampleRate / (1 / sampleRate + 1 / (2 * Math.PI * 180));
  for (let channel = 0; channel < 2; channel += 1) {
    let y1 = samples[channel] ?? 0;
    let y2 = y1;
    for (let i = channel; i < samples.length; i += 2) {
      const x = samples[i] ?? 0;
      y1 += a * (x - y1);
      y2 += a * (y1 - y2);
      low[i] = y2;
    }
  }
  return low;
}

function monoLow(samples: Float32Array, startFrame: number, frames: number) {
  const total = Math.floor(samples.length / 2);
  const window = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i += 1) {
    const frame = startFrame + i;
    if (frame < 0 || frame >= total) continue;
    window[i * 2] = samples[frame * 2] ?? 0;
    window[i * 2 + 1] = samples[frame * 2 + 1] ?? 0;
  }
  const low = lowpassStereo(window, SAMPLE_RATE);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) mono[i] = ((low[i * 2] ?? 0) + (low[i * 2 + 1] ?? 0)) * 0.5;
  return mono;
}

function mixJoin(outgoing: Float32Array, incoming: Float32Array, overlap: number, shift: number) {
  const outFrames = Math.floor(outgoing.length / 2);
  const inFrames = Math.floor(incoming.length / 2);
  const mixed = new Float32Array(overlap * 2);
  const outWindow = new Float32Array(overlap * 2);
  const inWindow = new Float32Array(overlap * 2);
  for (let i = 0; i < overlap; i += 1) {
    const outFrame = outFrames - overlap + i;
    const inFrame = i - shift;
    for (let channel = 0; channel < 2; channel += 1) {
      if (outFrame >= 0 && outFrame < outFrames) outWindow[i * 2 + channel] = outgoing[outFrame * 2 + channel] ?? 0;
      if (inFrame >= 0 && inFrame < inFrames) inWindow[i * 2 + channel] = incoming[inFrame * 2 + channel] ?? 0;
    }
  }
  const outLow = lowpassStereo(outWindow, SAMPLE_RATE);
  const inLow = lowpassStereo(inWindow, SAMPLE_RATE);
  const gains = joinGains(overlap);
  let peak = 0;
  for (let i = 0; i < overlap; i += 1) {
    for (let channel = 0; channel < 2; channel += 1) {
      const index = i * 2 + channel;
      const sample =
        (outLow[index] ?? 0) * (gains.outLow[i] ?? 0) +
        ((outWindow[index] ?? 0) - (outLow[index] ?? 0)) * (gains.outHigh[i] ?? 0) +
        (inLow[index] ?? 0) * (gains.inLow[i] ?? 0) +
        ((inWindow[index] ?? 0) - (inLow[index] ?? 0)) * (gains.inHigh[i] ?? 0);
      mixed[index] = sample;
      peak = Math.max(peak, Math.abs(sample));
    }
  }
  if (peak > 0.98) {
    const scale = 0.98 / peak;
    for (let i = 0; i < mixed.length; i += 1) mixed[i] = (mixed[i] ?? 0) * scale;
  }
  return mixed;
}

async function writeRegion(
  writer: WavWriter,
  samples: Float32Array,
  start: number,
  end: number,
  fadeIn: boolean,
  fadeOut: boolean,
) {
  const frames = Math.floor(samples.length / 2);
  const from = Math.max(0, Math.min(frames, Math.floor(start)));
  const to = Math.max(from, Math.min(frames, Math.floor(end)));
  const fadeInFrames = fadeIn ? Math.min(to - from, 360) : 0;
  const fadeOutFrames = fadeOut ? Math.min(to - from, 2200) : 0;
  const chunk = 8192;
  for (let frame = from; frame < to; frame += chunk) {
    const count = Math.min(chunk, to - frame);
    const block = new Float32Array(count * 2);
    for (let i = 0; i < count; i += 1) {
      const index = frame + i;
      let gain = 1;
      if (fadeInFrames > 0 && index - from < fadeInFrames) gain *= (index - from) / fadeInFrames;
      if (fadeOutFrames > 0 && to - index < fadeOutFrames) gain *= (to - index) / fadeOutFrames;
      block[i * 2] = (samples[index * 2] ?? 0) * gain;
      block[i * 2 + 1] = (samples[index * 2 + 1] ?? 0) * gain;
    }
    await writer.write(block);
  }
}

export async function renderMegamix(options: {
  songs: TrackInput[];
  outWav: string;
  workDir?: string;
  onProgress?: (note: string) => Promise<void> | void;
}): Promise<BlendReport> {
  if (options.songs.length < 2) throw new BlendError("Add at least two songs before the room can blend.");
  const ownedDir = options.workDir ? null : await mkdtemp(path.join(tmpdir(), "remix-room-"));
  const workDir = options.workDir ?? ownedDir ?? path.join(tmpdir(), "remix-room");
  await mkdir(workDir, { recursive: true });
  try {
    await options.onProgress?.("Reading each song");
    const analyzed: (TrackInput & { decoded: string; bpm: number | null; loudStart: number; sampleRate: number })[] = [];
    for (const [index, song] of options.songs.entries()) {
      const decoded = path.join(workDir, `decoded-${index}.wav`);
      try {
        await runFfmpeg(
          ["-y", "-t", String(DECODE_SECONDS), "-i", song.path, "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", decoded],
          90_000,
        );
      } catch {
        throw new BlendError(`Couldn't read "${song.title}".`);
      }
      const info = await analyzeWav(decoded);
      if (info.rms < 0.004 || info.frames < SAMPLE_RATE * 6) {
        throw new BlendError(`"${song.title}" is too short or too quiet to blend.`);
      }
      analyzed.push({ ...song, decoded, bpm: info.bpm, loudStart: info.loudStart, sampleRate: info.sampleRate });
    }

    const ordered = orderForBlend(analyzed);
    const bpms = ordered.map((song) => song.bpm).filter((bpm): bpm is number => bpm != null);
    const targetBpm = average(bpms);
    await options.onProgress?.("Locking tempos that sit close together");
    const prepared: Prepared[] = [];
    for (const [index, song] of ordered.entries()) {
      const ratio = stretchRatio(song.bpm, targetBpm);
      const hookPath = path.join(workDir, `hook-${index}.wav`);
      const args = ["-y", "-i", song.decoded, "-ss", (song.loudStart / song.sampleRate).toFixed(3), "-t", String(HOOK_SECONDS)];
      if (ratio) args.push("-af", `atempo=${ratio.toFixed(5)}`);
      args.push("-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", hookPath);
      try {
        await runFfmpeg(args, 90_000);
      } catch {
        throw new BlendError(`Couldn't prepare "${song.title}".`);
      }
      prepared.push({
        path: song.path,
        title: song.title,
        artist: song.artist,
        member: song.member,
        hookPath,
        bpm: ratio && targetBpm ? targetBpm : song.bpm,
        stretched: ratio != null,
      });
    }

    await options.onProgress?.("Blending the joins");
    const loadOne = async (song: Prepared): Promise<Loaded> => {
      const wav = await loadWav(song.hookPath);
      return { ...song, samples: wav.samples, frames: wav.frames };
    };
    const first = prepared[0];
    if (!first) throw new BlendError("Add at least two songs before the room can blend.");
    let current = await loadOne(first);
    const writer = new WavWriter(options.outWav, SAMPLE_RATE);
    const transitions: TransitionReport[] = [];
    let regionStart = 0;
    for (let index = 0; index < prepared.length; index += 1) {
      const nextMeta = prepared[index + 1];
      const next = nextMeta ? await loadOne(nextMeta) : null;
      if (!next) {
        await writeRegion(writer, current.samples, regionStart, current.frames, index === 0, true);
        break;
      }
      const pairBpm = current.bpm && next.bpm ? (current.bpm + next.bpm) / 2 : (current.bpm ?? next.bpm);
      let overlap = overlapFrameCount(Math.max(0, current.frames - regionStart), next.frames, SAMPLE_RATE, pairBpm);
      overlap = Math.min(overlap, Math.max(0, current.frames - regionStart - 200), Math.max(0, next.frames - 200));
      if (overlap < 400) overlap = Math.min(400, Math.max(0, current.frames - regionStart), next.frames);
      const locked = temposLock(current.bpm, next.bpm);
      const beat = Math.max(1, Math.round((SAMPLE_RATE * 60) / (pairBpm && pairBpm > 0 ? pairBpm : 120)));
      const maxShift = Math.min(Math.floor(beat / 2), Math.floor(Math.max(overlap, 1) / 4));
      const shift =
        locked && overlap > 0
          ? bestDelay(monoLow(current.samples, current.frames - overlap, overlap), monoLow(next.samples, 0, overlap), maxShift, 32)
          : 0;
      await writeRegion(writer, current.samples, regionStart, current.frames - overlap, index === 0, false);
      if (overlap > 0) await writer.write(mixJoin(current.samples, next.samples, overlap, shift));
      const seconds = Math.round((overlap / SAMPLE_RATE) * 10) / 10;
      const bpmLabel = pairBpm ? Math.round(pairBpm) : null;
      transitions.push({
        from: trackLabel(current),
        to: trackLabel(next),
        seconds,
        locked,
        detail: locked
          ? `Smooth ${seconds.toFixed(1)}s blend${bpmLabel ? ` at ${bpmLabel} BPM` : ""}. The beat stays locked and the bass hands off so the kicks don't pile up.`
          : `Smooth ${seconds.toFixed(1)}s fade. These tempos were too far apart to lock the beat, so the handoff stays a clean fade.`,
      });
      regionStart = Math.max(0, Math.min(next.frames - 1, overlap - shift));
      current = next;
    }
    return {
      targetBpm,
      durationSec: await writer.close(),
      order: prepared.map((song) => ({ title: song.title, artist: song.artist, member: song.member, bpm: song.bpm })),
      transitions,
    };
  } finally {
    if (ownedDir) await rm(ownedDir, { recursive: true, force: true });
  }
}
