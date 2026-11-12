import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { QuickAddHost } from "@/features/quick-add/quick-add";
import "./globals.css";

export const metadata: Metadata = {
  title: "Command Center",
  description: "Weekly planner: A/B/C priorities, top 3, signal:noise.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf9" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0a09" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh font-sans">{children}
        <QuickAddHost />
      </body>
    </html>
  );
}
