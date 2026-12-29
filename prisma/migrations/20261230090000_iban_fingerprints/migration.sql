-- Additive. IBANs are replaced by fingerprints in the existing columns by the
-- app itself (src/lib/iban-fingerprint-db.ts): the key is not known to SQL.
ALTER TABLE "BankAccount" ADD COLUMN "ibanLast4" TEXT;
