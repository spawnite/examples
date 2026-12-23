// @vitest-environment node
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { expect } from "vitest";
import { FarmCrop, CropChoice } from "../../../src/farm/crops";
import { hillPlaces, islaPlaces } from "../../../src/farm/days";
import { readFarmHours } from "../../../src/farm/farmHours";
import { FarmItem } from "../../../src/farm/items";
import { VillagerJob } from "../../../src/farm/jobs";
import { readJobLayout } from "../../../src/farm/jobLayouts";
import {
    countMapGoods,
    MapGoodKind,
    readGoodWaypoint,
    readMapGoods,
    type MapGood,
} from "../../../src/farm/worldMap/mapGoods";
import { FarmMap } from "../../../src/farm/maps";
import { MineFindsTrait } from "../../../src/farm/mineFinds";
import { readGeodeKey } from "../../../src/farm/mineInside";
import { MineRoom } from "../../../src/farm/mineRooms";
import { orchardSpots } from "../../../src/farm/orchard";
import {
    quayRules,
    shipOrders,
    shipRules,
    type DockedShip,
} from "../../../src/farm/quay";
import { createEmptySavedJob } from "../../../src/farm/save";
import { readPlaceKey } from "../../../src/farm/villagePatches";
import { harbourMeadowTrees } from "../../../src/maps/harbourPlaces";
import { geodeSpots, readRoomPoint } from "../../../src/maps/mineInsidePlaces";
import { mineQuarry, mineSeams } from "../../../src/maps/minePlaces";
import { villagePlots } from "../../../src/scenes/Village";
import {
    it,
    loadFarmWorld,
    openFarm,
    readPosition,
    readRecord,
    ripen,
    sow,
} from "../farmyard";
import { createEmptySavedMap, readLand } from "../landYard";

//  One reader of what each map holds, for the world map's chips and its
//  card's marks: the live tables on the map the player stands on, the
//  kept land on a map they left, and the map's own spots on one they have
//  never stood on.

const countOf = (goods: readonly MapGood[], kind: MapGoodKind, item?: string) =>
    goods.filter((good) => good.kind === kind && (!item || good.item === item))
        .length;

it("reads the map the player stands on from its live tables, a sown plot by its crop and ripeness", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    const before = readMapGoods(world, FarmMap.Farm);
    expect(countOf(before, MapGoodKind.Tree, FarmItem.Wood)).toBe(3);
    expect(countOf(before, MapGoodKind.Rock, FarmItem.Stone)).toBe(2);
    expect(countOf(before, MapGoodKind.Crop)).toBe(0);

    await sow(yard);
    const { x, z } = readPosition(yard.plot);
    const sown = readMapGoods(world, FarmMap.Farm).find(
        (good) => good.kind === MapGoodKind.Crop,
    );
    expect(sown).toMatchObject({ x, z, isReady: false });

    await ripen(yard);
    const ripe = readMapGoods(world, FarmMap.Farm).find(
        (good) => good.kind === MapGoodKind.Crop,
    );
    expect(ripe?.isReady).toBe(true);
    expect(ripe?.arrivalRadius).toBeGreaterThan(2);
});

