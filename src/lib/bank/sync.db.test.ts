// Bank sync against a real database, with a fake Enable Banking API:
// connecting stores sealed credentials, syncing dedups and applies rules,
// renewal keeps accounts, and nobody syncs or reads someone else's bank.

import { generateKeyPairSync, randomBytes } from "node:crypto";

import { Section, TransactionSource, type HouseholdRole } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { accountFingerprint, isFingerprint } from "@/lib/iban-fingerprint";
import { prisma } from "@/lib/prisma";
import { merchantKey } from "@/lib/transaction-rules";
import { storeStatement } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

import type { AppCredentials, BankTransaction, CreatedSession } from "./client";
import { EnableBankingError } from "./client";
import type { BankConfig } from "./config";
import { unseal } from "./crypto";
import {
  beginConnection,
  completeConnection,
  disconnect,
  prepareSessionEnd,
  removeCredential,
  saveCredential,
  syncMyConnections,
  type BankApi,
  type Deps,
} from "./sync";

const { privateKey: PEM } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const config: BankConfig = {
  encryptionKey: randomBytes(32),
  redirectUrl: "https://example.invalid/api/bank/callback",
};

const PSU = { ipAddress: "203.0.113.7", userAgent: "Test" };
const IBAN = "DE00123456789000000000";
const FINGERPRINT = (householdId: string) => accountFingerprint(householdId, IBAN);

function tx(ref: string, overrides: Partial<BankTransaction> = {}): BankTransaction {
  return {
    entry_reference: ref,
    transaction_amount: { currency: "EUR", amount: "25.00" },
    credit_debit_indicator: "DBIT",
    status: "BOOK",
    booking_date: "2026-12-05",
    creditor: { name: "REWE Markt GmbH" },
    remittance_information: ["Einkauf"],
    ...overrides,
  };
}

/** A fake Enable Banking: one bank (DKB), sessions with fixed accounts. */
function fakeApi() {
  const state = {
    transactions: [] as BankTransaction[],
    accounts: [{ uid: "uid-1", identification_hash: "hash-1", account_id: { iban: IBAN }, name: "Girokonto", currency: "EUR" }],
    sessions: 0,
    deleted: [] as string[],
    fetches: [] as { uid: string; dateFrom: string; psu?: unknown }[],
    credsSeen: [] as AppCredentials[],
    failWith: null as EnableBankingError | null,
  };
  const api = (creds: AppCredentials): BankApi => {
    state.credsSeen.push(creds);
    return {
      listAspsps: async () => [{ name: "DKB", country: "DE", maximum_consent_validity: 15_552_000 }],
      startAuthorization: async ({ state: s }) => `https://bank.example.invalid/auth?state=${s}`,
      createSession: async (): Promise<CreatedSession> => {
        state.sessions++;
        return {
          session_id: `session-${state.sessions}`,
          accounts: state.accounts.map((a) => ({ ...a, uid: `${a.uid}-s${state.sessions}` })),
          aspsp: { name: "DKB", country: "DE" },
          access: { valid_until: "2027-06-01T00:00:00Z" },
        };
      },
      deleteSession: async (id) => {
        state.deleted.push(id);
      },
      listBalances: async () => [{ balance_amount: { currency: "EUR", amount: "1234.56" }, balance_type: "CLBD" }],
      listTransactions: async (uid, dateFrom, psu) => {
        state.fetches.push({ uid, dateFrom, psu });
        if (state.failWith) throw state.failWith;
        return state.transactions;
      },
    };
  };
  return { state, deps: { config, api } satisfies Deps };
}

async function createUser(name: string, { passkey = true } = {}) {
  return prisma.user.create({
    data: {
      name,
      email: `${name}@example.invalid`,
      passwordHash: "x",
      passkeys: passkey ? { create: { credentialId: `key-${name}`, publicKey: Buffer.from("x"), name: "Handy" } } : undefined,
    },
  });
}

async function createHousehold(members: [string, HouseholdRole][]) {
  return prisma.household.create({
    data: { name: "Wir", memberships: { create: members.map(([userId, role]) => ({ userId, role })) } },
  });
}

async function connect(userId: string, householdId: string, deps: Deps) {
  await saveCredential({ userId, appId: "app-1234", privateKeyPem: PEM }, deps);
  const begun = await beginConnection({ userId, householdId, aspspName: "DKB", country: "DE" }, deps);
  if (!begun.ok) throw new Error(begun.reason);
  return completeConnection({ userId, householdId, code: "code", psu: PSU }, deps);
}

beforeEach(async () => {
  await resetDatabase();
});

