"use server";

// Reorders the categories of a month (drag in the Budget tab). Like other
// plan changes it also applies to every later month and the Standardplan,
// matched by name. Writing needs EDITOR; anything else is a silent no-op.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/auth";
import { MAX_EXPENSE_COLUMNS } from "@/lib/month";
import { memberOf } from "@/lib/household";
import { prisma } from "@/lib/prisma";
import { isSameSet, orderByNames } from "@/lib/column-order";

const Input = z.object({
  monthId: z.string().min(1).max(64),
  ids: z.array(z.string().min(1).max(64)).min(1).max(MAX_EXPENSE_COLUMNS),
});

export async function reorderColumns(input: z.input<typeof Input>): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const parsed = Input.safeParse(input);
  if (!parsed.success) return;
  const { monthId, ids } = parsed.data;

  const month = await prisma.month.findFirst({
    where: { id: monthId, household: memberOf(session.user.id, "EDITOR") },
    select: {
      householdId: true,
      year: true,
      month: true,
      columns: { select: { id: true, name: true } },
    },
  });
  if (!month || !isSameSet(ids, month.columns.map((c) => c.id))) return;

  const nameOf = new Map(month.columns.map((c) => [c.id, c.name]));
  const names = ids.map((id) => nameOf.get(id) ?? "");
  const later =
    month.year !== null && month.month !== null
      ? [{ year: { gt: month.year } }, { year: month.year, month: { gt: month.month } }]
      : [];

  await prisma.$transaction(async (db) => {
    await Promise.all(
      ids.map((id, position) => db.expenseColumn.update({ where: { id }, data: { position } })),
    );
    if (later.length === 0) return; // the Standardplan itself was reordered
    const others = await db.month.findMany({
      where: { householdId: month.householdId, OR: [{ isTemplate: true }, ...later] },
      select: { columns: { select: { id: true, name: true, position: true } } },
    });
    const changes = others.flatMap((m) => orderByNames(m.columns, names));
    await Promise.all(
      changes.map(({ id, position }) =>
        db.expenseColumn.update({ where: { id }, data: { position } }),
      ),
    );
  });
  revalidatePath("/dashboard", "layout");
}
