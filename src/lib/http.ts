import { NextResponse } from "next/server";
import { RoomError } from "@/lib/rooms";

export function fail(error: unknown) {
  if (error instanceof RoomError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("room request failed", error instanceof Error ? error.message : "unknown");
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
}

export const noStore = { "Cache-Control": "no-store" };
