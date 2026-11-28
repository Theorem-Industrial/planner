"use client";

import Link from "next/link";
import type { ComponentType } from "react";
import { cx } from "./cx";
import { CalendarIcon, FocusIcon, GearIcon, SummaryIcon, TasksIcon } from "./icons";

/** `short` is the iPhone tab bar label (HIG: one short word under an icon); `label` is the full name. */
export const TABS = [
  { id: "summary", label: "Summary", short: "Summary", href: "/summary" },
  { id: "calendar", label: "Calendar", short: "Calendar", href: "/calendar" },
  { id: "week", label: "Weekly Focus", short: "Focus", href: "/week" },
  { id: "items", label: "All Tasks", short: "Tasks", href: "/items" },
] as const;

const ICONS: Record<(typeof TABS)[number]["id"], ComponentType> = {
  summary: SummaryIcon,
  calendar: CalendarIcon,
  week: FocusIcon,
  items: TasksIcon,
};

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
          ? "fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface/85 px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden"
          : "hidden w-56 shrink-0 flex-col gap-1 border-r border-line p-4 md:flex",
      )}
    >
      {!bottom && <p className="mb-4 px-3 text-sm font-semibold tracking-tight">Command Center</p>}
      {TABS.map((tab) => {
        const isActive = tab.id === active;
        const Icon = ICONS[tab.id];
        return (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={isActive ? "page" : undefined}
            aria-label={bottom ? tab.label : undefined}
            onClick={() => onSelect?.(tab.id)}
            className={cx(
              "flex min-h-11 min-w-11 items-center font-medium",
              bottom
                ? "flex-1 flex-col justify-center gap-0.5 py-1 text-[10px]"
                : "justify-start gap-3 rounded-md px-3 text-sm",
              isActive ? (bottom ? "text-accent" : "bg-accent/10 text-accent") : "text-ink-muted hover:text-ink",
            )}
          >
            <Icon />
            {bottom ? tab.short : tab.label}
          </Link>
        );
      })}
      {!bottom && (
        <Link
          href="/settings"
          className="mt-auto flex min-h-11 min-w-11 items-center gap-3 rounded-md px-3 text-sm font-medium text-ink-muted hover:text-ink"
        >
          <GearIcon />
          Settings
        </Link>
      )}
    </nav>
  );
}
