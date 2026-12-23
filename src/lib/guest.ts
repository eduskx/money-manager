import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { Prisma, Section, TagesgeldKind, type SavingsAccountType } from "@prisma/client";

import { PASSWORD_ROUNDS } from "@/lib/credentials";
import { prisma } from "@/lib/prisma";
import { monthlyFromWeekly, weeksOf } from "@/lib/estimate";
import { previousMonth, type HouseholdScope } from "@/lib/month";
import { PERSONAL_NAME, personalHouseholdId } from "@/lib/household-names";
import { buildDemoStatement, DEMO_RULES } from "@/lib/demo-statement";
import { adoptInstallments } from "@/lib/installment-plans";
import { merchantKey } from "@/lib/transaction-rules";
import { storeStatement } from "@/lib/transactions";
import { dayToDate } from "@/lib/savings-deposits";
import { dayInBerlin } from "@/lib/savings-movements";
import { yearMonthInBerlin } from "@/lib/savings-types";

// Der Gast-Modus: ein Klick, keine Registrierung, sofort eine gefüllte App.
//
// Gedacht für Leute, denen Edu die App zeigt (z. B. Recruiter) und die dafür
// keine E-Mail-Adresse hergeben wollen. Ein Gast ist ein ganz normaler Nutzer
// in der DB – nur mit `isGuest = true`, Zufalls-Zugangsdaten und einem
// Verfallsdatum. Dadurch braucht KEINE andere Stelle der App Sonderlogik: Der
// Gast läuft durch dieselben Server-Actions, dieselbe Besitzprüfung und
// dieselbe Monatslogik wie jeder echte Nutzer.

/** Nach so vielen Tagen wird ein Gast-Konto samt Daten gelöscht. */
export const GUEST_TTL_DAYS = 7;

export type GuestCredentials = { email: string; password: string };

// --------------------------------------------------------------------------
// „Dasselbe Gerät = derselbe Gast"
// --------------------------------------------------------------------------
// Das Session-Cookie allein reicht dafür nicht: Meldet sich jemand ab oder
// läuft die Session aus, wäre der nächste Klick auf „Als Gast anmelden" ein
// neues, leeres Konto – die eingetippten Zahlen wären weg, obwohl das Konto
// noch existiert.
//
// Deshalb ein zweites Cookie, das die Zugangsdaten des Gasts behält. Es
// überlebt das Abmelden und führt beim nächsten Klick zurück ins selbe Konto,
// bis dieses nach GUEST_TTL_DAYS gelöscht wird.
//
// Zu den Zugangsdaten im Cookie: Es sind Zufallswerte eines Wegwerf-Kontos,
// die es ohne dieses Cookie nirgends gäbe. Das Cookie ist `httpOnly` (kein
// Zugriff per JavaScript, damit auch nicht über XSS auslesbar), `sameSite`
// und in Produktion `secure`. Wer es hat, ist der Gast – dieselbe Aussage
// trifft auf das Session-Cookie daneben ohnehin schon zu.
const GUEST_COOKIE = "guest_credentials";

async function readGuestCookie(): Promise<GuestCredentials | null> {
  const raw = (await cookies()).get(GUEST_COOKIE)?.value;
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as GuestCredentials).email === "string" &&
      typeof (parsed as GuestCredentials).password === "string"
    ) {
      return parsed as GuestCredentials;
    }
  } catch {
    // Kaputtes Cookie (von Hand verbogen, altes Format) – wie „kein Cookie".
  }
  return null;
}

async function rememberGuest(credentials: GuestCredentials): Promise<void> {
  (await cookies()).set(GUEST_COOKIE, JSON.stringify(credentials), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    // Genauso lang wie das Konto lebt – ein Cookie, das auf ein gelöschtes
    // Konto zeigt, hilft niemandem.
    maxAge: GUEST_TTL_DAYS * 24 * 60 * 60,
  });
}

async function forgetGuest(): Promise<void> {
  (await cookies()).delete(GUEST_COOKIE);
}

