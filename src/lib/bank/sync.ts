// Bank sync through Enable Banking: credentials, connecting a bank, and
// fetching its transactions into the household. Server only (Prisma).
//
// Rules this file enforces (Enable Banking's free mode allows a private
// person's OWN accounts only):
// - Every person uses their own Enable Banking app (BankCredential). A
//   connection is read only with its owner's key.
// - Only the owner of a connection syncs, renews or removes it. Other
//   household members see the transactions, never the credentials.
// - The owner must still be an EDITOR of the household; otherwise nothing
//   is fetched.
// - Connecting and renewing need a passkey on the account, so a stolen
//   password alone never opens bank data (Edu, 2026-12-29).
// - Fetching happens when the owner asks (PSU headers), never in the
//   background.
//
// Privacy: no bank data in logs. Errors carry status codes only.

import { BankAccountRole, Prisma, TransactionKind, TransactionSource, type BankConnection } from "@prisma/client";

import { memberOf } from "@/lib/household";
import { accountFingerprint, lastFour } from "@/lib/iban-fingerprint";
import { replaceStoredIbans } from "@/lib/iban-fingerprint-db";
import { hash53 } from "@/lib/import/dedup";
import { hasPasskey } from "@/lib/passkeys";
import { prisma } from "@/lib/prisma";
import { categorizeInbox, insertTransactions, isoToDate } from "@/lib/transactions";

import {
  EnableBankingClient,
  EnableBankingError,
  isPlausibleAppId,
  newState,
  validatePrivateKey,
  type AppCredentials,
  type Aspsp,
  type BankBalance,
  type BankTransaction,
  type CreatedSession,
  type PsuContext,
} from "./client";
import { bankConfig, type BankConfig } from "./config";
import { seal, unseal } from "./crypto";
import { savingsAccountFor } from "./account-roles";
import { pickBalance, suggestedRole } from "./roles";
import { mapBankTransactions } from "./map";
import { consentValidUntil, fetchStart, sameIban } from "./status";

/** The part of the API client this file uses (a fake in tests). */
export type BankApi = {
  listAspsps(country: string): Promise<Aspsp[]>;
  startAuthorization(args: {
    aspsp: { name: string; country: string };
    validUntil: Date;
    redirectUrl: string;
    state: string;
  }): Promise<string>;
  createSession(code: string): Promise<CreatedSession>;
  deleteSession(sessionId: string): Promise<void>;
  listTransactions(accountUid: string, dateFrom: string, psu?: PsuContext): Promise<BankTransaction[]>;
  listBalances(accountUid: string, psu?: PsuContext): Promise<BankBalance[]>;
};

export type Deps = { config: BankConfig; api?: (creds: AppCredentials) => BankApi };

const defaultApi = (creds: AppCredentials): BankApi => new EnableBankingClient(creds);

// Contexts bind each sealed value to its row (see crypto.ts).
const credentialContext = (userId: string) => `credential:${userId}`;
const sessionContext = (connectionId: string) => `session:${connectionId}`;
const accountContext = (connectionId: string) => `account:${connectionId}`;

// ---------------------------------------------------------------------------
// Credentials
// ---------------------------------------------------------------------------

export type SaveCredentialResult = { ok: true } | { ok: false; reason: "no-passkey" | "app-id" | "key" };

/** Stores (or replaces) a person's Enable Banking app id and private key. */
export async function saveCredential(
  args: { userId: string; appId: string; privateKeyPem: string },
  deps: Deps,
): Promise<SaveCredentialResult> {
  if (!(await hasPasskey(args.userId))) return { ok: false, reason: "no-passkey" };
  const appId = args.appId.trim();
  if (!isPlausibleAppId(appId)) return { ok: false, reason: "app-id" };
  const pem = validatePrivateKey(args.privateKeyPem);
  if (!pem) return { ok: false, reason: "key" };

  const privateKeySealed = seal(pem, deps.config.encryptionKey, credentialContext(args.userId));
  const previous = await prisma.bankCredential.findUnique({
    where: { userId: args.userId },
    select: { appId: true },
  });
  await prisma.bankCredential.upsert({
    where: { userId: args.userId },
    create: { userId: args.userId, appId, privateKeySealed },
    update: { appId, privateKeySealed },
  });
  // Sessions belong to an app: with a new app, the old connections cannot
  // be read any more. Mark them for renewal instead of failing later.
  if (previous && previous.appId !== appId) {
    await prisma.bankConnection.updateMany({
      where: { userId: args.userId, invalidSince: null },
      data: { invalidSince: new Date() },
    });
  }
  return { ok: true };
}

