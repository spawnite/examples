// @vitest-environment node
import { describe, expect } from "vitest";
import {
    editList,
    findOwner,
    readPlayerId,
    readTickRate,
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import {
    countItem,
    InventoryTrait,
    StorageTrait,
    type ItemStack,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { resinItem } from "../../src/gathering/kinds";
import { readPurse } from "../../src/gathering/purse";
import { Material } from "../../src/gathering/resources";
import { findStash } from "../../src/gathering/stash";
import { pickStoredEmbersOwner } from "../../src/gathering/storedEmbers";
import { setChestStacks } from "../../src/home/chest";
import { HomePiece } from "../../src/home/pieces";
import { ChestTrait } from "../../src/home/traits";
import { lanternCratePrefab } from "../../src/lantern/pack";
import { PackedLanternTrait } from "../../src/lantern/packed";
import { NightLedgerTrait } from "../../src/night/settlement";
import {
    readTestGroup,
    spawnTestGroup,
    spawnTestLantern,
} from "../group/fixtures";
import { at, makeSite, mustPlace } from "../home/site";

//  What a record kept before the purse: resin becomes embers where it lies,
//  and the embers a stash or a home's store held move to the purse of the
//  player they are, owed while that player is away.

/** Steps `made` by `seconds`, whole ticks. */
function stepSeconds(
    made: Pick<ReturnType<CreateTestWorld>, "world" | "step">,
    seconds: number,
) {
    made.step(Math.ceil(seconds * readTickRate(made.world)));
}

/** Lays `stacks` in `holder`'s bag, as a restore lays a record's back. */
function layInBag(
    world: WritableWorld,
    holder: Entity,
    stacks: readonly (ItemStack | null)[],
) {
    const slots = editList(
        requireAuthority(world),
        holder,
        InventoryTrait.fields.stacks,
    );
    for (const [slot, stack] of stacks.entries()) slots.set(slot, stack);
}

it("turns a bag's resin into embers it carries, in their own slot, and drops the fitting", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    const character = spawnBareCharacter(made.world, {
        position: { x: 400, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    layInBag(made.world, character, [
        { item: resinItem, count: 17 },
        { item: "lantern-fitting", count: 2 },
        { item: Material.Wood, count: 4 },
    ]);
    stepSeconds(made, 1.1);
    expect(character.get(InventoryTrait)?.stacks.slice(0, 3)).toEqual([
        { item: Material.Ember, count: 11 },
        null,
        { item: Material.Wood, count: 4 },
    ]);
    //  It carries them still, at risk until it stands in a light.
    expect(readPurse(player)).toBe(0);
});

it("moves a stash's resin and embers to its player's purse, and leaves the rest in it", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    const player = addPlayer(made.world, { name: "Ada" });
    made.step();
    const stash = findStash(made.world, player);
    if (!stash) throw new Error("The player has no stash.");
    expect(findOwner(made.world, stash)).toBe(player);
    layInBag(made.world, stash, [
        { item: Material.Ember, count: 40 },
        { item: resinItem, count: 5 },
        { item: Material.Ore, count: 7 },
        { item: "lantern-fitting", count: 1 },
    ]);
    stepSeconds(made, 2.2);
    expect(readPurse(player)).toBe(43);
    expect(countItem(stash, Material.Ember)).toBe(0);
    expect(stash.get(InventoryTrait)?.stacks.slice(0, 4)).toEqual([
        null,
        null,
        { item: Material.Ore, count: 7 },
        null,
    ]);
});

it("moves a home chest's embers to its planter's purse, its kept copy with them", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 5 });
    const chest = await mustPlace(made, HomePiece.Chest, at(76, 0, 74));
    made.step();
    const before = readPurse(made.player);
    setChestStacks(requireAuthority(made.world), chest, [
        { item: Material.Ember, count: 30 },
        { item: resinItem, count: 10 },
        { item: Material.Wood, count: 3 },
    ]);
    stepSeconds(made, 2.2);
    expect(readPurse(made.player)).toBe(before + 36);
    const left = [null, null, { item: Material.Wood, count: 3 }];
    expect(chest.get(StorageTrait)?.stacks.slice(0, 3)).toEqual(left);
    expect(chest.get(ChestTrait)?.stacks.slice(0, 3)).toEqual(left);
});

