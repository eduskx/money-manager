// Pure parts of the bank sync: mapping, dates, encryption, request signing,
// key checks and config. No network, no database.

import { generateKeyPairSync, randomBytes, verify } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import {
  EnableBankingClient,
  EnableBankingError,
  normalizePem,
  signToken,
  validatePrivateKey,
  type BankTransaction,
} from "./client";
import { bankConfig, bankSyncAllowed, parseEncryptionKey } from "./config";
import { seal, unseal } from "./crypto";
import { amountToMinor, mapBankTransactions } from "./map";
import { connectionState, consentValidUntil, fetchStart, sameIban } from "./status";

const { privateKey: PEM, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function tx(overrides: Partial<BankTransaction> = {}): BankTransaction {
  return {
    entry_reference: "ref-1",
    transaction_amount: { currency: "EUR", amount: "12.30" },
    credit_debit_indicator: "DBIT",
    status: "BOOK",
    booking_date: "2026-12-01",
    value_date: "2026-12-02",
    creditor: { name: "REWE  Markt GmbH" },
    debtor: { name: "Max Mustermann" },
    creditor_account: { iban: "DE00 1234 5678 9000 0000 00" },
    remittance_information: ["Einkauf", "Filiale 42"],
    bank_transaction_code: { description: "Kartenzahlung" },
    ...overrides,
  };
}

describe("amountToMinor", () => {
  it("parses plain decimals into cents", () => {
    expect(amountToMinor("12.30")).toBe(1230);
    expect(amountToMinor("12.3")).toBe(1230);
    expect(amountToMinor("1234")).toBe(123400);
    expect(amountToMinor("-0.05")).toBe(-5);
  });

  it("rejects anything else", () => {
    expect(amountToMinor("12,30")).toBeNull();
    expect(amountToMinor("1.234")).toBeNull();
    expect(amountToMinor("")).toBeNull();
  });
});

describe("mapBankTransactions", () => {
  it("maps a debit: negative amount, creditor as counterparty", () => {
    const { drafts } = mapBankTransactions([tx()], "acc");
    expect(drafts).toEqual([
      {
        externalId: "bank:acc:ref:ref-1",
        bookingDate: "2026-12-01",
        valueDate: "2026-12-02",
        amountMinor: -1230,
        currency: "EUR",
        counterparty: "REWE Markt GmbH",
        counterpartyIban: "DE00123456789000000000",
        purpose: "Einkauf Filiale 42",
        bookingText: "Kartenzahlung",
      },
    ]);
  });

  it("maps a credit: positive amount, debtor as counterparty, sign of the amount ignored", () => {
    const { drafts } = mapBankTransactions(
      [tx({ credit_debit_indicator: "CRDT", transaction_amount: { currency: "EUR", amount: "-2500.00" } })],
      "acc",
    );
    expect(drafts[0]).toMatchObject({ amountMinor: 250000, counterparty: "Max Mustermann" });
  });

  it("skips pending rows and rows without date or amount", () => {
    const { drafts, skipped } = mapBankTransactions(
      [
        tx({ status: "PDNG" }),
        tx({ booking_date: null, value_date: null, transaction_date: null }),
        tx({ transaction_amount: { currency: "EUR", amount: "abc" } }),
      ],
      "acc",
    );
    expect(drafts).toHaveLength(0);
    expect(skipped).toBe(3);
  });

  it("falls back to content ids that tell identical rows apart", () => {
    const coffee = tx({ entry_reference: null, transaction_id: null });
    const { drafts } = mapBankTransactions([coffee, coffee], "acc");
    expect(drafts[0].externalId).toMatch(/^bank:acc:hash:\w+:1$/);
    expect(drafts[1].externalId).toBe(drafts[0].externalId.replace(/:1$/, ":2"));
    // Same input, same ids: a re-fetch dedups.
    expect(mapBankTransactions([coffee, coffee], "acc").drafts).toEqual(drafts);
  });

  it("keeps ids apart per account", () => {
    const a = mapBankTransactions([tx()], "a").drafts[0].externalId;
    const b = mapBankTransactions([tx()], "b").drafts[0].externalId;
    expect(a).not.toBe(b);
  });
});

describe("status helpers", () => {
  const now = new Date("2026-12-16T12:00:00Z");

  it("knows active, expiring and expired connections", () => {
    const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000);
    expect(connectionState({ validUntil: inDays(100), invalidSince: null }, now)).toEqual({
      kind: "active",
      daysLeft: 100,
    });
    expect(connectionState({ validUntil: inDays(10), invalidSince: null }, now)).toEqual({
      kind: "expiring",
      daysLeft: 10,
    });
    expect(connectionState({ validUntil: inDays(-1), invalidSince: null }, now)).toEqual({ kind: "expired" });
    expect(connectionState({ validUntil: inDays(100), invalidSince: now }, now)).toEqual({ kind: "expired" });
  });

  it("asks for the bank's maximum consent, capped at 180 days", () => {
    const hour = 3_600_000;
    expect(consentValidUntil(15_552_000, now).getTime()).toBe(now.getTime() + 180 * 86_400_000 - hour);
    expect(consentValidUntil(400 * 86_400, now).getTime()).toBe(now.getTime() + 180 * 86_400_000 - hour);
    expect(consentValidUntil(null, now).getTime()).toBe(now.getTime() + 90 * 86_400_000 - hour);
  });

  it("starts fetches after the last sync, after a CSV import, or a year back", () => {
    const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
    expect(fetchStart({ syncedThrough: d("2026-12-10"), csvThrough: d("2026-12-31"), now })).toBe("2026-12-03");
    expect(fetchStart({ syncedThrough: null, csvThrough: d("2026-11-30"), now })).toBe("2026-12-01");
    expect(fetchStart({ syncedThrough: null, csvThrough: null, now })).toBe("2025-12-16");
  });

  it("compares IBANs without spaces and case", () => {
    expect(sameIban("DE00 1234", "de001234")).toBe(true);
    expect(sameIban("DE00 1234", "DE00 1235")).toBe(false);
    expect(sameIban(null, "DE00")).toBe(false);
  });
});

