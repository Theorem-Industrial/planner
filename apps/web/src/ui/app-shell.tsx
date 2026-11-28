import Link from "next/link";
import type { ReactNode } from "react";
import { GearIcon } from "./icons";
import { TabBar, type TabId } from "./tab-bar";

export { TABS, type TabId } from "./tab-bar";

/**
 * Left rail on desktop, bottom tab bar on iPhone, with safe-area padding. `wide` lets
 * boards and calendars use the full desktop width; reading pages stay at a comfortable measure.
 */
export function AppShell({ active, children, wide = false }: { active: TabId | null; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <TabBar active={active} orientation="rail" />
      <div className="flex flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-canvas/85 px-4 pb-1 pt-[max(0.25rem,env(safe-area-inset-top))] backdrop-blur-xl md:hidden">
          <h1 className="text-[15px] font-semibold tracking-tight">Command Center</h1>
          <Link href="/settings" aria-label="Settings" className="inline-flex min-h-11 min-w-11 items-center justify-center text-ink-muted">
            <GearIcon />
          </Link>
        </header>
        <main
          className={`mx-auto w-full min-w-0 flex-1 p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:p-8 ${wide ? "max-w-7xl" : "max-w-3xl"}`}
        >
          {children}
        </main>
      </div>
      <TabBar active={active} orientation="bottom" />
    </div>
  );
}
