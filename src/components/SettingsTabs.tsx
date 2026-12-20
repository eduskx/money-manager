import Link from "next/link";

import { cx, focusRing } from "@/components/ui";
import { SETTINGS_TAB_LABEL, settingsHref, type SettingsTab } from "@/lib/settings-tabs";

/**
 * Segmented control under the settings title (S7, Edu's pick A). Each
 * segment is a link to ?tab=, so the tab survives reloads and the back
 * button; it looks like SegmentedControl but navigates.
 */
export function SettingsTabs({ tabs, current }: { tabs: SettingsTab[]; current: SettingsTab }) {
  return (
    <nav aria-label="Einstellungen" className="mt-5">
      <ul className="flex rounded-field bg-sunken p-[3px]">
        {tabs.map((tab) => {
          const selected = tab === current;
          return (
            <li key={tab} className="min-w-0 flex-1">
              <Link
                href={settingsHref(tab)}
                replace
                scroll={false}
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
