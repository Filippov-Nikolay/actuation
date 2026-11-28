import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope } from "next/font/google";
import Violet from "@/components/violet/Violet";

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
  title: "VIOLET / 01",
  description: "Несколько миллиметров механики. Нажми и забери свой постер.",
};

export default function VioletPage() {
  return (
    <div className={`${manrope.variable} ${plexMono.variable}`}>
      <Violet />
    </div>
  );
}
