// @vitest-environment node
import { describe, expect } from "vitest";
import {
    addTrait,
    box,
    CommandStatus,
    definePrefab,
    defineRoom,
    DownedTrait,
    findCharacter,
    findCommandResult,
    measureLength,
    readPlayerId,
    readTickIndex,
    requireAuthority,
    sendCommand,
    readUnixSeconds,
    readWorldTick,
    setTrait,
    spawn,
    TransformTrait,
    writeCommand,
    type AnyCommandHandle,
    type Entity,
    type PayloadOf,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { building, PieceTrait } from "@spawnite/engine/building";
import {
    addInventory,
    countItem,
    inventory,
    InventoryTrait,
    LootTrait,
    openStorage,
    StorageSessionTrait,
    StorageTrait,
    type ItemStack,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    editTraitForTest,
    removePlayer,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
    it,
} from "@spawnite/engine/testing";
import { GroupTrait } from "../../src/group/group";
import { InputStampTrait, idleSeconds } from "../../src/group/idle";
import { Material as Resource } from "../../src/gathering/resources";
import { homePieces } from "../../src/home/kit";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import { setChestStacks } from "../../src/home/chest";
import {
    FixtureLevelTrait,
    findGroupHome,
    LanternTrait,
    readTankSeconds,
} from "../../src/lantern/lantern";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { PackRefusal } from "../../src/lantern/pack";
import {
    compactStacks,
    findPackedLantern,
    LanternCrateTrait,
    PackedLanternTrait,
} from "../../src/lantern/packed";
import { LanternRefusal } from "../../src/lantern/claims";
import { MemberExit, stampMemberExit } from "../../src/lantern/due";
import {
    columnLeaveSeconds,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { readTestGroup, setTestGroup } from "../group/fixtures";
import {
    at,
    groundY,
    makeSite,
    mustPlace,
    mustPlaceSaved,
    site,
    start,
    type Site,
} from "../home/site";

//  The pack (T-1, B-33, N14-09) on the room: a member packs a dry home by
//  hand, the room packs one its members left, and nothing a group owns is
//  lost in any order of events. Then planting the packed lantern again:
//  who plants, the full tank, the crate, and two plants at once.

/** Sends `payload` as `player`, steps once, and answers the room's
 *  answer. */
function sendAs<Handle extends AnyCommandHandle>(
    made: Site,
    player: PlayerEntity,
    command: Handle,
    payload: PayloadOf<Handle>,
) {
    const sent = writeCommand(requireAuthority(made.world), player, {
        command,
        payload,
    } as Parameters<typeof writeCommand<Handle>>[2]);
    made.step();
    return findCommandResult(made.world, player, sent);
}

/** Dries the site's tank, as a long absence would. */
function dryTank(made: Site, secondsAgo = 60) {
    setTrait(requireAuthority(made.world), made.lantern, LanternTrait, {
        emptyAtSeconds: start - secondsAgo,
    });
}

/** Seats a second member, Bo or another, a few metres from Ada, with a
 *  bag. */
function seatBo(made: Site, account = "bo", dx = 3): PlayerEntity {
    const character = spawnBareCharacter(made.world, {
        position: { x: site.x + dx, y: groundY, z: site.z - 7 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addInventory(requireAuthority(made.world), character, 16);
    const bo = addPlayer(made.world, {
        name: account,
        account,
        controlled: character,
    });
    const group = readTestGroup(made.lantern).get(GroupTrait)!;
    setTestGroup(made.world, made.lantern, {
        members: [...group.members, readPlayerId(bo)],
    });
    made.step();
    return bo;
}

/** Each item's count across `stacks`. */
function countAll(stacks: readonly (ItemStack | null)[]) {
    const counts: Record<string, number> = {};
    for (const stack of stacks)
        if (stack) counts[stack.item] = (counts[stack.item] ?? 0) + stack.count;
    return counts;
}

/** Packs the site's home from Ada's page, stepping once. */
async function packByHand(made: Site) {
    const sent = sendCommand(made.world, lanterns.commands.pack, {});
    made.step();
    return sent;
}

it("packs a dry level-1 home by hand with its member present, and plants it again with a full tank and the crate", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const chest = await mustPlaceSaved(made, HomePiece.Chest, at(75, 0, 72));
    made.step();
    setChestStacks(requireAuthority(made.world), chest, [
        { item: Resource.Ore, count: 30 },
    ]);
    dryTank(made);
    const group = readTestGroup(made.lantern);
    expect((await packByHand(made)).status).toBe(CommandStatus.Accepted);
    expect(made.lantern.isAlive()).toBe(false);
    expect(chest.isAlive()).toBe(false);
    //  The chest's 24 wood and its 30 ore.
    expect(readPackedFor(made, group)).toEqual({
        [Material.Wood]: 24,
        [Resource.Ore]: 30,
    });
    expect(group.get(GroupTrait)?.level).toBe(1);

    const planted = sendCommand(made.world, lanterns.commands.plant, {
        x: site.x,
        z: site.z,
    });
    made.step();
    made.step();
    expect((await planted).status).toBe(CommandStatus.Accepted);
    const home = findGroupHome(made.world, group)!;
    expect(home.get(LanternTrait)?.emptyAtSeconds).toBeCloseTo(
        start + readTankSeconds(1),
        0,
    );
    expect(findPackedLantern(made.world, group)).toBeNull();
    const [crate] = made.world.query(LanternCrateTrait);
    expect(countAll(crate.get(StorageTrait)?.stacks ?? [])).toEqual({
        [Material.Wood]: 24,
        [Resource.Ore]: 30,
    });
});

/** A rock and a stone lip a hand high: fixed, no piece and no ground. */
const rocks = {
    rock: definePrefab("packTestRock", {
        collider: {
            shape: box({ size: [1.4, 1.2, 1.4] }),
            offset: [0, 0.6, 0],
        },
    }),
    lip: definePrefab("packTestLip", {
        collider: {
            shape: box({ size: [1.4, 0.08, 1.4] }),
            offset: [0, 0.04, 0],
        },
    }),
};

it.for(["rock", "lip"] as const)(
    "stands the crate on the first clear spot round the post, past a %s where it would land",
    async (kind, { createTestWorld }) => {
        const made = makeSite(createTestWorld, { level: 1 });
        await mustPlaceSaved(made, HomePiece.Chest, at(75, 0, 72));
        dryTank(made);
        expect((await packByHand(made)).status).toBe(CommandStatus.Accepted);
        //  The keeper stands 7 m south of the site, so the crate would land
        //  1.6 m south of the post, where the rock stands.
        const blocked = { x: site.x, z: site.z - 1.6 };
        spawn(requireAuthority(made.world), rocks[kind], {
            position: [blocked.x, groundY, blocked.z],
        });
        made.step();
        const planted = sendCommand(made.world, lanterns.commands.plant, {
            x: site.x,
            z: site.z,
        });
        made.step();
        made.step();
        expect((await planted).status).toBe(CommandStatus.Accepted);
        const [crate] = made.world.query(LanternCrateTrait);
        const at_ = crate.get(TransformTrait)!.position;
        expect(measureLength(at_.x - site.x, at_.z - site.z)).toBeCloseTo(
            1.6,
            1,
        );
        //  Clear of the rock's 1.4 m box and the crate's own half.
        expect(
            Math.max(Math.abs(at_.x - blocked.x), Math.abs(at_.z - blocked.z)),
        ).toBeGreaterThan(1.1);
    },
);

function readPackedFor(made: Site, group: Entity) {
    const packed = findPackedLantern(made.world, group);
    return packed
        ? countAll(packed.get(PackedLanternTrait)?.stacks ?? [])
        : null;
}

it("refuses the pack by hand of a lit home", async ({ createTestWorld }) => {
    const made = makeSite(createTestWorld, { level: 1 });
    expect(await packByHand(made)).toMatchObject({
        status: CommandStatus.Refused,
        reason: PackRefusal.Lit,
    });
    expect(made.lantern.isAlive()).toBe(true);
});

it("refuses the pack by hand while its night is called, and while a member is knocked out", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    dryTank(made);
    const bo = seatBo(made);
    const writer = requireAuthority(made.world);
    const siege = spawn(writer, {
        traits: [SiegeTrait({ lantern: made.lantern, isSettled: false })],
    });
    expect(await packByHand(made)).toMatchObject({
        reason: PackRefusal.NightCalled,
    });
    //  Settled, its column still draws back to the light.
    const now = readUnixSeconds(made.world);
    setTrait(writer, siege, SiegeTrait, {
        stage: SiegeStage.Lost,
        endedAtSeconds: now,
        isSettled: true,
    });
    expect(await packByHand(made)).toMatchObject({
        reason: PackRefusal.NightCalled,
    });
    setTrait(writer, siege, SiegeTrait, {
        endedAtSeconds: now - columnLeaveSeconds,
    });
    //  A second on, past the commands' rate limit.
    for (let tick = 0; tick < 60; tick++) made.step();
    addTrait(writer, findCharacter(made.world, bo)!, DownedTrait);
    expect(await packByHand(made)).toMatchObject({
        reason: PackRefusal.MemberDowned,
    });
    expect(made.lantern.isAlive()).toBe(true);
});

it("returns every piece's materials and every chest's and the kiln's items, the kiln's batch settled first", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 11 });
    await mustPlace(made, HomePiece.Wall, at(78, 0, 72), {
        facing: Facing.Blackwood,
    });
    const chest = await mustPlace(made, HomePiece.Chest, at(72, 0, 72));
    //  2 m from Ada, in the kiln's reach.
    const kiln = await mustPlace(made, HomePiece.Kiln, at(75, 0, 72));
    made.step();
    const writer = requireAuthority(made.world);
    setChestStacks(writer, chest, [
        { item: Resource.Ore, count: 40 },
        null,
        { item: Material.Blackwood, count: 24 },
    ]);
    openStorage(writer, made.character, kiln);
    const loaded = sendCommand(
        made.world,
        inventory.commands.transfer,
        {
            holder: made.character,
            slot: (made.character.get(InventoryTrait)?.stacks ?? []).findIndex(
                (stack) => stack?.item === Material.Wood,
            ),
            target: kiln,
            targetSlot: -1,
            count: 40,
        },
        { entity: made.character },
    );
    made.step();
    expect(await loaded).toMatchObject({ status: CommandStatus.Accepted });
    //  40 s on, two of ten wood have burnt to charcoal.
    setUnixSeconds(made.world, start + 40);
    setTrait(writer, made.lantern, LanternTrait, {
        emptyAtSeconds: start + 39,
    });
    const group = readTestGroup(made.lantern);
    expect(await packByHand(made)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(kiln.isAlive()).toBe(false);
    expect(readPackedFor(made, group)).toEqual({
        //  The wall's 4, the chest's 24, the kiln's 40 and 32 unburnt.
        [Material.Wood]: 4 + 24 + 40 + 32,
        [Resource.Ore]: 40,
        //  Twenty-four stored in the chest and twenty-four from the wall.
        [Material.Blackwood]: 24 + 24,
        [Resource.Charcoal]: 2,
    });
    //  Nothing dropped as loot.
    expect(made.world.query(LootTrait)).toHaveLength(0);
});

it("packs with a chest open in a member's window, and the member's move afterward is refused, losing nothing", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const chest = await mustPlaceSaved(made, HomePiece.Chest, at(75, 0, 72));
    made.step();
    const writer = requireAuthority(made.world);
    setChestStacks(writer, chest, [{ item: Resource.Ore, count: 12 }]);
    openStorage(writer, made.character, chest);
    expect(made.character.get(StorageSessionTrait)?.storage).toBe(chest);
    dryTank(made);
    const group = readTestGroup(made.lantern);
    const oreBefore = countItem(made.character, Resource.Ore);
    expect((await packByHand(made)).status).toBe(CommandStatus.Accepted);
    expect(made.character.get(StorageSessionTrait)?.storage ?? null).not.toBe(
        chest,
    );
    expect(readPackedFor(made, group)?.[Resource.Ore]).toBe(12);
    expect(countItem(made.character, Resource.Ore)).toBe(oreBefore);
    expect(made.world.query(LootTrait)).toHaveLength(0);
});

