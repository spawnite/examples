import { act } from "react";
import { Vector3 } from "three";
import { expect } from "vitest";
import { holdInput, type Position } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import {
    findCharacter,
    requireAuthority,
    setTrait,
    stepSeconds,
    walkTo,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, type WritableWorld } from "@spawnite/engine/testing";
import { GatherableTrait } from "../../src/kits/diorama-village";
import { CropChoice, FarmCrop } from "../../src/farm/crops";
import {
    findGuideTarget,
    GuideStep,
    GuideTrait,
    readGuideStep,
} from "../../src/farm/guide";
import {
    FarmMap,
    FarmMapTrait,
    readArrival,
    requireRoad,
    RoadGateTrait,
    RoadTrait,
} from "../../src/farm/maps";
import {
    findMarkingMoment,
    GuideMoment,
    guideMoments,
    MomentsTrait,
    readMarkingMoment,
} from "../../src/farm/moments";
import { PlotCropChoiceTrait, PlotTrait } from "../../src/farm/plot";
import type { SavedLand } from "../../src/farm/save";
import { FarmCalendarTrait } from "../../src/farm/weather";
import { treeSeedPrice, woodlotPosition } from "../../src/farm/woodlot";
import { Harbour } from "../../src/scenes/Harbour";
import { Village, villagePlotPosition } from "../../src/scenes/Village";
import {
    chooseCrop,
    expectArrived,
    findAt,
    findLandOwner,
    type Farmyard,
    give,
    it,
    leaveEarlier,
    loadFarmWorld,
    onRoad,
    openMap,
    openResumedFarm,
    openSavedFarm,
    readPosition,
    readRecord,
    repairHouse,
    standAt,
    walkRoad,
    writePatchOpen,
} from "./farmyard";
import { VillageHouse } from "../../src/farm/houses";

//  Map 3, the harbour market town: its road from the village's road south,
//  shut behind a gate until the harbour opens, the arrival at each end,
//  and the harbour's own part of the land save.

const villageToHarbour = onRoad(FarmMap.Village, FarmMap.Harbour);
const harbourToVillage = onRoad(FarmMap.Harbour, FarmMap.Village);

/** The road gate to the harbour on the village, while it stands shut. */
const findGate = ({ farm }: Pick<Farmyard, "farm">) =>
    farm.world
        .query(RoadGateTrait)
        .find((gate) => gate.get(RoadGateTrait)?.to === FarmMap.Harbour);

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

it("walks the village's road south onto the harbour and back, arriving at each road's end facing in", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);

    const harbour = await walkRoad(scene, village, villageToHarbour);

    expect(harbour.map).toBe(FarmMap.Harbour);
    const arrival = requireRoad(FarmMap.Harbour, FarmMap.Village).end;
    expect(readArrival(harbour.farm.world, FarmMap.Harbour)).toEqual(arrival);
    expect(readFacingIn(FarmMap.Harbour, FarmMap.Village)).toBeGreaterThan(0);
    expectArrived(harbour, FarmMap.Village);

    const back = await walkRoad(scene, harbour, harbourToVillage);

    expect(back.map).toBe(FarmMap.Village);
    const villageEnd = requireRoad(FarmMap.Village, FarmMap.Harbour).end;
    expect(readArrival(back.farm.world, FarmMap.Village)).toEqual(villageEnd);
    expect(readFacingIn(FarmMap.Village, FarmMap.Harbour)).toBeGreaterThan(0);
    expectArrived(back, FarmMap.Harbour);
}, 90_000);

it("takes the road back to the village from a harbour opened by its address on a new farm", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const farm = await scene(Harbour, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    if (!character) throw new Error("no character on the harbour");
    expect(world.get(FarmMapTrait)?.opened).not.toContain(FarmMap.Village);

    await standAt({ farm, character }, harbourToVillage);

    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Village,
        requested: FarmMap.Village,
    });
}, 60_000);

it("keeps the road to the harbour shut behind its gate until the harbour opens", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    const { world } = village.farm;
    expect(findGate(village)).toBeDefined();

    await standAt(village, villageToHarbour);
    stepSeconds(village.farm, 1);
    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Village,
        requested: null,
    });

    await standAt(
        village,
        requireRoad(FarmMap.Village, FarmMap.Harbour).end.position,
    );
    openMap(village, FarmMap.Harbour);
    await act(async () => undefined);
    expect(findGate(village)).toBeUndefined();
    await standAt(village, villageToHarbour);

    expect(world.get(FarmMapTrait)?.map).toBe(FarmMap.Harbour);
}, 60_000);

