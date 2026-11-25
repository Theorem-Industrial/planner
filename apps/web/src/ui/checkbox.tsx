import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cx } from "./cx";

export type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children"> & {
  label: ReactNode;
};

/** The whole row is the 44px target; the visible box is 24px. */
export function Checkbox({ label, className, id, ...props }: CheckboxProps) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <label
      htmlFor={inputId}
      className={cx("inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-3 text-sm", className)}
    >
      <input
        id={inputId}
        type="checkbox"
        className="cc-checkbox size-6 shrink-0 cursor-pointer appearance-none rounded-sm border-2 border-ink-muted bg-surface checked:border-accent checked:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}
