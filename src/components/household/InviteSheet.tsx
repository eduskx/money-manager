"use client";

import { useActionState, useState } from "react";

import { createInvite, type CreateInviteState } from "@/lib/household-actions";
import { INVITABLE_ROLES, ROLE_HINT, ROLE_LABEL, type InvitableRole } from "@/lib/household-roles";
import { INVITE_TTL_DAYS } from "@/lib/invites";
import { Button, SegmentedControl, Sheet } from "@/components/ui";
import { IconCopy, IconShare } from "@/components/icons";

const ROLE_OPTIONS = INVITABLE_ROLES.map((value) => ({ value, label: ROLE_LABEL[value] }));

/**
 * Invite flow from prototype C: pick a role, create a link, share it through
 * the phone's share sheet (WhatsApp, Signal …) or copy it. The token comes
 * back exactly once; the link is built here from the page's own origin.
 */
export function InviteSheet({
  householdId,
  householdName,
  initiallyOpen,
}: {
  householdId: string;
  householdName: string;
  initiallyOpen: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [role, setRole] = useState<InvitableRole>("EDITOR");
  const [copied, setCopied] = useState(false);
  // Keyed by a counter so "Neuer Link" starts from a clean state.
  const [round, setRound] = useState(0);

  return (
    <>
      <Button block onClick={() => setOpen(true)}>
        Mitglied einladen
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Mitglied einladen">
        <InviteForm
          key={round}
          householdId={householdId}
          householdName={householdName}
          role={role}
          onRole={setRole}
          copied={copied}
          onCopied={setCopied}
          onAgain={() => {
            setCopied(false);
            setRound((r) => r + 1);
          }}
        />
      </Sheet>
    </>
  );
}

function InviteForm({
  householdId,
  householdName,
  role,
  onRole,
  copied,
  onCopied,
  onAgain,
}: {
  householdId: string;
  householdName: string;
  role: InvitableRole;
  onRole: (role: InvitableRole) => void;
  copied: boolean;
  onCopied: (copied: boolean) => void;
  onAgain: () => void;
}) {
  const [state, action, pending] = useActionState<CreateInviteState, FormData>(createInvite, {});
  const link = state.token ? `${window.location.origin}/einladung/${state.token}` : null;

  if (link) {
    // Only rendered after the action ran, so always in the browser.
    const canShare = typeof navigator.share === "function";
    return (
      <div className="font-ui">
        <p className="mx-1 text-callout text-muted">
          Schick den Link an die Person, die du einlädst. Er gilt {INVITE_TTL_DAYS} Tage und
          funktioniert genau einmal.
        </p>
        <label htmlFor="invite-link" className="mx-1 mt-4 block text-caption font-semibold text-muted">
          Einladungs-Link · {ROLE_LABEL[role]}
        </label>
        <input
          id="invite-link"
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="mt-1.5 min-h-12 w-full rounded-field border border-line bg-sunken px-3.5 text-callout text-ink"
        />
        <div className="mt-3 flex gap-2">
          {canShare && (
            <Button
              className="flex-1"
              onClick={() =>
                navigator
                  .share({ title: `Einladung: ${householdName}`, url: link })
                  .catch(() => {})
              }
            >
              <IconShare /> Teilen
            </Button>
          )}
          <Button
            variant={canShare ? "outline" : "primary"}
            className="flex-1"
            onClick={() =>
              navigator.clipboard.writeText(link).then(() => onCopied(true), () => onCopied(false))
            }
          >
            <IconCopy /> {copied ? "Kopiert" : "Kopieren"}
          </Button>
        </div>
        <p role="status" className="sr-only">
          {copied ? "Link kopiert" : ""}
        </p>
        <Button variant="ghost" block className="mt-2" onClick={onAgain}>
          Weiteren Link erstellen
        </Button>
      </div>
    );
  }

  return (
    <form action={action} className="font-ui">
      <input type="hidden" name="householdId" value={householdId} />
      <input type="hidden" name="role" value={role} />
      <p className="mx-1 text-callout text-muted">
        Wer den Link öffnet, meldet sich mit eigenem Konto an und landet in „{householdName}“.
      </p>
      <SegmentedControl
        label="Rolle der eingeladenen Person"
        options={ROLE_OPTIONS}
        value={role}
        onChange={onRole}
        className="mt-4"
      />
      <p className="mx-1 mt-2 text-caption text-muted">{ROLE_HINT[role]}</p>
      {state.error && (
        <p role="alert" className="mx-1 mt-3 text-callout text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <Button type="submit" block className="mt-5" disabled={pending}>
        {pending ? "Erstelle Link …" : "Link erstellen"}
      </Button>
    </form>
  );
}
