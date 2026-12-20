// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    CommandStatus,
    readControlled,
    readLocalCharacter,
    sendCommand,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import { GunRefusal, RoundKind, WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import {
    advanceReload,
    createHand,
    settleHand,
    startReload,
    undoLoad,
} from "../../src/weapons/hand";
import { readLoaded } from "../../src/weapons/rules";

//  The page's hand reloads on its own clock and sends each round for the
//  room to take, and a refused round comes back out. Where the room holds
//  more rounds than the page counts, as after shots the room never spent,
//  each round the page loads is refused as the magazine full. The hand
//  runs here as the trigger runs it each frame, against a real room.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

const gun = WeaponId.Revolver;

it("ends a reload whose rounds the room refuses, and takes the room's count back", async () => {
    room = await startTestRoom({ game });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada's page has no keeper.");
    //  Past a whole reload since the start revolver came into the bag.
    await opened.play(3);
    expect(readLoaded(keeper, gun)).toBe(6);
    const local = readLocalCharacter(ada.world);
    if (!local) throw new Error("Ada's page has no keeper.");

    //  The page counted all six fired, which the room never spent, and
    //  reloads.
    const hand = createHand(gun);
    const settle = { settledAt: 0 };
    let now = 0;
    let id = 0;
    let inFlight = 0;
    expect(startReload(hand, now, Infinity)).toBe(true);
    //  Ten seconds of the page's frames, four times the revolver's whole
    //  reload.
    for (let frame = 0; frame < 100; frame++) {
        now += 0.1;
        const entered = advanceReload(hand, now, Infinity);
        if (entered > 0) {
            //  The reload the round was loaded for, as the trigger reads
            //  it while it sends the load.
            const { reload: loadedFor, magazine } = hand;
            inFlight++;
            const result = await opened.playUntil(
                sendCommand(ada.world, arms.commands.load, {
                    gun,
                    count: entered,
                    id: ++id,
                    kind: RoundKind.Plain,
                }),
            );
            inFlight--;
            if (result.status === CommandStatus.Refused)
                undoLoad(hand, {
                    count: entered,
                    displaced: 0,
                    magazine,
                    reload: loadedFor,
                    isEarly: result.reason === GunRefusal.StillLoading,
                });
        }
        settleHand(hand, settle, {
            counted: readLoaded(local, gun),
            isInFlight: inFlight > 0 || hand.reload !== null,
            now,
        });
    }
    expect(hand.reload).toBeNull();
    expect(hand.loaded).toBe(6);
}, 60_000);
