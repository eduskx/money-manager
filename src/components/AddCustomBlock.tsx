import { addCustomBlock } from "@/lib/actions";
import { IconPlus } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";

// Dashed tile at the end of an account's block grid. A tap creates an own
// block ("Neuer Block", e.g. ETF, Krypto) at once; it is named afterwards via
// the pencil in its sheet, like columns and accounts. Own blocks are counted
// separately and do not change the balance. No client state needed: a form
// with a server action is enough.
export function AddCustomBlock({ accountId }: { accountId: string }) {
  return (
    <form action={addCustomBlock} className="flex min-w-0">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="name" value="Neuer Block" />
      <button
        type="submit"
        className={cx(
          "flex min-h-28 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-tile border-[1.5px] border-dashed border-line p-4 text-muted",
          "transition duration-(--motion-fast) ease-standard hover:border-accent/60 hover:text-accent",
          focusRing,
        )}
      >
        <IconPlus className="h-5 w-5" />
        <span className="text-[15px] font-bold">Neuer Block</span>
        <span className="text-[12px] text-faint">zählt nicht in den Kontostand</span>
      </button>
    </form>
  );
}
