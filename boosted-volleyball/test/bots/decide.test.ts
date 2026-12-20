import type { Entity } from "@spawnite/engine/core";
import { Vector3 } from "three";
import { expect, it } from "vitest";
import { RallyPhase } from "../../src/ball/ball";
import {
    isUnderPath,
    Presence,
    readPresence,
    type CourtCar,
    type CourtRead,
    type PersonTally,
} from "../../src/bots/court";
import { decideBot } from "../../src/bots/decide";
import type { BallPath } from "../../src/bots/path";
import { Aim } from "../../src/bots/plan";
import { BotRole } from "../../src/bots/roles";
import { readBotSkill } from "../../src/bots/skill";
import { createCarState } from "../../src/car/car";
import { tuningDefaults } from "../../src/tuning/defaults";

//  Whether a bot may touch the ball, against the touches its side has
//  used: a car that touched last, or a side on its third touch, keeps out
//  of the ball's way, a ball bound across the net included.

const me = 1 as unknown as Entity;
const mate = 2 as unknown as Entity;
const path = {
    startSeconds: 0,
    tickSeconds: 1 / 60,
    count: 60,
    positions: new Float64Array(180),
    velocities: new Float64Array(180),
    landIndex: 59,
    isHeld: false,
    launchAtSeconds: 0,
    launches: 0,
    gravityY: 0,
    drag: 0,
    version: 1,
    isWhole: true,
} satisfies BallPath;

function readCourt({
    dropX,
    touches,
    lastToucher,
}: {
    dropX: number;
    touches: number;
    lastToucher: Entity | null;
}): { read: CourtRead; mine: CourtCar } {
    const mine: CourtCar = {
        car: me,
        bot: me,
        role: BotRole.Front,
        sign: 1,
        x: 12,
        z: 0,
        presence: Presence.Here,
        hasDrivenThisRally: false,
        pass: null,
    };
    return {
        mine,
        read: {
            nowSeconds: 0,
            ball: null,
            path,
            nowIndex: 0,
            phase: RallyPhase.Free,
            server: null,
            drop: new Vector3(dropX, 2, 0),
            dropIndex: 40,
            dropSign: dropX < 0 ? -1 : 1,
            touches,
            touchSign: 1,
            lastToucher,
            heldSinceSeconds: null,
            crossings: 0,
            reserved: null,
            serveSpots: {
                partnerX: 8,
                partnerZ: 10,
                receiverX: 22,
                receiverZ: 8,
            },
            halfLength: 38,
            cars: [
                mine,
                {
                    car: mate,
                    bot: mate,
                    role: BotRole.Back,
                    sign: 1,
                    x: 20,
                    z: 0,
                    presence: Presence.Here,
                    hasDrivenThisRally: false,
                    pass: null,
                },
            ],
        },
    };
}

it.each([
    ["it touched last, bound across the net", -10, 1, me, true],
    ["its side's third touch went, bound across the net", -10, 3, mate, true],
    ["its mate touched last, bound across the net", -10, 1, mate, false],
    ["it touched last, on its half", 10, 1, me, true],
    ["its side's third touch went, on its half", 10, 3, mate, true],
])(
    "decides whether to keep clear when %s",
    (_name, dropX, touches, lastToucher, keepClear) => {
        const { read, mine } = readCourt({ dropX, touches, lastToucher });
        const decision = decideBot(read, mine, readBotSkill(0.5), {
            aimX: 0.5,
            aimZ: 0.5,
            set: 1,
        });
        expect(decision.kind).toBe("wait");
        if (decision.kind === "wait")
            expect(decision.keepClear).toBe(keepClear);
    },
);

