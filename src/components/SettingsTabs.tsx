"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { cx, focusRing } from "@/components/ui";
import { usePendingNavigation } from "@/components/usePendingNavigation";
import { SETTINGS_TAB_LABEL, settingsHref, type SettingsTab } from "@/lib/settings-tabs";

/**
 * Segmented control under the settings title (S7, Edu's pick A). Each
 * segment is a link to ?tab=, so the tab survives reloads and the back
 * button; it looks like SegmentedControl but navigates.
 */
export function SettingsTabs({ tabs, current }: { tabs: SettingsTab[]; current: SettingsTab }) {
  const router = useRouter();
  const { shown, go, pendingProps } = usePendingNavigation(current);
  return (
    <nav {...pendingProps} aria-label="Einstellungen" className="mt-5">
      <ul className="flex rounded-field bg-sunken p-[3px]">
        {tabs.map((tab) => {
          const selected = tab === shown;
          return (
            <li key={tab} className="min-w-0 flex-1">
              <Link
                href={settingsHref(tab)}
                replace
                scroll={false}
                onNavigate={(e) => {
                  e.preventDefault();
                  go(tab, () => router.replace(settingsHref(tab), { scroll: false }));
                }}
                aria-current={selected ? "page" : undefined}
                className={cx(
                  "flex min-h-11 items-center justify-center truncate rounded-[11px] px-1 text-callout font-bold",
                  "transition-colors duration-(--motion-fast) ease-standard",
                  focusRing,
                  selected ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                {SETTINGS_TAB_LABEL[tab]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
