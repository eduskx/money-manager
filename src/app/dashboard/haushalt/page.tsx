import Link from "next/link";
import { redirect } from "next/navigation";

import { getActiveHousehold, loadHouseholdDetails } from "@/lib/household";
import { removeMember, renameHousehold, revokeInvite } from "@/lib/household-actions";
import { ROLE_HINT, ROLE_LABEL } from "@/lib/household-roles";
import { getSessionUser } from "@/lib/user";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EditableName } from "@/components/EditableName";
import { HeaderTools } from "@/components/HeaderTools";
import { HouseholdDangerZone } from "@/components/household/HouseholdDangerZone";
import { InviteSheet } from "@/components/household/InviteSheet";
import { MemberRoleSelect } from "@/components/household/MemberRoleSelect";
import { IconChevronLeft, IconTrash } from "@/components/icons";
import { headerIconButton } from "@/components/styles";
import { Card, cx, focusRing } from "@/components/ui";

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
  const [{ members, invites }, sp] = await Promise.all([
    loadHouseholdDetails(household.id, isOwner),
    searchParams,
  ]);
  const canInvite = isOwner && !user.isGuest;

  return (
    <main className="min-h-screen bg-canvas font-ui">
      <div className="mx-auto w-full max-w-xl px-4 py-6 sm:py-8">
        <header className="flex items-center justify-between gap-3">
          <Link href="/dashboard" aria-label="Zurück zur Monatsansicht" className={headerIconButton}>
            <IconChevronLeft />
          </Link>
          <HeaderTools />
        </header>

        <div className="mt-6 px-1">
          <p className="text-caption font-semibold text-muted">Haushalt</p>
          {isOwner ? (
            <EditableName
              id={household.id}
              name={household.name}
              action={renameHousehold}
              ariaLabel="Name des Haushalts"
              className="text-title text-ink"
              iconClassName="text-muted"
            />
          ) : (
            <h1 className="text-title text-ink">{household.name}</h1>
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
                          message={`${m.name} aus „${household.name}“ entfernen? Die Daten des Haushalts bleiben.`}
                          className={cx(
                            "grid h-11 w-11 place-items-center rounded-full text-muted transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400",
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
              householdName={household.name}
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
                          <button
                            type="submit"
                            className={cx(
                              "min-h-11 rounded-full px-4 text-callout font-semibold text-accent hover:bg-sunken",
                              focusRing,
                            )}
                          >
                            Zurückziehen
                          </button>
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
            Im Gast-Modus kannst du niemanden einladen. Registriere dich, um Haushalte zu teilen.
          </p>
        )}

        <div className="mt-8">
          <HouseholdDangerZone
            householdId={household.id}
            householdName={household.name}
            canLeave={members.length > 1}
            canDelete={isOwner}
          />
        </div>
      </div>
    </main>
  );
}
