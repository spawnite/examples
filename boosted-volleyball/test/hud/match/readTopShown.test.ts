// @vitest-environment node
import {
    createGameWorld,
    readPlayerId,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BallTrait, RallyPhase, RallyTrait } from "../../../src/ball/ball";
import { CarTrait } from "../../../src/car/car";
import { game } from "../../../src/game";
import { readTopShown } from "../../../src/hud/match/MatchHud";
import {
    MatchMode,
    MatchRoomTrait,
    newMatchRoom,
    PrivateMatchTrait,
} from "../../../src/lobby/matchRoomRecord";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../../src/rules/matchState";
import { readCountdownSeconds } from "../../../src/rules/match";
import { PointReason } from "../../../src/rules/referee";
import { Side, SideTrait } from "../../../src/rules/sides";
import { tuningDefaults, type Tuning } from "../../../src/tuning/defaults";
import { TuningTrait } from "../../../src/tuning/tuning";

//  The match's top centre read straight from the record: the point's
//  caption names the scorer the room credited, or the fault.

let world: ReturnType<typeof createGameWorld>;
const firstToSeven = {
    ...tuningDefaults,
    pointsToWin: 7,
    pointsCap: 9,
    winBy: 2,
    countdownSeconds: 1,
};
beforeEach(() => {
    world = createGameWorld(game);
});
afterEach(() => world.destroy());

it("hides a custom match's score only for the player who went home", () => {
    const me = addPlayer(world, { name: "Ada" });
    const other = addPlayer(world, { name: "Bo" });
    world.spawn(MatchTrait({ phase: MatchPhase.Playing }), RefereeTrait);
    world.spawn(MatchRoomTrait({ ...newMatchRoom(), mode: MatchMode.Private }));
    const contest = world.spawn(PrivateMatchTrait);
    const leave = (player: PlayerEntity) =>
        contest.set(PrivateMatchTrait, (record) => ({
            ...record,
            leftPlayerIds: [readPlayerId(player)],
        }));
    leave(other);
    expect(readTopShown(world)?.score).toBeDefined();
    leave(me);
    expect(readTopShown(world)).toBeNull();
});

/** The match at its point for `side`, with `change` over the record. */
function pointFor(change: {
    pointScorerPlayerId: string;
    pointScorerName: string;
    pointReason?: PointReason;
}) {
    world.spawn(
        RefereeTrait,
        MatchTrait({
            phase: MatchPhase.Point,
            pointSide: Side.Orange,
            pointReason: PointReason.BallDown,
            ...change,
        }),
    );
    return readTopShown(world)?.moment;
}

describe("the point's caption", () => {
    it("names a bot by its name with the bot's tag gone, as the room credited it", () => {
        expect(
            pointFor({ pointScorerPlayerId: "", pointScorerName: "Kai" }),
        ).toEqual({
            kind: "point",
            side: Side.Orange,
            scorer: "Kai",
            words: "scored",
            slab: "POINT",
        });
    });

    it("names another player by the display name the room credited", () => {
        addPlayer(world, { name: "Ada" });
        expect(
            pointFor({ pointScorerPlayerId: "someone", pointScorerName: "Bo" }),
        ).toMatchObject({ scorer: "Bo", words: "scored" });
    });

    it("names the local player You, as the serve line says YOUR SERVE", () => {
        const ada = addPlayer(world, { name: "Ada" });
        expect(
            pointFor({
                pointScorerPlayerId: readPlayerId(ada),
                pointScorerName: "Ada",
            }),
        ).toMatchObject({ scorer: "You", words: "scored" });
    });

    it("falls back to Ball down where the room credited nobody", () => {
        expect(
            pointFor({ pointScorerPlayerId: "", pointScorerName: "" }),
        ).toMatchObject({ scorer: null, words: "Ball down" });
    });

    it("names the fault and no scorer for a fault's point, whatever name the record holds", () => {
        expect(
            pointFor({
                pointReason: PointReason.DoubleTouch,
                pointScorerPlayerId: "",
                pointScorerName: "Kai",
            }),
        ).toMatchObject({ scorer: null, words: "Double touch" });
    });
});

/** A 2v2 match before the serve, the local player Ada's car on orange,
 *  `serving` naming the car that serves: "local" or "mate". */
