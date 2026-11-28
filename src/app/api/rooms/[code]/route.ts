import { NextResponse } from "next/server";
import { fail, noStore } from "@/lib/http";
import { getRoomView, normalizeCode, RoomError, validCode } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { code } = await context.params;
    const normalized = normalizeCode(code);
    if (!validCode(normalized)) throw new RoomError("That room code doesn't match.", 404);
    const view = await getRoomView(normalized, request.headers.get("x-member-token"));
    return NextResponse.json(view, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
