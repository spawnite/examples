// @vitest-environment node
import { expect } from "vitest";
import {
    addTrait,
    CommandStatus,
    DownedTrait,
    findCommandResult,
    Refusal,
    removeTrait,
    requireAuthority,
    sendCommand,
    setTrait,
    type AnyCommandHandle,
    type Entity,
} from "@spawnite/engine/core";
import { building, findRemoveRefusal } from "@spawnite/engine/building";
import {
    addItem,
    inventory,
    InventoryTrait,
    openStorage,
    StorageTrait,
} from "@spawnite/engine/inventory";
import { it, pressInteract } from "@spawnite/engine/testing";
import { deep } from "../../src/deep/deep.plugin";
import { gathering } from "../../src/gathering/gathering.plugin";
import { DoorTrait } from "../../src/home/doors";
import { homes } from "../../src/home/home.plugin";
import { homePieces } from "../../src/home/kit";
import { readWallAnchor } from "../../src/home/layout";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import { benchCosts } from "../../src/gathering/resources";
import { addToPurse, readPurse } from "../../src/gathering/purse";
import { BenchItem } from "../../src/lantern/bench";
import { LanternTrait } from "../../src/lantern/lantern";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { night } from "../../src/night/night.plugin";
import { pvp } from "../../src/pvp/pvp.plugin";
import { pvpZones } from "../../src/pvp/pvpZones.plugin";
import { arms } from "../../src/weapons/arms.plugin";
import { RoundKind, WeaponId } from "../../src/weapons/arms";
import {
    at,
    baseLevel,
    makeSite,
    mustPlace,
    site,
    start,
    type Site,
} from "../home/site";

//  A knocked-out player does nothing but wait, give up or be revived, as
//  the design page's Deep's rules say: every command the player's
//  character would act through is refused `downed` while it lies, one
//  queued before the knockout included, and taken again once it stands.

/** Lays Ada's character down, as a knockout does. */
function knockOut(made: Site) {
    addTrait(requireAuthority(made.world), made.character, DownedTrait);
}

/** Gets Ada's character up where it lies, as a revive does. */
function standUp(made: Site) {
    removeTrait(requireAuthority(made.world), made.character, DownedTrait);
}

/** Ada's bag's stacks, copied. */
function readBag(made: Site) {
    return (made.character.get(InventoryTrait)?.stacks ?? []).map((stack) =>
        stack ? { ...stack } : null,
    );
}

it("refuses a chest's transfer while the keeper lies, one queued before the knockout too, and takes it once she stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    made.step();
    expect(
        openStorage(requireAuthority(made.world), made.character, chest),
    ).toBe(true);
    const woodSlot = readBag(made).findIndex(
        (stack) => stack?.item === Material.Wood,
    );
    const store = () =>
        sendCommand(
            made.world,
            inventory.commands.transfer,
            {
                holder: made.character,
                slot: woodSlot,
                target: chest,
                targetSlot: -1,
                count: 0,
            },
            { entity: made.character },
        );
    //  Sent while she stands, read once she lies.
    const queued = store();
    knockOut(made);
    made.step();
    expect(await queued).toMatchObject({ reason: Refusal.Downed });
    expect(chest.get(StorageTrait)?.stacks.some(Boolean)).toBe(false);

    standUp(made);
    const stored = store();
    made.step();
    expect((await stored).status).toBe(CommandStatus.Accepted);
    expect(chest.get(StorageTrait)?.stacks[0]).toMatchObject({
        item: Material.Wood,
    });
});

it("refuses the bench's craft while the player lies, and crafts once she stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    addItem(requireAuthority(made.world), made.character, {
        item: Material.Wood,
        count: benchCosts[BenchItem.Bandage][Material.Wood],
    });
    const before = readBag(made);
    knockOut(made);
    const refused = sendCommand(made.world, lanterns.commands.craft, {
        item: BenchItem.Bandage,
        count: 1,
    });
    made.step();
    expect(await refused).toMatchObject({ reason: Refusal.Downed });
    expect(readBag(made)).toEqual(before);

    standUp(made);
    const crafted = sendCommand(made.world, lanterns.commands.craft, {
        item: BenchItem.Bandage,
        count: 1,
    });
    made.step();
    expect((await crafted).status).toBe(CommandStatus.Accepted);
});

