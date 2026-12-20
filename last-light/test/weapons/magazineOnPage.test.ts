// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    CommandStatus,
    readControlled,
    readLocalCharacter,
    sendCommand,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, inventory } from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { RoundKind, WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { MagazineTrait } from "../../src/weapons/rules";

//  The kind of round a gun's magazine holds, and the kind its last shot
//  spent, reach the owner's page and no other, through a real load and
//  real shots. Each change rides the acknowledgement's owned traits, and
//  a page that drops and joins again takes the record whole. The magazine
//  is no predicted trait, so the prediction's periodic check never
//  carries it.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

const gun = WeaponId.Rifle;

/** What `page` holds of `keeper`'s record of the rifle: the kind its
 *  magazine holds and its last shot's kind. */
function readHeld(page: TestPage, keeper: Entity) {
    const held = page.findPageEntity(keeper)?.get(MagazineTrait);
    return held && { kind: held.kind[gun], shot: held.shotKind[gun] };
}

it("carries a gun's round kind and its last shot's kind to the owner's page alone, through a load, a shot and a rejoin", async () => {
    room = await startTestRoom({ game });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const bea = await opened.joinPage({ name: "Bea" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada's page has no keeper.");
    await opened.runAuthoritativeSystem((step) => {
        addItem(step, keeper, { item: gun, count: 1 });
        addItem(step, keeper, { item: "rifle-charcoal-rounds", count: 3 });
    });
    //  The rifle lands on 2, beside the start revolver on 1.
    const local = readLocalCharacter(ada.world);
    if (!local) throw new Error("Ada's page has no keeper.");
    const selected = await opened.playUntil(
        sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: 1 },
            { entity: local },
        ),
    );
    expect(selected.status).toBe(CommandStatus.Accepted);
    //  A whole clip's time after the rifle came into the bag, loaded
    //  with plain rounds, a load of charcoal rounds empties it first.
    await opened.play(3);
    await opened.runAuthoritativeSystem((step) => {
        writeCommand(step, ada.player, {
            command: arms.commands.load,
            payload: { gun, count: 3, id: 1, kind: RoundKind.Charcoal },
        });
    });
    await opened.playUntil(
        () => readHeld(ada, keeper)?.kind === RoundKind.Charcoal,
    );

    const feet = keeper.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's keeper stands nowhere.");
    ada.sendShot({
        weapon: gun,
        origin: [feet.x, feet.y + 1.4, feet.z],
        direction: [0, 0, -1],
    });
    await opened.playUntil(
        () => readHeld(ada, keeper)?.shot === RoundKind.Charcoal,
    );
    //  Bea's page holds Ada's keeper, never her magazine.
    expect(bea.findPageEntity(keeper)).not.toBeNull();
    expect(bea.findPageEntity(keeper)?.has(MagazineTrait)).toBe(false);

    //  A page that drops misses a load the room takes meanwhile, back
    //  to plain rounds, and takes the record whole as it joins again.
    await ada.drop();
    //  Past the bolt's 1.3 s and a whole clip's 2.25 s, since a load
    //  of another kind fills an emptied magazine.
    await opened.play(4);
    await opened.runAuthoritativeSystem((step) => {
        writeCommand(step, ada.player, {
            command: arms.commands.load,
            payload: { gun, count: 1, id: 2, kind: RoundKind.Plain },
        });
    });
    await opened.playUntil(
        () => keeper.get(MagazineTrait)?.kind[gun] === RoundKind.Plain,
    );
    expect(readHeld(ada, keeper)?.kind).toBe(RoundKind.Charcoal);
    await ada.rejoin();
    await opened.playUntil(
        () => readHeld(ada, keeper)?.kind === RoundKind.Plain,
    );
    expect(readHeld(ada, keeper)).toEqual({
        kind: RoundKind.Plain,
        shot: RoundKind.Charcoal,
    });
}, 30_000);
