import { addDays, weekday } from "@planner/domain/dates";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const parts = (date: string) => ({ y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)) - 1, d: Number(date.slice(8, 10)) });

/** "Nov 8" */
export function shortDay(date: string): string {
  const { m, d } = parts(date);
  return `${MONTHS[m]} ${d}`;
}

/** "Sun Nov 8" */
export function dueLabel(date: string): string {
  return `${DAYS[weekday(date) - 1]} ${shortDay(date)}`;
}

/** The Sunday–Saturday span of a week: "Nov 8–14", or "Nov 29 – Dec 5" across a month. */
export function rangeLabel(start: string, end: string = addDays(start, 6)): string {
  const a = parts(start);
  const b = parts(end);
  return a.m === b.m ? `${MONTHS[a.m]} ${a.d}–${b.d}` : `${shortDay(start)} – ${shortDay(end)}`;
}
