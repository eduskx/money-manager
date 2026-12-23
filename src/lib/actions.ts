"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { randomUUID } from "node:crypto";

import { Prisma, Section, TransactionSource, type FreeAmountPeriod, type Palette } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { normalizeRecurrence } from "@/lib/recurrence";
import { isInstallment, normalizeInstallment } from "@/lib/installments";
import { adoptInstallments, followEntry } from "@/lib/installment-plans";

import { prisma } from "@/lib/prisma";
import { auth, signIn, signOut } from "@/auth";
import { parseAmount, parseMoney, readAmountInput } from "@/lib/calc";
import { manualBookingDate, parseQuickEntry, type QuickAddState } from "@/lib/quick-add";
import {
  berlinYearMonth,
  createFirstPlan,
  createMonth,
  isMonthAfter,
  maxSelectableMonth,
} from "@/lib/month";
import { keepDeleted } from "@/lib/month-autofill";
import { MAX_SAVINGS_ACCOUNTS } from "@/lib/tagesgeld";
import { FIRST_PLAN_INCOME_LABEL, parseFirstPlan, type FirstPlanState } from "@/lib/first-plan";
import {
  isSavingsAccountType,
  MAX_SAVINGS_TARGET,
  SAVINGS_TYPE_INFO,
  type SavingsAccountType,
} from "@/lib/savings-types";
import { dayToDate, movementBlockId } from "@/lib/savings-deposits";
import { dayInBerlin } from "@/lib/savings-movements";
import { categorizeInbox } from "@/lib/transactions";
import { monthlyFromWeekly, switchEstimateMode, weeksOf } from "@/lib/estimate";
import { refreshAutoEstimates } from "@/lib/estimate-db";
import { isSingleEmoji } from "@/lib/emoji";
import { linkEntries } from "@/lib/entry-links";
import {
  deleteSoleHouseholds,
  getActiveHousehold,
  handOverOwnership,
  loadInvitePreview,
  lockHousehold,
  memberOf,
  type HouseholdAccess,
} from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { isPalette } from "@/lib/palette";
import { createInvitedUser, findOpenAccountInvite } from "@/lib/account-invites";
import { keepLinkedBookings } from "@/lib/entry-delete";
import { isFreeAmountPeriod } from "@/lib/free-amount";
import { inviteTokenFromPath, safeNextPath } from "@/lib/invite-path";
import {
  createGuestUser,
  deleteExpiredGuests,
  reuseGuest,
  type GuestCredentials,
} from "@/lib/guest";
import { CHECK_INPUT, INVITE_NEEDED, PASSKEY_FAILED, TOO_MANY_ATTEMPTS, WRONG_PASSWORD } from "@/lib/messages";
import { prepareSessionEnd } from "@/lib/bank/sync";
import { confirmPassword, passwordChange, PASSWORD_ROUNDS } from "@/lib/credentials";
import { openSession } from "@/lib/open-session";
import { checkPasskey } from "@/lib/passkeys";
import { newPasswordSchema } from "@/lib/password-rules";
import { emailSchema } from "@/lib/email";
import { PASSWORD_CHANGED_HREF } from "@/lib/settings-tabs";
import { currentVisitor, takeAttempt } from "@/lib/rate-limit";

// ---------------------------------------------------------------------------
// Registrierung
// ---------------------------------------------------------------------------

const RegisterSchema = z.object({
  name: z.string().trim().min(1, "Bitte gib einen Namen an."),
  email: emailSchema,
  password: newPasswordSchema,
});

export async function register(
  _prevState: string | undefined,
  formData: FormData,
): Promise<string | undefined> {
  const parsed = RegisterSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return parsed.error.issues[0]?.message ?? CHECK_INPUT;
  }

  const { name, email, password } = parsed.data;

  // Counted before both lookups below.
  const allowed =
    (await takeAttempt("registerIp", await currentVisitor())) && (await takeAttempt("registerAll"));
  if (!allowed) return TOO_MANY_ATTEMPTS;

  // Accounts exist by invitation only, and this check comes before the address
  // lookup: a stranger must not learn whether an address has an account.
  const token = inviteTokenFromPath(formData.get("next"));
  if (!token) return INVITE_NEEDED;
  const joinsHousehold = (await loadInvitePreview(token))?.state === "open";
  if (!joinsHousehold && !(await findOpenAccountInvite(token))) return INVITE_NEEDED;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return "Diese E-Mail-Adresse ist bereits registriert.";
  }

  const passwordHash = await bcrypt.hash(password, PASSWORD_ROUNDS);
  const data = { name, email, passwordHash };
  if (joinsHousehold) await prisma.user.create({ data });
  else if (!(await createInvitedUser(token, data))) return INVITE_NEEDED;

  // Direkt einloggen. Wer in einen Haushalt eingeladen ist, geht zurück zur
  // Einladung und nimmt sie an; ein Konto-Link ist hier schon verbraucht.
  await signIn("credentials", {
    email,
    password,
    redirectTo: joinsHousehold ? safeNextPath(formData.get("next")) : "/dashboard",
  });
}

// ---------------------------------------------------------------------------
// Gast-Login
// ---------------------------------------------------------------------------

// Legt ein Gast-Konto mit Beispieldaten an und meldet direkt damit an.
// Nimmt bewusst keine Parameter: Der Knopf schickt nichts mit, es gibt nichts
// zu validieren. Bei Erfolg endet der Aufruf in einem Redirect aufs Dashboard,
// im Fehlerfall kommt eine Meldung zurück.
export async function loginAsGuest(): Promise<string | undefined> {
  let credentials: GuestCredentials;

  try {
    // Kennt dieses Gerät schon ein Gast-Konto, das es noch gibt? Dann dorthin
    // zurück – der Gast findet seine Zahlen wieder, statt neu anzufangen.
    const existing = await reuseGuest();

    if (existing) {
      credentials = existing;
    } else {
      // Erst aufräumen, dann anlegen. Der neue Gast zahlt für die alten – so
      // braucht es keinen Cron-Job, und aufgeräumt wird nur, wenn jemand
      // kommt. Bewusst nur in diesem Zweig: Wer bloß zu seinem Konto
      // zurückkehrt, soll nicht die Aufräum-Runde bezahlen.
      const allowed =
        (await takeAttempt("guestIp", await currentVisitor())) && (await takeAttempt("guestAll"));
      if (!allowed) return TOO_MANY_ATTEMPTS;
      await deleteExpiredGuests();
      credentials = await createGuestUser();
    }
  } catch (error) {
    console.error("Gast-Zugang fehlgeschlagen:", error);
    return "Der Gast-Zugang ist gerade nicht verfügbar. Bitte versuch es später noch einmal.";
  }

  // Bewusst AUSSERHALB des try: signIn wirft bei Erfolg einen Redirect, und
  // der muss durchgereicht werden – ein catch drumherum würde ihn schlucken.
  //
  // Angemeldet wird der Gast wie jeder andere: Er ist ein normaler Nutzer. Das
  // Zufallspasswort kennt nur dieser Aufruf, es verlässt den Server nicht.
  await signIn("credentials", { ...credentials, redirectTo: "/dashboard" });
}

