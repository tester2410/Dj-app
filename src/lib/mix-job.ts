import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { BlendError, renderMegamix } from "@/lib/blend";
import { sql } from "@/lib/db";
import { runFfmpeg } from "@/lib/ffmpeg";

const running = new Set<string>();

export function mixIsRunning(roomId: string) {
  return running.has(roomId);
}

function asBuffer(value: unknown) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "string" && value.startsWith("\\x")) return Buffer.from(value.slice(2), "hex");
  throw new Error("Stored audio could not be read.");
}

async function markFailed(roomId: string, message: string) {
  await sql(`update rooms set status = 'failed', mix_note = null, mix_error = $2 where id = $1 and status = 'mixing'`, [
    roomId,
    message.slice(0, 240),
  ]);
}

async function runMix(roomId: string) {
  const workDir = await mkdtemp(path.join(tmpdir(), "remix-room-mix-"));
  try {
    const songs = await sql<{ id: string; title: string; artist: string; member_name: string; audio: unknown }>(
      `select s.id, s.title, s.artist, m.name as member_name, s.audio
       from songs s join members m on m.id = s.member_id
       where s.room_id = $1 order by s.created_at asc`,
      [roomId],
    );
    if (songs.length < 2) {
      await sql(`update rooms set status = 'short', mix_note = null where id = $1`, [roomId]);
      return;
    }
    const inputs = [];
    for (const song of songs) {
      const filePath = path.join(workDir, `${song.id}.bin`);
      await writeFile(filePath, asBuffer(song.audio));
      inputs.push({ path: filePath, title: song.title, artist: song.artist, member: song.member_name });
    }
    const wavPath = path.join(workDir, "mix.wav");
    const report = await renderMegamix({
      songs: inputs,
      outWav: wavPath,
      workDir: path.join(workDir, "parts"),
      onProgress: async (note) => {
        await sql(`update rooms set mix_note = $2 where id = $1 and status = 'mixing'`, [roomId, note]);
      },
    });
    await sql(`update rooms set mix_note = 'Preparing the download' where id = $1 and status = 'mixing'`, [roomId]);
    const m4aPath = path.join(workDir, "mix.m4a");
    await runFfmpeg(["-y", "-i", wavPath, "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", m4aPath], 120_000);
    const audio = await readFile(m4aPath);
    await sql(
      `insert into mixes (room_id, audio, mime, bytes, duration_sec, report)
       values ($1, $2, 'audio/mp4', $3, $4, $5)
       on conflict (room_id) do update set audio = excluded.audio, mime = excluded.mime, bytes = excluded.bytes,
         duration_sec = excluded.duration_sec, report = excluded.report, created_at = now()`,
      [roomId, audio, audio.length, report.durationSec, JSON.stringify(report)],
    );
    await sql(`update rooms set status = 'ready', mix_note = null, mix_error = null where id = $1`, [roomId]);
  } catch (error) {
    const message = error instanceof BlendError ? error.message : "The blend didn't finish. The host can try again.";
    console.error("mix failed", error instanceof Error ? error.name : "error");
    await markFailed(roomId, message);
  } finally {
    await rm(workDir, { recursive: true, force: true });
    running.delete(roomId);
  }
}

export function enqueueMix(roomId: string) {
  if (running.has(roomId)) return;
  running.add(roomId);
  void runMix(roomId);
}