/**
 * Findet das Gast-Konto dieses Geräts wieder – falls es eines gibt und es
 * noch existiert.
 *
 * Die Prüfung gegen die DB ist der Punkt: Das Cookie kann auf ein Konto
 * zeigen, das der TTL-Aufräumer inzwischen gelöscht hat. Dann ist es wertlos
 * und fliegt raus, damit ein frisches Konto entstehen kann.
 */
export async function reuseGuest(): Promise<GuestCredentials | null> {
  const credentials = await readGuestCookie();
  if (!credentials) return null;

  const user = await prisma.user.findUnique({
    where: { email: credentials.email },
    select: { isGuest: true },
  });

  if (!user?.isGuest) {
    await forgetGuest();
    return null;
  }
  return credentials;
}

/**
 * Löscht abgelaufene Gäste. Wird beim Anlegen eines neuen Gasts aufgerufen –
 * kein Cron-Job nötig: Wer aufräumt, zahlt dafür, und aufgeräumt wird nur,
 * wenn überhaupt jemand kommt.
 *
 * Monate, Einträge, Spalten und Sparkonten hängen per `onDelete: Cascade` am
 * Haushalt. Deshalb zuerst die Haushalte, deren Mitglieder ausschließlich
 * abgelaufene Gäste sind, dann die Gäste selbst – in einer Transaktion.
 */
export async function deleteExpiredGuests(): Promise<number> {
  const cutoff = new Date(Date.now() - GUEST_TTL_DAYS * 24 * 60 * 60 * 1000);
  const expired = { isGuest: true, createdAt: { lt: cutoff } };

  const [, users] = await prisma.$transaction([
    prisma.household.deleteMany({
      where: {
        memberships: { some: { user: expired }, every: { user: expired } },
      },
    }),
    prisma.user.deleteMany({ where: expired }),
  ]);
  return users.count;
}

// --------------------------------------------------------------------------
// Beispieldaten
// --------------------------------------------------------------------------
// Warum überhaupt? Ein leeres Dashboard zeigt nichts. Wer sich als Gast
// anmeldet und ein blankes Raster sieht, müsste erst selbst Gehalt und
// Fixkosten eintippen, um zu verstehen, was die App kann – das macht in den
// paar Minuten niemand. Die Beispieldaten sind deshalb nicht Beiwerk, sondern
// der Kern des Gast-Modus.
//
// Sie sind bewusst so gewählt, dass jedes Feature sichtbar wird: mehrere
// Ausgaben-Spalten, ein echter Vormonats-Übertrag, eine gespeicherte Formel,
// Sparkonten mit Bewegungen und Rücklagen aus dem Plan, die auf sie zeigen.

type SeedEntry = {
  label: string;
  amount: number;
  formula?: string;
  dueDay?: number;
  /** Fixkosten due every N months in `dueMonth` (and N months apart). */
  repeatMonths?: number;
  dueMonth?: number;
  /** Installments (P7): count and first month. */
  installment?: { count: number; fromYear: number; fromMonth: number };
};
type SeedColumn = {
  name: string;
  entries: SeedEntry[];
  emoji?: string;
  /** The locked Fixkosten category (always fixed amounts). */
  fixed?: boolean;
  /** Richtwert: per week (`weekly`) or the month amount (`monthly`). */
  estimate?: { weekly: number } | { monthly: number };
};
type SeedMonth = {
  year: number | null; // null => Vorlage
  month: number | null;
  isTemplate: boolean;
  income: SeedEntry[];
  columns: SeedColumn[];
  ruecklagen: SeedEntry[];
};