it("reads a map the player left from its kept land: its plots, its bare trees left out, its workers at their doors and the ship at the quay", () => {
    const { record, hours } = loadFarmWorldRecord();
    const plot = villagePlots[0].position;
    const bare = orchardSpots[0].position;
    const land = readLand(record);
    land.opened = [FarmMap.Village, FarmMap.Harbour];
    land.maps[FarmMap.Village] = {
        ...createEmptySavedMap(),
        plots: [
            {
                at: readPlaceKey(plot[0], plot[2]),
                state: "ripe",
                planted: 1,
                crop: FarmCrop.Carrot,
                waitedSeconds: null,
                watered: null,
                wateredSecondsAgo: null,
                choice: CropChoice.Auto,
            },
        ],
        orchards: [
            {
                at: readPlaceKey(bare[0], bare[2]),
                fruit: 0,
                regrownSeconds: 4,
            },
        ],
    };
    land.maps[FarmMap.Harbour] = keepQuay({
        dockedAtHours: hours - shipRules.arriveHours,
        sailedAtHours: null,
    });
    //  Isla's job is the workings', and her home the harbour's.
    land.maps[FarmMap.MineInside] = {
        ...createEmptySavedMap(),
        jobs: {
            [VillagerJob.Mine]: { ...createEmptySavedJob(), working: true },
        },
    };
    const { world } = loadFarmWorld(record);

    const village = readMapGoods(world, FarmMap.Village);
    expect(village.filter((good) => good.kind === MapGoodKind.Crop)).toEqual([
        expect.objectContaining({
            item: FarmItem.Carrot,
            x: Number(plot[0].toFixed(2)),
            z: Number(plot[2].toFixed(2)),
            isReady: true,
        }),
    ]);
    expect(countOf(village, MapGoodKind.Fruit)).toBe(orchardSpots.length - 1);

    const harbour = readMapGoods(world, FarmMap.Harbour);
    const berth = readJobLayout(FarmMap.Harbour)?.berth;
    expect(harbour.filter((good) => good.kind === MapGoodKind.Ship)).toEqual([
        expect.objectContaining({ x: berth?.[0], z: berth?.[2] }),
    ]);
    const doorOf = ({ at: [x, , z] }: { at: readonly number[] }) =>
        expect.objectContaining({ x, z });
    expect(harbour.filter((good) => good.kind === MapGoodKind.Worker)).toEqual(
        expect.arrayContaining([
            doorOf(hillPlaces.corinHome),
            doorOf(islaPlaces.home),
        ]),
    );
    expect(countOf(harbour, MapGoodKind.Worker)).toBe(2);
    expect(
        countOf(readMapGoods(world, FarmMap.MineInside), MapGoodKind.Worker),
    ).toBe(0);
    expect(countOf(harbour, MapGoodKind.Tree)).toBe(harbourMeadowTrees.length);
    world.destroy();
});

it("shows the ship only while it lies at the berth, not coming in, leaving, gone or past its sailing hour while the harbour stood unmounted", () => {
    const { record, hours } = loadFarmWorldRecord();
    const shipsWhen = (ship: KeptShip) => {
        const land = readLand(record);
        land.opened = [FarmMap.Harbour];
        land.maps[FarmMap.Harbour] = keepQuay(ship);
        const { world } = loadFarmWorld(record);
        const ships = countOf(
            readMapGoods(world, FarmMap.Harbour),
            MapGoodKind.Ship,
        );
        world.destroy();
        return ships;
    };
    const docked = hours - shipRules.arriveHours;
    expect(shipsWhen({ dockedAtHours: hours, sailedAtHours: null })).toBe(0);
    expect(shipsWhen({ dockedAtHours: docked, sailedAtHours: null })).toBe(1);
    expect(shipsWhen({ dockedAtHours: docked, sailedAtHours: hours })).toBe(0);
    expect(
        shipsWhen({
            dockedAtHours: docked,
            sailedAtHours: hours - shipRules.leaveHours,
        }),
    ).toBe(0);
    //  Its sailing hour passed while the player stood elsewhere, so the
    //  kept ship never sailed.
    expect(
        shipsWhen({
            dockedAtHours: docked,
            sailedAtHours: null,
            sailsAtHours: hours,
        }),
    ).toBe(0);
});

it("reads the mine interior's geode of the day where it stands, and leaves a spent one out", () => {
    const { record } = loadFarmWorldRecord();
    const [whole] = geodeSpots[MineRoom.Gallery];
    const [spent] = geodeSpots[MineRoom.Workings];
    const land = readLand(record);
    land.maps[FarmMap.MineInside] = {
        ...createEmptySavedMap(),
        gatherables: [
            {
                at: `node:${readGeodeKey(MineRoom.Workings, 0)}`,
                state: "depleted",
                hits: 0,
                waitedSeconds: 0,
            },
        ],
    };
    const { world } = loadFarmWorld(record);
    setTrait(requireAuthority(world), world, MineFindsTrait, {
        geodes: {
            [MineRoom.Gallery]: { spot: whole.id, placedOnDay: 0 },
            [MineRoom.Workings]: { spot: spent.id, placedOnDay: 0 },
        },
    });
    const [x, , z] = readRoomPoint(MineRoom.Gallery, whole.cell, whole.height);
    const geodes = readMapGoods(world, FarmMap.MineInside).filter(
        (good) => good.kind === MapGoodKind.Geode,
    );
    expect(geodes).toEqual([expect.objectContaining({ item: null, x, z })]);
    world.destroy();
});

