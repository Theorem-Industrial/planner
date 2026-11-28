// @vitest-environment node
import { readFileSync } from "node:fs";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type JWTVerifyGetKey } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ACCESS_JWT_HEADER, certsUrl, checkAccess, issuerOf, verifyAccess, type AccessEnv } from "./verify-access";
import { createWorker } from "./worker-handler";

const TEAM = "wild-queen-2809.cloudflareaccess.com";
const AUD = "4671b4e9dfc565da5c9235f1969129fa445a6e6a54c008f4abbfe8c593f12ad3";
const EMAIL = "nick@theoremindustrial.com";
const ENV: AccessEnv = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ALLOWED_EMAIL: EMAIL };
const URL_ = "https://planner.theoremindustrial.com/week";
const NOW = new Date("2026-11-25T12:00:00Z");
const nowSec = Math.floor(NOW.getTime() / 1000);

let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey;
let jwks: JWTVerifyGetKey | undefined; // the mocked JWKS: only the real key's public half is published

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  otherPrivateKey = other.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "key-1", alg: "RS256", use: "sig" };
  jwks = createLocalJWKSet({ keys: [jwk] });
});

type Claims = { iss?: string; aud?: string | string[]; email?: string | undefined; exp?: number; nbf?: number };

async function token(claims: Claims = {}, key: CryptoKey = privateKey): Promise<string> {
  const { email = EMAIL, iss = issuerOf(TEAM), aud = [AUD], exp = nowSec + 3600, nbf } = claims;
  const jwt = new SignJWT({ email, type: "app" })
    .setProtectedHeader({ alg: "RS256", kid: "key-1" })
    .setIssuer(iss)
    .setAudience(aud)
    .setIssuedAt(nowSec - 10)
    .setExpirationTime(exp);
  if (nbf !== undefined) jwt.setNotBefore(nbf);
  return jwt.sign(key);
}

const req = (jwt?: string, url = URL_) =>
  new Request(url, { headers: jwt === undefined ? {} : { [ACCESS_JWT_HEADER]: jwt } });
const deps = {
  get jwks() {
    return jwks; // read at call time: the key set is created in beforeAll
  },
  now: () => NOW,
};
const status = async (r: Promise<Response | null>) => (await r)?.status ?? "allowed";

