import {
    createQuery,
    findCharacter,
    HealthTrait,
    measureLength,
    PlayerTrait,
    readEach,
    readTickIndex,
    readWorldTick,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Band, readBand } from "../gathering/bands";
import { readCommonQuarry } from "../night/beat";
import { ShadeKind, ShadeTrait } from "../night/shades";
import {
    DeepCellsTrait,
    deepCellSize,
    DeepShadeState,
    DeepShadeTrait,
    readCellCentre,
    readDeepCell,
    wakeReach,
} from "./population";
import { guardCell } from "./traits";

//  How often a player meets the Deep's camps and empties them, as a bench
//  reads it to weigh the faster refill: a read of the world, never a part
//  of the Deep's rule.

/** The Deep's encounters in bands 1 to 4, by band at index band less one,
 *  since a world was first read. `met` counts each standing camp, one a
 *  living shade stands in, whose middle came within `wakeReach` of a
 *  player, once a player until the camp stops standing. `found` counts the
 *  same, once a player until the camp stops standing with the player out
 *  of its reach, so a camp the ceiling took away and stood again beside a
 *  player who stayed is not found anew: met less its turnover. `cleared`
 *  counts each camp as it is emptied of its last shade. `stood` counts each
 *  camp as it starts standing, so its rise is the ceilings' turnover. The
 *  rest read the last step alone: `nearby`, each player's standing camps
 *  within `wakeReach`, summed over the `players` read; `bare`, the players
 *  with none; `chasing`, the Deep's shades chasing a player; and `hunted`,
 *  the players at least one of them chases. */
export interface DeepEncounters {
    met: number[];
    found: number[];
    cleared: number[];
    stood: number[];
    nearby: number;
    players: number;
    bare: number;
    chasing: number;
    hunted: number;
}

/** One world's running counts, and what they were read from: the tick
 *  they were last counted at, the players each standing camp has met, the
 *  camps each player has found, and the camps that stand emptied. Both key on the player rather than the
 *  character, so a player's new body meets and finds nothing anew. */
interface EncounterTally {
    counts: DeepEncounters;
    tick: number;
    /** The camps that stood at the last read. */
    stoodBefore: Set<number>;
    metBy: Map<number, Set<Entity>>;
    foundBy: Map<Entity, Set<number>>;
    emptied: Set<number>;
}

//  An entity is a number, so the world is the weak key.
const tallies = new WeakMap<World, EncounterTally>();
//  The cells a living shade stands in at a read.
const standing = new Set<number>();
const centre = { x: 0, z: 0 };
//  The characters a Deep shade chases at a read.
const chased = new Set<Entity>();
const deepShades = createQuery(DeepShadeTrait, ShadeTrait, HealthTrait);
const players = createQuery(PlayerTrait);

/** The band of cell `cell`'s middle where it is one of 1 to 4, a Deep
 *  shade's, else undefined. */
function readDeepBand(cell: number) {
    readCellCentre(cell, centre);
    const band = readBand(centre.x, centre.z);
    return band >= Band.First ? band : undefined;
}

/** The Deep's encounters in `world` since its first read, counted once a
 *  tick, so a bench that reads every step counts an approach or a camp
 *  that lasts one step. The record is the world's own, so a caller copies
 *  what it keeps. */
export function readDeepEncounters(world: World): Readonly<DeepEncounters> {
    const tick = readTickIndex(readWorldTick(world));
    let tally = tallies.get(world);
    if (!tally) {
        tally = {
            counts: {
                met: [0, 0, 0, 0],
                found: [0, 0, 0, 0],
                cleared: [0, 0, 0, 0],
                stood: [0, 0, 0, 0],
                nearby: 0,
                players: 0,
                bare: 0,
                chasing: 0,
                hunted: 0,
            },
            tick: -Infinity,
            stoodBefore: new Set(),
            metBy: new Map(),
            foundBy: new Map(),
            emptied: new Set(),
        };
        tallies.set(world, tally);
    }
    //  A bench's six counters read it six times a step.
    if (tick === tally.tick) return tally.counts;
    tally.tick = tick;
    countMet(world, tally);
    countCleared(world, tally);
    return tally.counts;
}