it("packs a piece a member places in the same step, or refuses its placing, never leaving a piece or losing its cost", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    dryTank(made);
    const group = readTestGroup(made.lantern);
    const woodBefore = countItem(made.character, Material.Wood);
    const placed = sendCommand(made.world, building.commands.place, {
        piece: homePieces[HomePiece.Chest].name,
        x: 75,
        y: at(75, 0, 72)[1],
        z: 72,
        quarterTurns: 0,
        variant: Facing.Wood,
    });
    const packed = sendCommand(made.world, lanterns.commands.pack, {});
    made.step();
    expect((await packed).status).toBe(CommandStatus.Accepted);
    await placed;
    made.step();
    const inRecord = readPackedFor(made, group)?.[Material.Wood] ?? 0;
    expect(countItem(made.character, Material.Wood) + inRecord).toBe(
        woodBefore,
    );
    expect(made.world.query(PieceTrait)).toHaveLength(0);
});

it("leaves cargo on the ground where it lies", async ({ createTestWorld }) => {
    const made = makeSite(createTestWorld, { level: 1 });
    dryTank(made);
    const cargo = spawn(requireAuthority(made.world), {
        position: [site.x + 2, groundY, site.z + 2],
        traits: [LootTrait({ item: Material.Wood, count: 5 })],
    });
    expect((await packByHand(made)).status).toBe(CommandStatus.Accepted);
    expect(cargo.isAlive()).toBe(true);
    expect(cargo.get(LootTrait)?.count).toBe(5);
});

