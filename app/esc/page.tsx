import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope } from "next/font/google";
import EscRoom from "@/components/esc/EscRoom";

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
  title: "ESC ROOM",
  description: "Квест внутри одной клавиши. Чтобы выйти, нажми Esc.",
};

export default function EscPage() {
  return (
    <div className={`${manrope.variable} ${plexMono.variable}`}>
      <EscRoom />
    </div>
  );
}
