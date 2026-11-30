// New file names (-v2) on every redesign so phones and browsers fetch the new art instead of a cached copy.
// Renders the app icons from the SVG sources: node scripts/gen-icons.mjs  (needs rsvg-convert)
// Design (Nick, 2026-11-29): white tile, three ranked bars in the app's status colours
// (purple, yellow, light blue) and a green check. icon-maskable.svg is the same art at 80%
// so Android's mask never clips it.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../apps/web/public/icons/", import.meta.url));
const jobs = [
  ["icon.svg", "icon-64-v2.png", 64],
  ["icon.svg", "icon-192-v2.png", 192],
  ["icon.svg", "icon-512-v2.png", 512],
  ["icon.svg", "apple-touch-icon-v2.png", 180],
  ["icon-maskable.svg", "icon-maskable-512-v2.png", 512],
];
for (const [src, out, size] of jobs) {
  execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size), "-b", "white", `${dir}${src}`, "-o", `${dir}${out}`]);
  console.log(`wrote ${out} (${size}px)`);
}
