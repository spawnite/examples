import { act } from "react";
import {
    findCharacter,
    requireAuthority,
    setTrait,
    stepSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    type Scene,
    type WritableWorld,
} from "@spawnite/engine/testing";
import type { Position } from "@spawnite/engine";
import {
    BuildStageTrait,
    GatherableTrait,
} from "../../src/kits/diorama-village";
import { type FarmItem, isFarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { writeKeptMap } from "../../src/farm/keptLand";
import { MineMilestoneTrait } from "../../src/farm/mine";
import { MineDoor, MineRoom } from "../../src/farm/mineRooms";
import { workingsSpots } from "../../src/maps/mineInsidePlaces";
import { mineMouths } from "../../src/maps/minePlaces";
import { Mine } from "../../src/scenes/Mine";
import { MineInside } from "../../src/scenes/MineInside";
import {
    give,
    loadFarmWorld,
    press,
    readPosition,
    standAt,
    swingSeconds,
} from "./farmyard";
import { findMouth, mouthRules } from "../../src/farm/mineDoors";

//  The mine's tests' yard: the mountainside opened on a farm, a mouth
//  paid open and walked through, and the scene followed across a door.

/** The mountainside opened by its address on a new farm, or on
 *  `record`, its player's character standing at the road's end. */
export async function openMine(scene: Scene, record: unknown = null) {
    const { world, session } = loadFarmWorld(record);
    const farm = await scene(Mine, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    if (!character) throw new Error("no character on the mine");
    return { farm, character, player, session };
}

/** The mountainside, or a room of the inside, with its player. */
export type MineYard = Awaited<ReturnType<typeof openMine>>;

/** A threshold or a landing raised half a metre, where a character
 *  stands. */
export const standing = ([x, y, z]: readonly number[]): Position => [
    x ?? 0,
    (y ?? 0) + 0.5,
    z ?? 0,
];

/** Pays `door`'s mouth's stages from its yard, each past the last hammer
 *  swing. */
export async function openMouth(yard: MineYard, door: MineDoor) {
    const rules = mouthRules[door];
    if (!rules) throw new Error(`the ${door} mouth has no price`);
    give(yard, rules.cost.items, rules.cost.coins);
    await standAt(yard, mineMouths[door].end.position);
    const mouth = findMouth(yard.farm.world, door);
    if (!mouth) throw new Error(`no ${door} mouth`);
    for (let stage = 0; stage < rules.buildStages; stage += 1) {
        stepSeconds(yard.farm, swingSeconds);
        press(yard, mouth);
    }
    stepSeconds(yard.farm, swingSeconds);
    await act(async () => undefined);
}

/** Meets the mine's chapter's steps before the forge, as a save that
 *  stood past them keeps them: a mouth's seam spent, the main door open,
 *  on its site where the mountainside stands and in its kept land
 *  elsewhere, and a seam of the workings spent. */
export function meetWorkings(world: WritableWorld) {
    const authority = requireAuthority(world);
    const stage = mouthRules[MineDoor.Main]?.buildStages ?? 0;
    const mouth = findMouth(world, MineDoor.Main);
    if (mouth) setTrait(authority, mouth, BuildStageTrait, { stage });
    else
        writeKeptMap(authority, world, {
            map: FarmMap.Mine,
            part: {
                cleared: [],
                open: [],
                plots: [],
                workshops: [],
                boards: [],
                residents: [],
                gatherables: [],
                barns: [],
                orchards: [],
                larders: [],
                houses: [],
                mouths: { [MineDoor.Main]: stage },
                jobs: {},
                leftAtSeconds: null,
                leftOnDay: 0,
                settledSeconds: 0,
                report: { stacked: {}, earned: {}, coins: 0 },
                pinned: {},
            },
        });
    setTrait(authority, world, MineMilestoneTrait, {
        isMouthSeamMined: true,
        firstSeams: { [MineRoom.Workings]: workingsSpots.northCopper.id },
    });
}

/** Mounts the scene of the map the world names, as the page's switch
 *  does once a road named it. */
export async function followSwitch(scene: Scene, yard: MineYard) {
    const map = yard.farm.world.get(FarmMapTrait)?.map;
    await yard.farm.unmount();
    const farm = await scene(
        map === FarmMap.MineInside ? MineInside : Mine,
        yard.farm.world,
    );
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(farm.world, yard.player);
    if (!character) throw new Error(`no character on the ${map}`);
    return { ...yard, farm, character };
}

/** Walks through `door`'s mouth into its room. */
export async function walkIn(scene: Scene, yard: MineYard, door: MineDoor) {
    await standAt(yard, standing(mineMouths[door].threshold));
    return followSwitch(scene, yard);
}

/** The distance on the ground from `entity` to `place`. */
export const readGroundDistance = (
    entity: Entity,
    [x, , z]: readonly number[],
) => {
    const at = readPosition(entity);
    return Math.hypot(at.x - (x ?? 0), at.z - (z ?? 0));
};

/** The character's height over the ground's origin. */
export const readHeight = (entity: Entity) =>
    entity.get(TransformTrait)?.position.y ?? NaN;

/** The mine's sources that give `item`, west first. */
export const findSources = ({ farm }: Pick<MineYard, "farm">, item: FarmItem) =>
    [...farm.world.query(GatherableTrait)]
        .filter((entity) => entity.get(GatherableTrait)?.item === item)
        .sort((a, b) => readPosition(a).x - readPosition(b).x);

/** Swings at `source` from its south `times`, a player's pace. */
export async function swingAt(
    yard: Pick<MineYard, "farm" | "character">,
    source: Entity,
    times: number,
) {
    const { x, y, z } = readPosition(source);
    await standAt(yard, [x, y + 0.5, z + 1.5]);
    for (let index = 0; index < times; index++) {
        if (index > 0) stepSeconds(yard.farm, swingSeconds);
        press(yard, source);
    }
}

/** Whether a saved slot holds one of the farm's goods. */
export const isSavedGood = (slot: unknown) =>
    typeof slot === "object" &&
    slot !== null &&
    "item" in slot &&
    typeof slot.item === "string" &&
    isFarmItem(slot.item);

/** The bag's slots in `record`: the one saved `slots` list that holds
 *  the farm's goods, as the engine's bag save files it, apart from the
 *  board's and any other list of slots. */
export function findSavedBag(record: unknown): unknown[] | null {
    if (typeof record !== "object" || record === null) return null;
    if (
        "slots" in record &&
        Array.isArray(record.slots) &&
        record.slots.some(isSavedGood)
    )
        return record.slots;
    for (const value of Object.values(record)) {
        const slots = findSavedBag(value);
        if (slots) return slots;
    }
    return null;
}
