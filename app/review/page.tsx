import { redirect } from "next/navigation";
import { isoDate, sundayOf } from "@/domain/dates";

export const dynamic = "force-dynamic";

export default function ReviewIndex() {
  redirect(`/review/${sundayOf(isoDate())}`);
}
