// @vitest-environment node
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import {
    boostFire,
    clearBurst,
    createBurst,
    exhaustFire,
    firstAge,
    jumpSmoke,
    flipTilt,
    jumpCore,
    jumpFire,
    readBurstAmounts,
    readFloorTilt,
    readLick,
    carriedShare,
    tickBurst,
    type Burst,
    type CarBursts,
} from "../../../src/views/carEffects/carBursts";
import { wheels } from "../../../src/car/sprung";

//  A car's fire: each burst is the same count of licks at any frame rate, on
//  the screen from the frame that starts it for long enough to read, and
//  each amount sets its own burst alone.

/** The licks of `burst` a frame draws now. */
function countDrawn(burst: Burst) {
    const out = {
        place: new Vector3(),
        size: 0,
        red: 0,
        green: 0,
        blue: 0,
        alpha: 0,
    };
    return burst.licks
        .slice(0, burst.count)
        .filter((lick) => readLick(out, burst, lick).alpha > 0).length;
}

/** The drawn licks of each frame of a burst that starts on the first of
 *  `frames`, each the seconds since the one before. */
function play(burst: Burst, frames: readonly number[]) {
    return frames.map((seconds, at) =>
        tickBurst(burst, { amount: at === 0 ? 1 : 0, frameSeconds: seconds })
            ? countDrawn(burst)
            : 0,
    );
}

const rates = [20, 24, 28, 30, 45, 60, 90, 120, 240];

describe.each([
    { name: "a jump's fire", look: jumpFire },
    { name: "a jump's hot core", look: jumpCore },
    { name: "the boost's start", look: boostFire },
    { name: "a flip's exhaust", look: exhaustFire },
])("$name", ({ look }) => {
    it.each(rates)(
        "is whole on its first frame and reads for 0.04 s at %s frames a second",
        (rate) => {
            const burst = createBurst(look);
            //  The first burst on a page, and a later one, after a rest.
            for (const rest of [0, 1]) {
                tickBurst(burst, { amount: 0, frameSeconds: rest });
                const drawn = play(burst, Array(rate).fill(1 / rate));
                expect(drawn[0]).toBe(look.count);
                const whole = drawn.filter((count) => count === look.count);
                expect(whole.length / rate).toBeGreaterThanOrEqual(0.04);
                //  Gone by the frame after its longest lick's life.
                const shown = drawn.filter((count) => count > 0);
                expect(shown.length / rate).toBeLessThan(
                    look.life[1] - firstAge + 1 / rate,
                );
            }
        },
    );

    it("is the same count where one frame is far longer than the next", () => {
        const burst = createBurst(look);
        expect(play(burst, [1 / 120, 0.05, 0.05])).toEqual([
            look.count,
            expect.any(Number),
            0,
        ]);
        expect(play(burst, [0.05, 1 / 120])).toEqual([look.count, look.count]);
    });
});

describe("a burst on one that burns", () => {
    const frame = 1 / 60;

    it("goes out as the car is set down, and the next one fires", () => {
        const burst = createBurst(jumpCore);
        tickBurst(burst, { amount: 1, frameSeconds: frame });
        clearBurst(burst);
        expect(tickBurst(burst, { amount: 0, frameSeconds: frame })).toBe(
            false,
        );
        expect(tickBurst(burst, { amount: 1, frameSeconds: frame })).toBe(true);
        expect(countDrawn(burst)).toBe(jumpCore.count);
    });

    it("leaves a thicker one to burn out", () => {
        const burst = createBurst(jumpCore);
        tickBurst(burst, { amount: 1, frameSeconds: frame });
        tickBurst(burst, { amount: 0, frameSeconds: frame });
        tickBurst(burst, { amount: 0.1, frameSeconds: frame / 2 });
        expect(countDrawn(burst)).toBe(jumpCore.count);
        //  Once it is out, a thin one fires as it is.
        tickBurst(burst, { amount: 0, frameSeconds: 1 });
        tickBurst(burst, { amount: 0.1, frameSeconds: frame });
        expect(countDrawn(burst)).toBe(Math.round(jumpCore.count * 0.1));
    });

    it("takes the place of a thinner one, whole", () => {
        const burst = createBurst(jumpCore);
        tickBurst(burst, { amount: 0.1, frameSeconds: frame });
        const drawn = [1, 0, 0].map((amount) => {
            tickBurst(burst, { amount: amount, frameSeconds: frame });
            return countDrawn(burst);
        });
        expect(drawn).toEqual(Array(3).fill(jumpCore.count));
    });
});

