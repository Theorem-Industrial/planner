// @vitest-environment node
import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: () => {} }) }));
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
    expect(m).toMatchObject({ name: "Planner", display: "standalone", start_url: "/", scope: "/" });
    expect(m.icons?.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  });
});

describe("PWA icons (P8)", () => {
  const dir = new URL("../../public/icons/", import.meta.url);

  it("every manifest icon and the touch icon exist as real PNGs of the declared size", async () => {
    const { readFileSync } = await import("node:fs");
    const size = (file: string) => {
      const b = readFileSync(new URL(file, dir));
      expect(b.subarray(1, 4).toString()).toBe("PNG");
      return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
    };
    for (const icon of manifest().icons ?? []) {
      expect(size(icon.src.replace("/icons/", ""))).toBe(icon.sizes);
    }
    expect(size("apple-touch-icon-v2.png")).toBe("180x180");
  });

  it("has a separate maskable icon, and the layout metadata declares the favicon and touch icon", async () => {
    const icons = manifest().icons ?? [];
    expect(icons.find((i) => i.purpose === "maskable")?.src).toBe("/icons/icon-maskable-512-v2.png");
    const { metadata } = await import("../../app/layout");
    expect(metadata.icons).toEqual({ icon: "/icons/icon-64-v2.png", apple: "/icons/apple-touch-icon-v2.png" });
  });
});
