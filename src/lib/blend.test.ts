import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { bestDelay, bpmFromEnvelope, joinGains, orderForBlend, overlapFrameCount, renderMegamix } from "./blend.ts";
import { makeGroove } from "./samples.ts";
import { openWav, readInterleaved } from "./wav.ts";

test("bass hands off without two kicks at full volume", () => {
  const gains = joinGains(1000);
  assert.equal(gains.outLow[0], 1);
  assert.equal(gains.inLow[0], 0);
  assert.equal(gains.outLow[999], 0);
  assert.equal(gains.inLow[999], 1);
  for (let i = 0; i < gains.outLow.length; i += 1) {
    assert.ok(!((gains.outLow[i] ?? 0) > 0.8 && (gains.inLow[i] ?? 0) > 0.8));
  }
});

test("a long pair overlaps for sixteen beats", () => {
  assert.equal(overlapFrameCount(2_000_000, 2_000_000, 44100, 120), 16 * Math.round((44100 * 60) / 120));
});

test("ordering keeps close tempos together and spreads people", () => {
  const ordered = orderForBlend([
    { member: "Asha", bpm: 100, title: "a" },
    { member: "Dev", bpm: 102, title: "b" },
    { member: "Asha", bpm: 140, title: "c" },
  ]);
  assert.deepEqual(ordered.map((song) => song.title), ["b", "a", "c"]);
});

test("bpm detection hears a steady kick", () => {
  const rate = 86;
  const lag = Math.round((rate * 60) / 120);
  const envelope = new Float32Array(rate * 8);
  for (let i = 0; i < envelope.length; i += lag) envelope[i] = 1;
  const detected = bpmFromEnvelope(envelope, rate);
  assert.ok(detected != null && Math.abs(detected - 120) < 3);
});

test("beat alignment pulls a late hit forward", () => {
  const reference = new Float32Array(4000);
  const incoming = new Float32Array(4000);
  reference[1000] = 1;
  incoming[1120] = 1;
  assert.ok(Math.abs(bestDelay(reference, incoming, 400, 1) + 120) <= 1);
});

test("four grooves become one continuous mix", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "remix-room-test-"));
  try {
    const songs = [
      { title: "Copper Kick", artist: "Remix Room", member: "Noor", bpm: 102, rootHz: 110, motif: 0 },
      { title: "Night Window", artist: "Remix Room", member: "Dev", bpm: 106, rootHz: 146, motif: 1 },
      { title: "Second Train", artist: "Remix Room", member: "Hana", bpm: 110, rootHz: 164, motif: 2 },
      { title: "Soft Lamp", artist: "Remix Room", member: "Luis", bpm: 114, rootHz: 220, motif: 3 },
    ];
    const inputs = [];
    for (const song of songs) {
      const filePath = path.join(dir, `${song.title}.wav`);
      await writeFile(filePath, makeGroove({ bpm: song.bpm, beats: 32, rootHz: song.rootHz, motif: song.motif }));
      inputs.push({ path: filePath, title: song.title, artist: song.artist, member: song.member });
    }
    const report = await renderMegamix({ songs: inputs, outWav: path.join(dir, "mix.wav"), workDir: path.join(dir, "work") });
    assert.equal(report.transitions.length, 3);
    assert.ok(report.durationSec > 25 && report.durationSec < 90);
    assert.ok(report.transitions.every((transition) => transition.locked));
    const wav = await openWav(path.join(dir, "mix.wav"));
    try {
      const head = await readInterleaved(wav, Math.floor(wav.sampleRate * 2), wav.sampleRate);
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < head.length; i += 1) {
        sum += (head[i] ?? 0) ** 2;
        peak = Math.max(peak, Math.abs(head[i] ?? 0));
      }
      assert.ok(Math.sqrt(sum / head.length) > 0.02);
      assert.ok(peak <= 1);
    } finally {
      await wav.fh.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
