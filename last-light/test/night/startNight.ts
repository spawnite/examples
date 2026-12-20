import { BoostStep } from "../../src/night/boost";
import { EmberSource } from "../../src/gathering/materials";
import {
    findCharacter,
    measureLength,
    readLocalPlayer,
    readUnixSeconds,
    requireAuthority,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import type { WritableWorld } from "@spawnite/engine/testing";
import { GroupTrait } from "../../src/group/group";
import { LanternTrait } from "../../src/lantern/lantern";
import { readCalledNight } from "../../src/lantern/rise";
import type { Material } from "../../src/gathering/resources";
import { NightDifficulty } from "../../src/night/difficulty";
import { readLanternLights } from "../../src/night/lanterns";
import { readMaterials } from "../../src/night/materials";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { readDue } from "../../src/night/deposit";
import { readHoldFreeAtSeconds } from "../../src/night/ringing";
import { readNeed, readPuts } from "../../src/night/setup";

//  A night started as the lantern's window starts it, in one step: the rise
//  where the player can put its whole stake in alone, and a replay
//  otherwise.

/** The home lantern nearest `player`'s feet. */
export function findNearestHome(world: WritableWorld, player: Entity): Entity {
    const feet = findCharacter(world, player)?.get(TransformTrait)?.position;
    if (!feet) throw new Error("findNearestHome: the player has no character.");
    const [nearest] = readLanternLights(world).sort(
        (a, b) =>
            measureLength(a.x - feet.x, a.z - feet.z) -
            measureLength(b.x - feet.x, b.z - feet.z),
    );
    if (!nearest) throw new Error("findNearestHome: no home stands.");
    return nearest.entity;
}

/** Writes the commands that set up and start `lantern`'s night as `player`,
 *  for the next step: the start's request. */
export function writeStart(
    world: WritableWorld,
    player: Entity,
    {
        difficulty = NightDifficulty.Standard,
        lantern = findNearestHome(world, player),
    }: { difficulty?: NightDifficulty; lantern?: Entity } = {},
) {
    const authority = requireAuthority(world);
    const home = lantern.get(LanternTrait)?.group;
    const group = home?.get(GroupTrait);
    if (!group)
        throw new Error("writeStart: the player's home has no group yet.");
    //  What the lantern holds already counts, as on an offer's second start.
    const puts = readPuts(home);
    const due = readDue(
        readNeed(group),
        puts,
        puts.map(({ account }) => account),
    );
    const held = readMaterials(world, player);
    const called = readCalledNight(
        group,
        Object.entries(due).every(
            ([material, count]) => held[material as Material] >= count,
        )
            ? readNeed(group)
            : {},
    );
    const isRise =
        difficulty === NightDifficulty.Standard &&
        called.isRising &&
        (group.level < 2 || !isRiseHeldToday(group, readUnixSeconds(world)));
    writeCommand(authority, player, {
        command: nightPlugin.commands.pickNight,
        payload: { lantern, isRise, difficulty, boost: BoostStep.None },
    });
    for (const [material, count] of Object.entries(isRise ? due : {}) as [
        Material,
        number,
    ][])
        writeCommand(authority, player, {
            command: nightPlugin.commands.putIn,
            payload: { lantern, material, count, from: EmberSource.Any },
        });
    return writeCommand(authority, player, {
        command: nightPlugin.commands.start,
        payload: { lantern, isRise, difficulty, boost: BoostStep.None },
    });
}

/** Writes the start of the page's own player, at the home nearest them. */
export function writeLocalStart(world: WritableWorld) {
    const player = readLocalPlayer(world);
    if (!player) throw new Error("writeLocalStart: the page has no player.");
    return writeStart(world, player);
}

/** Whether `group`'s rise of the day is held, so a start rings its replay. */
const isRiseHeldToday = (
    group: {
        level: number;
        riseHeldAtSeconds: number;
        replayHeldAtSeconds: number;
    },
    nowSeconds: number,
) =>
    readHoldFreeAtSeconds(
        group,
        { level: group.level + 1, isRise: true },
        nowSeconds,
    ) !== null;
