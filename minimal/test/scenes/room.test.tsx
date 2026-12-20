// @vitest-environment node
import { testScenesInRoom } from "@spawnite/engine/testing";

//  Every scene, mounted and stepped as a development room runs it, since
//  a game created with `--room` runs its scene there: a drawn element
//  outside a view fails, naming its component.
testScenesInRoom(
    import.meta.glob<Record<string, unknown>>("../../src/scenes/*.tsx", {
        eager: true,
    }),
);
