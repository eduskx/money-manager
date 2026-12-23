// Zentrale Logik für die Monatsansicht: Beträge parsen, Summen berechnen und
// Monate aus der Vorlage anlegen (inkl. Saldo-Übertrag aus dem Vormonat).
//
// Wichtig: Diese Datei ist KEIN "use server"-Modul. Sie enthält normale
// Server-seitige Funktionen, die aus Server-Komponenten aufgerufen werden.
// Die vom Client aufrufbaren Mutationen liegen in `src/lib/actions.ts`.

import { randomUUID } from "node:crypto";

import { Prisma, Section } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { budgetStartOf, isBeforeStart, type BudgetStart } from "@/lib/budget-start";
import { monthlyFromWeekly, weeksInMonth } from "@/lib/estimate";
import { effectivePaid } from "@/lib/entry-match";
import { planColumn, planEntryData } from "@/lib/installment-entry";
import { countsIn, countsInBasis } from "@/lib/recurrence";
import { isPaidOff, monthsBetween, type YearMonth } from "@/lib/installments";

// ---------------------------------------------------------------------------
// Beträge parsen
// ---------------------------------------------------------------------------

// Hinweis: Das Parsen von Betragseingaben (inkl. Rechenformeln wie „=60+30")
// liegt in `src/lib/calc.ts` – das ist client-sicher (ohne Prisma) und wird
// sowohl in den Server-Actions als auch in den Eingabefeldern genutzt.

// ---------------------------------------------------------------------------
// Summen berechnen (die Kernlogik der Excel-Tabelle)
// ---------------------------------------------------------------------------

export type Totals = {
  income: number; // Summe Einnahmen
  ausgaben: number; // Summe über alle Ausgaben-Spalten
  ruecklagen: number; // Summe der Abzüge unter dem Saldo
  restbetrag: number; // income - ausgaben - ruecklagen  (die fette Zahl)
};

// Die Summen je Ausgaben-Spalte stehen in der MonthView (siehe loadMonthView);
// hier interessiert nur die Gesamtsumme aller Ausgaben.
//
// `limits`: Spalten mit eigenem Budget-Limit (columnId -> Limit). Für sie zählt
// das Limit statt der Summe ihrer Einträge – auch wenn sie gar keine haben.
export function computeTotals(
  entries: { section: Section; amount: number; columnId?: string | null }[],
  limits: ReadonlyMap<string, number> = new Map(),
): Totals {
  let income = 0;
  let ausgaben = 0;
  let ruecklagen = 0;

  for (const e of entries) {
    switch (e.section) {
      case Section.INCOME:
        income += e.amount;
        break;
      case Section.EXPENSE:
        if (!(e.columnId && limits.has(e.columnId))) ausgaben += e.amount;
        break;
      case Section.RUECKLAGE:
        ruecklagen += e.amount;
        break;
    }
  }

  for (const limit of limits.values()) ausgaben += limit;

  const restbetrag = income - ausgaben - ruecklagen;
  return { income, ausgaben, ruecklagen, restbetrag };
}

/** The plan of one expense column: its limit if set, else the sum of its entries. */
export function columnPlan(column: { budgetLimit: number | null; entries: { amount: number }[] }): number {
  if (column.budgetLimit !== null) return column.budgetLimit;
  return column.entries.reduce((sum, e) => sum + e.amount, 0);
}

/** Totals of a loaded month or template, limits included. */
export function totalsOfView(view: MonthView): Totals {
  return computeTotals(flattenEntries(view), limitsOf(view.columns));
}

function limitsOf(columns: { id: string; budgetLimit: number | null }[]): Map<string, number> {
  return new Map(
    columns.flatMap((c) => (c.budgetLimit !== null ? [[c.id, c.budgetLimit] as const] : [])),
  );
}

// ---------------------------------------------------------------------------
// Einträge laden (als schlanke, serialisierbare Objekte fürs UI)
// ---------------------------------------------------------------------------

