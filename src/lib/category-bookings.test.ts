import { describe, expect, it } from "vitest";

import { bookingDay, bookingHeading, bookingSubline, cleanCustomTitle } from "./category-bookings";

describe("category bookings", () => {
  it("formats the day short", () => {
    expect(bookingDay("2026-12-07")).toBe("7. Dez");
    expect(bookingDay("2026-03-15")).toBe("15. März");
  });

  it("leads with the own title and names the merchant below it", () => {
    const own = { merchant: "Rewe", customTitle: "Wocheneinkauf 1", date: "2026-12-07" };
    expect(bookingHeading(own)).toBe("Wocheneinkauf 1");
    expect(bookingSubline(own)).toBe("Rewe · 7. Dez");
    const plain = { ...own, customTitle: null };
    expect(bookingHeading(plain)).toBe("Rewe");
    expect(bookingSubline(plain)).toBe("7. Dez");
  });

  it("cleans an own title", () => {
    expect(cleanCustomTitle("  Wochen   einkauf ")).toBe("Wochen einkauf");
    expect(cleanCustomTitle("   ")).toBeNull();
    expect(cleanCustomTitle("x".repeat(61))).toBeUndefined();
  });
});
