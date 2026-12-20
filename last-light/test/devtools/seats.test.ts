// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    defineGame,
    HealthTrait,
    readTickRate,
    readUnixSeconds,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { GroupTrait } from "../../src/group/group";
import { groupRosterSave, groupSave } from "../../src/group/save";
import { LanternTrait, type LanternLevel } from "../../src/lantern/lantern";
import { packedLanternSave } from "../../src/lantern/packed";
import { lanternSave } from "../../src/lantern/save";
import { dawnSeconds } from "../../src/night/clock";
import { lanternDepositSave } from "../../src/night/setup";
import { spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import { openNight } from "../night/scene";

//  A seated bot's account that a group's record kept through a room's
//  close, on the world's real record: the next room takes it out.

const worldGame = defineGame({
    name: "seats-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: {
        lanterns: lanternSave,
        packedLanterns: packedLanternSave,
        groups: groupSave,
        groupRosters: groupRosterSave,
        lanternDeposits: lanternDepositSave,
    },
});

const noon = dawnSeconds + 300;
const lanterns = createQuery(LanternTrait);

it("takes a seated bot's account a group kept through the room's close out of the group on the next room's first step", async () => {
    const night = await openNight({ second: noon, lanterns: [] });
    const record = openWorldRecord(night.world, null, { game: worldGame });
    spawnTestLantern(night.world, {
        level: 3 as LanternLevel,
        planter: "ada",
        members: ["ada", "bot-3"],
        emptyAtSeconds: readUnixSeconds(night.world) + 2 * 86_400,
        isPrefab: true,
    });
    //  Read before the room steps, as a checkpoint taken mid-siege holds a
    //  seated bot's account.
    const saved = record.read();

    const next = await openNight({ second: noon, lanterns: [] });
    openWorldRecord(next.world, saved, { game: worldGame });
    const group = next.world.queryFirst(lanterns)?.get(LanternTrait)?.group;
    expect(group?.get(GroupTrait)?.members).toEqual(["ada", "bot-3"]);
    next.step(1 / readTickRate(next.world));
    expect(group?.get(GroupTrait)?.members).toEqual(["ada"]);
    const character = spawnBareCharacter(next.world, {
        position: new Vector3(2, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    addPlayer(next.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    next.step(0.1);
    expect(group?.get(GroupTrait)?.members).toEqual(["ada"]);
}, 60_000);
