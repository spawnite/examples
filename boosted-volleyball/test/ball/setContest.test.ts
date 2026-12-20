// @vitest-environment node
import type { Entity, World } from "@spawnite/engine/core";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { pickClaim, type CarContact } from "../../src/ball/hits";
import { SetTier, type SetCandidate } from "../../src/ball/set";
import { Side } from "../../src/rules/sides";

//  A set press against the touches of one tick, as a table: the press is a
//  claim at the interval's end, or at its own car's touch, which it wins
//  over, and the rest go in the contest's order.

const ada = 1 as unknown as Entity;
const bea = 2 as unknown as Entity;
//  Every row's fractions differ, so the contest never reads a car's pose.
const world = {} as World;

function touch(car: Entity, fraction: number, gap = -0.1): CarContact {
    return {
        car,
        fraction,
        gap,
        position: new Vector3(-5, 3, 0),
        fromLaunch: 1,
        fromLaunchSeconds: 0,
    } as CarContact;
}

function press(car: Entity, gap = 1): SetCandidate {
    return {
        car,
        tier: SetTier.Clean,
        gap,
        position: new Vector3(-5, 3, 0),
        velocity: new Vector3(),
        fraction: 1,
        side: Side.Orange,
        fromLaunch: 1,
        fromLaunchSeconds: 0,
    };
}

describe("a set press in a tick's contest", () => {
    it.each<
        [
            string,
            [Entity, number, number?][],
            [Entity, number?][],
            { car: Entity; isSet: boolean; fraction: number } | null,
        ]
    >([
        [
            "a press alone sets",
            [],
            [[ada]],
            { car: ada, isSet: true, fraction: 1 },
        ],
        [
            "a press wins over its own car's touch, at the touch's place",
            [[ada, 0.3]],
            [[ada]],
            { car: ada, isSet: true, fraction: 0.3 },
        ],
        [
            "a press with its car's touch beats a later touch by another car",
            [
                [ada, 0.3],
                [bea, 0.5],
            ],
            [[ada]],
            { car: ada, isSet: true, fraction: 0.3 },
        ],
        [
            "another car's earlier touch beats the press with its touch",
            [
                [ada, 0.3],
                [bea, 0.2],
            ],
            [[ada]],
            { car: bea, isSet: false, fraction: 0.2 },
        ],
        [
            "any touch in the tick beats a press alone, at the tick's end",
            [[bea, 0.9]],
            [[ada]],
            { car: bea, isSet: false, fraction: 0.9 },
        ],
        [
            "two presses at the end go to the smaller gap",
            [],
            [
                [ada, 2],
                [bea, 0.5],
            ],
            { car: bea, isSet: true, fraction: 1 },
        ],
        [
            "a press keeps its car's deeper touch's rank, not its own gap at the end",
            [
                [ada, 0.5, -0.15],
                [bea, 0.5, -0.04],
            ],
            [[ada, 0.1]],
            { car: ada, isSet: true, fraction: 0.5 },
        ],
        [
            "on one fraction, the deeper touch wins",
            [
                [ada, 0.5, -0.04],
                [bea, 0.5, -0.15],
            ],
            [],
            { car: bea, isSet: false, fraction: 0.5 },
        ],
        ["nothing claims nothing", [], [], null],
    ])("%s", (_name, touches, presses, winner) => {
        const best = pickClaim(
            world,
            touches.map(([car, fraction, gap]) => touch(car, fraction, gap)),
            presses.map(([car, gap]) => press(car, gap)),
        );
        expect(
            best && {
                car: best.car,
                isSet: "tier" in best,
                fraction: best.fraction,
            },
        ).toEqual(winner);
    });
});