// ---------------------------------------------------------------------------
// Abmelden (signing in: sign-in-actions.ts)
// ---------------------------------------------------------------------------

export async function logout() {
  await signOut({ redirectTo: "/login" });
}

// ---------------------------------------------------------------------------
// Einträge (Zeilen in einem Monats- oder Vorlage-Block)
// ---------------------------------------------------------------------------

// Eingeloggte User-ID holen oder zur Login-Seite umleiten.
async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return session.user.id;
}

// Für Actions, die direkt im aktuellen Haushalt etwas anlegen oder löschen
// (Monat importieren, Konto anlegen …): Haushalt + Schreibrecht, sonst null.
// Ein VIEWER bekommt null und die Action bricht still ab – die Oberfläche
// sperrt ihm die Bedienelemente ohnehin (ReadOnlyScope).
async function requireEditableHousehold(): Promise<{
  userId: string;
  household: HouseholdAccess;
} | null> {
  const userId = await requireUserId();
  const household = await getActiveHousehold(userId);
  if (!hasRole(household.role, "EDITOR")) return null;
  return { userId, household };
}

function isSection(value: string): value is Section {
  return (Object.values(Section) as string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Vormonats-Übertrag an/aus
// ---------------------------------------------------------------------------

// Schaltet um, ob der Restbetrag eines Monats in den nächsten fließt.
//
// Es wird nichts umgerechnet und nichts gelöscht: Der Übertrag ist eine
// Rechnung, kein gespeicherter Wert. Ausschalten heißt nur, dass die Kette
// künftig nicht mehr durchgereicht wird – wieder einschalten stellt alles
// unverändert her.
export async function setCarryOver(enabled: boolean) {
  const ctx = await requireEditableHousehold();
  if (!ctx) return;

  // Liegt am Haushalt: Alle Mitglieder sollen dieselbe Kette sehen.
  await prisma.household.update({
    where: { id: ctx.household.id },
    data: { carryOver: Boolean(enabled) },
  });

  revalidateBudget();
}

// ---------------------------------------------------------------------------
// Farbwelt
// ---------------------------------------------------------------------------

// Speichert die Farbwelt am Nutzer. Der PaletteToggle setzt data-palette im
// Browser bereits selbst – diese Action sorgt dafür, dass die Wahl den nächsten
// Seitenaufruf und jedes andere Gerät überlebt.
//
// Nimmt ausnahmsweise ein Argument statt FormData: Es gibt kein Formular, nur
// einen Knopf, der einen bekannten Wert weiterreicht.
export async function setPalette(palette: Palette) {
  const userId = await requireUserId();

  // Der Wert kommt vom Client – also niemals ungeprüft in die DB schreiben.
  if (!isPalette(palette)) return;

  await prisma.user.update({ where: { id: userId }, data: { palette } });

  // Das data-palette-Attribut hängt am Root-Layout, deshalb die ganze
  // Layout-Ebene neu rendern lassen.
  revalidatePath("/", "layout");
}

// Start page: free amount per day or per week (Profil > Darstellung).
export async function setFreeAmountPeriod(period: FreeAmountPeriod) {
  const userId = await requireUserId();
  // Comes from the client: never write it unchecked.
  if (!isFreeAmountPeriod(period)) return;

  await prisma.user.update({ where: { id: userId }, data: { freeAmountPeriod: period } });
  revalidatePath("/dashboard", "layout");
}

// ---------------------------------------------------------------------------
// Klappzustand der Blöcke
// ---------------------------------------------------------------------------

// Nach einer Änderung: alle Seiten unter /dashboard neu rendern. Ein Eintrag
// zeigt sich auf Start, im Budget und (als Vorlage) in der Vorlage; die
// Layout-Ebene deckt alle drei ab, ohne jede Route einzeln zu nennen.
function revalidateBudget() {
  revalidatePath("/dashboard", "layout");
}

export async function addEntry(formData: FormData) {
  const userId = await requireUserId();

  const monthId = String(formData.get("monthId") ?? "");
  const sectionRaw = String(formData.get("section") ?? "");
  const columnId = String(formData.get("columnId") ?? "") || null;
  const label = String(formData.get("label") ?? "").trim();
  const rawAmount = String(formData.get("amount") ?? "");
  const { amount, formula } = readAmountInput(rawAmount);

  // Ohne Bezeichnung legen wir keine Zeile an; der Betrag darf 0/leer sein.
  if (!monthId || !isSection(sectionRaw) || !label) return;

  const isExpense = sectionRaw === Section.EXPENSE;
  if (isExpense && !columnId) return;

  // Besitzprüfung und Positionssuche wissen nichts voneinander – also
  // nebeneinander. Jede Rundreise zur DB kostet Zeit; zwei parallel kosten so
  // viel wie eine.
  //
  // Bei Ausgaben prüft die Spalten-Abfrage gleich beides mit: Gehört die Spalte
  // zu diesem Monat, und darf der User in dessen Haushalt schreiben? Das ist
  // über die Beziehung genauso sicher wie zwei getrennte Abfragen – nur eben
  // in einer.
  const editable = memberOf(userId, "EDITOR");
  const [owner, last] = await Promise.all([
    isExpense
      ? prisma.expenseColumn.findFirst({
          where: { id: columnId!, month: { id: monthId, household: editable } },
          select: { id: true },
        })
      : prisma.month.findFirst({
          where: { id: monthId, household: editable },
          select: { id: true },
        }),
    prisma.entry.aggregate({
      where: isExpense ? { monthId, columnId } : { monthId, section: sectionRaw },
      _max: { position: true },
    }),
  ]);

  if (!owner) return;

  const position = (last._max.position ?? -1) + 1;

  await prisma.entry.create({
    data: {
      monthId,
      section: sectionRaw,
      columnId: isExpense ? columnId : null,
      label,
      amount: new Prisma.Decimal((amount ?? 0).toFixed(2)),
      formula,
      position,
    },
  });

  revalidateBudget();
}

// ---------------------------------------------------------------------------
// Ausgaben-Spalten (frei benennbar, max. MAX_EXPENSE_COLUMNS)
// ---------------------------------------------------------------------------

export async function renameExpenseColumn(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!id || !name) return;

  const column = await prisma.expenseColumn.findFirst({
    where: { id, month: { household: memberOf(userId, "EDITOR") } },
    select: { id: true },
  });
  if (!column) return;

  await prisma.expenseColumn.update({ where: { id: column.id }, data: { name } });

  revalidateBudget();
}

// Decimal(12,2): ten digits before the comma at most.
const MAX_COLUMN_LIMIT = 9_999_999_999.99;

/**
 * A category's Richtwert (or the end of it). Fields:
 * - `mode`: "sum" | "limit", the "Feste Beträge | Richtwert" switch. "sum"
 *   parks the Richtwert, "limit" brings it back (`switchEstimateMode`).
 * - `limit`: the amount; empty = remove the Richtwert (parked one too).
 *   Typing an amount turns "Automatisch anpassen" off: the person decided.
 * - `period`: "week" | "month". With `limit` the amount is per that period;
 *   alone it converts the current Richtwert (90 €/Woche ⇄ its month plan).
 * - `auto`: "1" | "0", follow the average of the last weeks.
 * budgetLimit always holds the month plan (weekly × weeks for a weekly
 * Richtwert), so the Saldo and the carry chain stay as they are.
 */
export async function setColumnLimit(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const rawLimit = formData.get("limit");
  const period = formData.get("period");
  const auto = formData.get("auto");
  const mode = formData.get("mode");
  if (period !== null && period !== "week" && period !== "month") return;
  if (mode !== null && mode !== "sum" && mode !== "limit") return;

  const column = await prisma.expenseColumn.findFirst({
    where: { id, month: { household: memberOf(userId, "EDITOR") } },
    select: {
      id: true,
      budgetLimit: true,
      estimateWeekly: true,
      estimateAuto: true,
      parkedLimit: true,
      parkedWeekly: true,
      parkedAuto: true,
      fixed: true,
      month: { select: { year: true, month: true, householdId: true } },
    },
  });
  // The locked Fixkosten category is always "Feste Beträge".
  if (!column || column.fixed) return;
  const weeks = weeksOf(column.month);
  const dec = (n: number) => new Prisma.Decimal(n.toFixed(2));

  const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));
  const decOrNull = (n: number | null) => (n === null ? null : dec(n));
  // A typed or removed Richtwert replaces a parked one.
  const unpark = { parkedLimit: null, parkedWeekly: null, parkedAuto: false };

  let data: Prisma.ExpenseColumnUpdateInput;
  if (mode !== null) {
    const next = switchEstimateMode(
      {
        budgetLimit: num(column.budgetLimit),
        estimateWeekly: num(column.estimateWeekly),
        estimateAuto: column.estimateAuto,
        parkedLimit: num(column.parkedLimit),
        parkedWeekly: num(column.parkedWeekly),
        parkedAuto: column.parkedAuto,
      },
      mode,
      weeks,
    );
    if (!next) return;
    data = {
      ...next,
      budgetLimit: decOrNull(next.budgetLimit),
      estimateWeekly: decOrNull(next.estimateWeekly),
      parkedLimit: decOrNull(next.parkedLimit),
      parkedWeekly: decOrNull(next.parkedWeekly),
    };
  } else if (rawLimit !== null) {
    const raw = String(rawLimit).trim();
    if (!raw) {
      // Removed by hand: the only way a Richtwert is forgotten.
      data = { budgetLimit: null, estimateWeekly: null, estimateAuto: false, ...unpark };
    } else {
      const amount = parseAmount(raw);
      if (amount === null || amount < 0 || amount > MAX_COLUMN_LIMIT) return;
      const weekly = period === "week" || (period === null && column.estimateWeekly !== null);
      data = weekly
        ? { estimateWeekly: dec(amount), budgetLimit: dec(monthlyFromWeekly(amount, weeks)), estimateAuto: false, ...unpark }
        : { estimateWeekly: null, budgetLimit: dec(amount), estimateAuto: false, ...unpark };
    }
  } else if (period !== null) {
    if (column.budgetLimit === null) return;
    const monthly = Number(column.budgetLimit);
    if (period === "week" && column.estimateWeekly === null) {
      const weekly = Math.round(monthly / weeks);
      data = { estimateWeekly: dec(weekly), budgetLimit: dec(monthlyFromWeekly(weekly, weeks)) };
    } else if (period === "month" && column.estimateWeekly !== null) {
      data = { estimateWeekly: null, budgetLimit: dec(Math.round(monthly)) };
    } else return;
  } else if (auto === "1" || auto === "0") {
    if (column.budgetLimit === null) return;
    data = { estimateAuto: auto === "1" };
  } else return;

  await prisma.expenseColumn.update({ where: { id: column.id }, data });
  if (auto === "1" || data.estimateAuto === true) await refreshAutoEstimates(prisma, column.month.householdId);

  revalidateBudget();
}

