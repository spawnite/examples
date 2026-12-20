// @vitest-environment node
import { expect, vi } from "vitest";
import {
    CharacterSpawn,
    Entity,
    Landscape,
    type Position,
    RigidBodyType,
    sphere,
} from "@spawnite/engine";
import {
    trait,
    holdInput,
    requireAuthority,
    teleport,
    readLinearVelocity,
    stepSeconds,
} from "@spawnite/engine/core";
import { test } from "@spawnite/engine/testing";
import { RollMachine } from "../../src/behaviours/Roll";
import { Ball } from "../../src/entities/Ball";
import { ballPosition } from "../../src/scenes/Run";
import { game } from "../../src/game";
import { kicks } from "../../src/behaviours/kicks.plugin";
import { characters } from "@spawnite/engine/characters";
const { plugins: gamePlugins } = game;

//  The game's own plugins, which every world of these cases runs.
const it = test.extend("plugins", () => gamePlugins);

function shotFrom(position: Position) {
    return function Shot() {
        return (
            <Landscape map="meadow">
                <CharacterSpawn position={position} />
                <Ball position={ballPosition} />
            </Landscape>
        );
    };
}

it("keeps the ball resting on its spot until the character pushes it off", async ({
    scene,
}) => {
    const [x, , z] = ballPosition;
    const game = await scene(shotFrom([x, 0, z + 2]));
    const ball = game.world.queryFirst(RollMachine.trait);
    if (!ball) throw new Error("no ball with its roll");

    stepSeconds(game, 1);
    expect(ball.has(RollMachine.is.resting)).toBe(true);

    //  Forward on the stick is toward negative z at heading zero.
    holdInput(game, characters.inputs.move, { x: 0, y: 1 });
    stepSeconds(game, 2);
    expect(ball.has(RollMachine.is.pushed)).toBe(true);
}, 30_000);

it("kicks the ball forward on F within reach, as the player's page predicts it", async ({
    scene,
}) => {
    //  The prediction checks report on the console: a kick that started the
    //  character's cooldown outside a predicted system would be named.
    const errors = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    const [x, , z] = ballPosition;
    const game = await scene(shotFrom([x, 0, z + 1.2]));
    const ball = game.world.queryFirst(RollMachine.trait);
    if (!ball) throw new Error("no ball with its roll");
    stepSeconds(game, 1);
    expect(ball.has(RollMachine.is.resting)).toBe(true);

    holdInput(game, kicks.inputs.kick, true);
    stepSeconds(game, 0.1);
    holdInput(game, kicks.inputs.kick, false);
    //  Away from the character, which stands
    //  on the ball's positive z side.
    expect(readLinearVelocity(game.world, ball).z).toBeLessThan(-2);
    stepSeconds(game, 1);
    expect(ball.has(RollMachine.is.pushed)).toBe(true);
    expect(errors.mock.calls.flat().join(" ")).not.toContain(
        "Prediction check",
    );
    errors.mockRestore();
}, 30_000);

it("kicks straight ahead even when the ball is off to one side", async ({
    scene,
}) => {
    const game = await scene(shotFrom([2.5, 0, -4.5]));
    const ball = game.world.queryFirst(RollMachine.trait);
    if (!ball) throw new Error("The shot needs a ball.");
    stepSeconds(game, 0.5);
    holdInput(game, kicks.inputs.kick, true);
    stepSeconds(game, 0.1);
    const velocity = readLinearVelocity(game.world, ball);
    expect(velocity.x).toBeCloseTo(0, 1);
    expect(velocity.z).toBeLessThan(-2);
});

it("leaves a ball behind the character alone", async ({ scene }) => {
    const game = await scene(shotFrom([2, 0, -6.6]));
    holdInput(game, kicks.inputs.kick, true);
    stepSeconds(game, 0.5);
    expect(game.world.queryFirst(RollMachine.is.resting)).toBeDefined();
});

const PropTrait = trait();

it("cannot kick another moving prop", async ({ scene }) => {
    const game = await scene(() => (
        <Landscape map="meadow">
            <CharacterSpawn position={[2, 0, -4.3]} />
            <Entity
                position={ballPosition}
                traits={[PropTrait]}
                body={{ bodyType: RigidBodyType.Dynamic }}
                collider={{ shape: sphere({ radius: 0.5 }) }}
            />
        </Landscape>
    ));
    const prop = game.world.queryFirst(PropTrait);
    if (!prop) throw new Error("The scene needs a moving prop.");
    holdInput(game, kicks.inputs.kick, true);
    stepSeconds(game, 0.1);
    expect(readLinearVelocity(game.world, prop).z).toBeCloseTo(0, 1);
});

it("waits for the cooldown if the ball returns under a held kick", async ({
    scene,
}) => {
    const game = await scene(shotFrom([2, 0, -4.3]));
    const ball = game.world.queryFirst(RollMachine.trait);
    if (!ball) throw new Error("The shot needs a ball.");
    holdInput(game, kicks.inputs.kick, true);
    stepSeconds(game, 0.1);
    expect(readLinearVelocity(game.world, ball).z).toBeLessThan(-2);
    teleport(requireAuthority(game.world), ball, {
        position: { x: 2, y: 0.55, z: -5.5 },
        keepVelocity: false,
    });
    stepSeconds(game, 0.2);
    expect(readLinearVelocity(game.world, ball).z).toBeCloseTo(0, 1);
    stepSeconds(game, 0.3);
    expect(readLinearVelocity(game.world, ball).z).toBeLessThan(-2);
});
