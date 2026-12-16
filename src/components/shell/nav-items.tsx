import { IconHome, IconList, IconPie, IconPiggy } from "@/components/icons";
import type { TabItem } from "@/components/ui";

/**
 * The four top-level destinations of prototype C, shared by the mobile tab
 * bar and the desktop sidebar so both always list the same places.
 * The template is part of Budget, an account part of Sparen.
 */
export const NAV_ITEMS: ReadonlyArray<TabItem> = [
  { href: "/dashboard", label: "Start", icon: <IconHome />, exact: true },
  { href: "/dashboard/umsaetze", label: "Umsätze", icon: <IconList /> },
  {
    href: "/dashboard/budget",
    label: "Budget",
    icon: <IconPie />,
    matches: ["/dashboard/vorlage"],
  },
  { href: "/dashboard/sparkonten", label: "Sparen", icon: <IconPiggy /> },
];
