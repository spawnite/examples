// @vitest-environment node
import { expect } from "vitest";
import {
    CharacterControllerTrait,
    CharacterTrait,
    ControlledTrait,
    holdInput,
    readSceneGravity,
    readTickRate,
    stepSeconds,
    TransformTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { test } from "@spawnite/engine/testing";
import { gravityScale, Play, topSpeed } from "../../src/scenes/Play";
import { game } from "../../src/game";
const { plugins: gamePlugins } = game;

//  The game's own plugins, which the scene's world runs.
const it = test.extend("plugins", () => gamePlugins);

//  The grid's edge, 4 m out, stops the character a capsule's radius short of
//  it, so the walk keeps to 3 m, towards the middle, whatever the scene's
//  jog and wherever it starts the character.
const walkMetres = 3;

it("gives the player a character that walks and jumps", async ({ scene }) => {
    const game = await scene(Play);
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    stepSeconds(game, 1);
    expect(character.get(CharacterTrait)?.isGrounded).toBe(true);
    const start = character.get(TransformTrait)!.position.clone();
    //  Forward on the stick is toward negative z at heading zero.
    const towardMiddle = { x: 0, y: start.z < 0 ? -1 : 1 };
    const walked = () =>
        character.get(TransformTrait)!.position.distanceTo(start);

    //  The jog is measured from the tick the step stops growing, once the
    //  character is at full speed, to the end of the walk.
    expect(topSpeed).toBeGreaterThan(0);
    const tickSeconds = 1 / readTickRate(game.world);
    let walkSeconds = 0;
    let lastStep = 0;
    let fullSpeedMetres = 0;
    let fullSpeedSeconds = 0;
    holdInput(game, characters.inputs.move, towardMiddle);
    while (walked() < walkMetres && walkSeconds < 10) {
        const before = walked();
        stepSeconds(game, tickSeconds);
        walkSeconds += tickSeconds;
        const step = walked() - before;
        if (fullSpeedSeconds === 0 && step > 0 && step - lastStep < 1e-4) {
            fullSpeedMetres = walked();
            fullSpeedSeconds = walkSeconds;
        }
        lastStep = step;
    }
    holdInput(game, characters.inputs.move, { x: 0, y: 0 });
    expect(walked()).toBeGreaterThanOrEqual(walkMetres);
    expect(fullSpeedSeconds).toBeGreaterThan(0);
    expect(fullSpeedSeconds).toBeLessThan(walkSeconds);
    const jog = (walked() - fullSpeedMetres) / (walkSeconds - fullSpeedSeconds);
    expect(jog / topSpeed).toBeCloseTo(1, 2);

    //  Up to the character's jump height and back down, under the scene's
    //  gravity on the character.
    const { jumpHeight } = character.get(CharacterControllerTrait)!;
    expect(jumpHeight).toBeGreaterThan(0);
    const gravity = -readSceneGravity(game.world).y * gravityScale;
    const jumpSeconds = 2 * Math.sqrt((2 * jumpHeight) / gravity);
    holdInput(game, characters.inputs.jump, true);
    let peak = start.y;
    let airSeconds = 0;
    do {
        stepSeconds(game, tickSeconds);
        airSeconds += tickSeconds;
        peak = Math.max(peak, character.get(TransformTrait)!.position.y);
    } while (
        !character.get(CharacterTrait)?.isGrounded &&
        airSeconds < jumpSeconds + 1
    );
    //  The fixed steps sample the arc within a millimetre of its top.
    expect(peak - start.y).toBeCloseTo(jumpHeight, 1);
    expect(airSeconds).toBeGreaterThan(jumpSeconds - 0.1);
    expect(airSeconds).toBeLessThan(jumpSeconds + 0.1);
});
