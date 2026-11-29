import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ShortcutSheet } from "@/ui";
import { QuickAddHost } from "@/features/quick-add/quick-add";
import "./globals.css";

export const metadata: Metadata = {
  title: "Command Center",
  description: "Weekly planner: A/B/C priorities, weekly signal, OKRs and calendar.",
  icons: { icon: "/icons/icon-64.png", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Command", statusBarStyle: "default" },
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
      <head>
        {/* Behind Cloudflare Access the manifest request needs the Access cookie. */}
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
      </head>
      <body className="min-h-dvh font-sans">{children}
        <QuickAddHost />
        <ShortcutSheet />
      </body>
    </html>
  );
}
