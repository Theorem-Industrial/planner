// Renders the app icons from the SVG sources: node scripts/gen-icons.mjs  (needs rsvg-convert)
// Design (Nick, 2026-11-29): white tile, three ranked bars in the app's status colours
// (purple, yellow, light blue) and a green check. icon-maskable.svg is the same art at 80%
// so Android's mask never clips it.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../apps/web/public/icons/", import.meta.url));
const jobs = [
  ["icon.svg", "icon-64.png", 64],
  ["icon.svg", "icon-192.png", 192],
  ["icon.svg", "icon-512.png", 512],
  ["icon.svg", "apple-touch-icon.png", 180],
  ["icon-maskable.svg", "icon-maskable-512.png", 512],
];
for (const [src, out, size] of jobs) {
  execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size), "-b", "white", `${dir}${src}`, "-o", `${dir}${out}`]);
  console.log(`wrote ${out} (${size}px)`);
}
