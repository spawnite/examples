// @vitest-environment node
import { describe, expect, it } from "vitest";
import glade from "../../src/maps/glade.json";
import { gladeDecor } from "../../src/maps/gladeDecor";
import { gladeOaks, gladePlaces } from "../../src/maps/gladePlaces";

//  The small pieces stand where no walk crosses them, so one moved onto
//  the path, into a dummy's ring or across the way to the next marker
//  fails here rather than in play.

type Place = readonly [x: number, z: number];

const flat = ([x, , z]: readonly [number, number, number]): Place => [x, z];
const readBlock = ([x, z]: Place) =>
    (glade.legend as Record<string, string>)[
        glade.cells[Math.floor(z + glade.cells.length / 2)]?.[
            Math.floor(x + (glade.cells[0]?.length ?? 0) / 2)
        ] ?? ""
    ];

const { start, axeStump, trainingPost, trainingDummy } = gladePlaces;
const { benchSword, staffStand, roadArrival } = gladePlaces;
const oaks = gladeOaks.map(({ position }) => flat(position));
const bench = flat(benchSword);
const staff = flat(staffStand);
const post = flat(trainingPost);
const dummy = flat(trainingDummy.position);
const road = flat(roadArrival);

/** The straight walks between markers in the guide's order: the axe, any
 *  two of the oaks, the bench, the dummies, then the road. The staff is
 *  taken on the way at any time after the bench. */
const legs: (readonly [from: Place, to: Place])[] = [
    [flat(start.position), flat(axeStump)],
    ...oaks.flatMap((oak, index) => [
        [flat(axeStump), oak] as const,
        [oak, bench] as const,
        [oak, oaks[(index + 1) % oaks.length] ?? oak] as const,
    ]),
    [bench, staff],
    [bench, post],
    [staff, post],
    [post, dummy],
    [dummy, staff],
    [dummy, road],
    [staff, road],
];

/** How near `place` lies to the nearest of those walks. */
const distanceToWalk = ([x, z]: Place) =>
    Math.min(
        ...legs.map(([from, to]) => {
            const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
            const along =
                ((x - from[0]) * dx + (z - from[1]) * dz) / (dx * dx + dz * dz);
            const share = Math.min(1, Math.max(0, along));
            return Math.hypot(
                x - from[0] - dx * share,
                z - from[1] - dz * share,
            );
        }),
    );

/** The solid log's middle and both its ends. */
const { at: logAt, yaw, length } = gladeDecor.log;
const logPlaces = [-0.5, 0, 0.5].map((share): Place => [
    logAt[0] + Math.cos(yaw) * length * share,
    logAt[1] - Math.sin(yaw) * length * share,
]);

const heaps: Place[] = [...gladeDecor.spots.map(({ at }) => at), ...logPlaces];
const flowers: Place[] = [...gladeDecor.bluebells, ...gladeDecor.daisies];

describe("the glade's small pieces", () => {
    it("stand on growing ground, never on the path", () => {
        for (const at of [...heaps, ...flowers])
            expect(["grass", "meadow", "fallow"], String(at)).toContain(
                readBlock(at),
            );
    });

    it("leave the walk from marker to marker clear", () => {
        for (const at of heaps)
            expect(distanceToWalk(at), String(at)).toBeGreaterThan(1.2);
    });

    it("leave the ground round both dummies clear", () => {
        for (const at of [...heaps, ...flowers])
            for (const [x, z] of [post, dummy]) {
                expect(
                    Math.hypot(at[0] - x, at[1] - z),
                    String(at),
                ).toBeGreaterThan(1.5);
            }
    });
});
