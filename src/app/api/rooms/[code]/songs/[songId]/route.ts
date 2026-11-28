import { NextResponse } from "next/server";
import { fail, noStore } from "@/lib/http";
import { normalizeCode, removeSong, RoomError, validCode } from "@/lib/rooms";

type Context = { params: Promise<{ code: string; songId: string }> };

export async function DELETE(request: Request, context: Context) {
  try {
    const { code, songId } = await context.params;
    const normalized = normalizeCode(code);
    if (!validCode(normalized)) throw new RoomError("That room code doesn't match.", 404);
    const view = await removeSong(normalized, request.headers.get("x-member-token"), songId);
    return NextResponse.json(view, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
