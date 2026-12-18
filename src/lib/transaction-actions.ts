"use server";

// Server actions for transactions: CSV import, assigning from the inbox,
// back to the inbox. Logic lives in transactions.ts; this file checks who
// is asking and validates what the client sent.
//
// Writing needs EDITOR in the active household. A VIEWER gets an error
// state back (import) or a silent no-op, like every other action.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { scheduleClaudeCategorization } from "@/lib/ai-categorize";
import { auth } from "@/auth";
import { getActiveHousehold, type HouseholdAccess } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { ImportFormatError, MAX_IMPORT_BYTES } from "@/lib/import";
import { prisma } from "@/lib/prisma";
import { MAX_SPLIT_PARTS } from "@/lib/split";
import {
  splitTransaction as split,
  unsplitTransaction as unsplit,
  type SplitResult,
} from "@/lib/transaction-split";
import {
  assignTransaction as assign,
  categorizeInbox,
  importStatement,
  unassignTransaction as unassign,
  type AssignResult,
  type ImportSummary,
} from "@/lib/transactions";

async function requireEditor(): Promise<{ userId: string; household: HouseholdAccess } | null> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  if (!hasRole(household.role, "EDITOR")) return null;
  return { userId: session.user.id, household };
}

function revalidateDashboard() {
  revalidatePath("/dashboard", "layout");
}

// ---------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------

export type ImportState =
  | { status: "idle" }
  | { status: "done"; summary: ImportSummary }
  | { status: "error"; message: string };

export async function importTransactions(
  _prev: ImportState,
  formData: FormData,
): Promise<ImportState> {
  const ctx = await requireEditor();
  if (!ctx) return { status: "error", message: "Als Betrachter kannst du nichts importieren." };

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Bitte wähle eine CSV-Datei aus." };
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return {
      status: "error",
      message: "Die Datei ist zu groß. Exportiere einen kürzeren Zeitraum (z. B. ein Jahr).",
    };
  }

  try {
    const summary = await importStatement({
      householdId: ctx.household.id,
      userId: ctx.userId,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    revalidateDashboard();
    scheduleClaudeCategorization(ctx.household.id);
    return { status: "done", summary };
  } catch (error) {
    if (error instanceof ImportFormatError) return { status: "error", message: error.message };
    // No file content in the log: it is someone's bank statement.
    console.error("CSV import failed", error instanceof Error ? error.name : "unknown");
    return { status: "error", message: "Der Import hat nicht geklappt. Bitte versuche es noch einmal." };
  }
}

// ---------------------------------------------------------------------------
// Assign from the inbox
// ---------------------------------------------------------------------------

const AssignInput = z.object({
  transactionId: z.string().min(1).max(64),
  choice: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("ignore") }),
    z.object({ kind: z.literal("section"), section: z.enum(["INCOME", "RUECKLAGE"]) }),
    z.object({ kind: z.literal("column"), columnId: z.string().min(1).max(64) }),
  ]),
  month: z
    .object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) })
    .optional(),
  learn: z.boolean().default(true),
});

export type AssignInput = z.input<typeof AssignInput>;

export async function assignTransaction(input: AssignInput): Promise<AssignResult> {
  const ctx = await requireEditor();
  if (!ctx) return { ok: false, reason: "not-found" };
  const parsed = AssignInput.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "not-found" };

  const result = await assign({ householdId: ctx.household.id, ...parsed.data });
  if (result.ok) revalidateDashboard();
  return result;
}

export async function unassignTransaction(transactionId: string): Promise<void> {
  const ctx = await requireEditor();
  if (!ctx || typeof transactionId !== "string") return;
  if (await unassign(ctx.household.id, transactionId)) revalidateDashboard();
}

// ---------------------------------------------------------------------------
// Split across categories
// ---------------------------------------------------------------------------

const SplitInput = z.object({
  transactionId: z.string().min(1).max(64),
  month: z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) }),
  parts: z
    .array(
      z.object({
        target: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("column"), columnId: z.string().min(1).max(64) }),
          z.object({ kind: z.literal("section"), section: z.enum(["INCOME", "RUECKLAGE"]) }),
        ]),
        cents: z.number().int().positive().max(1_000_000_000),
      }),
    )
    .max(MAX_SPLIT_PARTS),
});

export type SplitInput = z.input<typeof SplitInput>;

export async function splitTransaction(input: SplitInput): Promise<SplitResult> {
  const ctx = await requireEditor();
  if (!ctx) return { ok: false, reason: "not-found" };
  const parsed = SplitInput.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "not-positive" };
  const result = await split({ householdId: ctx.household.id, ...parsed.data });
  if (result.ok) revalidateDashboard();
  return result;
}

export async function unsplitTransaction(transactionId: string): Promise<void> {
  const ctx = await requireEditor();
  if (!ctx || typeof transactionId !== "string") return;
  if (await unsplit(ctx.household.id, transactionId)) {
    await categorizeInbox(prisma, ctx.household.id);
    revalidateDashboard();
  }
}
