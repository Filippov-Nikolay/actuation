import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope } from "next/font/google";
import Actuation from "@/components/actuation/Actuation";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin", "cyrillic"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin", "cyrillic"],
  weight: ["500", "600"],
});

export const metadata: Metadata = {
  title: "VIOLET 01 — Точка срабатывания",
  description: "Нажми пробел и посмотри, что происходит внутри.",
};

export default function ActuationPage() {
  return (
    <div className={`${manrope.variable} ${plexMono.variable}`}>
      <Actuation />
    </div>
  );
}
