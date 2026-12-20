// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { buildArenaSurface } from "../../../src/arena/surface";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    readDustLift,
    tyreDust,
} from "../../../src/views/effects/courtEffects";
import {
    createTyreLanding,
    findLiftWash,
    landingWindow,
    liftWashReach,
    markTyreThrown,
    placeBurst,
    placeLandingAxle,
    placeLandingTyre,
    readLandingDust,
    readLiftWash,
    stepTyreLanding,
} from "../../../src/views/carEffects/CarSand";

const arena = readArenaNumbers({ ...tuningDefaults, curveRadius: 2.56 });
const surface = buildArenaSurface(arena);
const court = { surface, side: Side.Orange };
/** Where the flat sand ends along each side wall and each end wall. */
const sideEdge = arena.width / 2 - 2.56;
const endEdge = arena.length / 2 - 2.56;

/** Where a burst 0.24 s ahead of a car at `x`, `z` lands. */
function burstFrom(
    { x, z }: { x: number; z: number },
    velocity: { x: number; z: number },
) {
    const at = new Vector3();
    const isPlaced = placeBurst(
        {
            car: { velocity: { ...velocity, y: 0 } } as Parameters<
                typeof placeBurst
            >[0]["car"],
            place: new Vector3(x, 1, z),
            court,
        },
        0.24,
        at,
    );
    return isPlaced ? at : null;
}

describe("a flip's burst of sand", () => {
    it("lands ahead of the car on the open court", () => {
        expect(burstFrom({ x: -8, z: 0 }, { x: 15, z: 0 })?.x).toBeCloseTo(
            -4.4,
        );
    });

    it.each([
        {
            name: "a side wall",
            from: { x: -8, z: sideEdge - 2 },
            velocity: { x: 0, z: 15 },
        },
        {
            name: "a corner",
            from: { x: -(endEdge - 4), z: sideEdge - 4 },
            velocity: { x: -15, z: 15 },
        },
    ])(
        "stays under the car where ahead is $name's curve",
        ({ from, velocity }) => {
            const at = burstFrom(from, velocity);
            expect(at).toMatchObject(from);
        },
    );

    it("is none from a car over the curve", () => {
        expect(
            burstFrom({ x: -8, z: sideEdge + 1 }, { x: 0, z: 5 }),
        ).toBeNull();
    });
});

describe("a landing's sand", () => {
    it("is none from a soft landing", () => {
        expect(readLandingDust(1, 1)).toBeNull();
        expect(readLandingDust(5, 0)).toBeNull();
    });

    it("throws more and wider from each tyre the harder the car lands", () => {
        const plain = readLandingDust(5.2, 1);
        const hard = readLandingDust(10, 1);
        if (!plain || !hard) throw new Error("no sand at a landing");
        expect(hard.count).toBeGreaterThan(plain.count);
        expect(hard.scale).toBeGreaterThan(plain.scale);
        //  A fall from any height throws no more than the hardest.
        expect(readLandingDust(30, 1)).toEqual(hard);
    });
});