async function loadApi(userId: string, deps: Deps): Promise<BankApi | null> {
  const credential = await prisma.bankCredential.findUnique({ where: { userId } });
  if (!credential) return null;
  const privateKeyPem = unseal(
    credential.privateKeySealed,
    deps.config.encryptionKey,
    credentialContext(userId),
  );
  return (deps.api ?? defaultApi)({ appId: credential.appId, privateKeyPem });
}

/**
 * Removes a person's credential and all their connections. Ends the
 * sessions at Enable Banking first (best effort: the consent also ends on
 * its own when it expires).
 */
export async function removeCredential(userId: string, deps: Deps): Promise<void> {
  const connections = await prisma.bankConnection.findMany({ where: { userId } });
  const api = await loadApi(userId, deps).catch(() => null);
  if (api) await Promise.all(connections.map((c) => endSession(api, c, deps)));
  await prisma.$transaction([
    prisma.bankConnection.deleteMany({ where: { userId } }),
    prisma.bankCredential.deleteMany({ where: { userId } }),
  ]);
}

/**
 * For deletions that take bank connections with them (account, household):
 * reads what is needed to end their sessions, and returns the function that
 * does it once the deletion went through. Best effort, like removeCredential.
 */
export async function prepareSessionEnd(
  where: { userId: string } | { householdId: string },
  deps: Deps | null = defaultDeps(),
): Promise<() => Promise<void>> {
  if (!deps) return async () => {};
  const connections = await prisma.bankConnection.findMany({ where });
  const owners = [...new Set(connections.map((c) => c.userId))];
  const apis = new Map<string, BankApi | null>();
  for (const userId of owners) {
    apis.set(userId, await loadApi(userId, deps).catch(() => null));
  }
  return async () => {
    await Promise.all(
      connections.map(async (c) => {
        const api = apis.get(c.userId);
        if (api) await endSession(api, c, deps);
      }),
    );
  };
}

function defaultDeps(): Deps | null {
  const config = bankConfig();
  return config && { config };
}

async function endSession(api: BankApi, c: BankConnection, deps: Deps): Promise<void> {
  try {
    const sessionId = unseal(c.sessionIdSealed, deps.config.encryptionKey, sessionContext(c.id));
    await api.deleteSession(sessionId);
  } catch (error) {
    console.warn("Ending bank session failed", errorSummary(error));
  }
}

// ---------------------------------------------------------------------------
// Connecting a bank
// ---------------------------------------------------------------------------

/** Banks of a country that offer account information for private persons. */
export async function listBanks(userId: string, country: string, deps: Deps): Promise<Aspsp[] | null> {
  const api = await loadApi(userId, deps);
  return api ? api.listAspsps(country) : null;
}

export type BeginResult =
  | { ok: true; url: string; state: string }
  | { ok: false; reason: "no-passkey" | "no-credential" | "unknown-bank" | "not-allowed" };

/**
 * Starts the bank approval for `householdId`. The caller keeps `state` in a
 * cookie and compares it on the callback (CSRF), then sends the member to
 * `url`. Renewing an existing connection works the same way.
 */
