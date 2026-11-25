"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "./cx";

export type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  /** On desktop, dock to the right edge as a side panel instead of centring. */
  side?: boolean;
};

/** Bottom sheet on mobile, centred dialog on desktop. Escape and backdrop close it. */
export function Sheet({ open, onClose, title, children, className, side }: SheetProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className={cx("fixed inset-0 z-40 flex items-end justify-center", side ? "md:justify-end" : "md:items-center")}>
      <div data-testid="sheet-backdrop" className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(
          "relative max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-xl border border-line bg-surface-raised p-4 shadow-sheet outline-none",
          "pb-[max(1rem,env(safe-area-inset-bottom))] md:pb-4",
          side ? "md:h-full md:max-h-none md:max-w-md md:rounded-none md:border-y-0 md:border-r-0" : "md:rounded-xl",
          className,
        )}
      >
        <h2 id={titleId} className="mb-3 text-lg font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