it("keeps the harbour's part through a save, and a load returns the player to the harbour", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    const harbour = await walkRoad(scene, village, villageToHarbour);
    leaveEarlier(harbour, FarmMap.Village, 300);
    const stood = readPosition(harbour.character);
    const record = readRecord(village.session);
    await harbour.farm.unmount();

    const land = findLandOwner(record)?.state as SavedLand;
    expect(land.map).toBe(FarmMap.Harbour);
    expect(land.opened).toContain(FarmMap.Harbour);
    expect(land.maps[FarmMap.Harbour]?.awaySeconds).toBe(0);
    expect(land.maps[FarmMap.Village]?.awaySeconds).toBeGreaterThanOrEqual(300);

    const loaded = await openResumedFarm(scene, record);

    expect(loaded.map).toBe(FarmMap.Harbour);
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Harbour,
        requested: null,
    });
    expect(readPosition(loaded.character).x).toBeCloseTo(stood.x, 1);
    expect(readPosition(loaded.character).z).toBeCloseTo(stood.z, 1);
}, 90_000);

it("counts the harbour's time away once the player leaves it for the village", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    const harbour = await walkRoad(scene, village, villageToHarbour);
    const back = await walkRoad(scene, harbour, harbourToVillage);
    leaveEarlier(back, FarmMap.Harbour, 600);

    const land = findLandOwner(readRecord(village.session))?.state as SavedLand;

    expect(land.map).toBe(FarmMap.Village);
    expect(land.maps[FarmMap.Harbour]?.awaySeconds).toBeGreaterThanOrEqual(600);
}, 90_000);

it("counts no time away for the harbour the player stands on again, through a save and a load", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    const harbour = await walkRoad(scene, village, villageToHarbour);
    const back = await walkRoad(scene, harbour, harbourToVillage);
    leaveEarlier(back, FarmMap.Harbour, 600);
    const again = await walkRoad(scene, back, villageToHarbour);
    leaveEarlier(again, FarmMap.Village, 300);
    stepSeconds(again.farm, 1);

    const record = readRecord(village.session);
    const day = again.farm.world.get(FarmCalendarTrait)?.day;
    const land = findLandOwner(record)?.state as SavedLand;
    expect(land.maps[FarmMap.Harbour]).toMatchObject({
        awaySeconds: 0,
        leftOnDay: day,
    });
    expect(land.maps[FarmMap.Village]?.awaySeconds).toBeGreaterThanOrEqual(300);
    await again.farm.unmount();

    const { world, session } = loadFarmWorld(record);
    const there = await scene(Harbour, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(there, 1);
    await act(async () => undefined);
    const reloaded = findLandOwner(readRecord(session))?.state as SavedLand;
    expect(reloaded.maps[FarmMap.Harbour]?.awaySeconds).toBe(0);
    expect(reloaded.maps[FarmMap.Village]?.awaySeconds).toBeGreaterThanOrEqual(
        300,
    );
}, 120_000);

/** Each place shut from the square: a point past its barrier, and one on
 *  the square's side of the barrier, a metre or two short of it. The bay
 *  is shut by its seawall and the shore, since water is never solid. */
const shutPlaces = [
    { name: "the quay", inside: [27.5, 1, 20], outside: [27.5, 1, 12.6] },
    { name: "the craft street", inside: [14, 1, -15], outside: [14, 1, -7] },
    {
        name: "the hill houses",
        inside: [-26.5, 2, -19],
        outside: [-26.5, 1, -8],
    },
    { name: "the bay", inside: [-5, 0.5, 20], outside: [-5, 1, 10.5] },
] as const;

/** Whether the navmesh walks `character` all the way to `[x, y, z]`: a
 *  whole route, not one cut short by its search's budget, that ends at
 *  the point. A route to a point no route reaches is partial, ending at
 *  the nearest floor. */
