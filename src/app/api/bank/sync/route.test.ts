import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bankContext: vi.fn(),
  syncMyConnections: vi.fn(),
  revalidatePath: vi.fn(),
  scheduleClaudeCategorization: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/ai-categorize", () => ({ scheduleClaudeCategorization: mocks.scheduleClaudeCategorization }));
vi.mock("@/lib/bank/context", () => ({
  bankContext: mocks.bankContext,
  psuContext: async () => ({ ipAddress: "0.0.0.0", userAgent: "test" }),
}));
vi.mock("@/lib/bank/sync", () => ({ syncMyConnections: mocks.syncMyConnections }));

import { POST } from "./route";

const SUMMARY = { connections: 1, added: 2, autoAssigned: 0, reconciled: 0, renew: 0, failed: 0 };

function request(body: unknown, origin: string | null = "https://app.test") {
  return new NextRequest("https://app.test/api/bank/sync", {
    method: "POST",
    headers: { host: "app.test", ...(origin && { origin }) },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.bankContext.mockResolvedValue({ userId: "u1", household: { id: "h1" }, config: {} });
  mocks.syncMyConnections.mockResolvedValue(SUMMARY);
});

describe("POST /api/bank/sync", () => {
  it.each(["https://evil.test", "null", null])("refuses origin %s", async (origin) => {
    expect((await POST(request({ auto: true }, origin))).status).toBe(403);
    expect(mocks.syncMyConnections).not.toHaveBeenCalled();
  });

  it("refuses members without bank sync", async () => {
    mocks.bankContext.mockResolvedValue(null);
    expect((await POST(request({ auto: true }))).status).toBe(403);
    expect(mocks.syncMyConnections).not.toHaveBeenCalled();
  });

  it("refuses input it does not know", async () => {
    expect((await POST(request({ auto: "yes" }))).status).toBe(400);
    expect(mocks.syncMyConnections).not.toHaveBeenCalled();
  });

  it.each([
    [true, 120_000],
    [false, 60_000],
  ])("syncs the active household, auto=%s at most every %d ms", async (auto, minIntervalMs) => {
    const response = await POST(request({ auto }));
    expect(await response.json()).toEqual(SUMMARY);
    expect(mocks.syncMyConnections).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", householdId: "h1", minIntervalMs }),
      expect.anything(),
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard", "layout");
  });

  it("reports a crash as a failed sync", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.syncMyConnections.mockRejectedValue(new Error("boom"));
    expect(await (await POST(request({ auto: true }))).json()).toMatchObject({ connections: 0, failed: 1 });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
