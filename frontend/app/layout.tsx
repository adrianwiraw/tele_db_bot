import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-google",
});

export const metadata: Metadata = {
  title: "Database Pelanggan",
  description: "Dashboard pelanggan terintegrasi dengan bot Telegram",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body className={manrope.variable}>{children}</body>
    </html>
  );
}
