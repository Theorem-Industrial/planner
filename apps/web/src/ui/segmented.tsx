"use client";

import type { ReactNode } from "react";
import { cx } from "./cx";

export type Segment<T extends string> = { id: T; label: ReactNode; /** Accessible name when the label is not plain text. */ name?: string };

/**
 * iOS-style segmented control (HIG: a gray track with a raised thumb on the selected
 * segment). Buttons with `aria-pressed`, so it works with a keyboard and screen readers.
 */
export function SegmentedControl<T extends string>({
  label,
  segments,
  value,
  onChange,
  className,
  stretch = false,
}: {
  label: string;
  segments: readonly Segment<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
  /** Fill the available width with equal segments (phone). */
  stretch?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={cx("flex rounded-[0.6rem] bg-ink/[0.07] p-0.5", stretch ? "w-full" : "w-fit", className)}>
      {segments.map((s) => {
        const selected = s.id === value;
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={selected}
            aria-label={s.name}
            onClick={() => onChange(s.id)}
            className={cx(
              "min-h-11 rounded-lg px-3 text-[13px] font-medium leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-accent",
              stretch && "flex-1 px-1",
              selected ? "bg-surface-raised text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]" : "text-ink-muted hover:text-ink",
            )}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}
