// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    CommandStatus,
    dealDamage,
    HealthTrait,
    InteractTrait,
    readPlayerId,
    readUnixSeconds,
    requireAuthority,
    sendCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    spawnBareCharacter,
    pressInteract,
    readHeldEvents,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { OpenRefusal, OpenRefusedEvent } from "../../src/inventory/openRefused";
import { DoorTrait, doorPrompts } from "../../src/home/doors";
import {
    building,
    BuildRefusal,
    demolishPiece,
    PieceTrait,
} from "@spawnite/engine/building";
import {
    addItem,
    countItem,
    inventory,
    InventoryRefusal,
    InventoryTrait,
    openStorage,
    StorageSessionTrait,
    StorageTrait,
} from "@spawnite/engine/inventory";
import { it } from "@spawnite/engine/testing";
import {} from "../../src/lantern/lantern";
import { readWallAnchor } from "../../src/home/layout";
import { hammerItem } from "../../src/home/materials";
import { combatMarkSeconds, CombatMarkTrait } from "../../src/pvp/mark";
import { Material as GatherMaterial } from "../../src/gathering/resources";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import {
    blockCell,
    makeSite,
    mustPlace,
    type Site,
    at,
    baseLevel,
    groundY,
} from "./site";
import { setTestGroup } from "../group/fixtures";

//  What a home does once it stands: a piece no hit wears down, and what
//  falls when the piece under it goes.

/** A one-room home on the site: a floor, a wall on its west edge, a roof
 *  on the wall and a torch on the roof. */
async function buildRoom(made: Site) {
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const roof = await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const torch = await mustPlace(made, HomePiece.Torch, at(77, 6, 75));
    return { floor, wall, roof, torch };
}

const isStanding = (piece: Entity) =>
    piece.isAlive() && piece.get(PieceTrait) !== undefined;

it("stands a piece with no health, so no hit wears it down and it stands", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const wood = await mustPlace(made, HomePiece.Wall, at(76, 0, 74));
    const blackwood = await mustPlace(made, HomePiece.Wall, at(78, 0, 74), {
        facing: Facing.Blackwood,
    });
    for (const wall of [wood, blackwood]) {
        expect(wall.has(HealthTrait)).toBe(false);
        dealDamage(requireAuthority(made.world), wall, { amount: 1_000 });
    }
    made.step();
    made.step();
    expect(isStanding(wood)).toBe(true);
    expect(isStanding(blackwood)).toBe(true);
});

it("refuses a player take-down that leaves pieces unsupported, while room demolish cascades", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const { floor, wall, roof, torch } = await buildRoom(made);
    const removed = sendCommand(made.world, building.commands.remove, {
        piece: wall,
        store: false,
    });
    made.step();
    expect(await removed).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: "Take down what it holds first",
    });
    expect(isStanding(wall)).toBe(true);
    expect(isStanding(roof)).toBe(true);
    expect(isStanding(torch)).toBe(true);

    //  Room-path demolition still cascades unsupported pieces down.
    runAuthoritativeSystemForTest(made, (step) => demolishPiece(step, wall));
    made.step();
    expect(isStanding(wall)).toBe(false);
    expect(isStanding(roof)).toBe(false);
    expect(isStanding(torch)).toBe(false);
    expect(isStanding(floor)).toBe(true);
});

it("gives a keeper's character the starting kit's hammer", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    for (let tick = 0; tick < 31; tick++) made.step();
    expect(countItem(made.character, hammerItem)).toBe(1);
    for (let tick = 0; tick < 31; tick++) made.step();
    expect(countItem(made.character, hammerItem)).toBe(1);
});

