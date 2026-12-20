// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { ShadeKind } from "../../src/night/shades";
import {
    AshenClip,
    HeavyClip,
    RunnerClip,
    runnerKind,
    type BakedKind,
} from "../../src/creatures/kinds";
import ashenLandings from "../../src/creatures/ashenLandings.json";
import {
    createHerdSteps,
    herdStepVoices,
    listenToHerd,
    type HerdStepPlay,
    type SteppingCreature,
} from "../../src/sound/herdSteps";

//  The herd's steps: the engine bakes a creature's clips and poses no
//  skeleton, so a step lands on its stride's beats as its clip plays. Only
//  the nearest few step aloud, so a crowd of a hundred plays a few voices.

//  The heavy's walk shares its clip's name with the common's.
const cycles = {
    [AshenClip.Stalk]: 1,
    [AshenClip.Gallop]: 0.6,
    [HeavyClip.Walk]: 1,
};

function creature(x: number, clip: string, clipSeconds = 0): SteppingCreature {
    return {
        entity: { x } as never,
        clip,
        clipSeconds,
        feet: new Vector3(x, 0, 0),
        dying: -1,
    };
}

/** Steps `herd` from its clips' times now to `seconds` later, and the
 *  plays that frame made. */
function stepTo(
    steps: ReturnType<typeof createHerdSteps>,
    herd: SteppingCreature[],
    kind: BakedKind,
    seconds: number,
) {
    const plays: HerdStepPlay[] = [];
    for (const each of herd) each.clipSeconds += seconds;
    listenToHerd(steps, herd, {
        kind,
        listener: new Vector3(),
        readCycleSeconds: (clip) => cycles[clip as keyof typeof cycles] ?? 1,
        play: (play) => plays.push(play),
    });
    return plays;
}

describe("a creature's steps", () => {
    it("lands a stalking common's two feet a cycle where each stance starts, at its feet", () => {
        //  The common Ashen walks on two feet: one landing a foot a cycle.
        const steps = createHerdSteps();
        const herd = [creature(4, AshenClip.Stalk, 0.1)];
        stepTo(steps, herd, ShadeKind.Shade, 0);
        let plays: HerdStepPlay[] = [];
        const landed: number[] = [];
        for (let frame = 0; frame < 60; frame++) {
            const made = stepTo(steps, herd, ShadeKind.Shade, 1 / 60);
            if (made.length > 0) landed.push(herd[0].clipSeconds);
            plays = plays.concat(made);
        }
        expect(plays).toHaveLength(2);
        expect(plays[0].at.x).toBe(4);
        expect(landed[0]).toBeCloseTo(ashenLandings.stalk[1], 1);
        expect(landed[1]).toBeCloseTo(1 + ashenLandings.stalk[0], 1);
    });

    it("lands a heavy's steps lower and heavier than a common's", () => {
        const common = createHerdSteps();
        const heavyOne = createHerdSteps();
        const commons = [creature(4, AshenClip.Stalk, 0.45)];
        const heavies = [creature(4, HeavyClip.Walk, 0.5)];
        stepTo(common, commons, ShadeKind.Shade, 0);
        stepTo(heavyOne, heavies, ShadeKind.Breaker, 0);
        const [light] = stepTo(common, commons, ShadeKind.Shade, 0.1);
        const [heavy] = stepTo(heavyOne, heavies, ShadeKind.Breaker, 0.1);
        expect(heavy.pitch[1]).toBeLessThan(light.pitch[0]);
        expect(heavy.volume).toBeGreaterThan(light.volume);
    });

    it("steps nothing standing, gliding or dying, nor on its first frame", () => {
        const steps = createHerdSteps();
        const still = creature(2, AshenClip.Idle, 0.2);
        const dying = { ...creature(3, AshenClip.Stalk, 0.2), dying: 0.1 };
        expect(stepTo(steps, [still, dying], ShadeKind.Shade, 0.6)).toEqual([]);
        expect(stepTo(steps, [still, dying], ShadeKind.Shade, 0.6)).toEqual([]);
        expect(
            stepTo(
                createHerdSteps(),
                [creature(1, AshenClip.Stalk, 0.2)],
                ShadeKind.Shade,
                0.5,
            ),
        ).toEqual([]);
    });

    it("steps only the nearest few, and none past hearing", () => {
        const steps = createHerdSteps();
        const herd = [1, 2, 3, 4, 5, 6, 40].map((x) =>
            creature(x, AshenClip.Stalk, 0.45),
        );
        stepTo(steps, herd, ShadeKind.Shade, 0);
        const plays = stepTo(steps, herd, ShadeKind.Shade, 0.1);
        expect(plays.map(({ at }) => at.x).sort((a, b) => a - b)).toEqual(
            [1, 2, 3, 4, 5, 6].slice(0, herdStepVoices),
        );
    });

    it("steps a creature again once it comes near, from its next beat", () => {
        const steps = createHerdSteps();
        const feet = new Vector3(60, 0, 0);
        const far = { ...creature(60, AshenClip.Stalk, 0.25), feet };
        stepTo(steps, [far], ShadeKind.Shade, 0.1);
        feet.x = 3;
        expect(stepTo(steps, [far], ShadeKind.Shade, 0.1)).toEqual([]);
        expect(stepTo(steps, [far], ShadeKind.Shade, 0.1)).toHaveLength(1);
    });
});