it("waits where its teammate's planned pass comes down", () => {
    const { read, mine } = readCourt({
        dropX: 20,
        touches: 0,
        lastToucher: null,
    });
    const decide = () =>
        decideBot(read, mine, readBotSkill(0.5), {
            aimX: 0.5,
            aimZ: 0.5,
            set: 1,
        });
    //  The ball comes down on its teammate, who has no plan yet.
    expect(decide()).toMatchObject({ kind: "wait" });
    read.cars[1].pass = { x: 8, z: 6 };
    expect(decide()).toMatchObject({ kind: "wait", x: 8, z: 6 });
    //  One that may not touch next keeps its own spot.
    read.touches = 1;
    read.lastToucher = me;
    expect(decide()).not.toMatchObject({ x: 8, z: 6 });
});

it("keeps the next server at its place behind the held ball", () => {
    const { read, mine } = readCourt({
        dropX: 16,
        touches: 0,
        lastToucher: null,
    });
    read.path = { ...path, isHeld: true };
    read.phase = RallyPhase.Dead;
    read.server = me;
    expect(
        decideBot(read, mine, readBotSkill(0.5), {
            aimX: 0.5,
            aimZ: 0.5,
            set: 1,
        }),
    ).toMatchObject({ kind: "wait", x: mine.x, z: mine.z, keepClear: false });
});

/** A ball that comes down at `dropX` beside a person at (20, 0), with the
 *  bot partner at (12, 0). */
function readPersonsBall(presence: Presence, dropX = 19) {
    const { read, mine } = readCourt({
        dropX,
        touches: 0,
        lastToucher: null,
    });
    mine.role = BotRole.Partner;
    Object.assign(read.cars[1], { bot: null, role: null, presence });
    return decideBot(read, mine, readBotSkill(0.5), {
        aimX: 0.5,
        aimZ: 0.5,
        set: 1,
    });
}

it("leaves a first ball to the person it comes down by, and steps up to set", () => {
    const decision = readPersonsBall(Presence.Here);
    expect(decision).toMatchObject({ kind: "wait" });
    //  Near the net, under the set to come.
    expect(decision.x).toBeLessThan(8);
});

it("holds its place while the person has not gone for their ball yet", () => {
    expect(readPersonsBall(Presence.Waiting)).toMatchObject({
        kind: "wait",
        x: 12,
        z: 0,
    });
});

it("digs to the person who let their ball go, and returns it beside one who is away", () => {
    expect(readPersonsBall(Presence.LetGo)).toMatchObject({
        kind: "touch",
        aim: Aim.Pass,
        mate: { x: 20, z: 0 },
    });
    expect(readPersonsBall(Presence.Away)).toMatchObject({
        kind: "touch",
        aim: Aim.Over,
        mate: null,
    });
});

it("goes for a ball reserved for it past the person under it, and holds still while it is held", () => {
    const { read, mine } = readCourt({
        dropX: 19,
        touches: 0,
        lastToucher: null,
    });
    mine.role = BotRole.Partner;
    Object.assign(read.cars[1], {
        bot: null,
        role: null,
        presence: Presence.Here,
    });
    read.reserved = me;
    const decide = () =>
        decideBot(read, mine, readBotSkill(0.5), {
            aimX: 0.5,
            aimZ: 0.5,
            set: 1,
        });
    expect(decide()).toMatchObject({ kind: "touch" });
    read.path = { ...path, isHeld: true };
    expect(decide()).toMatchObject({ kind: "wait", x: 12, z: 0 });
});

it("leaves a ball reserved for the person, and one they touched last", () => {
    const { read, mine } = readCourt({
        dropX: 12,
        touches: 0,
        lastToucher: null,
    });
    mine.role = BotRole.Partner;
    const person = read.cars[1];
    Object.assign(person, { bot: null, role: null, presence: Presence.Away });
    read.reserved = person.car;
    const decide = () =>
        decideBot(read, mine, readBotSkill(0.5), {
            aimX: 0.5,
            aimZ: 0.5,
            set: 1,
        });
    expect(decide()).toMatchObject({ kind: "wait" });
    read.touches = 2;
    read.lastToucher = person.car;
    expect(decide()).toMatchObject({ kind: "wait" });
});

