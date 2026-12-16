import { buildDemoStatement } from "@/lib/demo-statement";

// A made-up DKB export of LAST month, to try the import without a real
// bank file (guest mode, recruiters). The guest's own seed holds this
// month, so this file adds new rows and shows the rules at work.
// Public, no user data; computed per request because it depends on today.
export const dynamic = "force-dynamic";

export function GET() {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const year = last.getFullYear();
  const month = last.getMonth() + 1;
  return new Response(buildDemoStatement(year, month, now), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="beispiel-umsaetze-${year}-${String(month).padStart(2, "0")}.csv"`,
      "X-Robots-Tag": "noindex",
    },
  });
}
