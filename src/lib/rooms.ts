import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  MAX_MEMBERS,
  MAX_ROOMS,
  MAX_SONG_BYTES,
  MAX_SONG_SECONDS,
  MIN_SONG_SECONDS,
  SONGS_PER_MEMBER,
  STORAGE_BYTE_BUDGET,
} from "@/lib/constants";
import { sql } from "@/lib/db";
import { probeDuration } from "@/lib/ffmpeg";
import { enqueueMix, mixIsRunning } from "@/lib/mix-job";
import { makeGroove, PRACTICE_TRACKS } from "@/lib/samples";
import type { BlendReport } from "@/lib/blend";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const hits = new Map<string, number[]>();

export class RoomError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type RoomRow = {
  id: string;
  code: string;
  name: string;
  host_name: string;
  host_token: string;
  deadline: string | Date;
  status: string;
  mix_note: string | null;
  mix_error: string | null;
  mix_attempts: number | string;
};

function num(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asIso(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new RoomError("That time couldn't be read.", 500);
  return date.toISOString();
}

function tokensMatch(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function cleanText(value: unknown, label: string, max: number, required: boolean) {
  if (typeof value !== "string") {
    if (!required) return "";
    throw new RoomError(`Add ${label}.`, 400);
  }
  const cleaned = value.replace(/[\u0000-\u001f]/g, " ").trim().replace(/\s+/g, " ").slice(0, max);
  if (required && cleaned.length < 1) throw new RoomError(`Add ${label}.`, 400);
  return cleaned;
}

function allow(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => time > now - windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

function makeCode() {
  const bytes = randomBytes(8);
  return [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

export function normalizeCode(value: string) {
  return value.trim().toUpperCase();
}

export function validCode(code: string) {
  return /^[A-HJ-NP-Z2-9]{8}$/.test(code);
}

async function roomByCode(code: string) {
  const rows = await sql<RoomRow>(`select * from rooms where code = $1`, [code]);
  const room = rows[0];
  if (!room) throw new RoomError("That room code doesn't match.", 404);
  return room;
}

async function trimStorage(keepId?: string) {
  const rows = await sql<{ id: string; status: string; bytes: number | string }>(
    `select r.id, r.status,
       coalesce((select sum(bytes) from songs s where s.room_id = r.id), 0)
       + coalesce((select bytes from mixes m where m.room_id = r.id), 0) as bytes
     from rooms r order by r.created_at asc`,
  );
  let total = rows.reduce((sum, row) => sum + num(row.bytes), 0);
  const removable = [...rows];
  while ((removable.length > MAX_ROOMS || total > STORAGE_BYTE_BUDGET) && removable.length > 1) {
    const index = removable.findIndex((row) => row.id !== keepId && row.status !== "mixing");
    if (index < 0) break;
    const row = removable[index];
    if (!row) break;
    await sql(`delete from rooms where id = $1 and status <> 'mixing'`, [row.id]);
    total -= num(row.bytes);
    removable.splice(index, 1);
  }
}

export async function maybeStartMix(roomId: string) {
  const rows = await sql<RoomRow>(`select * from rooms where id = $1`, [roomId]);
  const room = rows[0];
  if (!room || room.status === "ready" || room.status === "failed") return;
  const count = num((await sql<{ count: number }>(`select count(*)::int as count from songs where room_id = $1`, [roomId]))[0]?.count);
  const deadlinePassed = new Date(asIso(room.deadline)).getTime() <= Date.now();
  if (room.status === "open" || room.status === "short") {
    if (!deadlinePassed) return;
    if (count < 2) {
      if (room.status !== "short") await sql(`update rooms set status = 'short', mix_note = null where id = $1 and status = 'open'`, [roomId]);
      return;
    }
    const updated = await sql(
      `update rooms set status = 'mixing', mix_note = 'Lining up the songs', mix_attempts = mix_attempts + 1, mix_error = null
       where id = $1 and status in ('open', 'short') returning id`,
      [roomId],
    );
    if (updated.length) enqueueMix(roomId);
    return;
  }
  if (room.status === "mixing" && !mixIsRunning(roomId)) {
    if (num(room.mix_attempts) >= 3) {
      await sql(
        `update rooms set status = 'failed', mix_error = 'The blend stopped. The host can try again.' where id = $1 and status = 'mixing'`,
        [roomId],
      );
      return;
    }
    enqueueMix(roomId);
  }
}

async function memberByToken(roomId: string, token: string | null) {
  if (!token) return null;
  const rows = await sql<{ id: string; name: string; room_id: string }>(
    `select id, name, room_id from members where token = $1`,
    [token],
  );
  const member = rows[0];
  if (!member || member.room_id !== roomId) return null;
  return member;
}

export async function getRoomView(code: string, memberToken: string | null) {
  const room = await roomByCode(code);
  await maybeStartMix(room.id);
  const freshRows = await sql<RoomRow>(`select * from rooms where id = $1`, [room.id]);
  const fresh = freshRows[0];
  if (!fresh) throw new RoomError("That room code doesn't match.", 404);
  const you = await memberByToken(fresh.id, memberToken);
  const songs = await sql<{ id: string; title: string; artist: string; member_id: string; member_name: string }>(
    `select s.id, s.title, s.artist, s.member_id, m.name as member_name
     from songs s join members m on m.id = s.member_id
     where s.room_id = $1 order by s.created_at asc`,
    [fresh.id],
  );
  const members = new Map<string, { name: string; songs: { id: string; title: string; artist: string }[] }>();
  for (const song of songs) {
    const group = members.get(song.member_id) ?? { name: song.member_name, songs: [] };
    group.songs.push({ id: song.id, title: song.title, artist: song.artist });
    members.set(song.member_id, group);
  }
  let mix: BlendReport | null = null;
  if (fresh.status === "ready") {
    const stored = await sql<{ report: string; duration_sec: number }>(
      `select report, duration_sec from mixes where room_id = $1`,
      [fresh.id],
    );
    if (stored[0]) {
      mix = JSON.parse(stored[0].report) as BlendReport;
      mix.durationSec = num(stored[0].duration_sec);
    }
  }
  return {
    code: fresh.code,
    name: fresh.name,
    hostName: fresh.host_name,
    deadline: asIso(fresh.deadline),
    status: fresh.status,
    mixNote: fresh.mix_note,
    mixError: fresh.mix_error,
    serverNow: new Date().toISOString(),
    limits: { perMember: SONGS_PER_MEMBER, members: MAX_MEMBERS },
    songCount: songs.length,
    you: you
      ? {
          name: you.name,
          songCount: members.get(you.id)?.songs.length ?? 0,
          songs: (members.get(you.id)?.songs ?? []).map(({ id, title, artist }) => ({ id, title, artist })),
        }
      : null,
    members: [...members.values()].map((member) => ({
      name: member.name,
      songCount: member.songs.length,
      songs: member.songs.map(({ title, artist }) => ({ title, artist })),
    })),
    mix,
  };
}

export async function createRoom(input: { name?: unknown; hostName?: unknown; deadline?: unknown }) {
  if (!allow("create", 8, 10 * 60_000)) throw new RoomError("Too many rooms were just opened. Wait a few minutes.", 429);
  const name = cleanText(input.name, "a room name", 60, true);
  const hostName = cleanText(input.hostName, "your name", 40, true);
  if (typeof input.deadline !== "string") throw new RoomError("Pick a deadline.", 400);
  const deadline = new Date(input.deadline);
  if (Number.isNaN(deadline.getTime())) throw new RoomError("Pick a deadline.", 400);
  const delta = deadline.getTime() - Date.now();
  if (delta < 60_000) throw new RoomError("The deadline needs to be at least a minute from now.", 400);
  if (delta > 7 * 24 * 60 * 60 * 1000) throw new RoomError("Keep the deadline inside the next 7 days.", 400);
  const id = randomUUID();
  await trimStorage(id);
  const hostToken = randomBytes(24).toString("hex");
  const memberId = randomUUID();
  const memberToken = randomBytes(24).toString("hex");
  let code = makeCode();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await sql(
        `insert into rooms (id, code, name, host_name, host_token, deadline) values ($1, $2, $3, $4, $5, $6)`,
        [id, code, name, hostName, hostToken, deadline.toISOString()],
      );
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      code = makeCode();
    }
  }
  await sql(`insert into members (id, room_id, name, token) values ($1, $2, $3, $4)`, [memberId, id, hostName, memberToken]);
  return { code, hostToken, memberToken, name: hostName };
}

export async function joinRoom(code: string, nameValue: unknown) {
  const room = await roomByCode(code);
  const name = cleanText(nameValue, "your name", 40, true);
  if (!allow(`join:${room.id}`, 12, 10 * 60_000)) throw new RoomError("Too many people just joined. Wait a minute.", 429);
  const count = num((await sql<{ count: number }>(`select count(*)::int as count from members where room_id = $1`, [room.id]))[0]?.count);
  if (count >= MAX_MEMBERS) throw new RoomError("This room is full. Six people can add songs.", 400);
  const memberId = randomUUID();
  const memberToken = randomBytes(24).toString("hex");
  await sql(`insert into members (id, room_id, name, token) values ($1, $2, $3, $4)`, [memberId, room.id, name, memberToken]);
  return { code, memberToken, name };
}

export async function addSong(code: string, memberToken: string | null, titleValue: unknown, artistValue: unknown, audio: Buffer) {
  if (!memberToken) throw new RoomError("Join the room before adding a song.", 401);
  const room = await roomByCode(code);
  if (room.status !== "open" || new Date(asIso(room.deadline)).getTime() <= Date.now()) {
    throw new RoomError("Submissions are closed.", 400);
  }
  if (!allow(`upload:${room.id}`, 12, 60_000) || !allow("upload", 40, 10 * 60_000)) {
    throw new RoomError("Too many songs just landed. Wait a minute and try again.", 429);
  }
  const member = await memberByToken(room.id, memberToken);
  if (!member) throw new RoomError("Join the room before adding a song.", 401);
  const title = cleanText(titleValue, "a song title", 80, true);
  const artist = cleanText(artistValue, "an artist", 80, false) || "Unknown";
  if (audio.length > MAX_SONG_BYTES) throw new RoomError("Keep each song under 8 MB.", 400);
  if (audio.length < 1000) throw new RoomError("That file is too small to be a song.", 400);
  const existing = num(
    (await sql<{ count: number }>(`select count(*)::int as count from songs where member_id = $1`, [member.id]))[0]?.count,
  );
  if (existing >= SONGS_PER_MEMBER) throw new RoomError("You've used all 7 songs.", 400);
  const dir = await mkdtemp(path.join(tmpdir(), "remix-upload-"));
  const filePath = path.join(dir, "song");
  try {
    await writeFile(filePath, audio);
    let duration = 0;
    try {
      duration = await probeDuration(filePath);
    } catch {
      throw new RoomError("That file isn't audio we can read.", 400);
    }
    if (duration < MIN_SONG_SECONDS) throw new RoomError("Songs need to be at least 8 seconds.", 400);
    if (duration > MAX_SONG_SECONDS) throw new RoomError("Keep it under 6 minutes so the blend can finish.", 400);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  await trimStorage(room.id);
  const id = randomUUID();
  await sql(
    `insert into songs (id, room_id, member_id, title, artist, bytes, duration_sec, audio) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, room.id, member.id, title, artist, audio.length, null, audio],
  );
  const count = num(
    (await sql<{ count: number }>(`select count(*)::int as count from songs where member_id = $1`, [member.id]))[0]?.count,
  );
  if (count > SONGS_PER_MEMBER) {
    await sql(`delete from songs where id = $1`, [id]);
    throw new RoomError("You've used all 7 songs.", 400);
  }
  return getRoomView(code, memberToken);
}

export async function removeSong(code: string, memberToken: string | null, songId: string) {
  const room = await roomByCode(code);
  const member = await memberByToken(room.id, memberToken);
  if (!member) throw new RoomError("That song isn't yours to remove.", 403);
  if (room.status !== "open" && room.status !== "failed") throw new RoomError("That song is already in the blend.", 400);
  if (room.status === "open" && new Date(asIso(room.deadline)).getTime() <= Date.now()) {
    throw new RoomError("Submissions are closed.", 400);
  }
  await sql(`delete from songs where id = $1 and member_id = $2 and room_id = $3`, [songId, member.id, room.id]);
  return getRoomView(code, memberToken);
}

async function assertHost(room: RoomRow, hostToken: string | null) {
  if (!hostToken || !tokensMatch(room.host_token, hostToken)) throw new RoomError("Only the host can do that.", 403);
}

export async function hostAction(code: string, hostToken: string | null, action: unknown) {
  const room = await roomByCode(code);
  await assertHost(room, hostToken);
  if (action === "close") {
    await sql(`update rooms set deadline = now() - interval '1 second' where id = $1 and status in ('open', 'short')`, [room.id]);
  } else if (action === "extend") {
    await sql(
      `update rooms set status = 'open', deadline = now() + interval '1 hour', mix_error = null where id = $1 and status = 'short'`,
      [room.id],
    );
  } else if (action === "retry") {
    await sql(
      `update rooms set status = 'open', mix_error = null, mix_attempts = 0, deadline = now() - interval '1 second' where id = $1 and status = 'failed'`,
      [room.id],
    );
  } else {
    throw new RoomError("That action isn't available.", 400);
  }
  await maybeStartMix(room.id);
  return getRoomView(code, null);
}

export async function createPracticeRoom() {
  if (!allow("sample", 4, 10 * 60_000)) throw new RoomError("The practice blend is busy. Try again in a minute.", 429);
  const id = randomUUID();
  await trimStorage(id);
  const code = makeCode();
  const hostToken = randomBytes(24).toString("hex");
  await sql(
    `insert into rooms (id, code, name, host_name, host_token, deadline, status)
     values ($1, $2, 'Practice set', 'Noor', $3, now() - interval '1 second', 'open')`,
    [id, code, hostToken],
  );
  for (const track of PRACTICE_TRACKS) {
    const memberId = randomUUID();
    const audio = makeGroove({ bpm: track.bpm, beats: 32, rootHz: track.rootHz, motif: track.motif });
    await sql(`insert into members (id, room_id, name, token) values ($1, $2, $3, $4)`, [
      memberId,
      id,
      track.member,
      randomBytes(24).toString("hex"),
    ]);
    await sql(
      `insert into songs (id, room_id, member_id, title, artist, bytes, duration_sec, audio) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [randomUUID(), id, memberId, track.title, track.artist, audio.length, (32 * 60) / track.bpm, audio],
    );
  }
  await maybeStartMix(id);
  return { code };
}

export async function readMix(code: string) {
  const room = await roomByCode(code);
  if (room.status !== "ready") throw new RoomError("The mix isn't ready yet.", 404);
  const rows = await sql<{ audio: unknown; mime: string }>(`select audio, mime from mixes where room_id = $1`, [room.id]);
  const row = rows[0];
  if (!row) throw new RoomError("The mix isn't ready yet.", 404);
  const audio = row.audio;
  const bytes = Buffer.isBuffer(audio)
    ? audio
    : audio instanceof Uint8Array
      ? Buffer.from(audio)
      : typeof audio === "string" && audio.startsWith("\\x")
        ? Buffer.from(audio.slice(2), "hex")
        : null;
  if (!bytes) throw new RoomError("The mix isn't ready yet.", 404);
  return { bytes, mime: row.mime || "audio/mp4", code: room.code };
}
