import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-google",
});

export const metadata: Metadata = {
  title: "Panel Admin Pelanggan",
  description: "Kelola data pelanggan dan pengaturan aplikasi dengan mudah",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body className={manrope.variable}>
        {children}
        <Toaster
          position="bottom-left"
          theme="light"
          richColors
          closeButton
          duration={3200}
          visibleToasts={4}
          toastOptions={{
            classNames: {
              toast: "geminiToast",
              title: "geminiToastTitle",
              description: "geminiToastDescription",
              actionButton: "geminiToastAction",
              closeButton: "geminiToastClose",
            },
          }}
        />
      </body>
    </html>
  );
}