function beforeServe(
    serving: "local" | "mate",
    phase = MatchPhase.Playing,
    score: { orange: number; blue: number; pointSide?: Side } = {
        orange: 2,
        blue: 1,
    },
) {
    world.spawn(TuningTrait(firstToSeven));
    const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
    const mate = world.spawn(
        CarTrait,
        SideTrait({ side: Side.Orange, seat: 1 }),
    );
    addPlayer(world, { name: "Ada", controlled: car });
    const server: Entity = serving === "local" ? car : mate;
    world.spawn(BallTrait, RallyTrait({ phase: RallyPhase.Serving, server }));
    world.spawn(MatchTrait({ phase, ...score }), RefereeTrait);
    return readTopShown(world)?.moment ?? null;
}

describe("the serve line", () => {
    it("reads YOUR SERVE for the local server", () => {
        expect(beforeServe("local")).toEqual({
            kind: "serve",
            words: "YOUR SERVE",
            count: null,
            call: null,
        });
    });

    it("draws nothing where another car serves: the score's triangle shows the side", () => {
        expect(beforeServe("mate")).toBeNull();
    });
});

describe("the serve's call", () => {
    it.each([
        ["the local server", "local", MatchPhase.Countdown],
        ["another car's serve", "mate", MatchPhase.Countdown],
        ["the serve clock", "mate", MatchPhase.Playing],
    ] as const)(
        "says MATCH POINT once a serve, under %s",
        (_, serving, phase) => {
            expect(
                beforeServe(serving, phase, { orange: 6, blue: 4 }),
            ).toMatchObject({
                kind: "serve",
                words: serving === "local" ? "YOUR SERVE" : null,
                call: { words: "MATCH POINT", isGold: true },
            });
        },
    );

    it("says WIN BY 2 at the tie that first raises the target, to every player", () => {
        expect(
            beforeServe("mate", MatchPhase.Countdown, {
                orange: 6,
                blue: 6,
                pointSide: Side.Blue,
            }),
        ).toEqual({
            kind: "serve",
            words: null,
            count: null,
            call: { words: "WIN BY 2", isGold: false },
        });
    });

    it("says nothing once the serve is hit", () => {
        world.spawn(BallTrait, RallyTrait({ phase: RallyPhase.Rally }));
        world.spawn(
            MatchTrait({ phase: MatchPhase.Playing, orange: 6, blue: 4 }),
            RefereeTrait,
        );
        expect(readTopShown(world)?.moment).toBeNull();
    });
});

describe("the winning point's beat", () => {
    function winningPoint() {
        world.spawn(
            RefereeTrait,
            MatchTrait({
                phase: MatchPhase.Point,
                orange: 7,
                blue: 5,
                servingSide: Side.Orange,
                pointSide: Side.Orange,
                pointReason: PointReason.BallDown,
                pointScorerName: "Kai",
                winner: Side.Orange,
            }),
        );
        return readTopShown(world);
    }

    it("gives the slab the match's word", () => {
        expect(winningPoint()?.moment).toMatchObject({
            kind: "point",
            slab: "MATCH",
            scorer: "Kai",
        });
    });

    it("clears the serving mark", () => {
        expect(winningPoint()?.score.serving).toBeNull();
    });
});