it("compacts a record's stacks to one entry an item, and keeps a stack with data apart", () => {
    expect(
        compactStacks([
            { item: Resource.Wood, count: 100 },
            null,
            { item: Resource.Wood, count: 40 },
            { item: "rifle", count: 1, data: { rounds: 3 } },
            { item: "ore", count: 0 },
        ]),
    ).toEqual([
        { item: Resource.Wood, count: 140 },
        { item: "rifle", count: 1, data: { rounds: 3 } },
    ]);
});

describe("the room's pack of a dry home", () => {
    it("never packs while a member is in the world, and packs 10 min after the last clean exit", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const group = readTestGroup(made.lantern);
        dryTank(made, 3_600);
        setUnixSeconds(made.world, start + 3_600);
        for (let tick = 0; tick < 150; tick++) made.step();
        expect(made.lantern.isAlive()).toBe(true);
        removePlayer(made.world, made.player);
        setUnixSeconds(made.world, start + 3_600 + 9 * 60);
        for (let tick = 0; tick < 150; tick++) made.step();
        expect(made.lantern.isAlive()).toBe(true);
        setUnixSeconds(made.world, start + 3_600 + 10 * 60);
        for (let tick = 0; tick < 300; tick++) made.step();
        expect(made.lantern.isAlive()).toBe(false);
        expect(findPackedLantern(made.world, group)).not.toBeNull();
    });
});

