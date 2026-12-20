// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import {
    CommandStatus,
    createQuery,
    HealthTrait,
    readPlayerId,
    requireAuthority,
    sendCommand,
    setTrait,
} from "@spawnite/engine/core";
import { building, PieceTrait } from "@spawnite/engine/building";
import { addInventory, countItem } from "@spawnite/engine/inventory";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { homePieces } from "../../src/home/kit";
import { levelMetres } from "../../src/home/layout";
import { giveMaterials } from "../../src/home/materials";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import { HomeRefusal, homeRefusalLines } from "../../src/home/rules";
import { LanternTrait } from "../../src/lantern/lantern";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { readGroundHeight } from "../../src/night/ground";
import { SiegeTrait } from "../../src/night/siege";
import { setTestGroup } from "../group/fixtures";
import { openNight, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  The night's edit lock at its first step: a placement and a take-down a
//  player sends in the step whose start rings the bell are refused, so no
//  piece lands or leaves between the bell and the sweep, whatever order
//  the step's systems take the commands in.

const nightStart = cycleSeconds - nightSeconds;

/** Sends a chest's placement at cell `x`, `z` on the ground, as the
 *  player's hammer sends it. */
function sendChest(night: NightScene, x: number, z: number) {
    return sendCommand(night.world, building.commands.place, {
        piece: homePieces[HomePiece.Chest].name,
        x,
        y: Math.round(
            readGroundHeight(night.world, x * 2 + 1, z * 2 + 1) / levelMetres,
        ),
        z,
        quarterTurns: 0,
        variant: Facing.Wood,
    });
}

it("refuses a placement and a take-down sent in the same step as the bell", async () => {
    const night = await openNight({
        second: nightStart,
        lanterns: [[0, 0]],
        level: 11,
    });
    const authority = requireAuthority(night.world);
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(5, readGroundHeight(night.world, 5, 0), 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    const keeper = addPlayer(night.world, {
        name: "keeper",
        account: "keeper",
        controlled: character,
    });
    addInventory(authority, character, 16);
    giveMaterials(authority, character, { [Material.Wood]: 400 });
    const lantern = night.world.queryFirst(createQuery(LanternTrait));
    if (!lantern) throw new Error("No lantern.");
    setTrait(authority, lantern, LanternTrait, {
        planter: readPlayerId(keeper),
    });
    setTestGroup(night.world, lantern, {
        leader: readPlayerId(keeper),
        members: [readPlayerId(keeper)],
    });
    night.step(1 / 60);
    //  A chest 8 m east of the post, before the bell.
    const first = sendChest(night, 4, 0);
    night.step(1 / 60);
    const answer = await first;
    if (answer.status !== CommandStatus.Accepted)
        throw new Error(`The chest: ${JSON.stringify(answer)}`);
    const chest = answer.value.piece;
    if (!chest) throw new Error("The chest stands nowhere.");
    //  The bell's start, a second chest and the first one's take-down, in
    //  one step. The night's stake at this level holds no wood.
    const wood = countItem(character, Material.Wood);
    writeStart(night.world, keeper);
    const second = sendChest(night, 4, 2);
    const removed = sendCommand(night.world, building.commands.remove, {
        piece: chest,
        store: false,
    });
    night.step(1 / 60);
    expect(night.world.query(SiegeTrait)).toHaveLength(1);
    const locked = {
        status: CommandStatus.Refused,
        detail: homeRefusalLines[HomeRefusal.NightUnderWay],
    };
    expect(await second).toMatchObject(locked);
    expect(await removed).toMatchObject(locked);
    expect(chest.isAlive()).toBe(true);
    expect(night.world.query(PieceTrait)).toHaveLength(1);
    //  The refused chest took no wood, and the kept one gave none back.
    expect(countItem(character, Material.Wood)).toBe(wood);
}, 120_000);
