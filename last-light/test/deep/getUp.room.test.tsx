// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    dealDamage,
    OneShotClipTrait,
    readControlled,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import {
    downedClip,
    getUpClip,
    getUpSeconds,
    revive,
} from "../../src/deep/knockout";
import { Woodsmen } from "../../src/woodsman/Woodsmen";
import { game } from "../../src/game";

//  A knockout and a revive over a real room: the player's own page and a
//  second player's page draw the same fall, lie and get-up, each played once
//  and from the same second. test/deep/knockout.test.ts holds the rules.

/** Every woodsman, each spawned by the scene's own knockout respawn. */
function Keepers() {
    return <Woodsmen spawn={{ position: [0, 0.5, 0], facing: 0 }} />;
}

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** The page's copy of `character`'s full-body clip. */
function readClip(page: TestPage, character: Entity) {
    const copy = page.findPageEntity(character);
    if (!copy) throw new Error("The page holds no copy of the character.");
    return copy.get(OneShotClipTrait);
}

it("draws the knockout and the get-up once, in step, on the player's page and another's", async () => {
    room = await startTestRoom({ game, scene: Keepers });
    const testRoom = room;
    const [ada, bo] = await testRoom.joinPages([
        { name: "Ada" },
        { name: "Bo" },
    ]);
    if (!ada || !bo) throw new Error("A page did not join.");
    const [character] = readControlled(testRoom.world, ada.player);
    const [reviver] = readControlled(testRoom.world, bo.player);
    if (!character || !reviver) throw new Error("A page has no woodsman.");
    await testRoom.play(0.5);

    await testRoom.runAuthoritativeSystem((step) =>
        dealDamage(step, character, { amount: 1000 }),
    );
    await testRoom.play(1);
    const down = character.get(OneShotClipTrait);
    expect(down).toMatchObject({ name: downedClip, hold: true });
    for (const page of [ada, bo])
        expect(readClip(page, character)).toMatchObject({
            name: downedClip,
            plays: down?.plays,
            atSeconds: down?.atSeconds,
        });

    await testRoom.runAuthoritativeSystem((step) =>
        revive(step, character, reviver),
    );
    await testRoom.play(0.5);
    const up = character.get(OneShotClipTrait);
    expect(up).toMatchObject({
        name: getUpClip,
        plays: (down?.plays ?? 0) + 1,
    });
    for (const page of [ada, bo])
        expect(readClip(page, character)).toMatchObject({
            name: getUpClip,
            plays: up?.plays,
            atSeconds: up?.atSeconds,
        });

    //  Played through once: no page starts it again.
    await testRoom.play(getUpSeconds + 0.5);
    for (const page of [ada, bo])
        expect(readClip(page, character)).toMatchObject({
            plays: up?.plays,
            atSeconds: up?.atSeconds,
        });
}, 120_000);
