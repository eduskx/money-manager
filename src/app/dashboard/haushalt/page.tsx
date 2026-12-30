import Link from "next/link";
import { redirect } from "next/navigation";

import { needsSetup } from "@/lib/first-plan-db";
import { getActiveHousehold, loadHouseholdDetails } from "@/lib/household";
import { removeMember, renameHousehold, revokeInvite } from "@/lib/household-actions";
import { householdDisplayName } from "@/lib/household-names";
import { hasRole, ROLE_HINT, ROLE_LABEL } from "@/lib/household-roles";
import { getSessionUser } from "@/lib/user";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { SubmitButton } from "@/components/SubmitButton";
import { EditableHead } from "@/components/EditableHead";
import { AppHeader } from "@/components/shell/AppHeader";
import { HouseholdDangerZone } from "@/components/household/HouseholdDangerZone";
import { InviteSheet } from "@/components/household/InviteSheet";
import { MemberRoleSelect } from "@/components/household/MemberRoleSelect";
import { IconTrash } from "@/components/icons";
import { buttonClasses, Card, cx, focusRing } from "@/components/ui";

const dayMonth = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long" });

// Verwaltung des aktiven Haushalts: Name, Mitglieder und Rollen, offene
// Einladungen, Verlassen und Löschen. Alles hier prüfen die Actions noch
// einmal; die Seite blendet nur aus, was jemand ohnehin nicht darf.
export default async function HouseholdPage({
  searchParams,
}: {
  searchParams: Promise<{ einladen?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const household = await getActiveHousehold(user.id);
  const isOwner = household.role === "OWNER";
  const [{ members, invites }, sp, setupPending] = await Promise.all([
    loadHouseholdDetails(household.id, isOwner),
    searchParams,
    hasRole(household.role, "EDITOR") && needsSetup(household.id),
  ]);
  const canInvite = isOwner && !user.isGuest;
  const name = householdDisplayName(household, members, user.id);

  return (
    <div
      className={cx(
        "mx-auto w-full max-w-xl",
        // Fills the screen down to the tab bar, so "Fertig" sits at the bottom.
        setupPending &&
          "-mb-10 flex min-h-[calc(100dvh-7.5rem-max(1rem,env(safe-area-inset-top))-env(safe-area-inset-bottom))] flex-col lg:mb-0 lg:min-h-0",
      )}
    >
        <AppHeader />

        <div className="mt-6 px-1">
          <h1 className="text-caption font-semibold text-muted">Haushalt</h1>
          {isOwner ? (
            <EditableHead
              id={household.id}
              name={name}
              rename={{ action: renameHousehold, label: "Name des Haushalts" }}
              className="text-title"
            />
          ) : (
            <p className="text-title text-ink">{name}</p>
          )}
          <p className="mt-1 text-callout text-muted">
            Du bist {ROLE_LABEL[household.role]}. {ROLE_HINT[household.role]}.
          </p>
        </div>

        <section aria-labelledby="members-heading" className="mt-6">
          <h2 id="members-heading" className="mx-1 mb-3 text-section">
            Mitglieder · {members.length}
          </h2>
          <Card padding="none">
            <ul className="divide-y divide-line">
              {members.map((m) => {
                const isMe = m.userId === user.id;
                return (
                  <li key={m.membershipId} className="flex min-w-0 items-center gap-3 px-4 py-3">
                    <span
                      aria-hidden
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold"
                    >
                      {m.initial}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold">
                        {m.name}
                        {isMe && <span className="font-normal text-muted"> (du)</span>}
                      </span>
                      {m.email && m.email !== m.name && (
                        <span className="block truncate text-caption text-muted">{m.email}</span>
                      )}
                    </span>
                    {isOwner ? (
                      <MemberRoleSelect
                        membershipId={m.membershipId}
                        role={m.role}
                        memberName={m.name}
                      />
                    ) : (
                      <span className="shrink-0 text-callout text-muted">{ROLE_LABEL[m.role]}</span>
                    )}
                    {isOwner && !isMe && (
                      <form action={removeMember}>
                        <input type="hidden" name="membershipId" value={m.membershipId} />
                        <ConfirmSubmit
                          confirm={{ title: `${m.name} aus „${name}“ entfernen?`, text: "Die Daten des Haushalts bleiben.", action: "Entfernen" }}
                          className={cx(
                            "grid h-11 w-11 place-items-center rounded-full text-muted transition hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-400",
                            focusRing,
                          )}
                        >
                          <IconTrash className="h-5 w-5" />
                          <span className="sr-only">{m.name} entfernen</span>
                        </ConfirmSubmit>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>

        {canInvite && (
          <section aria-labelledby="invite-heading" className="mt-6">
            <h2 id="invite-heading" className="sr-only">
              Einladen
            </h2>
            <InviteSheet
              householdId={household.id}
              householdName={name}
              shareName={householdDisplayName(household, members, null)}
              initiallyOpen={sp.einladen === "1"}
            />
            {invites.length > 0 && (
              <>
                <h3 className="mx-1 mb-3 mt-6 text-section">Offene Einladungen</h3>
                <Card padding="none">
                  <ul className="divide-y divide-line">
                    {invites.map((invite) => (
                      <li key={invite.id} className="flex items-center gap-3 px-4 py-2">
                        <span className="min-w-0 flex-1">
                          <span className="block text-body font-semibold">
                            {ROLE_LABEL[invite.role]}
                          </span>
                          <span className="block text-caption text-muted">
                            gültig bis {dayMonth.format(invite.expiresAt)}
                          </span>
                        </span>
                        <form action={revokeInvite}>
                          <input type="hidden" name="inviteId" value={invite.id} />
                          <SubmitButton
                            className={cx(
                              "min-h-11 rounded-full px-4 text-callout font-semibold text-accent hover:bg-sunken",
                              focusRing,
                            )}
                          >
                            Zurückziehen
                          </SubmitButton>
                        </form>
                      </li>
                    ))}
                  </ul>
                </Card>
              </>
            )}
          </section>
        )}

        {isOwner && user.isGuest && (
          <p className="mx-1 mt-6 text-callout text-muted">
            Im Gast-Modus kannst du niemanden einladen. Dafür brauchst du ein eigenes Konto.
          </p>
        )}

        <div className="mt-8">
          <HouseholdDangerZone
            householdId={household.id}
            householdName={name}
            canLeave={members.length > 1}
            canDelete={isOwner}
          />
        </div>

        {/* A new household starts here (name, invite). Without this button
            nothing says how it goes on: to the guided setup. */}
        {setupPending && (
          <div className="pointer-events-none sticky bottom-[calc(6rem+env(safe-area-inset-bottom))] z-10 mt-auto flex justify-end pt-6 lg:bottom-8">
            <Link
              href="/dashboard/einrichten"
              className={buttonClasses({ size: "lg", className: "pointer-events-auto px-8 shadow-float" })}
            >
              Fertig
            </Link>
          </div>
        )}
    </div>
  );
}
