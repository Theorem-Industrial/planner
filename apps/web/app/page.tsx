import { redirect } from "next/navigation";

/** The app opens on Weekly Focus (the current week). */
export default function HomePage() {
  redirect("/week");
}