describe("credentials", () => {
  it("stores the key sealed, bound to the user, and rejects bad input", async () => {
    const { deps } = fakeApi();
    const edu = await createUser("edu");

    expect(await saveCredential({ userId: edu.id, appId: "x", privateKeyPem: PEM }, deps)).toEqual({
      ok: false,
      reason: "app-id",
    });
    expect(await saveCredential({ userId: edu.id, appId: "app-1234", privateKeyPem: "nope" }, deps)).toEqual({
      ok: false,
      reason: "key",
    });
    expect(await saveCredential({ userId: edu.id, appId: "app-1234", privateKeyPem: PEM }, deps)).toEqual({
      ok: true,
    });

    const stored = await prisma.bankCredential.findUniqueOrThrow({ where: { userId: edu.id } });
    expect(stored.privateKeySealed).not.toContain("PRIVATE KEY");
    expect(unseal(stored.privateKeySealed, config.encryptionKey, `credential:${edu.id}`)).toBe(PEM.trim());
    expect(() => unseal(stored.privateKeySealed, config.encryptionKey, "credential:someone-else")).toThrow();
  });
});

describe("without a passkey", () => {
  it("refuses the key, a connection and a renewal, also when it is gone half-way", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu", { passkey: false });
    const household = await createHousehold([[edu.id, "OWNER"]]);
    const refused = { ok: false, reason: "no-passkey" };
    const bank = { userId: edu.id, householdId: household.id, aspspName: "DKB", country: "DE" };

    expect(await saveCredential({ userId: edu.id, appId: "app-1234", privateKeyPem: PEM }, deps)).toEqual(refused);
    expect(await prisma.bankCredential.count()).toBe(0);

    await prisma.passkey.create({ data: { userId: edu.id, credentialId: "k", publicKey: Buffer.from("x"), name: "Handy" } });
    await saveCredential({ userId: edu.id, appId: "app-1234", privateKeyPem: PEM }, deps);
    expect(await beginConnection(bank, deps)).toMatchObject({ ok: true });
    await prisma.passkey.deleteMany();

    expect(await beginConnection(bank, deps)).toEqual(refused);
    expect(await completeConnection({ ...bank, code: "code", psu: PSU }, deps)).toEqual(refused);
    expect(state.sessions).toBe(0);
  });
});

