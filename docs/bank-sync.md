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
| `BANK_SYNC_EMAILS` | Comma-separated e-mails of the people allowed to use bank sync |
| `ENABLE_BANKING_REDIRECT_URL` | Optional. Default `https://monatsblick.vercel.app/api/bank/callback` |

Changing `BANK_ENCRYPTION_KEY` makes all stored credentials unreadable: everyone
then uploads their key again and renews their connections.

## Once per person

1. Sign up at enablebanking.com and open the Control Panel.
2. API applications → new application, environment **Production**.
   - Redirect URL: `https://monatsblick.vercel.app/api/bank/callback` (exact match).
   - Privacy and terms URL: `https://monatsblick.vercel.app` (not checked in restricted mode).
   - The browser downloads the private key (`<application-id>.pem`). Keep it safe.
3. "Activate by linking accounts": pick your bank and approve at the bank.
   Only linked accounts are ever returned.
4. In Monatsblick: upload the application id and the `.pem` file, then connect
   your bank (a second bank approval, this time for Monatsblick).

Never paste the key into a chat, an issue or the repository.

## Limits

- Consent lasts up to 180 days (bank-dependent). Renewal = a new bank approval.
- Banks allow about four background fetches per day. Monatsblick only fetches
  when you open the app or press the button, which counts as user-initiated.
- Many banks return only the last 90 days after the first hour of a consent.