// Die Fixkosten sind in Vorlage und Vormonat gleich – deshalb einmal hier.
const FIXKOSTEN: SeedEntry[] = [
  { label: "Miete", amount: 890, dueDay: 1 },
  { label: "Strom", amount: 62, dueDay: 2 },
  { label: "Internet", amount: 39.99, dueDay: 15 },
  { label: "Handyvertrag", amount: 12.99, dueDay: 20 },
  { label: "Deutschlandticket", amount: 58, dueDay: 28 },
  { label: "Fitnessstudio", amount: 29.9 },
  { label: "Netflix", amount: 13.99, dueDay: 3 },
  { label: "Spotify", amount: 10.99, dueDay: 3 },
];

/**
 * The Fixkosten plus two rare items relative to today (R3): the broadcasting
 * fee every 3 months, due this month, and a yearly liability insurance due in
 * four months, so the sheet shows both "fällig" and "nicht fällig". And a
 * phone bought in 12 installments nine months ago (P7: "Rate 10 von 12").
 */
function fixkosten(now: Date): SeedEntry[] {
  const month = now.getMonth() + 1;
  const start = now.getFullYear() * 12 + now.getMonth() - 9;
  return [
    ...FIXKOSTEN,
    { label: "Rundfunkbeitrag", amount: 55.08, dueDay: 15, repeatMonths: 3, dueMonth: month },
    { label: "Haftpflicht", amount: 89.4, dueDay: 20, repeatMonths: 12, dueMonth: ((month + 3) % 12) + 1 },
    {
      label: "Handy (Ratenkauf)",
      amount: 20,
      dueDay: 20,
      installment: { count: 12, fromYear: Math.floor(start / 12), fromMonth: (start % 12) + 1 },
    },
  ];
}

function demoMonths(): SeedMonth[] {
  const now = new Date();
  const prev = previousMonth(now.getFullYear(), now.getMonth() + 1);

  // Vorlage und aktueller Monat teilen sich denselben Inhalt – so sieht der
  // Gast beim Login einen gefüllten Monat, und die Vorlage passt dazu. (Beide
  // sind jetzt eigenständige Kopien: Die Vorlage wirkt nicht mehr rückwirkend
  // auf bestehende Monate.)
  const templateContent = {
    income: [{ label: "Gehalt", amount: 2450 }],
    columns: [
      { name: "Fixkosten", fixed: true, entries: fixkosten(now) },
      // Richtwerte: groceries about 90 € a week, fun about 100 € a month.
      { name: "Einkäufe / Essen / Leben", emoji: "🛒", entries: [], estimate: { weekly: 90 } },
      { name: "Luxus", emoji: "✨", entries: [], estimate: { monthly: 100 } },
    ],
    ruecklagen: [
      { label: "Tagesgeld", amount: 250 },
      { label: "ETF-Sparplan", amount: 150 },
    ],
  };

  return [
    // Die Vorlage.
    {
      year: null,
      month: null,
      isTemplate: true,
      ...templateContent,
    },

    // Der aktuelle Monat – MUSS mitgeseedet werden, seit Monate nicht mehr
    // automatisch entstehen: Ohne ihn sähe ein Gast nach dem Login nur die
    // leere „Vorlage importieren"-Kachel, und ein leerer Gast zeigt nichts.
    {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      isTemplate: false,
      ...templateContent,
    },

    // Der Vormonat. Er existiert vor allem für EIN Feature: Sein Restbetrag
    // taucht im aktuellen Monat als „Vormonat" auf, ohne irgendwo gespeichert zu
    // sein (er wird gerechnet).
    {
      year: prev.year,
      month: prev.month,
      isTemplate: false,
      income: [{ label: "Gehalt", amount: 2450 }],
      columns: [
        { name: "Fixkosten", fixed: true, entries: fixkosten(now) },
        {
          name: "Einkäufe / Essen / Leben",
          entries: [
            { label: "Woche 1", amount: 102.4 },
            { label: "Woche 2", amount: 88.15 },
            { label: "Woche 3", amount: 96.8 },
            { label: "Woche 4", amount: 110.25 },
          ],
        },
        {
          name: "Luxus",
          entries: [
            { label: "Kino", amount: 24 },
            // Mit Formel: zeigt im Ruhezustand 68,50 – beim Reinklicken
            // erscheint „=42+26,50", wie in Excel.
            { label: "Restaurant", amount: 68.5, formula: "=42+26,50" },
            { label: "Kopfhörer", amount: 79.99 },
          ],
        },
      ],
      ruecklagen: [
        { label: "Tagesgeld", amount: 250 },
        { label: "ETF-Sparplan", amount: 150 },
      ],
    },
  ];
}

