import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope } from "next/font/google";
import ActuationMono from "@/components/actuation-mono/Actuation";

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
  title: "N°01 — Точка срабатывания (графит)",
  description: "Нажми пробел и посмотри, что происходит внутри.",
};

export default function ActuationMonoPage() {
  return (
    <div className={`${manrope.variable} ${plexMono.variable}`}>
      <ActuationMono />
    </div>
  );
}
