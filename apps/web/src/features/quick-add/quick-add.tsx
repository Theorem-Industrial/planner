"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { isoDate } from "@planner/domain/dates";
import { getOrg, isOrgId, type OrgId } from "@planner/domain/orgs";
import { parseQuickAdd, type QuickAddError } from "@planner/domain/quick-add";
import { quickAddAction } from "./actions";
import type { QuickAddOutcome } from "./submit";

/** `/items/[org]` gives that org; every other page gives `personal`. */
export function defaultOrgForPath(pathname: string | null): OrgId {
  const match = /^\/items\/([^/]+)\/?$/.exec(pathname ?? "");
  const id = match?.[1];
  return id && isOrgId(id) ? id : "personal";
}

export function describeQuickAddError(e: QuickAddError): string {
  switch (e.code) {
    case "unknown_org":
      return `Unknown org "${e.token}". Use #truda, #theorem, #arena or #personal.`;
    case "bad_slot":
      return `"${e.token}" isn't a slot. Use !a1–!a4 or !b1–!b9.`;
    case "slot_org_mismatch":
      return `${e.slot} needs a ${e.required} org, but ${getOrg(e.org).label} isn't.`;
    case "duplicate":
      return `More than one ${e.field.replace("_", " ")} ("${e.token}").`;
    case "priority_slot_conflict":
      return `!${e.priority.toLowerCase()} conflicts with slot ${e.slot}.`;
    case "empty_title":
      return "Add a title.";
  }
}

type Props = {
  defaultOrg: OrgId;
  onSave?: (input: { input: string; defaultOrg: OrgId }) => Promise<QuickAddOutcome>;
  /** Injected in tests; defaults to the real date. */
  today?: string;
};

const chip =
  "inline-flex min-h-7 items-center rounded-full border border-line px-2.5 text-xs font-medium";

/**
 * Quick add: `n` on desktop and a floating + on iPhone open a bottom sheet with
 * a live preview of the parsed fields. Mounted once in the app shell.
 */
export function QuickAdd({ defaultOrg, onSave = quickAddAction, today }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") return setOpen(false);
      if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const parsed = useMemo(() => parseQuickAdd(text, today ?? isoDate()), [text, today]);
  const org = parsed.org ?? defaultOrg;
  const touched = text.trim().length > 0;
  // `empty_title` is only worth showing once something has been typed.
  const errors = touched ? parsed.errors : [];
  const messages = [...errors.map(describeQuickAddError), ...(serverError ? [serverError] : [])];
  const canSave = touched && parsed.errors.length === 0 && !saving;

  const router = useRouter();

  function close() {
    setOpen(false);
    setText("");
    setServerError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setServerError(null);
    try {
      const out = await onSave({ input: text, defaultOrg });
      if (out.ok) {
        close();
        router.refresh(); // the new item shows on the page you're on
        return;
      }
      if (out.storeError) {
        setServerError(
          out.storeError.code === "invalid" ? out.storeError.message : `Couldn't save: ${out.storeError.code}`,
        );
      }
    } catch {
      setServerError("Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="Quick add"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 flex size-14 items-center justify-center rounded-full bg-accent text-2xl text-white shadow-lg md:hidden"
      >
        +
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex items-end justify-center md:items-start md:pt-24">
          <div className="absolute inset-0 bg-black/40" onClick={close} aria-hidden="true" />
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onSubmit={submit}
            className="relative w-full max-w-lg rounded-t-2xl border border-line bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:rounded-2xl"
          >
            <h2 id={titleId} className="mb-3 text-sm font-semibold">
              Quick add
            </h2>
            <input
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Call Sam #truda !a1 fri"
              aria-label="Quick add"
              aria-describedby={messages.length ? errorId : undefined}
              aria-invalid={messages.length > 0}
              autoComplete="off"
              className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-base"
            />

            <div aria-label="Preview" className="mt-3 flex min-h-7 flex-wrap items-center gap-2">
              {parsed.title && <span className="text-sm font-medium">{parsed.title}</span>}
              {touched && (
                <>
                  <span className={chip}>{getOrg(org).label}</span>
                  {parsed.slot && <span className={chip}>{parsed.slot}</span>}
                  {parsed.priority && !parsed.slot && <span className={chip}>Priority {parsed.priority}</span>}
                  {parsed.due_date && <span className={chip}>{parsed.due_date}</span>}
                </>
              )}
            </div>

            {messages.length > 0 && (
              <ul id={errorId} role="alert" className="mt-2 space-y-1 text-sm text-red-600 dark:text-red-400">
                {messages.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={close} className="min-h-11 min-w-11 rounded-xl px-4 text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSave}
                className="min-h-11 min-w-11 rounded-xl bg-accent px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                Add
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

/** Reads the current route to pick the default org. */
export function QuickAddHost() {
  return <QuickAdd defaultOrg={defaultOrgForPath(usePathname())} />;
}
