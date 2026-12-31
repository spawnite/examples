// @vitest-environment node
import { readFlight, readGameSeconds, type World } from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import {
    findBall,
    holdBall,
    launchBall,
    readBallHold,
} from "../../../src/ball/ball";
import { game } from "../../../src/game";
import { RepOutcome, RepReason } from "../../../src/practice/activity";
import { DrillKind } from "../../../src/practice/drillKind";
import { Side } from "../../../src/rules/sides";
import { room } from "../../../src/room";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    findPracticeLanding,
    isPracticePoint,
    readScoringSide,
    type PracticeRep,
} from "../../../src/views/effects/freePlayPoint";

const point: PracticeRep = {
    drillId: DrillKind.FreePlay,
    outcome: RepOutcome.Clear,
    isTerminal: true,
    reason: RepReason.Landed,
};

describe("practice's point on the page", () => {
    it.each<[string, boolean, PracticeRep]>([
        ["a made point in free play", true, point],
        [
            "a landing on the player's own sand",
            true,
            { ...point, outcome: RepOutcome.Miss },
        ],
        [
            "a milestone, which ends no rep",
            false,
            { ...point, isTerminal: false },
        ],
        ["a pack's made shot", true, { ...point, drillId: DrillKind.Dig }],
        [
            "a timeout",
            false,
            { ...point, reason: RepReason.Timeout, outcome: RepOutcome.Miss },
        ],
        ["a lesson's result", false, { ...point, drillId: null }],
    ])("reads %s as a point: %s", (_, isPoint, rep) => {
        expect(isPracticePoint(rep)).toBe(isPoint);
    });

    it("scores a point for the side across the net from the half it came down in", () => {
        expect(readScoringSide(5)).toBe(Side.Orange);
        expect(readScoringSide(-5)).toBe(Side.Blue);
    });
});

function readLandedAt(world: World) {
    const ball = findBall(world);
    if (!ball) throw new Error("No ball.");
    return (
        readFlight(world, ball, { atSeconds: readGameSeconds(world) })
            ?.landedAtSeconds ?? null
    );
}

describe("where practice's point plays", () => {
    it.for([0, 10])(
        "finds a rounded landing %i ticks later until the next hold",
        (delayTicks, { createTestWorld }) => {
            const made = createTestWorld({ plugins: game.plugins, room });
            addPlayer(made.world, { name: "Ada" });
            //  Launch so this landing falls on a tick that rounds down.
            made.step(4);
            runAuthoritativeSystemForTest(made, (step) =>
                launchBall(step, {
                    position: {
                        x: -3,
                        y: tuningDefaults.ballRadius + 5.85,
                        z: 0,
                    },
                    velocity: { x: 6, y: 3, z: 0 },
                }),
            );
            let landedAt: number | null = null;
            for (let tick = 0; tick < 600 && landedAt === null; tick++) {
                made.step();
                landedAt = readLandedAt(made.world);
            }
            if (landedAt === null) throw new Error("The ball never landed.");
            const clearedAt = readGameSeconds(made.world);
            //  The flight records this tick just beyond its rounded clock time.
            expect(clearedAt).toBeLessThan(landedAt);
            expect(findPracticeLanding(made.world, clearedAt)).not.toBeNull();
            if (delayTicks) made.step(delayTicks);
            const ball = findBall(made.world);
            if (!ball) throw new Error("No ball.");
            const landingX = readFlight(made.world, ball, {
                atSeconds: landedAt,
            })?.position.x;
            const played = findPracticeLanding(made.world, clearedAt);
            expect(played?.x).toBeCloseTo(landingX ?? NaN, 6);
            expect(played?.x).toBeGreaterThan(0);
            //  A Clear from before this landing, heard late by a page that
            //  caught up past the next serve, belongs to an earlier ball.
            expect(findPracticeLanding(made.world, landedAt - 1)).toBeNull();
            //  A ball still lying from an earlier try, judged again as the
            //  player comes back from the menu, came down too long before.
            expect(findPracticeLanding(made.world, landedAt + 0.5)).toBeNull();
            //  A reset can replace the ball on the very tick of the landing.
            runAuthoritativeSystemForTest(made, (step) => {
                if (!delayTicks) expect(readGameSeconds(step)).toBe(clearedAt);
                holdBall(step, readBallHold(tuningDefaults));
            });
            expect(findPracticeLanding(made.world, clearedAt)).toBeNull();
        },
    );
});
