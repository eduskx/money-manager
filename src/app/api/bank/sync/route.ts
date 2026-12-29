import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { scheduleClaudeCategorization } from "@/lib/ai-categorize";
import { bankContext, psuContext } from "@/lib/bank/context";
import { syncMyConnections, type SyncSummary } from "@/lib/bank/sync";

// Fetches new transactions of the member's own connections in the active
// household. A route and not a server action, because actions queue up in the
// browser and the bank can take many seconds (see request-sync.ts).

export const dynamic = "force-dynamic";

/**
 * Automatic sync (app start, return after 15 min, see auto-refresh.ts): the
 * member is present, so PSU headers lift the bank's daily limit. Two
 * minutes only absorb quick reloads.
 */
const AUTO_SYNC_INTERVAL_MS = 2 * 60 * 1000;
/** "Jetzt abrufen": at most once a minute (gentle on the bank). */
const MANUAL_SYNC_INTERVAL_MS = 60 * 1000;

const bodySchema = z.object({ auto: z.boolean() });

const FAILED: SyncSummary = { connections: 0, added: 0, autoAssigned: 0, reconciled: 0, renew: 0, failed: 1 };

/** Server actions check the origin themselves, a route has to (CSRF). */
function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  return origin !== null && URL.canParse(origin) && new URL(origin).host === host;
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new NextResponse(null, { status: 403 });
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return new NextResponse(null, { status: 400 });
  const ctx = await bankContext();
  if (!ctx) return new NextResponse(null, { status: 403 });

  try {
    const summary = await syncMyConnections(
      {
        userId: ctx.userId,
        householdId: ctx.household.id,
        psu: await psuContext(),
        minIntervalMs: body.data.auto ? AUTO_SYNC_INTERVAL_MS : MANUAL_SYNC_INTERVAL_MS,
      },
      { config: ctx.config },
    );
    if (summary.connections > 0) {
      revalidatePath("/dashboard", "layout");
      scheduleClaudeCategorization(ctx.household.id);
    }
    return NextResponse.json(summary);
  } catch (error) {
    console.warn("Bank sync failed", error instanceof Error ? error.name : "unknown");
    return NextResponse.json(FAILED);
  }
}
