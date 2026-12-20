// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BirdState, createBirds, moveBird } from "../../src/farm/gladeBirds";

//  The first flock pecks at (-1, 3.1), up the path from the wake point at
//  (-1, 8.2), and takes (-1, -1.6) while the character stands by its home.

const frameSeconds = 1 / 60;
const runSpeed = 4.5;

/** Runs the first flock while the character walks to each `z` along the
 *  path from its second on, and calls `onFrame` after each frame. */
function runFlock(
    walk: readonly (readonly [fromSecond: number, z: number])[],
    seconds: number,
    onFrame: (flock: ReturnType<typeof createBirds>, second: number) => void,
) {
    const flock = createBirds().slice(0, 4);
    const place = { x: -1, z: 8.2 };
    for (let frame = 0; frame < seconds * 60; frame += 1) {
        const second = frame * frameSeconds;
        const goal =
            walk.filter(([from]) => from <= second).at(-1)?.[1] ?? place.z;
        const left = goal - place.z;
        const step = Math.min(Math.abs(left), runSpeed * frameSeconds);
        place.z += Math.sign(left) * step;
        for (const bird of flock) moveBird(bird, frameSeconds, [place], false);
        onFrame(flock, second);
    }
    return flock;
}

const walks = {
    "up to the flock and back to just short of its home's reach": [
        [3, 4.5],
        [5, 7.5],
        [10, 8.2],
    ],
    "into the flock mid hop, and stays": [[0.85, 3.1]],
    "past the flock and back twice": [
        [2, 1],
        [12, 8.2],
        [25, 2],
        [33, 8.2],
    ],
} as const;

describe("the glade's birds", () => {
    it("fly up from the dog, and come down at their other spot while it sits by their home", () => {
        const player = { x: -1, z: 12 };
        const dog = { x: 0.5, z: 4 };
        const flock = createBirds().slice(0, 4);
        let hasFlown = false;
        for (let frame = 0; frame < 30 * 60; frame += 1) {
            for (const bird of flock)
                moveBird(bird, frameSeconds, [player, dog], false);
            hasFlown ||= flock.every(({ state }) => state === BirdState.Flying);
        }
        expect(hasFlown).toBe(true);
        for (const bird of flock) {
            expect(bird.state).toBe(BirdState.Ground);
            expect(bird.z).toBeLessThan(0);
        }
    });

    for (const [name, walk] of Object.entries(walks)) {
        it(`take off and come down as one flock: ${name}`, () => {
            let hasFlown = false;
            const flock = runFlock(walk, 60, (birds) => {
                const down = birds.filter(
                    ({ state }) => state === BirdState.Ground,
                );
                hasFlown ||= down.length === 0;
                for (const one of down)
                    for (const other of down)
                        expect(
                            Math.hypot(one.x - other.x, one.z - other.z),
                        ).toBeLessThan(2);
            });
            expect(hasFlown).toBe(true);
            for (const { state } of flock) expect(state).toBe(BirdState.Ground);
        });

        it(`never jump while in sight: ${name}`, () => {
            const last = new Map<object, { x: number; y: number; z: number }>();
            runFlock(walk, 60, (birds, second) => {
                for (const bird of birds) {
                    const from = last.get(bird);
                    if (bird.state === BirdState.Away) {
                        last.delete(bird);
                        continue;
                    }
                    const { x, y, z } = bird;
                    last.set(bird, { x, y, z });
                    //  A bird back in sight starts high over the crowns.
                    if (!from && second > 0) expect(y).toBeGreaterThan(6);
                    if (from)
                        expect(
                            Math.hypot(x - from.x, y - from.y, z - from.z),
                            `at ${second.toFixed(2)} s`,
                        ).toBeLessThan(0.25);
                }
            });
        });
    }
});
