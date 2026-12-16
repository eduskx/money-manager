"use client";

import { useActionState } from "react";
import type { HouseholdRole } from "@prisma/client";

import { changeMemberRole, type HouseholdActionState } from "@/lib/household-actions";
import { ROLE_LABEL } from "@/lib/household-roles";
import { cx, focusRing } from "@/components/ui";

const ROLES: HouseholdRole[] = ["OWNER", "EDITOR", "VIEWER"];

/**
 * Role picker for one member, shown to owners only. A native <select>: on a
 * phone it opens the system picker, it is keyboard- and screen-reader-ready,
 * and a change submits right away.
 */
export function MemberRoleSelect({
  membershipId,
  role,
  memberName,
}: {
  membershipId: string;
  role: HouseholdRole;
  memberName: string;
}) {
  const [state, action, pending] = useActionState<HouseholdActionState, FormData>(
    changeMemberRole,
    {},
  );

  return (
    <form action={action} className="flex flex-col items-end">
      <input type="hidden" name="membershipId" value={membershipId} />
      <select
        name="role"
        defaultValue={role}
        key={role}
        disabled={pending}
        aria-label={`Rolle von ${memberName}`}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className={cx(
          "min-h-11 rounded-full border border-line bg-surface px-3 text-callout font-semibold text-ink",
          focusRing,
        )}
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      {state.error && (
        <p role="alert" className="mt-1 max-w-48 text-right text-caption text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}
