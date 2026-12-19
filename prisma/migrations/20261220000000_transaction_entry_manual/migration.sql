-- Additive: a person linked this booking to its plan entry by hand.
ALTER TABLE "Transaction" ADD COLUMN "entryManual" BOOLEAN NOT NULL DEFAULT false;