it("covers the middle of its half alone beside a person who is away", () => {
    const { read, mine } = readCourt({
        dropX: -10,
        touches: 0,
        lastToucher: null,
    });
    mine.role = BotRole.Partner;
    Object.assign(read.cars[1], {
        bot: null,
        role: null,
        presence: Presence.Away,
    });
    const decide = () =>
        decideBot(read, mine, readBotSkill(0.5), {
            aimX: 0.5,
            aimZ: 0.5,
            set: 1,
        });
    expect(decide().x).toBeCloseTo(16, 0);
    //  About the middle of a longer half too.
    read.halfLength = 55;
    expect(decide().x).toBeCloseTo(23, 0);
    read.path = { ...path, isHeld: true };
    expect(decide()).toMatchObject({ kind: "wait", x: 22, z: 0 });
});

/** How a person first seen at 0 s, who pressed at `at` last and gave the
 *  ball up as `gaveUp`, stands to a ball launched at 10 s. */
function readPerson({
    at,
    now,
    isUnder = false,
    gaveUp = null,
}: {
    at: number | null;
    now: number;
    isUnder?: boolean;
    gaveUp?: PersonTally["gaveUp"];
}) {
    return readPresence(
        { seenAtSeconds: 0, pressedAtSeconds: at, gaveUp },
        { nowSeconds: now, launchSeconds: 10, isUnder },
    );
}

it.each([
    { name: "pressed since the launch", at: 10.5, now: 12, is: "Here" },
    { name: "pressed as it was launched", at: 10, now: 12, is: "Here" },
    { name: "back before a bot started", at: 10.2, now: 10.3, is: "Here" },
    { name: "just launched at", at: 8, now: 10.5, is: "Waiting" },
    { name: "still, a second on", at: 8, now: 11.1, is: "LetGo" },
    { name: "still, under it", at: 8, now: 11.1, isUnder: true, is: "Waiting" },
    { name: "long still", at: 3, now: 10.1, isUnder: true, is: "Away" },
    { name: "who never pressed", at: null, now: 10.1, is: "Away" },
] as const)("reads a person $name as $is", ({ is, ...person }) => {
    expect(readPerson(person)).toBe(Presence[is]);
});

it.each([
    { gaveUp: Presence.Away, at: 10.5, now: 10.6, is: "Away" },
    { gaveUp: Presence.Away, at: 12, now: 12.1, isUnder: true, is: "Away" },
    { gaveUp: Presence.LetGo, at: 11.5, now: 11.6, is: "LetGo" },
    { gaveUp: Presence.LetGo, at: 5, now: 11.6, is: "Away" },
] as const)(
    "keeps a ball a bot went for beside a person $gaveUp as $is, pressed at $at",
    ({ is, ...person }) => {
        expect(readPerson(person)).toBe(Presence[is]);
    },
);

it.each([
    { name: "on its roof", x: 0, z: 0, isUnder: true },
    { name: "beside it", x: 1.3, z: 0, isUnder: true },
    { name: "just off its side", x: 1.8, z: 0, isUnder: false },
    { name: "at its nose", x: 0, z: -1.6, isUnder: true },
    { name: "just off its tail", x: 0, z: 1.6, isUnder: false },
    //  Past the car up high, and down on it.
    { name: "on a slant onto it", x: 0, z: 0, drift: 0.1, isUnder: true },
    { name: "on a slant off it", x: 2.5, z: 0, drift: -0.1, isUnder: false },
])("reads a ball that comes down $name", ({ x, z, drift = 0, isUnder }) => {
    const ballRadius = 1.15;
    const count = 40;
    const positions = new Float64Array(count * 3);
    //  0.15 m down a tick, to the floor at the last.
    for (let left = 0; left < count; left++)
        positions.set(
            [x + drift * left, ballRadius + 0.15 * left, z],
            (count - 1 - left) * 3,
        );
    const car = createCarState(0, { bars: tuningDefaults });
    expect(
        isUnderPath(
            { ...path, positions, count, landIndex: count - 1 },
            0,
            { position: new Vector3(0, 0.17, 0), car },
            ballRadius,
        ),
    ).toBe(isUnder);
});