/** Emoji of a category; empty = the default icon. One emoji, nothing else. */
export async function setColumnEmoji(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  const raw = String(formData.get("emoji") ?? "").trim();
  if (!id) return;
  if (raw && !isSingleEmoji(raw)) return;

  await prisma.expenseColumn.updateMany({
    where: { id, month: { household: memberOf(userId, "EDITOR") } },
    data: { emoji: raw || null },
  });

  revalidateBudget();
}

export async function deleteExpenseColumn(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  if (!id) return;

  // The locked Fixkosten category can't be deleted (renaming is fine).
  const column = await prisma.expenseColumn.findFirst({
    where: { id, fixed: false, month: { household: memberOf(userId, "EDITOR") } },
    select: { id: true },
  });
  if (!column) return;

  // Die Einträge der Spalte verschwinden per Cascade mit.
  await prisma.expenseColumn.delete({ where: { id: column.id } });

  revalidateBudget();
}

export async function updateEntry(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const rawAmount = String(formData.get("amount") ?? "");
  const { amount, formula } = readAmountInput(rawAmount);
  if (!id) return;

  // Eintrag user-scoped holen (Besitzprüfung über die Relation).
  const entry = await prisma.entry.findFirst({
    where: { id, month: { household: memberOf(userId, "EDITOR") } },
    select: { id: true },
  });
  if (!entry) return;

  await prisma.entry.update({
    where: { id: entry.id },
    data: {
      ...(label ? { label } : {}), // leeres Label nicht überschreiben
      amount: new Prisma.Decimal((amount ?? 0).toFixed(2)),
      formula,
    },
  });

  revalidateBudget();
}