it("reads a map the player has never stood on from its own spots, every one whole", () => {
    const { world } = loadFarmWorld(null);
    const mine = readMapGoods(world, FarmMap.Mine);
    expect(mine).toHaveLength(mineSeams.length + mineQuarry.length);
    expect(mine.every((good) => good.isReady)).toBe(true);
    const [seam] = mineSeams;
    expect(mine).toContainEqual(
        expect.objectContaining({
            kind: MapGoodKind.Vein,
            x: seam.position[0],
            y: seam.position[1],
            z: seam.position[2],
        }),
    );
    expect(readMapGoods(world, FarmMap.MineInside).length).toBeGreaterThan(0);
    world.destroy();
});

it("counts goods by their picture, crops first and the ship last, a growing crop not yet", () => {
    const at = { x: 0, z: 0, arrivalRadius: 2, isReady: true };
    const counts = countMapGoods([
        { ...at, kind: MapGoodKind.Ship, item: null },
        { ...at, kind: MapGoodKind.Rock, item: FarmItem.Stone },
        { ...at, kind: MapGoodKind.Crop, item: FarmItem.Wheat },
        { ...at, kind: MapGoodKind.Crop, item: FarmItem.Wheat, isReady: false },
        { ...at, kind: MapGoodKind.Worker, item: null },
    ]);
    expect(counts).toEqual([
        { kind: MapGoodKind.Crop, item: FarmItem.Wheat, count: 1 },
        { kind: MapGoodKind.Rock, item: FarmItem.Stone, count: 1 },
        { kind: MapGoodKind.Worker, item: null, count: 1 },
        { kind: MapGoodKind.Ship, item: null, count: 1 },
    ]);
});

/** A fresh farm's record, to lay a test's kept land into, and its
 *  farm hours. */
function loadFarmWorldRecord() {
    const { world, session } = loadFarmWorld(null);
    const record = readRecord(session);
    const hours = readFarmHours(world);
    world.destroy();
    return { record, hours };
}

/** A kept ship's hours: when it docked and sailed, and when it sails. */
type KeptShip = Pick<DockedShip, "dockedAtHours" | "sailedAtHours"> &
    Partial<Pick<DockedShip, "sailsAtHours">>;

/** A harbour's kept land with its quay built and `ship` at it. */
function keepQuay(ship: KeptShip) {
    return {
        ...createEmptySavedMap(),
        jobs: {
            [VillagerJob.Quay]: { ...createEmptySavedJob(), working: true },
        },
        quay: {
            stage: quayRules.buildStages,
            ship: {
                order: shipOrders[0].name,
                sailsAtHours: ship.dockedAtHours + 6,
                loaded: {},
                ...ship,
            },
            lastDockedDay: 0,
        },
    };
}

it("sets a press's waypoint at the good's point and height on its map, within its kind's radius", () => {
    const { world } = loadFarmWorld(null);
    const [seam] = readMapGoods(world, FarmMap.Mine).filter(
        (good) => good.kind === MapGoodKind.Vein,
    );
    const [rock] = readMapGoods(world, FarmMap.Mine).filter(
        (good) => good.kind === MapGoodKind.Rock,
    );
    expect(readGoodWaypoint(FarmMap.Mine, seam)).toEqual({
        area: FarmMap.Mine,
        x: seam.x,
        y: seam.y,
        z: seam.z,
        arrivalRadius: seam.arrivalRadius,
    });
    const plot = { ...seam, kind: MapGoodKind.Crop, y: undefined };
    expect(readGoodWaypoint(FarmMap.Farm, plot)).not.toHaveProperty("y");
    expect(rock.arrivalRadius).toBeLessThan(
        readMapGoods(world, FarmMap.Harbour)[0].arrivalRadius,
    );
    world.destroy();
});
