import type { ConsentAttention } from "@/lib/bank/attention";
import { Card } from "@/components/ui";

import { RenewButton } from "./BankSync";

/**
 * Top of the profile while a bank consent of the member ends within 14 days
 * or has ended: what happens, and the one action. The badge on the avatar
 * points here.
 */
export function ConsentHint({ items }: { items: ConsentAttention[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-6 space-y-3">
      {items.map((item) => (
        <Card key={item.id} role="status">
          <div className="flex items-start gap-3">
            <span
              aria-hidden
              className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-warning text-callout font-extrabold text-canvas"
            >
              !
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-bold">{item.text}</p>
              <p className="mt-0.5 text-callout text-muted">
                {item.state.kind === "expired"
                  ? "Neue Umsätze kommen erst wieder, wenn du sie verlängerst."
                  : "Ohne Verlängerung kommen danach keine neuen Umsätze mehr."}{" "}
                Das dauert etwa eine Minute in deiner Bank-App.
              </p>
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <RenewButton bank={item.bank} label="Jetzt verlängern" primary />
          </div>
        </Card>
      ))}
    </div>
  );
}