async function createMonth(
  tx: Prisma.TransactionClient,
  { householdId, userId }: HouseholdScope,
  seed: SeedMonth,
): Promise<void> {
  const month = await tx.month.create({
    data: {
      householdId,
      userId,
      year: seed.year,
      month: seed.month,
      isTemplate: seed.isTemplate,
    },
  });

  // Einnahmen und Rücklagen hängen direkt am Monat (ohne Spalte) …
  await tx.entry.createMany({
    data: [
      ...seed.income.map((e, i) => ({
        monthId: month.id,
        section: Section.INCOME,
        label: e.label,
        amount: new Prisma.Decimal(e.amount),
        formula: e.formula ?? null,
        dueDay: e.dueDay ?? null,
        position: i,
      })),
      ...seed.ruecklagen.map((e, i) => ({
        monthId: month.id,
        section: Section.RUECKLAGE,
        label: e.label,
        amount: new Prisma.Decimal(e.amount),
        formula: e.formula ?? null,
        dueDay: e.dueDay ?? null,
        position: i,
      })),
    ],
  });

  // … Ausgaben brauchen zusätzlich ihre Spalte. Die muss es vorher geben,
  // deshalb Spalte anlegen und danach ihre Zeilen.
  for (const [i, column] of seed.columns.entries()) {
    const est = column.estimate;
    const created = await tx.expenseColumn.create({
      data: {
        monthId: month.id,
        name: column.name,
        position: i,
        emoji: column.emoji ?? null,
        fixed: column.fixed ?? false,
        ...(est && "weekly" in est
          ? {
              estimateWeekly: new Prisma.Decimal(est.weekly),
              budgetLimit: new Prisma.Decimal(monthlyFromWeekly(est.weekly, weeksOf(seed)).toFixed(2)),
            }
          : est
            ? { budgetLimit: new Prisma.Decimal(est.monthly) }
            : {}),
      },
    });
    if (column.entries.length === 0) continue;
    await tx.entry.createMany({
      data: column.entries.map((e, j) => ({
        monthId: month.id,
        columnId: created.id,
        section: Section.EXPENSE,
        label: e.label,
        amount: new Prisma.Decimal(e.amount),
        formula: e.formula ?? null,
        dueDay: e.dueDay ?? null,
        repeatMonths: e.repeatMonths ?? null,
        dueMonth: e.dueMonth ?? null,
        installmentCount: e.installment?.count ?? null,
        installmentFromYear: e.installment?.fromYear ?? null,
        installmentFromMonth: e.installment?.fromMonth ?? null,
        position: j,
      })),
    });
  }
}

// `month`: when the entry was typed in (1..12 of `year`), so the overview's
// "+250 € im Dez." shows a realistic month instead of the whole seed.
type SavingsSeedEntry = SeedEntry & { month?: number; fromReserve?: boolean };

type SeedBlock = {
  kind: TagesgeldKind;
  name: string;
  year: number | null;
  entries: SavingsSeedEntry[];
};

type SeedAccount = {
  name: string;
  type: SavingsAccountType;
  targetAmount?: number;
  blocks: SeedBlock[];
};

