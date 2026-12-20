// The Deep's ceiling scenes the population tests share: a band's ceiling,
// the walks' bearing and depth, and two walkers on either side of a camp.
import {
    createQuery,
    measureLength,
    TransformTrait,
    type Entity,
    type TickRate,
} from "@spawnite/engine/core";
import {
    DeepShadeTrait,
    readCellCentre,
    readDeepCell,
    wakeReach,
    type DeepBudget,
} from "../../src/deep/population";
import { Band, readBand } from "../../src/gathering/bands";
import { mapHalfSize } from "../../src/lantern/claims";
import { ShadeTrait } from "../../src/night/shades";
import { pastLine } from "../pastLine";
import { openDeepNight, type DeepNightScene } from "./nightScene";

export const daySecond = 600;
export const deepShades = createQuery(
    DeepShadeTrait,
    ShadeTrait,
    TransformTrait,
);

/** The bearing round the Pine the walks take: south-west, on the forest
 *  edge's dry ground out to its corner's band 4, and outside the wedge. */
export const walkDegrees = 225;

/** Every Deep shade, by its cell. */
export function readShadesByCell(scene: DeepNightScene) {
    const byCell = new Map<number, Entity[]>();
    for (const shade of scene.world.query(deepShades)) {
        const cell = shade.get(DeepShadeTrait)?.cell ?? -1;
        byCell.set(cell, [...(byCell.get(cell) ?? []), shade]);
    }
    return byCell;
}

/** A budget with `band`'s ceiling at `camps` and every other band's past
 *  what a few players wake. */
export function ceilingOf(
    band: Band.First | Band.Second | Band.Third,
    camps: number,
) {
    const ceilings = {
        [Band.First]: 500,
        [Band.Second]: 500,
        [Band.Third]: 500,
        [Band.Fourth]: 500,
    };
    ceilings[band] = camps;
    return { ceilings, fasterRefill: false } satisfies DeepBudget;
}

/** A budget that stands at most `camps` camps in band 1 and none deeper,
 *  so a player's only camps are band 1's: a camp of any band within 60 m
 *  covers a player. */
export function bandOneOnly(camps: number) {
    return {
        ceilings: {
            [Band.First]: camps,
            [Band.Second]: 0,
            [Band.Third]: 0,
            [Band.Fourth]: 0,
        },
        fasterRefill: false,
    } satisfies DeepBudget;
}

/** The cells of `band` whose middles lie within `wakeReach` of `at`. */
export function readCellsInReach(at: { x: number; z: number }, band: Band) {
    const cells = new Set<number>();
    for (let dx = -wakeReach; dx <= wakeReach; dx += 10)
        for (let dz = -wakeReach; dz <= wakeReach; dz += 10) {
            const cell = readDeepCell(at.x + dx, at.z + dz);
            const centre = readCellCentre(cell);
            if (
                measureLength(centre.x - at.x, centre.z - at.z) <= wakeReach &&
                Math.max(Math.abs(centre.x), Math.abs(centre.z)) <=
                    mapHalfSize &&
                readBand(centre.x, centre.z) === band
            )
                cells.add(cell);
        }
    return cells;
}

/** The feet of `character`. */
export function readFeet(character: Entity) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("The character has no place.");
    return { x: feet.x, z: feet.z };
}

/** The cells a shade of `band` stands in. */
export function readStandingCells(scene: DeepNightScene, band: Band) {
    return [...readShadesByCell(scene).keys()].filter((cell) => {
        const centre = readCellCentre(cell);
        return readBand(centre.x, centre.z) === band;
    });
}

/** The seconds the taken-wait tests set, the value the bench pairs read:
 *  the game's own default is none. */
export const testWaitSeconds = 30;

/** A band-1 ceiling of `camps`, with the tests' taken wait. */
export const withWait = (camps: number): DeepBudget => ({
    ...ceilingOf(Band.First, camps),
    takenWaitSeconds: testWaitSeconds,
});

/** Two players in band 1 at a ceiling of one camp, far enough apart that
 *  each camp's nearest player is its own: the keeper by the one standing
 *  camp, `standing`, and the waker by the cell the waker joined in. `place`
 *  stands the keeper and the waker those metres from those cells' middles,
 *  along the line each joined on. */
export async function openTwoWalkers(budget: DeepBudget, tickRate?: TickRate) {
    const scene = await openDeepNight({
        second: daySecond,
        map: "forest-edge",
        budget,
        ...(tickRate !== undefined && { tickRate }),
    });
    const ada = scene.join(
        "ada",
        pastLine(walkDegrees, bandOneDepth).x,
        pastLine(walkDegrees, bandOneDepth).z,
    ).character;
    const bea = scene.join(
        "bea",
        pastLine(walkDegrees + 40, bandOneDepth).x,
        pastLine(walkDegrees + 40, bandOneDepth).z,
    ).character;
    scene.step(2);
    const [standing] = readStandingCells(scene, Band.First);
    if (standing === undefined) throw new Error("No camp stood.");
    const standingAt = readCellCentre(standing);
    const away = (character: Entity) =>
        measureLength(
            readFeet(character).x - standingAt.x,
            readFeet(character).z - standingAt.z,
        );
    const [keeper, waker] = away(ada) < away(bea) ? [ada, bea] : [bea, ada];
    const wakerFeet = readFeet(waker);
    const wokenAt = readCellCentre(readDeepCell(wakerFeet.x, wakerFeet.z));
    const keeperFrom = readFeet(keeper);
    const toward = (
        centre: { x: number; z: number },
        from: { x: number; z: number },
        metres: number,
    ) => {
        const length = measureLength(from.x - centre.x, from.z - centre.z);
        return {
            x: centre.x + ((from.x - centre.x) / length) * metres,
            z: centre.z + ((from.z - centre.z) / length) * metres,
        };
    };
    const place = (keeperAway: number, wakerAway: number) => {
        const one = toward(standingAt, keeperFrom, keeperAway);
        const two = toward(wokenAt, wakerFeet, wakerAway);
        scene.moveTo(keeper, one.x, one.z);
        scene.moveTo(waker, two.x, two.z);
    };
    return { scene, standing, place, keeper, waker };
}

export type Walk = Awaited<ReturnType<typeof openTwoWalkers>>;

/** Steps both walkers, standing where they joined, for 5 s, until neither
 *  holds a cell above the one camp standing, and answers it. Neither
 *  moves, so no camp's shade comes into a player's sight, which would hold
 *  it. */
export function settle(walk: Walk) {
    walk.scene.step(5);
    const stood = readStandingCells(walk.scene, Band.First);
    if (stood.length !== 1) throw new Error(`${stood.length} camps stood.`);
    return { camp: stood[0] };
}

/** 20 m past the line, on the walks' bearing: inside band 1, a third of
 *  its 60 m on the forest edge, where each of the scenes' camps stands
 *  out of the player's sight on the 30 m cells' grid. */
export const bandOneDepth = 20;

/** Degrees round the Pine that move a walker `metres` at `depth`. */
export function degreesFor(metres: number, depth: number) {
    const from = pastLine(walkDegrees, depth);
    const next = pastLine(walkDegrees + 1, depth);
    return metres / measureLength(next.x - from.x, next.z - from.z);
}
