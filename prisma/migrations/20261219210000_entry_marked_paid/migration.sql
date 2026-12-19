-- Additive: ticking a plan entry as paid by hand.
ALTER TABLE "Entry" ADD COLUMN "markedPaid" BOOLEAN NOT NULL DEFAULT false;
