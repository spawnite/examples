import { defineWorldLayout } from "@spawnite/engine/core";
import { FarmMap, mapFiles, roads, type Road } from "./maps";
import type { MineDoor } from "./mineRooms";
import { isRoadTaken } from "./travel";

//  The farm's maps on the world map's sheet, each at its place along the
//  roads: the farm north of the village, the harbour east of the village,
//  the mine north of the harbour and its inside beside it. Each map's
//  size is its file's, in metres, so the sheet shows them to scale.

/** Each map's middle on the sheet, in the sheet's metres: about 20 m of
 *  gutter between neighbours, whose files stand 19 to 64 m deep. */
const mapPlaces: Record<FarmMap, { x: number; z: number }> = {
    [FarmMap.Farm]: { x: 0, z: 0 },
    [FarmMap.Village]: { x: 0, z: 77 },
    [FarmMap.Harbour]: { x: 100, z: 77 },
    [FarmMap.Mine]: { x: 100, z: 0 },
    [FarmMap.MineInside]: { x: 174, z: 0 },
    [FarmMap.Glade]: { x: -73, z: -4 },
};

/** The map names the world map's card titles. */
export const mapLabels: Record<FarmMap, string> = {
    [FarmMap.Farm]: "Farm",
    [FarmMap.Village]: "Village",
    [FarmMap.Harbour]: "Harbour",
    [FarmMap.Mine]: "Mine",
    [FarmMap.MineInside]: "Mine workings",
    [FarmMap.Glade]: "Glade",
};

const xz = ([x, , z]: readonly number[]) => ({ x, z });

/** The road back of `road`, which leaves where `road` lands. */
const readWayBack = (road: Road) =>
    roads.find(
        (back) =>
            back.from === road.to &&
            back.to === road.from &&
            back.door === road.door,
    );

/** The farm's world layout: every map, and each road between two maps
 *  once, its mouth's door telling the mine's three apart. */
export const farmWorldLayout = defineWorldLayout({
    areas: Object.fromEntries(
        Object.values(FarmMap).map((map) => [
            map,
            { label: mapLabels[map], at: mapPlaces[map], map: mapFiles[map] },
        ]),
    ) as Record<
        FarmMap,
        { label: string; at: { x: number; z: number }; map: string }
    >,
    roads: roads
        .filter((road) => !road.isWayBack)
        .map((road) => {
            const back = readWayBack(road);
            return {
                id: road.door ?? undefined,
                from: road.from,
                to: road.to,
                ends: {
                    [road.from]: xz(road.position),
                    ...(back && { [road.to]: xz(back.position) }),
                },
                landings: {
                    [road.to]: xz(road.end.position),
                    ...(back && { [road.from]: xz(back.end.position) }),
                },
            };
        }),
    isRoadOpen: (world, road, from) =>
        isRoadTaken(world, {
            from,
            to: road.from === from ? road.to : road.from,
            door: (road.id as MineDoor | undefined) ?? null,
        }),
});

declare module "@spawnite/engine" {
    interface Register {
        worldLayout: typeof farmWorldLayout;
    }
}