// One account per type, so a guest sees what each type shows on its tile.
function demoSavingsAccounts(year: number): SeedAccount[] {
  return [
    {
      name: "Tagesgeld",
      type: "TAGESGELD",
      blocks: [
        {
          kind: TagesgeldKind.EINNAHMEN,
          name: "Einnahmen",
          year,
          entries: [
            { label: "Übertrag Vorjahr", amount: 4200, month: 1 },
            { label: "Zinsen Q1", amount: 31.4, month: 4 },
            { label: "Zinsen Q2", amount: 33.1, month: 7 },
            // This month's plan reserve "Tagesgeld", paid in (see linkReserves).
            { label: "Tagesgeld", amount: 250, fromReserve: true },
          ],
        },
        {
          kind: TagesgeldKind.AUSGABEN,
          name: "Ausgaben",
          year,
          entries: [
            { label: "Neuer Laptop", amount: 1249, month: 3 },
            { label: "Zahnarzt", amount: 380, month: 9 },
          ],
        },
      ],
    },
    {
      name: "ETF-Depot",
      type: "DEPOT",
      blocks: [
        {
          kind: TagesgeldKind.EINNAHMEN,
          name: "Einnahmen",
          year: year - 1,
          entries: [{ label: "Sparplan", amount: 1800, formula: "=150*12" }],
        },
        {
          kind: TagesgeldKind.EINNAHMEN,
          name: "Einnahmen",
          year,
          entries: [
            { label: "Sparplan", amount: 1650, formula: "=150*11", month: 11 },
            { label: "Einmalzahlung", amount: 500 },
          ],
        },
      ],
    },
    {
      name: "Notgroschen",
      type: "GOAL",
      targetAmount: 3000,
      blocks: [
        {
          kind: TagesgeldKind.EINNAHMEN,
          name: "Einnahmen",
          year,
          entries: [
            { label: "Start", amount: 1000, month: 2 },
            { label: "Rate", amount: 500 },
          ],
        },
      ],
    },
  ];
}

async function createSavingsAccounts(
  tx: Prisma.TransactionClient,
  { householdId, userId }: HouseholdScope,
): Promise<void> {
  const now = new Date();
  const year = now.getFullYear();
  // Never in the future: early in the year the months are clamped to today.
  const typedIn = (month?: number) =>
    month === undefined ? now : new Date(Math.min(now.getTime(), Date.UTC(year, month - 1, 15)));
  const dayOf = (blockYear: number, month?: number) =>
    blockYear === year ? dayToDate(dayInBerlin(typedIn(month))) : new Date(Date.UTC(blockYear, 11, 15));
  // The plan reserves of the current month, by label (linked below).
  const ym = yearMonthInBerlin(now);
  const reserves = await tx.entry.findMany({
    where: { section: Section.RUECKLAGE, month: { householdId, year: ym.year, month: ym.month } },
    select: { id: true, label: true },
  });
  const reserveId = (label: string) => reserves.find((r) => r.label === label)?.id ?? null;

  for (const [position, seed] of demoSavingsAccounts(year).entries()) {
    const account = await tx.savingsAccount.create({
      data: {
        householdId,
        userId,
        name: seed.name,
        type: seed.type,
        targetAmount: seed.targetAmount ? new Prisma.Decimal(seed.targetAmount) : null,
        position,
      },
    });

    // Blocks of the same kind are one block: the depot has entries in two
    // years, which live in the same Einnahmen block.
    const blockIds = new Map<TagesgeldKind, string>();
    for (const block of seed.blocks) {
      let blockId = blockIds.get(block.kind);
      if (!blockId) {
        const created = await tx.tagesgeldBlock.create({
          data: { accountId: account.id, kind: block.kind, name: block.name, position: blockIds.size },
        });
        blockId = created.id;
        blockIds.set(block.kind, blockId);
      }
      await tx.tagesgeldEntry.createMany({
        data: block.entries.map((e, j) => ({
          blockId: blockId as string,
          label: e.label,
          amount: new Prisma.Decimal(e.amount),
          formula: e.formula ?? null,
          year: block.year,
          date: block.year === null ? null : dayOf(block.year, e.month),
          sourceEntryId: e.fromReserve ? reserveId(e.label) : null,
          position: j,
          createdAt: block.year === year ? typedIn(e.month) : new Date(Date.UTC(block.year ?? year, 0, 15)),
        })),
      });
    }

    // Plan reserves of the same name point to this account (S4): "Tagesgeld"
    // to the Tagesgeld, "ETF-Sparplan" to the depot (it waits for a tap).
    const reserveLabel = RESERVE_FOR_ACCOUNT[seed.name];
    if (reserveLabel) {
      await tx.entry.updateMany({
        where: { section: Section.RUECKLAGE, label: reserveLabel, month: { householdId } },
        data: { savingsAccountId: account.id },
      });
    }
  }
}

