/**
 * Cloudflare Access verification (defense in depth, DIRECTIVES §1).
 *
 * Access already sits in front of planner.theoremindustrial.com. The Worker
 * checks the `Cf-Access-Jwt-Assertion` header itself on EVERY request, so a
 * misconfigured Access policy or a request that reaches the Worker another
 * way still gets nothing. The check FAILS CLOSED: missing configuration,
 * a missing or bad token, a failed key fetch and a wrong user all return 403.
 *
 * Checked: RS256 signature against the team's JWKS (cached), issuer, audience,
 * expiry (jose also checks not-before), and that the `email` claim equals
 * ALLOWED_EMAIL.
 *
 * Machine access (P6): an Access service token has no `email`; its JWT carries
 * the token's Client ID as `common_name`. It is accepted ONLY for a GET to
 * `/api/v1/...` and only when `common_name` equals ACCESS_SERVICE_CLIENT_ID.
 * Unset, no service token is accepted anywhere.
 *
 * Local development: `ACCESS_DEV_BYPASS=1` skips the check, but only for a
 * request to localhost/127.0.0.1/[::1]. It is read from the environment only
 * (a `.dev.vars` file or the shell) and must never appear in wrangler config.
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export const ACCESS_JWT_HEADER = "Cf-Access-Jwt-Assertion";

/** Values (not secrets) from wrangler `vars`, plus the local-only bypass. */
export type AccessEnv = {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ALLOWED_EMAIL?: string;
  /** Client ID of the Access service token allowed to GET /api/v1 (the nightly backup). Not a secret. */
  ACCESS_SERVICE_CLIENT_ID?: string;
  ACCESS_DEV_BYPASS?: string;
};

export type AccessDeps = {
  /** Key source; defaults to the team's remote JWKS (cached). Tests pass a local key set. */
  jwks?: JWTVerifyGetKey;
  /** The clock used for exp / nbf checks. */
  now?: () => Date;
};

export type AccessDenial = "misconfigured" | "missing_token" | "invalid_token" | "wrong_email";
export type AccessResult =
  | { ok: true; email: string }
  | { ok: true; service: string }
  | { ok: false; reason: AccessDenial };

/** A service token may only read the versioned API. */
const isReadOnlyApi = (request: Request): boolean =>
  (request.method === "GET" || request.method === "HEAD") && new URL(request.url).pathname.startsWith("/api/v1/");

const TEAM_DOMAIN_RE = /^[a-z0-9-]+\.cloudflareaccess\.com$/i;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export const certsUrl = (teamDomain: string): string => `https://${teamDomain}/cdn-cgi/access/certs`;
export const issuerOf = (teamDomain: string): string => `https://${teamDomain}`;

const remoteKeys = new Map<string, JWTVerifyGetKey>();

/** One cached remote JWKS per team domain: keys are re-fetched at most every 10 minutes. */
function remoteJwks(teamDomain: string): JWTVerifyGetKey {
  let keys = remoteKeys.get(teamDomain);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(certsUrl(teamDomain)), {
      cacheMaxAge: 10 * 60 * 1000,
      cooldownDuration: 30 * 1000,
    });
    remoteKeys.set(teamDomain, keys);
  }
  return keys;
}

export async function checkAccess(
  request: Request,
  env: AccessEnv,
  deps: AccessDeps = {},
): Promise<AccessResult> {
  const hostname = new URL(request.url).hostname.toLowerCase();
  if (env.ACCESS_DEV_BYPASS === "1" && LOCAL_HOSTS.has(hostname)) {
    return { ok: true, email: "dev@localhost" };
  }

  const team = env.ACCESS_TEAM_DOMAIN?.trim();
  const aud = env.ACCESS_AUD?.trim();
  const allowed = env.ALLOWED_EMAIL?.trim().toLowerCase();
  if (!team || !aud || !allowed || !TEAM_DOMAIN_RE.test(team)) {
    return { ok: false, reason: "misconfigured" };
  }

  const token = request.headers.get(ACCESS_JWT_HEADER)?.trim();
  if (!token) return { ok: false, reason: "missing_token" };

  try {
    const { payload } = await jwtVerify(token, deps.jwks ?? remoteJwks(team), {
      algorithms: ["RS256"],
      issuer: issuerOf(team),
      audience: aud,
      currentDate: deps.now?.(),
    });
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (email === "") {
      const service = env.ACCESS_SERVICE_CLIENT_ID?.trim();
      const commonName = typeof payload.common_name === "string" ? payload.common_name.trim() : "";
      if (service && commonName === service && isReadOnlyApi(request)) return { ok: true, service: commonName };
      return { ok: false, reason: "wrong_email" };
    }
    if (email !== allowed) return { ok: false, reason: "wrong_email" };
    return { ok: true, email };
  } catch {
    // Bad signature, wrong issuer or audience, expired, malformed, or the key fetch failed.
    return { ok: false, reason: "invalid_token" };
  }
}

export const forbidden = (): Response =>
  new Response("Forbidden", {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });

/** null when the request may proceed, otherwise the 403 to return. The reason is logged, never sent. */
export async function verifyAccess(
  request: Request,
  env: AccessEnv,
  deps?: AccessDeps,
): Promise<Response | null> {
  const result = await checkAccess(request, env, deps);
  if (result.ok) return null;
  console.warn(`access denied: ${result.reason}`);
  return forbidden();
}
