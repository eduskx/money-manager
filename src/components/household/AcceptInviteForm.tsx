"use client";

import { useActionState } from "react";

import { acceptInvite, type HouseholdActionState } from "@/lib/household-actions";
import { Button } from "@/components/ui";

export function AcceptInviteForm({ token, householdName }: { token: string; householdName: string }) {
  const [state, action, pending] = useActionState<HouseholdActionState, FormData>(acceptInvite, {});
  return (
    <form action={action} className="mt-6">
      <input type="hidden" name="token" value={token} />
      {state.error && (
        <p role="alert" className="mb-3 text-callout text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <Button type="submit" block disabled={pending}>
        {pending ? "Trete bei …" : `„${householdName}“ beitreten`}
      </Button>
    </form>
  );
}