export async function beginConnection(
  args: { userId: string; householdId: string; aspspName: string; country: string },
  deps: Deps,
): Promise<BeginResult> {
  if (!(await isEditor(args.userId, args.householdId))) return { ok: false, reason: "not-allowed" };
  if (!(await hasPasskey(args.userId))) return { ok: false, reason: "no-passkey" };
  const api = await loadApi(args.userId, deps);
  if (!api) return { ok: false, reason: "no-credential" };

  const aspsp = (await api.listAspsps(args.country)).find(
    (a) => a.name === args.aspspName && a.country === args.country,
  );
  if (!aspsp) return { ok: false, reason: "unknown-bank" };

  const state = newState();
  const url = await api.startAuthorization({
    aspsp: { name: aspsp.name, country: aspsp.country },
    validUntil: consentValidUntil(aspsp.maximum_consent_validity),
    redirectUrl: deps.config.redirectUrl,
    state,
  });
  return { ok: true, url, state };
}

export type CompleteResult =
  | { ok: true; connectionId: string; accounts: number; sync: SyncResult }
  | { ok: false; reason: "no-passkey" | "no-credential" | "not-allowed" | "no-accounts" };

/**
 * Finishes the approval: exchanges the code for a session, stores the
 * connection and its accounts, and fetches the transactions once.
 * Renewing (same bank, same household) replaces the session and keeps the
 * accounts with their sync position.
 */
export async function completeConnection(
  args: { userId: string; householdId: string; code: string; psu: PsuContext },
  deps: Deps,
): Promise<CompleteResult> {
  if (!(await isEditor(args.userId, args.householdId))) return { ok: false, reason: "not-allowed" };
  if (!(await hasPasskey(args.userId))) return { ok: false, reason: "no-passkey" };
  const api = await loadApi(args.userId, deps);
  if (!api) return { ok: false, reason: "no-credential" };

  const session = await api.createSession(args.code);
  // Restricted mode returns only accounts linked in the owner's control
  // panel; an empty list means a bank login that is not theirs.
  if (session.accounts.length === 0) {
    await api.deleteSession(session.session_id).catch(() => undefined);
    return { ok: false, reason: "no-accounts" };
  }

  const key = deps.config.encryptionKey;
  const where = {
    householdId_userId_aspspName_aspspCountry: {
      householdId: args.householdId,
      userId: args.userId,
      aspspName: session.aspsp.name,
      aspspCountry: session.aspsp.country,
    },
  };
  const previous = await prisma.bankConnection.findUnique({ where });

  const connection = await prisma.$transaction(async (tx) => {
    const base = previous
      ? previous
      : await tx.bankConnection.create({
          data: {
            householdId: args.householdId,
            userId: args.userId,
            aspspName: session.aspsp.name,
            aspspCountry: session.aspsp.country,
            sessionIdSealed: "pending",
            validUntil: new Date(session.access.valid_until),
          },
        });
    const updated = await tx.bankConnection.update({
      where: { id: base.id },
      data: {
        sessionIdSealed: seal(session.session_id, key, sessionContext(base.id)),
        validUntil: new Date(session.access.valid_until),
        invalidSince: null,
        // A new consent: remind again before it ends.
        remindedStage: null,
      },
    });
    for (const account of session.accounts) {
      const data = {
        uidSealed: seal(account.uid, key, accountContext(base.id)),
        iban: accountFingerprint(args.householdId, account.account_id?.iban),
        ibanLast4: lastFour(account.account_id?.iban),
        name: account.name ?? null,
        currency: account.currency ?? null,
        cashAccountType: account.cash_account_type ?? null,
      };
      const known = await tx.bankAccount.findUnique({
        where: {
          connectionId_identificationHash: { connectionId: base.id, identificationHash: account.identification_hash },
        },
        select: { id: true },
      });
      const role = known ? null : suggestedRole(account.cash_account_type);
      await tx.bankAccount.upsert({
        where: {
          connectionId_identificationHash: {
            connectionId: base.id,
            identificationHash: account.identification_hash,
          },
        },
        // A new account starts with the role its bank type suggests; a
        // savings account feeds a savings account under Sparen right away.
        create: {
          ...data,
          role: role ?? "BUDGET",
          connectionId: base.id,
          identificationHash: account.identification_hash,
          savingsAccountId: role === "SAVINGS" ? await savingsAccountFor(tx, args.householdId, account.name ?? null) : null,
        },
        // A renewal keeps the role someone chose.
        update: data,
      });
    }
    return updated;
  });

  if (previous) await endSession(api, previous, deps);

  const sync = await syncConnection(api, connection, args.psu, deps);
  return { ok: true, connectionId: connection.id, accounts: session.accounts.length, sync };
}

