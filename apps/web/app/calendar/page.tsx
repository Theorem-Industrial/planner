import { AppShell } from "@/ui/app-shell";

export default function CalendarPage() {
  return (
    <AppShell active="calendar">
      <h2 className="mb-4 text-xl font-semibold tracking-tight">Calendar</h2>
      <p className="rounded-lg border border-line bg-surface px-4 py-6 text-sm text-ink-muted">
        The calendar (month, week and day views of items with a due date) is coming. For now, due dates show on each
        item in Weekly Focus and All Tasks.
      </p>
    </AppShell>
  );
}