describe("connect and sync", () => {
  it("connects, stores sealed ids and fetches once with the owner's key and PSU headers", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    state.transactions = [tx("a"), tx("b", { credit_debit_indicator: "CRDT", debtor: { name: "Arbeitgeber" } })];

    const result = await connect(edu.id, household.id, deps);

    expect(result).toMatchObject({ ok: true, accounts: 1, sync: { status: "ok", added: 2 } });
    expect(state.credsSeen.every((c) => c.privateKeyPem === PEM.trim() && c.appId === "app-1234")).toBe(true);
    expect(state.fetches).toEqual([{ uid: "uid-1-s1", dateFrom: expect.any(String), psu: PSU }]);

    const connection = await prisma.bankConnection.findFirstOrThrow({ include: { accounts: true } });
    expect(connection.sessionIdSealed).not.toContain("session-1");
    expect(connection.accounts[0].uidSealed).not.toContain("uid-1");
    expect(connection.accounts[0]).toMatchObject({ iban: FINGERPRINT(connection.householdId), ibanLast4: "0000", name: "Girokonto" });
    expect(connection.accounts[0].syncedThrough?.toISOString().slice(0, 10)).toBe("2026-12-05");

    const rows = await prisma.transaction.findMany({ orderBy: { amount: "asc" } });
    expect(rows.map((r) => [r.source, Number(r.amount), r.counterparty, r.account, r.createdById])).toEqual([
      [TransactionSource.BANK_SYNC, -25, "REWE Markt GmbH", FINGERPRINT(household.id), edu.id],
      [TransactionSource.BANK_SYNC, 25, "Arbeitgeber", FINGERPRINT(household.id), edu.id],
    ]);
  });

  it("dedups on re-sync and applies learned rules to new rows", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    const month = await prisma.month.create({ data: { householdId: household.id, year: 2026, month: 12 } });
    const food = await prisma.expenseColumn.create({ data: { monthId: month.id, name: "Essen", position: 0 } });
    await prisma.categoryRule.create({
      data: { householdId: household.id, key: merchantKey("REWE Markt GmbH", "Einkauf")!, label: "REWE", section: Section.EXPENSE, columnName: "Essen" },
    });
    state.transactions = [tx("a")];
    await connect(edu.id, household.id, deps);

    state.transactions = [tx("a"), tx("c", { booking_date: "2026-12-07" })];
    const summary = await syncMyConnections({ userId: edu.id, householdId: household.id, psu: PSU }, deps);

    expect(summary).toMatchObject({ connections: 1, added: 1, renew: 0, failed: 0 });
    const rows = await prisma.transaction.findMany();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.columnId === food.id)).toBe(true);
    // The second fetch starts a week before the latest stored booking.
    expect(state.fetches[1].dateFrom).toBe("2026-11-28");
  });

  it("starts the first fetch after the last CSV booking of the same account", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    await prisma.transaction.create({
      data: {
        householdId: household.id,
        source: TransactionSource.DKB_GIRO,
        externalId: "csv-1",
        account: "DE00 1234 5678 9000 0000 00",
        bookingDate: new Date("2026-11-20T00:00:00Z"),
        amount: -10,
      },
    });

    await connect(edu.id, household.id, deps);

    expect(state.fetches[0].dateFrom).toBe("2026-11-21");
  });

  it("replaces IBANs stored earlier with fingerprints, for this household only", async () => {
    const { deps } = fakeApi();
    const [edu, other] = [await createUser("edu"), await createUser("other")];
    const household = await createHousehold([[edu.id, "OWNER"]]);
    const foreign = await createHousehold([[other.id, "OWNER"]]);
    await connect(edu.id, household.id, deps);
    await prisma.bankAccount.updateMany({ data: { iban: IBAN, ibanLast4: null } });
    const row = (householdId: string, externalId: string, account: string | null, counterpartyIban: string | null) => ({
      householdId, externalId, account, counterpartyIban, source: TransactionSource.BANK_SYNC, bookingDate: new Date("2026-12-01"), amount: -5,
    });
    await prisma.transaction.createMany({
      data: [
        row(household.id, "both", IBAN, "DE00999999999000001111"),
        row(household.id, "one", null, IBAN),
        row(household.id, "none", null, null),
        row(foreign.id, "foreign", IBAN, null),
      ],
    });

    await syncMyConnections({ userId: edu.id, householdId: household.id, psu: PSU }, deps);

    const print = FINGERPRINT(household.id);
    const rows = await prisma.transaction.findMany({ orderBy: { externalId: "asc" } });
    expect(rows.map((r) => [r.externalId, r.account, r.counterpartyIban])).toEqual([
      ["both", print, accountFingerprint(household.id, "DE00999999999000001111")],
      ["foreign", IBAN, null],
      ["none", null, null],
      ["one", null, print],
    ]);
    expect(await prisma.bankAccount.findFirstOrThrow()).toMatchObject({ iban: print, ibanLast4: "0000" });
  });

  it("respects the minimum interval and marks a revoked consent for renewal", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    await connect(edu.id, household.id, deps);

    const quiet = await syncMyConnections(
      { userId: edu.id, householdId: household.id, psu: PSU, minIntervalMs: 60_000 },
      deps,
    );
    expect(quiet.connections).toBe(0);
    expect(state.fetches).toHaveLength(1);

    state.failWith = new EnableBankingError(401, "EXPIRED_SESSION");
    const failed = await syncMyConnections({ userId: edu.id, householdId: household.id, psu: PSU }, deps);
    expect(failed).toMatchObject({ connections: 1, renew: 1 });
    expect((await prisma.bankConnection.findFirstOrThrow()).invalidSince).not.toBeNull();

    // Expired connections are not fetched again until renewed.
    const after = await syncMyConnections({ userId: edu.id, householdId: household.id, psu: PSU }, deps);
    expect(after).toMatchObject({ connections: 0, renew: 1 });
    expect(state.fetches).toHaveLength(2);
  });

  it("renewal replaces the session, keeps the account and its position, ends the old session", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    state.transactions = [tx("a")];
    await connect(edu.id, household.id, deps);
    await prisma.bankConnection.updateMany({ data: { invalidSince: new Date(), remindedStage: 0 } });

    const renewed = await completeConnection(
      { userId: edu.id, householdId: household.id, code: "code-2", psu: PSU },
      deps,
    );

    expect(renewed).toMatchObject({ ok: true, sync: { status: "ok", added: 0 } });
    expect(await prisma.bankConnection.count()).toBe(1);
    expect(await prisma.bankAccount.count()).toBe(1);
    // A new consent: no longer invalid, and the reminders start over.
    expect(await prisma.bankConnection.findFirstOrThrow()).toMatchObject({ invalidSince: null, remindedStage: null });
    expect(state.deleted).toEqual(["session-1"]);
    expect(state.fetches[1]).toMatchObject({ uid: "uid-1-s2", dateFrom: "2026-11-28" });
  });

  it("rejects a session without linked accounts and ends it", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    state.accounts = [];

    expect(await connect(edu.id, household.id, deps)).toEqual({ ok: false, reason: "no-accounts" });
    expect(state.deleted).toEqual(["session-1"]);
    expect(await prisma.bankConnection.count()).toBe(0);
  });
});

