// @vitest-environment node
import { expect } from "vitest";
import {
    CharacterTrait,
    ControlledTrait,
    holdInput,
    readTickRate,
    stepSeconds,
    TransformTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { test } from "@spawnite/engine/testing";
import { Play } from "../../src/scenes/Play";
import { game } from "../../src/game";
const { plugins: gamePlugins } = game;

//  The game's own plugins, which the scene's world runs.
const it = test.extend("plugins", () => gamePlugins);

it("gives the player a character that walks and jumps", async ({ scene }) => {
    const game = await scene(Play);
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    stepSeconds(game, 1);
    expect(character.get(CharacterTrait)?.isGrounded).toBe(true);
    const start = character.get(TransformTrait)!.position.clone();

    holdInput(game, characters.inputs.move, { x: 0, y: 1 });
    stepSeconds(game, 1);
    holdInput(game, characters.inputs.move, { x: 0, y: 0 });
    const walked = character.get(TransformTrait)!.position;
    //  A second at the scene's jog of 3.5 m/s, under the engine's run of 5.
    expect(walked.distanceTo(start)).toBeGreaterThan(2.5);
    expect(walked.distanceTo(start)).toBeLessThanOrEqual(3.5);

    //  At twice the world's gravity: up the default 1.2 m and back down in
    //  about 0.7 s rather than 1 s.
    holdInput(game, characters.inputs.jump, true);
    let peak = start.y;
    let airSeconds = 0;
    const tickSeconds = 1 / readTickRate(game.world);
    do {
        stepSeconds(game, tickSeconds);
        airSeconds += tickSeconds;
        peak = Math.max(peak, character.get(TransformTrait)!.position.y);
    } while (!character.get(CharacterTrait)?.isGrounded && airSeconds < 2);
    //  The fixed steps sample the arc within a millimetre of its top, and
    //  it lands 0.70 s after it leaves at twice the world's gravity.
    expect(peak - start.y).toBeGreaterThan(1.1);
    expect(airSeconds).toBeGreaterThan(0.6);
    expect(airSeconds).toBeLessThan(0.8);
});