describe("a landing's tyres", () => {
    const frame = 1 / 60;
    const all = [true, true, true, true];
    const rear = [false, false, true, true];
    const none = [false, false, false, false];

    /** Steps `landing` a frame; answers which tyres throw sand and at what
     *  speed. Each tyre that throws is marked thrown, as one whose sand was
     *  placed is. */
    function step(
        landing: ReturnType<typeof createTyreLanding>,
        touchdown: number,
        isTouching: boolean[],
        { isPlaced = true } = {},
    ) {
        const throws = [false, false, false, false];
        const speed = stepTyreLanding(
            landing,
            { touchdown, isTouching, frameSeconds: frame },
            throws,
        );
        if (isPlaced)
            for (const [wheel, isThrowing] of throws.entries())
                if (isThrowing) markTyreThrown(landing, wheel);
        return { throws, speed };
    }

    it("keeps a tyre's sand for a later frame of the window where it found no place", () => {
        const landing = createTyreLanding();
        step(landing, 6, rear, { isPlaced: false });
        expect(step(landing, 0, rear).throws).toEqual(rear);
        expect(step(landing, 0, rear).throws).toEqual(none);
    });

    it("throws from each tyre that lands level, once, at the touchdown's speed", () => {
        const landing = createTyreLanding();
        expect(step(landing, 6, all)).toEqual({ throws: all, speed: 6 });
        expect(step(landing, 0, all).throws).toEqual(none);
    });

    it("throws from the other axle as it comes down after the first", () => {
        const landing = createTyreLanding();
        expect(step(landing, 6, rear).throws).toEqual(rear);
        step(landing, 0, rear);
        expect(step(landing, 0, all)).toEqual({
            throws: [true, true, false, false],
            speed: 6,
        });
    });

    it("throws from both tyres of an axle together, the same on both sides", () => {
        const landing = createTyreLanding();
        expect(step(landing, 6, [false, false, true, false]).throws).toEqual(
            rear,
        );
        expect(step(landing, 0, rear).throws).toEqual(none);
    });

    it("throws at most 7 puffs a tyre, half the old most, even at the hardest landing", () => {
        expect(readLandingDust(30, 1)?.count).toBeLessThanOrEqual(7);
    });

    it("throws nothing from a tyre that comes down long after", () => {
        const landing = createTyreLanding();
        step(landing, 6, rear);
        for (let time = 0; time < landingWindow; time += frame)
            step(landing, 0, rear);
        expect(step(landing, 0, all).throws).toEqual(none);
    });

    it("throws nothing from tyres driven on the court with no touchdown", () => {
        const landing = createTyreLanding();
        expect(step(landing, 0, all).throws).toEqual(none);
    });

    it("throws again on a second touchdown", () => {
        const landing = createTyreLanding();
        step(landing, 6, all);
        step(landing, 0, none);
        expect(step(landing, 3, all)).toEqual({ throws: all, speed: 3 });
    });

    /** Where tyre `wheel` of a car at `x`, `y`, `z` turned by `attitude`
     *  throws its sand, or null where it throws none. */
    function placeTyre(
        wheel: number,
        { x, y, z }: { x: number; y: number; z: number },
        attitude = new Quaternion(),
    ) {
        const at = new Vector3();
        const isPlaced = placeLandingTyre(
            { place: new Vector3(x, y, z), attitude, court },
            wheel,
            at,
        );
        return isPlaced ? at : null;
    }
    const turned = (axis: Vector3, radians: number) =>
        new Quaternion().setFromAxisAngle(axis, radians);
    /** Facing -x, its left tyres toward the side wall at +z. */
    const across = turned(new Vector3(0, 1, 0), Math.PI / 2);

    it("throws from where a tyre meets the flat sand, level or nose down", () => {
        const level = placeTyre(0, { x: -8, y: 0.17, z: 0 });
        expect(level?.x).toBeCloseTo(-8.259);
        //  Its dust lies over the floor by half its largest puff.
        expect(level?.y).toBeCloseTo(readDustLift(tyreDust));
        expect(level?.z).toBeCloseTo(-0.5125);
        const noseDown = turned(new Vector3(1, 0, 0), -Math.PI / 12);
        expect(placeTyre(0, { x: -8, y: 0.3, z: 0 }, noseDown)).not.toBeNull();
    });

    it("throws nothing from a tyre that meets the curve", () => {
        //  Nose toward the open court, tail over the curve.
        const onEdge = { x: -8, y: 0.17, z: sideEdge + 0.2 };
        expect(placeTyre(0, onEdge)).not.toBeNull();
        expect(placeTyre(2, onEdge)).toBeNull();
    });

    it("reads where the tyre's trace meets the court, not under its hub", () => {
        const nearEdge = { x: -8, y: 0.15, z: sideEdge - 0.25 };
        const banked = (degrees: number) =>
            turned(new Vector3(1, 0, 0), (degrees * Math.PI) / 180).multiply(
                across,
            );
        //  Banked toward the wall, its hub stands 7 mm inside the flat sand
        //  and its trace meets the curve 8 cm past the edge.
        expect(placeTyre(0, nearEdge, banked(-20))).toBeNull();
        //  Banked away, it meets the sand.
        expect(placeTyre(0, nearEdge, banked(20))).not.toBeNull();
        //  Its hub 5 mm past the edge, its trace meets the sand inside it.
        expect(
            placeTyre(0, { ...nearEdge, y: 0.1 }, banked(10))?.z,
        ).toBeLessThan(sideEdge);
    });

    /** Where the rear axle of a car at `x`, `y`, `z` turned by
     *  `attitude` throws its sand, each tyre's place or null. */
    function placeAxle(
        { x, y, z }: { x: number; y: number; z: number },
        attitude = new Quaternion(),
        throws = [false, false, true, true],
    ) {
        const places = [0, 1, 2, 3].map(() => new Vector3());
        const placed = [false, false, false, false];
        placeLandingAxle(
            { place: new Vector3(x, y, z), attitude, court },
            { axle: 2, throws, places, placed },
        );
        return [2, 3].map((wheel) => (placed[wheel] ? places[wheel] : null));
    }
    /** Rolled about its nose, its right side up. */
    const rolled = (degrees: number) =>
        turned(new Vector3(0, 0, 1), (degrees * Math.PI) / 180);

    it("throws from both rear tyres of a level landing on the flat sand", () => {
        const [left, right] = placeAxle({ x: -8, y: 0.17, z: 0 });
        expect(left).not.toBeNull();
        expect(right).not.toBeNull();
        expect(left?.y).toBeCloseTo(right?.y ?? NaN, 6);
    });

    it("throws from both sides of an axle that lands with a roll, the high tyre under its own hub at the low one's height", () => {
        const attitude = rolled(20);
        const place = { x: -8, y: 0.2, z: 0 };
        //  The high tyre's own trace meets nothing.
        expect(
            [2, 3].map((wheel) => placeTyre(wheel, place, attitude)),
        ).toContain(null);
        const [left, right] = placeAxle(place, attitude);
        if (!left || !right) throw new Error("a side threw nothing");
        expect(left.y).toBeCloseTo(right.y, 6);
        //  Each on its own side of the car's middle.
        expect((left.x - place.x) * (right.x - place.x)).toBeLessThan(0);
    });

    it("throws nothing from a tyre the landing does not ask for, nor one beside an axle over the curve", () => {
        expect(
            placeAxle({ x: -8, y: 0.17, z: 0 }, new Quaternion(), [
                false,
                false,
                true,
                false,
            ])[1],
        ).toBeNull();
        //  Facing -x along the side wall, its left side over the curve.
        const [overCurve] = placeAxle(
            { x: -8, y: 0.2, z: sideEdge + 0.05 },
            turned(new Vector3(1, 0, 0), (20 * Math.PI) / 180).multiply(across),
        );
        expect(overCurve).toBeNull();
    });

    it("throws nothing from a tyre on a wall", () => {
        const onWall = turned(new Vector3(1, 0, 0), -Math.PI / 2);
        expect(
            placeTyre(0, { x: -8, y: 3, z: arena.width / 2 - 0.17 }, onWall),
        ).toBeNull();
    });
});

