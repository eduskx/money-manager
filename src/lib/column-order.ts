// Order of the categories (expense columns) of a month. Client-safe, no Prisma.

/** Moves the item at `from` to `to` (both clamped), returns a new array. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const target = Math.max(0, Math.min(next.length - 1, to));
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
}

export type OrderableColumn = { id: string; name: string; position: number };

/**
 * Applies the order of `names` (the reordered month) to another month's
 * columns. Columns are matched by name, case-insensitive, because columns
 * are per month. A column the order does not name stays right after the
 * column it followed before, so nothing jumps to the end.
 *
 * Returns the new position of every column whose position changes.
 */
export function orderByNames(
  columns: readonly OrderableColumn[],
  names: readonly string[],
): { id: string; position: number }[] {
  const rank = new Map<string, number>();
  names.forEach((n, i) => {
    const key = n.trim().toLowerCase();
    if (!rank.has(key)) rank.set(key, i);
  });

  let last = -1;
  const keyed = [...columns]
    .sort((a, b) => a.position - b.position)
    .map((c, index) => {
      const known = rank.get(c.name.trim().toLowerCase());
      if (known !== undefined) last = known;
      // Unknown: just behind the last known one (index keeps their order).
      return { c, key: known ?? last + 0.5, index };
    });

  keyed.sort((a, b) => a.key - b.key || a.index - b.index);
  return keyed
    .map(({ c }, position) => ({ id: c.id, position, changed: c.position !== position }))
    .filter((r) => r.changed)
    .map(({ id, position }) => ({ id, position }));
}

/** True when `ids` is exactly the set of `columnIds` (no extra, none missing). */
export function isSameSet(ids: readonly string[], columnIds: readonly string[]): boolean {
  if (ids.length !== columnIds.length || new Set(ids).size !== ids.length) return false;
  const all = new Set(columnIds);
  return ids.every((id) => all.has(id));
}
