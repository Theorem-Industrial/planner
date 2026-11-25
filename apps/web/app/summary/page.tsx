import { AppShell } from "@/ui/app-shell";

export default function SummaryPage() {
  return (
    <AppShell active="summary">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">Summary</h2>
      <p className="rounded-lg border border-line bg-surface px-4 py-6 text-sm text-ink-muted">
        Annual and quarterly signal, objectives and key results are coming. Open Weekly Focus to plan this week.
      </p>
    </AppShell>
  );
}
