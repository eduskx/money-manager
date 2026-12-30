"use client";

import Link from "next/link";
import { useEffect } from "react";

import { Button, buttonClasses } from "@/components/ui";

import { MessageScreen } from "./MessageScreen";

/**
 * Content of every error.tsx. Reloading beats Next's retry() here: it also
 * helps a page left open across a deployment, whose actions the server no
 * longer knows. Without a connection a reload would end on the browser's own
 * error page, so only then the page retries in place.
 */
export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <MessageScreen title="Das hat nicht geklappt" text="Der Fehler liegt bei uns. Deine gespeicherten Daten sind noch da.">
      <Button block onClick={() => (navigator.onLine ? window.location.reload() : retry())}>
        Neu laden
      </Button>
      <Link href="/dashboard" className={buttonClasses({ variant: "ghost", block: true })}>
        Zum Monat
      </Link>
    </MessageScreen>
  );
}
