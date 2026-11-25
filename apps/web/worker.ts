// The deployed Worker: Cloudflare Access verification in front of the OpenNext app.
// "@opennext/worker" is the file `opennextjs-cloudflare build` generates (see `alias` in wrangler.jsonc).
import openNext from "@opennext/worker";
import { createWorker } from "./src/access/worker-handler";

export default createWorker(openNext);
