import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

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
      suppressHydrationWarning
      className={`${sans.variable} ${mono.variable} h-full antialiased`}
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
