// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { InstancePlacement } from "@spawnite/engine";
import * as clearingGeometry from "../../src/gathering/clearing";
import {
    keepOffClearings,
    keepOnClearings,
} from "../../src/forest/ForestDressing";

// A home's land clears the small trees inside the line and young growth.

const { isClearedSite, isInClearing, smallTreeHeight } = clearingGeometry;
const land = { x: 10, z: 10, radius: 20 };

it("reads a point on a land's circle and past it", () => {
    expect(isInClearing(10, 29, [land])).toBe(true);
    expect(isInClearing(10, 31, [land])).toBe(false);
    expect(isInClearing(10, 31, [land], 2)).toBe(true);
    expect(isInClearing(10, 10, [])).toBe(false);
});

it("clears every node on a land but a large tree of the stand, and nothing off the land", () => {
    const tree = (height: number) => ({
        x: 12,
        z: 12,
        tree: { height, age: height / 24, pick: 0.4 },
        struckFirst: { yield: 8 },
    });
    expect(isClearedSite(tree(smallTreeHeight - 1), [land])).toBe(true);
    expect(isClearedSite(tree(smallTreeHeight + 1), [land])).toBe(false);
    //  An ore outcrop and any other node on the land clear too.
    expect(isClearedSite({ x: 14, z: 8 }, [land])).toBe(true);
    expect(isClearedSite({ x: 60, z: 8 }, [land])).toBe(false);
    expect(isClearedSite({ ...tree(smallTreeHeight - 1), x: 60 }, [land])).toBe(
        false,
    );
});

it("leaves the dressing's young growth on a land out, keeps the rest, and gives back a list it kept whole as it was", () => {
    const at = (x: number, z: number): InstancePlacement => ({
        position: [x, 0, z],
    });
    const spruces = [at(60, 60)];
    const lists = {
        burntGrowth: { young: [at(5, 5)] },
        burntRegeneration: { young: [at(9, 14), at(80, 0)], distant: spruces },
    };
    const kept = keepOffClearings(lists, [land]);
    expect(kept.burntGrowth.young).toEqual([]);
    expect(kept.burntRegeneration.young).toEqual([at(80, 0)]);
    expect(kept.burntRegeneration.distant).toBe(spruces);
    expect(keepOffClearings(lists, [])).toBe(lists);
});

it.each([
    ["along x", [16, 0, -16], { x: -4.000000000000002, z: -16, radius: 20 }],
    ["along z", [-16, 0, 16], { x: -16, z: -4.000000000000002, radius: 20 }],
] as const)(
    "leaves out young growth a land's edge reaches to the last rounding, at its cell's edge: %s",
    (_name, position, edge) => {
        expect(isInClearing(position[0], position[2], [edge])).toBe(true);
        const lists = {
            burntGrowth: { young: [{ position: [...position] }] },
            burntRegeneration: {},
        } satisfies Parameters<typeof keepOffClearings>[0];
        expect(keepOffClearings(lists, [edge]).burntGrowth.young).toEqual([]);
    },
);