describe("a packed home's embers", () => {
    it("move to its group's leader, who plants it again", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const player = addPlayer(made.world, { name: "Ada" });
        const group = spawnTestGroup(made.world, {
            leader: readPlayerId(player),
        });
        const packed = spawn(requireAuthority(made.world), {
            position: [0, 0, 0],
            traits: [
                PackedLanternTrait({
                    group,
                    outAtSeconds: 0,
                    stacks: [
                        { item: Material.Ember, count: 12 },
                        { item: resinItem, count: 5 },
                        { item: Material.Wood, count: 6 },
                    ],
                }),
            ],
        });
        stepSeconds(made, 2.2);
        expect(readPurse(player)).toBe(15);
        expect(packed.get(PackedLanternTrait)?.stacks).toEqual([
            { item: Material.Wood, count: 6 },
        ]);
    });

    it("move once from the crate beside the replanted home, whose storage and record hold the same", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const player = addPlayer(made.world, { name: "Ada" });
        const lantern = spawnTestLantern(made.world, {
            position: [200, 0, 0],
            planter: readPlayerId(player),
        });
        const crate = spawn(requireAuthority(made.world), lanternCratePrefab, {
            position: [202, 0, 0],
            traits: [
                PackedLanternTrait({
                    group: readTestGroup(lantern),
                    outAtSeconds: 0,
                    stacks: [
                        { item: Material.Ore, count: 12 },
                        { item: Material.Wood, count: 6 },
                    ],
                }),
            ],
        });
        //  The crate's storage stands before the sweep that meets it.
        made.step();
        const ember = { item: Material.Ember, count: 12 };
        const wood = { item: Material.Wood, count: 6 };
        const writer = requireAuthority(made.world);
        editList(writer, crate, StorageTrait.fields.stacks).set(0, ember);
        const pack = crate.get(PackedLanternTrait);
        if (!pack) throw new Error("The crate holds no pack.");
        setTrait(writer, crate, PackedLanternTrait, {
            ...pack,
            stacks: [ember, wood],
        });
        stepSeconds(made, 2.2);
        expect(readPurse(player)).toBe(12);
        expect(crate.get(StorageTrait)?.stacks).toEqual([null, wood]);
        expect(crate.get(PackedLanternTrait)?.stacks).toEqual([wood]);
    });

    it("move to the planter of a home that stands on its group's record, owed while the planter is away", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const group = spawnTestGroup(made.world, {
            leader: "ada",
            members: ["ada", "ben"],
        });
        spawnTestLantern(made.world, {
            position: [200, 0, 0],
            group,
            planter: "ben",
        });
        spawn(requireAuthority(made.world), {
            position: [0, 0, 0],
            traits: [
                PackedLanternTrait({
                    group,
                    outAtSeconds: 0,
                    stacks: [{ item: Material.Ember, count: 12 }],
                }),
            ],
        });
        stepSeconds(made, 2.2);
        expect(made.world.get(NightLedgerTrait)?.owed).toEqual({
            ben: { [Material.Ember]: 12 },
        });
    });
});

//  A wrong purse is a player's loss, so the rule is a table.
describe("who takes a store's embers", () => {
    it.each([
        { planter: "ben", leader: "ada", placedBy: "cy", owner: "ben" },
        { planter: "ben", leader: "", placedBy: "", owner: "ben" },
        { planter: "", leader: "ada", placedBy: "cy", owner: "ada" },
        { planter: "", leader: "ada", placedBy: "", owner: "ada" },
        { planter: "", leader: "", placedBy: "cy", owner: "cy" },
        { planter: "", leader: "", placedBy: "", owner: "" },
    ])(
        "is '$owner' for planter '$planter', leader '$leader', placed by '$placedBy'",
        ({ owner, ...owners }) => {
            expect(pickStoredEmbersOwner(owners)).toBe(owner);
        },
    );
});
