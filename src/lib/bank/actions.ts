"use server";

// Server actions for bank sync. Logic lives in sync.ts; this file checks
// who is asking and validates input. Fetching itself is NOT an action, see
// /api/bank/sync. Every action is a no-op for users
// without bank sync (see bankContext).

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { PASSKEY_NEEDED } from "@/lib/messages";
import { hasPasskey } from "@/lib/passkeys";
import { prisma } from "@/lib/prisma";
import { categorizeInbox } from "@/lib/transactions";

import {
  bankContext,
  encodeState,
  STATE_COOKIE,
  STATE_COOKIE_MAX_AGE,
  STATE_COOKIE_PATH,
} from "./context";
import { setAccountRole } from "./account-roles";
import { connectionView, type ConnectionView } from "./view";
import {
  beginConnection,
  disconnect,
  listBanks,
  removeCredential,
  saveCredential,
} from "./sync";

/** A PEM key is a few KB; anything far larger is not one. */
const MAX_KEY_BYTES = 20_000;

function revalidateDashboard() {
  revalidatePath("/dashboard", "layout");
}

// ---------------------------------------------------------------------------
// Status (for the UI)
// ---------------------------------------------------------------------------

export type BankStatus =
  | { enabled: false }
  | {
      enabled: true;
      hasCredential: boolean;
      /** Without one, connecting starts with setting it up. */
      hasPasskey: boolean;
      connections: ConnectionView[];
      /** Savings accounts a bank account can feed (role sheet). */
      savingsAccounts: { id: string; name: string }[];
    };

