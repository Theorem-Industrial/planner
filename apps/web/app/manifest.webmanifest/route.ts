import { manifest } from "@/pwa/manifest";

export const dynamic = "force-static";

/**
 * The manifest as a plain route, not the `manifest.ts` file convention: Next
 * adds a bare `<link rel="manifest">` for that convention, and behind Cloudflare
 * Access the browser must send credentials to fetch it. The layout renders the
 * link itself with `crossorigin="use-credentials"`.
 */
export function GET() {
  return new Response(JSON.stringify(manifest()), {
    headers: { "content-type": "application/manifest+json; charset=utf-8" },
  });
}
