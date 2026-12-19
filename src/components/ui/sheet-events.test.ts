import { describe, expect, it } from "vitest";

import { isOwnDialogEvent } from "./sheet-events";

describe("isOwnDialogEvent", () => {
  const parent = {} as EventTarget;
  const child = {} as EventTarget;

  it("accepts an event fired by the sheet's own dialog", () => {
    expect(isOwnDialogEvent({ target: parent, currentTarget: parent })).toBe(true);
  });

  it("ignores an event replayed from a nested sheet", () => {
    expect(isOwnDialogEvent({ target: child, currentTarget: parent })).toBe(false);
  });
});
