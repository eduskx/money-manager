"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/SubmitButton";
import { InviteLink } from "@/components/InviteLink";
import { Button, cx, focusRing, Sheet } from "@/components/ui";
import { createAccountInvite, revokeAccountInvite } from "@/lib/account-invite-actions";
import type { AccountInviteView } from "@/lib/account-invites";
import { INVITE_TTL_DAYS } from "@/lib/invite-path";

/** "Zu Monatsblick einladen" (Edu's pick A, 2026-12-23): a link for an own
 *  account. Inviting into a household lives on the household page. */
export function AccountInviteSheet({
  open,
  onClose,
  invites,
}: {
  open: boolean;
  onClose: () => void;
  invites: AccountInviteView[];
}) {
  // Keyed by a counter so "Weiteren Link erstellen" starts from a clean state.
  const [round, setRound] = useState(0);
  return (
    <Sheet open={open} onClose={onClose} title="Zu Monatsblick einladen">
      {open && <CreateLink key={round} onAgain={() => setRound((r) => r + 1)} />}
      {invites.length > 0 && (
        <section className="mt-6">
          <h3 className="mx-1 text-caption font-bold uppercase tracking-[0.09em] text-muted">Offene Links</h3>
          <ul className="divide-y divide-line">
            {invites.map((invite) => (
              <li key={invite.id} className="flex items-center gap-3 px-1 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold">Noch nicht benutzt</span>
                  <span className="block text-caption text-muted">gilt bis {invite.validUntil}</span>
                </span>
                <form action={revokeAccountInvite}>
                  <input type="hidden" name="inviteId" value={invite.id} />
                  <SubmitButton
                    className={cx(
                      "min-h-11 rounded-full px-3 text-callout font-semibold text-red-700 hover:bg-sunken dark:text-red-400",
                      focusRing,
                    )}
                  >
                    Zurückziehen
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Sheet>
  );
}

function CreateLink({ onAgain }: { onAgain: () => void }) {
  const [state, action, pending] = useActionState(createAccountInvite, {});
  const text = `Wer den Link öffnet, kann sich ein eigenes Konto anlegen. Deine Zahlen sieht die Person nicht. Der Link gilt ${INVITE_TTL_DAYS} Tage und für ein Konto.`;

  if (state.token) {
    return (
      <InviteLink
        link={`${window.location.origin}/einladung/${state.token}`}
        label="Dein Link"
        shareTitle="Einladung zu Monatsblick"
        onAgain={onAgain}
      >
        {text}
      </InviteLink>
    );
  }
  return (
    <form action={action} className="font-ui">
      <p className="mx-1 text-callout text-muted">{text}</p>
      {state.error && (
        <p role="alert" className="mx-1 mt-3 text-callout text-red-700 dark:text-red-400">
          {state.error}
        </p>
      )}
      <Button type="submit" block className="mt-5" disabled={pending}>
        {pending ? "Erstelle Link …" : "Link erstellen"}
      </Button>
    </form>
  );
}
