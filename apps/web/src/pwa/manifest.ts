import type { MetadataRoute } from "next";

/** The web app manifest. Served by `app/manifest.webmanifest/route.ts`. */
export function manifest(): MetadataRoute.Manifest {
  return {
    name: "Planner",
    short_name: "Planner",
    description: "Weekly planner: A/B/C priorities, weekly signal, OKRs and calendar.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#fafaf9",
    theme_color: "#4f46e5",
    icons: [
      { src: "/icons/icon-192-v2.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512-v2.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Maskable: the mark sits inside the 80% safe zone so Android can crop it to any shape.
      { src: "/icons/icon-maskable-512-v2.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
