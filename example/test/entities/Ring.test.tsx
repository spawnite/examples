// @vitest-environment node
import { expect } from "vitest";
import { Landscape, type Position } from "@spawnite/engine";
import {
    applyImpulse,
    readLinearVelocity,
    requireAuthority,
    stepSeconds,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
import { Match, MatchTrait } from "@spawnite/engine/matches";
import { test } from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { RollMachine } from "../../src/behaviours/Roll";
import { Ball } from "../../src/entities/Ball";
import { Ring, ringRadius, RingTrait } from "../../src/entities/Ring";
import { game } from "../../src/game";

const it = test.extend("plugins", () => game.plugins);

//  A ring on its own and close to the ball's spot, so a miss meets no other
//  opening, and crosses the ring's plane before the ball is sent back.
const spot: Position = [0, 0.55, 0];
const [ringX, ringY, ringZ] = [0, 1.1, -3];

function OneRing() {
    return (
        <Landscape map="meadow">
            <Match scoreToWin={2}>
                <Ball position={spot} />
                <Ring position={[ringX, ringY, ringZ]} />
            </Match>
        </Landscape>
    );
}

it("counts a ball through its opening once and returns it, and none beside or over it", async ({
    scene,
}) => {
    const mounted = await scene(OneRing);
    const { world } = mounted;
    const ball = world.queryFirst(RollMachine.trait);
    const ring = world.queryFirst(RingTrait);
    if (!ball || !ring) throw new Error("The scene needs a ball and a ring.");
    const authority = requireAuthority(world);
    const shoot = (right: number, up: number) => {
        teleport(authority, ball, {
            position: { x: ringX + right, y: ringY + up, z: ringZ + 0.5 },
            keepVelocity: false,
        });
        applyImpulse(authority, ball, new Vector3(0, 0, -3));
        stepSeconds(mounted, 0.25);
        return {
            score: world.queryFirst(MatchTrait)?.get(MatchTrait)?.score,
            hasCrossed: (ball.get(TransformTrait)?.position.z ?? ringZ) < ringZ,
        };
    };

    const past = ringRadius + 0.2;
    for (const [right, up] of [
        [past, 0],
        [-past, 0],
        [0, past],
    ])
        expect(shoot(right, up)).toEqual({ score: 0, hasCrossed: true });
    expect(ring.get(RingTrait)?.scored).toBe(false);

    //  A goal sends the ball back to its spot.
    expect(shoot(0, 0)).toEqual({ score: 1, hasCrossed: false });
    expect(ring.get(RingTrait)?.scored).toBe(true);
    expect(ball.has(RollMachine.is.resting)).toBe(true);
    expect(readLinearVelocity(world, ball).z).toBeCloseTo(0);

    expect(shoot(0, 0)).toEqual({ score: 1, hasCrossed: true });
}, 30_000);
