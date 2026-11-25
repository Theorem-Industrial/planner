import type { HTMLAttributes } from "react";
import { getOrg, type OrgId } from "@planner/domain/orgs";
import { cx } from "./cx";
import { ORG_STYLE } from "./org-style";

export type ChipProps = HTMLAttributes<HTMLSpanElement> & {
  /** Colours the chip with the org's colour and defaults the label to the org name. */
  org?: OrgId;
  tone?: "neutral" | "danger";
};

/** Small read-only label (org, date, move badge). Not interactive, so no touch target. */
export function Chip({ org, tone = "neutral", className, children, ...props }: ChipProps) {
  const colour = org
    ? ORG_STYLE[org].chip
    : tone === "danger"
      ? "bg-danger/10 text-danger"
      : "bg-ink/5 text-ink-muted";
  return (
    <span
      className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", colour, className)}
      {...props}
    >
      {org && <span aria-hidden="true" className={cx("size-1.5 rounded-full", ORG_STYLE[org].dot)} />}
      {children ?? (org ? getOrg(org).label : null)}
    </span>
  );
}
