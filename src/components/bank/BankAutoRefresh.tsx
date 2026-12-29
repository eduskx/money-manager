"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

import { autoSyncMessage, shouldRefreshOnReturn } from "@/lib/bank/auto-refresh";
import { requestBankSync } from "@/lib/bank/request-sync";
import { Toast, useToast } from "@/components/ui";

// Module state survives client navigation and even leaving and re-entering
// the dashboard, but not a reload or a killed app: exactly a "cold start".
let coldStartSynced = false;

/**
 * Fetches new bank transactions while the member uses the app (see
 * auto-refresh.ts for the rules): once per cold start, and again after the
 * app was in the background for 15 minutes. Never while hidden. Rendered by
 * the dashboard layout only for members with an active bank connection.
 */
export function BankAutoRefresh() {
  const { message, show, hide } = useToast();
  const router = useRouter();
  const hiddenSince = useRef<number | null>(null);
  const running = useRef(false);

  useEffect(() => {
    async function run() {
      if (running.current) return;
      running.current = true;
      try {
        const summary = await requestBankSync(true);
        if (summary && summary.connections > 0) router.refresh();
        const text = autoSyncMessage(summary);
        if (text) show({ text });
      } catch {
        // Offline or deploy in between: the next start tries again.
      } finally {
        running.current = false;
      }
    }

    function onVisibility() {
      if (document.visibilityState === "hidden") {
        hiddenSince.current ??= Date.now();
        return;
      }
      if (!coldStartSynced) {
        // Opened in the background (prerender, new tab): this is the start.
        coldStartSynced = true;
        hiddenSince.current = null;
        void run();
      } else if (shouldRefreshOnReturn(hiddenSince.current, Date.now())) {
        hiddenSince.current = null;
        void run();
      } else {
        hiddenSince.current = null;
      }
    }

    if (!coldStartSynced && document.visibilityState === "visible") {
      coldStartSynced = true;
      void run();
    } else if (document.visibilityState === "hidden") {
      hiddenSince.current = Date.now();
    }

    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [show, router]);

  return <Toast message={message} onDismiss={hide} />;
}
