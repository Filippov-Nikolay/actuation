import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope } from "next/font/google";
import Mechanism from "@/components/mechanism/Mechanism";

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
  title: "N°01 — Механизм",
  description: "Одно нажатие механического переключателя: снаружи, изнутри и по деталям.",
};

export default function MechanismPage() {
  return (
    <div className={`${manrope.variable} ${plexMono.variable}`}>
      <Mechanism />
    </div>
  );
}