describe("verifyAccess", () => {
  it("lets a valid token through", async () => {
    expect(await verifyAccess(req(await token()), ENV, deps)).toBeNull();
    const r = await checkAccess(req(await token()), ENV, deps);
    expect(r).toEqual({ ok: true, email: EMAIL });
  });

  it("accepts the audience as a string or an array that contains it, and any email casing", async () => {
    expect(await status(verifyAccess(req(await token({ aud: AUD })), ENV, deps))).toBe("allowed");
    expect(await status(verifyAccess(req(await token({ aud: ["other", AUD] })), ENV, deps))).toBe("allowed");
    expect(await status(verifyAccess(req(await token({ email: "Nick@TheoremIndustrial.com" })), ENV, deps))).toBe("allowed");
  });

  it("returns 403 for a missing header", async () => {
    const r = await verifyAccess(req(), ENV, deps);
    expect(r?.status).toBe(403);
    expect(await r?.text()).toBe("Forbidden");
    expect(await status(verifyAccess(req(""), ENV, deps))).toBe(403);
  });

  it("returns 403 for the wrong audience", async () => {
    expect(await status(verifyAccess(req(await token({ aud: ["not-this-app"] })), ENV, deps))).toBe(403);
    expect(await status(verifyAccess(req(await token({ aud: [] })), ENV, deps))).toBe(403);
  });

  it("returns 403 for the wrong issuer", async () => {
    expect(await status(verifyAccess(req(await token({ iss: "https://evil.cloudflareaccess.com" })), ENV, deps))).toBe(403);
    expect(await status(verifyAccess(req(await token({ iss: "https://wild-queen-2809.cloudflareaccess.com/" })), ENV, deps))).toBe(403);
  });

  it("returns 403 for an expired token and for one that is not valid yet", async () => {
    expect(await status(verifyAccess(req(await token({ exp: nowSec - 60 })), ENV, deps))).toBe(403);
    expect(await status(verifyAccess(req(await token({ nbf: nowSec + 600 })), ENV, deps))).toBe(403);
  });

  it("returns 403 for the wrong email, a missing email, or a different case-insensitive near miss", async () => {
    expect(await status(verifyAccess(req(await token({ email: "someone@else.com" })), ENV, deps))).toBe(403);
    expect(await status(verifyAccess(req(await token({ email: "xnick@theoremindustrial.com" })), ENV, deps))).toBe(403);
    expect(await status(verifyAccess(req(await token({ email: "" })), ENV, deps))).toBe(403);
    const noEmail = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "key-1" })
      .setIssuer(issuerOf(TEAM))
      .setAudience([AUD])
      .setExpirationTime(nowSec + 3600)
      .sign(privateKey);
    expect(await status(verifyAccess(req(noEmail), ENV, deps))).toBe(403);
  });

  it("returns 403 for a token signed with a key that is not in the JWKS, or an unsigned or tampered token", async () => {
    expect(await status(verifyAccess(req(await token({}, otherPrivateKey)), ENV, deps))).toBe(403);
    const good = await token();
    const [h, p, s] = good.split(".");
    expect(await status(verifyAccess(req(`${h}.${p}x.${s}`), ENV, deps))).toBe(403);
    expect(await status(verifyAccess(req("not-a-jwt"), ENV, deps))).toBe(403);
    const none = `${btoa(JSON.stringify({ alg: "none" })).replace(/=/g, "")}.${p}.`;
    expect(await status(verifyAccess(req(none), ENV, deps))).toBe(403);
  });

  it("only accepts RS256 (an HS256 token signed with a public value is refused)", async () => {
    const hs = await new SignJWT({ email: EMAIL })
      .setProtectedHeader({ alg: "HS256", kid: "key-1" })
      .setIssuer(issuerOf(TEAM))
      .setAudience([AUD])
      .setExpirationTime(nowSec + 3600)
      .sign(new TextEncoder().encode("a-shared-secret-of-sufficient-length-00"));
    expect(await status(verifyAccess(req(hs), ENV, deps))).toBe(403);
  });

  it("fails closed when the JWKS cannot be fetched", async () => {
    const broken: JWTVerifyGetKey = async () => {
      throw new Error("network down");
    };
    expect(await status(verifyAccess(req(await token()), ENV, { now: deps.now, jwks: broken }))).toBe(403);
  });

  it("fails closed when any variable is missing, empty or malformed", async () => {
    const t = await token();
    for (const key of ["ACCESS_TEAM_DOMAIN", "ACCESS_AUD", "ALLOWED_EMAIL"] as const) {
      expect(await status(verifyAccess(req(t), { ...ENV, [key]: undefined }, deps)), `${key} missing`).toBe(403);
      expect(await status(verifyAccess(req(t), { ...ENV, [key]: "  " }, deps)), `${key} blank`).toBe(403);
    }
    expect(await status(verifyAccess(req(t), {}, deps))).toBe(403);
    expect(await status(verifyAccess(req(t), { ...ENV, ACCESS_TEAM_DOMAIN: "evil.example.com" }, deps))).toBe(403);
    expect((await checkAccess(req(t), {}, deps))).toEqual({ ok: false, reason: "misconfigured" });
  });

  it("builds the certs URL and issuer from the team domain", () => {
    expect(certsUrl(TEAM)).toBe("https://wild-queen-2809.cloudflareaccess.com/cdn-cgi/access/certs");
    expect(issuerOf(TEAM)).toBe("https://wild-queen-2809.cloudflareaccess.com");
  });

  it("logs the reason, never the token", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = await token({ email: "someone@else.com" });
    await verifyAccess(req(t), ENV, deps);
    expect(warn).toHaveBeenCalledWith("access denied: wrong_email");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(t);
    warn.mockRestore();
  });
});

describe("local-dev bypass", () => {
  const bypass = { ...ENV, ACCESS_DEV_BYPASS: "1" };

  it("skips the check only for localhost requests when ACCESS_DEV_BYPASS=1", async () => {
    for (const host of ["http://localhost:3000/week", "http://127.0.0.1:8787/api/v1/signal", "http://[::1]:3000/"]) {
      expect(await status(verifyAccess(req(undefined, host), bypass, deps)), host).toBe("allowed");
    }
  });

  it("never applies to the real host, whatever the variable says", async () => {
    expect(await status(verifyAccess(req(undefined, URL_), bypass, deps))).toBe(403);
    expect(await status(verifyAccess(req(undefined, "https://planner.theoremindustrial.com.evil.test/"), bypass, deps))).toBe(403);
  });

  it("needs the exact value 1 and is off by default", async () => {
    const local = "http://localhost:3000/week";
    expect(await status(verifyAccess(req(undefined, local), ENV, deps))).toBe(403);
    for (const v of ["0", "true", "", "yes"]) {
      expect(await status(verifyAccess(req(undefined, local), { ...ENV, ACCESS_DEV_BYPASS: v }, deps)), v).toBe(403);
    }
  });

  it("is never present in wrangler config or the deploy script's allowed values", () => {
    const wrangler = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
    const noComments = wrangler.replace(/^\s*\/\/.*$/gm, "");
    expect(noComments).not.toContain("ACCESS_DEV_BYPASS");
  });
});

