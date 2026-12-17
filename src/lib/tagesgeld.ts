// Logik der Sparkonten: Konten und ihre Blöcke sicherstellen, Einträge laden
// und die Salden berechnen.
//
// Aufbau: Household -> SavingsAccount (z. B. „Tagesgeld") -> TagesgeldBlock ->
// TagesgeldEntry. Die Übersicht liegt unter /dashboard/sparkonten, ein
// einzelnes Konto unter /dashboard/sparkonten/[accountId].
//
// Regeln (vom Nutzer bestätigt):
//   - Saldo ist kumulativ/konto-gesamt über ALLE Jahre.
//   - Einnahmen und Ausgaben werden pro Jahr eingetragen (Jahres-Umschalter),
//     zählen aber mit allen Jahren in den Saldo.
//   - Saldo = Σ Einnahmen − Σ Ausgaben
//   - CUSTOM-Blöcke (ETF, Aktien, Krypto) zählen NICHT in den Saldo.
//   - Since S4 the account page shows both blocks as ONE list of movements
//     (savings-movements.ts / savings-deposits.ts).

import { TagesgeldKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { HouseholdScope } from "@/lib/month";
import {
  accountDeltas,
  accountSubtitle,
  yearMonthInBerlin,
  type DeltaEntry,
  type SavingsAccountType,
} from "@/lib/savings-types";

/**
 * Safety cap for savings accounts per household. For people the number is
 * unlimited (Edu's wish, 2026-12-17); the cap only stops a script or a guest
 * from creating rows without end. The UI does not show it.
 */
export const MAX_SAVINGS_ACCOUNTS = 100;

// The two standard blocks of an account: deposits and withdrawals. (The
// former third block "Rücklagen", money set aside inside the account, is no
// longer created or shown since S4: plan reserves now point to an account.
// Existing rows stay untouched.)
export const STANDARD_BLOCKS: {
  kind: TagesgeldKind;
  name: string;
  position: number;
}[] = [
  { kind: TagesgeldKind.EINNAHMEN, name: "Einnahmen", position: 0 },
  { kind: TagesgeldKind.AUSGABEN, name: "Ausgaben", position: 1 },
];

export type TagesgeldEntryView = {
  id: string;
  label: string;
  amount: number;
  formula: string | null;
  year: number | null;
};

export type TagesgeldBlockView = {
  id: string;
  kind: TagesgeldKind;
  name: string;
  position: number;
  entries: TagesgeldEntryView[];
};

export type SavingsAccountView = {
  id: string;
  name: string;
  position: number;
  type: SavingsAccountType;
  /** Target of a GOAL account; null when not set (or another type). */
  targetAmount: number | null;
};

const ACCOUNT_SELECT = {
  id: true,
  name: true,
  position: true,
  type: true,
  targetAmount: true,
} as const;

function toAccountView(row: {
  id: string;
  name: string;
  position: number;
  type: SavingsAccountType;
  targetAmount: { toString(): string } | null;
}): SavingsAccountView {
  return { ...row, targetAmount: row.targetAmount === null ? null : Number(row.targetAmount) };
}

async function loadBlocks(accountId: string): Promise<TagesgeldBlockView[]> {
  const rows = await prisma.tagesgeldBlock.findMany({
    where: { accountId },
    include: {
      entries: {
        orderBy: [{ year: "desc" }, { position: "asc" }, { createdAt: "asc" }],
      },
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });

  return rows.map((b) => ({
    id: b.id,
    kind: b.kind,
    name: b.name,
    position: b.position,
    entries: b.entries.map((e) => ({
      id: e.id,
      label: e.label,
      amount: Number(e.amount),
      formula: e.formula,
      year: e.year,
    })),
  }));
}

/**
 * Alle Sparkonten des Haushalts. Beim ersten Aufruf wird das Standardkonto
 * „Tagesgeld" angelegt, damit die Übersicht nie leer ist.
 */
export async function getOrCreateSavingsAccounts({
  householdId,
  userId,
}: HouseholdScope): Promise<SavingsAccountView[]> {
  const load = () =>
    prisma.savingsAccount.findMany({
      where: { householdId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: ACCOUNT_SELECT,
    });

  let accounts = await load();
  if (accounts.length === 0) {
    await prisma.savingsAccount.create({
      data: { householdId, userId, name: "Tagesgeld", position: 0 },
    });
    accounts = await load();
  }
  return accounts.map(toAccountView);
}

/** Ein Konto des Haushalts – oder null, wenn es nicht dazugehört/nicht existiert. */
export async function getSavingsAccount(
  householdId: string,
  accountId: string,
): Promise<SavingsAccountView | null> {
  const row = await prisma.savingsAccount.findFirst({
    where: { id: accountId, householdId },
    select: ACCOUNT_SELECT,
  });
  return row ? toAccountView(row) : null;
}

/**
 * Liefert alle Blöcke eines Kontos. Fehlende Standardblöcke werden beim ersten
 * Aufruf angelegt.
 */
export async function getOrCreateTagesgeldBlocks(
  accountId: string,
): Promise<TagesgeldBlockView[]> {
  let blocks = await loadBlocks(accountId);

  const missing = STANDARD_BLOCKS.filter(
    (s) => !blocks.some((b) => b.kind === s.kind),
  );
  if (missing.length > 0) {
    await prisma.tagesgeldBlock.createMany({
      data: missing.map((s) => ({
        accountId,
        kind: s.kind,
        name: s.name,
        position: s.position,
      })),
    });
    blocks = await loadBlocks(accountId);
  }

  return blocks;
}

function sumEntries(entries: { amount: number }[]): number {
  return entries.reduce((total, e) => total + e.amount, 0);
}

function sumKind(blocks: TagesgeldBlockView[], kind: TagesgeldKind): number {
  return blocks
    .filter((b) => b.kind === kind)
    .reduce((total, b) => total + sumEntries(b.entries), 0);
}

export type TagesgeldTotals = {
  einnahmen: number; // alle Jahre
  ausgaben: number;
  saldo: number; // einnahmen − ausgaben
};

export function computeTagesgeldTotals(
  blocks: TagesgeldBlockView[],
): TagesgeldTotals {
  const einnahmen = sumKind(blocks, TagesgeldKind.EINNAHMEN);
  const ausgaben = sumKind(blocks, TagesgeldKind.AUSGABEN);
  return { einnahmen, ausgaben, saldo: einnahmen - ausgaben };
}

// ---------------------------------------------------------------------------
// Übersicht: alle Konten mit ihrem Saldo
// ---------------------------------------------------------------------------

export type SavingsAccountSummary = SavingsAccountView & {
  saldo: number;
  /** The line under the balance on the overview tile (see accountSubtitle). */
  subtitle: string;
};

/**
 * Für die Sparkonten-Übersicht: alle Konten des Haushalts samt Saldo und
 * Untertitel. Lädt die Blöcke aller Konten in EINER Abfrage und summiert sie
 * je Konto.
 */
export async function loadAccountSummaries(
  scope: HouseholdScope,
  now: Date = new Date(),
): Promise<SavingsAccountSummary[]> {
  // Nebeneinander: Die Blöcke hängen zwar an den Konten, gefiltert wird aber
  // über den Haushalt – die Abfrage braucht die Konten-IDs also gar nicht. Legt
  // getOrCreateSavingsAccounts gerade erst ein erstes Konto an, hat das noch
  // keine Blöcke; die Summen unten bauen ohnehin auf `accounts` auf und
  // stimmen dann mit 0.
  const [accounts, blocks] = await Promise.all([
    getOrCreateSavingsAccounts(scope),
    prisma.tagesgeldBlock.findMany({
      where: {
        account: { householdId: scope.householdId },
        kind: { in: [TagesgeldKind.EINNAHMEN, TagesgeldKind.AUSGABEN] },
      },
      select: {
        accountId: true,
        kind: true,
        entries: { select: { amount: true, year: true, createdAt: true, date: true } },
      },
    }),
  ]);

  // Saldo = Σ Einnahmen − Σ Ausgaben (CUSTOM und Rücklagen zählen nicht rein).
  const byAccount = new Map<string, DeltaEntry[]>();
  for (const b of blocks) {
    const sign = b.kind === TagesgeldKind.EINNAHMEN ? 1 : -1;
    const list = byAccount.get(b.accountId) ?? [];
    for (const e of b.entries) {
      list.push({
        sign,
        amount: Number(e.amount),
        year: e.year,
        createdAt: e.createdAt,
        date: e.date ? e.date.toISOString().slice(0, 10) : null,
      });
    }
    byAccount.set(b.accountId, list);
  }

  const today = yearMonthInBerlin(now);
  return accounts.map((a) => {
    const entries = byAccount.get(a.id) ?? [];
    const saldo = entries.reduce((sum, e) => sum + e.sign * e.amount, 0);
    const deltas = accountDeltas(entries, today);
    return {
      ...a,
      saldo,
      subtitle: accountSubtitle({ type: a.type, targetAmount: a.targetAmount, ...deltas, ...today }),
    };
  });
}

/** Number of savings accounts of a household (the last one can't be deleted). */
export function countSavingsAccounts(householdId: string): Promise<number> {
  return prisma.savingsAccount.count({ where: { householdId } });
}

/** Savings accounts a plan reserve can point to (Budget, S4). Creates nothing. */
export type SavingsAccountOption = { id: string; name: string; type: SavingsAccountView["type"] };

export function loadAccountOptions(householdId: string): Promise<SavingsAccountOption[]> {
  return prisma.savingsAccount.findMany({
    where: { householdId },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, type: true },
  });
}
