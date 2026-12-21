import { redirect } from "next/navigation";

// Budget and Start are one tab now, "Monat" at /dashboard (Edu's pick C,
// 2026-12-21). Old links and bookmarks keep their month.
export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string }>;
}) {
  const { y, m } = await searchParams;
  redirect(y && m ? `/dashboard?y=${encodeURIComponent(y)}&m=${encodeURIComponent(m)}` : "/dashboard");
}
