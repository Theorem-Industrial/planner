"use client";

import { useState, type FormEvent } from "react";
import type { BoardCheck } from "@planner/domain/types";
import { Button, Card } from "@/ui";
import { setBoardCheckAction, type BoardCheckOutcome } from "./actions";

export const BOARD_QUESTION = "Would I be embarrassed to share my top 2 business A's with my board?";

export type BoardCheckCardProps = {
  sunday: string;
  boardCheck: BoardCheck | null;
  onSave?: (input: { sunday: string; passed: boolean; notes: string }) => Promise<BoardCheckOutcome>;
};

/** The weekly board check, shown next to A1–A2: pass or fail plus notes. */
export function BoardCheckCard({ sunday, boardCheck: initial, onSave = setBoardCheckAction }: BoardCheckCardProps) {
  const [saved, setSaved] = useState(initial);
  const [passed, setPassed] = useState<boolean | null>(initial ? initial.passed : null);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (passed === null) return setError("Choose pass or fail first.");
    setError(null);
    setBusy(true);
    try {
      const r = await onSave({ sunday, passed, notes });
      if (!r.ok) return setError(r.message);
      setSaved(r.boardCheck);
    } catch {
      setError("Could not save that change.");
    } finally {
      setBusy(false);
    }
  }

  const choice = (value: boolean, label: string) => (
    <button
      type="button"
      aria-pressed={passed === value}
      onClick={() => setPassed(value)}
      className={`min-h-11 flex-1 rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent ${
        passed === value ? "border-accent bg-accent/10" : "border-line bg-surface"
      }`}
    >
      {label}
    </button>
  );

  return (
    <Card>
      <form onSubmit={submit} aria-label="Board check" className="flex flex-col gap-3">
        <p className="text-sm font-semibold">{BOARD_QUESTION}</p>
        <div className="flex gap-2" role="group" aria-label="Answer">
          {choice(true, "Pass")}
          {choice(false, "Fail")}
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
          Notes
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="rounded-lg border border-line bg-surface p-2 text-sm font-normal text-ink"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" disabled={busy}>
            Save check
          </Button>
          {saved && (
            <span role="status" className="text-xs text-ink-muted">
              Saved: {saved.passed ? "pass" : "fail"}
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}
