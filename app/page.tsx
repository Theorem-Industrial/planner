import { AppShell } from "@/ui/app-shell";

export default function HomePage() {
  return (
    <AppShell active="day">
      <section className="rounded-2xl border border-line bg-surface p-6">
        <h2 className="text-lg font-semibold">Today</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Your top 3 will appear here. The Day view arrives in a later task.
        </p>
      </section>
    </AppShell>
  );
}
