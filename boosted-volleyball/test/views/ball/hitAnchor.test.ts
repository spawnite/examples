// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    createLaunchLogs,
    findHitAnchor,
    noteLaunch,
    placeTouch,
    readLaunchLog,
    type LaunchLog,
} from "../../../src/views/ball/hitAnchor";

//  A hit's effects stand at the launch the hit made, read from the
//  launches the page noted: the room's launch events, which win, and the
//  page's own guess of a hit, which a room's event replaces.

/** A launch `launches` from `x`, thrown at `velocity`. */
function launch(launches: number, x: number, velocity: [number, number]) {
    return {
        launches,
        position: new Vector3(x, 1.5, 0),
        velocity: new Vector3(velocity[0], velocity[1], 0),
    };
}

/** Car A's guess of launch 4, from the blue half. */
const guessA = launch(4, 2, [-12, 8]);
/** The room's launch 4, made by car B nearby, on the blue half too. */
const roomB = launch(4, 3, [-6, 14]);
/** The room's launch 5, made on the orange half. */
const roomNext = launch(5, -3, [10, 6]);

type Note =
    { record: ReturnType<typeof launch>; isConfirmed: boolean } | undefined;

/** A log that noted `notes` in order. */
function logOf(...notes: Note[]): LaunchLog {
    const log = readLaunchLog(createLaunchLogs(), 1);
    for (const note of notes)
        noteLaunch(log, note?.record, { isConfirmed: note?.isConfirmed });
    return log;
}

const room = (record: ReturnType<typeof launch>) => ({
    record,
    isConfirmed: true,
});
const guess = (record: ReturnType<typeof launch>) => ({
    record,
    isConfirmed: false,
});

const ballAt = new Vector3(-1, 3, 1);

const cases = [
    {
        name: "the room's launch",
        log: logOf(room(roomB)),
        at: [3, 1.5, 0],
        heading: [-6, 14, 0],
    },
    {
        name: "the page's own guess, before the room's word",
        log: logOf(guess(guessA)),
        at: [2, 1.5, 0],
        heading: [-12, 8, 0],
    },
    {
        name: "a corrected guess: the room's launch replaces it",
        log: logOf(guess(guessA), room(roomB)),
        at: [3, 1.5, 0],
        heading: [-6, 14, 0],
    },
    {
        //  The room's event came first, and the hit then read the page's
        //  own record of the same count.
        name: "a guess read after the room's launch never replaces it",
        log: logOf(room(roomB), guess(guessA)),
        at: [3, 1.5, 0],
        heading: [-6, 14, 0],
    },
    {
        name: "both launch events, then a late word of the first hit",
        log: logOf(room(roomB), room(roomNext)),
        at: [3, 1.5, 0],
        heading: [-6, 14, 0],
    },
    {
        name: "a repeated count after a newer entry keeps the room's",
        log: logOf(room(roomB), room(roomNext), guess(guessA)),
        at: [3, 1.5, 0],
        heading: [-6, 14, 0],
    },
    {
        //  A view mounted after launch 4 never heard its event.
        name: "a launch noted before the view mounted: the ball's place, no heading",
        log: logOf(room(roomNext)),
        at: [-1, 3, 1],
        heading: null,
    },
    {
        name: "a held launch, with no speed: no heading",
        log: logOf(room(launch(4, 2, [0, 0]))),
        at: [2, 1.5, 0],
        heading: null,
    },
    {
        name: "a page with no flight record notes nothing",
        log: logOf(undefined),
        at: [-1, 3, 1],
        heading: null,
    },
];

describe("findHitAnchor", () => {
    it.each(cases)("$name", (row) => {
        const anchor = findHitAnchor({
            hit: { launch: 4 },
            log: row.log,
            ballAt,
        });
        expect(anchor?.at.toArray()).toEqual(row.at);
        expect(anchor?.heading?.toArray() ?? null).toEqual(row.heading);
    });

    it("finds no anchor for a ball with no launch noted and no place", () => {
        expect(
            findHitAnchor({
                hit: { launch: 1 },
                log: logOf(),
                ballAt: undefined,
            }),
        ).toBeNull();
    });
});

