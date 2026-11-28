import { fail } from "@/lib/http";
import { normalizeCode, readMix, RoomError, validCode } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { code } = await context.params;
    const normalized = normalizeCode(code);
    if (!validCode(normalized)) throw new RoomError("That room code doesn't match.", 404);
    const mix = await readMix(normalized);
    const download = new URL(request.url).searchParams.get("download") === "1";
    const filename = `Remix-Room-${mix.code}.m4a`;
    const bytes = new Uint8Array(mix.bytes);
    const size = bytes.length;
    const headers = {
      "Content-Type": mix.mime,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
    };
    const range = request.headers.get("range");
    if (range) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      if (!match) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
      const start = Number(match[1]);
      const end = match[2] ? Number(match[2]) : size - 1;
      if (!Number.isFinite(start) || start < 0 || start >= size || end < start) {
        return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
      }
      const safeEnd = Math.min(end, size - 1);
      const slice = bytes.subarray(start, safeEnd + 1);
      return new Response(slice, {
        status: 206,
        headers: {
          ...headers,
          "Content-Range": `bytes ${start}-${safeEnd}/${size}`,
          "Content-Length": String(slice.length),
        },
      });
    }
    return new Response(bytes, { headers: { ...headers, "Content-Length": String(size) } });
  } catch (error) {
    return fail(error);
  }
}
