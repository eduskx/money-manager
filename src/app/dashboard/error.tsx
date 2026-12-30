"use client";

import { ErrorScreen } from "@/components/ErrorScreen";

/** Inside the app shell: the tab bar stays, so there is always a way on. */
export default function DashboardError(props: { error: unknown; retry: () => void }) {
  return <ErrorScreen {...props} />;
}