describe("seal / unseal", () => {
  const key = randomBytes(32);

  it("round-trips", () => {
    expect(unseal(seal("session-123", key, "ctx"), key, "ctx")).toBe("session-123");
  });

  it("never stores the plaintext and uses a fresh IV each time", () => {
    const a = seal("session-123", key, "ctx");
    expect(a).not.toContain("session-123");
    expect(seal("session-123", key, "ctx")).not.toBe(a);
  });

  it("fails with another key, another context or a changed value", () => {
    const sealed = seal("session-123", key, "ctx");
    expect(() => unseal(sealed, randomBytes(32), "ctx")).toThrow();
    expect(() => unseal(sealed, key, "other")).toThrow();
    const [v, iv, body] = sealed.split(".");
    const flipped = Buffer.from(body, "base64url");
    flipped[0] ^= 1;
    expect(() => unseal([v, iv, flipped.toString("base64url")].join("."), key, "ctx")).toThrow();
  });
});

describe("signToken", () => {
  it("signs an RS256 JWT with the app id as kid", () => {
    const now = Date.UTC(2026, 11, 16, 12);
    const token = signToken({ appId: "app-123", privateKeyPem: PEM }, now);
    const [header, payload, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({
      typ: "JWT",
      alg: "RS256",
      kid: "app-123",
    });
    expect(JSON.parse(Buffer.from(payload, "base64url").toString())).toEqual({
      iss: "enablebanking.com",
      aud: "api.enablebanking.com",
      iat: now / 1000,
      exp: now / 1000 + 3600,
    });
    expect(
      verify("RSA-SHA256", Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, "base64url")),
    ).toBe(true);
  });
});

describe("validatePrivateKey", () => {
  it("accepts an RSA key, also with escaped newlines", () => {
    expect(validatePrivateKey(PEM)).toBe(PEM.trim());
    expect(validatePrivateKey(PEM.replace(/\n/g, "\\n"))).toBe(PEM.trim());
    expect(normalizePem(PEM.replace(/\n/g, "\r\n"))).toBe(PEM.trim());
  });

  it("rejects public keys, garbage and non-RSA keys", () => {
    expect(validatePrivateKey(publicKey)).toBeNull();
    expect(validatePrivateKey("hello")).toBeNull();
    const ec = generateKeyPairSync("ec", {
      namedCurve: "P-256",
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    expect(validatePrivateKey(ec.privateKey)).toBeNull();
  });
});

describe("config", () => {
  const key = randomBytes(32).toString("base64");

  it("is off without a valid 32-byte key", () => {
    expect(bankConfig({})).toBeNull();
    expect(bankConfig({ BANK_ENCRYPTION_KEY: randomBytes(16).toString("base64") })).toBeNull();
    expect(parseEncryptionKey(key)?.length).toBe(32);
  });

  it("allows only allowlisted, non-guest users", () => {
    const config = bankConfig({ BANK_ENCRYPTION_KEY: key, BANK_SYNC_EMAILS: " Edu@Example.org , b@example.org" });
    expect(bankSyncAllowed({ email: "edu@example.org", isGuest: false }, config)).toBe(true);
    expect(bankSyncAllowed({ email: "other@example.org", isGuest: false }, config)).toBe(false);
    expect(bankSyncAllowed({ email: "edu@example.org", isGuest: true }, config)).toBe(false);
    expect(bankSyncAllowed({ email: "edu@example.org", isGuest: false }, null)).toBe(false);
  });
});

describe("EnableBankingClient", () => {
  const creds = { appId: "app-123", privateKeyPem: PEM };

  it("follows continuation keys and sends PSU headers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ transactions: [tx()], continuation_key: "next" }))
      .mockResolvedValueOnce(Response.json({ transactions: [tx({ entry_reference: "ref-2" })] }));
    const client = new EnableBankingClient(creds, fetchMock);

    const result = await client.listTransactions("uid-1", "2026-12-01", {
      ipAddress: "203.0.113.7",
      userAgent: "Test",
    });

    expect(result.map((t) => t.entry_reference)).toEqual(["ref-1", "ref-2"]);
    const [firstUrl, firstInit] = fetchMock.mock.calls[0];
    expect(String(firstUrl)).toBe(
      "https://api.enablebanking.com/accounts/uid-1/transactions?date_from=2026-12-01&transaction_status=BOOK",
    );
    expect(firstInit?.headers).toMatchObject({ "Psu-Ip-Address": "203.0.113.7", "Psu-User-Agent": "Test" });
    expect(String(fetchMock.mock.calls[1][0])).toContain("continuation_key=next");
  });

  it("turns error responses into EnableBankingError without the body text", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ error: "EXPIRED_SESSION", message: "secret detail" }, { status: 401 }));
    const client = new EnableBankingClient(creds, fetchMock);
    const error = await client.listTransactions("uid-1", "2026-12-01").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EnableBankingError);
    expect((error as EnableBankingError).sessionInvalid).toBe(true);
    expect((error as Error).message).not.toContain("secret detail");
  });

  it("recognizes rate limits", () => {
    expect(new EnableBankingError(429, null).rateLimited).toBe(true);
    expect(new EnableBankingError(400, "ASPSP_RATE_LIMIT_EXCEEDED").rateLimited).toBe(true);
    expect(new EnableBankingError(500, null).sessionInvalid).toBe(false);
  });
});
