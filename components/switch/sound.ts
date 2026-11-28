/**
 * Synthesized switch sounds (no audio assets): a darker, fuller click on press and a
 * brighter, thinner tick on release, mirroring the two distinct sounds of a real switch.
 * Audio stays off until the visitor enables it, so the context is created lazily
 * from a user gesture as browsers require.
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let enabled = false;

export const isSoundEnabled = () => enabled;

export function setSoundEnabled(on: boolean) {
    enabled = on;
    if (!on) return;
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    if (!noise) {
        // 50 ms of white noise, reused for every click.
        noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
}

function click(freq: number, q: number, gain: number, decay: number, body: number) {
    if (!enabled || !ctx || !noise) return;
    const t = ctx.currentTime;
    // Slight per-click variation so fast typing does not sound like a loop.
    const jitter = 1 + (Math.random() - 0.5) * 0.12;

    const src = ctx.createBufferSource();
    src.buffer = noise;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = freq * jitter;
    band.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(band).connect(env).connect(ctx.destination);
    src.start(t);
    src.stop(t + decay + 0.01);

    // Low "thock" of the housing.
    if (body > 0) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(190 * jitter, t);
        osc.frequency.exponentialRampToValueAtTime(90, t + 0.05);
        const g = ctx.createGain();
        g.gain.setValueAtTime(body, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
        osc.connect(g).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.07);
    }
}

export const playPress = () => click(2400, 1.2, 0.55, 0.035, 0.35);
export const playRelease = () => click(4200, 2.5, 0.3, 0.022, 0);

/** The housing latches seating: a short, dry, louder "tak" with a firm body. */
export const playSnap = () => {
    click(1800, 0.9, 0.9, 0.05, 0.6);
    click(5200, 3, 0.25, 0.015, 0);
};
