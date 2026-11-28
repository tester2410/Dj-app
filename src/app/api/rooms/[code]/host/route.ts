import { NextResponse } from "next/server";
import { fail, noStore } from "@/lib/http";
import { hostAction, normalizeCode, RoomError, validCode } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };

export async function POST(request: Request, context: Context) {
  try {
    const { code } = await context.params;
    const normalized = normalizeCode(code);
    if (!validCode(normalized)) throw new RoomError("That room code doesn't match.", 404);
    const body = (await request.json()) as { action?: unknown };
    const view = await hostAction(normalized, request.headers.get("x-host-token"), body.action);
    return NextResponse.json(view, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
