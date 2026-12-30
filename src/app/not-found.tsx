import type { Metadata } from "next";

import { NotFoundScreen } from "@/components/NotFoundScreen";

export const metadata: Metadata = { title: "Seite nicht gefunden · Monatsblick" };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center bg-canvas">
      <NotFoundScreen />
    </main>
  );
}
