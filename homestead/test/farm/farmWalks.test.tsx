// @vitest-environment node
import { Vector3 } from "three";
import { expect } from "vitest";
import {
    findPath,
    measureLength,
    NavMeshTrait,
    stepSeconds,
    type Position,
} from "@spawnite/engine/core";
import {
    measureFarmRoundSeconds,
    readFarmWalkMetres,
} from "../../src/farm/farmJob";
import {
    findBoxStand,
    placePlotStand,
    villagerWalkSpeed,
} from "../../src/farm/jobs";
import { plotColumns, plotRows } from "../../src/farm/plot";
import {
    bakeryPosition,
    cratePosition,
    meadowPosition,
    millPosition,
    plotPosition,
} from "../../src/maps/farmPlaces";
import { it, writePatchOpen } from "./farmyard";
import { openHiredFarm } from "./cartYard";
import { findCrate } from "./farmJobYard";

//  The time away charges Hazel's walks by these metres, so a map or a
//  prop that bends her route past one shows here in seconds rather than
//  in the daily run's comparisons with live play.

/** How far her route may run past a charged leg: the navmesh's snap at
 *  each end. */
const snapMetres = 0.3;

const plotSize = { columns: plotColumns, rows: plotRows };

/** One place her job walks between: its name, the point the time away
 *  charges her walk to, and the point her live order walks to. */
interface WalkPlace {
    name: string;
    charged: Readonly<Position>;
    walked: Readonly<Position>;
}

/** The place where the charged and the walked point are one. */
const placeAt = (name: string, at: Readonly<Position>): WalkPlace => ({
    name,
    charged: at,
    walked: at,
});

it("charges no leg of Hazel's job shorter than her route on the farm's navmesh", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    await writePatchOpen(yard, meadowPosition);
    stepSeconds(yard.farm, 0.5);
    const handle = yard.farm.world
        .queryFirst(NavMeshTrait)
        ?.get(NavMeshTrait)?.handle;
    if (!handle) throw new Error("the farm has no navmesh");
    const crateStand = findBoxStand(findCrate(yard));
    if (!crateStand) throw new Error("the farm's crate has no stand");
    const places = [
        placeAt("the mill", millPosition),
        placeAt("the oven", bakeryPosition),
        { name: "the crate", charged: cratePosition, walked: crateStand },
        placeAt("the home plot", placePlotStand(plotPosition, plotSize)),
        placeAt("the meadow plot", placePlotStand(meadowPosition, plotSize)),
    ];

    for (const from of places)
        for (const to of places) {
            if (from === to) continue;
            const leg = `${from.name} to ${to.name}`;
            const route = findPath(handle, {
                from: new Vector3(...from.walked),
                to: new Vector3(...to.walked),
            });
            expect(route.refusal, leg).toBeUndefined();
            expect(route.partial, leg).toBeFalsy();
            let metres = 0;
            const corners = route.corners ?? [];
            for (let index = 1; index < corners.length; index++)
                metres += measureLength(
                    corners[index].x - corners[index - 1].x,
                    corners[index].z - corners[index - 1].z,
                );
            expect(
                readFarmWalkMetres(from.charged, to.charged),
                `${leg}, routed ${metres.toFixed(2)} m`,
            ).toBeGreaterThanOrEqual(metres - snapMetres);
        }
}, 60_000);

it("charges the home plot's walk to the mill and back as its two routes, each its own length", () => {
    const stand = placePlotStand(plotPosition, plotSize);
    const there = readFarmWalkMetres(stand, millPosition);
    const back = readFarmWalkMetres(millPosition, stand);
    expect(there).not.toBeCloseTo(back, 1);

    const seconds = measureFarmRoundSeconds({
        speed: villagerWalkSpeed,
        from: stand,
        to: millPosition,
    });

    expect(seconds).toBeCloseTo((there + back) / villagerWalkSpeed, 6);
});
