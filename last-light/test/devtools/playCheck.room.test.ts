// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    findCharacter,
    readControlled,
    readInput,
    readPlayerId,
    readPlayers,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import {
    aimKeeperBot,
    dismissKeeperBot,
    KeeperBotTrait,
    standKeeperBot,
} from "../../src/devtools/keeperBot";
import { arms } from "../../src/weapons/arms.plugin";

//  The keeper bot in a room: the room writes its aim as the bot's input,
//  and a second page raises its gun from it. The test room's pages join as
//  bots, which a creator command refuses, so the room's rule is called
//  here and the command's path is `playCheck.test.ts`'s.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** The keeper bot `by` stood, read on the room. */
function findBot(testRoom: TestRoom, by: string) {
    return readPlayers(testRoom.world).find(
        (player) => player.get(KeeperBotTrait)?.by === by,
    );
}

it("aims the keeper bot through its input on the room, which a second page sees, and dismisses it", async () => {
    room = await startTestRoom({ game });
    const testRoom = room;
    const ada = await testRoom.joinPage({ name: "Ada" });
    const bea = await testRoom.joinPage({ name: "Bea" });
    const [keeper] = readControlled(testRoom.world, ada.player);
    if (!keeper) throw new Error("Ada's page has no keeper.");
    const by = readPlayerId(ada.player);

    await testRoom.runAuthoritativeSystem((step) => {
        standKeeperBot(step, keeper, by);
    });
    await testRoom.play(0.5);
    await testRoom.runAuthoritativeSystem((step) => {
        aimKeeperBot(step, by, true);
    });
    await testRoom.play(0.5);

    const bot = findBot(testRoom, by);
    const character = bot && findCharacter(testRoom.world, bot);
    if (!character) throw new Error("The room stood no keeper bot.");
    expect(readInput(character, arms.inputs.aiming)).toBe(true);
    //  The aim is seen by all, so Bea's page raises the bot's gun too.
    const seen = bea.findPageEntity(character);
    if (!seen) throw new Error("Bea's page holds no keeper bot.");
    expect(readInput(seen, arms.inputs.aiming)).toBe(true);

    await testRoom.runAuthoritativeSystem((step) => {
        dismissKeeperBot(step, by);
    });
    await testRoom.play(0.5);
    expect(findBot(testRoom, by)).toBeUndefined();
}, 90_000);
