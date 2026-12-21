/** "VON HAND · 2" above a group of entries in a budget sheet. */
export function GroupHeading({ label, count }: { label: string; count: number | string }) {
  return (
    <h3 className="mx-1 mb-1 flex justify-between text-micro font-bold tracking-[0.12em] text-muted uppercase">
      <span>{label}</span>
      <span className="tabular-nums">{count}</span>
    </h3>
  );
}
