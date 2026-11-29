import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope } from "next/font/google";
import Mechanism from "@/components/mechanism/Mechanism";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["500", "600"],
});

export const metadata: Metadata = {
  title: "N°01 — Mechanism",
  description: "One press of a mechanical keyboard switch: from the outside, inside, and part by part.",
};

export default function Home() {
  return (
    <div className={`${manrope.variable} ${plexMono.variable}`}>
      <Mechanism />
    </div>
  );
}
