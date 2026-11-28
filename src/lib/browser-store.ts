import { isRunningStandalone, readPlatform, type Platform } from "@/lib/install"
import {
  PIECE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  piecesFromStorage,
  type Piece,
} from "@/lib/pieces"

export type ThemeChoice = "light" | "dark"

export type DaypieceSnapshot = {
  pieces: Piece[]
  theme: ThemeChoice
  themeExplicit: boolean
  blocked: boolean
  standalone: boolean
  platform: Platform
}

const CHANGE_EVENT = "daypiece-change"

let snapshot: DaypieceSnapshot | null = null

function systemTheme(): ThemeChoice {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light"
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function readStandalone(): boolean {
  const displayModeStandalone = window.matchMedia("(display-mode: standalone)").matches
  const nav = navigator as Navigator & { standalone?: boolean }
  return isRunningStandalone({
    displayModeStandalone,
    iosStandalone: nav.standalone === true,
  })
}

function loadSnapshot(): DaypieceSnapshot {
  let blocked = false
  let pieces: Piece[] = []
  let theme = systemTheme()
  let themeExplicit = false

  try {
    const raw = localStorage.getItem(PIECE_STORAGE_KEY)
    const loaded = piecesFromStorage(raw)
    pieces = loaded.pieces
    if (loaded.persist) {
      try {
        localStorage.setItem(PIECE_STORAGE_KEY, JSON.stringify(pieces))
      } catch {
        blocked = true
      }
    }
  } catch {
    blocked = true
    pieces = piecesFromStorage(null).pieces
  }

  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === "light" || stored === "dark") {
      theme = stored
      themeExplicit = true
    }
  } catch {
    blocked = true
  }

  return {
    pieces,
    theme,
    themeExplicit,
    blocked,
    standalone: typeof window === "undefined" ? false : readStandalone(),
    platform:
      typeof navigator === "undefined"
        ? "desktop"
        : readPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
  }
}

function commit(next: DaypieceSnapshot) {
  snapshot = next
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

export function subscribeStore(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => window.removeEventListener(CHANGE_EVENT, onChange)
}

export function getClientSnapshot(): DaypieceSnapshot {
  if (!snapshot) snapshot = loadSnapshot()
  return snapshot
}

export function getServerSnapshot(): null {
  return null
}

function writePieces(pieces: Piece[], current: DaypieceSnapshot): DaypieceSnapshot {
  let blocked = current.blocked
  try {
    localStorage.setItem(PIECE_STORAGE_KEY, JSON.stringify(pieces))
  } catch {
    blocked = true
  }
  return { ...current, pieces, blocked }
}

export function replacePieces(pieces: Piece[]) {
  commit(writePieces(pieces, getClientSnapshot()))
}

export function chooseTheme(theme: ThemeChoice) {
  const current = getClientSnapshot()
  let blocked = current.blocked
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    blocked = true
  }
  commit({ ...current, theme, themeExplicit: true, blocked })
}

export function followSystemTheme(theme: ThemeChoice) {
  const current = getClientSnapshot()
  if (current.themeExplicit || current.theme === theme) return
  commit({ ...current, theme })
}

export function refreshStandalone() {
  const current = getClientSnapshot()
  const standalone = readStandalone()
  if (current.standalone === standalone) return
  commit({ ...current, standalone })
}
