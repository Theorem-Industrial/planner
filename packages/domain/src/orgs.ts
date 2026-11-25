/** Orgs (categories). Every item and connection has exactly one. See ARCHITECTURE §1. */

export type OrgKind = "business" | "personal";

export const ORGS = [
  { id: "truda", label: "Truda", kind: "business" },
  { id: "theorem", label: "Theorem", kind: "business" },
  { id: "arena", label: "Arena", kind: "business" },
  { id: "personal", label: "Personal", kind: "personal" },
] as const satisfies readonly { id: string; label: string; kind: OrgKind }[];

export type Org = (typeof ORGS)[number];
export type OrgId = Org["id"];

export const ORG_IDS = ORGS.map((o) => o.id) as [OrgId, ...OrgId[]];

export function isOrgId(value: string): value is OrgId {
  return (ORG_IDS as readonly string[]).includes(value);
}

export function getOrg(id: OrgId): Org {
  const org = ORGS.find((o) => o.id === id);
  if (!org) throw new RangeError(`Unknown org: ${id}`);
  return org;
}

export function orgKind(id: OrgId): OrgKind {
  return getOrg(id).kind;
}

export function orgsOfKind(kind: OrgKind): OrgId[] {
  return ORGS.filter((o) => o.kind === kind).map((o) => o.id);
}
