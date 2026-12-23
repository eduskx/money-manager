"use client";

import { useActionState, useState } from "react";

import { createInvite, type CreateInviteState } from "@/lib/household-actions";
import { INVITABLE_ROLES, ROLE_HINT, ROLE_LABEL, type InvitableRole } from "@/lib/household-roles";
import { INVITE_TTL_DAYS } from "@/lib/invite-path";
import { InviteLink } from "@/components/InviteLink";
import { Button, SegmentedControl, Sheet } from "@/components/ui";

const ROLE_OPTIONS = INVITABLE_ROLES.map((value) => ({ value, label: ROLE_LABEL[value] }));

/**
 * Invite flow from prototype C: pick a role, create a link, share it through
 * the phone's share sheet (WhatsApp, Signal …) or copy it. The token comes
 * back exactly once; the link is built here from the page's own origin.
 */
export function InviteSheet({
  householdId,
  householdName,
  shareName,
  initiallyOpen,
}: {
  householdId: string;
  householdName: string;
  /** The name the invited person will see. */
  shareName: string;
  initiallyOpen: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [role, setRole] = useState<InvitableRole>("EDITOR");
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
          shareName={shareName}
          role={role}
          onRole={setRole}
          onAgain={() => setRound((r) => r + 1)}
        />
      </Sheet>
    </>
  );
}

function InviteForm({
  householdId,
  householdName,
  shareName,
  role,
  onRole,
  onAgain,
}: {
  householdId: string;
  householdName: string;
  /** The name the invited person will see. */
  shareName: string;
  role: InvitableRole;
  onRole: (role: InvitableRole) => void;
  onAgain: () => void;
}) {
  const [state, action, pending] = useActionState<CreateInviteState, FormData>(createInvite, {});
  const link = state.token ? `${window.location.origin}/einladung/${state.token}` : null;

  if (link) {
    return (
      <InviteLink
        link={link}
        label={`Einladungs-Link · ${ROLE_LABEL[role]}`}
        shareTitle={`Einladung: ${shareName}`}
        onAgain={onAgain}
      >
        Schick den Link an die Person, die du einlädst. Er gilt {INVITE_TTL_DAYS} Tage und
        funktioniert genau einmal.
      </InviteLink>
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
