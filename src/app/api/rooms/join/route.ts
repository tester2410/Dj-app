import { NextResponse } from "next/server";
import { fail, noStore } from "@/lib/http";
import { joinRoom, normalizeCode, validCode } from "@/lib/rooms";
import { RoomError } from "@/lib/rooms";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { code?: unknown; name?: unknown };
    if (typeof body.code !== "string" || !validCode(normalizeCode(body.code))) {
      throw new RoomError("Enter the 8-character room code.", 400);
    }
    const room = await joinRoom(normalizeCode(body.code), body.name);
    return NextResponse.json(room, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
