// @vitest-environment node
import { describe, expect, vi } from "vitest";
import { setTimeOfDay, type Position } from "@spawnite/engine";
import {
    destroy,
    DevWorldTrait,
    findNavMeshPoint,
    hasTrait,
    InactiveTrait,
    quaternionToYaw,
    requireAuthority,
    stepSeconds,
    stepUntil,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { barnSidePosition } from "../../src/farm/BarnTrough";
import {
    brookPlaces,
    farmDoors,
    farmExits,
    farmPlaces,
    villageDoors,
} from "../../src/farm/days";
import { findBoxStand, JobCrateTrait } from "../../src/farm/jobs";
import { LarderTrait } from "../../src/farm/larder";
import { FarmMap } from "../../src/farm/maps";
import { houseRules, VillageHouse } from "../../src/farm/houses";
import { RequestGiver } from "../../src/farm/requests";
import { FarmWorkPlace } from "../../src/farm/workPlaces";
import {
    DoorRefusal,
    DoorTrait,
    readVillagerDay,
    VillagerTrait,
    type Place,
} from "../../src/kits/diorama-village";
import { cratePosition } from "../../src/maps/farmPlaces";
import { villagePlaces } from "../../src/maps/villagePlaces";
import {
    boardSidePosition,
    counterSidePosition,
    crateSidePosition,
    meadowSidePosition,
    plotSidePosition,
    seedBinPosition,
} from "../../src/scenes/Farm";
import {
    stonySidePosition,
    villagePlotSidePosition,
    woodlotSidePosition,
} from "../../src/scenes/Village";
import { Farm } from "../../src/scenes/Farm";
import {
    elsieOnTheVillage,
    expectDay,
    farmDay,
    requireNpc,
    tobinOnTheFarm,
    tobinOnTheVillage,
    villageDay,
} from "./daysYard";
import { bringHand, buildWorkshops } from "./farmJobYard";
import {
    farmRoadPosition,
    it,
    loadFarmWorld,
    openFarm,
    openMap,
    openSavedFarm,
    openVillage,
    readRecord,
    repairHouse,
    travel,
    villageRoadPosition,
    walkRoad,
} from "./farmyard";

//  A key press greets the nearest thing in reach, so a villager who
//  keeps a post where the player stands to work takes the press meant for
//  the plot, the crate or the board.

/** Metres a post's stroll keeps clear of each spot the player works. */
const workSpotClearance = 2;

/** Metres between two villagers' noon strolls, two bodies and a gap, so
 *  nobody bumps. */
const noonClearance = 1;

/** Where the player stands, or what the player presses, on the farm. */
const farmWorkSpots: Record<string, Position> = {
    plotSidePosition,
    meadowSidePosition,
    counterSidePosition,
    cratePosition,
    crateSidePosition,
    boardSidePosition,
    seedBinPosition,
    barnSidePosition,
};

/** Where the player stands, or what the player presses, on the village. */
const villageWorkSpots: Record<string, Position> = {
    villagePlotSidePosition,
    stonySidePosition,
    woodlotSidePosition,
    ...Object.fromEntries(
        Object.entries(villagePlaces.crates).map(([job, at]) => [
            `${job} crate`,
            at,
        ]),
    ),
    bakery: villagePlaces.bakery,
    larder: villagePlaces.larder,
};

//  The workshops' and the stall's workers keep the posts they kept before
//  they had a day, beside the press each one works.
const keptPosts = new Set<string>([
    FarmWorkPlace.Mill,
    FarmWorkPlace.Bakery,
    FarmWorkPlace.Stall,
]);

/** Each post that stands crowding a work spot, as "post: spot". */
function findCrowdedPosts(
    places: Record<string, Place>,
    spots: Record<string, Position>,
) {
    const crowded: string[] = [];
    for (const [name, place] of Object.entries(places)) {
        if (place.door || keptPosts.has(name)) continue;
        const [x, , z] = place.at;
        for (const [spot, [spotX, , spotZ]] of Object.entries(spots))
            if (
                Math.hypot(x - spotX, z - spotZ) - (place.wander ?? 0) <
                workSpotClearance
            )
                crowded.push(`${name}: ${spot}`);
    }
    return crowded;
}

describe("the villagers' posts", () => {
    it("keeps each farm post's stroll clear of where the player works", () => {
        expect(findCrowdedPosts(farmPlaces, farmWorkSpots)).toEqual([]);
    });

    it("keeps each village post's stroll clear of where the player works", () => {
        expect(findCrowdedPosts(brookPlaces, villageWorkSpots)).toEqual([]);
    });

    it("keeps the farm's noon posts apart, and clear of Marigold at the board", () => {
        const noon = [
            farmPlaces.hazelMarket,
            farmPlaces.bramMarket,
            farmPlaces.wrenMarket,
            farmPlaces.board,
        ];
        const crowded = noon.flatMap((place, index) =>
            noon
                .slice(index + 1)
                .filter(
                    (other) =>
                        Math.hypot(
                            place.at[0] - other.at[0],
                            place.at[2] - other.at[2],
                        ) -
                            (place.wander ?? 0) -
                            (other.wander ?? 0) <
                        noonClearance,
                )
                .map((other) => `${place.name}: ${other.name}`),
        );
        expect(crowded).toEqual([]);
    });

    it("stands each crate's and the larder's worker on the floor beside it", async ({
        scene,
    }) => {
        const offFloor: string[] = [];
        for (const open of [openFarm, openVillage]) {
            const { farm } = await open(scene);
            for (const station of [
                ...farm.world.query(JobCrateTrait),
                ...farm.world.query(LarderTrait),
            ]) {
                const stand = findBoxStand(station);
                if (!stand)
                    throw new Error("a crate or a larder with no stand");
                const [x, y, z] = stand;
                const { point } = findNavMeshPoint(farm.world, { x, y, z });
                if (!point || Math.hypot(point.x - x, point.z - z) > 0.05)
                    offFloor.push(station.get(JobCrateTrait)?.job ?? "larder");
            }
        }
        expect(offFloor).toEqual([]);
    }, 60_000);
});

//  The farm's four and Tobin on the farm walk to each stop, in at a door
//  and out by the road; the village's days stand each villager at its stop
//  as it sets out, and days.extended walks them.
describe("the villagers' day", () => {
    it("keeps the farm's four at work, at the market at noon and home at night, Marigold by the road", async ({
        scene,
    }) => {
        const yard = await openFarm(scene);
        buildWorkshops(yard);
        await bringHand(yard);
        stepSeconds(yard.farm, 0.5);
        expectDay(yard, farmDay, true);
    }, 120_000);

    it("keeps the village's two at work, at the inn at noon, at the fire in the evening and home at night, and Marigold at the inn by night", async ({
        scene,
    }) => {
        const yard = await openVillage(scene);
        await repairHouse(yard, VillageHouse.Farmhand);
        await repairHouse(yard, VillageHouse.Woodcutter);
        expectDay(yard, villageDay, false);
    }, 120_000);

    it("keeps the two seated facing out from their benches through their glances and a player who stands near and leaves", async ({
        scene,
    }) => {
        const yard = await openVillage(scene);
        await repairHouse(yard, VillageHouse.Farmhand);
        await repairHouse(yard, VillageHouse.Woodcutter);
        expectDay(yard, { "21:45": villageDay["21:45"] ?? {} }, false);
        const rowan = houseRules[VillageHouse.Farmhand].villager;
        const alder = houseRules[VillageHouse.Woodcutter].villager;
        const seated = [
            [requireNpc(yard, rowan), brookPlaces.fireBenchWest],
            [requireNpc(yard, alder), brookPlaces.fireBenchSouth],
        ] as const;
        const authority = requireAuthority(yard.farm.world);
        //  The most any seated body turned off its bench's facing.
        let mostOff = 0;
        const stepWatching = (seconds: number) => {
            for (let step = 0; step < seconds * 10; step += 1) {
                stepSeconds(yard.farm, 0.1);
                for (const [npc, { facingRadians = 0 }] of seated) {
                    const rotation = npc.get(TransformTrait)?.rotation;
                    if (!rotation) throw new Error("no transform");
                    const off = quaternionToYaw(rotation) - facingRadians;
                    mostOff = Math.max(
                        mostOff,
                        Math.abs(Math.atan2(Math.sin(off), Math.cos(off))),
                    );
                }
            }
        };
        //  Several of a post's glances, 2.5 to 6 s apart.
        stepWatching(20);
        //  The player stands 1.5 m before each in turn and a metre to its
        //  side, within the 2.2 m a post's villager turns to a player at.
        for (const [npc, { facingRadians = 0 }] of seated) {
            const position = npc.get(TransformTrait)?.position;
            if (!position) throw new Error("no transform");
            teleport(authority, yard.character, {
                position: {
                    x:
                        position.x -
                        Math.sin(facingRadians) * 1.5 +
                        Math.cos(facingRadians),
                    y: position.y,
                    z:
                        position.z -
                        Math.cos(facingRadians) * 1.5 -
                        Math.sin(facingRadians),
                },
                keepVelocity: false,
            });
            stepWatching(0.1);
            const player = yard.character.get(TransformTrait)?.position;
            if (!player) throw new Error("no transform");
            expect(
                Math.hypot(player.x - position.x, player.z - position.z),
            ).toBeLessThan(2.2);
            stepWatching(6);
        }
        teleport(authority, yard.character, {
            position: {
                x: villageRoadPosition[0],
                y: villageRoadPosition[1],
                z: villageRoadPosition[2],
            },
            keepVelocity: false,
        });
        stepWatching(10);
        expect(mostOff).toBeLessThan(0.01);
        expect(
            seated.map(([npc]) => readVillagerDay(npc)?.isAtScheduledStop),
        ).toEqual([true, true]);
    }, 120_000);
});

describe("Elsie's day", () => {
    it("stands her at her bakery in the job's hours, at the inn at noon and home at night", async ({
        scene,
    }) => {
        const yard = await openVillage(scene);
        await repairHouse(yard, VillageHouse.Baker);
        expectDay(yard, elsieOnTheVillage, false);
    }, 120_000);
});

describe("Tobin's day", () => {
    it("stands him at the larder after each trip, at the inn at noon and home at night on the village", async ({
        scene,
    }) => {
        const yard = await openVillage(scene);
        await repairHouse(yard, VillageHouse.CartDriver);
        expectDay(yard, tobinOnTheVillage, false);
    }, 120_000);

    it("stands him at the farm's crate before each trip on the farm once he has moved in", async ({
        scene,
    }) => {
        const village = await openVillage(scene);
        await repairHouse(village, VillageHouse.CartDriver);
        openMap(village, FarmMap.Village);
        const farm = await walkRoad(scene, village, villageRoadPosition);
        expectDay(farm, tobinOnTheFarm, true);
    }, 180_000);
});

/** Whether `npc` stands out of play behind the door or exit `behind`. */
const isBehindNow = (npc: Entity, behind: string) =>
    hasTrait(npc, InactiveTrait) &&
    npc.get(VillagerTrait)?.insideDoor === behind;

//  A map that mounts places its villagers at the hour the save or the road
//  carried, not the map's own, so none walks a live change of stop.
describe("the villagers on a map that mounts late", () => {
    it("stands Bram in the mill and Marigold behind the road on a load kept at 23:00", async ({
        scene,
    }) => {
        const first = await openSavedFarm(scene, null);
        buildWorkshops(first);
        stepSeconds(first.farm, 0.2);
        setTimeOfDay(requireAuthority(first.farm.world), 23);
        stepSeconds(first.farm, 0.1);
        const record = readRecord(first.session);
        await first.farm.unmount();

        const { world, session } = loadFarmWorld(record);
        const farm = await scene(Farm, world);
        session.attachPlayer(
            addPlayer(world, { name: "Ada" }),
            requireAuthority(world),
        );
        stepSeconds(farm, 0.2);

        expect(
            isBehindNow(
                requireNpc({ farm }, RequestGiver.Bram),
                farmDoors.mill.name,
            ),
        ).toBe(true);
        expect(
            isBehindNow(
                requireNpc({ farm }, RequestGiver.Marigold),
                farmExits.road[FarmMap.Farm].name,
            ),
        ).toBe(true);
    }, 120_000);

    it("stands Marigold behind the inn's door on the village on a road arrival at 23:00", async ({
        scene,
    }) => {
        const first = await openSavedFarm(scene, null);
        setTimeOfDay(requireAuthority(first.farm.world), 23);

        const village = await travel(scene, first, farmRoadPosition);
        stepSeconds(village.farm, 0.2);

        expect(
            isBehindNow(
                requireNpc(village, RequestGiver.Marigold),
                villageDoors.inn.name,
            ),
        ).toBe(true);
    }, 120_000);
});

describe("a villager indoors at a door a second entity names", () => {
    it("keeps Bram in the mill while two entities name its door, and lets him out once one is gone", async ({
        scene,
    }) => {
        const yard = await openSavedFarm(scene, null);
        buildWorkshops(yard);
        const { farm } = yard;
        stepSeconds(farm, 0.2);
        const bram = requireNpc({ farm }, RequestGiver.Bram);
        setTimeOfDay(requireAuthority(farm.world), 23);
        stepUntil(farm, () => isBehindNow(bram, farmDoors.mill.name), {
            maxSeconds: 60,
        });
        //  Its own crossing in finishes first, and the door frees.
        stepSeconds(farm, 2);
        const logged = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        farm.world.remove(DevWorldTrait);
        try {
            const twice = farm.world.spawn(
                DoorTrait({ door: farmDoors.mill.name }),
            );
            setTimeOfDay(requireAuthority(farm.world), 12);
            stepUntil(
                farm,
                () =>
                    bram.get(VillagerTrait)?.doorRefusal ===
                    DoorRefusal.SharedDoor,
                { maxSeconds: 30 },
            );
            stepSeconds(farm, 3);
            expect(isBehindNow(bram, farmDoors.mill.name)).toBe(true);
            destroy(requireAuthority(farm.world), twice);
            stepUntil(farm, () => !hasTrait(bram, InactiveTrait), {
                maxSeconds: 30,
            });
        } finally {
            farm.world.add(DevWorldTrait);
            logged.mockRestore();
        }
    }, 120_000);
});
