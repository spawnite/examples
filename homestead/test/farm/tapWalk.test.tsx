// @vitest-environment node
import { expect } from "vitest";
import { characters } from "@spawnite/engine/characters";
import {
    holdInput,
    PathTrait,
    requireAuthority,
    stepSeconds,
    stepUntil,
    walkTo,
    type Entity,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import homestead from "../../src/maps/homestead.json";
import {
    FarmMap,
    FarmMapTrait,
    readRoadInward,
    requireRoad,
} from "../../src/farm/maps";
import { roadRadius } from "../../src/farm/Road";
import {
    it,
    openFarm,
    openVillage,
    readPosition,
    standAt,
    type Farmyard,
} from "./farmyard";

//  A tap or a click on the ground sends the page's walk command, which the
//  step runs as this walk; these cases read it on the farm's own map, at
//  the rail north of the home plot.

const fence = homestead.props["plot-fence-north"];
const [westX, fenceZ] = fence.position;
const [eastX] = fence.end;
const middleX = (westX + eastX) / 2;
/** North of the rail, and the point tapped just south of it. */
const north = new Vector3(middleX, 1.5, fenceZ - 1.8);
const south = new Vector3(middleX, 1, fenceZ + 1.6);

const isWalking = (entity: Entity) =>
    (entity.get(PathTrait)?.corners.length ?? 0) > 0;

/** The farm, its player's character standing north of the rail. */
async function openNorthOfFence(scene: Parameters<typeof openFarm>[0]) {
    const yard: Farmyard = await openFarm(scene);
    await standAt(yard, [north.x, north.y, north.z]);
    return yard;
}

it("walks the player's character round the end of a fence to the point tapped, and stops there", async ({
    scene,
}) => {
    const { farm, character } = await openNorthOfFence(scene);
    const authority = requireAuthority(farm.world);

    expect(walkTo(authority, south, character).partial).toBe(false);
    //  Where the character crossed the rail's line, read between steps.
    const crossings: number[] = [];
    let last = readPosition(character).clone();
    stepUntil(
        farm,
        () => {
            const now = readPosition(character);
            if (last.z < fenceZ && now.z >= fenceZ)
                crossings.push(
                    last.x +
                        ((now.x - last.x) * (fenceZ - last.z)) /
                            (now.z - last.z),
                );
            last.copy(now);
            return !isWalking(character);
        },
        { maxSeconds: 15 },
    );

    expect(crossings).toHaveLength(1);
    const [crossedAt = middleX] = crossings;
    expect(crossedAt < westX || crossedAt > eastX).toBe(true);
    const { x, z } = readPosition(character);
    expect(Math.hypot(x - south.x, z - south.z)).toBeLessThan(0.5);
    //  It stands once its stop has settled, never pressing on.
    stepSeconds(farm, 0.3);
    last = readPosition(character).clone();
    stepSeconds(farm, 0.5);
    expect(readPosition(character).distanceTo(last)).toBeLessThan(0.05);
}, 60_000);

it("drops the walk the moment the stick moves, and goes where the stick points", async ({
    scene,
}) => {
    const { farm, character } = await openNorthOfFence(scene);
    walkTo(requireAuthority(farm.world), south, character);
    stepSeconds(farm, 0.4);
    expect(isWalking(character)).toBe(true);

    //  The walk heads west round the rail; the stick points east.
    const before = readPosition(character).clone();
    holdInput(farm, characters.inputs.move, { x: 1, y: 0 });
    stepSeconds(farm, 0.5);
    holdInput(farm, characters.inputs.move, { x: 0, y: 0 });

    expect(isWalking(character)).toBe(false);
    expect(readPosition(character).x).toBeGreaterThan(before.x);
    //  The walk does not come back once the stick lets go.
    const released = readPosition(character).clone();
    stepSeconds(farm, 1);
    expect(isWalking(character)).toBe(false);
    expect(readPosition(character).distanceTo(released)).toBeLessThan(0.3);
}, 60_000);

it("keeps the player on the map for a tap just short of a road out, and takes them down the road for a tap on it", async ({
    scene,
}) => {
    const village = await openVillage(scene);
    const { farm, character } = village;
    const road = requireRoad(FarmMap.Village, FarmMap.Farm);
    const [x, y, z] = road.position;
    const [inX, inZ] = readRoadInward(road);
    /** `inward` metres in from the road's middle, toward the map. */
    const readRoadApproachPoint = (inward: number) =>
        new Vector3(x + inX * inward, y, z + inZ * inward);
    await standAt(village, readRoadApproachPoint(6).toArray());
    const authority = requireAuthority(farm.world);
    const readMap = () => farm.world.get(FarmMapTrait)?.map;

    const short = readRoadApproachPoint(roadRadius + 0.6);
    walkTo(authority, short, character);
    stepUntil(farm, () => !isWalking(character), { maxSeconds: 10 });
    stepSeconds(farm, 0.5);
    const { x: shortX, z: shortZ } = readPosition(character);
    expect(Math.hypot(shortX - short.x, shortZ - short.z)).toBeLessThan(0.5);
    expect(readMap()).toBe(FarmMap.Village);

    walkTo(authority, readRoadApproachPoint(0), character);
    stepUntil(farm, () => readMap() === FarmMap.Farm, { maxSeconds: 10 });
}, 60_000);
