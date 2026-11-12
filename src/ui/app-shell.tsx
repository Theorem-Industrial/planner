import Link from "next/link";
import type { ReactNode } from "react";

export const TABS = [
  { id: "day", label: "Day", href: "/" },
  { id: "week", label: "Week", href: "/week" },
  { id: "items", label: "Items", href: "/items" },
  { id: "review", label: "Review", href: "/review" },
] as const;

export type TabId = (typeof TABS)[number]["id"];

/**
 * Placeholder app shell: left rail on desktop, bottom tab bar on iPhone.
 * The real TabBar primitive and design tokens replace this in T09.
 */
export function AppShell({ active, children }: { active: TabId; children: ReactNode }) {
  const tabLink = (tab: (typeof TABS)[number]) => {
    const isActive = tab.id === active;
    return (
      <Link
        key={tab.id}
        href={tab.href}
        aria-current={isActive ? "page" : undefined}
        className={`flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-xl px-3 text-sm font-medium md:flex-none md:justify-start ${
          isActive ? "bg-accent/10 text-accent" : "text-ink-muted hover:text-ink"
        }`}
      >
        {tab.label}
      </Link>
    );
  };

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <nav
        aria-label="Primary"
        className="hidden w-56 shrink-0 flex-col gap-1 border-r border-line bg-surface p-4 md:flex"
      >
        <p className="mb-4 px-3 text-sm font-semibold tracking-tight">Command Center</p>
        {TABS.map(tabLink)}
      </nav>

      <div className="flex flex-1 flex-col">
        <header className="border-b border-line px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:hidden">
          <h1 className="text-base font-semibold tracking-tight">Command Center</h1>
        </header>
        <main className="mx-auto w-full max-w-3xl flex-1 p-4 pb-24 md:p-8">{children}</main>
      </div>

      <nav
        aria-label="Tabs"
        className="fixed inset-x-0 bottom-0 flex gap-1 border-t border-line bg-surface px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden"
      >
        {TABS.map(tabLink)}
      </nav>
    </div>
  );
}
