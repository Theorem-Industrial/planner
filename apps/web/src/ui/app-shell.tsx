import type { ReactNode } from "react";
import { TabBar, type TabId } from "./tab-bar";

export { TABS, type TabId } from "./tab-bar";

/** Left rail on desktop, bottom tab bar on iPhone, with safe-area padding. */
export function AppShell({ active, children }: { active: TabId; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <TabBar active={active} orientation="rail" />
      <div className="flex flex-1 flex-col">
        <header className="border-b border-line px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:hidden">
          <h1 className="text-lg font-semibold tracking-tight">Command Center</h1>
        </header>
        <main className="mx-auto w-full max-w-3xl flex-1 p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:p-8">
          {children}
        </main>
      </div>
      <TabBar active={active} orientation="bottom" />
    </div>
  );
}
