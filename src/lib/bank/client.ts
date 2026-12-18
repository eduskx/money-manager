// Minimal Enable Banking API client (https://enablebanking.com/docs/api).
// Server only: it signs requests with the app's private key.
//
// Privacy: response bodies are bank data. Nothing here logs a body; errors
// carry only the HTTP status and Enable Banking's error code.

import { createPrivateKey, randomUUID, sign } from "node:crypto";

import { z } from "zod";


/**
 * Enable Banking's API. ENABLE_BANKING_API_URL points it at a local mock
 * for end-to-end tests of the connect flow (never set in Vercel).
 */
export const API_BASE = process.env.ENABLE_BANKING_API_URL || "https://api.enablebanking.com";

/** One person's Enable Banking application (see BankCredential). */
export type AppCredentials = { appId: string; privateKeyPem: string };

/** Vercel or a textarea may turn newlines into "\n" or "\r\n". */
export function normalizePem(value: string): string {
  return value.replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim();
}

/**
 * Checks an uploaded key before it is stored: a PEM private key, RSA, at
 * least 2048 bits. Returns the normalized PEM, or null.
 */
export function validatePrivateKey(pem: string): string | null {
  const normalized = normalizePem(pem);
  if (!normalized.includes("PRIVATE KEY")) return null;
  try {
    const key = createPrivateKey(normalized);
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
    return key.asymmetricKeyType === "rsa" && bits >= 2048 ? normalized : null;
  } catch {
    return null;
  }
}

/**
 * Application ids are UUIDs in Enable Banking's examples. Checked loosely
 * (it goes into a JWT header, so only token-safe characters).
 */
export function isPlausibleAppId(value: string): boolean {
  return /^[A-Za-z0-9-]{8,64}$/.test(value.trim());
}

/** A JWT lives at most a day; an hour is plenty for one request. */
const TOKEN_TTL_SECONDS = 3600;

