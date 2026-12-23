"use client";

import { createContext, useContext, type ReactNode } from "react";

import { STANDARD_SECTION_LABELS, type SectionLabels } from "@/lib/section-labels";

const SectionLabelsContext = createContext<SectionLabels>(STANDARD_SECTION_LABELS);

/** Set once by the dashboard layout, from the active household. */
export function SectionLabelsProvider({ labels, children }: { labels: SectionLabels; children: ReactNode }) {
  return <SectionLabelsContext value={labels}>{children}</SectionLabelsContext>;
}

/** What this household calls Einnahmen and Rücklagen, with their emojis. */
export function useSectionLabels(): SectionLabels {
  return useContext(SectionLabelsContext);
}