describe("the count before the first serve", () => {
    /** The match's first countdown, `since` seconds in. */
    function firstCount(since: number, isWaitingForPages = false) {
        world.spawn(TuningTrait(firstToSeven));
        world.spawn(
            MatchTrait({
                phase: MatchPhase.Countdown,
                orange: 0,
                blue: 0,
                phaseAtSeconds: -since,
                isWaitingForPages,
            }),
            RefereeTrait,
        );
        return readTopShown(world)?.moment ?? null;
    }

    const orangeServes = { side: Side.Orange, words: "ORANGE SERVES" };

    it.each([
        [0, { kind: "count", beat: "3", serve: orangeServes }],
        [1.5, { kind: "count", beat: "2", serve: orangeServes }],
        [2.5, { kind: "count", beat: "1", serve: orangeServes }],
    ] as const)(
        "shows 3, 2, 1 and the serving side for every player (%s s in)",
        (since, moment) => {
            expect(firstCount(since)).toEqual(moment);
        },
    );

    it.each([0, 20])(
        "says it waits for players while a page is still loading, with no number (%s s in)",
        (since) => {
            expect(firstCount(since, true)).toEqual({ kind: "waiting" });
        },
    );

    it("names the serving side in its colour's word", () => {
        world.spawn(TuningTrait(firstToSeven));
        world.spawn(
            MatchTrait({
                phase: MatchPhase.Countdown,
                orange: 0,
                blue: 0,
                servingSide: Side.Blue,
                phaseAtSeconds: -0.5,
            }),
            RefereeTrait,
        );
        expect(readTopShown(world)?.moment).toEqual({
            kind: "count",
            beat: "3",
            serve: { side: Side.Blue, words: "BLUE SERVES" },
        });
    });

    /** The first count, 0.5 s in, with the local player beside a
     *  teammate named `mateName` who serves. */
    function mateServes(mateName: string) {
        world.spawn(TuningTrait(firstToSeven));
        const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
        const mate = world.spawn(
            CarTrait,
            SideTrait({ side: Side.Orange, seat: 1 }),
        );
        addPlayer(world, { name: "Ada", controlled: car });
        addPlayer(world, { name: mateName, controlled: mate });
        world.spawn(
            BallTrait,
            RallyTrait({ phase: RallyPhase.Serving, server: mate }),
        );
        world.spawn(
            MatchTrait({
                phase: MatchPhase.Countdown,
                orange: 0,
                blue: 0,
                phaseAtSeconds: -0.5,
            }),
            RefereeTrait,
        );
        return readTopShown(world)?.moment;
    }

    it("names the server to the server's teammate", () => {
        expect(mateServes("Kai")).toEqual({
            kind: "count",
            beat: "3",
            serve: { side: Side.Orange, words: "KAI SERVES" },
        });
    });

    it("says TEAMMATE SERVES where the server's name is too long for the line", () => {
        expect(mateServes("Bartholomew the Great")).toMatchObject({
            serve: { side: Side.Orange, words: "TEAMMATE SERVES" },
        });
    });

    it("tells the local server it is their serve", () => {
        world.spawn(TuningTrait(firstToSeven));
        const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
        addPlayer(world, { name: "Ada", controlled: car });
        world.spawn(
            BallTrait,
            RallyTrait({ phase: RallyPhase.Serving, server: car }),
        );
        world.spawn(
            MatchTrait({
                phase: MatchPhase.Countdown,
                orange: 0,
                blue: 0,
                phaseAtSeconds: -0.5,
            }),
            RefereeTrait,
        );
        expect(readTopShown(world)?.moment).toEqual({
            kind: "count",
            beat: "3",
            serve: { side: Side.Orange, words: "YOUR SERVE" },
        });
    });

    /** The first serve live, `since` seconds after the count ended, the
     *  ball still held or, where `isStruck`, already served. */
    function firstServe(
        serving: "local" | "mate",
        since: number,
        {
            isStruck = false,
            rules = {},
        }: { isStruck?: boolean; rules?: Partial<Tuning> } = {},
    ) {
        world.spawn(TuningTrait({ ...firstToSeven, ...rules }));
        const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
        const mate = world.spawn(
            CarTrait,
            SideTrait({ side: Side.Orange, seat: 1 }),
        );
        addPlayer(world, { name: "Ada", controlled: car });
        world.spawn(
            BallTrait,
            RallyTrait({
                phase: isStruck ? RallyPhase.Rally : RallyPhase.Serving,
                phaseAtSeconds: isStruck ? -0.1 : -since,
                server: serving === "local" ? car : mate,
            }),
        );
        world.spawn(
            MatchTrait({
                phase: MatchPhase.Playing,
                phaseAtSeconds: -since,
                orange: 0,
                blue: 0,
            }),
            RefereeTrait,
        );
        return readTopShown(world)?.moment ?? null;
    }

    it.each(["mate", "local"] as const)(
        "says GO! as the serve goes live, to every player, the serving side gone (%s serving)",
        (serving) => {
            expect(firstServe(serving, 0.3)).toEqual({
                kind: "count",
                beat: "GO!",
                serve: null,
                ...(serving === "local" && { isServerPage: true }),
            });
        },
    );

    it("keeps GO! on every page but the server's as play starts, wherever the ball stands", () => {
        expect(firstServe("mate", 0)).toEqual({
            kind: "count",
            beat: "GO!",
            serve: null,
        });
    });

    it("keeps GO! for its whole second on a page that does not serve", () => {
        expect(firstServe("mate", 0.9)).toEqual({
            kind: "count",
            beat: "GO!",
            serve: null,
        });
    });

    it.each([false, true])(
        "ends GO! early on the server's page, before the held ball reaches it (struck: %s)",
        (isStruck) => {
            expect(firstServe("local", 0.45, { isStruck })).toBeNull();
        },
    );

    it("ends GO! on the server's page once the serve is struck, the ball flown clear", () => {
        expect(firstServe("local", 0.1, { isStruck: true })).toBeNull();
    });

    it.each([
        [{ pointsToWin: 1, winBy: 1 }, "MATCH POINT"],
        [{ pointsToWin: 1, pointsCap: 1, winBy: 2 }, "NEXT POINT WINS"],
    ] as const)(
        "keeps a first serve's call once GO! is gone, the serve line gone (%o)",
        (rules, words) => {
            expect(firstServe("local", 1.2, { rules })).toEqual({
                kind: "serve",
                words: null,
                count: null,
                call: { words, isGold: true },
            });
        },
    );

    it.each(["mate", "local"] as const)(
        "draws nothing of the count once GO! is gone, the ball still held (%s serving)",
        (serving) => {
            expect(firstServe(serving, 1.2)).toBeNull();
        },
    );

    it("lets GO go after its second, the serve struck", () => {
        expect(firstServe("mate", 1.2, { isStruck: true })).toBeNull();
    });

    /** The first count still the record's `past` seconds after its end
     *  on the page's clock, which its predicted car lets go on before the
     *  room's Playing reaches it. */
    function pastTheCount(serving: "local" | "mate", past: number) {
        world.spawn(TuningTrait(firstToSeven));
        const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
        const mate = world.spawn(
            CarTrait,
            SideTrait({ side: Side.Orange, seat: 1 }),
        );
        addPlayer(world, { name: "Ada", controlled: car });
        world.spawn(
            BallTrait,
            RallyTrait({
                phase: RallyPhase.Dead,
                server: serving === "local" ? car : mate,
            }),
        );
        const count = readCountdownSeconds(
            { orange: 0, blue: 0 },
            firstToSeven,
        );
        world.spawn(
            MatchTrait({
                phase: MatchPhase.Countdown,
                phaseAtSeconds: -(count + past),
                orange: 0,
                blue: 0,
            }),
            RefereeTrait,
        );
        return readTopShown(world)?.moment ?? null;
    }

    it.each([
        ["mate", 0, { kind: "count", beat: "GO!", serve: null }],
        ["mate", 0.9, { kind: "count", beat: "GO!", serve: null }],
        ["mate", 1.2, null],
        [
            "local",
            0.1,
            { kind: "count", beat: "GO!", serve: null, isServerPage: true },
        ],
        ["local", 0.45, null],
    ] as const)(
        "says GO! on the page's clock as its car lets go, before the record turns Playing (%s serving, %s s past)",
        (serving, past, moment) => {
            expect(pastTheCount(serving, past)).toEqual(moment);
        },
    );

    it("drops a later count's number on the page's clock as its car lets go", () => {
        world.spawn(TuningTrait(firstToSeven));
        const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
        addPlayer(world, { name: "Ada", controlled: car });
        world.spawn(
            BallTrait,
            RallyTrait({ phase: RallyPhase.Dead, server: car }),
        );
        world.spawn(
            MatchTrait({
                phase: MatchPhase.Countdown,
                phaseAtSeconds: -(firstToSeven.countdownSeconds + 0.1),
                orange: 1,
                blue: 0,
            }),
            RefereeTrait,
        );
        expect(readTopShown(world)?.moment).toEqual({
            kind: "serve",
            words: "YOUR SERVE",
            count: null,
            call: null,
        });
    });

    it("keeps a later serve's short count on the local server's line", () => {
        expect(beforeServe("local", MatchPhase.Countdown)).toEqual({
            kind: "serve",
            words: "YOUR SERVE",
            count: 1,
            call: null,
        });
    });
});
