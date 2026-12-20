// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cleanExitPackSeconds } from "../../src/lantern/due";
import {
    isRoomPackHeld,
    listPackOrder,
    litPackGraceSeconds,
    listFreeSpotsOf,
    listSharedReleases,
    readSpotHolds,
    type PackCandidate,
} from "../../src/lantern/packOrder";

//  Packing for room as pure reads: which surveyed spots are free, and the
//  order homes pack in.

const now = 1_800_000_000;
const longAgo = now - 3 * 3_600;

/** A home named `home`, lit by default, its members away three hours
 *  after a clean exit. */
function home(
    name: string,
    change: Partial<PackCandidate<string>> = {},
): PackCandidate<string> {
    const absentSinceSeconds = change.absentSinceSeconds ?? longAgo;
    return {
        home: name,
        dryAtSeconds: null,
        level: 3,
        absentSinceSeconds,
        gracesEndAtSeconds: absentSinceSeconds + cleanExitPackSeconds,
        ...change,
    };
}

/** A lit home whose member left cleanly `minutes` ago. */
const leftMinutesAgo = (name: string, minutes: number) =>
    home(name, { absentSinceSeconds: now - minutes * 60 });

describe("readSpotHolds", () => {
    //  A spot the valley's survey holds, with a post on each side of it.
    const spots = [{ x: -545.3, z: -2.1 }];
    const post = { x: -570, z: 0 };

    it.each([
        ["no other post", true, post, []],
        [
            "another post that reaches its one spot",
            false,
            post,
            [{ x: -510, z: -35 }],
        ],
        ["another post just out of reach", true, post, [{ x: -490, z: -2.1 }]],
        ["a post that covers no spot", false, { x: -700, z: 0 }, []],
    ] as const)("with %s frees a spot alone: %s", (_name, can, at, others) => {
        const holds = readSpotHolds(spots, [at, ...others], 50);
        expect(holds.freeing.has(at)).toBe(can);
    });

    it("frees a spot alone where its second spot is clear while its first stays reached", () => {
        const two = [...spots, { x: -600, z: 10 }];
        const other = { x: -510, z: -35 };
        const holds = readSpotHolds(two, [post, other], 50);
        expect([...holds.freeing]).toEqual([post]);
        expect(holds.free).toEqual([]);
    });
});

describe("listSharedReleases", () => {
    //  Two posts 57 m apart that both reach one surveyed spot.
    const spot = { x: -545.3, z: -2.1 };
    const a = { x: -538, z: 38, name: "a" };
    const b = { x: -578, z: -2, name: "b" };
    //  The same shape round a spot 300 m east.
    const far = { x: spot.x + 300, z: spot.z };
    const c = { x: far.x + 7, z: far.z + 40, name: "c" };
    const d = { x: far.x - 33, z: far.z, name: "d" };
    const rankBy =
        (ranks: Record<string, number | null>) =>
        ({ name }: { name: string }) =>
            ranks[name] ?? null;
    const names = (sets: { name: string }[][]) =>
        sets.map((set) => set.map(({ name }) => name));

    it.each([
        ["both may pack", { a: 1, b: 0 }, [["b", "a"]]],
        ["one may not", { a: 0, b: null }, []],
    ] as const)("with %s answers %j", (_name, ranks, sets) => {
        const found = listSharedReleases([spot], [a, b], 50, rankBy(ranks));
        expect(names(found)).toEqual(sets);
    });

    it("leaves a spot one post holds alone to the single pack", () => {
        expect(listSharedReleases([spot], [a], 50, () => 0)).toEqual([]);
    });

    it.each([
        [
            "whose last holder comes earliest",
            { a: 0, b: 5, c: 1, d: 2 },
            [
                ["c", "d"],
                ["a", "b"],
            ],
        ],
        [
            "in the survey's order on a tie",
            { a: 0, b: 2, c: 1, d: 2 },
            [
                ["a", "b"],
                ["c", "d"],
            ],
        ],
        ["that may pack, alone", { a: 0, b: 1, c: null, d: 2 }, [["a", "b"]]],
    ] as const)("lists first the set %s", (_name, ranks, sets) => {
        const found = listSharedReleases(
            [spot, far],
            [a, b, c, d],
            50,
            rankBy(ranks),
        );
        expect(names(found)).toEqual(sets);
    });

    it("lists first the set of fewer holders where the last holders tie", () => {
        const e = { x: far.x + 7, z: far.z - 40, name: "e" };
        const found = listSharedReleases(
            [far, spot],
            [a, b, c, d, e],
            50,
            rankBy({ a: 0, b: 3, c: 1, d: 3, e: 2 }),
        );
        expect(names(found)).toEqual([
            ["a", "b"],
            ["c", "e", "d"],
        ]);
    });
});