const dueDaySchema = z.union([z.literal(""), z.coerce.number().int().min(1).max(31)]);

/**
 * Sets (or clears, with an empty value) the day an entry is due. "Jeden
 * Monat fällig": the same item (same section and label) in the Vorlage and
 * in every later month gets the day too, so the next import knows it.
 * Afterwards the inbox runs again: a booking that now counts as paid early
 * for next month finds its place.
 */
export async function setEntryDueDay(formData: FormData) {
  const userId = await requireUserId();
  const id = String(formData.get("id") ?? "");
  const parsed = dueDaySchema.safeParse(formData.get("day") ?? "");
  if (!id || !parsed.success) return;
  const dueDay = parsed.data === "" ? null : parsed.data;

  const entry = await prisma.entry.findFirst({
    where: { id, month: { household: memberOf(userId, "EDITOR") } },
    select: { id: true, label: true, section: true, month: { select: { householdId: true, year: true, month: true } } },
  });
  if (!entry) return;
  const { householdId, year, month } = entry.month;
  const later =
    year !== null && month !== null
      ? [{ year: { gt: year } }, { year, month: { gt: month } }]
      : [];

  await prisma.$transaction(async (db) => {
    await db.entry.update({ where: { id: entry.id }, data: { dueDay } });
    await db.entry.updateMany({
      where: {
        id: { not: entry.id },
        section: entry.section,
        label: { equals: entry.label, mode: "insensitive" },
        month: { householdId, OR: [{ isTemplate: true }, ...later] },
      },
      data: { dueDay },
    });
    await categorizeInbox(db, householdId);
  });
  revalidateBudget();
}

/**
 * Ticks a plan entry as paid by hand, or takes the tick back (tap on its
 * status icon). Only this month's entry, never the Vorlage: the bank booking
 * came but under another name, or the app missed it. Totals stay as they are.
 */
export async function setEntryMarkedPaid(id: string, markedPaid: boolean) {
  const userId = await requireUserId();
  const parsed = z.object({ id: z.string().min(1).max(64), markedPaid: z.boolean() }).safeParse({ id, markedPaid });
  if (!parsed.success) return;
  await prisma.entry.updateMany({
    where: { id: parsed.data.id, month: { isTemplate: false, household: memberOf(userId, "EDITOR") } },
    data: { markedPaid: parsed.data.markedPaid },
  });
  revalidateBudget();
}

/**
 * Sets the carry INTO a real month by hand (Edu, 2026-12-21): the chain uses
 * it instead of the computed carry, the difference shows as a correction.
 * An empty input (or null) goes back to the computed carry.
 */
export async function setCarryOverride(monthId: string, input: string | null): Promise<boolean> {
  const userId = await requireUserId();
  const id = z.string().min(1).max(64).safeParse(monthId);
  if (!id.success) return false;
  const raw = (input ?? "").trim();
  const amount = raw === "" ? null : parseAmount(raw);
  if (raw !== "" && (amount === null || Math.abs(amount) >= 1e10)) return false;
  const { count } = await prisma.month.updateMany({
    where: { id: id.data, isTemplate: false, household: memberOf(userId, "EDITOR") },
    data: { carryOverride: amount === null ? null : new Prisma.Decimal(amount.toFixed(2)) },
  });
  revalidateBudget();
  return count > 0;
}

const recurrenceSchema = z.object({
  id: z.string().min(1),
  repeat: z.coerce.number().int(),
  month: z.union([z.literal(""), z.coerce.number().int().min(1).max(12)]),
  day: dueDaySchema,
  // "Als Rate" (P7): count and first month; empty = no installment.
  installments: z.string().max(4),
  fromYear: z.string().max(4),
  fromMonth: z.string().max(2),
});

/**
 * "Wie oft?" of an entry in a category with fixed amounts: every 1, 3, 6 or
 * 12 months, the due month and the day, or "Als Rate" (P7: n monthly
 * installments from a first month, 0 outside that range). Like the due day
 * it applies to the same item (same label in a category of the same name;
 * any Fixkosten category for Fixkosten) in the Monatsgrundlage and every
 * later month. Not due in a month = counts 0 there (Edu's pick A).
 */
export async function setEntryRecurrence(formData: FormData) {
  const userId = await requireUserId();
  const parsed = recurrenceSchema.safeParse({
    id: formData.get("id") ?? "",
    repeat: formData.get("repeat") ?? "",
    month: formData.get("month") ?? "",
    day: formData.get("day") ?? "",
    installments: formData.get("installments") ?? "",
    fromYear: formData.get("fromYear") ?? "",
    fromMonth: formData.get("fromMonth") ?? "",
  });
  if (!parsed.success) return;
  const installment = normalizeInstallment(parsed.data.installments, parsed.data.fromYear, parsed.data.fromMonth);
  // An installment is monthly by nature: no interval next to it.
  const { repeatMonths, dueMonth } = isInstallment(installment)
    ? { repeatMonths: null, dueMonth: null }
    : normalizeRecurrence(parsed.data.repeat, parsed.data.month);
  const dueDay = parsed.data.day === "" ? null : parsed.data.day;

  const entry = await prisma.entry.findFirst({
    where: {
      id: parsed.data.id,
      section: Section.EXPENSE,
      month: { household: memberOf(userId, "EDITOR") },
    },
    select: {
      id: true,
      label: true,
      installmentId: true,
      column: { select: { name: true, fixed: true } },
      month: { select: { householdId: true, year: true, month: true } },
    },
  });
  // A Rate is changed in its own sheet (installment-plans.ts).
  if (!entry?.column || entry.installmentId) return;
  const { householdId, year, month } = entry.month;
  const later =
    year !== null && month !== null
      ? [{ year: { gt: year } }, { year, month: { gt: month } }]
      : [];
  const sameColumn = entry.column.fixed
    ? { fixed: true }
    : { name: { equals: entry.column.name, mode: "insensitive" as const } };
  const data = { repeatMonths, dueMonth, dueDay, ...installment };

  await prisma.$transaction(async (db) => {
    await db.entry.update({ where: { id: entry.id }, data });
    await db.entry.updateMany({
      where: {
        id: { not: entry.id },
        section: Section.EXPENSE,
        column: sameColumn,
        label: { equals: entry.label, mode: "insensitive" },
        month: { householdId, OR: [{ isTemplate: true }, ...later] },
      },
      data,
    });
    await adoptInstallments(db, householdId);
    // The Rate also reaches months that never had the entry.
    await followEntry(db, householdId, entry.id, year !== null && month !== null ? { year, month } : berlinYearMonth(new Date()));
    // Links and plan guesses depend on what is due this month.
    await categorizeInbox(db, householdId);
  });
  revalidateBudget();
}

