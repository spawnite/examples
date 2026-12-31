// @vitest-environment node
import {
    flight,
    FlightTrait,
    launchFlight,
    readTrait,
    requireAuthority,
    RigidBodyType,
    setGravity,
    simulateFlight,
    spawn,
    sphere,
    type Entity,
} from "@spawnite/engine/core";
import {
    it as worldIt,
    runAuthoritativeSystemForTest,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { Vector3, type Vector3Like } from "three";
import { describe, expect, it } from "vitest";
import {
    buildArena,
    readArenaFlight,
    readArenaNumbers,
    type ArenaNumbers,
} from "../../src/arena/dimensions";
import {
    BounceSurface,
    createBounceWatch,
    noteLaunch,
    noteRecord,
    takeBounces,
    type BallFlight,
    type BallLaunch,
    type HeardBounce,
} from "../../src/sound/bounce";
import { tuningDefaults } from "../../src/tuning/defaults";

//  What the page hears of the ball's flight: each surface by the engine's own
//  flight over the court, and then when each bounce is played, through a
//  draw that runs behind, steps back and stalls, and a launch that replaces
//  the path before it was drawn.

const arena = readArenaNumbers(tuningDefaults);
const tickSeconds = 1 / 60;
const radius = 1;

function makeFlight(drag: number): BallFlight {
    return {
        tickSeconds,
        gravity: { x: 0, y: -4.25, z: 0 },
        drag,
        radius,
        net: { thickness: arena.netThickness, height: arena.netHeight },
    };
}

/** Launches a ball over a court and answers what the page hears of it. */
function hear(
    made: CreateTestWorldResult,
    {
        from,
        velocity,
        drag = 0,
        seconds = 4,
        court = arena,
        ballRadius = radius,
    }: {
        from: Vector3Like;
        velocity: Vector3Like;
        drag?: number;
        seconds?: number;
        court?: ArenaNumbers;
        ballRadius?: number;
    },
) {
    const { world } = made;
    setGravity(requireAuthority(world), { x: 0, y: -4.25, z: 0 });
    let ball: Entity | undefined;
    runAuthoritativeSystemForTest(made, (authority) => {
        ball = spawn(authority, {
            position: [from.x, from.y, from.z],
            body: {
                bodyType: RigidBodyType.Kinematic,
                motion: flight({
                    restitution: 0.6,
                    drag,
                    ...readArenaFlight(buildArena(court)),
                }),
            },
            collider: { shape: sphere({ radius: ballRadius }) },
        });
        launchFlight(authority, ball, velocity, { position: from });
    });
    const launch = ball && readTrait(ball, FlightTrait);
    if (!ball || !launch) throw new Error("No ball.");
    const flown = ball;
    const watch = createBounceWatch();
    const heard: HeardBounce[] = [];
    for (let at = 0; at <= seconds / tickSeconds; at++) {
        noteRecord(watch, launch);
        heard.push(
            ...takeBounces(watch, launch.atSeconds + at * tickSeconds, {
                flight: {
                    ...makeFlight(drag),
                    radius: ballRadius,
                    net: {
                        thickness: court.netThickness,
                        height: court.netHeight,
                    },
                },
                fly: ({ position, velocity: speed }) =>
                    simulateFlight(world, flown, {
                        position,
                        velocity: speed,
                        seconds: tickSeconds,
                    }),
            }),
        );
    }
    return { heard, launch, ball: flown };
}

describe("the surface a bounce is off", () => {
    const { netHeight, roofHeight, width } = arena;
    const rows: {
        name: string;
        court?: ArenaNumbers;
        ballRadius?: number;
        from: Vector3Like;
        velocity: Vector3Like;
        surface: BounceSurface;
        speed?: number;
    }[] = [
        {
            name: "the sand",
            from: { x: -12, y: 4, z: 0 },
            velocity: { x: 3, y: 0, z: 0 },
            surface: BounceSurface.Sand,
        },
        {
            name: "the net's face",
            // This shot clears a low net instead of bouncing off its face.
            court: { ...arena, netHeight: 5 },
            from: { x: -8, y: 3, z: 0 },
            velocity: { x: 40, y: 1, z: 0 },
            surface: BounceSurface.Net,
            speed: 40,
        },
        {
            name: "the net's top",
            from: { x: 0.02, y: netHeight + 5, z: 0 },
            velocity: { x: 0, y: -8, z: 0 },
            surface: BounceSurface.Net,
        },
        {
            name: "the roof over the net",
            from: { x: 0.25, y: roofHeight - 6, z: 0 },
            velocity: { x: 0, y: 20, z: 0 },
            surface: BounceSurface.Board,
        },
        {
            name: "a roof so low a ball at it clears the net by a hand",
            court: { ...arena, roofHeight: 10, netHeight: 6 },
            ballRadius: 1.5,
            from: { x: 0.25, y: 7.85, z: 0 },
            velocity: { x: 0, y: 58, z: 0 },
            surface: BounceSurface.Board,
        },
        {
            name: "the side wall the net ends at",
            from: { x: 1.12, y: 4, z: width / 2 - 7 },
            velocity: { x: 0, y: 1, z: 18 },
            surface: BounceSurface.Board,
        },
    ];
    for (const { name, surface, speed, ...shot } of rows)
        worldIt(`${name} is ${surface}`, ({ createTestWorld }) => {
            const [bounce] = hear(createTestWorld(), shot).heard;
            expect(bounce?.surface).toBe(surface);
            if (speed !== undefined)
                expect(bounce?.speed).toBeCloseTo(speed, 1);
            expect(bounce?.speed).toBeGreaterThan(3);
        });

    worldIt(
        "two walls in a corner each sound, two ticks apart",
        ({ createTestWorld }) => {
            const court = {
                ...arena,
                curveRadius: 0,
                cornerCut: 0,
                topEdge: 0,
            };
            const { heard } = hear(createTestWorld(), {
                court,
                from: {
                    x: court.length / 2 - radius - 0.2,
                    y: 8,
                    z: court.width / 2 - radius - 0.5,
                },
                velocity: { x: 24, y: 0, z: 12 },
                seconds: 0.2,
            });
            expect(heard.map(({ speed }) => Math.round(speed))).toEqual([
                24, 12,
            ]);
        },
    );

    worldIt(
        "a ball that comes to rest on the net plays no buzz",
        ({ createTestWorld }) => {
            const { heard } = hear(createTestWorld(), {
                from: { x: 0, y: netHeight + radius + 1, z: 0 },
                velocity: { x: 0, y: 0, z: 0 },
                seconds: 6,
            });
            expect(heard.length).toBeGreaterThan(3);
            for (const [index, { atSeconds }] of heard.slice(1).entries())
                expect(
                    atSeconds - (heard[index]?.atSeconds ?? 0),
                ).toBeGreaterThan(0.059);
        },
    );

    worldIt(
        "the net and the sand two ticks after it both sound",
        ({ createTestWorld }) => {
            const { heard } = hear(createTestWorld(), {
                from: { x: -1.4, y: radius + 0.5, z: 0 },
                velocity: { x: 20, y: -12, z: 0 },
                seconds: 0.2,
            });
            expect(heard.map(({ surface }) => surface)).toEqual([
                BounceSurface.Net,
                BounceSurface.Sand,
            ]);
        },
    );

    worldIt(
        "a fast shot in the open meets nothing but its drag",
        ({ createTestWorld }) => {
            expect(
                hear(createTestWorld(), {
                    from: { x: -20, y: 8, z: 0 },
                    velocity: { x: 42, y: 4, z: 0 },
                    drag: 0.01,
                    seconds: 0.8,
                }).heard,
            ).toEqual([]);
        },
    );
});

/** A launch whose ball turns off a wall each `every` ticks, and lands on tick
 *  `landsAt`. */
interface Path {
    launch: BallLaunch;
    every: number;
    landsAt: number;
}

function makePath({
    at,
    launches,
    every = Infinity,
    landsAt = Infinity,
    held = false,
}: {
    at: number;
    launches: number;
    every?: number;
    landsAt?: number;
    held?: boolean;
}): Path {
    return {
        launch: {
            launches,
            atSeconds: at * tickSeconds,
            //  The ticks flown stand in y, and the launch in z.
            position: { x: -12, y: 0, z: launches },
            velocity: { x: 10, y: -2, z: 0 },
            held,
        },
        every,
        landsAt,
    };
}

/** One page that watches the ball of `paths`. */
function makePage(...paths: Path[]) {
    const watch = createBounceWatch();
    const work = { ticks: 0 };
    return {
        /** The ticks it has flown. */
        work,
        /** The room's event of a launch arrives. */
        tell: (path: Path) =>
            noteLaunch(watch, path.launch, { isConfirmed: true }),
        /** A frame that finds `path`'s record and draws tick `drawn`, and the
         *  ticks of what it plays. */
        draw: (path: Path, drawn: number) => {
            noteRecord(watch, path.launch);
            return takeBounces(watch, drawn * tickSeconds, {
                flight: { ...makeFlight(0), gravity: new Vector3() },
                fly: ({ position, velocity }) => {
                    work.ticks++;
                    const ticks = position.y + 1;
                    const flown = paths.find(
                        ({ launch }) =>
                            launch.launches === position.z &&
                            launch.position.x === position.x,
                    );
                    return {
                        position: {
                            ...position,
                            x: position.x,
                            y: ticks,
                            z: position.z,
                        },
                        velocity: {
                            x:
                                ticks % (flown?.every ?? Infinity) === 0
                                    ? -velocity.x
                                    : velocity.x,
                            y: velocity.y,
                            z: 0,
                        },
                        isLanded: ticks === flown?.landsAt,
                    };
                },
            }).map(
                ({ atSeconds, surface }) =>
                    [Math.round(atSeconds / tickSeconds), surface] as const,
            );
        },
    };
}

const board = BounceSurface.Board;
const sand = BounceSurface.Sand;

describe("takeBounces", () => {
    it("plays each bounce once, as the drawn ball reaches it, at any frame rate", () => {
        const path = makePath({ at: 100, launches: 2, every: 10 });
        for (const step of [0.25, 1, 2.6]) {
            const page = makePage(path);
            const played = [];
            for (let drawn = 96; drawn < 140; drawn += step)
                played.push(...page.draw(path, drawn));
            expect(played).toEqual([
                [110, board],
                [120, board],
                [130, board],
            ]);
        }
    });

    it("plays the landing that scored a point after the hold replaced its record", () => {
        const path = makePath({ at: 100, launches: 2, landsAt: 30 });
        const hold = makePath({ at: 130, launches: 3, held: true });
        const page = makePage(path, hold);
        expect(page.draw(path, 123)).toEqual([]);
        expect(page.draw(hold, 129)).toEqual([]);
        expect(page.draw(hold, 130)).toEqual([[130, sand]]);
        expect(page.draw(hold, 140)).toEqual([]);
    });

    it("plays a landing between a hit and a hold that came in one frame", () => {
        const before = makePath({ at: 60, launches: 2 });
        const hit = makePath({ at: 100, launches: 3, landsAt: 1 });
        const hold = makePath({ at: 102, launches: 4, held: true });
        const page = makePage(before, hit, hold);
        page.draw(before, 99);
        page.tell(hit);
        page.tell(hold);
        expect(page.draw(hold, 103)).toEqual([[101, sand]]);
    });

    it("keeps the launches the room told of while the record is still the last one's", () => {
        const before = makePath({ at: 60, launches: 2 });
        const hit = makePath({ at: 100, launches: 3, landsAt: 1 });
        const hold = makePath({ at: 102, launches: 4, held: true });
        const page = makePage(before, hit, hold);
        page.draw(before, 98);
        page.tell(hit);
        page.tell(hold);
        expect(page.draw(before, 99)).toEqual([]);
        expect(page.draw(hold, 103)).toEqual([[101, sand]]);
    });

    it("plays a wall the ball met before a hit and none the hit took it off", () => {
        const path = makePath({ at: 100, launches: 2, every: 10 });
        const hit = makePath({ at: 114, launches: 3 });
        const page = makePage(path, hit);
        page.draw(path, 100);
        expect(page.draw(hit, 111)).toEqual([[110, board]]);
        expect(page.draw(hit, 125)).toEqual([]);
    });

    it("plays no wall a car took the ball from in that tick", () => {
        const path = makePath({ at: 100, launches: 2, every: 10 });
        const hit = makePath({ at: 110, launches: 3 });
        const page = makePage(path, hit);
        page.draw(path, 105);
        expect(page.draw(hit, 112)).toEqual([]);
    });

    it("plays a wall the ball flew into after all, drawn past on a guess the room refused", () => {
        const path = makePath({ at: 100, launches: 2, every: 15 });
        const guess = makePath({ at: 110, launches: 3 });
        const page = makePage(path, guess);
        page.draw(path, 108);
        expect(page.draw(guess, 116)).toEqual([]);
        expect(page.draw(path, 112)).toEqual([]);
        expect(page.draw(path, 117)).toEqual([[115, board]]);
        expect(page.draw(path, 118)).toEqual([]);
        //  And where the room's own hit, later, takes the guess's count.
        const other = makePage(path, guess);
        other.draw(path, 108);
        other.draw(guess, 116);
        const hit = makePath({ at: 116, launches: 3 });
        other.tell(hit);
        expect(other.draw(hit, 117)).toEqual([[115, board]]);
    });

    it("plays a wall once that a corrected launch meets a tick later and much harder", () => {
        const guess = makePath({ at: 100, launches: 2, every: 10 });
        const told = makePath({ at: 101, launches: 2, every: 10 });
        told.launch.velocity = { x: 14, y: -2, z: 0 };
        const page = makePage(guess);
        page.draw(guess, 100);
        expect(page.draw(guess, 110)).toEqual([[110, board]]);
        page.tell(told);
        expect(page.draw(told, 112)).toEqual([]);
        expect(page.draw(told, 121)).toEqual([[121, board]]);
    });

    it("plays no bounce of a guess the room refused, and the old path's again", () => {
        const path = makePath({ at: 100, launches: 2, every: 20 });
        const guess = makePath({ at: 110, launches: 3, every: 5 });
        const page = makePage(path, guess);
        page.draw(path, 105);
        expect(page.draw(guess, 112)).toEqual([]);
        expect(page.draw(path, 118)).toEqual([]);
        expect(page.draw(path, 121)).toEqual([[120, board]]);
        //  A later launch takes the refused guess's count.
        const hit = { ...makePath({ at: 130, launches: 3, every: 5 }) };
        expect(page.draw(guess, 124)).toEqual([]);
        page.tell(hit);
        expect(page.draw(hit, 129)).toEqual([]);
        expect(page.draw(hit, 135)).toEqual([[135, board]]);
    });

    it("keeps the room's launch over a guess of the same count its record still holds", () => {
        const path = makePath({ at: 60, launches: 2 });
        const guess = makePath({ at: 100, launches: 3, every: 10 });
        const told = makePath({ at: 100, launches: 3, every: 14 });
        told.launch.position = { ...told.launch.position, x: -13 };
        const page = makePage(path, guess, told);
        page.draw(path, 99);
        page.draw(guess, 104);
        page.tell(told);
        //  A frame that still holds the guess, which meets its wall at 110.
        expect(page.draw(guess, 111)).toEqual([]);
        expect(page.draw(guess, 114)).toEqual([[114, board]]);
        expect(page.draw(told, 121)).toEqual([]);
        expect(page.draw(told, 128)).toEqual([[128, board]]);
    });

    it("catches up with a long flight a page joins over several frames", () => {
        const path = makePath({ at: 100, launches: 2, every: 10 });
        const page = makePage(path);
        const worst = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((frame) => {
            const { ticks } = page.work;
            page.draw(path, 601 + frame);
            return page.work.ticks - ticks;
        });
        expect(Math.max(...worst)).toBeLessThan(100);
        expect(page.draw(path, 621)).toEqual([[620, board]]);
    });

    it("plays a bounce the ball draws while the page catches up, and none from before it joined", () => {
        const path = makePath({ at: 101, launches: 2, every: 5 });
        const hit = makePath({ at: 608, launches: 3 });
        const page = makePage(path, hit);
        const played = [...page.draw(path, 603)];
        for (let drawn = 604; drawn < 608; drawn++)
            played.push(...page.draw(path, drawn));
        page.tell(hit);
        //  However long the draw stands on one moment.
        for (let frame = 0; frame < 8; frame++)
            played.push(...page.draw(hit, 609));
        expect(played).toEqual([[606, board]]);
    });

    it("plays a wall twice that a car sends the ball back into, harder", () => {
        const path = makePath({ at: 100, launches: 2, every: 10 });
        const hit = makePath({ at: 110, launches: 3, every: 1 });
        hit.launch.velocity = { x: 14, y: -2, z: 0 };
        const page = makePage(path, hit);
        page.draw(path, 109);
        expect(page.draw(path, 110)).toEqual([[110, board]]);
        page.tell(hit);
        expect(page.draw(hit, 111)).toEqual([[111, board]]);
    });

    it("plays a wall once that a refused guess met just before the old path did, harder", () => {
        const path = makePath({ at: 100, launches: 2, every: 11 });
        path.launch.velocity = { x: 14, y: -2, z: 0 };
        const guess = makePath({ at: 105, launches: 3, every: 5 });
        const page = makePage(path, guess);
        page.draw(path, 104);
        expect(page.draw(guess, 110)).toEqual([[110, board]]);
        expect(page.draw(path, 112)).toEqual([]);
    });

    it("plays a bounce once though its draw steps back over it, and the room confirms its launch", () => {
        const path = makePath({ at: 100, launches: 2, every: 10 });
        const page = makePage(path);
        page.draw(path, 108);
        expect(page.draw(path, 111)).toEqual([[110, board]]);
        expect(page.draw(path, 108)).toEqual([]);
        const confirmed = {
            ...path,
            launch: { ...path.launch, velocity: { x: 10.001, y: -2, z: 0 } },
        };
        page.tell(confirmed);
        expect(page.draw(confirmed, 111)).toEqual([]);
        expect(page.draw(confirmed, 121)).toEqual([[120, board]]);
    });

    it("plays nothing late after a stall, nor what a replay's seek passes over", () => {
        const path = makePath({ at: 100, launches: 2, every: 10 });
        const early = makePath({ at: 10, launches: 1, every: 10 });
        const page = makePage(path, early);
        page.draw(path, 105);
        expect(page.draw(path, 141)).toEqual([
            [130, board],
            [140, board],
        ]);
        expect(page.draw(early, 45)).toEqual([]);
        expect(page.draw(early, 46)).toEqual([]);
        expect(page.draw(early, 51)).toEqual([[50, board]]);
    });
});

it("plays nothing of a ball held for the serve", () => {
    const path = makePath({ at: 100, launches: 2, every: 1, held: true });
    const page = makePage(path);
    page.draw(path, 99);
    expect(page.draw(path, 110)).toEqual([]);
});
