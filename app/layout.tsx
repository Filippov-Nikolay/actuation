import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "cyrillic"],
});

export const metadata: Metadata = {
  title: "Switch Model",
  description: "Интерактивная 3D-модель механического переключателя клавиатуры",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={geistSans.variable}>
      <body>{children}</body>
    </html>
  );
}
