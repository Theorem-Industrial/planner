import { redirect } from "next/navigation";
import { isoDate, sundayOf } from "@planner/domain/dates";

export const dynamic = "force-dynamic";

export default function WeekIndex() {
  redirect(`/week/${sundayOf(isoDate())}`);
}
