// @vitest-environment node
import { Vector3 } from "three";
import { expect } from "vitest";
import { CharacterSpawn, Landscape } from "@spawnite/engine";
import {
    defaultAloneTickRate,
    ControlledTrait,
    stepSeconds,
    teleportActor,
    TransformTrait,
    createTransform,
    requireAuthority,
} from "@spawnite/engine/core";
import { setTraitForTest, test } from "@spawnite/engine/testing";
import { Platform } from "../../src/entities/Platform";
import { game } from "../../src/game";
const { plugins: gamePlugins } = game;

//  The game's own plugins, which every world of these cases runs.
const it = test.extend("plugins", () => gamePlugins);

it("holds the character on its top when the character comes down on it", async ({
    scene,
}) => {
    const game = await scene(() => (
        <Landscape map="meadow">
            <CharacterSpawn position={[-3, 0, 0]} />
            <Platform position={[0, 1, 0]} size={[2, 2, 2]} />
        </Landscape>
    ));
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    //  The character's capsule is made on its first step; then it drops
    //  from over the platform.
    stepSeconds(game, 1 / defaultAloneTickRate);
    setTraitForTest(
        character,
        TransformTrait,
        createTransform({ position: new Vector3(0, 4, 0) }),
    );
    teleportActor(requireAuthority(game.world), character);

    stepSeconds(game, 2);

    expect(character.get(TransformTrait)?.position.y).toBeCloseTo(2, 1);
}, 30_000);
