// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import {
    createGameWorld,
    createTransform,
    TransformTrait,
} from "@spawnite/engine/core";
import { game } from "../../src/game";
import { joinKeeper } from "../join";
import {
    advanceCrowdLamps,
    advancePageCrowd,
    readPageCrowd,
    createCrowdLamps,
    crowdFadeSeconds,
    crowdLightBudget,
    crowdLitLamps,
    joinCrowdLamp,
    leaveCrowdLamp,
    readCrowdLighting,
    type CrowdLamps,
    type CrowdLighting,
} from "../../src/lantern/crowdLamps";

//  Another keeper's lantern past the nearest few keeps its glow and lights
//  nothing, so a crowd at night fills no more of the shading pool than a
//  small group: the viewer's own lamp and the nearest few keep their whole
//  light, and a lamp fades between the two as keepers move.

const fps = 60;

/** A crowd of keepers standing on a line east of the origin, `spacing`
 *  metres apart, the viewer at the origin with key 0. */
function standLine(count: number, spacing = 2, lighting?: CrowdLighting) {
    const crowd = createCrowdLamps<number>(lighting);
    const places = new Map<number, { x: number; y: number; z: number }>();
    for (let key = 0; key <= count; key++) {
        places.set(key, { x: key * spacing, y: 0, z: 0 });
        joinCrowdLamp(crowd, key);
    }
    return { crowd, places };
}

/** Runs `seconds` of frames at 60 a second. */
function run(
    crowd: CrowdLamps<number>,
    places: Map<number, { x: number; y: number; z: number }>,
    seconds: number,
    own: number | null = 0,
) {
    for (let frame = 0; frame < seconds * fps; frame++)
        advanceCrowdLamps(crowd, {
            seconds: 1 / fps,
            own,
            from: places.get(own ?? 0) ?? { x: 0, y: 0, z: 0 },
            readAt: (key) => places.get(key),
        });
}

const shares = (crowd: CrowdLamps<number>) =>
    [...crowd.lamps.values()].map(({ share }) => share);
const litCount = (crowd: CrowdLamps<number>) =>
    shares(crowd).filter((share) => share > 0).length;

