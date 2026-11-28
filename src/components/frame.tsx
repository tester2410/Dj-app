"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
        <header className="flex items-center justify-between gap-3">
          <Link href="/" className="font-heading text-lg tracking-tight">
            Remix Room
          </Link>
          <ThemeToggle />
        </header>
        <div className="flex flex-1 flex-col py-6">{children}</div>
      </div>
    </div>
  );
}

function ThemeToggle() {
  return (
    <Button
      type="button"
      variant="outline"
      className="h-11 px-3"
      onClick={() => {
        const next = !document.documentElement.classList.contains("dark");
        document.documentElement.classList.toggle("dark", next);
        localStorage.setItem("remix-room-theme", next ? "dark" : "light");
      }}
    >
      Theme
    </Button>
  );
}
