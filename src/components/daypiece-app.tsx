"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { Check, ListTodo, Moon, Plus, Smartphone, Sun } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import {
  chooseTheme,
  followSystemTheme,
  getClientSnapshot,
  getServerSnapshot,
  refreshStandalone,
  replacePieces,
  subscribeStore,
} from "@/lib/browser-store"
import type { Platform } from "@/lib/install"
import {
  LANE_LABELS,
  LANES,
  LIST_LABELS,
  LISTS,
  createPiece,
  filterPieces,
  groupOpenByLane,
  isBlankTitle,
  openPieces,
  donePieces,
  removePiece,
  stripSamples,
  suggestLane,
  summary,
  togglePiece,
  updatePiece,
  type ListFilter,
  type Piece,
  type PieceDraft,
} from "@/lib/pieces"
import { cn } from "@/lib/utils"

type TabId = "today" | "open" | "done" | "phone"

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

const TABS: Array<{ id: TabId; label: string; icon: typeof Sun }> = [
  { id: "today", label: "Today", icon: Sun },
  { id: "open", label: "Open", icon: ListTodo },
  { id: "done", label: "Done", icon: Check },
  { id: "phone", label: "Phone", icon: Smartphone },
]

const EMPTY_DRAFT: PieceDraft = {
  title: "",
  detail: "",
  lane: "morning",
  list: "personal",
}

function progressCopy(day: ReturnType<typeof summary>): string {
  if (day.total === 0) return "Nothing on the list yet."
  if (day.open === 0) return "All done for today."
  if (day.done === 0) return day.open === 1 ? "1 still open." : `${day.open} still open.`
  const open = day.open === 1 ? "1 still open." : `${day.open} still open.`
  return `${open} ${day.done} of ${day.total} done.`
}

