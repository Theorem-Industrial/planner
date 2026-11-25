"use client";

import Link from "next/link";
import { cx } from "./cx";

export const TABS = [
  { id: "summary", label: "Summary", href: "/summary" },
  { id: "calendar", label: "Calendar", href: "/calendar" },
  { id: "week", label: "Weekly Focus", href: "/week" },
  { id: "items", label: "All Tasks", href: "/items" },
] as const;

export type TabId = (typeof TABS)[number]["id"];

export type TabBarProps = {
  /** The open tab; null on a page that is not a tab (Settings). */
  active: TabId | null;
  /** "bottom" is the iPhone bar, "rail" is the desktop left rail. */
  orientation: "bottom" | "rail";
  label?: string;
  onSelect?: (tab: TabId) => void;
};

export function TabBar({ active, orientation, label, onSelect }: TabBarProps) {
  const bottom = orientation === "bottom";
  return (
    <nav
      aria-label={label ?? (bottom ? "Tabs" : "Primary")}
      className={cx(
        "bg-surface",
        bottom
          ? "fixed inset-x-0 bottom-0 z-30 flex gap-1 border-t border-line px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden"
          : "hidden w-56 shrink-0 flex-col gap-1 border-r border-line p-4 md:flex",
      )}
    >
      {!bottom && <p className="mb-4 px-3 text-sm font-semibold tracking-tight">Command Center</p>}
      {TABS.map((tab) => {
        const isActive = tab.id === active;
        return (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelect?.(tab.id)}
            className={cx(
              "flex min-h-11 min-w-11 items-center rounded-md px-3 text-sm font-medium",
              bottom ? "flex-1 justify-center" : "justify-start",
              isActive ? "bg-accent/10 text-accent" : "text-ink-muted hover:text-ink",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
      {!bottom && (
        <Link
          href="/settings"
          className="mt-auto flex min-h-11 min-w-11 items-center rounded-md px-3 text-sm font-medium text-ink-muted hover:text-ink"
        >
          Settings
        </Link>
      )}
    </nav>
  );
}