describe("an amount", () => {
    it("scales the licks, and 0 fires none", () => {
        const burst = createBurst(jumpFire);
        expect(tickBurst(burst, { amount: 0, frameSeconds: 0 })).toBe(false);
        tickBurst(burst, { amount: 0.6, frameSeconds: 0 });
        expect(countDrawn(burst)).toBe(Math.round(0.6 * jumpFire.count));
        tickBurst(burst, { amount: 2, frameSeconds: 0 });
        expect(countDrawn(burst)).toBe(2 * jumpFire.count);
    });

    const none: CarBursts = {
        hasFlipped: false,
        hasJumped: false,
        hasAirJumped: false,
        wasBoostLit: false,
        flipAmount: 1,
        jumpAmount: 1,
        boostAmount: 1,
    };

    it("is none on a frame that starts no burst", () => {
        expect(readBurstAmounts(none)).toEqual({
            jump: 0,
            floor: 0,
            boost: 0,
        });
    });

    it("fires the boost's start on the frame it lights, at its own amount", () => {
        expect(
            readBurstAmounts({ ...none, wasBoostLit: true, boostAmount: 0.5 }),
        ).toEqual({ jump: 0, floor: 0, boost: 0.5 });
    });

    it.each([
        { name: "a flip with no flip's fire", flipAmount: 0, jumpAmount: 0.5 },
        {
            name: "a double jump with no jump's",
            flipAmount: 0.5,
            jumpAmount: 0,
        },
    ])(
        "leaves the other's fire under the floor on $name",
        ({ flipAmount, jumpAmount }) => {
            const both = { ...none, hasFlipped: true, hasAirJumped: true };
            expect(
                readBurstAmounts({ ...both, flipAmount, jumpAmount }).floor,
            ).toBe(0.5);
        },
    );
});

describe("a burst fired from an exit", () => {
    const frame = 1 / 60;
    /** The exit turned a quarter round the x axis, so its -y points along
     *  the world's z, and stood at `place`. */
    const exitAt = (x: number, y: number, z: number) =>
        new Matrix4().compose(
            new Vector3(x, y, z),
            new Quaternion().setFromAxisAngle(
                new Vector3(1, 0, 0),
                Math.PI / 2,
            ),
            new Vector3(1, 1, 1),
        );
    const still = new Vector3();
    const drawn = {
        place: new Vector3(),
        size: 0,
        red: 0,
        green: 0,
        blue: 0,
        alpha: 0,
    };

    it("lays its licks in the world from the exit and leaves them there", () => {
        const burst = createBurst(jumpCore);
        const matrix = exitAt(5, 1, -3);
        tickBurst(burst, {
            amount: 1,
            frameSeconds: frame,
            exit: { matrix, velocity: still },
        });
        const first = burst.licks[0];
        if (!first) throw new Error("the burst has no lick");
        //  Out of the exit's mouth, and along the world's z, its -y.
        expect(first.start.distanceTo(new Vector3(5, 1, -3))).toBeLessThan(
            jumpCore.radius + 1e-6,
        );
        expect(first.velocity.z).toBeLessThan(0);
        const before = readLick(drawn, burst, first).place.clone();
        //  The car moves on and the next frame fires nothing.
        matrix.setPosition(9, 4, 2);
        tickBurst(burst, {
            amount: 0,
            frameSeconds: frame,
            exit: { matrix, velocity: still },
        });
        const after = readLick(drawn, burst, first).place;
        expect(after.distanceTo(before)).toBeCloseTo(
            first.velocity.length() * frame,
            6,
        );
    });

    it("keeps a share of the car's flight", () => {
        //  Each burst fires on the same draws, so its licks pair one to one.
        const fireWith = (velocity: Vector3) => {
            let draw = 0;
            const random = vi
                .spyOn(Math, "random")
                .mockImplementation(() => (draw++ * 0.618034) % 1);
            try {
                const burst = createBurst(jumpFire);
                tickBurst(burst, {
                    amount: 1,
                    frameSeconds: frame,
                    exit: { matrix: exitAt(0, 0, 0), velocity },
                });
                return burst;
            } finally {
                random.mockRestore();
            }
        };
        const still = fireWith(new Vector3());
        const carried = fireWith(new Vector3(20, 0, 0));
        expect(carried.count).toBe(still.count);
        for (const [index, lick] of carried.licks
            .slice(0, carried.count)
            .entries()) {
            const gained = lick.velocity
                .clone()
                .sub(still.licks[index]?.velocity ?? new Vector3());
            expect(gained.x).toBeCloseTo(20 * carriedShare, 9);
            expect(gained.y).toBeCloseTo(0, 9);
            expect(gained.z).toBeCloseTo(0, 9);
        }
    });

    it("says it fired on the frame it fires, and on no other", () => {
        const burst = createBurst(jumpCore);
        const fired = [1, 0, 0].map((amount) => {
            tickBurst(burst, { amount, frameSeconds: frame });
            return burst.hasFired;
        });
        expect(fired).toEqual([true, false, false]);
    });
});

