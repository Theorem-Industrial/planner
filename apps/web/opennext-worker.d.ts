// Types for the generated OpenNext Worker (apps/web/.open-next/worker.js), aliased in wrangler.jsonc.
declare module "@opennext/worker" {
  const worker: {
    fetch(request: Request, env: unknown, ctx: unknown): Promise<Response>;
  };
  export default worker;
}