export async function deleteEntry(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const entry = await prisma.entry.findFirst({
    where: { id, month: { household: memberOf(userId, "EDITOR") } },
    select: { id: true, month: { select: { householdId: true } } },
  });
  if (!entry) return;

  await prisma.$transaction(async (tx) => {
    await keepLinkedBookings(tx, entry.month.householdId, [entry.id]);
    await tx.entry.delete({ where: { id: entry.id } });
  });

  revalidateBudget();
}

// ---------------------------------------------------------------------------
// Monat erzeugen / Löschen / Zurücksetzen
// ---------------------------------------------------------------------------

// Creates the shown month from the Monatsgrundlage (see createMonth). For
// months ahead: the running one fills itself (month-autofill.ts).
export async function createMonthPlan(formData: FormData) {
  const ctx = await requireEditableHousehold();
  if (!ctx) return;

  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  if (
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    return;
  }

  // Dieselbe Grenze wie beim Blättern, hier serverseitig: Der Knopf ist zwar
  // nur auf erreichbaren Monaten zu sehen, aber eine Action ist ein Endpunkt –
  // wer die Anfrage von Hand schickt, umgeht jede Oberfläche.
  if (isMonthAfter(year, month, maxSelectableMonth())) return;

  await createMonth(
    { householdId: ctx.household.id, userId: ctx.userId },
    year,
    month,
  );
  // Waiting transactions of this month can now find their columns.
  await categorizeInbox(prisma, ctx.household.id);
  revalidateBudget();
}

// Onboarding: the guided first plan. Writes income + chosen categories into
// the standard plan and creates the current month from it, then opens Start.
// A household that already has a plan is sent to the budget unchanged.
export async function setupFirstPlan(
  _prev: FirstPlanState,
  formData: FormData,
): Promise<FirstPlanState> {
  const ctx = await requireEditableHousehold();
  if (!ctx) return { status: "error", field: "form", message: "Du kannst in diesem Haushalt nichts anlegen." };

  const plan = parseFirstPlan(formData);
  if ("status" in plan) return plan;

  const now = new Date();
  const created = await createFirstPlan(
    { householdId: ctx.household.id, userId: ctx.userId },
    { income: { label: FIRST_PLAN_INCOME_LABEL, amount: plan.income }, categories: plan.categories },
    { year: now.getFullYear(), month: now.getMonth() + 1 },
  );
  if (created) await categorizeInbox(prisma, ctx.household.id);
  revalidateBudget();
  redirect("/dashboard");
}

// Alle Monate löschen (Vorlage bleibt) und zum echten aktuellen Monat gehen.
// Dort steht danach „Plan übernehmen" – automatisch neu erzeugt wird
// nichts mehr.
export async function deleteAllMonths() {
  const ctx = await requireEditableHousehold();
  if (!ctx) return;

  await prisma.month.deleteMany({
    where: { householdId: ctx.household.id, isTemplate: false },
  });
  await keepDeleted(ctx.household.id, "all");

  const now = new Date();
  revalidateBudget();
  redirect(`/dashboard?y=${now.getFullYear()}&m=${now.getMonth() + 1}`);
}

// Den gerade angezeigten Monat löschen. Man BLEIBT auf dem Monat – der zeigt
// danach wieder „Plan übernehmen". Deshalb bewusst kein Redirect: Ohne
// ihn rendert die Seite unter derselben URL neu, und genau das ist gewollt.
export async function deleteCurrentMonth(formData: FormData) {
  const ctx = await requireEditableHousehold();
  if (!ctx) return;

  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    return;
  }

  await prisma.month.deleteMany({
    where: { householdId: ctx.household.id, isTemplate: false, year, month },
  });
  await keepDeleted(ctx.household.id, { year, month });

  revalidateBudget();
}

// Leert die Vorlage vollständig: Einträge UND Ausgaben-Spalten.
//
// Danach hat die Vorlage keine Spalte mehr – auch keine „Fixkosten". Das ist
// Absicht: „leeren" soll leeren. Eine neue legst du über „Neue Spalte" an.
//
// Bestehende Monate bleiben unberührt: Die Vorlage ist nur die Grundlage für
// NEU angelegte Monate, sie wirkt nicht rückwirkend.
export async function clearTemplate() {
  const ctx = await requireEditableHousehold();
  if (!ctx) return;

  const template = await prisma.month.findFirst({
    where: { householdId: ctx.household.id, isTemplate: true },
    select: { id: true },
  });

  if (template) {
    // Eine Transaktion: Eine Vorlage ohne Einträge, aber mit Spalten (oder
    // umgekehrt) wäre ein Zwischenzustand, den niemand sehen soll.
    //
    // Einträge zuerst – sie hängen per Fremdschlüssel an den Spalten. Die
    // Einnahmen und Abzüge haben gar keine Spalte (columnId ist null), die
    // würde das Löschen der Spalten also ohnehin nicht mitnehmen.
    await prisma.$transaction(async (tx) => {
      await tx.entry.deleteMany({ where: { monthId: template.id } });
      await tx.expenseColumn.deleteMany({ where: { monthId: template.id } });
    });
  }

  revalidateBudget();
}

