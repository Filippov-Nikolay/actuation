import type { PartName } from "../switch/model";

/** Parts the visitor can pick in the explore scene. Both housings share one caption. */
export type PickKey = "stem" | "spring" | "contacts" | "housing";

export const pickKeyOf = (part: PartName): PickKey => {
    switch (part) {
        case "Stem":
            return "stem";
        case "spring":
            return "spring";
        case "Gold cross point":
            return "contacts";
        default:
            return "housing";
    }
};

/**
 * Shared, mutable state of the story.
 *
 * The DOM side (scroll, keyboard) writes it and the 3D side reads it inside useFrame.
 * Keeping it outside React means scrolling and typing never re-render the component
 * tree; only the handful of discrete UI states below are mirrored through `subscribe`.
 */
export const story = {
    /** A key (physical, on-screen or replayed) is currently held down. */
    keyHeld: false,
    /** Scroll progress through each pinned scene, 0..1. */
    hero: 0, // 0 while the hero fills the viewport, 1 once it has scrolled away
    press: 0,
    explode: 0,
    finale: 0,
    /** Viewport is taller than wide: center the model instead of placing it beside the text. */
    portrait: false,

    // Discrete UI state, mirrored to React via subscribe().
    explore: false,
    picked: null as PickKey | null,
    resetViewToken: 0,
};

type Listener = () => void;
const listeners = new Set<Listener>();

export const subscribe = (fn: Listener) => {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
};

/** Notify subscribers that a discrete field (explore, picked, ...) changed. */
export const emit = () => listeners.forEach((fn) => fn());

/** Requests a new frame from the on-demand canvas; set by the stage once it mounts. */
export const frame = { request: () => {} };

/**
 * Stem travel driven by the scroll-pinned press scene, as a fraction of full travel.
 * The first and last tenth of the scene are dead zones so the rest and bottom-out
 * positions can be read before the scene moves on.
 */
export const travelFromScroll = (p: number) => Math.min(1, Math.max(0, (p - 0.1) / 0.75));

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
