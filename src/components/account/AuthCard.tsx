import type { ReactNode } from "react";

import { tile } from "@/components/styles";

/** The centered card of the pages in front of the app. */
export function AuthCard({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className={`${tile} w-full max-w-sm sm:p-8`}>
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-lg font-bold text-on-accent"
          >
            €
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-ink">{title}</h1>
            <p className="text-sm text-muted">{text}</p>
          </div>
        </div>
        {children}
      </div>
    </main>
  );
}