/** RS256 JWT as Enable Banking expects it: `kid` = application id. */
export function signToken(config: AppCredentials, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ typ: "JWT", alg: "RS256", kid: config.appId })}.${part({
    iss: "enablebanking.com",
    aud: "api.enablebanking.com",
    iat,
    exp: iat + TOKEN_TTL_SECONDS,
  })}`;
  const signature = sign("RSA-SHA256", Buffer.from(unsigned), config.privateKeyPem);
  return `${unsigned}.${signature.toString("base64url")}`;
}

export class EnableBankingError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`Enable Banking request failed: ${status}${code ? ` ${code}` : ""}`);
    this.name = "EnableBankingError";
  }

  /** The consent is gone (expired, revoked at the bank, closed). Renew it. */
  get sessionInvalid(): boolean {
    return (
      this.status === 401 ||
      this.status === 403 ||
      (this.code !== null && /SESSION|EXPIRED|CONSENT|UNAUTHORI[SZ]ED/i.test(this.code))
    );
  }

  get rateLimited(): boolean {
    return this.status === 429 || (this.code !== null && /RATE_LIMIT/i.test(this.code));
  }
}

/**
 * Who asked. Sent with data requests the member started themselves: the
 * bank then counts the fetch as user-initiated, and the PSD2 limit of about
 * four background fetches per day does not apply.
 */
export type PsuContext = { ipAddress: string; userAgent: string };

// --- Response shapes (only the fields we use; zod drops the rest) ---------

const aspspSchema = z.object({
  name: z.string(),
  country: z.string(),
  maximum_consent_validity: z.number().int().positive().nullish(),
});
export type Aspsp = z.infer<typeof aspspSchema>;

const accountSchema = z.object({
  uid: z.string(),
  identification_hash: z.string(),
  account_id: z.object({ iban: z.string().nullish() }).nullish(),
  name: z.string().nullish(),
  currency: z.string().nullish(),
  // ISO 20022 code: "CACC" current account, "SVGS" savings.
  cash_account_type: z.string().nullish(),
});
export type SessionAccount = z.infer<typeof accountSchema>;

const sessionSchema = z.object({
  session_id: z.string(),
  accounts: z.array(accountSchema),
  aspsp: z.object({ name: z.string(), country: z.string() }),
  access: z.object({ valid_until: z.string() }),
});
export type CreatedSession = z.infer<typeof sessionSchema>;

const partySchema = z.object({ name: z.string().nullish() }).nullish();
const partyAccountSchema = z.object({ iban: z.string().nullish() }).nullish();

const transactionSchema = z.object({
  entry_reference: z.string().nullish(),
  transaction_id: z.string().nullish(),
  transaction_amount: z.object({ currency: z.string(), amount: z.string() }),
  credit_debit_indicator: z.enum(["CRDT", "DBIT"]),
  status: z.string().nullish(),
  booking_date: z.string().nullish(),
  value_date: z.string().nullish(),
  transaction_date: z.string().nullish(),
  creditor: partySchema,
  debtor: partySchema,
  creditor_account: partyAccountSchema,
  debtor_account: partyAccountSchema,
  remittance_information: z.array(z.string()).nullish(),
  bank_transaction_code: z.object({ description: z.string().nullish() }).nullish(),
});
export type BankTransaction = z.infer<typeof transactionSchema>;

const balancesSchema = z.object({
  balances: z.array(
    z.object({
      balance_amount: z.object({ currency: z.string(), amount: z.string() }),
      balance_type: z.string().nullish(),
    }),
  ),
});
export type BankBalance = z.infer<typeof balancesSchema>["balances"][number];

const transactionsPageSchema = z.object({
  transactions: z.array(transactionSchema),
  continuation_key: z.string().nullish(),
});

// --- Requests --------------------------------------------------------------

type Fetch = typeof fetch;

export class EnableBankingClient {
  constructor(
    private readonly config: AppCredentials,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method?: string; body?: unknown; psu?: PsuContext } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${signToken(this.config)}`,
      Accept: "application/json",
    };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    if (init.psu) {
      headers["Psu-Ip-Address"] = init.psu.ipAddress;
      headers["Psu-User-Agent"] = init.psu.userAgent;
    }

    const response = await this.fetchImpl(`${API_BASE}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });

    if (!response.ok) {
      let code: string | null = null;
      try {
        const body: unknown = await response.json();
        const parsed = z.object({ error: z.string().optional(), code: z.unknown() }).safeParse(body);
        if (parsed.success) code = parsed.data.error ?? (typeof parsed.data.code === "string" ? parsed.data.code : null);
      } catch {
        // No JSON body: status alone.
      }
      throw new EnableBankingError(response.status, code);
    }
    return schema.parse(await response.json());
  }

  async listAspsps(country: string): Promise<Aspsp[]> {
    const params = new URLSearchParams({ country, psu_type: "personal", service: "AIS" });
    const data = await this.request(`/aspsps?${params}`, z.object({ aspsps: z.array(aspspSchema) }));
    return data.aspsps;
  }

  /** Starts the bank approval. Returns the URL to send the member to. */
  async startAuthorization(args: {
    aspsp: { name: string; country: string };
    validUntil: Date;
    redirectUrl: string;
    state: string;
  }): Promise<string> {
    const data = await this.request("/auth", z.object({ url: z.string().url() }), {
      method: "POST",
      body: {
        // Least privilege: read balances and transactions, nothing else.
        access: { valid_until: args.validUntil.toISOString(), balances: true, transactions: true },
        aspsp: args.aspsp,
        state: args.state,
        redirect_url: args.redirectUrl,
        psu_type: "personal",
        language: "de",
      },
    });
    return data.url;
  }

  /** Exchanges the code from the redirect for a session with its accounts. */
  createSession(code: string): Promise<CreatedSession> {
    return this.request("/sessions", sessionSchema, { method: "POST", body: { code } });
  }

  /** Ends the consent at Enable Banking (and at the bank where possible). */
  async deleteSession(sessionId: string): Promise<void> {
    await this.request(`/sessions/${encodeURIComponent(sessionId)}`, z.unknown(), { method: "DELETE" });
  }

  /** The account's balances as the bank reports them (several types). */
  async listBalances(accountUid: string, psu?: PsuContext): Promise<BankBalance[]> {
    const data = await this.request(`/accounts/${encodeURIComponent(accountUid)}/balances`, balancesSchema, { psu });
    return data.balances;
  }

  /** All booked transactions since `dateFrom` (follows continuation keys). */
  async listTransactions(
    accountUid: string,
    dateFrom: string,
    psu?: PsuContext,
  ): Promise<BankTransaction[]> {
    const all: BankTransaction[] = [];
    let continuationKey: string | null | undefined;
    // A guard against a server that keeps returning keys: 100 pages is far
    // more than a year of any private account.
    for (let page = 0; page < 100; page++) {
      const params = new URLSearchParams({ date_from: dateFrom, transaction_status: "BOOK" });
      if (continuationKey) params.set("continuation_key", continuationKey);
      const data = await this.request(
        `/accounts/${encodeURIComponent(accountUid)}/transactions?${params}`,
        transactionsPageSchema,
        { psu },
      );
      all.push(...data.transactions);
      continuationKey = data.continuation_key;
      if (!continuationKey) return all;
    }
    throw new Error("Enable Banking returned too many transaction pages");
  }
}

/** A random value for the OAuth-style `state` parameter. */
export function newState(): string {
  return randomUUID();
}
