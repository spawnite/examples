// @vitest-environment node
import { expect, it, onTestFinished } from "vitest";
import {
    CharacterSpawn,
    createGameWorld,
    defineGame,
    Landscape,
    mountHeadlessScene,
    stepSeconds,
} from "@spawnite/engine";
import {
    CharacterTrait,
    findCharacter,
    sendPlayerInput,
    type Entity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { readSpreadRadians, readSpreadStance } from "@spawnite/engine/weapons";
import {
    addPlayer,
    readWritableWorld,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { weaponData, weaponIds } from "../../src/weapons/arms";

//  The crouch on C, as the room steps it with Last Light's own plugins:
//  the shooter's crouch reads off the cut capsule, and every gun's cone
//  closes to the design's 0.7 of the standing one.

function Scene() {
    return (
        <Landscape map="meadow">
            <CharacterSpawn position={[30, 0, 0]} />
        </Landscape>
    );
}

async function mountRoom() {
    const world = createGameWorld(
        defineGame({
            name: game.name,
            start: game.start,
            plugins: game.plugins,
        }),
    );
    setWorldRole(readWritableWorld(world), WorldRole.Room);
    const mounted = await mountHeadlessScene(Scene, world);
    onTestFinished(async () => {
        await mounted.unmount();
        mounted.world.destroy();
    });
    return mounted;
}

/** Each gun's hip cone around `character` as it stands now, in radians. */
function readCones(character: Entity) {
    const stance = readSpreadStance(character, { aimed: false });
    return weaponIds.map((id) =>
        readSpreadRadians(weaponData[id].spread, {
            bloom: null,
            nowSeconds: 0,
            stance,
        }),
    );
}

it("closes every gun's cone to 0.7 of the standing one while the player holds the crouch", async () => {
    const room = await mountRoom();
    const player = addPlayer(readWritableWorld(room.world), { name: "ada" });
    const character = findCharacter(room.world, player);
    if (!character) throw new Error("Ada spawned no character.");
    stepSeconds(room, 0.5);
    const standing = readCones(character);
    sendPlayerInput(character, characters.inputs.crouch, true);
    stepSeconds(room, 0.5);
    expect(character.get(CharacterTrait)?.isCrouched).toBe(true);
    const crouched = readCones(character);
    for (const [index, cone] of crouched.entries())
        expect(cone / standing[index]).toBeCloseTo(0.7, 6);
}, 60_000);