// ---------------------------------------------------------------------------
// Tagesgeld (Phase 2)
// ---------------------------------------------------------------------------

// Übersicht und alle Konto-Detailseiten neu rendern. Für die dynamische Route
// braucht revalidatePath das Muster plus den Typ "page".
function revalidateTagesgeld() {
  revalidatePath("/dashboard/sparkonten");
  revalidatePath("/dashboard/sparkonten/[accountId]", "page");
}

export async function addTagesgeldEntry(formData: FormData) {
  const userId = await requireUserId();

  const blockId = String(formData.get("blockId") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const rawAmount = String(formData.get("amount") ?? "");
  const { amount, formula } = readAmountInput(rawAmount);
  const yearRaw = Number(formData.get("year"));
  if (!blockId || !label) return;

  // Besitz prüfen + Art bestimmen. Einnahmen UND Ausgaben werden pro Jahr
  // geführt; Rücklagen und eigene Blöcke zählen konto-gesamt (kein Jahr).
  const block = await prisma.tagesgeldBlock.findFirst({
    where: { id: blockId, account: { household: memberOf(userId, "EDITOR") } },
    select: { id: true, kind: true },
  });
  if (!block) return;

  const perYear = block.kind === "EINNAHMEN" || block.kind === "AUSGABEN";
  const year = perYear && Number.isInteger(yearRaw) ? yearRaw : null;

  const last = await prisma.tagesgeldEntry.aggregate({
    where: { blockId, ...(year != null ? { year } : {}) },
    _max: { position: true },
  });
  const position = (last._max.position ?? -1) + 1;

  await prisma.tagesgeldEntry.create({
    data: {
      blockId,
      label,
      amount: new Prisma.Decimal((amount ?? 0).toFixed(2)),
      formula,
      year,
      position,
    },
  });

  revalidateTagesgeld();
}

export async function updateTagesgeldEntry(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const rawAmount = String(formData.get("amount") ?? "");
  const { amount, formula } = readAmountInput(rawAmount);
  if (!id) return;

  const entry = await prisma.tagesgeldEntry.findFirst({
    where: { id, block: { account: { household: memberOf(userId, "EDITOR") } } },
    select: { id: true },
  });
  if (!entry) return;

  await prisma.tagesgeldEntry.update({
    where: { id: entry.id },
    data: {
      ...(label ? { label } : {}),
      amount: new Prisma.Decimal((amount ?? 0).toFixed(2)),
      formula,
    },
  });

  revalidateTagesgeld();
}

export async function deleteTagesgeldEntry(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  if (!id) return;

  await prisma.tagesgeldEntry.deleteMany({
    where: { id, block: { account: { household: memberOf(userId, "EDITOR") } } },
  });

  revalidateTagesgeld();
}

// Nur eigene CUSTOM-Blöcke umbenennen (Standardblöcke behalten ihren Namen).
export async function renameTagesgeldBlock(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!id || !name) return;

  await prisma.tagesgeldBlock.updateMany({
    where: { id, account: { household: memberOf(userId, "EDITOR") }, kind: "CUSTOM" },
    data: { name },
  });

  revalidateTagesgeld();
}

// Nur eigene CUSTOM-Blöcke löschen (Standardblöcke bleiben geschützt).
export async function deleteCustomBlock(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  if (!id) return;

  await prisma.tagesgeldBlock.deleteMany({
    where: { id, account: { household: memberOf(userId, "EDITOR") }, kind: "CUSTOM" },
  });

  revalidateTagesgeld();
}

// ---------------------------------------------------------------------------
// Sparkonten (no limit for users; MAX_SAVINGS_ACCOUNTS only guards abuse)
// ---------------------------------------------------------------------------

const NewSavingsAccount = z.object({
  name: z.string().trim().max(60),
  target: z.string().trim().max(40),
  balance: z.string().trim().max(40),
});

/** An optional positive amount field: null when empty, undefined when it is no valid amount. */
function readOptionalAmount(raw: string): Prisma.Decimal | null | undefined {
  if (!raw) return null;
  const amount = parseMoney(raw);
  if (amount === null || amount < 0 || amount > MAX_SAVINGS_TARGET) return undefined;
  return amount === 0 ? null : new Prisma.Decimal(amount.toFixed(2));
}

// Creates an account from the "Neues Konto" sheet and opens it: the type
// (step 1), then name, target of a goal and what is already on it (step 2,
// T4). Everything but the type is optional; an empty name becomes the type's
// default name. The balance becomes the first deposit, dated today.
export async function addSavingsAccount(formData?: FormData) {
  const ctx = await requireEditableHousehold();
  if (!ctx) return;
  const householdId = ctx.household.id;

  const rawType = formData?.get("type");
  const type: SavingsAccountType = isSavingsAccountType(rawType) ? rawType : "TAGESGELD";
  const input = NewSavingsAccount.safeParse({
    name: formData?.get("name") ?? "",
    target: formData?.get("target") ?? "",
    balance: formData?.get("balance") ?? "",
  });
  if (!input.success) return;
  const targetAmount = type === "GOAL" ? readOptionalAmount(input.data.target) : null;
  const balance = readOptionalAmount(input.data.balance);
  if (targetAmount === undefined || balance === undefined) return;

  const count = await prisma.savingsAccount.count({ where: { householdId } });
  if (count >= MAX_SAVINGS_ACCOUNTS) return;

  const last = await prisma.savingsAccount.aggregate({
    where: { householdId },
    _max: { position: true },
  });

  const account = await prisma.$transaction(async (db) => {
    const created = await db.savingsAccount.create({
      data: {
        householdId,
        userId: ctx.userId, // Legacy-Spalte, siehe schema.prisma
        name: input.data.name || SAVINGS_TYPE_INFO[type].defaultName,
        type,
        targetAmount,
        position: (last._max.position ?? -1) + 1,
      },
      select: { id: true },
    });
    if (balance) {
      const day = dayInBerlin(new Date());
      await db.tagesgeldEntry.create({
        data: {
          blockId: await movementBlockId(db, created.id, "in"),
          label: "Startguthaben",
          amount: balance,
          date: dayToDate(day),
          year: Number(day.slice(0, 4)),
        },
      });
    }
    return created;
  });

  revalidateTagesgeld();
  redirect(`/dashboard/sparkonten/${account.id}`);
}

