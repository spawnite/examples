import type { Ray } from "three";
import type { InstancePlacement } from "@spawnite/engine";
import {
    readTrait,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import models from "../models.json";
import { readCrownReachShare } from "../forest/youngSpruce";
import { smallGrowth, type SmallGrowthKind } from "../forest/forestPlanting";
import { readScenicStub, scenicStub } from "../deep/scenicStub";
import { aimReach, measureShortAim } from "./aim";
import { isValleyDeep } from "./bands";
import { isWithinSwingReach } from "./bite";
import { isInClearing, readHomeClearings } from "./clearing";
import { GatherRefusal, noteOwnRefusal, StrokeTargetTrait } from "./gather";
import { Tool } from "./tool";
import { readWantedTool } from "../woodsman/toolCarry";

//  The small growth a swing refuses: every young spruce and sapling the
//  dressing draws, and the Deep's low snapped stub. None is a node, so the
//  room takes a swing at one as a swing at the air, and the swinger's own
//  page answers it at the stroke's strike with a dull knock and the line
//  that says it is too small to fell, at the spot its press aimed at.
//  Each page keeps the list its own dressing planted.

/** One young tree or sapling as the dressing stands it, or the stub. */
export interface SmallGrowthSpot {
    name: SmallGrowthKind | "snapped-stub";
    x: number;
    /** The ground its foot stands on. */
    y: number;
    z: number;
    /** Metres from its foot to its top. */
    height: number;
    /** Metres from its axis to its bark, which the blade's reach is read
     *  from, as a tree's. */
    bark: number;
    /** Metres from its axis the crosshair meets its boughs within. */
    crown: number;
}

/** The lists of the dressing's planting that hold its small growth. */
export interface SmallGrowthLists {
    growth: Readonly<Record<string, readonly InstancePlacement[]>>;
    regenerationPlacements: Readonly<
        Record<string, readonly InstancePlacement[]>
    >;
}

/** Metres of the crown's reach a young tree is aimed within at most, so a
 *  wide young spruce never takes a click meant for the trunk behind it. */
const crownAimLimit = 1;

const isSmallGrowthKind = (name: string): name is SmallGrowthKind =>
    (smallGrowth as readonly string[]).includes(name);

/** The spot of a copy of `name` at `placement`. */
function readSpot(
    name: SmallGrowthKind,
    { position, scale = 1 }: InstancePlacement,
): SmallGrowthSpot {
    const [x, y, z] = position as readonly [number, number, number];
    const [across, up] =
        typeof scale === "number"
            ? [scale, scale]
            : [
                  (scale as readonly number[])[0],
                  (scale as readonly number[])[1],
              ];
    const model = models[name];
    const height = model.capsule.height * up;
    const trunk = model.collider;
    return {
        name,
        x,
        y,
        z,
        height,
        bark:
            trunk.shape.type === "cylinder"
                ? trunk.shape.radius * across
                : 0.05,
        crown: Math.min(readCrownReachShare(name) * height, crownAimLimit),
    };
}

/** Every young tree of a planting's `lists`. */
export function listSmallGrowthSpots({
    growth,
    regenerationPlacements,
}: SmallGrowthLists): SmallGrowthSpot[] {
    const spots: SmallGrowthSpot[] = [];
    for (const list of [growth, regenerationPlacements])
        for (const [name, copies] of Object.entries(list))
            if (isSmallGrowthKind(name))
                for (const copy of copies) spots.push(readSpot(name, copy));
    return spots;
}

/** Metres a cell of the small growth's index spans. */
const cellSize = 16;

const readCell = (x: number, z: number) =>
    `${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`;

/** The small growth a page keeps, by cell. By world, which goes with its
 *  world. */
const kept = new WeakMap<World, Map<string, SmallGrowthSpot[]>>();

/** Keeps `spots` as `world`'s small growth on a page, until the returned
 *  call. */
export function keepSmallGrowth(
    world: World,
    spots: readonly SmallGrowthSpot[],
) {
    const cells = new Map<string, SmallGrowthSpot[]>();
    for (const spot of spots) {
        const key = readCell(spot.x, spot.z);
        const cell = cells.get(key);
        if (cell) cell.push(spot);
        else cells.set(key, [spot]);
    }
    kept.set(world, cells);
    return () => {
        if (kept.get(world) === cells) kept.delete(world);
    };
}

/** The stub as a spot, where the map stands it. */
function readStubSpot(world: World): SmallGrowthSpot | null {
    if (!isValleyDeep(scenicStub.x, scenicStub.z)) return null;
    const { x, y, z, height, radius } = readScenicStub(world);
    return {
        name: "snapped-stub",
        x,
        y,
        z,
        height,
        bark: radius,
        crown: radius,
    };
}

/** Whether `spot` stands within a swing's reach of `feet` and off every
 *  home's cleared land. */
function isSwingableGrowth(
    world: World,
    spot: SmallGrowthSpot,
    feet: { x: number; z: number },
) {
    return (
        isWithinSwingReach(feet, spot, spot.bark) &&
        (spot.name === "snapped-stub" ||
            !isInClearing(spot.x, spot.z, readHomeClearings(world)))
    );
}

/** What the crosshair's `ray` meets first of the small growth whose bark
 *  stands within a swing's reach of `own`'s feet, and metres along the
 *  ray to it, or null: only an axe's swing takes it, and the growth on a
 *  home's cleared land is gone. */
export function findAimedSmallGrowth(
    world: World,
    ray: Ray,
    own: Entity,
): { spot: SmallGrowthSpot; along: number } | null {
    const feet = own.get(TransformTrait)?.position;
    if (!feet || readWantedTool(own) !== Tool.Axe) return null;
    let best: { spot: SmallGrowthSpot; along: number } | null = null;
    const meet = (spot: SmallGrowthSpot, along: number) => {
        if (along < (best?.along ?? aimReach)) best = { spot, along };
    };
    const stub = readStubSpot(world);
    if (stub && isSwingableGrowth(world, stub, feet))
        meet(stub, measureShortAim(ray, stub, stub.crown, stub.height));
    const cells = kept.get(world);
    if (!cells) return best;
    const column = Math.floor(feet.x / cellSize);
    const row = Math.floor(feet.z / cellSize);
    for (let x = column - 1; x <= column + 1; x++)
        for (let z = row - 1; z <= row + 1; z++)
            for (const spot of cells.get(`${x}:${z}`) ?? [])
                if (isSwingableGrowth(world, spot, feet))
                    meet(
                        spot,
                        measureShortAim(ray, spot, spot.crown, spot.height),
                    );
    return best;
}

/** The small growth each page's own character's free swings aimed at, by
 *  world and by the swing's request id. A note lives while its send is
 *  pending, and once the room takes it, until the stroke of that request
 *  strikes or a later one does. A send the room refuses drops its note, so
 *  a burst of presses at a busy axe never pushes out the one that swung. */
const pressed = new WeakMap<World, Map<Entity, Map<number, SmallGrowthSpot>>>();

/** Notes `spot`, the small growth `own`'s free swing `requestId` aimed at,
 *  which the strike of the stroke that request starts answers. */
export function notePressedGrowth(
    world: World,
    own: Entity,
    requestId: number,
    spot: SmallGrowthSpot,
) {
    const byWorld = pressed.get(world) ?? new Map();
    pressed.set(world, byWorld);
    const noted: Map<number, SmallGrowthSpot> = byWorld.get(own) ?? new Map();
    byWorld.set(own, noted);
    noted.set(requestId, spot);
}

/** Drops the note of `own`'s free swing `requestId`, which started no
 *  stroke. */
export function forgetPressedGrowth(
    world: World,
    own: Entity,
    requestId: number,
) {
    pressed.get(world)?.get(own)?.delete(requestId);
}

/** At a free axe stroke's strike, the small growth the press that started
 *  it aimed at, by the stroke's own press id, where it still stands within
 *  reach, which `own`'s page then says is too small to fell, or null. A
 *  press answers its own stroke once: a turn of the camera during the
 *  wind-up, or a later press the busy axe refused, changes nothing. */
export function refuseSmallGrowth(
    world: World,
    own: Entity,
): SmallGrowthSpot | null {
    const pressId = readTrait(own, StrokeTargetTrait)?.pressId ?? -1;
    const noted = pressed.get(world)?.get(own);
    const spot = noted?.get(pressId) ?? null;
    for (const id of noted?.keys() ?? []) if (id <= pressId) noted?.delete(id);
    const feet = own.get(TransformTrait)?.position;
    if (!spot || !feet || !isSwingableGrowth(world, spot, feet)) return null;
    noteOwnRefusal(world, own, GatherRefusal.SmallGrowth);
    return spot;
}
