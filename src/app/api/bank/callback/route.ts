import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { EnableBankingError } from "@/lib/bank/client";
import { bankContext, decodeState, psuContext, STATE_COOKIE, STATE_COOKIE_PATH } from "@/lib/bank/context";
import { completeConnection } from "@/lib/bank/sync";
import { needsSetup } from "@/lib/first-plan-db";

// Return address of the bank approval (registered as redirect URL in the
// member's Enable Banking app). Enable Banking sends `code` and our `state`,
// or `error` when the member cancelled at the bank.
//
// Checks, in order: the state matches the cookie set when the approval
// started (CSRF: nobody can make you connect their bank), the member is
// signed in and allowed to use bank sync, and is still an EDITOR of the
// household the approval was started for (completeConnection).
//
// The outcome goes back as `?bank=` on the bank page, or on the guided setup
// while the household has no plan yet. No bank data
// in the URL or in logs.

export const dynamic = "force-dynamic";

type Outcome = "connected" | "cancelled" | "expired" | "no-accounts" | "failed";

function sameState(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const BANK_PAGE = "/dashboard/umsaetze/bank";
const SETUP_PAGE = "/dashboard/einrichten";

function back(request: NextRequest, outcome: Outcome, page = BANK_PAGE): NextResponse {
  const url = new URL(page, request.nextUrl.origin);
  url.searchParams.set("bank", outcome);
  const response = NextResponse.redirect(url);
  response.cookies.set(STATE_COOKIE, "", { path: STATE_COOKIE_PATH, maxAge: 0 });
  return response;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const saved = decodeState(request.cookies.get(STATE_COOKIE)?.value);
  const state = params.get("state");
  const code = params.get("code");

  if (!saved || !state || !sameState(saved.state, state)) return back(request, "expired");

  const ctx = await bankContext();
  if (!ctx) return back(request, "failed");

  // Started from the guided setup: go on there, with the next step.
  const page = ctx.household.id === saved.householdId && (await needsSetup(saved.householdId)) ? SETUP_PAGE : BANK_PAGE;

  if (params.get("error") || !code) return back(request, "cancelled", page);

  try {
    const result = await completeConnection(
      { userId: ctx.userId, householdId: saved.householdId, code, psu: await psuContext() },
      { config: ctx.config },
    );
    if (result.ok) return back(request, "connected", page);
    return back(request, result.reason === "no-accounts" ? "no-accounts" : "failed", page);
  } catch (error) {
    console.warn(
      "Bank callback failed",
      error instanceof EnableBankingError ? `${error.status} ${error.code ?? ""}` : error instanceof Error ? error.name : "unknown",
    );
    return back(request, "failed", page);
  }
}