export type EntryView = {
  id: string;
  section: Section;
  columnId: string | null;
  label: string;
  amount: number;
  formula: string | null;
  /** Day of the month it is due, if set. */
  dueDay: number | null;
  /** Due every N months (null = monthly), see recurrence.ts. */
  repeatMonths: number | null;
  /** A calendar month (1..12) it is due in, with repeatMonths. */
  dueMonth: number | null;
  /** Installments (P7, installments.ts): count and first month, else null. */
  installmentCount: number | null;
  installmentFromYear: number | null;
  installmentFromMonth: number | null;
  /** The Rate it belongs to. */
  installmentId: string | null;
  /**
   * This entry follows its Rate (running or later month, Monatsgrundlage):
   * it is edited there, not in the row. Past months keep their own row.
   */
  followsInstallment: boolean;
  /** Learned merchant key of the booking that pays it. */
  matchKey: string | null;
  /** The household's own name for that merchant, if it has one. */
  matchName?: string | null;
  /** Money already linked to it this month (positive). 0 in the Vorlage. */
  paid: number;
  /** Ticked as paid by hand: `paid` is then at least the amount. */
  markedPaid: boolean;
  /** The money really linked (bank or deposit), without the tick by hand. */
  linked: number;
  /** Rücklagen only: the savings account this reserve goes to. */
  savingsAccountId: string | null;
};

export type ColumnView = {
  id: string;
  name: string;
  position: number;
  /** Optional limit; when set it replaces the sum of the entries as the plan. */
  budgetLimit: number | null;
  /** Richtwert per week (budgetLimit then = its month plan). */
  estimateWeekly: number | null;
  /** The Richtwert follows the last weeks' average. */
  estimateAuto: boolean;
  emoji: string | null;
  /** The locked Fixkosten category (always fixed amounts). */
  fixed: boolean;
  /** Entries that count in this month. */
  entries: EntryView[];
  /**
   * Entries not due this month (quarterly, yearly …): they count 0 here and
   * stay out of every total. In the Monatsgrundlage: see countsInBasis.
   */
  notDue: EntryView[];
};

// Ein Monat (oder die Vorlage) fürs UI: zwei feste Blöcke plus die frei
// benennbaren Ausgaben-Spalten.
export type MonthView = {
  income: EntryView[];
  ruecklagen: EntryView[];
  columns: ColumnView[];
};

/**
 * Höchstzahl an Ausgaben-Spalten je Monat/Vorlage. Für Nutzer praktisch
 * unbegrenzt (wie `MAX_SAVINGS_ACCOUNTS`), nur ein Missbrauchs-Deckel.
 */
export const MAX_EXPENSE_COLUMNS = 100;

/**
 * Lädt Einträge und Ausgaben-Spalten eines Monats und baut daraus die
 * Ansicht. Beträge werden dabei von Prisma-Decimal in `number` gewandelt.
 */