function isReachable(
    world: WritableWorld,
    character: Entity,
    [x, y, z]: readonly [number, number, number],
) {
    const route = walkTo(
        requireAuthority(world),
        new Vector3(x, y, z),
        character,
    );
    if (route.refusal !== undefined) return false;
    expect(route.isSearchLimited).toBe(false);
    const last = route.corners.at(-1);
    return (
        !route.partial &&
        last !== undefined &&
        Math.hypot(last.x - x, last.z - z) < 1
    );
}

it("shuts each district and the bay from the square, and walks up to each barrier", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const farm = await scene(Harbour, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    if (!character) throw new Error("no character on the harbour");
    await standAt({ farm, character }, [3, 1.5, 6]);

    const reached = shutPlaces.map(({ name, inside, outside }) => ({
        name,
        inside: isReachable(world, character, inside),
        outside: isReachable(world, character, outside),
    }));

    expect(reached).toEqual(
        shutPlaces.map(({ name }) => ({ name, inside: false, outside: true })),
    );
}, 60_000);

it("keeps a village plot's crop over the road to the harbour, which has no plots, and back", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    chooseCrop(village, village.plot, FarmCrop.Carrot);

    const harbour = await walkRoad(scene, village, villageToHarbour);
    const back = await walkRoad(scene, harbour, harbourToVillage);

    const plot = findAt(back.farm, PlotTrait, villagePlotPosition);
    expect(plot?.get(PlotCropChoiceTrait)?.choice).toBe(CropChoice.Carrot);
}, 90_000);

it("points a farm goal from a harbour opened by its address at the road to the village, the first leg home", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const farm = await scene(Harbour, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 0.5);
    await act(async () => undefined);

    //  A new farm's lane stands held, its goal on the farm.
    expect(readGuideStep(world)).toBe(GuideStep.ClearLane);
    expect(findGuideTarget(world)?.get(RoadTrait)?.to).toBe(FarmMap.Village);
}, 60_000);

it("leads the woodlot's lesson from the harbour to the road to the village, on the way to the farm's seed bin", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    const { world } = village.farm;
    setTrait(requireAuthority(world), world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((moment) => moment !== GuideMoment.Woodlot),
        crop: null,
    });
    await repairHouse(village, VillageHouse.Farmhand);
    await writePatchOpen(village, woodlotPosition);
    for (const spot of world.query(GatherableTrait))
        if (spot.get(GatherableTrait)?.isPlanted)
            setTrait(requireAuthority(world), spot, GatherableTrait, {
                state: "empty",
                waitStartAtSeconds: null,
            });

    const harbour = await walkRoad(scene, village, villageToHarbour);
    give(harbour, {}, treeSeedPrice);
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.Done,
    });
    stepSeconds(harbour.farm, 0.1);
    await act(async () => undefined);

    expect(readMarkingMoment(world)).toBe(GuideMoment.Woodlot);
    expect(findMarkingMoment(world)?.target?.get(RoadTrait)?.to).toBe(
        FarmMap.Village,
    );
}, 90_000);

//  The kit's water is never solid, so the sea's dry edge stands a wall,
//  as a stream's banks do: the beach's shore, a sand shelf at the water,
//  and the pier's outer boards.
it("keeps the character out of the sea off the beach and off the pier's end", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const farm = await scene(Harbour, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    if (!character) throw new Error("no character on the harbour");
    const walks: {
        from: Position;
        move: { x: number; y: number };
        //  Where the walk ends: against the shore's or the pier edge's
        //  wall.
        isAtEdge: (at: { x: number; z: number }) => boolean;
    }[] = [
        //  South over the beach to its shore from z 16.
        {
            from: [-28, 1.5, 14.5],
            move: { x: 0, y: -1 },
            isAtEdge: ({ z }) => z > 15.2 && z < 16,
        },
        //  West along the pier to its end's edge, x 9 to 10.
        {
            from: [12.5, 1.5, 23],
            move: { x: -1, y: 0 },
            isAtEdge: ({ x }) => x > 10 && x < 10.8,
        },
    ];
    for (const { from, move, isAtEdge } of walks) {
        await standAt({ farm, character }, from);
        holdInput(farm, characters.inputs.move, move);
        stepSeconds(farm, 3);
        holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
        const at = readPosition(character);
        expect(
            isAtEdge(at),
            `from ${from.join()}: ${at.toArray().join()}`,
        ).toBe(true);
        expect(at.y, `from ${from.join()}`).toBeGreaterThan(0.9);
    }
}, 60_000);
