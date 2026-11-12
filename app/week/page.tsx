import { redirect } from "next/navigation";
import { isoDate, mondayOf } from "@/domain/dates";

export const dynamic = "force-dynamic";

export default function WeekIndex() {
  redirect(`/week/${mondayOf(isoDate())}`);
}
