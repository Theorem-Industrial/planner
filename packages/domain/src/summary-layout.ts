/**
 * How Summary's org columns are arranged: their order and which are minimized. Saved as one
 * setting, so the layout is the same on every device. Every org always has a place in `order`.
 */
import { z } from "zod";
import type { Anchor } from "./okr-order";
import { ORG_IDS, isOrgId, type OrgId } from "./orgs";

export const summaryLayoutSchema = z.object({ order: z.array(z.string()).max(50), minimized: z.array(z.string()).max(50) });
export type SummaryLayout = { order: OrgId[]; minimized: OrgId[] };

export const DEFAULT_SUMMARY_LAYOUT: SummaryLayout = { order: [...ORG_IDS], minimized: ["theorem"] };

/** Drop unknown and repeated orgs, and add any missing ones at the end. */
export function normalizeLayout(input: { order: readonly string[]; minimized: readonly string[] }): SummaryLayout {
  return {
    order: [...new Set([...input.order.filter(isOrgId), ...ORG_IDS])],
    minimized: [...new Set(input.minimized.filter(isOrgId))],
  };
}

export function moveColumn(layout: SummaryLayout, org: OrgId, anchor: Anchor): SummaryLayout {
  const rest = layout.order.filter((o) => o !== org);
  const at = rest.findIndex((o) => o === anchor?.id);
  rest.splice(at === -1 ? rest.length : anchor!.side === "before" ? at : at + 1, 0, org);
  return { ...layout, order: rest };
}

export const toggleColumn = (layout: SummaryLayout, org: OrgId): SummaryLayout => ({
  ...layout,
  minimized: layout.minimized.includes(org) ? layout.minimized.filter((o) => o !== org) : [...layout.minimized, org],
});