describe("lamps in a crowd", () => {
    it("lights every lamp of a small group whole", () => {
        const { crowd, places } = standLine(5);
        run(crowd, places, 2);
        expect(shares(crowd)).toEqual([1, 1, 1, 1, 1, 1]);
    });

    it("lights the viewer's own lamp and the nearest few, and no more, at every count up to 100", () => {
        for (const count of [8, 12, 40, 100]) {
            const { crowd, places } = standLine(count);
            run(crowd, places, 2);
            expect(litCount(crowd)).toBe(
                Math.min(count + 1, crowdLitLamps + 1),
            );
            //  The nearest, by their place on the line.
            for (let key = 0; key <= Math.min(count, crowdLitLamps); key++)
                expect(crowd.lamps.get(key)?.share).toBe(1);
        }
    });

    it("keeps the viewer's own lamp whole however many stand nearer the camera's side", () => {
        const { crowd, places } = standLine(40);
        //  The viewer walks to the line's far end: every other lamp is
        //  nearer some other lamp than it, and its own stays whole.
        places.set(0, { x: 200, y: 0, z: 0 });
        run(crowd, places, 3);
        expect(crowd.lamps.get(0)?.share).toBe(1);
        expect(litCount(crowd)).toBe(crowdLitLamps + 1);
        expect(crowd.lamps.get(40)?.share).toBe(1);
        expect(crowd.lamps.get(1)?.share).toBe(0);
    });

    it("fades a lamp that leaves the nearest few, so none pops", () => {
        const { crowd, places } = standLine(crowdLitLamps + 1);
        run(crowd, places, 1);
        const leaving = crowdLitLamps;
        expect(crowd.lamps.get(leaving)?.share).toBe(1);
        //  A keeper walks in between, so the last of the few drops out.
        places.set(99, { x: 0.5, y: 0, z: 0 });
        joinCrowdLamp(crowd, 99);
        //  Count the steps of the leaving lamp's share over its fade.
        let last = 1;
        let largestStep = 0;
        for (let frame = 0; frame < crowdFadeSeconds * 2 * fps; frame++) {
            run(crowd, places, 1 / fps);
            const share = crowd.lamps.get(leaving)?.share ?? 0;
            largestStep = Math.max(largestStep, last - share);
            last = share;
        }
        expect(last).toBe(0);
        expect(largestStep).toBeLessThan(0.05);
    });

    it("lands a lamp that joins at its place whole, as the body that carries it appears", () => {
        const { crowd, places } = standLine(3);
        run(crowd, places, 1);
        places.set(50, { x: 1, y: 0, z: 0 });
        joinCrowdLamp(crowd, 50);
        run(crowd, places, 1 / fps);
        expect(crowd.lamps.get(50)?.share).toBe(1);
    });

    it("holds the lamps it lights when two keepers stand at nearly the same distance, so the two never swap at each rank", () => {
        const { crowd, places } = standLine(crowdLitLamps + 1);
        run(crowd, places, 1);
        //  The next keeper past the few steps a hair nearer than the last
        //  lit one, and stays there.
        const lastLit = crowdLitLamps;
        const next = crowdLitLamps + 1;
        places.set(next, { x: lastLit * 2 - 0.5, y: 0, z: 0 });
        run(crowd, places, 2);
        expect(crowd.lamps.get(lastLit)?.share).toBe(1);
        expect(crowd.lamps.get(next)?.share).toBe(0);
    });

    it("forgets a lamp that leaves", () => {
        const { crowd, places } = standLine(3);
        run(crowd, places, 1);
        leaveCrowdLamp(crowd, 2);
        run(crowd, places, 1 / fps);
        expect(crowd.lamps.has(2)).toBe(false);
    });

    it("moves a page's crowd on by each frame's time however many lamps ask", () => {
        const world = createGameWorld(game);
        try {
            const camera = new PerspectiveCamera();
            const carriers = Array.from(
                { length: crowdLitLamps + 1 },
                (_, index) =>
                    world.spawn(
                        TransformTrait(
                            createTransform({
                                position: new Vector3(index, 0, 0),
                            }),
                        ),
                    ),
            );
            const crowd = readPageCrowd(world);
            for (const carrier of carriers) joinCrowdLamp(crowd, carrier);
            const step = (seconds: number) => {
                //  Each lamp asks once a frame, the last first this time.
                for (const carrier of [...carriers].reverse())
                    advancePageCrowd(world, { camera, carrier, seconds });
            };
            step(0.1);
            //  A keeper steps in nearest, so the last of the few fades out.
            const far = carriers.at(-2);
            if (!far) throw new Error("no carriers");
            const near = world.spawn(
                TransformTrait(
                    createTransform({ position: new Vector3(0.5, 0, 0) }),
                ),
            );
            joinCrowdLamp(crowd, near);
            for (let frame = 0; frame < 4; frame++) step(0.1);
            //  Ranked once on the join, then 0.4 s of fade at one step a
            //  frame, not one a lamp.
            expect(crowd.lamps.get(far)?.fade).toBeCloseTo(
                1 - 0.4 / crowdFadeSeconds,
            );
        } finally {
            world.destroy();
        }
    });

    it("keeps the local player's own character's lamp whole on a page, however many stand nearer the camera", () => {
        const world = createGameWorld(game);
        try {
            const { character: own } = joinKeeper(world, {
                name: "ada",
                position: new Vector3(0, 0, 200),
            });
            const others = Array.from(
                { length: crowdLitLamps + 2 },
                (_, index) =>
                    joinKeeper(world, {
                        name: `bot${index}`,
                        position: new Vector3(index, 0, 0),
                    }).character,
            );
            const camera = new PerspectiveCamera();
            const crowd = readPageCrowd(world);
            for (const carrier of [own, ...others])
                joinCrowdLamp(crowd, carrier);
            for (let frame = 0; frame < 30; frame++)
                for (const carrier of [own, ...others])
                    advancePageCrowd(world, { camera, carrier, seconds: 0.1 });
            expect(crowd.lamps.get(own)?.share).toBe(1);
        } finally {
            world.destroy();
        }
    });

    it("never lets more than the budget of other lamps give light, whatever bursts of keepers join or pass", () => {
        const crowd = createCrowdLamps<number>();
        const places = new Map<number, { x: number; y: number; z: number }>();
        places.set(0, { x: 0, y: 0, z: 0 });
        joinCrowdLamp(crowd, 0);
        let most = 0;
        let key = 1;
        //  Seven keepers at 20 m, then seven more nearer every 0.1 s.
        for (const metres of [20, 16, 12, 8, 4]) {
            for (let index = 0; index < 7; index++) {
                places.set(key, { x: metres, y: 0, z: index * 0.1 });
                joinCrowdLamp(crowd, key++);
            }
            for (let frame = 0; frame < 6; frame++) {
                run(crowd, places, 1 / fps);
                const giving = [...crowd.lamps.entries()].filter(
                    ([lampKey, lamp]) => lampKey !== 0 && lamp.share > 0,
                ).length;
                most = Math.max(most, giving);
            }
        }
        expect(most).toBeLessThanOrEqual(crowdLightBudget);
        //  Once the fades settle, the nearest seven give their whole light.
        run(crowd, places, 3);
        for (let lampKey = 29; lampKey < 36; lampKey++)
            expect(crowd.lamps.get(lampKey)?.share).toBe(1);
        expect(litCount(crowd)).toBe(crowdLitLamps + 1);
    });

    it("gives a far keeper's lamp its whole light on the first frame its carrier becomes the viewer's", () => {
        const { crowd, places } = standLine(12);
        run(crowd, places, 2);
        //  A far keeper's lamp past the few, once its carrier is the viewer's.
        expect(crowd.lamps.get(12)?.share).toBe(0);
        run(crowd, places, 1 / fps, 12);
        expect(crowd.lamps.get(12)?.share).toBe(1);
    });

    it("fades every lamp when the viewer's carrier changes during a fade, holding one past the budget for one fade at most", () => {
        const { crowd, places } = standLine(12);
        run(crowd, places, 2);
        //  A keeper steps in close, so one lamp fades in as another fades
        //  out, then the viewer's carrier moves to a far dark keeper and
        //  back.
        places.set(99, { x: 0.5, y: 0, z: 0 });
        joinCrowdLamp(crowd, 99);
        run(crowd, places, 1 / fps);
        const giving = (own: number) =>
            [...crowd.lamps.entries()].filter(
                ([key, lamp]) => key !== own && lamp.share > 0,
            ).length;
        //  The most a share moves in one frame of an eased fade.
        const mostStep = (1.5 / (crowdFadeSeconds * fps)) * 1.01;
        let most = 0;
        for (const own of [12, 0, 12]) {
            for (let frame = 0; frame < crowdFadeSeconds * fps; frame++) {
                const before = new Map(
                    [...crowd.lamps].map(([key, lamp]) => [key, lamp.share]),
                );
                run(crowd, places, 1 / fps, own);
                for (const [key, lamp] of crowd.lamps)
                    if (key !== own)
                        expect(
                            Math.abs(lamp.share - (before.get(key) ?? 0)),
                        ).toBeLessThanOrEqual(mostStep);
                expect(crowd.lamps.get(own)?.share).toBe(1);
                most = Math.max(most, giving(own));
            }
        }
        expect(most).toBeLessThanOrEqual(crowdLightBudget + 1);
        //  Once a fade has passed, the budget holds again.
        run(crowd, places, crowdFadeSeconds + 0.1, 12);
        expect(giving(12)).toBeLessThanOrEqual(crowdLightBudget);
    });

    it("holds one lamp past the budget at most when the viewer's carrier changes every frame", () => {
        const { crowd, places } = standLine(100);
        run(crowd, places, 2);
        let most = 0;
        for (let own = 8; own < 68; own++) {
            run(crowd, places, 1 / fps, own);
            const giving = [...crowd.lamps.entries()].filter(
                ([key, lamp]) => key !== own && lamp.share > 0,
            ).length;
            most = Math.max(most, giving);
            expect(crowd.lamps.get(own)?.share).toBe(1);
        }
        expect(most).toBeLessThanOrEqual(crowdLightBudget + 1);
    });

    it("lights the nearest few to the camera where the page holds no player", () => {
        const { crowd, places } = standLine(40);
        run(crowd, places, 2, null);
        expect(litCount(crowd)).toBe(crowdLitLamps);
        expect(crowd.lamps.get(0)?.share).toBe(1);
    });
});

