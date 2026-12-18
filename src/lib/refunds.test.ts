import { describe, expect, it } from "vitest";

import { referenceTokens, refundedPurchase } from "./refunds";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("referenceTokens", () => {
  it("finds order and customer numbers, not booking codes", () => {
    expect(referenceTokens("028-5934586-0241965 Amazon.de 5HM7S09NP0DNQ7W")).toEqual(["028-5934586-0241965"]);
    expect(referenceTokens("Kd.Nr. 001963293056 VK 1057650979")).toEqual(["001963293056", "1057650979"]);
    expect(referenceTokens("Lohn - Gehalt Abrechnung 10/2026")).toEqual([]);
    expect(referenceTokens(null)).toEqual([]);
  });
});

describe("refundedPurchase", () => {
  const big = { id: "p1", purpose: "028-5934586-0241965 Amazon.de 5HM7S09NP0DNQ7W", bookingDate: d("2026-11-23"), amount: -203.99 };
  const other = { id: "p2", purpose: "028-3523901-7520354 Amazon.de 85X71T8HLVLTDS4", bookingDate: d("2026-11-23"), amount: -40.27 };

  it("matches money back to the purchase with the same order number", () => {
    const refund = { purpose: "028-5934586-0241965 Amazon.de 11Q2PQ99O37KK9K", bookingDate: d("2026-11-23"), amount: 25.71 };
    expect(refundedPurchase(refund, [other, big])?.id).toBe("p1");
  });

  it("needs a shared reference, a purchase before it and enough money spent", () => {
    const base = { purpose: "028-5934586-0241965", bookingDate: d("2026-11-25"), amount: 25.71 };
    expect(refundedPurchase({ ...base, purpose: "Amazon.de Erstattung" }, [big])).toBeNull();
    expect(refundedPurchase({ ...base, bookingDate: d("2026-11-20") }, [big])).toBeNull();
    expect(refundedPurchase({ ...base, amount: 250 }, [big])).toBeNull();
    expect(refundedPurchase({ ...base, bookingDate: d("2027-06-01") }, [big])).toBeNull();
    expect(refundedPurchase({ ...base, amount: -25.71 }, [big])).toBeNull();
  });
});
