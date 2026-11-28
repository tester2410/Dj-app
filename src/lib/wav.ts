import { open, type FileHandle } from "node:fs/promises";

export type WavFile = {
  fh: FileHandle;
  sampleRate: number;
  channels: number;
  frames: number;
  dataOffset: number;
};

function writeInt16(buffer: Buffer, offset: number, value: number) {
  const clamped = Math.max(-1, Math.min(1, value));
  const int = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  buffer.writeInt16LE(int, offset);
}

export function encodeStereoWav(left: Float32Array, right: Float32Array, sampleRate: number) {
  if (left.length !== right.length) throw new Error("Stereo channels must match.");
  const frames = left.length;
  const dataSize = frames * 4;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < frames; i += 1) {
    writeInt16(buffer, 44 + i * 4, left[i] ?? 0);
    writeInt16(buffer, 46 + i * 4, right[i] ?? 0);
  }
  return buffer;
}

export async function openWav(filePath: string): Promise<WavFile> {
  const fh = await open(filePath, "r");
  try {
    const stat = await fh.stat();
    const size = Math.min(Number(stat.size), 65536);
    const buf = Buffer.alloc(size);
    await fh.read(buf, 0, size, 0);
    if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
      throw new Error("Expected a WAV file.");
    }
    let offset = 12;
    let sampleRate = 0;
    let channels = 0;
    let bits = 0;
    let dataOffset = 0;
    let dataSize = 0;
    while (offset + 8 <= buf.length) {
      const id = buf.toString("ascii", offset, offset + 4);
      const len = buf.readUInt32LE(offset + 4);
      const start = offset + 8;
      if (id === "fmt " && start + 16 <= buf.length) {
        channels = buf.readUInt16LE(start + 2);
        sampleRate = buf.readUInt32LE(start + 4);
        bits = buf.readUInt16LE(start + 14);
      } else if (id === "data") {
        dataOffset = start;
        dataSize = len;
        break;
      }
      offset = start + len + (len % 2);
    }
    if (sampleRate !== 44100 || channels !== 2 || bits !== 16 || dataOffset === 0) {
      throw new Error("The mixer needs 44.1 kHz stereo WAV audio.");
    }
    return { fh, sampleRate, channels, frames: Math.floor(dataSize / 4), dataOffset };
  } catch (error) {
    await fh.close();
    throw error;
  }
}

export async function readInterleaved(wav: WavFile, startFrame: number, frameCount: number) {
  const out = new Float32Array(frameCount * 2);
  if (frameCount <= 0) return out;
  const start = Math.max(0, startFrame);
  const skip = start - startFrame;
  const frames = Math.min(frameCount - skip, Math.max(0, wav.frames - start));
  if (frames <= 0) return out;
  const raw = Buffer.alloc(frames * 4);
  await wav.fh.read(raw, 0, raw.length, wav.dataOffset + start * 4);
  const base = skip * 2;
  for (let i = 0; i < frames * 2; i += 1) out[base + i] = raw.readInt16LE(i * 2) / 32768;
  return out;
}

export async function loadWav(filePath: string) {
  const wav = await openWav(filePath);
  try {
    const samples = await readInterleaved(wav, 0, wav.frames);
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const value = samples[i] ?? 0;
      peak = Math.max(peak, Math.abs(value));
      sum += value * value;
    }
    const rms = Math.sqrt(sum / Math.max(1, samples.length));
    let gain = rms > 0.0005 ? Math.min(4, Math.max(0.25, 0.12 / rms)) : 1;
    if (peak * gain > 0.98) gain = 0.98 / peak;
    if (gain !== 1) for (let i = 0; i < samples.length; i += 1) samples[i] = (samples[i] ?? 0) * gain;
    return { samples, frames: wav.frames, sampleRate: wav.sampleRate };
  } finally {
    await wav.fh.close();
  }
}

export class WavWriter {
  private readonly fhPromise: Promise<FileHandle>;
  private dataBytes = 0;
  private closed = false;

  constructor(
    private readonly path: string,
    private readonly sampleRate: number,
  ) {
    this.fhPromise = open(path, "w");
  }

  private async handle() {
    const fh = await this.fhPromise;
    if (this.dataBytes === 0) {
      const header = Buffer.alloc(44);
      header.write("RIFF", 0);
      header.write("WAVE", 8);
      header.write("fmt ", 12);
      header.writeUInt32LE(16, 16);
      header.writeUInt16LE(1, 20);
      header.writeUInt16LE(2, 22);
      header.writeUInt32LE(this.sampleRate, 24);
      header.writeUInt32LE(this.sampleRate * 4, 28);
      header.writeUInt16LE(4, 32);
      header.writeUInt16LE(16, 34);
      header.write("data", 36);
      await fh.write(header, 0, 44, 0);
    }
    return fh;
  }

  async write(samples: Float32Array) {
    if (samples.length === 0) return;
    const fh = await this.handle();
    const pcm = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i += 1) writeInt16(pcm, i * 2, samples[i] ?? 0);
    await fh.write(pcm, 0, pcm.length, 44 + this.dataBytes);
    this.dataBytes += pcm.length;
  }

  async close() {
    const fh = await this.fhPromise;
    if (!this.closed) {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(36 + this.dataBytes, 0);
      await fh.write(size, 0, 4, 4);
      size.writeUInt32LE(this.dataBytes, 0);
      await fh.write(size, 0, 4, 40);
      this.closed = true;
    }
    await fh.close();
    return this.dataBytes / (this.sampleRate * 4);
  }
}
