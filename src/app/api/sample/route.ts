import { NextResponse } from "next/server";
import { fail, noStore } from "@/lib/http";
import { createPracticeRoom } from "@/lib/rooms";

export async function POST() {
  try {
    return NextResponse.json(await createPracticeRoom(), { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
