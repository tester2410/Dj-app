import { NextResponse } from "next/server";
import { fail, noStore } from "@/lib/http";
import { createRoom } from "@/lib/rooms";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { name?: unknown; hostName?: unknown; deadline?: unknown };
    const room = await createRoom(body);
    return NextResponse.json(room, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