it.each([0, 8, 64])(
    "bounds clearing disc tests with %i distant occupied cells",
    (remoteCells) => {
        const point = (x: number, z: number): InstancePlacement["position"] => [
            x,
            0,
            z,
        ];
        const points = [
            point(-32, -32),
            point(-24, -32),
            point(-25, -25),
            point(16, 16),
            point(32, 32),
            ...Array.from({ length: remoteCells }, (_, index) =>
                point(1024 + index * 16, 1024),
            ),
        ];
        let reads = 0;
        const copies = points.map((position): InstancePlacement => ({
            get position() {
                reads++;
                return position;
            },
        }));
        const far: InstancePlacement[] = [{ position: point(80, 80) }];
        const lists = {
            burntGrowth: { distant: far },
            burntRegeneration: { spruces: copies },
        };
        const first = { x: -32, z: -32, radius: 8 };
        const moved = { x: 16, z: 16, radius: 2 };
        const overlap = { x: 17, z: 16, radius: 3 };
        const empty = { x: 0, z: 0, radius: 1 };
        // The queries cover four cells. Three occupied cells take the
        // occupied-cell walk, while the distant cells switch it to direct lookup.
        keepOffClearings(lists, [first]);
        const testDisc = vi.spyOn(clearingGeometry, "isInClearing");
        try {
            for (const { clearings, candidates } of [
                { clearings: [first], candidates: 3 },
                { clearings: [moved], candidates: 1 },
                { clearings: [empty], candidates: 0 },
                { clearings: [moved, first, overlap], candidates: 5 },
                { clearings: [], candidates: 0 },
            ]) {
                reads = 0;
                testDisc.mockClear();
                const kept = keepOffClearings(lists, clearings);
                const sinking = keepOnClearings(lists, clearings);
                const contains = (_: InstancePlacement, index: number) => {
                    const [x, , z] = points[index];
                    return isInClearing(x, z, clearings);
                };
                expect(kept.burntRegeneration.spruces).toEqual(
                    copies.filter((copy, index) => !contains(copy, index)),
                );
                expect(sinking.burntRegeneration.spruces).toEqual(
                    copies.filter(contains),
                );
                expect(sinking.burntGrowth.distant).toEqual([]);
                expect(kept.burntGrowth.distant).toBe(far);
                if (candidates === 0)
                    expect(kept.burntRegeneration.spruces).toBe(copies);
                expect(reads).toBe(0);
                expect(testDisc.mock.calls.length).toBeLessThanOrEqual(
                    candidates * 2,
                );
            }
        } finally {
            testDisc.mockRestore();
        }
    },
);

//  The sites a land clears, read from the cells the lands reach rather
//  than every site against every land: each planting read the valley's
//  every site in GatheringNodes' render.
it("lists the sites the lands clear, in the sites' order, as a read of every site does", () => {
    let state = 5;
    const next = () => {
        state = (state * 1_664_525 + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
    const sites = Array.from({ length: 3_000 }, (_, at) => ({
        id: `site-${at}`,
        x: next() * 600 - 300,
        z: next() * 600 - 300,
        ...(next() < 0.5 && {
            tree: { height: next() * 30, age: 1, pick: 0.4 },
        }),
    }));
    const grid = clearingGeometry.fileSites(sites);
    const lands = [
        [],
        [land],
        [land, { x: -120, z: 80, radius: 14 }],
        [land, { x: -120, z: 80, radius: 14 }, { x: 300, z: -300, radius: 30 }],
        [{ x: 0, z: 0, radius: 400 }],
        [{ x: 10.5, z: 10.5, radius: 0 }],
    ];
    for (const clearings of lands) {
        const read = sites
            .filter((site) => isClearedSite(site, clearings))
            .map(({ id }) => id);
        expect(read.length > 0 || clearings.length < 2).toBe(true);
        expect([...clearingGeometry.listClearedSites(grid, clearings)]).toEqual(
            read,
        );
    }
});

it.each([
    [
        "along x, few sites",
        [16, -16],
        { x: -4.000000000000002, z: -16, radius: 20 },
        0,
    ],
    [
        "along z, few sites",
        [-16, 16],
        { x: -16, z: -4.000000000000002, radius: 20 },
        0,
    ],
    [
        "along x, many sites",
        [16, -16],
        { x: -4.000000000000002, z: -16, radius: 20 },
        40,
    ],
    [
        "along z, many sites",
        [-16, 16],
        { x: -16, z: -4.000000000000002, radius: 20 },
        40,
    ],
    [
        "a negative radius",
        [16, -16],
        { x: -4.000000000000002, z: -16, radius: -20 },
        40,
    ],
] as const)(
    "lists a site a land's edge reaches to the last rounding, at its cell's edge: %s",
    (_name, [x, z], edge, far) => {
        expect(isInClearing(x, z, [edge])).toBe(true);
        //  Sites far off, so a land reads its cells one by one rather
        //  than every filed cell.
        const sites = [
            { id: "edge", x, z },
            ...Array.from({ length: far }, (_, at) => ({
                id: `far-${at}`,
                x: 1_000 + at * 40,
                z: 1_000,
            })),
        ];
        const grid = clearingGeometry.fileSites(sites);
        expect([...clearingGeometry.listClearedSites(grid, [edge])]).toEqual([
            "edge",
        ]);
    },
);