//  A bot of the returning pair sets a share of its second touches with the
//  set button, by its skill and its draw, aimed to come down near its
//  teammate: the teammate dug it, and the bot takes the second. The stand
//  search finds where, or the bot plays the touch.
it.each([
    ["a top bot, under its share", 0.9, 0.5, 20, "set"],
    ["a middling bot, over its share", 0.5, 0.5, 20, "pass"],
    ["a middling bot, under its share", 0.5, 0.2, 20, "set"],
    ["a beginner, over its small share", 0.1, 0.2, 20, "over"],
    ["a beginner, under it", 0.1, 0.05, 20, "set"],
    ["a top bot, its teammate far from the ball's drop", 0.9, 0.1, 30, "set"],
])(
    "sets a second touch for its teammate: %s",
    (_name, skill, draw, mateX, way) => {
        const { read, mine } = readCourt({
            dropX: 10,
            touches: 1,
            lastToucher: mate,
        });
        Object.assign(read.cars[1], { x: mateX });
        const decision = decideBot(read, mine, readBotSkill(skill), {
            aimX: 0.5,
            aimZ: 0.5,
            set: draw,
        });
        expect(decision.kind).toBe("touch");
        if (decision.kind !== "touch") return;
        expect(decision.isSet).toBe(way === "set");
        expect(decision.aim).toBe(way === "over" ? Aim.Over : Aim.Pass);
        if (way === "set")
            expect(decision.setAim.mate).toEqual({
                x: mateX,
                z: read.cars[1]?.z,
            });
    },
);

it("sets more often the better the bot, and never every time", () => {
    const shares = [0, 0.25, 0.5, 0.75, 1].map(
        (skill) => readBotSkill(skill).setShare,
    );
    for (let index = 1; index < shares.length; index++)
        expect(shares[index]).toBeGreaterThan(shares[index - 1] ?? 1);
    expect(shares[0]).toBeGreaterThan(0);
    expect(shares[4]).toBeLessThanOrEqual(0.6);
});

function againstLoneDefender(touches: number) {
    const { read, mine } = readCourt({
        dropX: 12,
        touches,
        lastToucher: touches ? mate : null,
    });
    read.phase = RallyPhase.Rally;
    const defender: CourtCar = {
        ...mine,
        car: 3 as unknown as Entity,
        sign: -1,
        x: -16,
        z: 4,
    };
    const person: CourtCar = {
        ...defender,
        car: 4 as unknown as Entity,
        bot: null,
        presence: Presence.Away,
        z: -6,
    };
    read.cars.push(defender, person);
    const attack = () =>
        decideBot(read, mine, readBotSkill(0.5), {
            aimX: 0.5,
            aimZ: 0.5,
            set: 1,
        });
    return { read, mine, defender, person, attack };
}

it("digs a short ball to its person even when an opponent is away", () => {
    const { read, mine, attack } = againstLoneDefender(0);
    mine.role = BotRole.Partner;
    Object.assign(read.cars[1], { bot: null, role: null });
    expect(attack()).toMatchObject({
        aim: Aim.Pass,
        mate: { x: 20, z: 0 },
    });
});

it.each([0, 1, 2])(
    "drives a short ball away from a lone defender after %i touches",
    (touches) => {
        const { defender, person, attack } = againstLoneDefender(touches);
        expect(attack()).toMatchObject({
            kind: "touch",
            aim: Aim.OpenCourt,
            z: -18,
        });
        defender.z = -4;
        expect(attack()).toMatchObject({
            kind: "touch",
            aim: Aim.OpenCourt,
            z: 18,
        });
        //  Waiting through the other side's passes is still playing.
        person.hasDrivenThisRally = true;
        expect(attack()).toMatchObject({
            aim: touches === 2 ? Aim.Over : Aim.Pass,
        });
    },
);
