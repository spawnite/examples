import {
    readLocalPlayer,
    readPlayerId,
    type World,
} from "@spawnite/engine/core";
import type { Material, Materials } from "../gathering/resources";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { readLocalHomeLevel } from "../group/view";
import { ladder, readKitDepth } from "../lantern/ladder";
import {
    LadderGift,
    LadderState,
    readLadderRows,
    type LadderGive,
} from "../lantern/ladderRows";
import { findGroupHome } from "../lantern/lantern";
import {
    materialSources,
    readSparkName,
    readSparkSource,
} from "../lantern/needSources";
import { findSparkFor, type Spark } from "../lantern/sparks";
import { readCountedPuts, readHomeBill } from "../lantern/windowState";
import { findRunningSiege } from "../night/homeNight";
import { NightBillTrait } from "../night/setup";
import { SiegeTrait } from "../night/siege";
import { readNightRow } from "../night/table";

//  The ladder screen as plain data: the player's own group's facts read off
//  the world, and from them what a level's panel lists and what the track
//  shows. It reads the rows of `src/lantern/ladderRows.ts` and no other group.

/** A cost that is no material. */
export enum CostKind {
    Spark = "spark",
}

/** What the screen reads of the player's own home, purse and bag. */
export interface LadderFacts {
    /** The home's level, or 0 with no home, packed or planted. */
    homeLevel: number;
    /** What the home's lantern holds toward the next level, of the
     *  players inside its ring. */
    putIn: Materials;
    /** The sparks the group holds. */
    sparks: readonly Spark[];
    /** Whether a rising night is fought at the home now, whose stake has
     *  left the bag. */
    isStaked: boolean;
}

/** One cost of a level, as its row shows it. */
export interface LadderCost {
    key: Material | CostKind;
    name: string;
    /** Where it comes from. */
    source: string;
    needed: number;
    /** How many count toward the next level, never past the need; null at
     *  any other level. */
    putIn: number | null;
    /** How many the next level still lacks. */
    short: number;
    /** Whether the level was reached, so the cost was paid. */
    isPaid: boolean;
}

/** A level's panel. */
export interface LadderPanel {
    level: number;
    state: LadderState;
    costs: readonly LadderCost[];
    /** What the costs' counts are, or null where none is counted. */
    counted: "put in" | null;
    /** The heading over the counts, or null where none is counted. */
    tally: string | null;
    /** Whether the level is reached by planting a lantern. */
    isPlanting: boolean;
    /** The night that raises the home to the level, or null for none. */
    night: { waves: number; isDone: boolean } | null;
    gives: readonly LadderGive[];
}

/** A stretch of the track under one name. */
export interface TrackRegion {
    name: string;
    from: number;
    to: number;
}

const capitalize = (words: string) =>
    words.charAt(0).toUpperCase() + words.slice(1);

/** What the level `level` asks and gives, for a home of `facts`. */
export function readLadderPanel(
    { homeLevel, putIn, sparks, isStaked }: LadderFacts,
    level: number,
): LadderPanel {
    const { asks, gives, state } = readLadderRows(homeLevel)[level - 1];
    const compose = (
        cost: Pick<LadderCost, "key" | "name" | "source" | "needed">,
        count: number,
    ): LadderCost => {
        const putIn =
            state !== LadderState.Next
                ? null
                : isStaked
                  ? cost.needed
                  : Math.min(count, cost.needed);
        return {
            ...cost,
            putIn,
            short: putIn === null ? 0 : cost.needed - putIn,
            isPaid: state === LadderState.Reached,
        };
    };
    const costs: LadderCost[] = asks.stake.map(({ material, name, count }) =>
        compose(
            {
                key: material,
                name,
                source: capitalize(materialSources[material]),
                needed: count,
            },
            putIn[material] ?? 0,
        ),
    );
    //  First, as the rarest: the one need no bag holds.
    if (asks.sparkBand !== 0)
        costs.unshift(
            compose(
                {
                    key: CostKind.Spark,
                    name: readSparkName(asks.sparkBand),
                    source: readSparkSource(asks.sparkBand),
                    needed: 1,
                },
                findSparkFor(sparks, level) === null ? 0 : 1,
            ),
        );
    const counted = costs.every((cost) => cost.putIn === null)
        ? null
        : "put in";
    return {
        level,
        state,
        costs,
        counted,
        tally: counted && `${capitalize(counted)} / needed`,
        isPlanting: !asks.isNightHeld,
        night: asks.isNightHeld
            ? {
                  waves: readNightRow(level).waves.length,
                  isDone: state === LadderState.Reached,
              }
            : null,
        gives,
    };
}

/** The level the screen opens on: the next, or the top once reached. */
export const readOpenLevel = (homeLevel: number) =>
    Math.min(homeLevel + 1, ladder.length);

/** The level `by` steps along the track from `level`, within the 12. */
export const stepLevel = (level: number, by: number) =>
    Math.min(Math.max(level + by, 1), ladder.length);

const grownGifts: readonly LadderGive["key"][] = [
    LadderGift.Light,
    LadderGift.Tank,
];

/** The one or two gifts a level shows on the track: what it opens, or what
 *  grows where it opens nothing. */
export function pickTrackGifts(gives: readonly LadderGive[]): LadderGive[] {
    const opened = gives.filter(({ key }) => !grownGifts.includes(key));
    return (opened.length > 0 ? opened : gives).slice(0, 2);
}

/** The track's stretches, by the depth whose kit each level opens. */
export function listTrackRegions(): TrackRegion[] {
    const regions: TrackRegion[] = [];
    for (const { level } of ladder) {
        const depth = readKitDepth(level);
        const name = depth === 1 ? "The valley and Deep 1" : `Deep ${depth}`;
        const last = regions.at(-1);
        if (last?.name === name) last.to = level;
        else regions.push({ name, from: level, to: level });
    }
    return regions;
}

/** The player's own facts, or null before the page holds its player. The
 *  counts are what the lantern's window shows put in, from the bill the
 *  room sends each member. */
export function readLadderFacts(world: World): LadderFacts | null {
    const player = readLocalPlayer(world);
    if (!player) return null;
    const group = findPlayerGroup(world, readPlayerId(player));
    const record = group?.get(GroupTrait);
    const home = group && findGroupHome(world, group);
    const siege = home ? findRunningSiege(world, home) : undefined;
    const homeLevel = readLocalHomeLevel(world, group) ?? 0;
    return {
        homeLevel,
        putIn: readCountedPuts(
            (record && readHomeBill(player.get(NightBillTrait), record)) ?? {
                spots: [],
                puts: [],
            },
        ),
        sparks: [...(record?.sparks ?? [])],
        isStaked: (siege?.get(SiegeTrait)?.level ?? 0) > homeLevel,
    };
}