describe("listFreeSpotsOf", () => {
    const spots = [
        { x: 0, z: 0 },
        { x: 50, z: 0 },
        { x: 100, z: 0 },
        { x: -120, z: 260 },
    ];

    it.each([
        ["no post", 4, [], 50],
        ["a post on the first spot", 3, [{ x: 0, z: 0 }], 50],
        ["a post between two spots", 2, [{ x: 25, z: 0 }], 30],
        ["a post whose spacing ends at a spot", 3, [{ x: 0, z: 0 }], 50],
        ["a post just past its spacing", 2, [{ x: 0, z: 0 }], 50.01],
        ["a post across a grid cell's corner", 3, [{ x: -99, z: 249 }], 50],
        ["a post far from every spot", 4, [{ x: 600, z: 600 }], 50],
    ] as const)("with %s leaves %i free", (_name, free, posts, spacing) => {
        expect(listFreeSpotsOf(spots, posts, spacing)).toHaveLength(free);
    });

    it("answers the free spots themselves, in the survey's order", () => {
        expect(listFreeSpotsOf(spots, [{ x: 50, z: 0 }], 50)).toEqual([
            spots[0],
            spots[2],
            spots[3],
        ]);
    });
});

describe("listPackOrder", () => {
    it.each([
        [
            "dry homes first, the longest dry first",
            [
                home("lit"),
                home("dry late", { dryAtSeconds: now - 60 }),
                home("dry early", { dryAtSeconds: now - 600 }),
            ],
            ["dry early", "dry late", "lit"],
        ],
        [
            "lit homes the lowest level first, then the longest absent",
            [
                home("level 5", { level: 5, absentSinceSeconds: now - 9_000 }),
                home("level 2 recent", {
                    level: 2,
                    absentSinceSeconds: now - 4_000,
                }),
                home("level 2 long", {
                    level: 2,
                    absentSinceSeconds: now - 8_000,
                }),
            ],
            ["level 2 long", "level 2 recent", "level 5"],
        ],
        [
            "no lit home within its grace",
            [
                home("left 29 min ago", {
                    absentSinceSeconds: now - litPackGraceSeconds + 60,
                }),
                home("left 30 min ago", {
                    absentSinceSeconds: now - litPackGraceSeconds,
                }),
            ],
            ["left 30 min ago"],
        ],
        [
            //  A candidate holds no piece count: a level-1 home of 150
            //  pieces packs before a level-4 home of 3.
            "lit homes of mixed levels by level alone, whatever they hold",
            [
                home("level 4, 3 pieces", { level: 4 }),
                home("level 12, 150 pieces", { level: 12 }),
                home("level 1, 150 pieces", { level: 1 }),
            ],
            [
                "level 1, 150 pieces",
                "level 4, 3 pieces",
                "level 12, 150 pieces",
            ],
        ],
        [
            "a dry home whose member just left",
            [home("dry", { dryAtSeconds: now - 60, absentSinceSeconds: now })],
            ["dry"],
        ],
        [
            "ties in the candidates' order",
            [home("first"), home("second")],
            ["first", "second"],
        ],
    ] as const)("packs %s", (_name, candidates, order) => {
        expect(listPackOrder(candidates, now)).toEqual(order);
    });

    it("packs a lit home past the dry pack's graces under the floor, in the same order", () => {
        const candidates = [
            leftMinutesAgo("left 12 min ago", 12),
            leftMinutesAgo("left 9 min ago", 9),
            home("level 1, left 20 min ago", {
                level: 1,
                absentSinceSeconds: now - 20 * 60,
            }),
        ];
        expect(listPackOrder(candidates, now)).toEqual([]);
        expect(listPackOrder(candidates, now, true)).toEqual([
            "level 1, left 20 min ago",
            "left 12 min ago",
        ]);
    });
});

describe("isRoomPackHeld", () => {
    it.each([
        [
            "a dry home, its member just gone",
            false,
            false,
            home("dry", { dryAtSeconds: now - 60, absentSinceSeconds: now }),
        ],
        [
            "a lit home 29 min after its member left",
            true,
            false,
            leftMinutesAgo("lit", 29),
        ],
        [
            "a lit home 30 min after its member left",
            false,
            false,
            leftMinutesAgo("lit", 30),
        ],
        [
            "a lit home 9 min after a clean exit, under the floor",
            true,
            true,
            leftMinutesAgo("lit", 9),
        ],
        [
            "a lit home 10 min after a clean exit, under the floor",
            false,
            true,
            leftMinutesAgo("lit", 10),
        ],
        [
            "a lit home 14 min after a drop, under the floor",
            true,
            true,
            home("lit", {
                absentSinceSeconds: now - 14 * 60,
                gracesEndAtSeconds: now + 60,
            }),
        ],
    ] as const)("holds %s: %s", (_name, isHeld, isUnderFloor, candidate) => {
        expect(isRoomPackHeld(candidate, now, isUnderFloor)).toBe(isHeld);
    });
});
