import { Vector3 } from "three";
import {
    addOrSetTrait,
    HealthTrait,
    readTickRate,
    requireAuthority,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { Material } from "../../src/gathering/kinds";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { night as nightPlugin } from "../../src/night/night.plugin";
import { SiegeAccess, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { LessonsSeenTrait } from "../../src/hud/lessons";
import { nightCardLeadSeconds, nightCardMark } from "../../src/night/nightCard";
import { readLanternLights } from "../../src/night/lanterns";
import { bellLeadSeconds } from "../../src/night/table";
import { readRiseCost } from "../../src/gathering/resources";
import { giveMaterials } from "./saveFixture";
import { openNight, type NightOptions, type NightScene } from "./scene";
import { writeStart } from "./startNight";

//  A ward night round the post at the origin, opened, its players on its
//  card and rung, stepped to its first wave, as the embers' tests open
//  it.

const nightStart = cycleSeconds - nightSeconds;

/** A player whose character stands at `x`, `z`. */
export function joinPlayer(night: NightScene, name: string, x: number, z = 0) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, z),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
}

/** Steps `night` past its sieges' leads: the bell's own, then the first
 *  night's card where one waits for it. */
export function stepToFirstWave(night: NightScene) {
    night.step(bellLeadSeconds);
    const isWaiting = night.world
        .query(SiegeTrait)
        .some((siege) => siege.get(SiegeTrait)?.stage === SiegeStage.Ready);
    if (isWaiting) night.step(nightCardLeadSeconds - bellLeadSeconds);
}

/** Marks each of `players` as having seen the first night's card, as a
 *  keeper past their first night has, for an `openWardNight` whose case is
 *  the bell's own lead: its `beforeStart`. */
export function seeNightCard(
    players: readonly PlayerEntity[],
    world: NightScene["world"],
) {
    for (const player of players)
        addOrSetTrait(requireAuthority(world), player, LessonsSeenTrait, {
            seen: [nightCardMark],
        });
}

export const tick = (night: NightScene) =>
    night.step(1 / readTickRate(night.world));

/** Opens a ward night for `defenders` round the post at the origin, each
 *  enrolled with wood in the bag, and steps to its first wave. A
 *  `level` stands the lantern there, so its bell calls the night to the
 *  level above, staked by the first player. */
export async function openWardNight(
    defenders = 1,
    lanterns: readonly (readonly [number, number])[] = [[0, 0]],
    {
        isInLead = false,
        access = SiegeAccess.Open,
        map,
        role,
        level,
        beforeStart,
    }: Pick<NightOptions, "map" | "role" | "level"> & {
        isInLead?: boolean;
        access?: SiegeAccess;
        /** What the test sets on its players before the bell. */
        beforeStart?: (
            players: readonly PlayerEntity[],
            world: NightScene["world"],
        ) => void;
    } = {},
) {
    const night = await openNight({
        second: nightStart + 1,
        lanterns,
        map,
        role,
        level,
    });
    const players = Array.from({ length: defenders }, (_, index) => {
        const angle = (index / defenders) * Math.PI * 2;
        const player = joinPlayer(
            night,
            `p${index}`,
            2 * Math.cos(angle),
            2 * Math.sin(angle),
        );
        giveMaterials(night.world, player, { [Material.Wood]: 20 });
        //  The ringer stakes a rise past the first night's.
        if (index === 0 && level !== undefined)
            giveMaterials(night.world, player, readRiseCost(level + 1));
        return player;
    });
    const authority = requireAuthority(night.world);
    //  The night opened, and each other player on its card before the
    //  first rings it, so the bell lists them all.
    const post = readLanternLights(night.world).find(
        ({ x, z }) => Math.abs(x) < 0.1 && Math.abs(z) < 0.1,
    );
    if (post && access === SiegeAccess.Open) {
        writeCommand(authority, players[0], {
            command: nightPlugin.commands.openNight,
            payload: { lantern: post.entity, isOpen: true },
        });
        tick(night);
    }
    for (const player of players.slice(1)) {
        writeCommand(authority, player, {
            command: nightPlugin.commands.enrol,
            payload: {},
        });
        tick(night);
    }
    beforeStart?.(players, night.world);
    writeStart(night.world, players[0]);
    tick(night);
    if (!isInLead) stepToFirstWave(night);
    return { night, players };
}