describe("a flip's lean", () => {
    it("tilts back on a flip and burns straight down on a second jump", () => {
        expect(readFloorTilt({ hasFlipped: true })).toBe(flipTilt);
        expect(readFloorTilt({ hasFlipped: false })).toBe(0);
        expect(flipTilt).toBeGreaterThan(0);
    });
});

describe("a lick as it goes out", () => {
    const drawn = {
        place: new Vector3(),
        size: 0,
        red: 0,
        green: 0,
        blue: 0,
        alpha: 0,
    };

    it.each([
        { name: "a jump's", look: jumpFire },
        { name: "the boost's start", look: boostFire },
    ])("cools to a red, never a brown: $name", ({ look }) => {
        const burst = createBurst(look);
        tickBurst(burst, { amount: 1, frameSeconds: 0 });
        const [lick] = burst.licks;
        if (!lick) throw new Error("the burst has no lick");
        for (const share of [0.1, 0.3, 0.5, 0.7, 0.9, 0.99]) {
            burst.age = share * lick.life;
            readLick(drawn, burst, lick);
            //  Fire's own light: its red held, its green and blue falling.
            expect(drawn.red / look.tint[0]).toBeGreaterThanOrEqual(0.85);
            expect(drawn.blue / look.tint[2]).toBeLessThanOrEqual(
                drawn.green / look.tint[1],
            );
        }
    });
});

