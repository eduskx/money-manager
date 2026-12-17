// Zentrale Logik für die Monatsansicht: Beträge parsen, Summen berechnen und
// Monate aus der Vorlage anlegen (inkl. Saldo-Übertrag aus dem Vormonat).
//
// Wichtig: Diese Datei ist KEIN "use server"-Modul. Sie enthält normale
// Server-seitige Funktionen, die aus Server-Komponenten aufgerufen werden.
// Die vom Client aufrufbaren Mutationen liegen in `src/lib/actions.ts`.

import { randomUUID } from "node:crypto";

import { Prisma, Section } from "@prisma/client";
import { prisma } from "@/lib/prisma";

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
  /** Learned merchant key of the booking that pays it. */
  matchKey: string | null;
  /** Money already linked to it this month (positive). 0 in the Vorlage. */
  paid: number;
  /** Rücklagen only: the savings account this reserve goes to. */
  savingsAccountId: string | null;
};

export type ColumnView = {
  id: string;
  name: string;
  position: number;
  /** Optional limit; when set it replaces the sum of the entries as the plan. */
  budgetLimit: number | null;
  entries: EntryView[];
};

// Ein Monat (oder die Vorlage) fürs UI: zwei feste Blöcke plus die frei
// benennbaren Ausgaben-Spalten.
export type MonthView = {
  income: EntryView[];
  ruecklagen: EntryView[];
  columns: ColumnView[];
};

/** Höchstzahl an Ausgaben-Spalten je Monat/Vorlage. */
export const MAX_EXPENSE_COLUMNS = 5;

/**
 * Lädt Einträge und Ausgaben-Spalten eines Monats und baut daraus die
 * Ansicht. Beträge werden dabei von Prisma-Decimal in `number` gewandelt.
 */
