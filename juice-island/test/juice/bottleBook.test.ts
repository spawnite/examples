// @vitest-environment node
import { expect, it } from "vitest";
import {
    CommandStatus,
    findCommandResult,
    findController,
    requireAuthority,
    setTrait,
    WorldStanding,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { setWorldStanding } from "@spawnite/engine/testing";
import {
    bottleBook,
    BookRefusal,
    BottleBookTrait,
    findBottleBook,
    readBottleBook,
} from "../../src/juice/bottleBook";
import { limeJuice, orangeJuice } from "../../src/juice/cargo";
import { IslandAction, readIslandLog } from "../../src/records/islandRecord";
import { join, openIsland, step, type World } from "../island";

//  The owner's clear of a seller's name on the bottle book, which leaves
//  the slot filled by the crew on its date.

/** Asks to clear `slot`'s name as `character`'s player, and returns the
 *  room's answer. */
function clearBookName(world: World, character: Entity, slot: string) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, {
        command: bottleBook.commands.clearBookName,
        payload: { slot },
    });
    step(world);
    const result = findCommandResult(world, sender, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

async function openFilledIsland() {
    const { world } = await openIsland(null, 1_000_000);
    setTrait(requireAuthority(world), findBottleBook(world)!, BottleBookTrait, {
        filled: [
            {
                slot: limeJuice.name,
                playerId: "stranger",
                name: "Vic",
                atSeconds: 7,
            },
            { slot: orangeJuice.name, playerId: "", name: "", atSeconds: 8 },
        ],
        awarded: [],
    });
    return world;
}

it("clears a seller's name to the crew on the owner's word, keeping the date", async () => {
    const world = await openFilledIsland();
    const ada = join(world, { name: "Ada" });
    setWorldStanding(world, ada.player, WorldStanding.Owner);

    expect(clearBookName(world, ada.character, limeJuice.name)).toEqual({
        accepted: true,
    });
    expect(readBottleBook(world)!.filled[0]).toEqual({
        slot: limeJuice.name,
        playerId: "",
        name: "",
        atSeconds: 7,
    });
    expect(readIslandLog(world).at(-1)).toMatchObject({
        action: IslandAction.ClearedBookName,
        thing: limeJuice.name,
        name: "Ada",
    });
});

it("refuses a member's and a visitor's clear, and a clear of a slot with no name", async () => {
    const world = await openFilledIsland();
    const visitor = join(world, { name: "Vic" });
    setWorldStanding(world, visitor.player, WorldStanding.Visitor);
    const ben = join(world, { name: "Ben" });
    setWorldStanding(world, ben.player, WorldStanding.Member);
    const ada = join(world, { name: "Ada" });
    setWorldStanding(world, ada.player, WorldStanding.Owner);

    expect(clearBookName(world, visitor.character, limeJuice.name)).toEqual({
        accepted: false,
        reason: BookRefusal.NotOwner,
    });
    expect(clearBookName(world, ben.character, limeJuice.name)).toEqual({
        accepted: false,
        reason: BookRefusal.NotOwner,
    });
    expect(clearBookName(world, ada.character, orangeJuice.name)).toEqual({
        accepted: false,
        reason: BookRefusal.NoName,
    });
    expect(clearBookName(world, ada.character, "citrus-twist")).toEqual({
        accepted: false,
        reason: BookRefusal.NoName,
    });
    expect(readBottleBook(world)!.filled[0].name).toBe("Vic");
});
