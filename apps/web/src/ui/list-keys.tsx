"use client";

import { useEffect } from "react";
import { isTypingTarget } from "./shortcuts";

/** Mark a list row with this attribute to make it reachable by j/k and x. */
export const ROW_ATTR = "data-nav-row";

/**
 * Desktop list navigation: `j`/`k` move focus between rows, `x` clicks the
 * focused row's checkbox. The checkbox's own handler does the work, so this
 * only forwards the click.
 */
export function useListKeys() {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (e.key !== "j" && e.key !== "k" && e.key !== "x") return;
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const rows = Array.from(document.querySelectorAll<HTMLElement>(`[${ROW_ATTR}]`));
      if (rows.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const current = rows.findIndex((r) => r === active || r.contains(active));
      if (e.key === "x") {
        if (current < 0) return;
        e.preventDefault();
        rows[current]!.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
        return;
      }
      e.preventDefault();
      const next =
        e.key === "j"
          ? Math.min(rows.length - 1, current + 1)
          : current < 0
            ? 0
            : Math.max(0, current - 1);
      rows[next]!.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
