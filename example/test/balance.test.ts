// @vitest-environment node
import { expect } from "vitest";
import {
    ControlledTrait,
    defaultAloneTickRate,
    holdInput,
    requireAuthority,
    stepSeconds,
    teleport,
    TransformTrait,
    WalletTrait,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { MatchOutcome, MatchTrait } from "@spawnite/engine/matches";
import { addPlayer, test } from "@spawnite/engine/testing";
import { MathUtils, Vector2, Vector3 } from "three";
import { kicks } from "../src/behaviours/kicks.plugin";
import { RollMachine } from "../src/behaviours/Roll";
import { RingTrait } from "../src/entities/Ring";
import { game } from "../src/game";
import { ballPosition, coinPositions, Run } from "../src/scenes/Run";
import { balanceRoutes } from "./balanceRoutes";

const it = test.extend("plugins", () => game.plugins);

/** The ball's spot on the ground, which every goal returns it to. */
const ballSpot = new Vector2(ballPosition[0], ballPosition[2]);
/** Metres behind the ball's centre that the player kicks from: inside the
 *  kick's reach, and clear of the ball. */
const kickDistance = 1.2;
/** Metres from the ball's centre at which a walk past would touch it. */
const touchDistance = 1.1;

/** Walks the character to `target` as a player steers it, around the ball
 *  and whatever its speed, for 10 s at most. */
function walkTo(run: HeadlessGame, target: Vector2) {
    const character = run.world.queryFirst(ControlledTrait);
    for (let tick = 0; tick < 10 * defaultAloneTickRate; tick++) {
        const position = character?.get(TransformTrait)?.position;
        if (!position) throw new Error("The run needs a character.");
        const feet = new Vector2(position.x, position.z);
        const way = target.clone().sub(feet);
        const distance = way.length();
        if (distance < 0.1) break;
        //  From the ball to where the way passes nearest to it.
        const share = ballSpot.clone().sub(feet).dot(way) / way.lengthSq();
        const aside = feet
            .clone()
            .addScaledVector(way, MathUtils.clamp(share, 0, 1))
            .sub(ballSpot);
        if (aside.length() < touchDistance) {
            if (aside.length() < 0.01) aside.set(-way.y, way.x);
            aside.setLength(touchDistance + 0.3);
            way.copy(ballSpot).add(aside).sub(feet);
        }
        //  The last half metre at a slower and slower walk, to stop on it.
        way.setLength(Math.min(1, 2 * distance));
        //  Forward on the stick is toward negative z at heading zero.
        holdInput(run, characters.inputs.move, { x: way.x, y: -way.y });
        stepSeconds(run, 1 / defaultAloneTickRate);
    }
    holdInput(run, characters.inputs.move, { x: 0, y: 0 });
}

/** Turns the character to face along `way`, a unit vector, with a small
 *  push on the stick, for 1 s at most. */
function turnTo(run: HeadlessGame, way: Vector2) {
    const character = run.world.queryFirst(ControlledTrait);
    for (let tick = 0; tick < defaultAloneTickRate; tick++) {
        const rotation = character?.get(TransformTrait)?.rotation;
        if (!rotation) throw new Error("The run needs a character.");
        const facing = new Vector3(0, 0, -1).applyQuaternion(rotation);
        //  Within two degrees.
        if (facing.x * way.x + facing.z * way.y > 0.9994) break;
        holdInput(run, characters.inputs.move, {
            x: 0.14 * way.x,
            y: -0.14 * way.y,
        });
        stepSeconds(run, 1 / defaultAloneTickRate);
    }
    holdInput(run, characters.inputs.move, { x: 0, y: 0 });
}

it("keeps the round open for an idle player", async ({ scene }) => {
    const run = await scene(Run);
    stepSeconds(run, balanceRoutes.idle.seconds);
    expect(run.world.queryFirst(MatchTrait)?.get(MatchTrait)).toMatchObject({
        outcome: MatchOutcome.None,
        score: 0,
    });
}, 30_000);

it("wins with one kick at each ring, with the approach coin in the wallet", async ({
    createTestWorld,
    scene,
}) => {
    const { world } = createTestWorld({ plugins: game.plugins });
    const player = addPlayer(world, { name: "Ada" });
    const run = await scene(Run, world);
    const match = world.queryFirst(MatchTrait);
    const rings = [...world.query(RingTrait)].flatMap(
        (ring) => ring.get(TransformTrait)?.position ?? [],
    );
    expect(rings.length).toBeGreaterThan(0);
    const [coinX, , coinZ] = coinPositions[0];
    walkTo(run, new Vector2(coinX, coinZ));
    expect(player.get(WalletTrait)?.coins).toBe(1);
    expect(match?.get(MatchTrait)?.score).toBe(0);

    for (const [index, { x, z }] of rings.entries()) {
        //  From behind the ball, wherever the ring stands. The ball comes
        //  back to its spot after each goal.
        const shot = new Vector2(x, z).sub(ballSpot).normalize();
        walkTo(run, ballSpot.clone().addScaledVector(shot, -kickDistance));
        turnTo(run, shot);
        holdInput(run, kicks.inputs.kick, true);
        stepSeconds(run, 0.1);
        holdInput(run, kicks.inputs.kick, false);
        stepSeconds(run, 2);
        expect(
            match?.get(MatchTrait)?.score,
            `The kick at the ring at x ${x}, z ${z} missed it.`,
        ).toBe(index + 1);
    }
    expect(match?.get(MatchTrait)?.outcome).toBe(MatchOutcome.Victory);
    expect(player.get(WalletTrait)?.coins).toBe(1);
}, 30_000);

it("returns a wide shot across the goal line without scoring", async ({
    scene,
}) => {
    const run = await scene(Run);
    const { world } = run;
    const ball = world.queryFirst(RollMachine.trait);
    if (!ball) throw new Error("The run needs a ball.");
    const [x, y, z] = ballPosition;
    teleport(requireAuthority(world), ball, {
        position: { x, y: y + 0.5, z: z - 7 },
    });
    stepSeconds(run, 0.5);
    expect(ball.get(TransformTrait)?.position.z).toBeCloseTo(z, 1);
    expect(world.queryFirst(MatchTrait)?.get(MatchTrait)?.score).toBe(0);
}, 30_000);
