import type { OrgId } from "@planner/domain/orgs";

/** Full class names are spelled out so Tailwind can see them. */
export const ORG_STYLE: Record<OrgId, { dot: string; chip: string }> = {
  truda: { dot: "bg-org-truda", chip: "bg-org-truda-soft text-org-truda-ink" },
  theorem: { dot: "bg-org-theorem", chip: "bg-org-theorem-soft text-org-theorem-ink" },
  arena: { dot: "bg-org-arena", chip: "bg-org-arena-soft text-org-arena-ink" },
  personal: { dot: "bg-org-personal", chip: "bg-org-personal-soft text-org-personal-ink" },
};