describe("wrangler config", () => {
  const raw = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
  const config = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, "")) as Record<string, unknown> & {
    vars: Record<string, string>;
    routes: Array<{ pattern: string; custom_domain: boolean }>;
    d1_databases: Array<{ binding: string; database_name: string; database_id: string }>;
    assets: { run_worker_first?: boolean };
  };

  it("is the final planner Worker on the custom domain only, with Access values as plain vars", () => {
    expect(config.name).toBe("planner");
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
    expect(config.routes).toEqual([{ pattern: "planner.theoremindustrial.com", custom_domain: true }]);
    expect(config.vars).toMatchObject({
      ACCESS_TEAM_DOMAIN: TEAM,
      ACCESS_AUD: AUD,
      ALLOWED_EMAIL: EMAIL,
      PLANNER_STORE: "d1",
    });
  });

  it("keeps the D1 binding and sends every request through the Worker", () => {
    expect(config.d1_databases[0]).toMatchObject({ binding: "PLANNER_DB", database_name: "planner" });
    expect(config.assets.run_worker_first).toBe(true);
    expect(config.main).toBe("worker.ts");
  });
});

describe("createWorker (every request is checked first)", () => {
  const asset = (status = 200) => ({ fetch: vi.fn(async () => new Response("asset", { status })) });
  const app = () => ({ fetch: vi.fn(async () => new Response("app")) });

  it("returns 403 and never reaches the assets or the app without a valid token", async () => {
    const a = asset();
    const o = app();
    const w = createWorker(o, deps);
    for (const url of [URL_, "https://planner.theoremindustrial.com/api/v1/export", "https://planner.theoremindustrial.com/_next/static/x.js", "https://planner.theoremindustrial.com/manifest.webmanifest"]) {
      const r = await w.fetch(req(undefined, url), { ...ENV, ASSETS: a }, {});
      expect(r.status, url).toBe(403);
    }
    const bad = await w.fetch(req(await token({ email: "x@y.z" })), { ...ENV, ASSETS: a }, {});
    expect(bad.status).toBe(403);
    expect(a.fetch).not.toHaveBeenCalled();
    expect(o.fetch).not.toHaveBeenCalled();
  });

  it("returns 403 on Workers with no vars at all (fail closed)", async () => {
    const o = app();
    const r = await createWorker(o, deps).fetch(req(await token()), {}, {});
    expect(r.status).toBe(403);
    expect(o.fetch).not.toHaveBeenCalled();
  });

  it("serves a static file from ASSETS and the rest from the app, API routes included", async () => {
    const o = app();
    const hit = asset(200);
    const w = createWorker(o, deps);
    expect(await (await w.fetch(req(await token()), { ...ENV, ASSETS: hit }, {})).text()).toBe("asset");
    expect(o.fetch).not.toHaveBeenCalled();

    const miss = asset(404);
    const apiUrl = "https://planner.theoremindustrial.com/api/v1/signal";
    const r = await w.fetch(req(await token(), apiUrl), { ...ENV, ASSETS: miss }, {});
    expect(await r.text()).toBe("app");
    expect(o.fetch).toHaveBeenCalledTimes(1);
  });

  it("sends non-GET requests straight to the app (after the check)", async () => {
    const o = app();
    const a = asset();
    const post = new Request(URL_, { method: "POST", headers: { [ACCESS_JWT_HEADER]: await token() } });
    expect((await createWorker(o, deps).fetch(post, { ...ENV, ASSETS: a }, {})).status).toBe(200);
    expect(a.fetch).not.toHaveBeenCalled();
    expect(o.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("service token (nightly backup, /api/v1 only)", () => {
  const CLIENT = "abc123.access";
  const SERVICE_ENV: AccessEnv = { ...ENV, ACCESS_SERVICE_CLIENT_ID: CLIENT };
  async function serviceToken(commonName = CLIENT): Promise<string> {
    return new SignJWT({ common_name: commonName, type: "app" })
      .setProtectedHeader({ alg: "RS256", kid: "key-1" })
      .setIssuer(issuerOf(TEAM))
      .setAudience([AUD])
      .setIssuedAt(nowSec - 10)
      .setExpirationTime(nowSec + 3600)
      .sign(privateKey);
  }
  const API = "https://planner.theoremindustrial.com/api/v1/export";

  it("is allowed to GET /api/v1/... when its Client ID matches", async () => {
    expect(await checkAccess(req(await serviceToken(), API), SERVICE_ENV, deps)).toEqual({ ok: true, service: CLIENT });
  });

  it("is refused everywhere else, for writes, for another Client ID, or when none is configured", async () => {
    const t = await serviceToken();
    expect(await status(verifyAccess(req(t, URL_), SERVICE_ENV, deps))).toBe(403);
    expect(await status(verifyAccess(new Request(API, { method: "POST", headers: { [ACCESS_JWT_HEADER]: t } }), SERVICE_ENV, deps))).toBe(403);
    expect(await status(verifyAccess(req(await serviceToken("other"), API), SERVICE_ENV, deps))).toBe(403);
    expect(await status(verifyAccess(req(t, API), ENV, deps))).toBe(403);
  });
});