describe("who may do what", () => {
  it("a viewer cannot connect, and another member cannot sync or remove someone's connection", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const pia = await createUser("pia");
    const viewer = await createUser("vera");
    const household = await createHousehold([
      [edu.id, "OWNER"],
      [pia.id, "EDITOR"],
      [viewer.id, "VIEWER"],
    ]);
    await connect(edu.id, household.id, deps);

    await saveCredential({ userId: viewer.id, appId: "app-5678", privateKeyPem: PEM }, deps);
    expect(
      await beginConnection({ userId: viewer.id, householdId: household.id, aspspName: "DKB", country: "DE" }, deps),
    ).toEqual({ ok: false, reason: "not-allowed" });

    // Pia has no credential and no connection of her own: nothing to sync.
    const piaSync = await syncMyConnections({ userId: pia.id, householdId: household.id, psu: PSU }, deps);
    expect(piaSync.connections).toBe(0);
    expect(state.fetches).toHaveLength(1);

    const connection = await prisma.bankConnection.findFirstOrThrow();
    expect(await disconnect({ userId: pia.id, connectionId: connection.id }, deps)).toBe(false);
    expect(await prisma.bankConnection.count()).toBe(1);
  });

  it("an owner who became a viewer fetches nothing", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    await connect(edu.id, household.id, deps);
    await prisma.membership.updateMany({ data: { role: "VIEWER" } });

    const summary = await syncMyConnections({ userId: edu.id, householdId: household.id, psu: PSU }, deps);
    expect(summary.connections).toBe(0);
    expect(state.fetches).toHaveLength(1);
  });

  it("a new app marks old connections for renewal; removing the credential ends everything but keeps transactions", async () => {
    const { state, deps } = fakeApi();
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    state.transactions = [tx("a")];
    await connect(edu.id, household.id, deps);

    await saveCredential({ userId: edu.id, appId: "app-9999", privateKeyPem: PEM }, deps);
    expect((await prisma.bankConnection.findFirstOrThrow()).invalidSince).not.toBeNull();

    await removeCredential(edu.id, deps);
    expect(state.deleted).toEqual(["session-1"]);
    expect(await prisma.bankConnection.count()).toBe(0);
    expect(await prisma.bankCredential.count()).toBe(0);
    expect(await prisma.transaction.count()).toBe(1);
  });
});

// The CSV import still works through the shared insert helper.
describe("csv import after the refactor", () => {
  it("stores and dedups a statement", async () => {
    const edu = await createUser("edu");
    const household = await createHousehold([[edu.id, "OWNER"]]);
    const text = [
      '"Girokonto";"DE00 1234 5678 9000 0000 00"',
      '""',
      '"Kontostand vom 31.03.2026:";"1.000,00 €"',
      '""',
      '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
      '"02.03.26";"02.03.26";"Gebucht";"Max Mustermann";"REWE Markt GmbH";"Einkauf";"Ausgang";"DE00999";"-12,30";"";"";""',
    ].join("\n");
    const args = { householdId: household.id, userId: edu.id, text };
    const first = await storeStatement(prisma, args);
    const second = await storeStatement(prisma, args);
    expect(first.added).toBe(1);
    expect(second).toMatchObject({ added: 0, duplicates: 1 });
    const row = await prisma.transaction.findFirstOrThrow();
    expect(row.account).toBe(FINGERPRINT(household.id));
    expect(isFingerprint(row.counterpartyIban!)).toBe(true);
  });
});

vi.setConfig({ testTimeout: 20_000 });

describe("deleting an account or household", () => {
  it("ends the sessions once the rows are gone, only those concerned", async () => {
    const { deps, state } = fakeApi();
    const [edu, anna] = [await createUser("edu"), await createUser("anna")];
    const household = await createHousehold([[edu.id, "OWNER"], [anna.id, "EDITOR"]]);
    await connect(edu.id, household.id, deps);
    await connect(anna.id, household.id, deps);

    const endEdu = await prepareSessionEnd({ userId: edu.id }, deps);
    await prisma.user.delete({ where: { id: edu.id } });
    expect(state.deleted).toEqual([]);
    await endEdu();
    expect(state.deleted).toEqual(["session-1"]);

    const endAll = await prepareSessionEnd({ householdId: household.id }, deps);
    await prisma.household.delete({ where: { id: household.id } });
    await endAll();
    expect(state.deleted).toEqual(["session-1", "session-2"]);
  });

  it("does nothing without bank sync", async () => {
    const edu = await createUser("edu");
    await expect((await prepareSessionEnd({ userId: edu.id }, null))()).resolves.toBeUndefined();
  });
});
