import type { ReactNode } from "react";

/** A whole page with one message and the ways on (error, not found). */
export function MessageScreen({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[70dvh] w-full max-w-sm flex-col items-center justify-center px-4 text-center font-ui text-ink">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimize */}
      <img src="/icons/money-bunny.svg" alt="" width={72} height={72} className="rounded-card" />
      <h1 className="mt-5 text-title">{title}</h1>
      <p className="mt-2 text-body text-muted">{text}</p>
      <div className="mt-6 w-full space-y-1">{children}</div>
    </div>
  );
}
