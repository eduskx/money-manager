"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/ErrorScreen";

/** Last resort when the root layout itself fails: it replaces <html>, so it brings the styles along. */
export default function GlobalError(props: { error: unknown; retry: () => void }) {
  return (
    <html lang="de">
      <body>
        <title>Fehler · Monatsblick</title>
        <main className="flex min-h-dvh items-center bg-canvas">
          <ErrorScreen {...props} />
        </main>
      </body>
    </html>
  );
}
