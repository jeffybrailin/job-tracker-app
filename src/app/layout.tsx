import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const display = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
});

const sans = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const mono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Grow Track",
  description: "Grow Track — Verified Career Ledger & Proof-of-Work Command Center.",
  openGraph: {
    title: "Grow Track",
    description: "Grow Track — Verified Career Ledger & Proof-of-Work Command Center.",
    siteName: "Grow Track",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`}
    >
      <head>\n        <script dangerouslySetInnerHTML={{ __html: `try { const mode = localStorage.getItem("grow-track-theme") || "light"; const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches); document.documentElement.dataset.theme = dark ? "dark" : "light"; document.documentElement.style.colorScheme = dark ? "dark" : "light"; } catch (_) {}` }} />\n      </head>\n      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
