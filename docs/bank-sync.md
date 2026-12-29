# Bank sync setup (Enable Banking)

Monatsblick reads bank transactions through [Enable Banking](https://enablebanking.com).
Its free "restricted production" mode is for private persons and their **own**
accounts only, so every person who wants bank sync creates their own Enable
Banking application. Nobody's bank is read with someone else's key.

## Once per deployment (owner of the Vercel project)

Set in Vercel, target **Production** only:

| Variable | Value |
|---|---|
| `BANK_ENCRYPTION_KEY` | 32 random bytes, base64: `openssl rand -base64 32` |
| `ENABLE_BANKING_REDIRECT_URL` | Optional. Default `https://monatsblick.vercel.app/api/bank/callback` |

With the key set, everyone who has an account can connect their own bank.
Accounts are by invitation only; guests cannot use bank sync.

### Reminder before a consent ends (optional)

From 14 days before a consent ends, the profile avatar shows a badge and the
profile a "Jetzt verlängern" hint. Web Push on top needs, also in Production:

| Variable | Value |
|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | `npx web-push generate-vapid-keys` (one pair per deployment) |
| `VAPID_SUBJECT` | Optional contact for push services. Default `https://monatsblick.vercel.app` |
| `CRON_SECRET` | `openssl rand -base64 32`. Vercel sends it to the daily cron `/api/cron/bank-reminders` |

The cron (07:00 UTC, `vercel.json`) reads only `BankConnection.validUntil` from
the database and never calls Enable Banking. It pushes 14, 3 and 1 day before
the end and once after it, to the devices of the connection's owner that
switched it on in Profil. A new VAPID key pair invalidates every device's
opt-in: everyone switches it on again.

Changing `BANK_ENCRYPTION_KEY` makes all stored credentials unreadable: everyone
then uploads their key again and renews their connections. Account fingerprints
(`src/lib/iban-fingerprint.ts`) depend on it too: transfers between own accounts
stored before the change are no longer recognized.

## Once per person

1. Sign up at enablebanking.com and open the Control Panel.
2. API applications → new application, environment **Production**.
   - Redirect URL: `https://monatsblick.vercel.app/api/bank/callback` (exact match).
   - Privacy and terms URL: `https://monatsblick.vercel.app` (not checked in restricted mode).
   - The browser downloads the private key (`<application-id>.pem`). Keep it safe.
3. "Activate by linking accounts": pick your bank and approve at the bank.
   Only linked accounts are ever returned.
4. In Monatsblick: set up a passkey if your account has none, then upload the application id and the `.pem` file, then connect
   your bank (a second bank approval, this time for Monatsblick).

Never paste the key into a chat, an issue or the repository.

## Limits

- Consent lasts up to 180 days (bank-dependent). Renewal = a new bank approval.
- Web Push on iPhone/iPad works only in the app added to the Home Screen (iOS 16.4+).
- Banks allow about four background fetches per day. Monatsblick only fetches
  when you open the app or press the button, which counts as user-initiated.
- Many banks return only the last 90 days after the first hour of a consent.