// Changes what kind of account it is. Only wording and the subtitle depend on
// it, so nothing else moves. The goal target stays stored when switching
// away, so switching back does not lose it.
export async function setSavingsAccountType(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  const type = formData.get("type");
  if (!id || !isSavingsAccountType(type)) return;

  await prisma.savingsAccount.updateMany({
    where: { id, household: memberOf(userId, "EDITOR") },
    data: { type },
  });

  revalidateTagesgeld();
}

// Target amount of a goal ("Ziel 3.000 €"). Empty clears it; formulas work
// like in every amount field.
export async function setSavingsTarget(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  const raw = String(formData.get("target") ?? "").trim();
  if (!id) return;

  let targetAmount: Prisma.Decimal | null = null;
  if (raw) {
    const amount = parseAmount(raw);
    if (amount === null || amount <= 0 || amount > MAX_SAVINGS_TARGET) return;
    targetAmount = new Prisma.Decimal(amount.toFixed(2));
  }

  await prisma.savingsAccount.updateMany({
    where: { id, household: memberOf(userId, "EDITOR") },
    data: { targetAmount },
  });

  revalidateTagesgeld();
}

export async function renameSavingsAccount(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!id || !name) return;

  await prisma.savingsAccount.updateMany({
    where: { id, household: memberOf(userId, "EDITOR") },
    data: { name },
  });

  revalidateTagesgeld();
}

// Löscht ein Konto samt allen Blöcken und Einträgen (Cascade). Das letzte
// Konto bleibt bestehen, damit die Übersicht nie leer ist.
export async function deleteSavingsAccount(formData: FormData) {
  const userId = await requireUserId();

  const id = String(formData.get("id") ?? "");
  if (!id) return;

  // Erst das Konto mit Schreibrecht finden, dann im SELBEN Haushalt zählen:
  // „das letzte Konto" bezieht sich auf den Haushalt, nicht auf den Nutzer.
  const account = await prisma.savingsAccount.findFirst({
    where: { id, household: memberOf(userId, "EDITOR") },
    select: { id: true, householdId: true },
  });
  if (!account) return;

  const count = await prisma.savingsAccount.count({
    where: { householdId: account.householdId },
  });
  if (count <= 1) return;

  await prisma.savingsAccount.delete({ where: { id: account.id } });

  revalidateTagesgeld();
  redirect("/dashboard/sparkonten");
}

// ---------------------------------------------------------------------------
// Profil (Anzeigename, E-Mail, Passwort, Konto löschen)
// ---------------------------------------------------------------------------

// Rückgabetyp für die Profil-Formulare (mit useActionState). Genau eins von
// beiden ist gesetzt: ok = Erfolgsmeldung, error = Fehlermeldung.
export type ProfileFormState = { ok?: string; error?: string };

const NameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Bitte gib einen Namen an.")
    .max(80, "Der Name darf höchstens 80 Zeichen haben."),
});

export async function updateProfileName(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const userId = await requireUserId();

  const parsed = NameSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? CHECK_INPUT };
  }

  await prisma.user.update({
    where: { id: userId },
    data: { name: parsed.data.name },
  });

  // Der Anzeigename (Avatar-Initiale) steht im Kopf jeder Dashboard-Seite.
  revalidatePath("/dashboard", "layout");
  return { ok: "Anzeigename gespeichert." };
}

const EmailSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Bitte bestätige die Änderung mit deinem Passwort."),
});

// Ein Gast hat Zufalls-Zugangsdaten, die er nie zu sehen bekommt. E-Mail und
// Passwort zu ändern oder das Konto zu löschen ergibt für ihn keinen Sinn.
//
// Diese Prüfung ist NICHT nur Kosmetik: Die Oberfläche blendet die Felder für
// Gäste zwar aus, aber Server-Actions sind Endpunkte – wer die Anfrage von
// Hand schickt, umgeht jedes Ausblenden. Die Regel gehört deshalb hierher.
async function rejectGuest(userId: string): Promise<ProfileFormState | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isGuest: true },
  });
  if (!user?.isGuest) return null;
  return {
    error:
      "Das geht im Gast-Modus nicht. Dafür brauchst du ein eigenes Konto.",
  };
}

export async function updateEmail(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const userId = await requireUserId();

  const guest = await rejectGuest(userId);
  if (guest) return guest;

  const parsed = EmailSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? CHECK_INPUT };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, passwordHash: true },
  });
  if (!user) redirect("/login");

  const confirmed = await confirmPassword({ id: userId, ...user }, parsed.data.password);
  if (confirmed === "limited") return { error: TOO_MANY_ATTEMPTS };
  if (confirmed === "wrong") return { error: WRONG_PASSWORD };

  if (parsed.data.email === user.email) {
    return { error: "Das ist bereits deine E-Mail-Adresse." };
  }

  // Counted, because the answer tells whether an address has an account.
  if (!(await takeAttempt("changeEmail", userId))) return { error: TOO_MANY_ATTEMPTS };

  const taken = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true },
  });
  if (taken) return { error: "Diese E-Mail-Adresse ist bereits vergeben." };

  await prisma.user.update({
    where: { id: userId },
    data: { email: parsed.data.email },
  });

  revalidatePath("/dashboard", "layout");
  return { ok: "E-Mail-Adresse geändert. Beim nächsten Login gilt die neue Adresse." };
}

const PasswordSchema = z
  .object({
    next: newPasswordSchema,
    confirm: z.string(),
  })
  .refine((d) => d.next === d.confirm, {
    message: "Die neuen Passwörter stimmen nicht überein.",
    path: ["confirm"],
  });

