export const LANES = ["morning", "afternoon", "evening", "anytime"] as const
export const LISTS = ["work", "errands", "home", "personal"] as const

export type Lane = (typeof LANES)[number]
export type List = (typeof LISTS)[number]
export type ListFilter = List | "all"

export const PIECE_STORAGE_KEY = "daypiece.v1"
export const THEME_STORAGE_KEY = "daypiece.theme"

export const LANE_LABELS: Record<Lane, string> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
  anytime: "Anytime",
}

export const LIST_LABELS: Record<List, string> = {
  work: "Work",
  errands: "Errands",
  home: "Home",
  personal: "Personal",
}

export type Piece = {
  id: string
  title: string
  detail: string
  lane: Lane
  list: List
  done: boolean
  createdAt: number
  completedAt: number | null
  sample: boolean
}

export type PieceDraft = {
  title: string
  detail: string
  lane: Lane
  list: List
}

export type LaneGroup = {
  lane: Lane
  pieces: Piece[]
}

export type DaySummary = {
  total: number
  open: number
  done: number
  progress: number
}

const SAMPLE_ANCHOR = Date.UTC(2026, 10, 28, 15, 0, 0)

const SAMPLE_SPECS: Array<Pick<Piece, "title" | "detail" | "lane" | "list">> = [
  {
    title: "Stretch before coffee",
    detail: "Ten slow minutes on the rug. The kettle can wait.",
    lane: "morning",
    list: "personal",
  },
  {
    title: "Design-review reply",
    detail: "Answer the notes on the empty state before noon.",
    lane: "morning",
    list: "work",
  },
  {
    title: "Dry cleaning on 4th",
    detail: "Ticket is in the blue jacket. The shop closes at 4.",
    lane: "afternoon",
    list: "errands",
  },
  {
    title: "Soak white beans",
    detail: "Cover them with cold water for tonight's soup.",
    lane: "afternoon",
    list: "home",
  },
  {
    title: "Call Maya about Sunday",
    detail: "Ask if noon at her place still works.",
    lane: "evening",
    list: "personal",
  },
  {
    title: "Sketch an onboarding empty state",
    detail: "One quiet screen and a single next step.",
    lane: "afternoon",
    list: "work",
  },
  {
    title: "Water the fiddle-leaf",
    detail: "The soil pulled away from the pot yesterday.",
    lane: "evening",
    list: "home",
  },
]

export function sampleDay(now = SAMPLE_ANCHOR): Piece[] {
  return SAMPLE_SPECS.map((spec, index) => ({
    id: `sample-${index + 1}`,
    title: spec.title,
    detail: spec.detail,
    lane: spec.lane,
    list: spec.list,
    done: false,
    createdAt: now + index * 60_000,
    completedAt: null,
    sample: true,
  }))
}

export function isBlankTitle(title: string): boolean {
  return title.trim() === ""
}

