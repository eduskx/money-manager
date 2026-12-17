"use client";

import { useEffect, useState, useTransition } from "react";

import {
  isPushSubscribed,
  removePushSubscription,
  savePushSubscription,
  sendTestPush,
} from "@/lib/push/actions";
import { currentSubscription, pushSupport, subscribe } from "@/lib/push/browser";
import { Card, cx, focusRing, Switch } from "@/components/ui";

type State = "checking" | "off" | "on" | "denied" | "needs-install" | "unsupported";

const NOTE: Partial<Record<State, string>> = {
  "needs-install":
    "Auf iPhone und iPad geht das nur in der installierten App: in Safari Teilen, dann „Zum Home-Bildschirm“.",
  denied: "Mitteilungen sind für Monatsblick blockiert. Erlaube sie in den Website-Einstellungen deines Browsers.",
  unsupported: "Dieser Browser kann keine Mitteilungen empfangen.",
};

/**
 * Profil → Bankverbindungen: Web Push on THIS device. A subscription belongs
 * to a browser, so the switch shows what this device does; another phone
 * has its own. The server sends nothing else than the consent reminder.
 */
export function PushOptIn({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>("checking");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const support = pushSupport();
      let next: State = support === "supported" ? "off" : support;
      let found: string | null = null;
      if (support === "supported") {
        if (Notification.permission === "denied") next = "denied";
        else {
          const sub = await currentSubscription().catch(() => null);
          if (sub && (await isPushSubscribed(sub.endpoint))) {
            // Keys can rotate; storing again keeps the server current.
            await savePushSubscription(sub.toJSON());
            next = "on";
            found = sub.endpoint;
          }
        }
      }
      if (!cancelled) {
        setState(next);
        setEndpoint(found);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function toggle(on: boolean) {
    setNote(null);
    startTransition(async () => {
      if (on) {
        const sub = await subscribe(publicKey).catch(() => null);
        if (sub === "denied") return setState("denied");
        if (!sub || !(await savePushSubscription(sub.toJSON()))) {
          setNote("Das hat nicht geklappt. Bitte versuch es noch einmal.");
          return;
        }
        setEndpoint(sub.endpoint);
        setState("on");
      } else {
        const sub = await currentSubscription().catch(() => null);
        if (sub) {
          await removePushSubscription(sub.endpoint);
          await sub.unsubscribe().catch(() => false);
        }
        setEndpoint(null);
        setState("off");
      }
    });
  }

  function test() {
    if (!endpoint) return;
    setNote(null);
    startTransition(async () => {
      const ok = await sendTestPush(endpoint);
      setNote(ok ? "Gesendet. Die Mitteilung sollte gleich erscheinen." : "Senden hat nicht geklappt.");
    });
  }

  const switchable = state === "off" || state === "on";

  return (
    <Card className="mt-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p id="push-label" className="text-body font-bold">
            Erinnern, bevor eine Freigabe endet
          </p>
          <p className="text-callout text-muted">Mitteilung auf diesem Gerät, 14, 3 und 1 Tag vorher</p>
        </div>
        <Switch
          aria-labelledby="push-label"
          checked={state === "on"}
          onChange={toggle}
          disabled={!switchable || pending}
        />
      </div>
      {NOTE[state] && <p className="mt-3 border-t border-line pt-3 text-callout text-muted">{NOTE[state]}</p>}
      {state === "on" && (
        <button
          type="button"
          onClick={test}
          disabled={pending}
          className={cx(
            "mt-3 flex min-h-11 w-full items-center border-t border-line pt-3 text-left text-body font-semibold text-accent disabled:opacity-60",
            focusRing,
          )}
        >
          Probe-Mitteilung senden
        </button>
      )}
      <p role="status" aria-live="polite" className={cx("text-callout text-muted", note && "mt-2")}>
        {note}
      </p>
    </Card>
  );
}