describe("a jump's fire", () => {
    /** How far a look's licks reach out from the exit across the floor,
     *  and up or down from it, at the most, metres. */
    const readReach = (look: typeof jumpFire) => {
        const flight = look.speed[1] * (look.life[1] - firstAge);
        const half = (look.size[1] * Math.max(...look.swell)) / 2;
        return {
            out: look.radius + flight * Math.sin(look.spread) + half,
            up: flight * Math.cos(look.spread) + half,
        };
    };

    it("spreads flat across the floor, a skirt and not a cloud", () => {
        const { out, up } = readReach(jumpFire);
        expect(out / up).toBeGreaterThan(3);
        //  Its licks fly out along the floor, drawn long that way.
        expect(jumpFire.stretch).toBeGreaterThan(0);
    });

    it("stands no taller than a rear tyre", () => {
        const tyre = Math.min(
            ...wheels
                .filter(({ isFront }) => !isFront)
                .map(({ radius }) => radius),
        );
        expect(readReach(jumpFire).up).toBeLessThanOrEqual(2 * tyre);
    });

    it("keeps its fire and its core within a rear tyre's radius over its exit, so the tyres read above it", () => {
        const tyre = Math.min(
            ...wheels
                .filter(({ isFront }) => !isFront)
                .map(({ radius }) => radius),
        );
        for (const look of [jumpFire, jumpCore])
            expect(readReach(look).up).toBeLessThanOrEqual(tyre);
    });

    it("burns an amber core in its middle, hotter than the skirt and not white", () => {
        const [red, green, blue] = jumpCore.tint;
        expect(red).toBeGreaterThan(jumpFire.tint[0]);
        expect(green).toBeGreaterThan(jumpFire.tint[1]);
        //  Gold and amber, as Rocket League's jump is: no white in either.
        for (const look of [jumpFire, jumpCore])
            expect(look.tint[2]).toBeLessThanOrEqual(0.6 * look.tint[0]);
        expect(blue).toBeLessThan(green);
        expect(readReach(jumpCore).out).toBeLessThan(
            readReach(jumpFire).out / 2,
        );
    });

    it("lays overlapping licks all round its skirt at Low, short enough to read as one cloud", () => {
        //  At Low's 0.6 of its licks, at their smallest, they span the
        //  skirt's ring twice over, so no gap shows between them.
        const licks = Math.round(0.6 * jumpFire.count);
        const ring = 2 * Math.PI * jumpFire.radius;
        expect(
            licks * jumpFire.size[0] * jumpFire.swell[0],
        ).toBeGreaterThanOrEqual(2 * ring);
        expect(jumpFire.stretch ?? 0).toBeLessThanOrEqual(0.6);
    });

    it("lays enough licks that each point of its ring is under four at High", () => {
        //  Soft licks merge into one sheet only where several overlap.
        const ring = 2 * Math.PI * jumpFire.radius;
        expect(
            jumpFire.count * jumpFire.size[0] * jumpFire.swell[0],
        ).toBeGreaterThanOrEqual(4 * ring);
    });

    it("spreads out wide across the floor, past 1.4 car widths from its middle", () => {
        const rear = wheels.filter(({ isFront }) => !isFront);
        const width = Math.max(
            ...rear.map(({ hardpoint, radius }) => 2 * (hardpoint.x + radius)),
        );
        expect(readReach(jumpFire).out).toBeGreaterThanOrEqual(1.4 * width);
    });

    it("burns a bright yellow-gold core, wide under the car", () => {
        const [red, green] = jumpCore.tint;
        expect(red).toBeGreaterThanOrEqual(1.6);
        expect(green).toBeGreaterThanOrEqual(0.85 * red);
        expect(readReach(jumpCore).out).toBeGreaterThanOrEqual(
            0.4 * readReach(jumpFire).out,
        );
    });

    it("leaves a see-through amber smoke that outlasts its licks and thins within a quarter second", () => {
        expect(jumpSmoke.life[0]).toBeGreaterThanOrEqual(jumpFire.life[1]);
        expect(jumpSmoke.life[1]).toBeLessThanOrEqual(0.3);
        const [red, green, blue] = jumpSmoke.tint;
        expect(green).toBeLessThanOrEqual(0.7 * red);
        expect(blue).toBeLessThanOrEqual(0.3 * red);
        //  Dimmer than the fire, and never whole: the sand shows through.
        expect(red).toBeLessThan(jumpFire.tint[0]);
        const opacity = jumpSmoke.opacity ?? 1;
        expect(opacity).toBeLessThanOrEqual(0.5);
        const burst = createBurst(jumpSmoke);
        tickBurst(burst, { amount: 1, frameSeconds: 0 });
        const drawn = {
            place: new Vector3(),
            size: 0,
            red: 0,
            green: 0,
            blue: 0,
            alpha: 0,
        };
        const [lick] = burst.licks;
        if (!lick) throw new Error("the smoke has no lick");
        for (const share of [0, 0.2, 0.5, 0.8]) {
            burst.age = share * lick.life;
            expect(readLick(drawn, burst, lick).alpha).toBeLessThanOrEqual(
                opacity,
            );
        }
        burst.age = 0.5 * lick.life;
        expect(readLick(drawn, burst, lick).alpha).toBeGreaterThan(0);
    });
});

describe("a flip's and a second jump's exhaust", () => {
    it("is a short amber flame out of the booster's nozzle, gone in a tenth of a second", () => {
        const [red, green, blue] = exhaustFire.tint;
        expect(green).toBeLessThanOrEqual(0.8 * red);
        expect(blue).toBeLessThanOrEqual(0.35 * red);
        expect(exhaustFire.life[1]).toBeLessThanOrEqual(0.1);
        const reach = exhaustFire.speed[1] * (exhaustFire.life[1] - firstAge);
        expect(reach).toBeLessThanOrEqual(0.6);
    });
});
