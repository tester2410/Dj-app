export type RoomSession = {
  memberToken?: string;
  hostToken?: string;
  name?: string;
};

const KEY = "remix-room-session";

function readAll(): Record<string, RoomSession> {
  if (typeof window === "undefined") return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, RoomSession>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function readSession(code: string): RoomSession {
  return readAll()[code] ?? {};
}

export function writeSession(code: string, session: RoomSession) {
  const all = readAll();
  all[code] = { ...all[code], ...session };
  localStorage.setItem(KEY, JSON.stringify(all));
}

export async function postJson<T>(url: string, body: unknown, headers?: HeadersInit): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data as T;
}
