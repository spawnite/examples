// @vitest-environment node
import { expect, it, onTestFinished, vi } from "vitest";
import {
    CharacterSpawn,
    createGameWorld,
    defineGame,
    Landscape,
    mountHeadlessScene,
    stepSeconds,
} from "@spawnite/engine";
import {
    addOrSetTrait,
    findCharacter,
    holdInput,
    measureLength,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    addPlayer,
    joinPage,
    readWritableWorld,
    setUnixSeconds,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {} from "../../src/lantern/lantern";
import { keeperSpeeds } from "../../src/movement/speeds";
import { combatMarkSeconds, CombatMarkTrait } from "../../src/pvp/mark";
import { start } from "../deep/scene";
import { spawnTestLantern } from "../group/fixtures";

//  The hold is measured at a level-1 light's 12 m rim, so the light stays
//  12 m here: the hold at a rim is what it tests, not the light's size.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  The hold on the marked player's own page: the page predicts the stop at
//  the light's rim before the room's word comes back, as the room makes it
//  in `mark.test.ts`. The meadow is mounted as a room, and the player's
//  page joins it. The page's moves never reach the room here: `joinPage`
//  sends commands, not the player's held input.

function Scene() {
    return (
        <Landscape map="meadow">
            <CharacterSpawn position={[30, 0, 0]} />
        </Landscape>
    );
}

/** The meadow mounted on a new world of `role`, closed when the case
 *  ends. */
async function mount(role: WorldRole) {
    const world = createGameWorld(
        defineGame({
            name: game.name,
            start: game.start,
            plugins: game.plugins,
        }),
    );
    setWorldRole(readWritableWorld(world), role);
    const mounted = await mountHeadlessScene(Scene, world);
    onTestFinished(async () => {
        await mounted.unmount();
        mounted.world.destroy();
    });
    return mounted;
}

/** Metres on the ground from `character`'s feet to (40, 25). */
function readFromLantern(character: Entity | null) {
    const feet = character?.get(TransformTrait)?.position;
    if (!feet) throw new Error("The character has no place.");
    return measureLength(feet.x - 40, feet.z - 25);
}

/** Ada's page joined to a meadow room with a level-1 light, 12 m round
 *  (40, 25), Ada standing at (30, 0), marked or not. */
async function openPage(isMarked: boolean) {
    const room = await mount(WorldRole.Room);
    const writable = readWritableWorld(room.world);
    setUnixSeconds(writable, start);
    spawnTestLantern(writable, {
        position: [40, 0, 25],
        emptyAtSeconds: start + 86_400,
        planter: "cy",
    });
    const player = addPlayer(writable, { name: "ada" });
    const character = findCharacter(room.world, player);
    if (!character) throw new Error("Ada spawned no character.");
    teleport(requireAuthority(writable), character, {
        position: { x: 30, y: 0.5, z: 0 },
        keepVelocity: false,
    });
    if (isMarked)
        addOrSetTrait(requireAuthority(writable), player, CombatMarkTrait, {
            untilSeconds: readUnixSeconds(room.world) + combatMarkSeconds,
        });
    stepSeconds(room, 0.5);
    const page = await mount(WorldRole.Page);
    const joined = joinPage(room.world, readWritableWorld(page.world), {
        player,
    });
    joined.receive();
    const own = joined.player && findCharacter(page.world, joined.player);
    if (!own) throw new Error("Ada's page holds no character.");
    return { joined, own };
}

/** The nearest Ada's character on her page comes to the lantern over a
 *  walk toward it, which the page predicts alone. The walk lasts long
 *  enough at the keeper's jog to carry her 3 m past the light's 12 m rim,
 *  with a second to get up to speed, so a marked walk that stops short of
 *  the rim was held there. */
function walkToLantern({ joined, own }: Awaited<ReturnType<typeof openPage>>) {
    const across = 10;
    const along = 25;
    const length = Math.hypot(across, along);
    const seconds = (length - 12 + 3) / keeperSpeeds.jog + 1;
    holdInput(joined, characters.inputs.move, {
        x: across / length,
        y: -along / length,
    });
    let nearest = Infinity;
    for (let tick = 0; tick < seconds * readTickRate(joined.world); tick++) {
        joined.step();
        nearest = Math.min(nearest, readFromLantern(own));
    }
    return nearest;
}

it("stops a marked player's character at the light's rim on the player's own page", async () => {
    const page = await openPage(true);
    expect(walkToLantern(page)).toBeGreaterThanOrEqual(12);
    expect(readFromLantern(page.own)).toBeLessThan(12.5);
}, 60_000);

it("lets an unmarked player's character walk in on the player's own page", async () => {
    expect(walkToLantern(await openPage(false))).toBeLessThan(12);
}, 60_000);
