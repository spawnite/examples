import { act } from "react";
import { expect } from "vitest";
import {
    findCharacter,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { cropsOnMap } from "../../src/farm/crops";
import {
    FarmMap,
    FarmMapTrait,
    readArrival,
    requireRoad,
    RoadGateTrait,
} from "../../src/farm/maps";
import { type SavedLand } from "../../src/farm/save";
import { Harbour } from "../../src/scenes/Harbour";
import { Mine } from "../../src/scenes/Mine";
import { Village } from "../../src/scenes/Village";
import {
    expectArrived,
    findLandOwner,
    type Farmyard,
    it,
    leaveEarlier,
    loadFarmWorld,
    onRoad,
    openMap,
    openResumedFarm,
    openSavedFarm,
    readRecord,
    standAt,
    walkRoad,
} from "./farmyard";

//  Map 4, the mountain mine: its road north from the harbour's craft
//  street, shut behind a gate until the mine opens, the arrival at each
//  end, and the mine's own part of the land save.

const villageToHarbour = onRoad(FarmMap.Village, FarmMap.Harbour);
const harbourToMine = onRoad(FarmMap.Harbour, FarmMap.Mine);
const mineToHarbour = onRoad(FarmMap.Mine, FarmMap.Harbour);

/** The road gate to the mine on the harbour, while it stands shut. */
const findGate = ({ farm }: Pick<Farmyard, "farm">) =>
    farm.world
        .query(RoadGateTrait)
        .find((gate) => gate.get(RoadGateTrait)?.to === FarmMap.Mine);

/** How far the way the character faces at the road's end on `map` points
 *  away from the road, into the map: above 0 where it faces in. Facing
 *  turns about up from north, so it looks along (-sin, -cos). */
function readFacingIn(map: FarmMap, toward: FarmMap) {
    const road = requireRoad(map, toward);
    const { facing, position } = road.end;
    return (
        -Math.sin(facing) * (position[0] - road.position[0]) -
        Math.cos(facing) * (position[2] - road.position[2])
    );
}

/** The harbour, reached from a new farm's village by its road. */
async function openHarbour(scene: Parameters<typeof openSavedFarm>[0]) {
    const village = await openSavedFarm(scene, null, Village);
    const harbour = await walkRoad(scene, village, villageToHarbour);
    return { village, harbour };
}

it("walks the craft street's road onto the mine and back, arriving at each road's end facing in", async ({
    scene,
}) => {
    const { harbour } = await openHarbour(scene);

    const mine = await walkRoad(scene, harbour, harbourToMine);

    expect(mine.map).toBe(FarmMap.Mine);
    const arrival = requireRoad(FarmMap.Mine, FarmMap.Harbour).end;
    expect(readArrival(mine.farm.world, FarmMap.Mine)).toEqual(arrival);
    expect(readFacingIn(FarmMap.Mine, FarmMap.Harbour)).toBeGreaterThan(0);
    expectArrived(mine, FarmMap.Harbour);

    const back = await walkRoad(scene, mine, mineToHarbour);

    expect(back.map).toBe(FarmMap.Harbour);
    const harbourEnd = requireRoad(FarmMap.Harbour, FarmMap.Mine).end;
    expect(readArrival(back.farm.world, FarmMap.Harbour)).toEqual(harbourEnd);
    expect(readFacingIn(FarmMap.Harbour, FarmMap.Mine)).toBeGreaterThan(0);
    expectArrived(back, FarmMap.Mine);
}, 120_000);

it("takes the road back to the harbour from a mine opened by its address on a new farm", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const farm = await scene(Mine, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    if (!character) throw new Error("no character on the mine");
    expect(world.get(FarmMapTrait)?.opened).not.toContain(FarmMap.Harbour);

    await standAt({ farm, character }, mineToHarbour);

    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Harbour,
        requested: FarmMap.Harbour,
    });
}, 60_000);

it("keeps the road to the mine shut behind its gate until the mine opens", async ({
    scene,
}) => {
    const { harbour } = await openHarbour(scene);
    const { world } = harbour.farm;
    expect(findGate(harbour)).toBeDefined();

    await standAt(harbour, harbourToMine);
    stepSeconds(harbour.farm, 1);
    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Harbour,
        requested: null,
    });

    await standAt(
        harbour,
        requireRoad(FarmMap.Harbour, FarmMap.Mine).end.position,
    );
    openMap(harbour, FarmMap.Mine);
    await act(async () => undefined);
    expect(findGate(harbour)).toBeUndefined();
    await standAt(harbour, harbourToMine);

    expect(world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);
}, 90_000);

it("keeps the mine's part through a save, and a load returns the player to the mine", async ({
    scene,
}) => {
    const { village, harbour } = await openHarbour(scene);
    const mine = await walkRoad(scene, harbour, harbourToMine);
    leaveEarlier(mine, FarmMap.Harbour, 300);
    const record = readRecord(village.session);
    await mine.farm.unmount();

    const land = findLandOwner(record)?.state as SavedLand;
    expect(land.map).toBe(FarmMap.Mine);
    expect(land.opened).toContain(FarmMap.Mine);
    expect(land.maps[FarmMap.Mine]?.awaySeconds).toBe(0);
    expect(land.maps[FarmMap.Harbour]?.awaySeconds).toBeGreaterThanOrEqual(300);

    const loaded = await openResumedFarm(scene, record);

    expect(loaded.map).toBe(FarmMap.Mine);
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Mine,
        requested: null,
    });
    expect(loaded.character).toBeDefined();
}, 120_000);

it("takes no crops on the mine, which has no plots", () => {
    expect(cropsOnMap[FarmMap.Mine]).toEqual([]);
});

//  The harbour's own scene must stand the gate: a page opened on the
//  harbour by its address shows it too.
it("stands the mine's gate on a harbour opened by its address", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const farm = await scene(Harbour, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 0.5);
    await act(async () => undefined);

    expect(findGate({ farm })).toBeDefined();
}, 60_000);