describe("where the lift's wash blows", () => {
    /** Where a jet that leaves its nozzle at `x`, `y`, `z` along
     *  `direction` blows the sand, and how far down the jet that is, or
     *  null where it blows none. */
    function washFrom(
        { x, y, z }: { x: number; y: number; z: number },
        direction: Vector3,
    ) {
        const at = new Vector3();
        const reach = findLiftWash(
            {
                liftJet: {
                    origin: new Vector3(x, y, z),
                    direction: direction.clone().normalize(),
                },
                court,
            },
            at,
        );
        return reach === null ? null : { reach, at };
    }
    const down = new Vector3(0, -1, 0);

    it("blows under a jet pointing straight down", () => {
        const wash = washFrom({ x: -8, y: 1, z: 0 }, down);
        expect(wash?.reach).toBeCloseTo(1);
        expect(wash?.at).toMatchObject({ x: -8, z: 0 });
    });

    it("blows where a slanted jet meets the sand", () => {
        const wash = washFrom({ x: -8, y: 1, z: 0 }, new Vector3(1, -1, 0));
        expect(wash?.reach).toBeCloseTo(Math.SQRT2);
        expect(wash?.at.x).toBeCloseTo(-7);
    });

    it("blows none where the jet points up or sideways", () => {
        expect(
            washFrom({ x: -8, y: 1, z: 0 }, new Vector3(1, 0, 0)),
        ).toBeNull();
        expect(
            washFrom({ x: -8, y: 1, z: 0 }, new Vector3(0, 1, 0)),
        ).toBeNull();
        expect(
            washFrom({ x: -8, y: 1, z: 0 }, new Vector3(1, -0.4, 0)),
        ).toBeNull();
    });

    it("blows none past its reach", () => {
        expect(
            washFrom({ x: -8, y: liftWashReach + 0.1, z: 0 }, down),
        ).toBeNull();
    });

    it("reads the nozzle's own place by the edge of the sand", () => {
        //  A nozzle 5 cm over the curve, though the car's middle stands
        //  over the sand, blows none; 5 cm inside, it blows.
        expect(
            washFrom({ x: -8, y: 0.5, z: sideEdge + 0.05 }, down),
        ).toBeNull();
        expect(
            washFrom({ x: -8, y: 0.5, z: sideEdge - 0.05 }, down),
        ).not.toBeNull();
        //  Slanted past the edge from inside it, it blows none.
        expect(
            washFrom({ x: -8, y: 1, z: sideEdge - 0.3 }, new Vector3(0, -1, 1)),
        ).toBeNull();
    });
});

describe("the lift's wash", () => {
    it("blows sand out under a car low over the court, more the lower", () => {
        expect(readLiftWash(liftWashReach + 0.1, 1)).toBe(0);
        const high = readLiftWash(liftWashReach * 0.7, 1);
        const low = readLiftWash(0.3, 1);
        expect(high).toBeGreaterThan(0);
        expect(low).toBeGreaterThan(high);
        expect(readLiftWash(0.3, 0)).toBe(0);
    });
});
