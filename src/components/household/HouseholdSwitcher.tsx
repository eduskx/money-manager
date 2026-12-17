"use client";

import Link from "next/link";
import { useState } from "react";

import type { HouseholdSummary } from "@/lib/household";
import { ROLE_LABEL } from "@/lib/household-roles";
import { createHousehold, switchHousehold } from "@/lib/household-actions";
import { buttonClasses, cx, focusRing, Sheet } from "@/components/ui";
import { IconChevronDown } from "@/components/icons";
import { AvatarStack } from "./AvatarStack";

function memberCount(n: number) {
  return `${n} ${n === 1 ? "Mitglied" : "Mitglieder"}`;
}

/**
 * Household title in the header: avatars, name and a chevron. A tap opens
 * the "Haushalt wählen" sheet from prototype C, with every household, the
 * own role, and the ways to invite or start a new household.
 */
export function HouseholdSwitcher({
  households,
  activeId,
  canInvite,
  canCreate,
}: {
  households: HouseholdSummary[];
  activeId: string;
  canInvite: boolean;
  canCreate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const active = households.find((h) => h.id === activeId) ?? households[0];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cx("-ml-1 flex min-h-12 min-w-0 max-w-full items-center gap-2.5 rounded-field px-1", focusRing)}
      >
        {/* Avatars only in a shared household: alone, they repeat the profile avatar. */}
        {(active?.initials.length ?? 0) > 1 && <AvatarStack initials={active?.initials ?? []} />}
        {/* Not a heading: every page brings its own h1 below the header. */}
        <span className="truncate font-ui text-xl font-extrabold tracking-tight text-ink sm:text-headline">
          {active?.name ?? "Haushalt"}
        </span>
        <IconChevronDown className="h-5 w-5 shrink-0 text-ink" />
        <span className="sr-only">Haushalt wechseln</span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Haushalt wählen">
        <ul className="flex flex-col gap-1">
          {households.map((h) => {
            const selected = h.id === activeId;
            return (
              <li key={h.id}>
                <form action={switchHousehold}>
                  <input type="hidden" name="householdId" value={h.id} />
                  <button
                    type="submit"
                    aria-current={selected ? "true" : undefined}
                    className={cx(
                      "flex min-h-16 w-full items-center gap-3 rounded-[18px] p-3 text-left",
                      "transition-colors duration-(--motion-fast) ease-standard",
                      focusRing,
                      selected ? "bg-accent text-on-accent" : "text-ink hover:bg-sunken",
                    )}
                  >
                    <span className="flex w-[74px] shrink-0">
                      <AvatarStack
                        initials={h.initials.slice(0, 2)}
                        ringClass={selected ? "border-accent" : "border-surface"}
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-bold">{h.name}</span>
                      <span className="block text-caption">
                        {memberCount(h.memberCount)} · du bist {ROLE_LABEL[h.role]}
                      </span>
                    </span>
                  </button>
                </form>
              </li>
            );
          })}
        </ul>

        <div className={cx("mt-3 grid gap-2", canInvite && canCreate && "grid-cols-2")}>
          {canInvite && (
            <Link
              href="/dashboard/haushalt?einladen=1"
              className={buttonClasses({ variant: "outline", block: true, className: "px-3" })}
            >
              Mitglied einladen
            </Link>
          )}
          {canCreate && (
            <form action={createHousehold}>
              <button type="submit" className={buttonClasses({ variant: "outline", block: true, className: "px-3" })}>
                Neuer Haushalt
              </button>
            </form>
          )}
        </div>
        <Link
          href="/dashboard/haushalt"
          className={buttonClasses({ variant: "ghost", block: true, className: "mt-2" })}
        >
          Haushalt verwalten
        </Link>
      </Sheet>
    </>
  );
}
