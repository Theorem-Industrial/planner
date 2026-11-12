import { redirect } from "next/navigation";
import { isoDate, mondayOf } from "@/domain/dates";

export const dynamic = "force-dynamic";

/** Home goes to the current week until the Day view exists. */
export default function HomePage() {
  redirect(`/week/${mondayOf(isoDate())}`);
}
