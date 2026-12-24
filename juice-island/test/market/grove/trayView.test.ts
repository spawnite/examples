// @vitest-environment node
import { expect, it } from "vitest";
import {
    createGroundSurface,
    GroundHeightsBlend,
    loadMap,
    readMap,
    requireHeightfieldMap,
    type InstancePlacement,
} from "@spawnite/engine";
import "../../../src/game";
import { treeBase } from "../../../src/market/grove/anchors";
import { marketSpots } from "../../../src/market/layout";
import { layMarketRim, layOpenRim } from "../../../src/market/grove/rim";
import { clearTrayView, hidesTray } from "../../../src/market/grove/trayView";
import { MarketSite } from "../../../src/market/market";
import { readHomeGround, readMarketHeights } from "../../../src/market/shore";
import type { Scatter } from "../../../src/views/scatter";

await loadMap("island");
const map = requireHeightfieldMap(readMap("island"), "island");
const ground = createGroundSurface(map, undefined, {
    groundHeights: [
        {
            height: readMarketHeights(map),
            blend: GroundHeightsBlend.Min,
            ignoreMapPaint: true,
        },
    ],
});
const home = readHomeGround(ground);
const open = layOpenRim(ground, home);

function listHiding(rims: Scatter[]) {
    return rims.flatMap((rim) =>
        [...rim].flatMap(([model, placements]) =>
            placements
                .filter((placement) => hidesTray(model, placement))
                .map(({ position }) => `${model} at ${position.join()}`),
        ),
    );
}

it("moves the shore's plants and stones out of every tray's view", () => {
    expect(listHiding(open.arriving).length).toBeGreaterThan(3);
    expect(
        listHiding(open.arriving.map((rim) => clearTrayView(rim, ground))),
    ).toEqual([]);
    expect(listHiding([clearTrayView(open.kept, ground)])).toEqual([]);
    expect(listHiding([clearTrayView(layMarketRim(home), home)])).toEqual([]);
});

it("keeps the shore planted, and leaves what hides nothing where it was", () => {
    const [x, , z] = treeBase(MarketSite.OrangeTree);
    const behind: InstancePlacement = {
        position: [x + 1.35, 0.8, z - 3],
        scale: 2,
    };
    const front: InstancePlacement = {
        position: [x + 1.35, 0.8, z + 2.4],
        scale: 2,
    };
    const away: InstancePlacement = {
        position: [x - 2, 0.8, z + 2.4],
        scale: 1.5,
    };
    const cleared = clearTrayView(
        new Map([["leafy-shrub", [behind, front, away]]]),
        ground,
    ).get("leafy-shrub")!;
    expect(cleared[0]).toBe(behind);
    expect(cleared[2]).toBe(away);
    expect(cleared[1].position[0]).toBe(front.position[0]);
    expect(cleared[1].position[2]).toBeGreaterThan(front.position[2]);
    const count = (rim: Scatter) =>
        [...rim.values()].reduce((sum, { length }) => sum + length, 0);
    for (const rim of open.arriving)
        expect(count(clearTrayView(rim, ground))).toBeGreaterThan(
            count(rim) * 0.7,
        );
});

it("keeps palm crowns from hanging in front of the fruit trees", () => {
    // A picker at the first lime tree holds the basket on its west side.
    const trees = [
        [marketSpots.tree, 2.4],
        [marketSpots.secondTree, 1.4],
        [marketSpots.orangeTree, 1.4],
        [marketSpots.secondOrangeTree, 1.4],
        [marketSpots.thirdOrangeTree, 1.4],
    ] as const;
    // The view looks north and down, so a crown covers what stands behind it.
    const crown = 2.3;
    for (const rim of [open.kept, ...open.arriving])
        for (const {
            position: [x, , z],
            scale = 1,
        } of rim.get("palm") ?? []) {
            if (z < 8) continue;
            const size = typeof scale === "number" ? scale : scale[0];
            for (const [[east], room] of trees)
                expect(
                    Math.abs(x - east),
                    `palm at ${x}, ${z}`,
                ).toBeGreaterThan(crown * size + room);
        }
});
