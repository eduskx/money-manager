-- "Passt so" (L4): a merchant can be checked without an own name.
-- Additive: only drops the NOT NULL constraint, no data changes.
ALTER TABLE "MerchantName" ALTER COLUMN "name" DROP NOT NULL;
