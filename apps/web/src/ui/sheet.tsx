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
  /** iOS sheet header: e.g. Cancel on the left… */
  leading?: ReactNode;
  /** …and the primary action (Save, Done) on the right. */
  trailing?: ReactNode;
};

/** Bottom sheet on mobile, centred dialog on desktop. Escape and backdrop close it. */
export function Sheet({ open, onClose, title, children, className, side, leading, trailing }: SheetProps) {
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
        <div aria-hidden="true" className="mx-auto -mt-2 mb-2 h-1.5 w-9 rounded-full bg-ink/20 md:hidden" />
        {leading || trailing ? (
          <div className="sticky -top-4 z-10 -mx-4 -mt-2 mb-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-line bg-surface-raised/95 px-2 py-1 backdrop-blur">
            <div className="justify-self-start">{leading}</div>
            <h2 id={titleId} className="text-[17px] font-semibold">
              {title}
            </h2>
            <div className="justify-self-end">{trailing}</div>
          </div>
        ) : (
          <h2 id={titleId} className="mb-3 text-lg font-semibold">
            {title}
          </h2>
        )}
        {children}
      </div>
    </div>
  );
}
