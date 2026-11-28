import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { isRunningStandalone, readPlatform } from "./install.ts"
import {
  PIECE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  createPiece,
  donePieces,
  filterPieces,
  groupOpenByLane,
  isBlankTitle,
  openPieces,
  parsePieces,
  piecesFromStorage,
  removePiece,
  sampleDay,
  stripSamples,
  suggestLane,
  summary,
  togglePiece,
  updatePiece,
  type Piece,
} from "./pieces.ts"

const SAMPLE_TITLES = [
  "Stretch before coffee",
  "Design-review reply",
  "Dry cleaning on 4th",
  "Soak white beans",
  "Call Maya about Sunday",
  "Sketch an onboarding empty state",
  "Water the fiddle-leaf",
]

function piece(partial: Partial<Piece> & Pick<Piece, "id" | "title">): Piece {
  return {
    detail: "",
    lane: "morning",
    list: "home",
    done: false,
    createdAt: 0,
    completedAt: null,
    sample: false,
    ...partial,
  }
}

describe("sample day", () => {
  it("seeds a real Saturday and marks every item as a sample", () => {
    const day = sampleDay()
    assert.deepEqual(day.map((item) => item.title), SAMPLE_TITLES)
    assert.equal(day.length, 7)
    assert.ok(day.every((item) => item.sample && !item.done && item.completedAt === null))
  })

  it("is stable unless a clock is passed in", () => {
    assert.deepEqual(sampleDay(), sampleDay())
    const shifted = sampleDay(5_000)
    assert.equal(shifted[0].createdAt, 5_000)
    assert.equal(shifted[1].createdAt, 5_000 + 60_000)
  })
})

describe("create, blank titles, and edits", () => {
  it("trims text and starts unfinished", () => {
    const created = createPiece({
      title: "  Mail the lease  ",
      detail: "  Blue envelope  ",
      lane: "anytime",
      list: "errands",
      id: "lease",
      now: 40,
    })
    assert.equal(created.title, "Mail the lease")
    assert.equal(created.detail, "Blue envelope")
    assert.equal(created.done, false)
    assert.equal(created.sample, false)
    assert.equal(created.completedAt, null)
  })

  it("treats whitespace as a blank title", () => {
    assert.equal(isBlankTitle(""), true)
    assert.equal(isBlankTitle("   "), true)
    assert.equal(isBlankTitle("\n\t"), true)
    assert.equal(isBlankTitle("0"), false)
  })

  it("updates a piece, clears the sample flag, and refuses a blank title", () => {
    const original = sampleDay()
    assert.equal(updatePiece(original, "sample-1", { title: "   ", detail: "nope", lane: "evening", list: "work" }), original)
    const next = updatePiece(original, "sample-1", { title: "  Stretch after coffee  ", detail: "  Five minutes  ", lane: "evening", list: "home" })
    assert.equal(next[0].title, "Stretch after coffee")
    assert.equal(next[0].sample, false)
    assert.equal(original[0].sample, true)
  })

  it("removes only the requested piece", () => {
    const day = sampleDay()
    const next = removePiece(day, "sample-2")
    assert.equal(next.length, 6)
    assert.equal(removePiece(day, "missing"), day)
  })
})

describe("toggle, groups, and lists", () => {
  it("completes and puts a piece back without mutating the input", () => {
    const day = sampleDay()
    const done = togglePiece(day, "sample-1", 80)
    assert.equal(day[0].done, false)
    assert.equal(done[0].done, true)
    assert.equal(done[0].completedAt, 80)
    assert.equal(done[1], day[1])
    const restored = togglePiece(done, "sample-1", 90)
    assert.equal(restored[0].done, false)
    assert.equal(restored[0].completedAt, null)
    assert.equal(togglePiece(day, "missing"), day)
  })

  it("groups open pieces by lane and lists done pieces newest first", () => {
    const pieces = [
      piece({ id: "late", title: "Later", lane: "morning", createdAt: 20 }),
      piece({ id: "early", title: "Early", lane: "morning", createdAt: 10 }),
      piece({ id: "done", title: "Finished stretch", lane: "morning", createdAt: 5, done: true, completedAt: 6 }),
      piece({ id: "any", title: "Whenever", lane: "anytime", createdAt: 1 }),
      piece({ id: "noon", title: "Noon errand", lane: "afternoon", createdAt: 15 }),
    ]
    assert.deepEqual(groupOpenByLane(pieces).map((group) => [group.lane, group.pieces.map((item) => item.id)]), [
      ["morning", ["early", "late"]],
      ["afternoon", ["noon"]],
      ["anytime", ["any"]],
    ])
    let list = [
      createPiece({ title: "A", detail: "", lane: "evening", list: "work", id: "a", now: 1 }),
      createPiece({ title: "B", detail: "", lane: "morning", list: "home", id: "b", now: 2 }),
      createPiece({ title: "C", detail: "", lane: "morning", list: "work", id: "c", now: 3 }),
    ]
    assert.deepEqual(openPieces(list).map((item) => item.id), ["b", "c", "a"])
    list = togglePiece(list, "a", 100)
    list = togglePiece(list, "c", 300)
    list = togglePiece(list, "b", 200)
    assert.deepEqual(donePieces(list).map((item) => item.id), ["c", "b", "a"])
  })

  it("filters by list without changing the source", () => {
    const day = sampleDay()
    const errands = filterPieces(day, "errands")
    assert.deepEqual(errands.map((item) => item.title), ["Dry cleaning on 4th"])
    errands.push(day[0])
    assert.equal(day.length, 7)
    assert.notEqual(filterPieces(day, "all"), day)
  })
})

describe("summary, samples, and storage", () => {
  it("counts progress and strips samples", () => {
    assert.deepEqual(summary([]), { total: 0, open: 0, done: 0, progress: 0 })
    const pieces = togglePiece(togglePiece(sampleDay(), "sample-1", 1), "sample-2", 2)
    assert.equal(summary(pieces).progress, 2 / 7)
    const own = createPiece({ title: "Buy oats", detail: "", lane: "morning", list: "errands", id: "oats", now: 9 })
    assert.deepEqual(stripSamples([...sampleDay(), own]), [own])
  })

  it("seeds an empty browser and keeps a saved empty day", () => {
    assert.equal(PIECE_STORAGE_KEY, "daypiece.v1")
    assert.equal(THEME_STORAGE_KEY, "daypiece.theme")
    const seeded = piecesFromStorage(null)
    assert.equal(seeded.persist, true)
    assert.equal(seeded.pieces.length, 7)
    assert.equal(piecesFromStorage("[]").persist, false)
    assert.deepEqual(piecesFromStorage("[]").pieces, [])
    assert.equal(piecesFromStorage("{").persist, true)
    assert.equal(parsePieces({ title: "nope" }), null)
    assert.equal(parsePieces([{ title: "missing fields" }]), null)
  })

  it("suggests a lane and tells phones apart", () => {
    assert.equal(suggestLane(8), "morning")
    assert.equal(suggestLane(12), "afternoon")
    assert.equal(suggestLane(17), "evening")
    assert.equal(suggestLane(21), "anytime")
    assert.equal(readPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "iPhone", 5), "ios")
    assert.equal(readPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5), "ios")
    assert.equal(readPlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8)", "Linux armv8l", 5), "android")
    assert.equal(readPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0), "desktop")
    assert.equal(isRunningStandalone({ displayModeStandalone: false, iosStandalone: true }), true)
    assert.equal(isRunningStandalone({ displayModeStandalone: false, iosStandalone: false }), false)
  })
})
