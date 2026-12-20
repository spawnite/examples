// @vitest-environment node
import { expect } from "vitest";
import {
    applyImpulse,
    holdInput,
    readLinearVelocity,
    requireAuthority,
    stepSeconds,
    teleport,
    TransformTrait,
    WalletTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { MatchOutcome, MatchTrait } from "@spawnite/engine/matches";
import { addPlayer, test } from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { kicks } from "../src/behaviours/kicks.plugin";
import { RollMachine } from "../src/behaviours/Roll";
import { RingTrait } from "../src/entities/Ring";
import { game } from "../src/game";
import { ballPosition, Run } from "../src/scenes/Run";
import { balanceRoutes } from "./balanceRoutes";

const it = test.extend("plugins", () => game.plugins);

it("keeps the round open for an idle player", async ({ scene }) => {
    const run = await scene(Run);
    stepSeconds(run, balanceRoutes.idle.seconds);
    expect(run.world.queryFirst(MatchTrait)?.get(MatchTrait)).toMatchObject({
        outcome: MatchOutcome.None,
        score: 0,
    });
}, 30_000);

it("wins with three kicks from the spot, with the approach coin in the wallet", async ({
    createTestWorld,
    scene,
}) => {
    const { world } = createTestWorld({ plugins: game.plugins });
    const player = addPlayer(world, { name: "Ada" });
    const run = await scene(Run, world);
    const match = world.queryFirst(MatchTrait);
    holdInput(run, characters.inputs.move, { x: 0, y: 1 });
    stepSeconds(run, 1.48);
    holdInput(run, characters.inputs.move, { x: 0, y: 0 });
    expect(player.get(WalletTrait)?.coins).toBe(1);
    expect(match?.get(MatchTrait)?.score).toBe(0);

    //  A small push on the stick turns the robot toward each ring.
    for (const x of [0, 0.1, -0.1]) {
        holdInput(run, characters.inputs.move, { x, y: 0.1 });
        stepSeconds(run, 0.15);
        holdInput(run, characters.inputs.move, { x: 0, y: 0 });
        holdInput(run, kicks.inputs.kick, true);
        stepSeconds(run, 0.1);
        holdInput(run, kicks.inputs.kick, false);
        stepSeconds(run, 2);
    }
    expect(match?.get(MatchTrait)).toMatchObject({
        score: 3,
        outcome: MatchOutcome.Victory,
    });
    expect(player.get(WalletTrait)?.coins).toBe(1);
}, 30_000);

it("returns only the ball after a goal and never counts the same opening twice", async ({
    scene,
}) => {
    const run = await scene(Run);
    const { world } = run;
    const ball = world.queryFirst(RollMachine.trait);
    const ring = world.queryFirst(RingTrait);
    const centre = ring?.get(TransformTrait)?.position;
    if (!ball || !centre) throw new Error("The run needs a ball and a ring.");
    const authority = requireAuthority(world);
    const shoot = (offset: number) => {
        teleport(authority, ball, {
            position: { x: centre.x + offset, y: centre.y, z: centre.z + 0.5 },
            keepVelocity: false,
        });
        applyImpulse(authority, ball, new Vector3(0, 0, -3));
        stepSeconds(run, 0.25);
        return world.queryFirst(MatchTrait)?.get(MatchTrait)?.score;
    };
    expect(shoot(1.7)).toBe(0);
    expect(shoot(0)).toBe(1);
    expect(ring?.get(RingTrait)?.scored).toBe(true);
    expect(ball.has(RollMachine.is.resting)).toBe(true);
    expect(readLinearVelocity(world, ball).z).toBeCloseTo(0);
    expect(shoot(0)).toBe(1);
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
