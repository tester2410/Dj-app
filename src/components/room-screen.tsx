"use client";

import { useCallback, useEffect, useState } from "react";
import { Frame } from "@/components/frame";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { postJson, readSession, writeSession } from "@/lib/session";
import { cn } from "@/lib/utils";

type Transition = { from: string; to: string; seconds: number; locked: boolean; detail: string };
type RoomView = {
  code: string;
  name: string;
  hostName: string;
  deadline: string;
  status: string;
  mixNote: string | null;
  mixError: string | null;
  serverNow: string;
  limits: { perMember: number };
  songCount: number;
  you: { name: string; songCount: number; songs: { id: string; title: string; artist: string }[] } | null;
  members: { name: string; songCount: number; songs: { title: string; artist: string }[] }[];
  mix: { durationSec: number; order: { title: string; artist: string; member: string }[]; transitions: Transition[] } | null;
};

export function RoomScreen({ code }: { code: string }) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const [joinName, setJoinName] = useState("");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState("");
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [host, setHost] = useState(false);

  const load = useCallback(async () => {
    const session = readSession(code);
    setHost(Boolean(session.hostToken));
    const response = await fetch(`/api/rooms/${code}`, {
      headers: session.memberToken ? { "x-member-token": session.memberToken } : {},
      cache: "no-store",
    });
    const data = (await response.json().catch(() => ({}))) as RoomView & { error?: string };
    if (response.status === 404) {
      setMissing(true);
      return;
    }
    if (!response.ok) throw new Error(data.error || "Could not open this room.");
    setMissing(false);
    setRoom(data);
  }, [code]);

  useEffect(() => {
    let stop = false;
    const tick = () => {
      load().catch((caught: unknown) => {
        if (!stop) setError(caught instanceof Error ? caught.message : "Could not open this room.");
      });
    };
    tick();
    const poll = window.setInterval(tick, room?.status === "mixing" ? 2000 : 4000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stop = true;
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, [load, room?.status]);

  async function join(event: React.FormEvent) {
    event.preventDefault();
    setPending("join");
    setError("");
    try {
      const result = await postJson<{ memberToken: string; name: string }>(`/api/rooms/join`, { code, name: joinName });
      writeSession(code, { memberToken: result.memberToken, name: result.name });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not join.");
    } finally {
      setPending("");
    }
  }

  async function addSong(event: React.FormEvent) {
    event.preventDefault();
    if (!file) {
      setError("Choose an audio file.");
      return;
    }
    setPending("add");
    setError("");
    try {
      const body = new FormData();
      body.set("title", title);
      body.set("artist", artist);
      body.set("file", file);
      const session = readSession(code);
      const response = await fetch(`/api/rooms/${code}/songs`, {
        method: "POST",
        headers: session.memberToken ? { "x-member-token": session.memberToken } : {},
        body,
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not add that song.");
      setTitle("");
      setArtist("");
      setFile(null);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add that song.");
    } finally {
      setPending("");
    }
  }

  async function removeSong(id: string) {
    setError("");
    const session = readSession(code);
    const response = await fetch(`/api/rooms/${code}/songs/${id}`, {
      method: "DELETE",
      headers: session.memberToken ? { "x-member-token": session.memberToken } : {},
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      setError(data.error || "Could not remove that song.");
      return;
    }
    await load();
  }

  async function hostAct(action: "close" | "extend" | "retry") {
    setPending(action);
    setError("");
    try {
      const session = readSession(code);
      await postJson(`/api/rooms/${code}/host`, { action }, { "x-host-token": session.hostToken ?? "" });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work.");
    } finally {
      setPending("");
    }
  }

  const clock = now ?? (room ? new Date(room.serverNow).getTime() : 0);
  const open = room?.status === "open" && room && new Date(room.deadline).getTime() > clock;
  const left = room ? new Date(room.deadline).getTime() - clock : 0;

  return (
    <Frame>
      {missing ? (
        <p className="text-lg">That room code does not match.</p>
      ) : !room ? (
        <p className="text-muted-foreground">Opening the room…</p>
      ) : (
        <main className="flex flex-col gap-5">
          <div>
            <p className="text-sm text-muted-foreground">Hosted by {room.hostName}</p>
            <h1 className="font-heading text-3xl tracking-tight">{room.name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p className="font-heading text-2xl tracking-[0.25em]">{room.code}</p>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={() => {
                  void navigator.clipboard.writeText(room.code).then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? "Copied" : "Copy code"}
              </Button>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {open ? timeLeft(left) : room.status === "mixing" ? room.mixNote || "Blending the set." : "Submissions are closed."}
            </p>
          </div>

          {error ? (
            <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}
          {room.mixError ? (
            <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
              {room.mixError}
            </p>
          ) : null}

          {room.status === "mixing" ? (
            <section className="rounded-2xl border bg-card p-4">
              <p className="font-medium">{room.mixNote || "Blending the joins."}</p>
              <div className="mix-bar mt-3" aria-hidden="true">
                <span />
              </div>
            </section>
          ) : null}

          {room.status === "ready" && room.mix ? (
            <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
              <h2 className="font-heading text-xl">The set is ready</h2>
              <audio controls preload="none" src={`/api/rooms/${room.code}/mix`} />
              <a className={cn(buttonVariants({ variant: "default" }), "h-12 text-base")} href={`/api/rooms/${room.code}/mix?download=1`}>
                Download the mix
              </a>
              <ol className="flex flex-col gap-3">
                {room.mix.order.map((song, index) => (
                  <li key={`${song.member}-${song.title}-${index}`}>
                    <p className="font-medium">
                      {index + 1}. {song.title}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {song.artist} · {song.member}
                    </p>
                    {room.mix?.transitions[index] ? (
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{room.mix.transitions[index]?.detail}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-heading text-xl">Your songs</h2>
              {room.you ? <Badge variant="secondary">{room.limits.perMember - room.you.songCount} left</Badge> : null}
            </div>
            {!room.you ? (
              <form onSubmit={join} className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">Add your name to drop songs into this room.</p>
                <Label htmlFor="join-name">Your name</Label>
                <Input id="join-name" value={joinName} onChange={(event) => setJoinName(event.target.value)} required className="h-12" />
                <Button type="submit" className="h-12" disabled={pending !== ""}>
                  {pending === "join" ? "Joining…" : "Join this room"}
                </Button>
              </form>
            ) : (
              <>
                <ul className="flex flex-col gap-2">
                  {room.you.songs.length === 0 ? <li className="text-sm text-muted-foreground">You have not added a song yet.</li> : null}
                  {room.you.songs.map((song) => (
                    <li key={song.id} className="flex items-center justify-between gap-3">
                      <span>
                        <span className="block font-medium">{song.title}</span>
                        <span className="text-sm text-muted-foreground">{song.artist}</span>
                      </span>
                      {open || room.status === "failed" ? (
                        <Button type="button" variant="ghost" className="h-11" onClick={() => void removeSong(song.id)}>
                          Remove
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {open && room.you.songCount < room.limits.perMember ? (
                  <form onSubmit={addSong} className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="title">Song</Label>
                      <Input id="title" value={title} onChange={(event) => setTitle(event.target.value)} required className="h-12" placeholder="The one that has to be in the set" />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="artist">Artist</Label>
                      <Input id="artist" value={artist} onChange={(event) => setArtist(event.target.value)} className="h-12" placeholder="Optional" />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="file">Audio file</Label>
                      <Input
                        id="file"
                        type="file"
                        accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac"
                        className="h-12"
                        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                        required
                      />
                    </div>
                    <Button type="submit" className="h-12" disabled={pending !== ""}>
                      {pending === "add" ? "Adding…" : "Add to the pool"}
                    </Button>
                  </form>
                ) : null}
              </>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <h2 className="font-heading text-xl">The pool</h2>
            {room.members.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has added a song yet.</p> : null}
            {room.members.map((member) => (
              <div key={member.name}>
                <p className="font-medium">
                  {member.name}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    {member.songCount} of {room.limits.perMember}
                  </span>
                </p>
                <ul className="mt-1 flex flex-col gap-1">
                  {member.songs.map((song) => (
                    <li key={`${member.name}-${song.title}`} className="text-sm text-muted-foreground">
                      {song.title} · {song.artist}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>

          {host ? (
            <section className="flex flex-col gap-2">
              {room.status === "open" || room.status === "short" ? (
                <Button type="button" className="h-12" disabled={room.songCount < 2 || pending !== ""} onClick={() => void hostAct("close")}>
                  {room.songCount < 2 ? "Need at least two songs" : pending === "close" ? "Closing…" : "Close submissions and blend"}
                </Button>
              ) : null}
              {room.status === "short" ? (
                <Button type="button" variant="secondary" className="h-12" disabled={pending !== ""} onClick={() => void hostAct("extend")}>
                  Add another hour
                </Button>
              ) : null}
              {room.status === "failed" ? (
                <Button type="button" className="h-12" disabled={pending !== ""} onClick={() => void hostAct("retry")}>
                  Try the blend again
                </Button>
              ) : null}
            </section>
          ) : null}
        </main>
      )}
    </Frame>
  );
}

function timeLeft(ms: number) {
  if (ms <= 0) return "Deadline reached";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} min left to add songs`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m left to add songs`;
}
