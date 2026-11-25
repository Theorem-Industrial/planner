"use client";

import { useEffect, useState } from "react";
import { Sheet } from "./sheet";
import { isTypingTarget, SHORTCUTS } from "./shortcuts";

/** `?` opens the list of every keyboard shortcut. Mounted once in the root layout. */
export function ShortcutSheet() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Sheet open={open} onClose={() => setOpen(false)} title="Keyboard shortcuts">
      <ul className="flex flex-col divide-y divide-line">
        {SHORTCUTS.map((s) => (
          <li key={s.keys} className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
            <div>
              <p className="font-medium">{s.action}</p>
              <p className="text-xs text-ink-muted">{s.where}</p>
            </div>
            <kbd className="min-w-8 rounded-sm border border-line bg-ink/5 px-2 py-1 text-center font-mono text-xs">
              {s.keys}
            </kbd>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