it("refuses the lantern's feed while the player lies, and feeds once she stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const writer = requireAuthority(made.world);
    addToPurse(writer, made.player, 2);
    setTrait(writer, made.lantern, LanternTrait, {
        emptyAtSeconds: start + 60,
    });
    knockOut(made);
    const feed = () =>
        sendCommand(made.world, lanterns.commands.feed, {
            lantern: made.lantern,
            embers: 2,
        });
    const refused = feed();
    made.step();
    expect(await refused).toMatchObject({ reason: Refusal.Downed });
    expect(readPurse(made.player)).toBe(2);

    standUp(made);
    const fed = feed();
    made.step();
    expect((await fed).status).toBe(CommandStatus.Accepted);
    expect(readPurse(made.player)).toBe(0);
});

it("refuses a placement, a removal and a planting while the player lies, and places once she stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    knockOut(made);
    const place = () =>
        sendCommand(made.world, building.commands.place, {
            piece: homePieces[HomePiece.Chest].name,
            x: 77,
            y: baseLevel,
            z: 72,
            quarterTurns: 0,
            variant: Facing.Wood,
        });
    const placed = place();
    const removed = sendCommand(made.world, building.commands.remove, {
        piece: chest,
        store: false,
    });
    const planted = sendCommand(made.world, lanterns.commands.plant, {
        x: site.x + 40,
        z: site.z + 40,
    });
    made.step();
    //  The building kit refuses a downed player first, with the engine's
    //  own reason.
    expect(await placed).toMatchObject({
        status: CommandStatus.Refused,
        reason: Refusal.Downed,
    });
    expect(await removed).toMatchObject({ reason: Refusal.Downed });
    //  The hammer's own read answers the same, with no detail of the
    //  game's, so the home tool shows its line for `downed`.
    expect(findRemoveRefusal(made.world, made.player, chest, false)).toEqual({
        refusal: Refusal.Downed,
    });
    expect(chest.isAlive()).toBe(true);
    expect(await planted).toMatchObject({ reason: Refusal.Downed });

    standUp(made);
    const standing = place();
    made.step();
    expect((await standing).status).toBe(CommandStatus.Accepted);
});

it("refuses a gun's load and reload while the player lies", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    knockOut(made);
    const asks = [
        sendCommand(made.world, arms.commands.load, {
            gun: WeaponId.Revolver,
            count: 1,
            id: 1,
            kind: RoundKind.Plain,
        }),
        sendCommand(made.world, arms.commands.reload, {
            gun: WeaponId.Revolver,
            loaded: 0,
            rounds: 1,
        }),
    ];
    made.step();
    for (const asked of asks)
        expect(await asked).toMatchObject({ reason: Refusal.Downed });
});

it("refuses a door's press `downed` while the player lies, and opens it once she stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const north = readWallAnchor(2, true, 72, 75, baseLevel);
    const door: Entity = await mustPlace(made, HomePiece.Door, north.cell, {
        quarterTurns: north.quarterTurns,
    });
    made.step(3);
    knockOut(made);
    const pressed = pressInteract(made.world, made.character, door, {
        clicked: true,
    });
    made.step();
    //  The engine's Interact refuses a downed presser, so no press reaches
    //  the door's rule.
    expect(findCommandResult(made.world, made.player, pressed)).toMatchObject({
        status: CommandStatus.Refused,
        reason: Refusal.Downed,
    });
    expect(door.get(DoorTrait)?.isOpen).toBe(false);

    standUp(made);
    pressInteract(made.world, made.character, door, { clicked: true });
    made.step();
    expect(door.get(DoorTrait)?.isOpen).toBe(true);
});

/** The commands a knocked-out player still sends, each with its reason:
 *  every other command of the game's own plugins is refused `downed`. */
const stillSent: ReadonlyMap<AnyCommandHandle, string> = new Map<
    AnyCommandHandle,
    string
>([[deep.commands.giveUp, "the knockout's own way out"]]);

it("declares `downed` among the refusals of every command a knocked-out player cannot send", () => {
    const handles: AnyCommandHandle[] = [
        deep,
        gathering,
        homes,
        lanterns,
        night,
        pvp,
        pvpZones,
        arms,
    ].flatMap((plugin) =>
        Object.values(
            (plugin as { commands?: Record<string, AnyCommandHandle> })
                .commands ?? {},
        ),
    );
    const missing = handles
        .filter((handle) => !handle.creator && !stillSent.has(handle))
        .filter((handle) => !handle.refusals.includes(Refusal.Downed))
        .map((handle) => handle.name);
    expect(missing).toEqual([]);
});
