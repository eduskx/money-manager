import Link from "next/link";

import { buttonClasses } from "@/components/ui";

import { MessageScreen } from "./MessageScreen";

/** Content of every not-found.tsx. */
export function NotFoundScreen() {
  return (
    <MessageScreen title="Hier ist nichts" text="Diese Seite gibt es nicht, oder sie wurde gelöscht.">
      <Link href="/dashboard" className={buttonClasses({ block: true })}>
        Zum Monat
      </Link>
    </MessageScreen>
  );
}
