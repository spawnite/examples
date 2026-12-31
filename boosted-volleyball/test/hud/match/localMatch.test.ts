// @vitest-environment node
import { createGameWorld } from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BallTrait, RallyPhase, RallyTrait } from "../../../src/ball/ball";
import { CarTrait } from "../../../src/car/car";
import { game } from "../../../src/game";
import { readLocalMatch } from "../../../src/hud/match/localMatch";
import { MateMode, SetKeyState } from "../../../src/hud/match/matchMarks";
import { readSetShown } from "../../../src/hud/match/MeterPlate";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../../src/rules/matchState";
import { Side, SideTrait } from "../../../src/rules/sides";
import { TuningTrait } from "../../../src/tuning/tuning";
import { tuningDefaults } from "../../../src/tuning/defaults";

//  What the match HUD reads for a player locked out by their own touch:
//  the rule shows on the meter plate's set key and the teammate's
//  chevron, and nothing at the ball unless the look's switch asks.

let world: ReturnType<typeof createGameWorld>;
beforeEach(() => {
    world = createGameWorld(game);
});
afterEach(() => world.destroy());

/** A 2v2 side in play, the local player's car the last to touch. */
function lockedOut(setReadyAtSeconds = 0) {
    const car = world.spawn(
        CarTrait({ setReadyAtSeconds }),
        SideTrait({ side: Side.Orange }),
    );
    world.spawn(CarTrait, SideTrait({ side: Side.Orange, seat: 1 }));
    addPlayer(world, { name: "Ada", controlled: car });
    world.spawn(
        MatchTrait({ phase: MatchPhase.Playing }),
        RefereeTrait({
            touches: 1,
            countSide: Side.Orange,
            ballSide: Side.Orange,
            toucher: car,
        }),
    );
    return readLocalMatch(world);
}

describe("the local player locked out by their own touch", () => {
    it("draws nothing at the ball, and shows the rule on the set key and the teammate", () => {
        world.spawn(TuningTrait({ ...tuningDefaults, touchesPerSide: 3 }));
        expect(lockedOut()).toMatchObject({
            isBallMarked: false,
            mate: MateMode.Must,
            setKey: { state: SetKeyState.Locked },
        });
    });

    it("dims the teammate and fills the only pip when the ball must cross after one touch", () => {
        world.spawn(TuningTrait({ ...tuningDefaults, touchesPerSide: 1 }));
        const match = lockedOut();
        expect(match).toMatchObject({
            mate: MateMode.Dim,
            pips: { used: 1, total: 1, isFull: true },
            setKey: { state: SetKeyState.Locked },
        });
        expect(match?.pips?.ownAt).toBeUndefined();
    });

    it("draws the crossed ball at the ball only where the look's switch is on", () => {
        world.spawn(TuningTrait({ ...tuningDefaults, touchBallMark: 1 }));
        expect(lockedOut()?.isBallMarked).toBe(true);
    });
});

describe("the set key's plate", () => {
    it("carries the set's ready time while it is locked, so its rim reads the span at the press", () => {
        lockedOut(6.5);
        expect(readSetShown(world)).toBe(`${SetKeyState.Locked}|6.5`);
    });

    it("carries no ready time with no cooldown to run", () => {
        lockedOut();
        expect(readSetShown(world)).toBe(SetKeyState.Locked);
    });
});

/** A 2v2 match at its serve, orange serving with the local player's car
 *  or its teammate's, in the match's `phase`. */
function atServe({
    isServer,
    phase = MatchPhase.Playing,
}: {
    isServer: boolean;
    phase?: MatchPhase;
}) {
    const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
    const mate = world.spawn(
        CarTrait,
        SideTrait({ side: Side.Orange, seat: 1 }),
    );
    addPlayer(world, { name: "Ada", controlled: car });
    world.spawn(
        MatchTrait({ phase }),
        RefereeTrait({ countSide: Side.Orange, ballSide: Side.Orange }),
    );
    world.spawn(
        BallTrait,
        RallyTrait({
            phase:
                phase === MatchPhase.Playing
                    ? RallyPhase.Serving
                    : RallyPhase.Dead,
            server: isServer ? car : mate,
        }),
    );
    return readLocalMatch(world)?.setKey.state;
}

describe("the set key at the serve", () => {
    it("is ready for the server on the live serve, which its set may lift", () => {
        expect(atServe({ isServer: true })).toBe(SetKeyState.Ready);
    });

    it("is locked for every other car on the serve, which only the server plays", () => {
        expect(atServe({ isServer: false })).toBe(SetKeyState.Locked);
    });

    it("is locked for the server through the count, before GO!", () => {
        expect(atServe({ isServer: true, phase: MatchPhase.Countdown })).toBe(
            SetKeyState.Locked,
        );
    });
});

describe("the local player's own touch on the pips", () => {
    it("marks the touch that locked the player out", () => {
        world.spawn(TuningTrait({ ...tuningDefaults, touchesPerSide: 3 }));
        expect(lockedOut()?.pips).toMatchObject({ used: 1, ownAt: 0 });
    });

    it("marks nothing where touching twice is no fault", () => {
        world.spawn(
            TuningTrait({
                ...tuningDefaults,
                touchesPerSide: 3,
                doubleTouchFault: 0,
            }),
        );
        expect(lockedOut()?.pips?.ownAt).toBeUndefined();
    });
});

describe("the local player's opponents", () => {
    it("lists every car seated across the net, and no other", () => {
        const car = world.spawn(CarTrait, SideTrait({ side: Side.Orange }));
        world.spawn(CarTrait, SideTrait({ side: Side.Orange, seat: 1 }));
        const blues = [0, 1].map((seat) =>
            world.spawn(CarTrait, SideTrait({ side: Side.Blue, seat })),
        );
        world.spawn(CarTrait);
        addPlayer(world, { name: "Ada", controlled: car });
        world.spawn(
            MatchTrait({ phase: MatchPhase.Playing }),
            RefereeTrait({ countSide: Side.Orange, ballSide: Side.Orange }),
        );
        expect(readLocalMatch(world)?.opponents).toEqual(blues);
    });
});