// ---------------------------------------------------------------------------
// Syncing
// ---------------------------------------------------------------------------

export type SyncResult =
  | { status: "ok"; added: number; autoAssigned: number; skipped: number; reconciled: number }
  | { status: "renew" }
  | { status: "rate-limited" }
  | { status: "failed" };

async function csvCoverage(householdId: string): Promise<{ account: string; through: Date }[]> {
  const rows = await prisma.transaction.groupBy({
    by: ["account"],
    where: { householdId, source: TransactionSource.DKB_GIRO, account: { not: null } },
    _max: { bookingDate: true },
  });
  return rows.flatMap((r) =>
    r.account && r._max.bookingDate ? [{ account: r.account, through: r._max.bookingDate }] : [],
  );
}

/** Stores an account's balance. A failure only keeps the old one. */
async function refreshBalance(api: BankApi, accountId: string, uid: string, psu: PsuContext): Promise<void> {
  try {
    const balance = pickBalance(await api.listBalances(uid, psu));
    if (balance === null) return;
    await prisma.bankAccount.update({
      where: { id: accountId },
      data: { balance: new Prisma.Decimal(balance), balanceAt: new Date() },
    });
  } catch (error) {
    if (error instanceof EnableBankingError && (error.sessionInvalid || error.rateLimited)) throw error;
    console.warn("Bank balance failed", errorSummary(error));
  }
}

async function syncConnection(
  api: BankApi,
  connection: BankConnection,
  psu: PsuContext,
  deps: Deps,
): Promise<SyncResult> {
  await replaceStoredIbans(prisma, connection.householdId);
  const key = deps.config.encryptionKey;
  const accounts = await prisma.bankAccount.findMany({ where: { connectionId: connection.id } });
  const csv = await csvCoverage(connection.householdId);

  let added = 0;
  let autoAssigned = 0;
  let skipped = 0;
  let reconciled = 0;
  try {
    for (const account of accounts) {
      if (account.role === BankAccountRole.UNUSED) continue;
      const uid = unseal(account.uidSealed, key, accountContext(connection.id));
      // Savings accounts show it under Sparen; budget accounts suggest the
      // opening balance of a start point.
      await refreshBalance(api, account.id, uid, psu);
      const dateFrom = fetchStart({
        syncedThrough: account.syncedThrough,
        csvThrough: csv.find((c) => sameIban(c.account, account.iban))?.through ?? null,
      });
      const fetched = await api.listTransactions(uid, dateFrom, psu);
      // Keyed by Enable Banking's identification hash, which stays the same
      // across sessions: reconnecting the account never duplicates a row.
      const mapped = mapBankTransactions(fetched, hash53(account.identificationHash));
      skipped += mapped.skipped;

      const rows: Prisma.TransactionCreateManyInput[] = mapped.drafts.map((d) => ({
        householdId: connection.householdId,
        createdById: connection.userId,
        source: TransactionSource.BANK_SYNC,
        kind: TransactionKind.PAYMENT,
        externalId: d.externalId,
        account: account.iban,
        bookingDate: isoToDate(d.bookingDate),
        valueDate: d.valueDate ? isoToDate(d.valueDate) : null,
        amount: new Prisma.Decimal(d.amountMinor).div(100),
        currency: d.currency,
        counterparty: d.counterparty,
        counterpartyIban: d.counterpartyIban,
        purpose: d.purpose,
        bookingText: d.bookingText,
        ignored: false,
      }));
      const result = await insertTransactions(prisma, connection.householdId, rows);
      added += result.added;
      autoAssigned += result.autoAssigned;
      reconciled += result.reconciled;

      const latest = mapped.drafts.reduce<string | null>(
        (max, d) => (max === null || d.bookingDate > max ? d.bookingDate : max),
        null,
      );
      if (latest && (!account.syncedThrough || isoToDate(latest) > account.syncedThrough)) {
        await prisma.bankAccount.update({
          where: { id: account.id },
          data: { syncedThrough: isoToDate(latest) },
        });
      }
    }
  } catch (error) {
    console.warn("Bank sync failed", errorSummary(error));
    if (error instanceof EnableBankingError && error.sessionInvalid) {
      await prisma.bankConnection.update({
        where: { id: connection.id },
        data: { invalidSince: new Date() },
      });
      return { status: "renew" };
    }
    if (error instanceof EnableBankingError && error.rateLimited) return { status: "rate-limited" };
    return { status: "failed" };
  }

  await prisma.bankConnection.update({
    where: { id: connection.id },
    data: { lastSyncedAt: new Date() },
  });
  return { status: "ok", added, autoAssigned, skipped, reconciled };
}

