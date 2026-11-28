"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Frame } from "@/components/frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { postJson, writeSession } from "@/lib/session";

function deadlineFromNow(minutes: number) {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

export function HomeScreen() {
  const router = useRouter();
  const [hostName, setHostName] = useState("");
  const [roomName, setRoomName] = useState("");
  const [deadline, setDeadline] = useState("");
  const [code, setCode] = useState("");
  const [joinName, setJoinName] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");

  async function createRoom(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const when = deadline ? new Date(deadline).toISOString() : deadlineFromNow(120);
    setPending("create");
    try {
      const room = await postJson<{ code: string; hostToken: string; memberToken: string; name: string }>("/api/rooms", {
        name: roomName,
        hostName,
        deadline: when,
      });
      writeSession(room.code, { hostToken: room.hostToken, memberToken: room.memberToken, name: room.name });
      router.push(`/room/${room.code}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open the room.");
    } finally {
      setPending("");
    }
  }

  async function joinRoom(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setPending("join");
    try {
      const room = await postJson<{ code: string; memberToken: string; name: string }>("/api/rooms/join", {
        code,
        name: joinName,
      });
      writeSession(room.code, { memberToken: room.memberToken, name: room.name });
      router.push(`/room/${room.code}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not join that room.");
    } finally {
      setPending("");
    }
  }

  async function practice() {
    setError("");
    setPending("practice");
    try {
      const room = await postJson<{ code: string }>("/api/sample", {});
      router.push(`/room/${room.code}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The practice blend didn't start.");
    } finally {
      setPending("");
    }
  }

  return (
    <Frame>
      <main className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <h1 className="font-heading text-4xl leading-[1.05] tracking-tight">
            Everyone adds songs. The room blends them into one set.
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground">
            Share a code. Each person can add up to 7 songs. When the deadline hits, Remix Room lines them up and
            blends about a minute of each into the next, the way a megamix keeps the beat going. Then anyone with the
            code can play it or download it.
          </p>
        </div>

        {error ? (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            {error}
          </p>
        ) : null}

        <form onSubmit={createRoom} className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <h2 className="font-heading text-xl">Open a room</h2>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="host-name">Your name</Label>
            <Input id="host-name" value={hostName} onChange={(event) => setHostName(event.target.value)} required className="h-12" placeholder="Noor" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="room-name">Room name</Label>
            <Input id="room-name" value={roomName} onChange={(event) => setRoomName(event.target.value)} required className="h-12" placeholder="Friday night" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="deadline">Deadline</Label>
            <Input id="deadline" type="datetime-local" value={deadline} onChange={(event) => setDeadline(event.target.value)} className="h-12" />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" className="h-10" onClick={() => setDeadline(localValue(30))}>
                30 min
              </Button>
              <Button type="button" variant="secondary" className="h-10" onClick={() => setDeadline(localValue(120))}>
                2 hours
              </Button>
            </div>
          </div>
          <Button type="submit" className="h-12 text-base" disabled={pending !== ""}>
            {pending === "create" ? "Opening…" : "Open the room"}
          </Button>
        </form>

        <form onSubmit={joinRoom} className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <h2 className="font-heading text-xl">Join with a code</h2>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="code">Room code</Label>
            <Input
              id="code"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              required
              maxLength={8}
              className="h-12 tracking-[0.3em] uppercase"
              placeholder="AB12CD34"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="join-name">Your name</Label>
            <Input id="join-name" value={joinName} onChange={(event) => setJoinName(event.target.value)} required className="h-12" placeholder="Dev" />
          </div>
          <Button type="submit" variant="secondary" className="h-12 text-base" disabled={pending !== ""}>
            {pending === "join" ? "Joining…" : "Join"}
          </Button>
        </form>

        <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <h2 className="font-heading text-xl">Hear the handoff first</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Four original grooves, already past their deadline, so you can hear a locked beat and a clean bass handoff
            before anyone uploads music.
          </p>
          <Button type="button" variant="outline" className="h-12 text-base" onClick={() => void practice()} disabled={pending !== ""}>
            {pending === "practice" ? "Blending…" : "Play a practice blend"}
          </Button>
        </div>

        <div className="flex flex-col gap-2 text-sm leading-relaxed text-muted-foreground">
          <p>Only add music you have the right to share with the people in this room.</p>
          <p>
            On a phone, add this page to your home screen. Android Chrome: menu, then Install app. iPhone Safari: Share,
            then Add to Home Screen. The iPhone icon keeps its own rooms, separate from the Safari tab.
          </p>
          <p>Songs that sit close in tempo get nudged together. If they are too far apart, the join stays a smooth fade instead of a forced tempo change.</p>
        </div>
      </main>
    </Frame>
  );
}

function localValue(minutes: number) {
  const date = new Date(Date.now() + minutes * 60_000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
