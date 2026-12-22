import { parseMoney } from "@/lib/calc";

/**
 * The guided first plan (onboarding): one income and up to three suggested
 * categories. Client-safe (no Prisma): the setup form renders the list, the
 * server action validates against it.
 */
export const FIRST_PLAN_CATEGORIES = [
  // Fixed costs are many small entries (rent, power, insurance): no budget
  // field here, they are entered one by one in the budget afterwards.
  { name: "Fixkosten", hint: "Miete, Strom, Versicherungen", budget: false },
  { name: "Lebensmittel", hint: "Einkauf, Drogerie", budget: true },
  { name: "Freizeit", hint: "Essen gehen, Hobbys, Ausflüge", budget: true },
] as const;

export const FIRST_PLAN_INCOME_LABEL = "Gehalt";

/** Upper bound for any amount typed here, same order as Decimal(12,2) allows. */
const MAX_AMOUNT = 1_000_000;

export type FirstPlan = {
  income: number;
  categories: { name: string; budgetLimit: number | null }[];
};

export type FirstPlanState =
  | { status: "idle" }
  | { status: "error"; field: "income" | "categories" | "limit" | "form"; message: string };

type FormLike = { get(name: string): FormDataEntryValue | null };

function readText(form: FormLike, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function readMoney(raw: string): number | null | "invalid" {
  const trimmed = raw.replace(/€/g, "").trim();
  if (!trimmed) return null;
  const value = parseMoney(trimmed);
  if (value === null || !Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) return "invalid";
  return Math.round(value * 100) / 100;
}

/**
 * Reads the setup form: `income`, `cat-<i>` ("on" when chosen) and
 * `limit-<i>` (optional monthly budget). Category names come from
 * FIRST_PLAN_CATEGORIES by index, never from the request.
 */
export function parseFirstPlan(form: FormLike): FirstPlan | Extract<FirstPlanState, { status: "error" }> {
  const income = readMoney(readText(form, "income"));
  if (income === null || income === "invalid" || income === 0) {
    return { status: "error", field: "income", message: "Bitte gib ein, was im Monat reinkommt." };
  }

  const categories: FirstPlan["categories"] = [];
  for (const [i, category] of FIRST_PLAN_CATEGORIES.entries()) {
    if (readText(form, `cat-${i}`) !== "on") continue;
    const limit = category.budget ? readMoney(readText(form, `limit-${i}`)) : null;
    if (limit === "invalid") {
      return { status: "error", field: "limit", message: `Der Betrag bei ${category.name} ist ungültig.` };
    }
    categories.push({ name: category.name, budgetLimit: limit === 0 ? null : limit });
  }
  if (categories.length === 0) {
    return { status: "error", field: "categories", message: "Wähle mindestens eine Kategorie." };
  }

  return { income, categories };
}