export async function updatePassword(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const userId = await requireUserId();

  const guest = await rejectGuest(userId);
  if (guest) return guest;

  const parsed = PasswordSchema.safeParse({
    next: formData.get("next"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? CHECK_INPUT };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });
  if (!user) redirect("/login");

  // Either the current password or, if it is forgotten, a passkey.
  const passkey = formData.get("passkey");
  if (typeof passkey === "string" && passkey) {
    const result = await checkPasskey(parseJson(passkey), userId);
    if (!result.ok) return { error: PASSKEY_FAILED };
  } else {
    const current = String(formData.get("current") ?? "");
    if (!current) return { error: "Bitte gib dein aktuelles Passwort ein." };
    const confirmed = await confirmPassword({ id: userId, ...user }, current);
    if (confirmed === "limited") return { error: TOO_MANY_ATTEMPTS };
    if (confirmed === "wrong") return { error: "Das aktuelle Passwort ist falsch." };
  }

  // This ends every session of the account, including this one, so this
  // device signs in again right away. That has to end in a redirect: rendered
  // in the same request, the page would still see the old cookie and send the
  // user to the login page.
  const passwordHash = await bcrypt.hash(parsed.data.next, PASSWORD_ROUNDS);
  await prisma.user.update({ where: { id: userId }, data: passwordChange(passwordHash) });
  try {
    await openSession(userId, PASSWORD_CHANGED_HREF);
  } catch (error) {
    // The password is changed either way; without a new session, log in.
    if (error instanceof AuthError) redirect("/login");
    throw error;
  }

  return {}; // nicht erreichbar – openSession leitet um
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const DeleteAccountSchema = z.object({
  password: z.string().min(1, "Bitte bestätige mit deinem Passwort."),
});

export async function deleteAccount(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const userId = await requireUserId();

  const guest = await rejectGuest(userId);
  if (guest) return guest;

  const parsed = DeleteAccountSchema.safeParse({
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? CHECK_INPUT };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });
  if (!user) redirect("/login");

  const confirmed = await confirmPassword({ id: userId, ...user }, parsed.data.password);
  if (confirmed === "limited") return { error: TOO_MANY_ATTEMPTS };
  if (confirmed === "wrong") return { error: WRONG_PASSWORD };

  // The consent at the bank would outlive the account otherwise. Read before
  // the deletion takes the keys away, ended once the deletion went through.
  const endBankSessions = await prepareSessionEnd({ userId });

  // Erst die Haushalte, die nur ihm gehören (samt Monaten, Einträgen und
  // Sparkonten per Cascade), dann den User selbst – seine Mitgliedschaften
  // in geteilten Haushalten verschwinden per Cascade, deren Daten bleiben.
  // War er dort der letzte Owner, übernimmt das dienstälteste Mitglied.
  await prisma.$transaction(async (tx) => {
    await deleteSoleHouseholds(tx, userId);
    const shared = await tx.membership.findMany({
      where: { userId },
      select: { householdId: true },
    });
    for (const { householdId } of shared) await lockHousehold(tx, householdId);
    await tx.user.delete({ where: { id: userId } });
    for (const { householdId } of shared) await handOverOwnership(tx, householdId);
  });
  await endBankSessions();

  await signOut({ redirectTo: "/login" });
  return {}; // nicht erreichbar – signOut leitet um
}

// ---------------------------------------------------------------------------
// Plus-Knopf (Schnell-Eintrag)
// ---------------------------------------------------------------------------

export type QuickAddOptions =
  | { status: "ready"; columns: { id: string; name: string }[] }
  | { status: "missing" } // Monat noch nicht angelegt
  | { status: "readonly" }; // Betrachter

// Was das Sheet zum Monat braucht: gibt es ihn, und welche Ausgaben-Spalten
// hat er? Läuft beim Öffnen, weil der Plus-Knopf im Layout sitzt und den
// Monat der Seite nicht kennt.
export async function loadQuickAddOptions(
  year: number,
  month: number,
): Promise<QuickAddOptions> {
  const userId = await requireUserId();
  const household = await getActiveHousehold(userId);
  if (!hasRole(household.role, "EDITOR")) return { status: "readonly" };
  if (!Number.isInteger(year) || !Number.isInteger(month)) return { status: "missing" };

  const target = await prisma.month.findFirst({
    where: { householdId: household.id, isTemplate: false, year, month },
    select: {
      columns: {
        select: { id: true, name: true },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      },
    },
  });
  return target ? { status: "ready", columns: target.columns } : { status: "missing" };
}

// Legt aus dem Sheet einen manuellen Umsatz im gewählten Monat des aktiven
// Haushalts an: Ausgabe in eine Spalte oder Einnahme. Gibt anders als die übrigen
// Actions einen Zustand zurück, weil das Sheet Erfolg und Fehler anzeigt.
export async function addQuickEntry(
  _prev: QuickAddState,
  formData: FormData,
): Promise<QuickAddState> {
  const ctx = await requireEditableHousehold();
  if (!ctx) return { status: "error", message: "Als Betrachter kannst du nichts eintragen." };

  const field = (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v : undefined;
  };
  const parsed = parseQuickEntry({
    kind: field("kind"),
    year: field("year"),
    month: field("month"),
    label: field("label"),
    amount: field("amount"),
    columnId: field("columnId"),
  });
  if (!parsed.ok) return { status: "error", message: parsed.message };
  const e = parsed.entry;

  // Monat UND Spalte über den Haushalt prüfen: Eine Spalten-ID aus einem
  // fremden Haushalt oder einem anderen Monat findet hier nichts.
  const target = await prisma.month.findFirst({
    where: { householdId: ctx.household.id, isTemplate: false, year: e.year, month: e.month },
    select: {
      id: true,
      columns: e.columnId ? { where: { id: e.columnId }, select: { id: true } } : false,
    },
  });
  if (!target) return { status: "error", message: "Diesen Monat gibt es noch nicht." };
  if (e.kind === "EXPENSE" && target.columns.length === 0) {
    return { status: "error", message: "Diese Kategorie gibt es nicht mehr." };
  }

  // Since session 7 the "+" records what really happened: a manual
  // transaction (Ist), assigned right away. The plan stays as it is.
  await prisma.transaction.create({
    data: {
      householdId: ctx.household.id,
      createdById: ctx.userId,
      source: TransactionSource.MANUAL,
      externalId: `manual:${randomUUID()}`,
      bookingDate: manualBookingDate(e.year, e.month, new Date()),
      amount: new Prisma.Decimal((e.kind === "EXPENSE" ? -e.amount : e.amount).toFixed(2)),
      counterparty: e.label,
      monthId: target.id,
      section: e.kind === "EXPENSE" ? Section.EXPENSE : Section.INCOME,
      columnId: e.columnId,
    },
  });
  // A manual payment can be the rent of this month: mark the entry paid.
  await linkEntries(prisma, ctx.household.id);

  revalidateBudget();
  return { status: "saved", at: Date.now() };
}
