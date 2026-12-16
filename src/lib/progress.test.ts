import { describe, expect, it } from "vitest";

import { circumference, progress, ringDash } from "./progress";

describe("progress", () => {
  it("returns the fraction within budget", () => {
    expect(progress(214.6, 380)).toEqual({
      fraction: 214.6 / 380,
      over: false,
      percent: 56,
    });
  });

  it("clamps the fraction but keeps the real percent when overspent", () => {
    const p = progress(268.4, 250);
    expect(p.fraction).toBe(1);
    expect(p.over).toBe(true);
    expect(p.percent).toBe(107);
  });

  it("treats exactly on budget as not over", () => {
    expect(progress(250, 250)).toMatchObject({ fraction: 1, over: false });
  });

  it("clamps negative values (refunds) to empty", () => {
    expect(progress(-20, 100)).toMatchObject({ fraction: 0, over: false });
  });

  it("handles a zero plan", () => {
    expect(progress(0, 0)).toEqual({ fraction: 0, over: false, percent: 0 });
    expect(progress(12, 0)).toEqual({ fraction: 1, over: true, percent: 0 });
  });

  it("ignores non-finite input", () => {
    expect(progress(Number.NaN, 100)).toMatchObject({ fraction: 0, over: false });
  });
});

describe("ringDash", () => {
  it("covers the given share of the circumference", () => {
    const c = circumference(88);
    expect(ringDash(0.5, 88)).toBe(`${(c / 2).toFixed(2)} ${c.toFixed(2)}`);
  });

  it("clamps to 0..1", () => {
    const c = circumference(10).toFixed(2);
    expect(ringDash(-1, 10)).toBe(`0.00 ${c}`);
    expect(ringDash(2, 10)).toBe(`${c} ${c}`);
  });
});