describe("noteLaunch", () => {
    it("keeps a copy, and only the newest launches", () => {
        const record = launch(1, 1, [1, 0]);
        const log = logOf(room(record));
        record.position.set(9, 9, 9);
        expect(log.records[0]?.position.x).toBe(1);
        for (let count = 2; count <= 20; count++)
            noteLaunch(log, launch(count, 0, [1, 0]), { isConfirmed: true });
        expect(log.records.length).toBeLessThan(20);
        expect(log.records.some((held) => held.launches === 20)).toBe(true);
        expect(log.records.some((held) => held.launches === 1)).toBe(false);
    });

    it("answers that the room corrected a guess only where its launch differs", () => {
        const log = readLaunchLog(createLaunchLogs<number>(), 1);
        expect(noteLaunch(log, guessA, { isConfirmed: false })).toBe(false);
        expect(noteLaunch(log, guessA, { isConfirmed: true })).toBe(false);
        const other = readLaunchLog(createLaunchLogs<number>(), 1);
        noteLaunch(other, guessA, { isConfirmed: false });
        expect(noteLaunch(other, roomB, { isConfirmed: true })).toBe(true);
        expect(noteLaunch(other, roomB, { isConfirmed: true })).toBe(false);
        expect(noteLaunch(other, roomNext, { isConfirmed: true })).toBe(false);
    });
});

describe("readLaunchLog", () => {
    it("keeps one log a ball, by its numeric handle, and drops the oldest balls", () => {
        const logs = createLaunchLogs();
        const first = readLaunchLog(logs, 1);
        expect(readLaunchLog(logs, 1)).toBe(first);
        for (let ball = 2; ball <= 10; ball++) readLaunchLog(logs, ball);
        expect(logs.size).toBeLessThan(10);
        expect(logs.has(10)).toBe(true);
        expect(logs.has(1)).toBe(false);
    });
});

describe("placeTouch", () => {
    const radius = 0.9;
    const at = new Vector3(0, 1.5, 0);
    /** A car at `position`, its nose along -z turned `yaw`. */
    const hitterAt = (
        position: [number, number, number],
        yaw = 0,
        velocity: [number, number, number] = [0, 0, 0],
    ) => ({
        position: new Vector3(...position),
        velocity: new Vector3(...velocity),
        rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw),
    });

    it.each([
        {
            name: "a glancing touch stands on the car's side, not behind the heading",
            hitter: hitterAt([-1.6, 1.5, 0]),
            heading: new Vector3(2, 0, 20),
            toward: [-1, 0, 0],
        },
        {
            name: "the same, the car turned a quarter",
            hitter: hitterAt([0, 1.5, 1.4], Math.PI / 2),
            heading: new Vector3(12, 0, 0),
            toward: [0, 0, 1],
        },
        {
            name: "a set stands on the side of the car that pushed it, however fast the car comes",
            hitter: hitterAt([-2.5, 1.5, 0], 0, [15, 0, 0]),
            heading: new Vector3(3, 12, 0),
            isSet: true,
            toward: [-1, 0, 0],
        },
        {
            name: "a ball that runs into a car driving away from it leaves from the car's side",
            hitter: hitterAt([-1.6, 1.5, 0], 0, [-20, 0, 0]),
            heading: new Vector3(-19, 0, 0),
            toward: [-1, 0, 0],
        },
        {
            name: "a car at the ball whose spin struck it stands on its own side",
            hitter: hitterAt([-1.6, 1.5, 0]),
            heading: new Vector3(-1, 0, 0),
            toward: [-1, 0, 0],
        },
        {
            name: "a hitter that drove on past the ball leaves the side behind the heading",
            hitter: hitterAt([2.8, 1.5, 0], 0, [15, 0, 0]),
            heading: new Vector3(35, 4, 0),
            toward: [-1, 0, 0],
        },
        {
            name: "the ball's centre inside the box leaves the same",
            hitter: hitterAt([0, 1.4, 0]),
            heading: new Vector3(0, 20, 0),
            toward: [0, -1, 0],
        },
        {
            name: "a hitter off the page leaves the side behind the heading",
            hitter: undefined,
            heading: new Vector3(0, 0, 30),
            toward: [0, 0, -1],
        },
    ])("$name", ({ hitter, heading, toward, isSet = false }) => {
        const out = placeTouch(
            { at, radius, hitter, heading, isSet },
            new Vector3(),
        );
        expect(out.distanceTo(at)).toBeCloseTo(radius);
        const side = out
            .sub(at)
            .normalize()
            .dot(new Vector3(...toward));
        expect(side).toBeGreaterThan(0.95);
    });

    it("is the ball's centre with neither a hitter nor a heading", () => {
        const out = placeTouch(
            {
                at,
                radius,
                hitter: undefined,
                heading: null,
                isSet: false,
            },
            new Vector3(),
        );
        expect(out.toArray()).toEqual(at.toArray());
    });
});