export function suggestLane(hour: number): Lane {
  if (!Number.isFinite(hour)) return "anytime"
  const wholeHour = Math.floor(hour)
  if (wholeHour < 12) return "morning"
  if (wholeHour < 17) return "afternoon"
  if (wholeHour < 21) return "evening"
  return "anytime"
}

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `piece-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function createPiece(
  input: PieceDraft & { id?: string; now?: number; sample?: boolean },
): Piece {
  const now = input.now ?? Date.now()
  return {
    id: input.id ?? createId(),
    title: input.title.trim(),
    detail: input.detail.trim(),
    lane: input.lane,
    list: input.list,
    done: false,
    createdAt: now,
    completedAt: null,
    sample: input.sample ?? false,
  }
}

export function togglePiece(pieces: Piece[], id: string, now = Date.now()): Piece[] {
  const index = pieces.findIndex((piece) => piece.id === id)
  if (index === -1) return pieces
  const piece = pieces[index]
  const next: Piece = piece.done
    ? { ...piece, done: false, completedAt: null }
    : { ...piece, done: true, completedAt: now }
  return pieces.map((item, itemIndex) => (itemIndex === index ? next : item))
}

export function updatePiece(pieces: Piece[], id: string, draft: PieceDraft): Piece[] {
  if (isBlankTitle(draft.title)) return pieces
  const index = pieces.findIndex((piece) => piece.id === id)
  if (index === -1) return pieces
  const next: Piece = {
    ...pieces[index],
    title: draft.title.trim(),
    detail: draft.detail.trim(),
    lane: draft.lane,
    list: draft.list,
    sample: false,
  }
  return pieces.map((item, itemIndex) => (itemIndex === index ? next : item))
}

export function removePiece(pieces: Piece[], id: string): Piece[] {
  if (!pieces.some((piece) => piece.id === id)) return pieces
  return pieces.filter((piece) => piece.id !== id)
}

function byLaneThenTime(a: Piece, b: Piece): number {
  const laneDelta = LANES.indexOf(a.lane) - LANES.indexOf(b.lane)
  if (laneDelta !== 0) return laneDelta
  return a.createdAt - b.createdAt || a.id.localeCompare(b.id)
}

export function openPieces(pieces: Piece[]): Piece[] {
  return pieces.filter((piece) => !piece.done).sort(byLaneThenTime)
}

export function donePieces(pieces: Piece[]): Piece[] {
  return pieces.filter((piece) => piece.done).sort((a, b) => {
    const aTime = a.completedAt ?? a.createdAt
    const bTime = b.completedAt ?? b.createdAt
    return bTime - aTime || b.id.localeCompare(a.id)
  })
}

export function groupOpenByLane(pieces: Piece[]): LaneGroup[] {
  const open = pieces.filter((piece) => !piece.done)
  return LANES.map((lane) => ({
    lane,
    pieces: open
      .filter((piece) => piece.lane === lane)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)),
  })).filter((group) => group.pieces.length > 0)
}

export function filterPieces(pieces: Piece[], list: ListFilter): Piece[] {
  if (list === "all") return pieces.slice()
  return pieces.filter((piece) => piece.list === list)
}

export function summary(pieces: Piece[]): DaySummary {
  const total = pieces.length
  const done = pieces.reduce((count, piece) => count + (piece.done ? 1 : 0), 0)
  return {
    total,
    open: total - done,
    done,
    progress: total === 0 ? 0 : done / total,
  }
}

export function stripSamples(pieces: Piece[]): Piece[] {
  return pieces.filter((piece) => !piece.sample)
}

function isLane(value: unknown): value is Lane {
  return typeof value === "string" && (LANES as readonly string[]).includes(value)
}

function isList(value: unknown): value is List {
  return typeof value === "string" && (LISTS as readonly string[]).includes(value)
}

function isPiece(value: unknown): value is Piece {
  if (!value || typeof value !== "object") return false
  const piece = value as Record<string, unknown>
  return (
    typeof piece.id === "string" &&
    piece.id.length > 0 &&
    typeof piece.title === "string" &&
    typeof piece.detail === "string" &&
    isLane(piece.lane) &&
    isList(piece.list) &&
    typeof piece.done === "boolean" &&
    typeof piece.createdAt === "number" &&
    Number.isFinite(piece.createdAt) &&
    (piece.completedAt === null ||
      (typeof piece.completedAt === "number" && Number.isFinite(piece.completedAt))) &&
    typeof piece.sample === "boolean"
  )
}

export function parsePieces(value: unknown): Piece[] | null {
  if (!Array.isArray(value)) return null
  const pieces = value.filter(isPiece)
  if (value.length > 0 && pieces.length === 0) return null
  return pieces
}

export function piecesFromStorage(raw: string | null): { pieces: Piece[]; persist: boolean } {
  if (raw === null) return { pieces: sampleDay(), persist: true }
  try {
    const parsed = parsePieces(JSON.parse(raw))
    if (!parsed) return { pieces: sampleDay(), persist: true }
    return { pieces: parsed, persist: false }
  } catch {
    return { pieces: sampleDay(), persist: true }
  }
}
