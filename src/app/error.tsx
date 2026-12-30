"use client";

import { ErrorScreen } from "@/components/ErrorScreen";

/** Pages outside the dashboard, and the dashboard's own layout. */
export default function RootError(props: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-h-dvh items-center bg-canvas">
      <ErrorScreen {...props} />
    </main>
  );
}
