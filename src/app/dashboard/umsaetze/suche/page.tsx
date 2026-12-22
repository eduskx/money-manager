import { redirect } from "next/navigation";

import { bookingsHref, parseSearchParams } from "@/lib/search-filters";

// The search and "Alle Umsätze" are one list since T5; old links keep working.
export default async function SuchePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(bookingsHref(parseSearchParams(await searchParams)));
}
