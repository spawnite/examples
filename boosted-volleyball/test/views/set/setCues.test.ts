// @vitest-environment node
import type { Entity } from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { Color, SRGBColorSpace, Vector3 } from "three";
import { describe, expect } from "vitest";
import { SetTier } from "../../../src/ball/set";
import { Side } from "../../../src/rules/sides";
import { writeRimHue } from "../../../src/views/ball/ballRim";
import {
    createLaunchLogs,
    noteLaunch,
    readLaunchLog,
} from "../../../src/views/ball/hitAnchor";
import {
    createSetPresses,
    noteSetPress,
    placeColumnFoot,
    readColumnShape,
    readCueTier,
    readLiftShape,
    readPressPulse,
    readPressPulseFor,
    reconcileSetTier,
    setLift,
    setPress,
    setTierColors,
    tickSetPress,
} from "../../../src/views/set/setCues";

//  A set's animation as the page decides it: which hits cue it, when the
//  column draws on its contact and whose tier it shows, when the setter's
//  page pulses, the pulse's and the column's shapes over their lives, and
//  the tier colours kept apart from the sides' hues.

describe("which hits cue a set's animation", () => {
    it.each([
        { setTier: SetTier.Clean, isDim: false, cue: SetTier.Clean },
        { setTier: SetTier.Loose, isDim: false, cue: SetTier.Loose },
        { setTier: SetTier.Clean, isDim: true, cue: null },
        { setTier: "", isDim: false, cue: null },
    ])("a hit set $setTier, dim $isDim, cues $cue", ({ setTier, isDim, cue }) =>
        expect(readCueTier(setTier, isDim)).toBe(cue),
    );
});

describe("a set's column on its contact", () => {
    const set = { setTier: SetTier.Clean, isDim: false };

    it.each([
        { name: "a set the ball still flies", touch: set, isOwned: true },
        {
            name: "a refused set, or a launch of its count by another car",
            touch: set,
            isOwned: false,
        },
        {
            name: "a later hit that is no set",
            touch: { setTier: null, isDim: false },
            isOwned: true,
        },
        {
            name: "a contested guess's dim cue",
            touch: { setTier: SetTier.Clean, isDim: true },
            isOwned: true,
        },
    ])("draws for $name only where it is the set's own", ({ touch, isOwned }) =>
        expect(readColumnShape(touch, 0.1, isOwned) !== null).toBe(
            isOwned && touch === set,
        ),
    );

    it("ends with its life, on the contact's own clock", () => {
        expect(
            readColumnShape(set, setLift.seconds - 0.01, true),
        ).not.toBeNull();
        expect(readColumnShape(set, setLift.seconds, true)).toBeNull();
    });

    it("takes the room's tier for the same set without a new contact, and no other hit's", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const ball = world.spawn();
        const car = world.spawn();
        const other = world.spawn();
        const touch = {
            ball,
            car,
            launch: 4,
            isDim: false,
            setTier: SetTier.Clean as SetTier | null,
        };
        const word = { car, launch: 4, setTier: SetTier.Loose };
        expect(reconcileSetTier(touch, ball, { ...word, car: other })).toBe(
            false,
        );
        expect(reconcileSetTier(touch, ball, { ...word, launch: 3 })).toBe(
            false,
        );
        expect(reconcileSetTier(touch, other, word)).toBe(false);
        expect(touch.setTier).toBe(SetTier.Clean);
        expect(reconcileSetTier(touch, ball, word)).toBe(true);
        expect(touch.setTier).toBe(SetTier.Loose);
    });
});

describe("a set's column's foot", () => {
    const radius = 0.5;
    const launch = (position: Vector3) => ({
        launches: 4,
        position,
        velocity: new Vector3(0, 8, 0),
    });

    it.for([
        {
            name: "the room moves the guessed launch, same tier",
            room: new Vector3(2, 1, 0),
            tier: SetTier.Clean,
        },
        {
            name: "the room keeps the launch and corrects the tier",
            room: new Vector3(1, 1, 0),
            tier: SetTier.Loose,
        },
        {
            name: "the room moves the launch and corrects the tier",
            room: new Vector3(2, 1, 0),
            tier: SetTier.Loose,
        },
    ])(
        "follows the room's word when $name, on the same clock",
        ({ room, tier }, { createTestWorld }) => {
            const { world } = createTestWorld();
            const ball = world.spawn();
            const car = world.spawn();
            const log = readLaunchLog(createLaunchLogs<Entity>(), ball);
            noteLaunch(log, launch(new Vector3(1, 1, 0)), {});
            const touch = {
                ball,
                car,
                launch: 4,
                isDim: false,
                setTier: SetTier.Clean as SetTier | null,
                foot: new Vector3(),
            };
            expect(placeColumnFoot(touch.foot, log, touch.launch, radius)).toBe(
                true,
            );
            expect(touch.foot.toArray()).toEqual([1, 0.5, 0]);
            noteLaunch(log, launch(room), { isConfirmed: true });
            reconcileSetTier(touch, ball, { car, launch: 4, setTier: tier });
            placeColumnFoot(touch.foot, log, touch.launch, radius);
            expect(touch.foot.toArray()).toEqual([room.x, room.y - radius, 0]);
            expect(touch.setTier).toBe(tier);
        },
    );

    it("stays where it was for a launch the log no longer holds, whatever other launch it notes", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const log = readLaunchLog(createLaunchLogs<Entity>(), world.spawn());
        const foot = new Vector3(1, 0.5, 0);
        noteLaunch(
            log,
            { ...launch(new Vector3(5, 1, 0)), launches: 5 },
            { isConfirmed: true },
        );
        expect(placeColumnFoot(foot, log, 4, radius)).toBe(false);
        expect(foot.toArray()).toEqual([1, 0.5, 0]);
    });
});

