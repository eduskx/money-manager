import type { Metadata } from "next";
import Link from "next/link";

import { auth } from "@/auth";
import { findOpenAccountInvite } from "@/lib/account-invites";
import { loadInvitePreview } from "@/lib/household";
import { ROLE_INVITE } from "@/lib/household-roles";
import { getSessionUser } from "@/lib/user";
import { AuthCard } from "@/components/account/AuthCard";
import { RegisterForm } from "@/components/account/RegisterForm";
import { AcceptInviteForm } from "@/components/household/AcceptInviteForm";
import { buttonClasses, Card } from "@/components/ui";

// Invite links carry a secret: keep them out of search engines and out of
// the Referer header of anything the page might link to.
export const metadata: Metadata = {
  title: "Einladung · Monatsblick",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const STATE_TEXT = {
  accepted: "Diese Einladung wurde schon angenommen.",
  revoked: "Diese Einladung wurde zurückgezogen.",
  expired: "Diese Einladung ist abgelaufen.",
} as const;

// Öffentlich (nicht unter /dashboard): Wer noch kein Konto hat, soll sehen,
// wohin er eingeladen wird, und sich dann anmelden oder registrieren. Die
// Anmeldung führt über `next` hierher zurück.
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [session, invite] = await Promise.all([auth(), loadInvitePreview(token)]);
  if (!invite) {
    const accountInvite = await findOpenAccountInvite(token);
    if (accountInvite) return <AccountInvite token={token} inviterName={accountInvite.inviterName} />;
  }
  const next = encodeURIComponent(`/einladung/${token}`);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas p-4 font-ui">
      <Card padding="lg" className="w-full max-w-sm">
        <span
          aria-hidden
          className="grid h-14 w-14 place-items-center rounded-[18px] bg-accent text-on-accent"
        >
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
          </svg>
        </span>

        {!invite || invite.state !== "open" ? (
          <>
            <h1 className="mt-4 text-headline">Link ungültig</h1>
            <p className="mt-1.5 text-body text-muted">
              {invite && invite.state !== "open"
                ? STATE_TEXT[invite.state]
                : "Diesen Einladungs-Link gibt es nicht."}{" "}
              Bitte um einen neuen Link.
            </p>
            <Link href="/dashboard" className={buttonClasses({ variant: "outline", block: true, className: "mt-6" })}>
              Zu Monatsblick
            </Link>
          </>
        ) : (
          <>
            <h1 className="mt-4 text-headline">{invite.householdName}</h1>
            <p className="mt-1.5 text-body text-muted">
              {invite.inviterName ?? "Jemand"} lädt dich ein. {ROLE_INVITE[invite.role]}
            </p>
            {session?.user ? (
              <AcceptInviteForm token={token} householdName={invite.householdName} />
            ) : (
              <div className="mt-6 flex flex-col gap-2">
                <Link href={`/register?next=${next}`} className={buttonClasses({ block: true })}>
                  Konto erstellen
                </Link>
                <Link
                  href={`/login?next=${next}`}
                  className={buttonClasses({ variant: "outline", block: true })}
                >
                  Ich habe schon ein Konto
                </Link>
              </div>
            )}
          </>
        )}
      </Card>
    </main>
  );
}

/** A link for an own account: the form is right here. A guest may use it too. */
async function AccountInvite({ token, inviterName }: { token: string; inviterName: string | null }) {
  const user = await getSessionUser();
  const hasAccount = !!user && !user.isGuest;
  return (
    <AuthCard
      title={hasAccount ? "Du hast schon ein Konto" : "Konto erstellen"}
      text={
        hasAccount
          ? "Diesen Link kannst du jemandem ohne Konto schicken."
          : `${inviterName ?? "Jemand"} lädt dich zu Monatsblick ein.`
      }
    >
      {!hasAccount && <RegisterForm next={`/einladung/${token}`} />}
      <p className="mt-4 text-center text-sm">
        <Link
          href={hasAccount ? "/dashboard" : "/login"}
          className="inline-flex min-h-11 items-center px-3 font-medium text-accent hover:underline"
        >
          {hasAccount ? "Zu Monatsblick" : "Ich habe schon ein Konto"}
        </Link>
      </p>
    </AuthCard>
  );
}
