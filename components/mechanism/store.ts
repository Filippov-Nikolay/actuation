/** Catalog entries; both housings share one entry ("housing"). */
export type CatalogKey = "stem" | "housing" | "spring" | "contacts";

/**
 * Shared mutable state. DOM handlers write it, the scene reads it every frame. Only the
 * discrete bits (contact closed, catalog pick) are broadcast through subscribe().
 */
export const act = {
    /** Space (or the on-screen key) is held. */
    holding: false,
    /** Stem travel as a fraction of full travel, damped once per frame by the driver. */
    travel: 0,
    /** Contact leaf closure, 0 open .. 1 touching. */
    closure: 0,
    /** The contact is closed (travel passed the actuation point). */
    closed: false,
    /** Scroll progress through the pinned hero, 0..1: window expands, then the camera pulls out. */
    hero: 0,
    /** Scroll progress through the pinned scenes borrowed from the other variants, 0..1. */
    scenes: { press: 0, spring: 0, housing: 0 },
    /** The press scene is on screen (its current pulse animates only then). */
    pressVisible: false,
    /** Scroll progress through the pinned final plate, 0..1: drives the turntable. */
    ad: 0,
    /** The final plate fills the screen, so Space presses the switch there too. */
    adActive: false,
    /** Contact pad position in the main shot, 0..1 within its view, for the callout line. */
    anchor: { x: 0, y: 0, ok: false },
    picked: null as CatalogKey | null,
    /** Catalog part centers projected into the catalog view, 0..1 from its top-left corner. */
    markers: {
        stem: { x: 0, y: 0, ok: false },
        housing: { x: 0, y: 0, ok: false },
        spring: { x: 0, y: 0, ok: false },
        contacts: { x: 0, y: 0, ok: false },
    } as Record<CatalogKey, { x: number; y: number; ok: boolean }>,
    portrait: false,
    /** Spring height as assembled, in millimetres; measured from the model by SpringShot. */
    springMm: 0,
    /** Housing footprint and assembled height in millimetres; measured by HousingShot. */
    housingMm: { w: 0, d: 0, h: 0 },
    /** Cover and base centres in the housing view, 0..1 from its top-left, for their tags. */
    housingTags: {
        cover: { x: 0, y: 0, ok: false },
        base: { x: 0, y: 0, ok: false },
    },
};

type Listener = () => void;
const listeners = new Set<Listener>();
let version = 0;

export const subscribeAct = (fn: Listener) => {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
};

export const actVersion = () => version;

export function emitAct() {
    version++;
    listeners.forEach((fn) => fn());
    actFrame.request();
}

export const actFrame = { request: () => {} };

/** Picks a catalog entry (or none) and notifies subscribers. */
export function setPicked(key: CatalogKey | null) {
    if (act.picked === key) return;
    act.picked = key;
    emitAct();
}

/** Fraction of the hero scroll spent expanding the macro window to full screen. */
export const EXPAND_END = 0.32;

/** Scroll stops of the press scene: where the stem starts, reaches actuation, leaves it, bottoms out. */
const PRESS_STOPS = { start: 0.22, actuate: 0.44, hold: 0.62, bottom: 0.88 };

/**
 * Stem travel in the scroll-driven press scene, as a fraction of full travel. The stem
 * waits while the housings turn see-through (see PressShot), then stops at the actuation
 * point for a beat (the contacts close, the current runs) before going on to bottom out,
 * which is held too so it can be read before the scene moves on.
 */
export function travelFromScroll(p: number) {
    const { start, actuate, hold, bottom } = PRESS_STOPS;
    const half = 0.5; // ACTUATION, as a fraction of travel
    if (p <= start) return 0;
    if (p < actuate) return (half * (p - start)) / (actuate - start);
    if (p < hold) return half;
    return Math.min(1, half + ((1 - half) * (p - hold)) / (bottom - hold));
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const unit = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Timing of the spring scene for scroll progress `q`: the camera pulls out, the stem
 * drops in, then presses the spring through full travel. Shared by the 3D shot and the
 * HTML chart beside it, so both show the same moment.
 */
export const springPhase = (q: number) => ({
    pull: smooth(unit(q / 0.5)),
    enter: smooth(unit((q - 0.3) / 0.3)),
    press: smooth(unit((q - 0.62) / 0.3)),
});

/**
 * Share of the final plate's scroll spent assembling the switch: the light comes up and
 * the parts drop into place one by one. The turntable and the last press follow.
 */
export const AD_ASSEMBLED = 0.34;
