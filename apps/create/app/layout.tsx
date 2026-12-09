import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "@repo/access/tokens.css";
import "@repo/kit/kit.css";
import "@repo/maker/viewer.css";
import "./globals.css";
import { SuiteNav } from "@repo/suite";
import { ACCESS_BOOT_SCRIPT } from "@repo/access/boot";
import { OfflineSupport } from "@/components/Offline";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Create · LogueBio",
    template: "%s · LogueBio Create",
  },
  description:
    "Build your own interactive biology tool without writing code: choose data, add charts, explanations and questions, and share it with a link. A coach checks the science and the teaching as you go.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html suppressHydrationWarning
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: ACCESS_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col"><SuiteNav /><OfflineSupport />{children}</body>
    </html>
  );
}