export async function loadMonthView(monthId: string): Promise<MonthView> {
  const [rows, columns, linked] = await Promise.all([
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
  ]);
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
      entries: [],
    })),
  };

  const byColumn = new Map(view.columns.map((c) => [c.id, c]));

  for (const r of rows) {
    const entry: EntryView = {
      id: r.id,
      section: r.section,
      columnId: r.columnId,
      label: r.label,
      amount: Number(r.amount),
      formula: r.formula,
      dueDay: r.dueDay,
      matchKey: r.matchKey,
      savingsAccountId: r.savingsAccountId,
      // Bank bookings or the deposit on the savings account, whichever is
      // more: both can describe the same transfer, so they never add up.
      paid: Math.round(Math.max(paid.get(r.id) ?? 0, Number(r.savingsDeposit?.amount ?? 0)) * 100) / 100,
    };
    if (r.section === Section.INCOME) view.income.push(entry);
    else if (r.section === Section.RUECKLAGE) view.ruecklagen.push(entry);
    else if (r.columnId) byColumn.get(r.columnId)?.entries.push(entry);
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
      columns: { create: [{ name: "Fixkosten", position: 0 }] },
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

// Vorlage laden: Spalten + Einträge, beides in Anzeigereihenfolge.
async function loadTemplateContent(templateId: string) {
  return Promise.all([
    prisma.expenseColumn.findMany({
      where: { monthId: templateId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    }),
    prisma.entry.findMany({
      where: { monthId: templateId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    }),
  ]);
}

type TemplateColumn = {
  id: string;
  name: string;
  position: number;
  budgetLimit: Prisma.Decimal | null;
};
type TemplateEntry = {
  section: Section;
  label: string;
  amount: Prisma.Decimal;
  formula: string | null;
  position: number;
  columnId: string | null;
  dueDay: number | null;
  matchKey: string | null;
  savingsAccountId: string | null;
};

/**
 * Baut die Kopier-Daten für einen Ziel-Monat: neue Spalten (mit eigenen IDs)
 * und die Einträge, deren columnId auf die neue Spalte zeigt. Die Zuordnung
 * läuft über `position` – die ist je Monat eindeutig.
 */
function buildCopy(
  targetMonthId: string,
  templateColumns: TemplateColumn[],
  templateEntries: TemplateEntry[],
) {
  const columns = templateColumns.map((c) => ({
    id: randomUUID(),
    monthId: targetMonthId,
    name: c.name,
    position: c.position,
    budgetLimit: c.budgetLimit,
  }));

  const newIdByPosition = new Map(columns.map((c) => [c.position, c.id]));
  const positionByTemplateId = new Map(
    templateColumns.map((c) => [c.id, c.position]),
  );

  const entries = templateEntries.map((e) => {
    const pos = e.columnId != null ? positionByTemplateId.get(e.columnId) : undefined;
    return {
      monthId: targetMonthId,
      section: e.section,
      label: e.label,
      amount: e.amount,
      formula: e.formula,
      position: e.position,
      dueDay: e.dueDay,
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
 * erst, wenn der Nutzer im Dashboard auf „Vorlage importieren" klickt. Bloßes
 * Durchblättern legt nichts mehr an.
 */
export async function getMonth(householdId: string, year: number, month: number) {
  return prisma.month.findUnique({
    where: { householdId_year_month: { householdId, year, month } },
  });
}

/**
 * „Vorlage importieren": Erzeugt den Monat (year/month) aus der Vorlage –
 * inklusive der Ausgaben-Spalten. Existiert er schon (z. B. Doppelklick auf
 * den Import-Knopf), wird er unverändert zurückgegeben.
 *
 * Der „Vormonat"-Übertrag wird NICHT gespeichert, sondern dynamisch berechnet
 * (siehe computeChain) – so bleibt er immer aktuell.
 * Idempotent: bei parallelem Anlegen (P2002) wird der Monat erneut gelesen.
 */
export async function importMonthFromTemplate(
  scope: HouseholdScope,
  year: number,
  month: number,
) {
  const { householdId, userId } = scope;
  const key = { householdId_year_month: { householdId, year, month } };

  const existing = await prisma.month.findUnique({ where: key });
  if (existing) return existing;

  const template = await getOrCreateTemplate(scope);
  const [templateColumns, templateEntries] = await loadTemplateContent(
    template.id,
  );

  try {
    // Alles in einer Transaktion: entweder ganzer Monat oder gar keiner.
    return await prisma.$transaction(async (tx) => {
      const created = await tx.month.create({
        data: { householdId, userId, year, month },
      });
      const copy = buildCopy(created.id, templateColumns, templateEntries);

      if (copy.columns.length > 0) {
        await tx.expenseColumn.createMany({ data: copy.columns });
      }
      if (copy.entries.length > 0) {
        await tx.entry.createMany({ data: copy.entries });
      }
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
};

/** Actual money of a month ("Ist"), positive per section. */
export type ChainActuals = { income: number; expenses: number; ruecklagen: number };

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
  }[],
  carryOver = true,
): Map<string, MonthComputation> {
  const sorted = [...months].sort(
    (a, b) => a.year - b.year || a.month - b.month,
  );

  const result = new Map<string, MonthComputation>();
  let prev: { year: number; month: number; carryOut: number; fromActual: boolean } | null = null;

  for (const m of sorted) {
    const base = computeTotals(m.entries, m.limits);
    const previous = prev; // pro Durchlauf festhalten (bricht Typ-Zirkularität)
    const hasPrev: boolean = carryOver && previous !== null;
    const carry: number = hasPrev && previous !== null ? previous.carryOut : 0;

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
  const months = await prisma.month.findMany({
    where: { householdId, isTemplate: false, year: { not: null }, month: { not: null } },
    include: {
      entries: true,
      columns: { where: { budgetLimit: { not: null } }, select: { id: true, budgetLimit: true } },
    },
  });
  const actuals = await loadClosedActuals(
    householdId,
    months.filter((m) => isClosedMonth(m.year as number, m.month as number, now)).map((m) => m.id),
  );

  return computeChain(
    months.map((m) => ({
      year: m.year as number,
      month: m.month as number,
      entries: m.entries.map((e) => ({
        section: e.section,
        amount: Number(e.amount),
        columnId: e.columnId,
      })),
      limits: limitsOf(
        m.columns.map((c) => ({ id: c.id, budgetLimit: c.budgetLimit === null ? null : Number(c.budgetLimit) })),
      ),
      actuals: actuals.get(m.id) ?? null,
    })),
    carryOver,
  );
}

/** Year and month of a date in Berlin. */
function berlinYearMonth(date: Date): { year: number; month: number } {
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
