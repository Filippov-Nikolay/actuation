/**
 * The quest, in order:
 * - window:   a system window over a "desktop" that is really the housing latch opening
 * - reveal:   the window collapses, the camera slides sideways out of the opening
 * - assemble: the exploded switch; holding a button brings the parts together
 * - keycap:   the latches have snapped; an Esc keycap drops onto the stem
 * - final:    the assembled key; pressing Esc closes the whole page like a window
 * - home:     the page has "exited" to the portfolio home
 */
export type Phase = "window" | "reveal" | "assemble" | "keycap" | "final" | "home";

/**
 * Shared mutable state. The DOM side writes it, the 3D scene reads it every frame,
 * so continuous values (hold, assembly progress) never re-render React. Only `phase`
 * is mirrored through subscribe().
 */
export const esc = {
    phase: "window" as Phase,
    /** performance.now() when the current phase began. */
    phaseStart: 0,
    /** The visitor is holding the assemble control. */
    holding: false,
    /** Assembly progress 0..1, advanced while holding (see EscStage). */
    assembly: 0,
    /** The latches have snapped: assembly is locked at 1. */
    snapped: false,
    /** performance.now() of the snap, for the camera jolt. */
    snapAt: 0,
    /** The Esc key is held in the final scene (drives stem and keycap travel). */
    keyDown: false,
    /** Normalized pointer position, -1..1, for a subtle parallax in the overview. */
    pointer: { x: 0, y: 0 },
    /** True while the viewport is taller than wide. */
    portrait: false,
};

type Listener = () => void;
const listeners = new Set<Listener>();

export const subscribeEsc = (fn: Listener) => {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
};

export function setPhase(phase: Phase) {
    if (esc.phase === phase) return;
    esc.phase = phase;
    esc.phaseStart = performance.now();
    listeners.forEach((fn) => fn());
    escFrame.request();
}

/** Back to the very beginning (used when re-entering from the home screen). */
export function resetQuest() {
    esc.holding = false;
    esc.assembly = 0;
    esc.snapped = false;
    esc.snapAt = 0;
    esc.keyDown = false;
    setPhase("window");
}

/** Requests a frame from the on-demand canvas; wired up by the stage once it mounts. */
export const escFrame = { request: () => {} };
