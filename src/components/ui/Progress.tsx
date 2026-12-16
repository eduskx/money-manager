import type { ReactNode } from "react";

import { progress, ringDash } from "@/lib/progress";

import { cx } from "./cx";

type ProgressBarProps = {
  value: number;
  max: number;
  /** Accessible name, e.g. "Lebensmittel". */
  label: string;
  /** Spoken value, e.g. "214,60 € von 380,00 €". Defaults to the percent. */
  valueText?: string;
  className?: string;
};

/**
 * Plan-vs-actual bar. Over budget it fills completely in the soft warning
 * amber, never in alarm red: overspending is information, not an error.
 */
export function ProgressBar({ value, max, label, valueText, className }: ProgressBarProps) {
  const p = progress(value, max);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, Math.max(0, p.percent))}
      aria-valuetext={valueText ?? `${p.percent} %`}
      className={cx("h-3 overflow-hidden rounded-full bg-sunken", className)}
    >
      <div
        className={cx(
          "h-full rounded-full transition-[width] duration-(--motion-slow) ease-standard",
          p.over ? "bg-warning" : "bg-accent",
        )}
        style={{ width: `${p.fraction * 100}%` }}
      />
    </div>
  );
}

type ProgressRingProps = {
  value: number;
  max: number;
  /** Accessible description of what the ring shows. */
  label: string;
  /** Outer size in px. The prototype hero ring is 240. */
  size?: number;
  /** Stroke width in px. */
  thickness?: number;
  /** Content in the middle (the big number). */
  children?: ReactNode;
  className?: string;
};

/** The hero ring of the start screen. Track = surface, arc = accent/warning. */
export function ProgressRing({
  value,
  max,
  label,
  size = 240,
  thickness = 22,
  children,
  className,
}: ProgressRingProps) {
  const p = progress(value, max);
  const r = (size - thickness) / 2 - 4;
  const c = size / 2;
  return (
    <div className={cx("relative mx-auto", className)} style={{ width: size, height: size }}>
      <svg
        role="img"
        aria-label={`${label}: ${p.percent} %`}
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
      >
        <circle cx={c} cy={c} r={r} fill="none" strokeWidth={thickness} className="stroke-surface" />
        <circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={ringDash(p.fraction, r)}
          className={cx(
            "transition-[stroke-dasharray] duration-(--motion-slow) ease-standard",
            p.over ? "stroke-warning" : "stroke-accent",
          )}
        />
      </svg>
      {children && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          {children}
        </div>
      )}
    </div>
  );
}
