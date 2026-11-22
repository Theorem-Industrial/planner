/**
 * Quick-add parser (ARCHITECTURE §2). Turns one line of shorthand into item
 * fields. Pure: `today` is passed in, nothing reads the clock.
 *
 *   #truda #theorem #arena #personal   org (aliases: #ti = theorem, #me = personal)
 *   !a !b !c                           priority
 *   !a1…!a4, !b1…!b14                  slot (priority follows the slot)
 *   fri, tomorrow, 11/20, +3d          target date
 *
 * Anything else is the title. Problems come back in `errors`; nothing throws.
 * Tokens are whitespace-separated, so `Wow!` or `a+b` stay in the title.
 */
import * as chrono from "chrono-node";
import { addDays, isIsoDate, localIsoDate, type IsoDate } from "./dates";
import { isOrgId, orgKind, type OrgId, type OrgKind } from "./orgs";
import { isConnectionSlot, priorityFor, requiredOrgKind } from "./slots";
import { A_SLOTS, B_SLOTS, type Priority, type Slot } from "./types";

export type QuickAddError =
  | { code: "unknown_org"; token: string }
  | { code: "bad_slot"; token: string }
  | { code: "slot_org_mismatch"; slot: Slot; org: OrgId; required: OrgKind }
  | { code: "connection_slot"; slot: Slot }
  | { code: "duplicate"; field: "org" | "priority" | "slot" | "target_date"; token: string }
  | { code: "priority_slot_conflict"; priority: Priority; slot: Slot }
  | { code: "empty_title" };

export type QuickAddResult = {
  title: string;
  org: OrgId | null;
  priority: Priority | null;
  slot: Slot | null;
  target_date: IsoDate | null;
  errors: QuickAddError[];
};

const ORG_ALIASES: Record<string, OrgId> = { ti: "theorem", me: "personal" };
const ALL_SLOTS: readonly string[] = [...A_SLOTS, ...B_SLOTS];

/** Words handed to chrono. Whitelisted so ordinary title words aren't read as dates. */
const WEEKDAY_RE =
  /^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
const RELATIVE_RE = /^(today|tomorrow|tmr|tmrw)$/i;
const OFFSET_RE = /^\+(\d{1,3})([dw])$/i;
const MD_RE = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/;

function chronoDate(word: string, today: IsoDate): IsoDate | null {
  const [y = 0, m = 1, d = 1] = today.split("-").map(Number);
  const ref = new Date(y, m - 1, d, 12);
  const [hit] = chrono.parse(word, ref, { forwardDate: true });
  if (!hit || hit.text.length !== word.length) return null;
  return localIsoDate(hit.start.date());
}

/** Resolve a date token against `today`, or null when it isn't a date. */
function parseDateToken(token: string, today: IsoDate): IsoDate | null {
  const offset = OFFSET_RE.exec(token);
  if (offset) return addDays(today, Number(offset[1]) * (offset[2]?.toLowerCase() === "w" ? 7 : 1));

  const md = MD_RE.exec(token);
  if (md) {
    const month = Number(md[1]);
    const day = Number(md[2]);
    const pad = (n: number) => String(n).padStart(2, "0");
    const year = md[3] ? Number(md[3]) : Number(today.slice(0, 4));
    let date = `${year}-${pad(month)}-${pad(day)}`;
    if (!isIsoDate(date)) return null;
    // No year given and already past: it means next year.
    if (!md[3] && date < today) {
      date = `${year + 1}-${pad(month)}-${pad(day)}`;
      if (!isIsoDate(date)) return null; // 2/29 when next year isn't a leap year
    }
    return date;
  }

  if (RELATIVE_RE.test(token)) {
    return /^today$/i.test(token) ? today : addDays(today, 1);
  }

  if (WEEKDAY_RE.test(token)) {
    const date = chronoDate(token, today);
    if (!date) return null;
    // A bare weekday on that same weekday means a week from now, not today.
    return date === today ? addDays(today, 7) : date;
  }
  return null;
}

export function parseQuickAdd(input: string, today: IsoDate): QuickAddResult {
  const errors: QuickAddError[] = [];
  const title: string[] = [];
  let org: OrgId | null = null;
  let priority: Priority | null = null;
  let slot: Slot | null = null;
  let target: IsoDate | null = null;

  for (const token of input.split(/\s+/).filter(Boolean)) {
    if (token.length > 1 && token.startsWith("#")) {
      const name = token.slice(1).toLowerCase();
      const id = isOrgId(name) ? name : ORG_ALIASES[name];
      if (!id) errors.push({ code: "unknown_org", token });
      else if (org) errors.push({ code: "duplicate", field: "org", token });
      else org = id;
      continue;
    }

    if (token.length > 1 && token.startsWith("!")) {
      const name = token.slice(1).toUpperCase();
      if (name === "A" || name === "B" || name === "C") {
        if (priority) errors.push({ code: "duplicate", field: "priority", token });
        else priority = name;
      } else if (ALL_SLOTS.includes(name)) {
        if (slot) errors.push({ code: "duplicate", field: "slot", token });
        else slot = name as Slot;
      } else {
        errors.push({ code: "bad_slot", token });
      }
      continue;
    }

    const date = parseDateToken(token, today);
    if (date) {
      if (target) errors.push({ code: "duplicate", field: "target_date", token });
      else target = date;
      continue;
    }

    title.push(token);
  }

  if (slot) {
    const slotPriority = priorityFor(slot);
    if (priority && priority !== slotPriority) {
      errors.push({ code: "priority_slot_conflict", priority, slot });
    }
    priority = slotPriority;
    if (isConnectionSlot(slot)) errors.push({ code: "connection_slot", slot });
    const required = requiredOrgKind(slot);
    if (required && org && orgKind(org) !== required) {
      errors.push({ code: "slot_org_mismatch", slot, org, required });
    }
  }

  const joined = title.join(" ");
  if (!joined) errors.push({ code: "empty_title" });

  return { title: joined, org, priority, slot, target_date: target, errors };
}