//  A profile prices the lamps alone by the page's `?crowdLamps=`, with no
//  code edit between its arms.
describe("the crowd's lighting a profile asks", () => {
    it("reads the build's own where the page asks none", () => {
        expect(readCrowdLighting(null)).toEqual({
            litLamps: crowdLitLamps,
            isOwnLit: true,
        });
    });

    it("reads a count, all, and none", () => {
        expect(readCrowdLighting("0")).toEqual({ litLamps: 0, isOwnLit: true });
        expect(readCrowdLighting("12")).toEqual({
            litLamps: 12,
            isOwnLit: true,
        });
        expect(readCrowdLighting("all")).toEqual({
            litLamps: Infinity,
            isOwnLit: true,
        });
        expect(readCrowdLighting("none")).toEqual({
            litLamps: 0,
            isOwnLit: false,
        });
    });

    it("refuses what is no count, naming what it takes", () => {
        for (const value of ["-1", "2.5", "many", ""])
            expect(() => readCrowdLighting(value)).toThrow(
                /\?crowdLamps=.*all.*none/,
            );
    });

    it("lights only the viewer's own lamp where the others get none", () => {
        const { crowd, places } = standLine(12, 2, {
            litLamps: 0,
            isOwnLit: true,
        });
        run(crowd, places, 2);
        expect(litCount(crowd)).toBe(1);
        expect(crowd.lamps.get(0)?.share).toBe(1);
    });

    it("lights every lamp whole where all keep their light", () => {
        const { crowd, places } = standLine(40, 2, {
            litLamps: Infinity,
            isOwnLit: true,
        });
        run(crowd, places, 2);
        expect(litCount(crowd)).toBe(41);
    });

    it("lights no lamp at none, the viewer's own included", () => {
        const { crowd, places } = standLine(12, 2, {
            litLamps: 0,
            isOwnLit: false,
        });
        run(crowd, places, 2);
        expect(litCount(crowd)).toBe(0);
    });
});
