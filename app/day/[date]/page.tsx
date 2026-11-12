import { renderDay } from "@/features/day/render-day";

export const dynamic = "force-dynamic";

export default async function DayPage({ params }: { params: Promise<{ date: string }> }) {
  return renderDay((await params).date);
}