/** The signed-in member's bank setup in the active household. */
export async function loadBankStatus(): Promise<BankStatus> {
  const ctx = await bankContext();
  if (!ctx) return { enabled: false };
  const [credential, passkey, connections, savingsAccounts] = await Promise.all([
    prisma.bankCredential.findUnique({ where: { userId: ctx.userId }, select: { id: true } }),
    hasPasskey(ctx.userId),
    prisma.bankConnection.findMany({
      where: { userId: ctx.userId, householdId: ctx.household.id },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        aspspName: true,
        validUntil: true,
        invalidSince: true,
        lastSyncedAt: true,
        accounts: {
          select: {
            id: true,
            name: true,
            ibanLast4: true,
            role: true,
            cashAccountType: true,
            savingsAccount: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    prisma.savingsAccount.findMany({
      where: { householdId: ctx.household.id },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  const now = new Date();
  return {
    enabled: true,
    hasCredential: credential !== null,
    hasPasskey: passkey,
    connections: connections.map((c) => connectionView({ ...c, bank: c.aspspName }, now)),
    savingsAccounts,
  };
}

// ---------------------------------------------------------------------------
// Account roles
// ---------------------------------------------------------------------------

const roleSchema = z.object({
  accountId: z.string().min(1).max(100),
  role: z.enum(["BUDGET", "SAVINGS", "UNUSED"]),
  savingsAccountId: z.string().min(1).max(100).nullable(),
});

/**
 * What one of the member's bank accounts is for. Re-sorts the household's
 * transactions right away, so Budget and Sparen show the result.
 */
export async function setBankAccountRole(input: z.input<typeof roleSchema>): Promise<boolean> {
  const ctx = await bankContext();
  if (!ctx) return false;
  const parsed = roleSchema.safeParse(input);
  if (!parsed.success) return false;
  const ok = await setAccountRole(prisma, { userId: ctx.userId, householdId: ctx.household.id, ...parsed.data });
  if (!ok) return false;
  await categorizeInbox(prisma, ctx.household.id);
  revalidateDashboard();
  return true;
}

// ---------------------------------------------------------------------------
// Credential
// ---------------------------------------------------------------------------

export type CredentialState =
  | { status: "idle" }
  | { status: "saved" }
  | { status: "error"; message: string };

const credentialSchema = z.object({
  appId: z.string().trim().min(1).max(100),
});

export async function saveBankCredential(
  _prev: CredentialState,
  formData: FormData,
): Promise<CredentialState> {
  const ctx = await bankContext();
  if (!ctx) return { status: "error", message: "Bank-Sync ist für dein Konto nicht freigeschaltet." };

  const parsed = credentialSchema.safeParse({ appId: formData.get("appId") });
  if (!parsed.success) return { status: "error", message: "Bitte gib die Application ID ein." };

  const file = formData.get("keyFile");
  const pasted = formData.get("privateKey");
  let pem = typeof pasted === "string" ? pasted : "";
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_KEY_BYTES) return { status: "error", message: "Das ist keine Schlüsseldatei." };
    pem = await file.text();
  }
  if (!pem.trim()) return { status: "error", message: "Bitte lade die .pem-Datei hoch." };

  const result = await saveCredential(
    { userId: ctx.userId, appId: parsed.data.appId, privateKeyPem: pem },
    { config: ctx.config },
  );
  if (!result.ok) {
    return {
      status: "error",
      message:
        {
          "no-passkey": PASSKEY_NEEDED,
          "app-id": "Die Application ID sieht nicht richtig aus.",
          key: "Die Datei ist kein gültiger privater RSA-Schlüssel.",
        }[result.reason],
    };
  }
  revalidateDashboard();
  return { status: "saved" };
}

export async function removeBankCredential(): Promise<void> {
  const ctx = await bankContext();
  if (!ctx) return;
  await removeCredential(ctx.userId, { config: ctx.config });
  revalidateDashboard();
}

// ---------------------------------------------------------------------------
// Connect, sync, disconnect
// ---------------------------------------------------------------------------

const countrySchema = z.string().regex(/^[A-Z]{2}$/);

/**
 * Bank names for the picker. Empty when there is no credential yet; null
 * when Enable Banking could not be asked (wrong key, service down).
 */
export async function loadBankOptions(country = "DE"): Promise<string[] | null> {
  const ctx = await bankContext();
  const parsed = countrySchema.safeParse(country);
  if (!ctx || !parsed.success) return [];
  try {
    const banks = await listBanks(ctx.userId, parsed.data, { config: ctx.config });
    return (banks ?? []).map((b) => b.name).sort((a, b) => a.localeCompare(b, "de"));
  } catch (error) {
    console.warn("Loading banks failed", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

export type ConnectState =
  | { status: "idle" }
  /** The account needs a passkey first. */
  | { status: "passkey" }
  | { status: "error"; message: string };

const connectSchema = z.object({
  bank: z.string().trim().min(1).max(200),
  country: countrySchema.default("DE"),
});

/** Starts the bank approval and sends the member to their bank. */
export async function startBankConnection(
  _prev: ConnectState,
  formData: FormData,
): Promise<ConnectState> {
  const ctx = await bankContext();
  if (!ctx) return { status: "error", message: "Bank-Sync ist für dein Konto nicht freigeschaltet." };
  const parsed = connectSchema.safeParse({
    bank: formData.get("bank"),
    country: formData.get("country") ?? undefined,
  });
  if (!parsed.success) return { status: "error", message: "Bitte wähle eine Bank." };

  let result: Awaited<ReturnType<typeof beginConnection>>;
  try {
    result = await beginConnection(
      { userId: ctx.userId, householdId: ctx.household.id, aspspName: parsed.data.bank, country: parsed.data.country },
      { config: ctx.config },
    );
  } catch (error) {
    console.warn("Starting bank approval failed", error instanceof Error ? error.name : "unknown");
    return { status: "error", message: "Enable Banking antwortet nicht. Prüfe deine App-ID und den Schlüssel." };
  }
  if (!result.ok) {
    if (result.reason === "no-passkey") return { status: "passkey" };
    const message = {
      "no-credential": "Hinterlege zuerst deine Enable-Banking-App.",
      "unknown-bank": "Diese Bank kennen wir nicht.",
      "not-allowed": "Als Betrachter kannst du keine Bank verbinden.",
    }[result.reason];
    return { status: "error", message };
  }

  (await cookies()).set(STATE_COOKIE, encodeState({ state: result.state, householdId: ctx.household.id }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: STATE_COOKIE_PATH,
    maxAge: STATE_COOKIE_MAX_AGE,
  });
  redirect(result.url);
}

export async function disconnectBank(formData: FormData): Promise<void> {
  const ctx = await bankContext();
  const connectionId = formData.get("connectionId");
  if (!ctx || typeof connectionId !== "string") return;
  if (await disconnect({ userId: ctx.userId, connectionId }, { config: ctx.config })) {
    revalidateDashboard();
  }
}
