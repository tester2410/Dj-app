import { NextResponse } from "next/server";
import { fail, noStore } from "@/lib/http";
import { addSong, normalizeCode, RoomError, validCode } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };

export async function POST(request: Request, context: Context) {
  try {
    const { code } = await context.params;
    const normalized = normalizeCode(code);
    if (!validCode(normalized)) throw new RoomError("That room code doesn't match.", 404);
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new RoomError("Choose an audio file.", 400);
    const audio = Buffer.from(await file.arrayBuffer());
    const view = await addSong(normalized, request.headers.get("x-member-token"), form.get("title"), form.get("artist"), audio);
    return NextResponse.json(view, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