describe("a heavy's steps", () => {
    //  Where the heavy's walk and gallop plant each foot, as
    //  `ashenLandings.json` keeps them off its file.
    const [walkFirst, walkSecond] = ashenLandings.heavyWalk;
    const start = (clip: string, clipSeconds: number) => {
        const steps = createHerdSteps();
        const herd = [creature(4, clip, clipSeconds)];
        stepTo(steps, herd, ShadeKind.Breaker, 0);
        return { steps, herd };
    };

    it("lands a step at each foot of its walk, and none just before", () => {
        for (const landing of [walkFirst, walkSecond]) {
            const { steps, herd } = start(HeavyClip.Walk, landing - 0.02);
            expect(stepTo(steps, herd, ShadeKind.Breaker, 0.015)).toEqual([]);
            expect(stepTo(steps, herd, ShadeKind.Breaker, 0.01)).toHaveLength(
                1,
            );
        }
    });

    it("lands the cycle's first step after the walk wraps", () => {
        const { steps, herd } = start(HeavyClip.Walk, 0.995);
        expect(
            stepTo(steps, herd, ShadeKind.Breaker, walkFirst - 0.005),
        ).toEqual([]);
        expect(stepTo(steps, herd, ShadeKind.Breaker, 0.02)).toHaveLength(1);
    });

    it("lands two steps a cycle however its rate changes", () => {
        //  From before the first foot, so three cycles cross six landings.
        const { steps, herd } = start(HeavyClip.Walk, 0.02);
        let plays = 0;
        //  Three cycles in frames of a slowed, a full and a hurried rate.
        const frames = [0.004, 0.011, 0.023];
        for (let frame = 0, seconds = 0; seconds < 3; frame++) {
            const step = frames[Math.floor(frame / 20) % 3];
            plays += stepTo(steps, herd, ShadeKind.Breaker, step).length;
            seconds += step;
        }
        expect(plays).toBe(6);
    });

    it("counts the gallop's steps from its start as the walk turns to it", () => {
        const { steps, herd } = start(HeavyClip.Walk, 0.3);
        herd[0].clip = HeavyClip.Gallop;
        herd[0].clipSeconds = 0;
        //  Its first foot lands this far into the gallop's 0.6 s cycle.
        const first = ashenLandings.heavyGallop[0] * cycles[HeavyClip.Gallop];
        expect(stepTo(steps, herd, ShadeKind.Breaker, 0)).toEqual([]);
        expect(stepTo(steps, herd, ShadeKind.Breaker, first - 0.01)).toEqual(
            [],
        );
        expect(stepTo(steps, herd, ShadeKind.Breaker, 0.02)).toHaveLength(1);
        expect(stepTo(steps, herd, ShadeKind.Breaker, 0.02)).toEqual([]);
    });
});

describe("the steps of a herd on a file of its own", () => {
    /** The clip seconds at which `herd`'s creature on `clip` lands its
     *  steps through one 1 s cycle from its start. */
    function readLanded(herdKind: BakedKind, clip: string) {
        const steps = createHerdSteps();
        const herd = [creature(4, clip, 0)];
        stepTo(steps, herd, herdKind, 0);
        const landed: number[] = [];
        for (let frame = 0; frame < 100; frame++)
            if (stepTo(steps, herd, herdKind, 0.01).length > 0)
                landed.push(herd[0].clipSeconds);
        return landed;
    }

    it.each([
        [ShadeKind.Warden, HeavyClip.Walk, ashenLandings.wardenWalk],
        [ShadeKind.Guardian, HeavyClip.Walk, ashenLandings.heavyWalk],
        [runnerKind, RunnerClip.Stalk, ashenLandings.runnerStalk],
    ] as const)(
        "lands the %s's %s where its own file's stances start",
        (herdKind, clip, landings) => {
            const landed = readLanded(herdKind, clip);
            expect(landed).toHaveLength(2);
            //  On the first 10 ms frame past each landing, so a landing
            //  read off another file's clips misses it.
            landed.forEach((seconds, index) => {
                expect(seconds).toBeGreaterThan(landings[index] - 1e-6);
                expect(seconds).toBeLessThan(landings[index] + 0.01 + 1e-6);
            });
        },
    );
});