export async function loadMonthView(monthId: string, now: Date = new Date()): Promise<MonthView> {
  const [month, rows, columns, linked, ownNames] = await Promise.all([
    prisma.month.findUnique({ where: { id: monthId }, select: { year: true, month: true } }),
    prisma.entry.findMany({
      where: { monthId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      // A reserve paid in on its savings account counts as paid (S4).
      include: { savingsDeposit: { select: { amount: true } } },
    }),
    prisma.expenseColumn.findMany({
      where: { monthId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    }),
    // What the linked transactions paid per entry (see entry-links.ts).
    prisma.transaction.groupBy({
      by: ["entryId", "section"],
      where: { monthId, entryId: { not: null }, ignored: false, currency: "EUR" },
      _sum: { amount: true },
    }),
    // Own merchant names, for "Erkannt an" (the match key is a rule key).
    prisma.merchantName.findMany({
      where: { name: { not: null }, household: { months: { some: { id: monthId } } } },
      select: { key: true, name: true },
    }),
  ]);
  const merchantNames = new Map(ownNames.map((n) => [n.key, n.name]));
  // null = the Monatsgrundlage (no calendar month).
  const at = month?.year != null && month.month != null ? { year: month.year, month: month.month } : null;
  const running = berlinYearMonth(now);
  const paid = new Map<string, number>();
  for (const l of linked) {
    if (!l.entryId || !l.section) continue;
    const signed = Number(l._sum.amount ?? 0);
    // Income counts as booked, spending as −amount (a refund lowers it).
    paid.set(l.entryId, (paid.get(l.entryId) ?? 0) + (l.section === Section.INCOME ? signed : -signed));
  }

  const view: MonthView = {
    income: [],
    ruecklagen: [],
    columns: columns.map((c) => ({
      id: c.id,
      name: c.name,
      position: c.position,
      budgetLimit: c.budgetLimit === null ? null : Number(c.budgetLimit),
      estimateWeekly: c.estimateWeekly === null ? null : Number(c.estimateWeekly),
      estimateAuto: c.estimateAuto,
      emoji: c.emoji,
      fixed: c.fixed,
      entries: [],
      notDue: [],
    })),
  };

  const byColumn = new Map(view.columns.map((c) => [c.id, c]));

  for (const r of rows) {
    // Bank bookings or the deposit on the savings account, whichever is
    // more: both can describe the same transfer, so they never add up.
    const linked =
      Math.round(Math.max(paid.get(r.id) ?? 0, Number(r.savingsDeposit?.amount ?? 0)) * 100) / 100;
    const entry: EntryView = {
      id: r.id,
      section: r.section,
      columnId: r.columnId,
      label: r.label,
      amount: Number(r.amount),
      formula: r.formula,
      dueDay: r.dueDay,
      repeatMonths: r.repeatMonths,
      dueMonth: r.dueMonth,
      installmentCount: r.installmentCount,
      installmentFromYear: r.installmentFromYear,
      installmentFromMonth: r.installmentFromMonth,
      installmentId: r.installmentId,
      followsInstallment: r.installmentId !== null && (at === null || monthsBetween(running, at) >= 0),
      matchKey: r.matchKey,
      matchName: r.matchKey ? (merchantNames.get(r.matchKey) ?? null) : null,
      savingsAccountId: r.savingsAccountId,
      // A tick by hand counts as the full amount.
      paid: effectivePaid(Number(r.amount), linked, r.markedPaid),
      markedPaid: r.markedPaid,
      linked,
    };
    if (r.section === Section.INCOME) view.income.push(entry);
    else if (r.section === Section.RUECKLAGE) view.ruecklagen.push(entry);
    else if (r.columnId) {
      const column = byColumn.get(r.columnId);
      if (!column) continue;
      if (at === null && isPaidOff(r, running)) continue; // about to be removed
      if (at === null ? countsInBasis(r, running) : countsIn(r, at)) column.entries.push(entry);
      else column.notDue.push(entry);
    }
  }

  return view;
}

/** Alle Einträge einer Ansicht flach – praktisch für computeTotals. */
export function flattenEntries(view: MonthView): EntryView[] {
  return [
    ...view.income,
    ...view.ruecklagen,
    ...view.columns.flatMap((c) => c.entries),
  ];
}

// ---------------------------------------------------------------------------
// Vorlage & Monatsanlage
// ---------------------------------------------------------------------------

/**
 * Wer handelt, in welchem Haushalt. `householdId` bestimmt, wem die Daten
 * gehören; `userId` landet nur in der Legacy-Spalte Month.userId (siehe
 * schema.prisma), damit ein Rollback auf den alten Build sie wiederfindet.
 *
 * Die Funktionen hier prüfen KEINE Rechte: Der Aufrufer hat die
 * Mitgliedschaft vorher festgestellt (getActiveHousehold/requireMembership).
 */
export type HouseholdScope = { householdId: string; userId: string };

/**
 * Ob die Vorlage schon etwas enthält. Liest nur, legt (anders als
 * getOrCreateTemplate) nichts an: Die Startseite entscheidet damit, ob sie
 * das Onboarding zeigt.
 */
export async function templateHasEntries(householdId: string): Promise<boolean> {
  const count = await prisma.entry.count({
    where: { month: { householdId, isTemplate: true } },
  });
  return count > 0;
}

/**
 * Genau eine Vorlage pro Haushalt – bei Bedarf anlegen. Eine frische Vorlage
 * startet mit genau einer Ausgaben-Spalte („Fixkosten"); weitere legt der
 * Nutzer selbst an.
 */
export async function getOrCreateTemplate({ householdId, userId }: HouseholdScope) {
  const existing = await prisma.month.findFirst({
    where: { householdId, isTemplate: true },
  });
  if (existing) return existing;
  return prisma.month.create({
    data: {
      householdId,
      userId,
      isTemplate: true,
      columns: { create: [{ name: "Fixkosten", position: 0, fixed: true }] },
    },
  });
}

export function previousMonth(year: number, month: number) {
  return month === 1
    ? { year: year - 1, month: 12 }
    : { year, month: month - 1 };
}

// Latest selectable month (based on the real date, not the month on screen):
// the whole current year is open, i.e. up to December. In December the whole
// next year opens too, so the coming year can be planned ahead.
export function maxSelectableMonth(now: Date = new Date()): { year: number; month: number } {
  const y = now.getFullYear();
  const isDecember = now.getMonth() === 11;
  return { year: isDecember ? y + 1 : y, month: 12 };
}

// true, wenn (year, month) NACH dem Grenz-Monat liegt (also nicht erlaubt).
export function isMonthAfter(
  year: number,
  month: number,
  limit: { year: number; month: number },
): boolean {
  return year > limit.year || (year === limit.year && month > limit.month);
}

// Plan content of a month or the standard plan: columns + entries, in display order.
// A Rate the source lacks (e.g. the Monatsgrundlage was emptied) is added: new
// months take every running Rate over, whatever the source says.
async function loadPlanContent(
  templateId: string,
  db: Prisma.TransactionClient = prisma,
): Promise<[TemplateColumn[], TemplateEntry[]]> {
  const [columns, entries, plans] = await Promise.all([
    db.expenseColumn.findMany({
      where: { monthId: templateId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    }),
    db.entry.findMany({
      where: { monthId: templateId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    }),
    db.installmentPlan.findMany({
      where: { household: { months: { some: { id: templateId } } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const known = new Set(entries.map((e) => e.installmentId));
  const missing = plans.flatMap((plan, i): TemplateEntry[] => {
    const column = known.has(plan.id) ? null : planColumn(columns, plan);
    if (!column) return [];
    return [{ ...planEntryData(plan), section: Section.EXPENSE, columnId: column.id, position: entries.length + i, savingsAccountId: null }];
  });
  return [columns, [...entries, ...missing]];
}

type TemplateColumn = {
  id: string;
  name: string;
  position: number;
  budgetLimit: Prisma.Decimal | null;
  estimateWeekly: Prisma.Decimal | null;
  estimateAuto: boolean;
  parkedLimit: Prisma.Decimal | null;
  parkedWeekly: Prisma.Decimal | null;
  parkedAuto: boolean;
  emoji: string | null;
  fixed: boolean;
};
type TemplateEntry = {
  section: Section;
  label: string;
  amount: Prisma.Decimal;
  formula: string | null;
  position: number;
  columnId: string | null;
  dueDay: number | null;
  repeatMonths: number | null;
  dueMonth: number | null;
  installmentCount: number | null;
  installmentFromYear: number | null;
  installmentFromMonth: number | null;
  installmentId: string | null;
  matchKey: string | null;
  savingsAccountId: string | null;
};

/**
 * Baut die Kopier-Daten für einen Ziel-Monat (aus Vormonat oder Standardplan):
 * neue Spalten (mit eigenen IDs) und die Einträge, deren columnId auf die
 * neue Spalte zeigt. Die Zuordnung läuft über `position` – die ist je Monat
 * eindeutig. Installments already paid off by the target month are left
 * out (P7: they stop by themselves).
 */
function buildCopy(
  targetMonthId: string,
  target: YearMonth,
  templateColumns: TemplateColumn[],
  templateEntries: TemplateEntry[],
) {
  const targetWeeks = weeksInMonth(target.year, target.month);
  const columns = templateColumns.map((c) => ({
    id: randomUUID(),
    monthId: targetMonthId,
    name: c.name,
    position: c.position,
    // A weekly Richtwert gets the month plan of the target month's weeks.
    budgetLimit:
      c.estimateWeekly !== null
        ? new Prisma.Decimal(monthlyFromWeekly(Number(c.estimateWeekly), targetWeeks).toFixed(2))
        : c.budgetLimit,
    estimateWeekly: c.estimateWeekly,
    estimateAuto: c.estimateAuto,
    // A Richtwert parked under "Feste Beträge" travels with the plan.
    parkedLimit:
      c.parkedWeekly !== null
        ? new Prisma.Decimal(monthlyFromWeekly(Number(c.parkedWeekly), targetWeeks).toFixed(2))
        : c.parkedLimit,
    parkedWeekly: c.parkedWeekly,
    parkedAuto: c.parkedAuto,
    emoji: c.emoji,
    fixed: c.fixed,
  }));

  const newIdByPosition = new Map(columns.map((c) => [c.position, c.id]));
  const positionByTemplateId = new Map(
    templateColumns.map((c) => [c.id, c.position]),
  );

  const entries = templateEntries.filter((e) => !isPaidOff(e, target)).map((e) => {
    const pos = e.columnId != null ? positionByTemplateId.get(e.columnId) : undefined;
    return {
      monthId: targetMonthId,
      section: e.section,
      label: e.label,
      amount: e.amount,
      formula: e.formula,
      position: e.position,
      dueDay: e.dueDay,
      repeatMonths: e.repeatMonths,
      dueMonth: e.dueMonth,
      installmentCount: e.installmentCount,
      installmentFromYear: e.installmentFromYear,
      installmentFromMonth: e.installmentFromMonth,
      installmentId: e.installmentId,
      matchKey: e.matchKey,
      savingsAccountId: e.savingsAccountId,
      columnId: pos != null ? (newIdByPosition.get(pos) ?? null) : null,
    };
  });

  return { columns, entries };
}

/**
 * Liefert den Monat (year/month) eines Haushalts – oder null, wenn er noch
 * nicht erzeugt wurde. Bewusst OHNE automatisches Anlegen: Ein Monat entsteht
 * erst, wenn der Nutzer ihn bewusst anlegt (createMonth). Bloßes
 * Durchblättern legt nichts mehr an.
 */
export async function getMonth(householdId: string, year: number, month: number) {
  return prisma.month.findUnique({
    where: { householdId_year_month: { householdId, year, month } },
  });
}

/**
 * The latest existing month BEFORE this one (gaps are skipped, like the
 * carry-over chain): the plan source while the Monatsgrundlage is empty.
 */
export async function findPlanSource(
  householdId: string,
  year: number,
  month: number,
) {
  return prisma.month.findFirst({
    where: {
      householdId,
      isTemplate: false,
      OR: [{ year: { lt: year } }, { year, month: { lt: month } }],
    },
    orderBy: [{ year: "desc" }, { month: "desc" }],
    select: { id: true, year: true, month: true },
  });
}

/** A Monatsgrundlage without entries and amounts has nothing to give: null. */
export async function findMonthBasis(householdId: string) {
  return prisma.month.findFirst({
    where: {
      householdId,
      isTemplate: true,
      OR: [{ entries: { some: {} } }, { columns: { some: { budgetLimit: { gt: 0 } } } }],
    },
    select: { id: true },
  });
}

/** Copies the plan of one month (or the template) into an empty month. */
async function copyPlan(db: Prisma.TransactionClient, sourceId: string, monthId: string, target: YearMonth) {
  const [columns, entries] = await loadPlanContent(sourceId, db);
  const copy = buildCopy(monthId, target, columns, entries);
  if (copy.columns.length > 0) await db.expenseColumn.createMany({ data: copy.columns });
  if (copy.entries.length > 0) await db.entry.createMany({ data: copy.entries });
}

/**
 * Creates the month (year/month) as a copy of the Monatsgrundlage (Edu,
 * 2026-12-23: always, never by choice from the month before). Only while the
 * Monatsgrundlage is empty the latest earlier month is copied instead.
 * Columns, limits, entries, due days and learned merchant keys are copied;
 * the copy is independent afterwards.
 *
 * This is the ONLY way a month comes into existence: by a tap, or by the app
 * once a month is due (month-autofill.ts). Browsing never creates one. The
 * carry-over is never stored (see computeChain). Idempotent: an existing
 * month is returned unchanged, a parallel create (P2002) re-reads.
 */
export async function createMonth(
  scope: HouseholdScope,
  year: number,
  month: number,
  /** autoFilled: the app created it, the month shows a note about it. */
  { autoFilled = false }: { autoFilled?: boolean } = {},
) {
  const { householdId, userId } = scope;
  const key = { householdId_year_month: { householdId, year, month } };

  const existing = await prisma.month.findUnique({ where: key });
  if (existing) return existing;

  const source = (await findMonthBasis(householdId)) ?? (await findPlanSource(householdId, year, month));
  const sourceId = source?.id ?? (await getOrCreateTemplate(scope)).id;

  try {
    // One transaction: the whole month or none.
    return await prisma.$transaction(async (tx) => {
      const created = await tx.month.create({
        data: { householdId, userId, year, month, autoFilled },
      });
      await copyPlan(tx, sourceId, created.id, { year, month });
      return created;
    });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const again = await prisma.month.findUnique({ where: key });
      if (again) return again;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Dynamischer Vormonats-Saldo (berechnet, nicht gespeichert)
// ---------------------------------------------------------------------------

// Das berechnete Ergebnis für einen Monat – inklusive des Übertrags aus dem
// letzten vorhandenen Monat davor. Ändert sich ein früherer Monat, ändern sich
// alle folgenden automatisch mit, weil hier immer frisch gerechnet wird.
export type MonthComputation = Totals & {
  carry: number; // Übertrag (fließt in income ein)
  hasPrev: boolean; // gibt es irgendeinen früheren Monat, aus dem er kommt?
  // Aus welchem Monat der Übertrag stammt. Wichtig für die Anzeige: Ist es
  // NICHT der direkte Kalender-Vormonat (Lücke!), soll die Zeile das sagen –
  // sonst steht da „Vormonat" mit einer Zahl aus einem ganz anderen Monat.
  carryFrom: { year: number; month: number } | null;
  /** The carry comes from what really happened in carryFrom (bank data), not its plan. */
  carryIsActual: boolean;
  /** The carry is the opening balance of the household's start point. */
  carryIsOpening: boolean;
  /** Before the start point: nothing of it carries into the start month. */
  beforeStart: boolean;
  /**
   * The carry was set by hand (`Month.carryOverride`): the computed carry it
   * replaces, else null. Correction = carry − carryComputed.
   */
  carryComputed: number | null;
};

/** Actual money of a month ("Ist"), positive per section. */
export type ChainActuals = { income: number; expenses: number; ruecklagen: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

function monthKey(year: number, month: number): string {
  return `${year}-${month}`;
}

/**
 * Rechnet die Restbeträge einer Monatsreihe der Reihe nach durch und trägt den
 * Restbetrag jeweils in den nächsten VORHANDENEN Monat. Lücken werden
 * übersprungen: Ist der Februar gelöscht, fließt der Januar-Rest in den März.
 * Nichts geht verloren, nur weil ein Monat dazwischen fehlt – seit Monate nur
 * noch per „Vorlage importieren" entstehen, sind Lücken der Normalfall.
 *
 * Abgeschlossene Monate mit Bankdaten (`actuals` gesetzt) geben weiter, was
 * wirklich übrig blieb: ihr Übertrag + Ist-Einnahmen − Ist-Ausgaben −
 * Ist-Rücklagen (Edu, 2026-12-17). Laufende und künftige Monate geben ihren
 * Plan-Rest weiter. Der eigene `restbetrag` eines Monats bleibt der Plan.
 *
 * `carryOver = false`: Der Nutzer hat den Übertrag abgeschaltet – dann steht
 * jeder Monat für sich. Der Schalter greift bewusst HIER und nicht erst in der
 * Anzeige: Sonst würde die Zeile zwar verschwinden, der Übertrag aber weiter
 * in income und restbetrag stecken, und die Zahlen wären falsch.
 */
export function computeChain(
  months: {
    year: number;
    month: number;
    entries: { section: Section; amount: number; columnId?: string | null }[];
    /** Expense columns with a limit (columnId -> limit). */
    limits?: ReadonlyMap<string, number>;
    /** Only for closed months with bank data: what really happened. */
    actuals?: ChainActuals | null;
    /** Carry into this month set by hand; wins over the computed one. */
    carryOverride?: number | null;
  }[],
  carryOver = true,
  start: BudgetStart | null = null,
): Map<string, MonthComputation> {
  const sorted = [...months].sort(
    (a, b) => a.year - b.year || a.month - b.month,
  );

  const result = new Map<string, MonthComputation>();
  let prev: { year: number; month: number; carryOut: number; fromActual: boolean } | null = null;

  let opened = false;
  for (const m of sorted) {
    const base = computeTotals(m.entries, m.limits);
    const beforeStart = isBeforeStart(m, start);
    // The first month from the start point on begins clean (Edu, 2026-12-18):
    // no carry and no opening balance count as income, earlier months are history.
    const isOpening = start !== null && !beforeStart && !opened;
    if (isOpening) opened = true;
    const previous = isOpening ? null : prev; // pro Durchlauf festhalten (bricht Typ-Zirkularität)
    const hasPrev: boolean = !isOpening && carryOver && previous !== null;
    const computed: number = hasPrev && previous !== null ? previous.carryOut : 0;
    // A carry set by hand only replaces a real carry: never the opening
    // month of a start point and never with "Vormonat übertragen" off.
    const override = hasPrev && m.carryOverride != null ? m.carryOverride : null;
    const carry: number = override ?? computed;

    const income = base.income + carry;
    const restbetrag = income - base.ausgaben - base.ruecklagen;

    result.set(monthKey(m.year, m.month), {
      ...base,
      income,
      restbetrag,
      carry,
      hasPrev,
      carryFrom:
        hasPrev && previous !== null
          ? { year: previous.year, month: previous.month }
          : null,
      carryIsActual: hasPrev && previous !== null && previous.fromActual,
      carryIsOpening: isOpening,
      beforeStart,
      carryComputed: override === null ? null : round2(computed),
    });

    const a = m.actuals;
    prev = a
      ? { year: m.year, month: m.month, carryOut: carry + a.income - a.expenses - a.ruecklagen, fromActual: true }
      : { year: m.year, month: m.month, carryOut: restbetrag, fromActual: false };
  }

  return result;
}

/**
 * Lädt alle echten Monate eines Haushalts und liefert die durchgerechnete
 * Kette. In der Seite danach: `chain.get(monthKey(year, month))`.
 */
export async function loadMonthChain(
  householdId: string,
  carryOver = true,
  now: Date = new Date(),
): Promise<Map<string, MonthComputation>> {
  const [months, household] = await Promise.all([
    prisma.month.findMany({
      where: { householdId, isTemplate: false, year: { not: null }, month: { not: null } },
      include: {
        entries: true,
        columns: { where: { budgetLimit: { not: null } }, select: { id: true, budgetLimit: true } },
      },
    }),
    prisma.household.findUnique({
      where: { id: householdId },
      select: { startYear: true, startMonth: true, openingBalance: true },
    }),
  ]);
  const actuals = await loadClosedActuals(
    householdId,
    months.filter((m) => isClosedMonth(m.year as number, m.month as number, now)).map((m) => m.id),
  );

  return computeChain(
    months.map((m) => ({
      year: m.year as number,
      month: m.month as number,
      // Fixed costs not due this month count 0 (Edu's pick A, 2026-12-19).
      entries: m.entries
        .filter((e) => e.section !== Section.EXPENSE || countsIn(e, { year: m.year as number, month: m.month as number }))
        .map((e) => ({
          section: e.section,
          amount: Number(e.amount),
          columnId: e.columnId,
        })),
      limits: limitsOf(
        m.columns.map((c) => ({ id: c.id, budgetLimit: c.budgetLimit === null ? null : Number(c.budgetLimit) })),
      ),
      actuals: actuals.get(m.id) ?? null,
      carryOverride: m.carryOverride === null ? null : Number(m.carryOverride),
    })),
    carryOver,
    household ? budgetStartOf(household) : null,
  );
}

/** Year and month of a date in Berlin. */
export function berlinYearMonth(date: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "numeric" })
    .formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month") };
}

/** Is the month over (before the current month in Berlin)? */
export function isClosedMonth(year: number, month: number, now: Date = new Date()): boolean {
  const today = berlinYearMonth(now);
  return year * 12 + month < today.year * 12 + today.month;
}

/**
 * Actuals of the given months, but only for months with bank data (at
 * least one assigned CSV or bank-sync booking): a month someone only
 * planned, or filled with a few "+" entries, keeps its plan rest.
 * Same rules as loadMonthActuals (EUR only, expenses need a column).
 */
async function loadClosedActuals(
  householdId: string,
  monthIds: string[],
): Promise<Map<string, ChainActuals>> {
  if (monthIds.length === 0) return new Map();
  const assigned = {
    householdId,
    monthId: { in: monthIds },
    ignored: false,
    currency: "EUR",
    OR: [{ section: { in: [Section.INCOME, Section.RUECKLAGE] } }, { section: Section.EXPENSE, columnId: { not: null } }],
  } satisfies Prisma.TransactionWhereInput;
  const [sums, imported] = await Promise.all([
    prisma.transaction.groupBy({ by: ["monthId", "section"], where: assigned, _sum: { amount: true } }),
    prisma.transaction.groupBy({ by: ["monthId"], where: { ...assigned, source: { not: "MANUAL" } } }),
  ]);
  const withBank = new Set(imported.map((r) => r.monthId));
  const result = new Map<string, ChainActuals>();
  for (const row of sums) {
    if (!row.monthId || !row.section || !withBank.has(row.monthId)) continue;
    const a = result.get(row.monthId) ?? { income: 0, expenses: 0, ruecklagen: 0 };
    const signed = Number(row._sum.amount ?? 0);
    // Income counts as booked, spending as −amount (a refund lowers it).
    if (row.section === Section.INCOME) a.income += signed;
    else if (row.section === Section.RUECKLAGE) a.ruecklagen -= signed;
    else a.expenses -= signed;
    result.set(row.monthId, a);
  }
  return result;
}

export { monthKey };

/**
 * Onboarding: writes the guided first plan into the standard plan (template)
 * and creates the given month from it. Only for a household that has never
 * been set up (no month, empty template); otherwise nothing happens and
 * false is returned, so a second submit can't overwrite a real plan.
 */
export async function createFirstPlan(
  scope: HouseholdScope,
  plan: {
    income: { label: string; amount: number };
    categories: { name: string; budgetLimit: number | null }[];
  },
  first: { year: number; month: number },
): Promise<boolean> {
  const template = await getOrCreateTemplate(scope);
  const done = await prisma.$transaction(async (tx) => {
    // Serializes two parallel submits on the same template row.
    await tx.$queryRaw`SELECT id FROM "Month" WHERE id = ${template.id} FOR UPDATE`;
    const [months, entries] = await Promise.all([
      tx.month.count({ where: { householdId: scope.householdId, isTemplate: false } }),
      tx.entry.count({ where: { monthId: template.id } }),
    ]);
    if (months > 0 || entries > 0) return false;

    await tx.expenseColumn.deleteMany({ where: { monthId: template.id } });
    await tx.expenseColumn.createMany({
      data: plan.categories.slice(0, MAX_EXPENSE_COLUMNS).map((c, position) => ({
        monthId: template.id,
        name: c.name,
        position,
        budgetLimit: c.budgetLimit,
        fixed: c.name === "Fixkosten" && c.budgetLimit === null,
      })),
    });
    await tx.entry.create({
      data: {
        monthId: template.id,
        section: "INCOME",
        label: plan.income.label,
        amount: plan.income.amount,
        position: 0,
      },
    });
    return true;
  });
  if (!done) return false;

  await createMonth(scope, first.year, first.month);
  return true;
}

/** What a month without a plan would start with. */
export type MonthPreview = {
  /** The month copied because the Monatsgrundlage is still empty, else null. */
  copiedFrom: YearMonth | null;
  columns: { name: string; emoji: string | null; fixed: boolean; budgetLimit: number | null; plan: number }[];
  totals: Totals;
};

/**
 * The plan `createMonth` would write, without writing it: weekly Richtwerte
 * with the weeks of that month, only the entries that count in it. null when
 * there is nothing to copy.
 */
export async function loadMonthPreview(householdId: string, year: number, month: number): Promise<MonthPreview | null> {
  const basis = await findMonthBasis(householdId);
  const previous = basis ? null : await findPlanSource(householdId, year, month);
  const source = basis ?? previous;
  if (!source) return null;

  const target = { year, month };
  const copy = buildCopy("", target, ...(await loadPlanContent(source.id)));
  const entries = copy.entries.filter((e) => countsIn(e, target)).map((e) => ({ ...e, amount: Number(e.amount) }));
  const columns = copy.columns.map((c) => ({ ...c, budgetLimit: c.budgetLimit === null ? null : Number(c.budgetLimit) }));
  return {
    copiedFrom: previous ? { year: previous.year!, month: previous.month! } : null,
    columns: columns.map(({ id, name, emoji, fixed, budgetLimit }) => ({
      name,
      emoji,
      fixed,
      budgetLimit,
      plan: columnPlan({ budgetLimit, entries: entries.filter((e) => e.columnId === id) }),
    })),
    totals: computeTotals(entries, limitsOf(columns)),
  };
}
