"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { useMonthHref } from "./useMonthHref";

/** A Link that keeps the chosen month when it leads to a month page. */
export function MonthLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const monthHref = useMonthHref();
  return <Link href={monthHref(href)} {...props} />;
}
