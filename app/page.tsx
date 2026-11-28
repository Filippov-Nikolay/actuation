import SwitchViewer from "@/components/SwitchViewer";

export default function Home() {
  return (
    <main style={{ position: "fixed", inset: 0 }}>
      <SwitchViewer />
      {/* Edge vignette in CSS instead of a post-processing pass: same look, zero GPU cost. */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          background: "radial-gradient(ellipse at 50% 45%, transparent 45%, rgba(0,0,0,0.55) 100%)",
        }}
      />
      <p
        style={{
          position: "absolute",
          bottom: 24,
          width: "100%",
          textAlign: "center",
          opacity: 0.6,
          fontSize: 14,
          pointerEvents: "none",
        }}
      >
        Наведи на модель, чтобы разобрать · тяни, чтобы вращать
      </p>
    </main>
  );
}
