import { verifyAccess, type AccessDeps, type AccessEnv } from "./verify-access";

type Fetcher = { fetch(request: Request): Promise<Response> };

/** The OpenNext Worker entry (`.open-next/worker.js`), reduced to what we call. */
export type OpenNextWorker = {
  fetch(request: Request, env: unknown, ctx: unknown): Promise<Response>;
};

export type WorkerEnv = AccessEnv & { ASSETS?: Fetcher };

/**
 * The Worker's fetch handler: every request, static files and API routes
 * included, must pass `verifyAccess` before anything else runs. Static files
 * are then served from the assets binding (the config sends all requests to
 * the Worker first); everything else goes to the Next app.
 */
export function createWorker(openNext: OpenNextWorker, deps?: AccessDeps) {
  return {
    async fetch(request: Request, env: WorkerEnv, ctx: unknown): Promise<Response> {
      const denied = await verifyAccess(request, env, deps);
      if (denied) return denied;

      if (env.ASSETS && (request.method === "GET" || request.method === "HEAD")) {
        const asset = await env.ASSETS.fetch(request);
        if (asset.status !== 404) return asset;
      }
      return openNext.fetch(request, env, ctx);
    },
  };
}