describe("a set's press pulse on the setter's page", () => {
    const frame = 1 / 60;

    it.for([
        { name: "between two frames", gap: 0.09 },
        { name: "after a long gap", gap: 2 },
        { name: "during a frame, before the bands draw", gap: 0 },
    ])(
        "pulses whole on the first frame after the press heard $name",
        ({ gap }, { createTestWorld }) => {
            const { world } = createTestWorld();
            const car = world.spawn();
            const presses = createSetPresses();
            expect(tickSetPress(presses, frame)).toBeNull();
            noteSetPress(presses, { car, tier: SetTier.Loose });
            const age = tickSetPress(presses, gap);
            expect(readPressPulseFor(presses.cue, car, age)).toEqual({
                tier: SetTier.Loose,
                pulse: 1,
            });
        },
    );

    it("falls to nothing in its seconds, frame by frame, and never comes back on that cue", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const car = world.spawn();
        const presses = createSetPresses();
        noteSetPress(presses, { car, tier: SetTier.Clean });
        const pulses: number[] = [];
        for (let step = 0; step < 30; step++)
            pulses.push(
                readPressPulseFor(
                    presses.cue,
                    car,
                    tickSetPress(presses, frame),
                )?.pulse ?? 0,
            );
        expect(pulses[0]).toBe(1);
        expect(pulses[2]).toBeGreaterThan(0);
        expect(pulses[2]).toBeLessThan(1);
        expect(pulses.slice(Math.ceil(setPress.seconds / frame) + 1)).toEqual(
            Array(30 - Math.ceil(setPress.seconds / frame) - 1).fill(0),
        );
    });

    it("pulses only around the setter's car the player drives now, and is over in its seconds while the player drives another", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const car = world.spawn();
        const other = world.spawn();
        const presses = createSetPresses();
        noteSetPress(presses, { car, tier: SetTier.Clean });
        const first = tickSetPress(presses, frame);
        expect(readPressPulseFor(presses.cue, other, first)).toBeNull();
        expect(readPressPulseFor(presses.cue, null, first)).toBeNull();
        //  The setter's car hidden, the clock still runs.
        const later = tickSetPress(presses, setPress.seconds);
        expect(readPressPulseFor(presses.cue, car, later)).toBeNull();
    });

    it("pulses again for the next set, and a new owner of the views starts with none", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const car = world.spawn();
        const presses = createSetPresses();
        noteSetPress(presses, { car, tier: SetTier.Clean });
        tickSetPress(presses, 1);
        noteSetPress(presses, { car, tier: SetTier.Loose });
        expect(
            readPressPulseFor(presses.cue, car, tickSetPress(presses, frame)),
        ).toEqual({ tier: SetTier.Loose, pulse: 1 });
        expect(tickSetPress(createSetPresses(), frame)).toBeNull();
    });
});

describe("the press pulse and the column over their lives", () => {
    it("pulses whole at the press and falls to nothing at its end", () => {
        expect(readPressPulse(0)).toBe(1);
        const middle = readPressPulse(setPress.seconds / 2);
        expect(middle).toBeGreaterThan(0);
        expect(middle).toBeLessThan(1);
        expect(readPressPulse(setPress.seconds)).toBe(0);
        expect(readPressPulse(-0.01)).toBe(0);
        expect(setPress.seconds).toBeLessThanOrEqual(0.1);
    });

    it("lifts the column's foot from the set to the ball as it dims, and ends it", () => {
        const steps = Array.from({ length: 30 }, (_, step) =>
            readLiftShape((step / 30) * setLift.seconds),
        );
        expect(steps[0]).toEqual({ foot: 0, opacity: 1 });
        for (const [index, shape] of steps.entries()) {
            const before = steps[index - 1];
            if (!shape) throw new Error(`no column at step ${index}`);
            expect(shape.foot).toBeLessThan(1);
            if (!before) continue;
            expect(shape.foot).toBeGreaterThan(before.foot);
            expect(shape.opacity).toBeLessThan(before.opacity);
        }
        expect(readLiftShape(setLift.seconds)).toBeNull();
        expect(setLift.seconds).toBeLessThanOrEqual(0.3);
    });
});

describe("a set's colours", () => {
    //  The hue a player sees, in the screen's colour space.
    const hueOf = (color: Color) =>
        color.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace).h * 360;
    const apart = (one: number, two: number) => {
        const gap = Math.abs(one - two) % 360;
        return Math.min(gap, 360 - gap);
    };

    it("keeps both tiers 60 degrees of hue or more from each side's rim", () => {
        for (const side of [Side.Orange, Side.Blue]) {
            const rim = hueOf(writeRimHue(new Color(), side, new Color()));
            for (const tier of [SetTier.Clean, SetTier.Loose])
                expect(
                    apart(hueOf(new Color(setTierColors[tier])), rim),
                ).toBeGreaterThanOrEqual(60);
        }
    });
});