it("opens a door for a player of the lantern's group, and keeps it shut for a stranger", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  Along x, a metre north of Ada, who stands 7 m south of the lantern.
    const north = readWallAnchor(2, true, 72, 75, baseLevel);
    const door = await mustPlace(made, HomePiece.Door, north.cell, {
        quarterTurns: north.quarterTurns,
    });
    const stranger = spawnBareCharacter(made.world, {
        position: { x: 152, y: groundY, z: 145 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addPlayer(made.world, {
        name: "Bo",
        controlled: stranger,
    });
    made.step(3);
    const press = (character: Entity) => {
        pressInteract(made.world, character, door, { clicked: true });
        made.step();
    };
    press(stranger);
    expect(door.get(DoorTrait)?.isOpen).toBe(false);
    press(made.character);
    expect(door.get(DoorTrait)?.isOpen).toBe(true);
    expect(door.get(InteractTrait)?.prompt).toBe(doorPrompts.open);
    press(made.character);
    expect(door.get(DoorTrait)?.isOpen).toBe(false);
});

it("opens a chest on E for its keepers alone, moves a stack in and back, and keeps the hammer out", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  A metre north of Ada, within a chest's reach.
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    made.step();
    //  A piece a player builds names them, so its embers always have an
    //  owner to go to.
    expect(chest.get(PieceTrait)?.placedBy).toBe(readPlayerId(made.player));
    pressInteract(made.world, made.character, chest, { clicked: true });
    made.step();
    expect(made.character.get(StorageSessionTrait)?.storage).toBe(chest);
    const slotOf = (item: string) =>
        made.character
            .get(InventoryTrait)!
            .stacks.findIndex((stack) => stack?.item === item);
    const send = async (holder: Entity, slot: number, target: Entity) => {
        const sent = sendCommand(
            made.world,
            inventory.commands.transfer,
            { holder, slot, target, targetSlot: -1, count: 0 },
            { entity: made.character },
        );
        made.step();
        return sent;
    };
    const before = countItem(made.character, Material.Wood);
    expect(
        await send(made.character, slotOf(Material.Wood), chest),
    ).toMatchObject({ status: CommandStatus.Accepted });
    expect(chest.get(StorageTrait)?.stacks[0]).toEqual({
        item: Material.Wood,
        count: before,
    });
    expect(countItem(made.character, Material.Wood)).toBe(0);
    expect(await send(chest, 0, made.character)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(countItem(made.character, Material.Wood)).toBe(before);
    //  The hammer stays with its keeper.
    made.step(31);
    expect(await send(made.character, slotOf(hammerItem), chest)).toMatchObject(
        { reason: InventoryRefusal.NotStorable },
    );
    //  Nor a haul, which stays at risk until it banks. The player is
    //  marked, so the bank refuses it meanwhile.
    addOrSetTrait(requireAuthority(made.world), made.player, CombatMarkTrait, {
        untilSeconds: readUnixSeconds(made.world) + combatMarkSeconds,
    });
    addItem(requireAuthority(made.world), made.character, {
        item: GatherMaterial.Ember,
        count: 3,
    });
    expect(
        await send(made.character, slotOf(GatherMaterial.Ember), chest),
    ).toMatchObject({ reason: InventoryRefusal.NotStorable });
    expect(countItem(made.character, GatherMaterial.Ember)).toBe(3);
    //  A stranger's chest: the lantern's group is someone else's, and the
    //  session closes on that step.
    setTestGroup(made.world, made.lantern, {
        leader: "someone-else",
        members: ["someone-else"],
    });
    made.step();
    expect(made.character.has(StorageSessionTrait)).toBe(false);
    expect(
        await send(made.character, slotOf(Material.Wood), chest),
    ).toMatchObject({ reason: InventoryRefusal.NotOpen });
    pressInteract(made.world, made.character, chest, { clicked: true });
    made.step();
    expect(made.character.has(StorageSessionTrait)).toBe(false);
    //  The room tells the presser why.
    expect(
        readHeldEvents(made.world, OpenRefusedEvent, { entity: chest }),
    ).toEqual([{ reason: OpenRefusal.NotKeeper }]);
});

it("takes a stored stack from the slot clicked, not the first of its item", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        materials: { [Material.Wood]: 600 },
    });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    //  600 wood at 400 a stack: two stacks, the first less the chest's
    //  cost, wherever the bag's other items put them.
    const stacks = () => made.character.get(InventoryTrait)!.stacks;
    const woodSlots = stacks().flatMap((stack, slot) =>
        stack?.item === Material.Wood ? [slot] : [],
    );
    expect(woodSlots).toHaveLength(2);
    const [firstSlot, secondSlot] = woodSlots;
    expect(stacks()[secondSlot]).toMatchObject({ count: 200 });
    const first = stacks()[firstSlot];
    made.step();
    openStorage(requireAuthority(made.world), made.character, chest);
    const sent = sendCommand(
        made.world,
        inventory.commands.transfer,
        {
            holder: made.character,
            slot: secondSlot,
            target: chest,
            targetSlot: -1,
            count: 0,
        },
        { entity: made.character },
    );
    made.step();
    expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
    expect(stacks()[firstSlot]).toEqual(first);
    expect(stacks()[secondSlot]).toBeNull();
});