export type SyncSummary = {
  connections: number;
  added: number;
  autoAssigned: number;
  /** PayPal debits paired with their PayPal rows during this sync. */
  reconciled: number;
  /** Connections that need a new bank approval. */
  renew: number;
  failed: number;
};

/**
 * Syncs the member's own connections in a household. Connections synced
 * less than `minIntervalMs` ago, and expired ones, are left alone.
 */
export async function syncMyConnections(
  args: { userId: string; householdId: string; psu: PsuContext; minIntervalMs?: number; now?: Date },
  deps: Deps,
): Promise<SyncSummary> {
  const summary: SyncSummary = { connections: 0, added: 0, autoAssigned: 0, reconciled: 0, renew: 0, failed: 0 };
  if (!(await isEditor(args.userId, args.householdId))) return summary;

  const now = args.now ?? new Date();
  const connections = await prisma.bankConnection.findMany({
    where: { userId: args.userId, householdId: args.householdId },
  });
  const due = connections.filter((c) => {
    if (c.invalidSince || c.validUntil <= now) {
      summary.renew++;
      return false;
    }
    return !c.lastSyncedAt || now.getTime() - c.lastSyncedAt.getTime() >= (args.minIntervalMs ?? 0);
  });
  if (due.length === 0) return summary;

  const api = await loadApi(args.userId, deps);
  if (!api) return summary;
  for (const connection of due) {
    const result = await syncConnection(api, connection, args.psu, deps);
    summary.connections++;
    if (result.status === "ok") {
      summary.added += result.added;
      summary.autoAssigned += result.autoAssigned;
      summary.reconciled += result.reconciled;
    } else if (result.status === "renew") {
      summary.renew++;
    } else {
      summary.failed++;
    }
  }
  // Also rows that waited before: a month imported since, a first run of
  // automatic categorization over an existing inbox.
  if (summary.connections > 0) {
    summary.autoAssigned = Math.max(summary.autoAssigned, await categorizeInbox(prisma, args.householdId));
  }
  return summary;
}

/** Removes one of the member's own connections and ends its session. */
export async function disconnect(
  args: { userId: string; connectionId: string },
  deps: Deps,
): Promise<boolean> {
  const connection = await prisma.bankConnection.findFirst({
    where: { id: args.connectionId, userId: args.userId },
  });
  if (!connection) return false;
  const api = await loadApi(args.userId, deps).catch(() => null);
  if (api) await endSession(api, connection, deps);
  // Transactions stay: they are what happened, and the plan may use them.
  await prisma.bankConnection.delete({ where: { id: connection.id } });
  return true;
}

// ---------------------------------------------------------------------------

async function isEditor(userId: string, householdId: string): Promise<boolean> {
  const household = await prisma.household.findFirst({
    where: { id: householdId, ...memberOf(userId, "EDITOR") },
    select: { id: true },
  });
  return household !== null;
}

function errorSummary(error: unknown): string {
  if (error instanceof EnableBankingError) return `${error.status} ${error.code ?? ""}`.trim();
  return error instanceof Error ? error.name : "unknown";
}
