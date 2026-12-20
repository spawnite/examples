// @vitest-environment node
import { expect, it } from "vitest";
import { createSeededRandom } from "@spawnite/engine/core";
import { listForestSites } from "../../src/gathering/forestSites";
import {
    farDestroyRadius,
    farSpawnRadius,
    nearDestroyRadius,
    nearSpawnRadius,
    promptRadius,
} from "../../src/gathering/nodeEntities";
import {
    collectRing,
    createRingCache,
    ringSkin,
    type Ring,
    type RingOrigin,
} from "../../src/gathering/ringSites";
import {
    collectSitesNear,
    createNodeScatter,
    type NodeScatter,
} from "../../src/gathering/scatter";

//  The valley's whole scatter, on flat ground, so its density and its
//  solids are the game's.
const scatter = createNodeScatter(
    listForestSites(
        { readHeight: () => 0, readSlope: () => 0, half: 1200 },
        -100,
    ),
);

const rings: Ring[] = [
    {
        cells: "all",
        radii: [nearDestroyRadius, nearSpawnRadius, promptRadius, 6, 4.5].map(
            (radius) => ({ radius, into: new Set<number>() }),
        ),
    },
    {
        cells: "solid",
        radii: [farDestroyRadius, farSpawnRadius].map((radius) => ({
            radius,
            into: new Set<number>(),
        })),
    },
];

/** Whether each of `ring`'s sets holds what a sweep of the cells round
 *  `origins` collects for its radius. */
function isSwept(
    scatter: NodeScatter,
    origins: readonly RingOrigin[],
    ring: Ring,
) {
    const cells = ring.cells === "all" ? scatter.cells : scatter.solidCells;
    return ring.radii.every(({ radius, into }) => {
        const swept = collectSitesNear(
            scatter,
            origins,
            radius,
            new Set(),
            cells,
        );
        return (
            swept.size === into.size &&
            [...swept].every((site) => into.has(site))
        );
    });
}

it("collects each pass what a sweep of the cells collects, while origins walk, sprint, jump, join and leave", () => {
    const random = createSeededRandom(7);
    const cache = createRingCache();
    const origins: RingOrigin[] = Array.from({ length: 12 }, (_, index) => ({
        x: -300 + index * 50,
        z: -200 + index * 30,
        key: `origin ${index}`,
    }));
    const stale: string[] = [];
    for (let pass = 0; pass < 240; pass++) {
        origins.forEach((origin, index) => {
            //  One standing still, and one moved by script below.
            if (index === 1 || index === 2) return;
            //  A walk's pass, a sprint's, or a teleport across the map.
            const roll = random();
            const step = roll < 0.02 ? 400 : index % 3 === 0 ? 2.3 : 1.7;
            const heading = random() * Math.PI * 2;
            origin.x = Math.max(
                -1100,
                Math.min(1100, origin.x + Math.cos(heading) * step),
            );
            origin.z = Math.max(
                -1100,
                Math.min(1100, origin.z + Math.sin(heading) * step),
            );
        });
        //  Exactly the skin every tenth pass, which sweeps again, and a
        //  millimetre under it on the fifth after, which keeps the list.
        if (pass % 10 === 0) origins[2].x += ringSkin;
        if (pass % 10 === 5) origins[2].z += ringSkin - 1e-3;
        //  A leaver, then a joiner where it stood, under another key.
        if (pass === 80) origins[4].key = "joiner";
        if (pass === 120) origins.pop();
        if (pass === 160) origins.push({ x: 40, z: 40, key: "late joiner" });
        for (const ring of rings) {
            collectRing(cache, scatter, origins, ring);
            if (!isSwept(scatter, origins, ring))
                stale.push(`pass ${pass}, ${ring.cells}`);
        }
    }
    expect(stale).toEqual([]);
    //  The far ring met solids, so the check compared something.
    expect(rings[1].radii[0].into.size).toBeGreaterThan(0);
});

it("drops the kept sites when the world's scatter is made again, even of the same sites in another order", () => {
    const cache = createRingCache();
    const sites = listForestSites(
        { readHeight: () => 0, readSlope: () => 0, half: 200 },
        -100,
    );
    const first = createNodeScatter(sites);
    const again = createNodeScatter([...sites].reverse());
    expect(again.key).toBe(first.key);
    const origins: RingOrigin[] = [{ x: 3, z: -7, key: "still" }];
    for (const ring of rings) collectRing(cache, first, origins, ring);
    for (const ring of rings) {
        collectRing(cache, again, origins, ring);
        expect(isSwept(again, origins, ring)).toBe(true);
    }
    expect(rings[0].radii[0].into.size).toBeGreaterThan(0);
});
