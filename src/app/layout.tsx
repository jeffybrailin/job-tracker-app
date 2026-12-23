import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const sans = localFont({ src: "./fonts/geist.woff2", variable: "--font-geist", weight: "100 900", display: "swap" });
const wordmark = localFont({ src: "./fonts/plus-jakarta-sans.woff2", variable: "--font-jakarta", weight: "200 800", display: "swap" });
const mono = localFont({ src: "./fonts/geist-mono.woff2", variable: "--font-geist-mono", weight: "100 900", display: "swap" });

export const metadata: Metadata = {
  title: "Grow Track",
  description: "Save roles, track applications you submit, and keep recruitment email next to them.",
  openGraph: {
    title: "Grow Track",
    description: "Save roles, track applications you submit, and keep recruitment email next to them.",
    siteName: "Grow Track",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="light"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${sans.variable} ${wordmark.variable} ${mono.variable} h-full antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var media=matchMedia("(prefers-color-scheme: dark)");function apply(){var t=localStorage.getItem("grow-track-theme")||"light";var d=t==="dark"||(t==="system"&&media.matches);document.documentElement.dataset.theme=d?"dark":"light";document.documentElement.style.colorScheme=d?"dark":"light";}apply();media.addEventListener("change",apply);}catch(e){}})();`,
          }}
        />
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
