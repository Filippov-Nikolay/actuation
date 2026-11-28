import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope } from "next/font/google";
import Landing from "@/components/landing/Landing";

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
  title: "До первой буквы",
  description: "Нажми любую букву и посмотри, что произошло под пальцем.",
};

export default function SwitchPage() {
  return (
    <div className={`${manrope.variable} ${plexMono.variable}`}>
      <Landing />
    </div>
  );
}
