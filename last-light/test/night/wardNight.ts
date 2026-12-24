import { createHash } from "node:crypto";
import { expect, onTestFinished } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    HealthTrait,
    readTickRate,
    requireAuthority,
    writeCommand,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    captureWorldForTest,
    restoreWorldForTest,
    spawnBareCharacter,
    type WorldCheckpointForTest,
} from "@spawnite/engine/testing";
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
import {
    mountNight,
    type CloseKeeper,
    type NightOptions,
    type NightScene,
} from "./scene";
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

/** Plays `night` past its sieges' leads: the bell's own, then the first
 *  night's card where one waits for it. */
export function playToFirstWave(night: NightScene) {
    night.step(bellLeadSeconds);
    const isWaiting = night.world
        .query(SiegeTrait)
        .some((siege) => siege.get(SiegeTrait)?.stage === SiegeStage.Ready);
    if (isWaiting) night.step(nightCardLeadSeconds - bellLeadSeconds);
}

/** The first waves the running file's cases played to, each by the state
 *  its night left the bell in. */
const firstWaves = {
    file: "",
    byBell: new Map<string, WorldCheckpointForTest>(),
};

/** Every byte of `checkpoint` as one short name. */
function nameCheckpoint({
    image,
    blobs,
    tick: atTick,
    schedule,
}: WorldCheckpointForTest) {
    const hash = createHash("sha256");
    hash.update(JSON.stringify([image, atTick, schedule]));
    for (const name of Object.keys(blobs).sort())
        hash.update(name).update(blobs[name]);
    return hash.digest("hex");
}

/** Stands `night` at its first wave, as `playToFirstWave` plays it there,
 *  and answers whether it was restored. The first case of a file to leave
 *  the bell in a state plays its lead and keeps the wave it reaches, and a
 *  later case that leaves it in the same state, to the byte, restores that
 *  wave into its own world. A state no case left it in is played, so a
 *  case that sets anything of its own in the world before the wave never
 *  meets another's. Only what the world holds counts: a case that sets a
 *  spy or a module's state before the wave calls `playToFirstWave`. */
export function stepToFirstWave(night: NightScene): boolean {
    const file = expect.getState().testPath ?? "";
    if (firstWaves.file !== file) {
        firstWaves.file = file;
        firstWaves.byBell.clear();
    }
    const bell = nameCheckpoint(captureWorldForTest(night.world));
    const wave = firstWaves.byBell.get(bell);
    if (!wave) {
        playToFirstWave(night);
        firstWaves.byBell.set(bell, captureWorldForTest(night.world));
        return false;
    }
    const { problems } = restoreWorldForTest(night.world, wave);
    if (problems.length > 0)
        throw new Error(`The first wave's restore: ${problems.join(" ")}`);
    return true;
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
        keepClose = (close) => onTestFinished(close),
    }: Pick<NightOptions, "map" | "role" | "level"> & {
        isInLead?: boolean;
        access?: SiegeAccess;
        /** What the test sets on its players before the bell. */
        beforeStart?: (
            players: readonly PlayerEntity[],
            world: NightScene["world"],
        ) => void;
        /** Takes the night's close; the case's end closes it where left
         *  out. */
        keepClose?: CloseKeeper;
    } = {},
) {
    const night = await mountNight(
        { second: nightStart + 1, lanterns, map, role, level },
        keepClose,
    );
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
