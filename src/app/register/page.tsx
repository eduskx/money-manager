"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { AuthCard } from "@/components/account/AuthCard";
import { RegisterForm } from "@/components/account/RegisterForm";
import { inviteTokenFromPath } from "@/lib/invite-path";

/** Reached from a household invite. Account links show the form themselves. */
export default function RegisterPage() {
  return (
    <AuthCard title="Konto erstellen" text="Leg los und behalte deine Finanzen im Blick.">
      <Suspense fallback={null}>
        <InvitedForm />
      </Suspense>
      <p className="mt-6 text-center text-sm text-muted">
        Schon registriert?{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Anmelden
        </Link>
      </p>
    </AuthCard>
  );
}

/** Accounts exist by invitation only. The action checks the link itself,
 *  this only spares a visitor without one from filling in the form. */
function InvitedForm() {
  const next = useSearchParams().get("next");
  if (next && inviteTokenFromPath(next)) return <RegisterForm next={next} />;
  return (
    <div className="mt-6">
      <p className="text-sm text-ink">
        Ein Konto bekommst du nur über einen Einladungslink.
      </p>
      <p className="mt-2 text-sm text-muted">
        Nur mal ansehen? Auf der Anmeldeseite kommst du als Gast hinein.
      </p>
    </div>
  );
}
