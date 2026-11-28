import { isoDate } from "@planner/domain/dates";
import { handleV1 } from "@/api/v1";
import { getStore } from "@/store";

export const dynamic = "force-dynamic";

/** Read-only API v1 (DIRECTIVES §6). Access is checked by the Worker before this runs. */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const result = await handleV1(getStore(), path, { today: isoDate(), now: new Date().toISOString() });
  return Response.json(result.body, {
    status: result.status,
    headers: { "cache-control": "no-store" },
  });
}
