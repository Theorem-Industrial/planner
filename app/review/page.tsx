import { redirect } from "next/navigation";
import { isoDate, mondayOf } from "@/domain/dates";

export const dynamic = "force-dynamic";

export default function ReviewIndex() {
  redirect(`/review/${mondayOf(isoDate())}`);
}
