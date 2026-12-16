import { prisma } from "@/lib/prisma";

// Health and latency probe. Two jobs:
// 1. Keepalive target: a scheduled GitHub Action calls it once a day, so the
//    database never counts as inactive (free tiers pause idle projects).
// 2. Measurement: it splits a slow first request into its parts. The caller
//    measures the total time; this handler reports what happened inside it.
//
// Fields:
// - coldInstance: true on the first request this function instance serves,
//   i.e. Vercel just booted it (module load incl. the Prisma engine).
// - instanceAgeMs: time since this module was loaded.
// - dbMs: one `SELECT 1` round trip. On a cold instance this includes opening
//   the connection; if the database itself was asleep, it includes its wake-up.
// - region / dbRegion: where the function and the database run. Only the
//   region part of the database host is returned, never the full URL.
//
// No user data is read, so the route is public (`/api` is outside the proxy
// matcher) and safe to call anonymously.

export const dynamic = "force-dynamic";

const loadedAt = Date.now();
let served = 0;

// For the logs when the query fails: where the app tries to connect, without
// the password (only its length, to spot an empty or placeholder value).
function connectionSummary(): string {
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return `${url.username}@${url.hostname}:${url.port}${url.pathname} params=${[...url.searchParams.keys()].join(",")} pwLen=${url.password.length}`;
  } catch {
    return "DATABASE_URL missing or not a URL";
  }
}

function dbRegion(): string | null {
  try {
    const host = new URL(process.env.DATABASE_URL ?? "").hostname;
    // e.g. ep-x-pooler.eu-central-1.aws.neon.tech or
    // aws-0-eu-central-1.pooler.supabase.com
    return host.match(/[a-z]{2}-[a-z]+-\d/)?.[0] ?? null;
  } catch {
    return null;
  }
}

export async function GET() {
  const coldInstance = served === 0;
  served += 1;
  const instanceAgeMs = Date.now() - loadedAt;

  const start = performance.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    // Prisma puts its error code (e.g. P1001) on `errorCode` or `code`.
    const { errorCode, code, message } = error as {
      errorCode?: string;
      code?: string;
      message?: string;
    };
    const lastLine = String(message ?? "").trim().split("\n").pop();
    console.error(
      `[health] db check failed: code=${errorCode ?? code ?? "unknown"} ${connectionSummary()} ${lastLine}`,
    );
    return Response.json(
      { ok: false, coldInstance, instanceAgeMs },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const dbMs = Math.round(performance.now() - start);

  return Response.json(
    {
      ok: true,
      coldInstance,
      instanceAgeMs,
      dbMs,
      region: process.env.VERCEL_REGION ?? null,
      dbRegion: dbRegion(),
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "Server-Timing": `db;dur=${dbMs}`,
      },
    },
  );
}
