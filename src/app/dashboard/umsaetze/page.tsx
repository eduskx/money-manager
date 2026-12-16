import Link from "next/link";

import { IconList } from "@/components/icons";
import { AppHeader } from "@/components/shell/AppHeader";
import { buttonClasses, Card } from "@/components/ui";

// Umsätze tab. Imported transactions and the review inbox arrive with the
// CSV import (session 7); until then this is the designed empty state, with
// the way to where amounts are entered today.
export default function UmsaetzePage() {
  return (
    <div className="mx-auto max-w-[640px]">
      <AppHeader />
      <h1 className="mx-1 mt-6 text-title">Umsätze</h1>
      <Card padding="lg" className="mt-4 text-center">
        <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-sunken text-muted">
          <IconList className="h-7 w-7" />
        </span>
        <h2 className="mt-4 text-section">Noch keine Umsätze</h2>
        <p className="mx-auto mt-1.5 max-w-xs text-callout text-muted">
          Bald holt Monatsblick deine Umsätze aus der Bank oder einer CSV-Datei. Bis dahin trägst du
          Beträge im Budget ein.
        </p>
        <Link href="/dashboard/budget" className={buttonClasses({ block: true, className: "mt-5" })}>
          Zum Budget
        </Link>
      </Card>
    </div>
  );
}