describe("planting the packed lantern", () => {
    /** A level-2 site Ada packed by hand, with Bo seated, and `idle` how
     *  long Ada gave no input. */
    async function packedSite(createTestWorld: Parameters<typeof makeSite>[0]) {
        const made = makeSite(createTestWorld, { level: 2 });
        const bo = seatBo(made);
        const cy = seatBo(made, "cy", -3);
        const group = readTestGroup(made.lantern);
        dryTank(made);
        expect((await packByHand(made)).status).toBe(CommandStatus.Accepted);
        return { made, bo, cy, group };
    }

    /** Marks Ada idle past the leader's window. */
    function idleAda(made: Site) {
        setTrait(requireAuthority(made.world), made.player, InputStampTrait, {
            atSeconds: start - idleSeconds - 1,
            angles: [],
        });
    }

    it("lets a member plant while the leader is idle, and refuses one while the leader is active", async ({
        createTestWorld,
    }) => {
        const { made, bo, group } = await packedSite(createTestWorld);
        const at = { x: site.x + 3, z: site.z - 1 };
        expect(sendAs(made, bo, lanterns.commands.plant, at)).toMatchObject({
            status: CommandStatus.Refused,
            reason: LanternRefusal.LeaderHere,
        });
        idleAda(made);
        expect(sendAs(made, bo, lanterns.commands.plant, at)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(
            findGroupHome(made.world, group)?.get(LanternTrait)?.planter,
        ).toBe("bo");
        expect(group.get(GroupTrait)?.level).toBe(2);
    });

    it("takes the first of two plants at once and refuses the second", async ({
        createTestWorld,
    }) => {
        const { made, bo, cy, group } = await packedSite(createTestWorld);
        idleAda(made);
        const writer = requireAuthority(made.world);
        const first = writeCommand(writer, bo, {
            command: lanterns.commands.plant,
            payload: { x: site.x + 3, z: site.z - 1 },
        });
        const second = writeCommand(writer, cy, {
            command: lanterns.commands.plant,
            payload: { x: site.x - 3, z: site.z - 1 },
        });
        made.step();
        const answers = [
            findCommandResult(made.world, bo, first),
            findCommandResult(made.world, cy, second),
        ];
        expect(
            answers
                .map((each) => each?.status)
                .sort((a, b) => String(a).localeCompare(String(b))),
        ).toEqual([CommandStatus.Accepted, CommandStatus.Refused]);
        expect(
            answers.find((each) => each?.status === CommandStatus.Refused),
        ).toMatchObject({
            reason: LanternRefusal.HomeExists,
        });
        expect(
            made.world
                .query(LanternTrait)
                .filter((each) => each.get(LanternTrait)?.group === group),
        ).toHaveLength(1);
    });

    it("ends a packed lantern with its group once nobody is left to plant it", async ({
        createTestWorld,
    }) => {
        const { made, group } = await packedSite(createTestWorld);
        const packed = findPackedLantern(made.world, group)!;
        setTrait(requireAuthority(made.world), group, GroupTrait, {
            ...group.get(GroupTrait)!,
            members: [],
            sparks: [],
        });
        for (let tick = 0; tick < 150; tick++) made.step();
        expect(group.isAlive()).toBe(false);
        expect(packed.isAlive()).toBe(false);
    });
});

describe("the room's pack after a disconnect", () => {
    it("packs 15 min after a member's drop where that is later than the last clean exit", ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 3 });
        const group = readTestGroup(made.lantern);
        setTestGroup(made.world, made.lantern, { members: ["Ada", "bo"] });
        dryTank(made, 3_600);
        removePlayer(made.world, made.player);
        //  Bo dropped 5 min after Ada's quit.
        runAuthoritativeSystemForTest(made, (step) =>
            stampMemberExit(step, "bo", MemberExit.Disconnect, start + 5 * 60),
        );
        const stepTo = (seconds: number) => {
            setUnixSeconds(made.world, start + seconds);
            for (let tick = 0; tick < 300; tick++) made.step();
        };
        stepTo(12 * 60);
        expect(made.lantern.isAlive()).toBe(true);
        stepTo(19 * 60);
        expect(made.lantern.isAlive()).toBe(true);
        stepTo(20 * 60);
        expect(made.lantern.isAlive()).toBe(false);
        expect(findPackedLantern(made.world, group)).not.toBeNull();
    });
});

