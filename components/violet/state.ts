/**
 * Shared mutable state of the campaign page. Written by DOM handlers, read by the 3D
 * shots every frame; discrete changes (poster opened, light captured) are broadcast
 * through subscribe() so React can follow them.
 */
export const violet = {
    /** Space, or a touch on the hero scene, is held. */
    holding: false,
    /** Hero assembly progress, 0 (exploded) to 1 (pressed home). */
    assembly: 0,
    /** Assembly reached 1: the camera drop and the poster wipe are under way. */
    completed: false,
    completedAt: 0,
    /** Pointer over the page, -1..1 on both axes (y grows downward). */
    pointer: { x: 0.35, y: -0.35 },
    /** Pointer captured at the moment of the press: it sets the poster's key light. */
    light: null as { x: number; y: number } | null,
    posterOpen: false,
    /** Scroll progress through the pinned macro scenes, 0..1. */
    progress: { spring: 0, contact: 0, housing: 0 },
    portrait: false,
};

type Listener = () => void;
const listeners = new Set<Listener>();
let version = 0;

export const subscribeViolet = (fn: Listener) => {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
};

/** Monotonic counter, bumped on every emit(); a cheap snapshot for useSyncExternalStore. */
export const violetVersion = () => version;

export function emit() {
    version++;
    listeners.forEach((fn) => fn());
    violetFrame.request();
}

/** Back to the exploded hero, ready for another take. */
export function resetTake() {
    violet.holding = false;
    violet.assembly = 0;
    violet.completed = false;
    violet.posterOpen = false;
    emit();
}

/** Bridge to the on-demand canvas, wired up once it mounts. */
export const violetFrame = {
    request: () => {},
    canvas: null as HTMLCanvasElement | null,
};

/** Poster key light from a captured pointer: x sweeps it around, y raises it. */
export function lightAngles(p: { x: number; y: number }) {
    return {
        // Far left puts the light behind the switch (dark body, long shadow);
        // right brings it around to the front where the violet facets and gold show.
        azimuth: -160 + ((p.x + 1) / 2) * 210,
        elevation: 62 - ((p.y + 1) / 2) * 52,
    };
}
