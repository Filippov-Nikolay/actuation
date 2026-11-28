import { useSyncExternalStore } from "react";
import { story, subscribe } from "./story";

/** Subscribes a component to one discrete field of the shared story state. */
export function useStory<T>(select: (s: typeof story) => T): T {
    return useSyncExternalStore(
        subscribe,
        () => select(story),
        () => select(story),
    );
}