describe("the crate", () => {
    /** A planted home whose crate holds the chest's 24 wood and 30 ore,
     *  and the crate. */
    async function plantedCrate(
        createTestWorld: Parameters<typeof makeSite>[0],
    ) {
        const made = makeSite(createTestWorld, { level: 1 });
        const chest = await mustPlaceSaved(
            made,
            HomePiece.Chest,
            at(75, 0, 72),
        );
        made.step();
        setChestStacks(requireAuthority(made.world), chest, [
            { item: Resource.Ore, count: 30 },
        ]);
        dryTank(made);
        expect((await packByHand(made)).status).toBe(CommandStatus.Accepted);
        //  3 m from Ada, so the crate stands within her reach.
        const planted = sendCommand(made.world, lanterns.commands.plant, {
            x: site.x,
            z: site.z - 4,
        });
        made.step();
        made.step();
        expect((await planted).status).toBe(CommandStatus.Accepted);
        const [crate] = made.world.query(LanternCrateTrait);
        return { made, crate };
    }

    it("cleans up a filled orphan crate on the original tick", async ({
        createTestWorld,
    }) => {
        const { made, crate } = await plantedCrate((options) =>
            createTestWorld({
                ...options,
                room: defineRoom({ tickRate: 20 }),
                worlds: true,
            }),
        );
        const { world } = made;
        expect(crate.get(StorageTrait)?.stacks).toContainEqual({
            item: Resource.Ore,
            count: 30,
        });
        const tick = readTickIndex(readWorldTick(world));
        const untilBoundary = (20 - (tick % 20)) % 20;
        made.step(untilBoundary + 1);
        const pack = editTraitForTest(crate, PackedLanternTrait);
        if (!pack) throw new Error("no packed lantern in the crate");
        setTrait(requireAuthority(world), crate, PackedLanternTrait, {
            ...pack,
            group: null,
        });
        made.step(19);
        expect(crate.isAlive()).toBe(true);
        made.step();
        expect(crate.isAlive()).toBe(false);
    });

    it("takes nothing in, opens to the group alone, and goes once emptied", async ({
        createTestWorld,
    }) => {
        const { made, crate } = await plantedCrate(createTestWorld);
        const near = crate.get(TransformTrait)!.position;
        const stranger = spawnBareCharacter(made.world, {
            position: { x: near.x + 1, y: groundY, z: near.z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        addInventory(requireAuthority(made.world), stranger, 16);
        addPlayer(made.world, {
            name: "Eve",
            account: "eve",
            controlled: stranger,
        });
        const writer = requireAuthority(made.world);
        expect(openStorage(writer, stranger, crate)).toBe(false);
        expect(openStorage(writer, made.character, crate)).toBe(true);
        const stacks = () => crate.get(StorageTrait)?.stacks ?? [];
        //  Storing Ada's own wood in it is refused: it is take-only.
        const woodSlot = (
            made.character.get(InventoryTrait)?.stacks ?? []
        ).findIndex((stack) => stack?.item === Material.Wood);
        const put = sendCommand(
            made.world,
            inventory.commands.transfer,
            {
                holder: made.character,
                slot: woodSlot,
                target: crate,
                targetSlot: -1,
                count: 0,
            },
            { entity: made.character },
        );
        made.step();
        expect((await put).status).toBe(CommandStatus.Refused);
        for (const [slot, stack] of stacks().entries()) {
            if (!stack) continue;
            const taken = sendCommand(
                made.world,
                inventory.commands.transfer,
                {
                    holder: crate,
                    slot,
                    target: made.character,
                    targetSlot: -1,
                    count: 0,
                },
                { entity: made.character },
            );
            made.step();
            expect((await taken).status).toBe(CommandStatus.Accepted);
        }
        made.step();
        made.step();
        expect(crate.isAlive()).toBe(false);
    });
});

it("never packs a scene's fixture home", async ({ createTestWorld }) => {
    const made = makeSite(createTestWorld, { level: 1 });
    addTrait(requireAuthority(made.world), made.lantern, FixtureLevelTrait, {
        level: 1,
    });
    dryTank(made);
    expect(await packByHand(made)).toMatchObject({
        reason: PackRefusal.NoHome,
    });
    expect(made.lantern.isAlive()).toBe(true);
});
