import { IconChart, IconHome, IconList, IconPiggy } from "@/components/icons";
import type { TabItem } from "@/components/ui";

/**
 * The top-level destinations (prototype C plus Verlauf, Edu 2026-12-18; Start and
 * Budget merged into "Monat", Edu 2026-12-21), shared by the mobile tab
 * bar and the desktop sidebar so both always list the same places.
 * An account is part of Sparen; the standard plan lives under Profil.
 */
export const NAV_ITEMS: ReadonlyArray<TabItem> = [
  { href: "/dashboard", label: "Monat", icon: <IconHome />, exact: true },
  { href: "/dashboard/umsaetze", label: "Umsätze", icon: <IconList /> },
  { href: "/dashboard/verlauf", label: "Verlauf", icon: <IconChart /> },
  { href: "/dashboard/sparkonten", label: "Sparen", icon: <IconPiggy /> },
];