export function DaypieceApp() {
  const snapshot = useSyncExternalStore(subscribeStore, getClientSnapshot, getServerSnapshot)
  const [tab, setTab] = useState<TabId>("today")
  const [listFilter, setListFilter] = useState<ListFilter>("all")
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<PieceDraft>(EMPTY_DRAFT)
  const [titleError, setTitleError] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null)

  const theme = snapshot?.theme
  const followSystem = snapshot !== null && !snapshot.themeExplicit

  useEffect(() => {
    if (!followSystem) return
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => followSystemTheme(media.matches ? "dark" : "light")
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [followSystem])

  useEffect(() => {
    if (!theme) return
    document.documentElement.classList.toggle("dark", theme === "dark")
    document.documentElement.style.colorScheme = theme
    const color = theme === "dark" ? "#2A221C" : "#F4EFE6"
    document.querySelectorAll('meta[name="theme-color"]').forEach((node) => {
      node.setAttribute("content", color)
    })
  }, [theme])

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setInstallEvent(event as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setInstallEvent(null)
      refreshStandalone()
    }
    const onDisplay = () => refreshStandalone()
    window.addEventListener("beforeinstallprompt", onPrompt)
    window.addEventListener("appinstalled", onInstalled)
    const media = window.matchMedia("(display-mode: standalone)")
    media.addEventListener("change", onDisplay)
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt)
      window.removeEventListener("appinstalled", onInstalled)
      media.removeEventListener("change", onDisplay)
    }
  }, [])

  if (!snapshot) return <DaypieceSkeleton />
  const stored = snapshot

  function openCreate() {
    setEditingId(null)
    setDraft({
      title: "",
      detail: "",
      lane: suggestLane(new Date().getHours()),
      list: "personal",
    })
    setTitleError(false)
    setConfirmDelete(false)
    setEditorOpen(true)
  }

  function openEdit(piece: Piece) {
    setEditingId(piece.id)
    setDraft({
      title: piece.title,
      detail: piece.detail,
      lane: piece.lane,
      list: piece.list,
    })
    setTitleError(false)
    setConfirmDelete(false)
    setEditorOpen(true)
  }

  function closeEditor(open: boolean) {
    setEditorOpen(open)
    if (!open) {
      setTitleError(false)
      setConfirmDelete(false)
    }
  }

  function saveDraft() {
    if (isBlankTitle(draft.title)) {
      setTitleError(true)
      return
    }
    if (editingId) {
      replacePieces(updatePiece(stored.pieces, editingId, draft))
    } else {
      replacePieces([...stored.pieces, createPiece({ ...draft, now: Date.now() })])
    }
    setEditorOpen(false)
  }

  function deleteEditing() {
    if (!editingId) return
    replacePieces(removePiece(stored.pieces, editingId))
    setEditorOpen(false)
  }

  async function install() {
    if (!installEvent) return
    try {
      await installEvent.prompt()
      await installEvent.userChoice
    } catch {
      // The browser closed the prompt before a choice.
    } finally {
      setInstallEvent(null)
    }
  }

  function toggle(id: string) {
    replacePieces(togglePiece(stored.pieces, id, Date.now()))
  }

  function clearSample() {
    replacePieces(stripSamples(stored.pieces))
  }

  return (
    <div className={cn("min-h-dvh", theme === "dark" && "dark")}>
      <div className="min-h-dvh bg-[oklch(0.91_0.022_78)] text-foreground dark:bg-[oklch(0.17_0.016_50)] sm:py-6">
        <div className="mx-auto flex h-dvh w-full max-w-md flex-col bg-background sm:h-[min(54rem,calc(100dvh-3rem))] sm:overflow-hidden sm:rounded-[2rem] sm:border sm:border-border sm:shadow-[0_24px_80px_-36px_oklch(0.35_0.05_50/0.55)]">
          <header className="flex items-center justify-between gap-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
            <p className="font-heading text-2xl tracking-tight">Daypiece</p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
                onClick={() => chooseTheme(theme === "dark" ? "light" : "dark")}
              >
                {theme === "dark" ? <Sun /> : <Moon />}
              </Button>
              <Button type="button" className="h-11 min-h-11 gap-1.5 px-4" onClick={openCreate}>
                <Plus />
                Add
              </Button>
            </div>
          </header>

          {snapshot.blocked ? (
            <p
              role="status"
              className="mx-4 mb-2 rounded-2xl border border-border bg-card px-4 py-3 text-sm leading-6"
            >
              This browser is blocking saved data. Your list stays in this tab until you close it.
            </p>
          ) : null}

          <main className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain pb-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
            {tab === "today" ? (
              <TodayPanel pieces={snapshot.pieces} onToggle={toggle} onEdit={openEdit} onClearSample={clearSample} />
            ) : null}
            {tab === "open" ? (
              <OpenPanel
                pieces={snapshot.pieces}
                filter={listFilter}
                onFilter={setListFilter}
                onToggle={toggle}
                onEdit={openEdit}
              />
            ) : null}
            {tab === "done" ? <DonePanel pieces={snapshot.pieces} onToggle={toggle} onEdit={openEdit} /> : null}
            {tab === "phone" ? (
              <PhonePanel
                platform={snapshot.platform}
                standalone={snapshot.standalone}
                canInstall={installEvent !== null}
                onInstall={install}
              />
            ) : null}
          </main>

          <nav
            aria-label="Sections"
            className="grid grid-cols-4 border-t border-border bg-background pb-[max(0.25rem,env(safe-area-inset-bottom))]"
          >
            {TABS.map((item) => {
              const Icon = item.icon
              const selected = tab === item.id
              return (
                <Button
                  key={item.id}
                  type="button"
                  variant="ghost"
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "h-auto min-h-14 flex-col gap-1 rounded-none px-1 text-xs",
                    selected ? "text-primary" : "text-muted-foreground",
                  )}
                  onClick={() => setTab(item.id)}
                >
                  <Icon className="size-5" />
                  {item.label}
                </Button>
              )
            })}
          </nav>
        </div>
      </div>

      <Sheet open={editorOpen} onOpenChange={closeEditor}>
        <SheetContent
          side="bottom"
          className="z-[80] mx-auto max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-border" aria-hidden />
          <SheetHeader className="pr-14">
            <SheetTitle className="font-heading text-2xl">{editingId ? "Edit piece" : "Add a piece"}</SheetTitle>
            <SheetDescription>It stays on this device. A title is required.</SheetDescription>
          </SheetHeader>
          <form
            className="flex flex-col gap-4 px-4 pb-4"
            onSubmit={(event) => {
              event.preventDefault()
              saveDraft()
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="piece-title">Title</Label>
              <Input
                id="piece-title"
                value={draft.title}
                placeholder="What needs doing?"
                autoComplete="off"
                enterKeyHint="done"
                maxLength={160}
                aria-invalid={titleError}
                aria-describedby={titleError ? "title-error" : undefined}
                className="h-11 min-h-11 px-3"
                onChange={(event) => {
                  const title = event.target.value
                  setDraft((current) => ({ ...current, title }))
                  if (!isBlankTitle(title)) setTitleError(false)
                }}
              />
              {titleError ? (
                <p id="title-error" role="alert" className="text-sm text-destructive">
                  Give it a title before saving.
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="piece-note">Note</Label>
              <Textarea
                id="piece-note"
                value={draft.detail}
                placeholder="Optional. Where, when, or why."
                maxLength={500}
                className="min-h-24 px-3 py-3"
                onChange={(event) => {
                  const detail = event.target.value
                  setDraft((current) => ({ ...current, detail }))
                }}
              />
            </div>
            <ChoiceGroup
              label="When"
              value={draft.lane}
              options={LANES.map((lane) => ({ value: lane, label: LANE_LABELS[lane] }))}
              onChange={(lane) => setDraft((current) => ({ ...current, lane }))}
            />
            <ChoiceGroup
              label="List"
              value={draft.list}
              options={LISTS.map((list) => ({ value: list, label: LIST_LABELS[list] }))}
              onChange={(list) => setDraft((current) => ({ ...current, list }))}
            />
            <Button type="submit" className="h-11 min-h-11">
              Save piece
            </Button>
            {editingId ? (
              confirmDelete ? (
                <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4">
                  <p className="text-sm leading-6">Delete this piece? It is removed from this device.</p>
                  <div className="mt-3 flex gap-2">
                    <Button
                      type="button"
                      variant="destructive"
                      className="h-11 min-h-11 flex-1"
                      onClick={deleteEditing}
                    >
                      Delete piece
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11 min-h-11 flex-1"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Keep it
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="destructive"
                  className="h-11 min-h-11"
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete
                </Button>
              )
            ) : null}
          </form>
        </SheetContent>
      </Sheet>
    </div>
  )
}

function DaypieceSkeleton() {
  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex h-dvh w-full max-w-md flex-col px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between">
          <p className="font-heading text-2xl tracking-tight">Daypiece</p>
          <div className="h-11 w-24 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
        </div>
        <div className="mt-8 h-10 w-40 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
        <div className="mt-3 h-4 w-28 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
        <div className="mt-8 flex flex-col gap-3">
          <div className="h-20 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
          <div className="h-20 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
          <div className="h-20 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  )
}

function TodayPanel({
  pieces,
  onToggle,
  onEdit,
  onClearSample,
}: {
  pieces: Piece[]
  onToggle: (id: string) => void
  onEdit: (piece: Piece) => void
  onClearSample: () => void
}) {
  const day = summary(pieces)
  const groups = groupOpenByLane(pieces)
  const hasSample = pieces.some((piece) => piece.sample)
  const now = new Date()
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(now)
  const monthAndDay = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" }).format(now)

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="flex items-end justify-between gap-3">
          <h1 className="font-heading text-4xl leading-none tracking-tight">{weekday}</h1>
          <Badge className="mb-1 h-7 px-3">{day.open} open</Badge>
        </div>
        <p className="mt-2 text-muted-foreground">{monthAndDay}</p>
        <p className="mt-3 text-sm leading-6">{progressCopy(day)}</p>
        {day.total > 0 ? (
          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(day.progress * 100)}
            aria-label="Day progress"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${day.progress * 100}%` }}
            />
          </div>
        ) : null}
      </div>

      {hasSample ? (
        <section className="rounded-2xl border border-border bg-card p-4">
          <Badge variant="outline">Sample</Badge>
          <h2 className="mt-3 font-heading text-2xl tracking-tight">Sample Saturday</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            A stand-in day is already here: stretch before coffee, a design-review reply, dry cleaning on 4th,
            white beans, a call with Maya, an empty-state sketch, and the fiddle-leaf. Clear it when you want the
            day to yourself.
          </p>
          <Button type="button" variant="outline" className="mt-4 h-11 min-h-11 px-4" onClick={onClearSample}>
            Clear sample
          </Button>
        </section>
      ) : null}

      {groups.length === 0 ? (
        <EmptyState
          title={day.total === 0 ? "The day is clear." : "Nothing left open."}
          body={
            day.total === 0
              ? "Add a piece for the morning, or leave the page quiet."
              : "Finished pieces are on Done. Put one back if it is not really finished."
          }
        />
      ) : (
        groups.map((group) => (
          <section key={group.lane} className="flex flex-col gap-2">
            <h2 className="font-heading text-xl tracking-tight">
              {LANE_LABELS[group.lane]}{" "}
              <span className="font-sans text-sm text-muted-foreground">{group.pieces.length}</span>
            </h2>
            {group.pieces.map((piece) => (
              <PieceRow key={piece.id} piece={piece} onToggle={onToggle} onEdit={onEdit} />
            ))}
          </section>
        ))
      )}
    </div>
  )
}

function OpenPanel({
  pieces,
  filter,
  onFilter,
  onToggle,
  onEdit,
}: {
  pieces: Piece[]
  filter: ListFilter
  onFilter: (filter: ListFilter) => void
  onToggle: (id: string) => void
  onEdit: (piece: Piece) => void
}) {
  const visible = filterPieces(openPieces(pieces), filter)
  const filters: Array<{ id: ListFilter; label: string }> = [
    { id: "all", label: "All" },
    ...LISTS.map((list) => ({ id: list, label: LIST_LABELS[list] })),
  ]

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-4xl tracking-tight">Open</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Unfinished pieces, in the order of the day.</p>
      </div>
      <div role="group" aria-label="Filter open pieces" className="flex flex-wrap gap-2">
        {filters.map((item) => (
          <Button
            key={item.id}
            type="button"
            variant={filter === item.id ? "default" : "outline"}
            aria-pressed={filter === item.id}
            className="h-11 min-h-11 rounded-full px-4"
            onClick={() => onFilter(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>
      {visible.length === 0 ? (
        <EmptyState
          title={filter === "all" ? "Nothing unfinished." : `Nothing open under ${LIST_LABELS[filter]}.`}
          body={filter === "all" ? "Check a box when a piece is done, or add a new one." : "Try another list, or add one here."}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {visible.map((piece) => (
            <PieceRow key={piece.id} piece={piece} showLane onToggle={onToggle} onEdit={onEdit} />
          ))}
        </div>
      )}
    </div>
  )
}

function DonePanel({
  pieces,
  onToggle,
  onEdit,
}: {
  pieces: Piece[]
  onToggle: (id: string) => void
  onEdit: (piece: Piece) => void
}) {
  const done = donePieces(pieces)
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-4xl tracking-tight">Done</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Newest first. Put one back if it still needs you.</p>
      </div>
      {done.length === 0 ? (
        <EmptyState title="Nothing finished yet." body="Check the box on a piece and it lands here." />
      ) : (
        <div className="flex flex-col gap-2">
          {done.map((piece) => (
            <PieceRow key={piece.id} piece={piece} showLane putBack onToggle={onToggle} onEdit={onEdit} />
          ))}
        </div>
      )}
    </div>
  )
}

function PhonePanel({
  platform,
  standalone,
  canInstall,
  onInstall,
}: {
  platform: Platform
  standalone: boolean
  canInstall: boolean
  onInstall: () => void
}) {
  const showAndroid = platform === "android" || platform === "desktop"
  const showIphone = platform === "ios" || platform === "desktop"

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-4xl tracking-tight">On your phone</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {standalone
            ? "This is the home-screen app."
            : "This is a browser tab. Add Daypiece to the home screen and it opens like an app."}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={standalone ? "default" : "secondary"}>{standalone ? "Home screen" : "Browser tab"}</Badge>
        <Badge variant="outline">
          {platform === "android" ? "Android" : platform === "ios" ? "iPhone" : "Desktop"}
        </Badge>
      </div>
      {standalone ? <p className="text-sm leading-6">{installedDetail(platform)}</p> : null}
      {canInstall ? (
        <Button type="button" className="h-11 min-h-11 px-4" onClick={onInstall}>
          Install
        </Button>
      ) : null}
      {showAndroid ? <InstallSteps title="Android" steps={ANDROID_STEPS} /> : null}
      {showIphone ? <InstallSteps title="iPhone" steps={IPHONE_STEPS} /> : null}
      {platform === "desktop" ? (
        <p className="text-sm leading-6 text-muted-foreground">
          On a computer, both sets of steps are here. Use the one that matches the phone.
        </p>
      ) : null}
      <p className="text-sm leading-6 text-muted-foreground">Nothing is uploaded. There is no account.</p>
    </div>
  )
}

const ANDROID_STEPS = [
  "Open the Chrome menu.",
  "Tap Install app, or Add to Home screen.",
  "The home-screen app shares Chrome storage. A piece you check off in the tab is the same piece on the home screen.",
]

const IPHONE_STEPS = [
  "Open Daypiece in Safari.",
  "Tap Share, then Add to Home Screen.",
  "The home-screen app keeps its own list, separate from the Safari tab. What you add in Safari does not show up in the home-screen app, and the other way around.",
]

function installedDetail(platform: Platform): string {
  if (platform === "ios") {
    return "This home-screen app keeps its own list, separate from any Daypiece tab still open in Safari."
  }
  if (platform === "android") {
    return "This home-screen app shares its list with Chrome."
  }
  return "You are in the installed app. The list is the one saved for this install."
}

function InstallSteps({ title, steps }: { title: string; steps: string[] }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="font-heading text-2xl tracking-tight">{title}</h2>
      <ol className="mt-3 flex list-none flex-col gap-3">
        {steps.map((step, index) => (
          <li key={step} className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
              {index + 1}
            </span>
            <p className="text-sm leading-6">{step}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

function PieceRow({
  piece,
  showLane = false,
  putBack = false,
  onToggle,
  onEdit,
}: {
  piece: Piece
  showLane?: boolean
  putBack?: boolean
  onToggle: (id: string) => void
  onEdit: (piece: Piece) => void
}) {
  return (
    <article className="flex items-start gap-1 rounded-2xl border border-border bg-card pr-2">
      <button
        type="button"
        role="checkbox"
        aria-checked={piece.done}
        aria-label={piece.done ? `Mark ${piece.title} not done` : `Mark ${piece.title} done`}
        className="m-1 flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        onClick={() => onToggle(piece.id)}
      >
        <span
          className={cn(
            "flex size-7 items-center justify-center rounded-full border-2 border-primary",
            piece.done ? "bg-primary text-primary-foreground" : "bg-transparent",
          )}
        >
          {piece.done ? <Check className="size-4" /> : null}
        </span>
      </button>
      <div className="min-w-0 flex-1 py-2">
        <button type="button" className="w-full min-h-11 rounded-xl px-1 text-left" onClick={() => onEdit(piece)}>
          <span className={cn("block font-medium", piece.done && "text-muted-foreground line-through")}>
            {piece.title}
          </span>
          {piece.detail ? <span className="mt-1 block text-sm leading-5 text-muted-foreground">{piece.detail}</span> : null}
          <span className="mt-2 flex flex-wrap items-center gap-1.5">
            {showLane ? <Badge variant="secondary">{LANE_LABELS[piece.lane]}</Badge> : null}
            <Badge variant="secondary">{LIST_LABELS[piece.list]}</Badge>
            {piece.sample ? <Badge variant="outline">Sample</Badge> : null}
          </span>
        </button>
        {putBack ? (
          <Button type="button" variant="outline" className="mt-2 h-11 min-h-11 w-full" onClick={() => onToggle(piece.id)}>
            Put back
          </Button>
        ) : null}
      </div>
    </article>
  )
}

function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
}) {
  const labelId = `${label.toLowerCase()}-choice`
  return (
    <div className="flex flex-col gap-2">
      <Label id={labelId}>{label}</Label>
      <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-2">
        {options.map((option) => (
          <Button
            key={option.value}
            type="button"
            variant={value === option.value ? "default" : "outline"}
            aria-pressed={value === option.value}
            className="h-11 min-h-11 rounded-full px-4"
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center">
      <p className="font-heading text-2xl tracking-tight">{title}</p>
      <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-muted-foreground">{body}</p>
    </div>
  )
}