/** Which plan reserve goes to which demo account. */
const RESERVE_FOR_ACCOUNT: Record<string, string> = { Tagesgeld: "Tagesgeld", "ETF-Depot": "ETF-Sparplan" };

/**
 * Beispiel-Umsätze des aktuellen Monats, eingelesen über den echten
 * CSV-Pfad (Parser, Dedup, Regeln). Die Regeln ordnen das meiste zu; ein
 * paar Umsätze bleiben bei „Zu prüfen", damit der Gast die Inbox sieht.
 */
async function seedTransactions(tx: Prisma.TransactionClient, scope: HouseholdScope) {
  const now = new Date();
  await tx.categoryRule.createMany({
    data: DEMO_RULES.flatMap((r) => {
      const key = merchantKey(r.counterparty, null);
      return key
        ? [{
            householdId: scope.householdId,
            key,
            label: r.counterparty,
            section: r.section,
            columnName: "columnName" in r ? r.columnName : null,
          }]
        : [];
    }),
  });
  await storeStatement(tx, {
    householdId: scope.householdId,
    userId: scope.userId,
    text: buildDemoStatement(now.getFullYear(), now.getMonth() + 1, now),
  });
}

/**
 * Legt ein Gast-Konto samt Beispieldaten an und gibt die Zugangsdaten zurück,
 * damit der Aufrufer den Gast direkt anmelden kann.
 *
 * Die Zugangsdaten sind reine Zufallswerte: Sie existieren nur, weil der
 * Credentials-Provider von Auth.js E-Mail und Passwort verlangt. Niemand
 * bekommt sie zu sehen, und der Gast kann sich damit nicht erneut anmelden.
 * Das Passwort wird trotzdem gehasht gespeichert – nirgends im Klartext.
 *
 * Alles läuft in EINER Transaktion: Ein halb angelegter Gast (Konto ohne
 * Daten) wäre schlimmer als gar keiner.
 */
export async function createGuestUser(): Promise<GuestCredentials> {
  // `.invalid` ist per RFC 2606 dauerhaft für genau solche Fälle reserviert –
  // die Adresse kann also niemals einem echten Postfach gehören.
  const email = `gast-${randomUUID()}@gast.invalid`;
  const password = randomUUID();
  const passwordHash = await bcrypt.hash(password, PASSWORD_ROUNDS);

  await prisma.$transaction(
    async (tx) => {
      const user = await tx.user.create({
        data: { name: "Gast", email, passwordHash, isGuest: true },
      });

      // Der Gast bekommt wie jeder Nutzer einen persönlichen Haushalt; die
      // Beispieldaten gehören dorthin.
      const householdId = personalHouseholdId(user.id);
      await tx.household.create({
        data: {
          id: householdId,
          name: PERSONAL_NAME,
          memberships: { create: { userId: user.id, role: "OWNER" } },
        },
      });
      const scope = { householdId, userId: user.id };

      for (const seed of demoMonths()) {
        await createMonth(tx, scope, seed);
      }
      await adoptInstallments(tx, householdId);
      await createSavingsAccounts(tx, scope);
      await seedTransactions(tx, scope);
    },
    // Großzügig: Das sind rund ein Dutzend Runden zur DB, und Neon liegt
    // nicht nebenan. Der Standard von 5 s wäre knapp.
    { timeout: 20_000 },
  );

  // Damit dasselbe Gerät beim nächsten Mal wieder hier landet.
  await rememberGuest({ email, password });

  return { email, password };
}
