import type { ReactNode } from "react";

import { cx } from "./cx";

/**
 * Placeholder block while data loads. The pulse is switched off by the global
 * prefers-reduced-motion rule; the block then simply stays still.
 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-tile bg-sunken", className)} />;
}

/**
 * Wraps a skeleton screen: announced once as "Lädt …" to screen readers,
 * while the placeholder blocks inside stay hidden from them.
 */
export function SkeletonScreen({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">Lädt …</span>
      {children}
    </div>
  );
}
