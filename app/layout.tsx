import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "cyrillic"],
});

export const metadata: Metadata = {
  title: "Switch Model",
  icons: {
    icon: [
      { url: "/favicon.ico?v=2", sizes: "16x16 32x32 48x48 64x64", type: "image/x-icon" },
      { url: "/icon.svg?v=2", sizes: "any", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.ico?v=2",
  },
  description: "Интерактивная 3D-модель механического переключателя клавиатуры",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={geistSans.variable}>
      <body>{children}</body>
    </html>
  );
}
