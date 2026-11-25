import { isoDate } from "@planner/domain/dates";
import { renderDay } from "@/features/day/render-day";

export const dynamic = "force-dynamic";

/** Home is today's Day view. */
export default async function HomePage() {
  return renderDay(isoDate());
}