/** Counts each standing camp within `wakeReach` of a player that has not
 *  met that player since it stood, and each the player has not found since
 *  it last stood with the player out of reach; forgets the players of each
 *  camp that no longer stands, and the camps a player found that no longer
 *  stand with the player out of their reach. */
function countMet(world: World, tally: EncounterTally) {
    const { counts, metBy, foundBy, stoodBefore } = tally;
    standing.clear();
    chased.clear();
    counts.chasing = 0;
    readEach(world, deepShades, ([shade, { kind }, health], entity) => {
        //  A site's guard is its site's, not a Deep camp, as the census
        //  reads it: its shared cell id would band as a far cell.
        if (
            shade.cell === guardCell ||
            kind === ShadeKind.Watcher ||
            health.current <= 0
        )
            return;
        standing.add(shade.cell);
        if (shade.state !== DeepShadeState.Chasing) return;
        counts.chasing++;
        const target = readCommonQuarry(entity);
        if (target) chased.add(target);
    });
    for (const cell of standing) {
        if (stoodBefore.has(cell)) continue;
        const band = readDeepBand(cell);
        if (band !== undefined) counts.stood[band - 1]++;
    }
    stoodBefore.clear();
    for (const cell of standing) stoodBefore.add(cell);
    counts.nearby = 0;
    counts.players = 0;
    counts.bare = 0;
    counts.hunted = 0;
    for (const cell of metBy.keys())
        if (!standing.has(cell)) metBy.delete(cell);
    for (const player of foundBy.keys())
        if (!player.isAlive()) foundBy.delete(player);
    readEach(world, players, (_, player) => {
        const character = findCharacter(world, player);
        const feet = character?.get(TransformTrait)?.position;
        if (!character || !feet) return;
        counts.players++;
        if (chased.has(character)) counts.hunted++;
        const nearbyBefore = counts.nearby;
        let found = foundBy.get(player);
        if (!found) foundBy.set(player, (found = new Set()));
        for (const cell of found) {
            if (standing.has(cell)) continue;
            readCellCentre(cell, centre);
            if (measureLength(centre.x - feet.x, centre.z - feet.z) > wakeReach)
                found.delete(cell);
        }
        const from = Math.floor((feet.x - wakeReach) / deepCellSize);
        const to = Math.floor((feet.x + wakeReach) / deepCellSize);
        const fromRow = Math.floor((feet.z - wakeReach) / deepCellSize);
        const toRow = Math.floor((feet.z + wakeReach) / deepCellSize);
        for (let column = from; column <= to; column++)
            for (let row = fromRow; row <= toRow; row++) {
                const cell = readDeepCell(
                    (column + 0.5) * deepCellSize,
                    (row + 0.5) * deepCellSize,
                );
                if (!standing.has(cell)) continue;
                readCellCentre(cell, centre);
                if (
                    measureLength(centre.x - feet.x, centre.z - feet.z) >
                    wakeReach
                )
                    continue;
                const band = readDeepBand(cell);
                if (band === undefined) continue;
                counts.nearby++;
                if (!found.has(cell)) {
                    found.add(cell);
                    counts.found[band - 1]++;
                }
                let met = metBy.get(cell);
                if (!met) metBy.set(cell, (met = new Set()));
                if (met.has(player)) continue;
                met.add(player);
                counts.met[band - 1]++;
            }
        if (counts.nearby === nearbyBefore) counts.bare++;
    });
}

/** Counts each camp whose record turned emptied since the last read, and
 *  forgets each that refilled. */
function countCleared(world: World, { counts, emptied }: EncounterTally) {
    const cells = world.get(DeepCellsTrait)?.cells;
    for (const cell of emptied)
        if (!cells?.get(cell)?.isEmptied) emptied.delete(cell);
    if (!cells) return;
    for (const [cell, owed] of cells) {
        if (!owed.isEmptied || emptied.has(cell)) continue;
        emptied.add(cell);
        const band = readDeepBand(cell);
        if (band !== undefined) counts.cleared[band - 1]++;
    }
}
