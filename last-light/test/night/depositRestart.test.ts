// @vitest-environment node
import { EmberSource } from "../../src/gathering/materials";
import { BoostStep } from "../../src/night/boost";
import { expect, it } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    defineGame,
    HealthTrait,
    readUnixSeconds,
    requireAuthority,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { Material, type Materials } from "../../src/gathering/resources";
import { GroupTrait } from "../../src/group/group";
import { groupRosterSave, groupSave } from "../../src/group/save";
import { LanternTrait, type LanternLevel } from "../../src/lantern/lantern";
import { packedLanternSave } from "../../src/lantern/packed";
import { lanternSave } from "../../src/lantern/save";
import { Spark } from "../../src/lantern/sparks";
import { dawnSeconds } from "../../src/night/clock";
import { NightDifficulty } from "../../src/night/difficulty";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { lanternDepositSave, readPuts } from "../../src/night/setup";
import { SiegeTrait } from "../../src/night/siege";
import { spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import { giveMaterials, readMaterials } from "./saveFixture";
import { openNight, stepPastReady, type NightScene } from "./scene";

//  What players put into a lantern across a room's restart, on the world's
//  real record: it stands as it was put in, and a night the restart cut
//  short gives each payer back their own.

const worldGame = defineGame({
    name: "deposit-world",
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
const sieges = createQuery(SiegeTrait);

/** `account` in `night`, standing beside the lantern with `bag`. */
function join(night: NightScene, account: string, bag: Materials = {}) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(2, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: account,
        account,
        controlled: character,
    });
    giveMaterials(night.world, player, bag);
    return player;
}

/** Ada's level-3 home with Ben, on a fresh record, both in its ring. */
async function openHome() {
    const night = await openNight({ second: noon, lanterns: [] });
    const record = openWorldRecord(night.world, null, { game: worldGame });
    const lantern = spawnTestLantern(night.world, {
        level: 3 as LanternLevel,
        planter: "ada",
        members: ["ada", "ben"],
        sparks: [Spark.BandOne],
        emptyAtSeconds: readUnixSeconds(night.world) + 2 * 86_400,
        isPrefab: true,
    });
    night.step(0.1);
    const ada = join(night, "ada", { ember: 30, sulfur: 96 });
    const ben = join(night, "ben", { ember: 20 });
    night.step(0.1);
    const put = (player: PlayerEntity, material: Material, count: number) => {
        writeCommand(requireAuthority(night.world), player, {
            command: nightPlugin.commands.putIn,
            payload: { lantern, material, count, from: EmberSource.Any },
        });
        night.step(1 / 60);
    };
    return { night, record, lantern, ada, ben, put };
}

const held = [
    { account: "ada", material: Material.Ember, count: 25 },
    { account: "ben", material: Material.Ember, count: 20 },
    { account: "ada", material: Material.Sulfur, count: 96 },
];

it("stands in the lantern as it was put in, by whom and in which order, and pays for the rise in the next room", async () => {
    const { record, ada, ben, put } = await openHome();
    put(ada, Material.Ember, 25);
    put(ben, Material.Ember, 20);
    put(ada, Material.Sulfur, 96);
    const next = await openNight({ second: noon, lanterns: [] });
    openWorldRecord(next.world, record.read(), { game: worldGame });
    next.step(0.1);
    const home = next.world.queryFirst(lanterns);
    const group = home?.get(LanternTrait)?.group;
    if (!home || !group) throw new Error("No home came back.");
    expect(readPuts(group)).toEqual(held);
    expect(group.get(GroupTrait)?.members).toEqual(["ada", "ben"]);
    const again = join(next, "ada");
    join(next, "ben");
    next.step(0.5);
    writeCommand(requireAuthority(next.world), again, {
        command: nightPlugin.commands.start,
        payload: {
            lantern: home,
            isRise: true,
            difficulty: NightDifficulty.Standard,
            boost: BoostStep.None,
        },
    });
    next.step(1 / 60);
    expect(next.world.queryFirst(sieges)?.get(SiegeTrait)?.level).toBe(4);
    expect(readPuts(group)).toEqual([]);
}, 60_000);

it("gives each payer back their own of a night a restart cut short", async () => {
    const { night, record, lantern, ada, ben, put } = await openHome();
    put(ada, Material.Ember, 25);
    put(ben, Material.Ember, 20);
    put(ada, Material.Sulfur, 96);
    writeCommand(requireAuthority(night.world), ada, {
        command: nightPlugin.commands.start,
        payload: {
            lantern,
            isRise: true,
            difficulty: NightDifficulty.Standard,
            boost: BoostStep.None,
        },
    });
    night.step(1 / 60);
    stepPastReady(night);
    expect(night.world.queryFirst(sieges)?.get(SiegeTrait)?.level).toBe(4);
    const next = await openNight({ second: noon, lanterns: [] });
    openWorldRecord(next.world, record.read(), { game: worldGame });
    const adaBack = join(next, "ada");
    const benBack = join(next, "ben");
    next.step(1);
    expect(readMaterials(next.world, adaBack)).toMatchObject({
        ember: 25,
        sulfur: 96,
    });
    expect(readMaterials(next.world, benBack)).toMatchObject({ ember: 20 });
    expect(next.world.queryFirst(sieges)).toBeUndefined();
}, 60_000);
