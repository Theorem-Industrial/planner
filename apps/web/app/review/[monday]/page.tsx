import { renderReview } from "@/features/review/render-review";

export const dynamic = "force-dynamic";

export default async function ReviewPage({ params }: { params: Promise<{ monday: string }> }) {
  return renderReview((await params).monday);
}
