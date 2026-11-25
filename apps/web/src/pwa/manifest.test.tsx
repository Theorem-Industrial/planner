// @vitest-environment node
import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RootLayout from "../../app/layout";
import { GET } from "../../app/manifest.webmanifest/route";
import { manifest } from "./manifest";

describe("PWA manifest behind Access", () => {
  it("the layout links the manifest once, with crossorigin=use-credentials", () => {
    const html = renderToStaticMarkup(<RootLayout>{null}</RootLayout>);
    const links = html.match(/<link[^>]*rel="manifest"[^>]*>/g) ?? [];
    expect(links).toHaveLength(1);
    expect(links[0]).toContain('href="/manifest.webmanifest"');
    expect(links[0]).toContain('crossorigin="use-credentials"');
  });

  it("serves the manifest from a route (no file-convention manifest that would add a bare second link)", async () => {
    expect(existsSync(new URL("../../app/manifest.ts", import.meta.url))).toBe(false);
    const res = GET();
    expect(res.headers.get("content-type")).toContain("application/manifest+json");
    expect(await res.json()).toEqual(JSON.parse(JSON.stringify(manifest())));
  });

  it("is installable: name, standalone display, start URL and icons", () => {
    const m = manifest();
    expect(m).toMatchObject({ name: "Command Center", display: "standalone", start_url: "/", scope: "/" });
    expect(m.icons?.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  });
});
