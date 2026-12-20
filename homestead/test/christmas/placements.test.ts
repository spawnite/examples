// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FarmMap, isSignpostMap, roads } from "../../src/farm/maps";
import {
    brookPlaces,
    farmPlaces,
    harbourDayPlaces,
    hillPlaces,
    islaPlaces,
    marigoldPlaces,
    tobinPlaces,
} from "../../src/farm/days";
import { farmerCapsule } from "../../src/farm/farmer";
import { readSignpostArrival } from "../../src/farm/signposts";
import { spawnPosition } from "../../src/scenes/Farm";
import type { Places } from "../../src/kits/diorama-village";
import { measurePieceBody } from "../../src/christmas/SeasonDecor";
import {
    collectPlaceSpots,
    readMapGround,
    readSeasonHouses,
    scatterSeasonPines,
    seasonPlans,
    SeasonPiece,
    type GroundSpot,
    type SeasonMap,
} from "../../src/christmas/placements";

//  A scattered pine has no collider, so a player walks through it: each
//  must stand on open grass, off every path and plot, clear of the map's
//  props, its houses, its roads' ends and every spot the game places.

const maps = Object.keys(seasonPlans) as SeasonMap[];
const distance = (one: GroundSpot, other: GroundSpot) =>
    Math.hypot(one[0] - other[0], one[1] - other[1]);
//  How far a pine's lowest boughs or a heap of presents reach from its
//  spot: the ground under that ring stays off the paths.
const pieceReach = 0.8;

describe("scatterSeasonPines", () => {
    it.each(maps)("lays the same pines on every page on %s", (map) => {
        expect(scatterSeasonPines(map)).toEqual(scatterSeasonPines(map));
        expect(scatterSeasonPines(map)).toHaveLength(
            seasonPlans[map]!.scattered,
        );
    });

    it.each(maps)("keeps the pines on %s off the kept-clear cells", (map) => {
        const plan = seasonPlans[map]!;
        const ground = readMapGround(plan.file);
        const places = plan.places.flatMap(collectPlaceSpots);
        const roadEnds = roads
            .filter(({ from }) => from === map)
            .flatMap(({ position, end }) => [position, end.position])
            .map(([x, , z]): GroundSpot => [x, z]);
        const props = Object.values(plan.file.props)
            .filter(({ kind }) => kind !== "house" && kind !== "particle-area")
            .map(({ position: [x = 0, second = 0, third] }): GroundSpot =>
                third === undefined ? [x, second] : [x, third],
            );
        //  A post stands above a pine's crown, so a pine keeps further
        //  from it than its foot needs: the camera looks north and down,
        //  and a pine just south of a lamp hides the lamp's foot.
        const posts = Object.values(plan.file.props)
            .filter(({ kind }) => kind === "lamppost" || kind === "signpost")
            .map(({ position: [x = 0, second = 0, third] }): GroundSpot =>
                third === undefined ? [x, second] : [x, third],
            );
        const houses = [
            ...readSeasonHouses(map),
            ...plan.built.map(({ house }) => house),
        ];
        const pines = scatterSeasonPines(map);
        for (const { at } of pines) {
            expect(["grass", "meadow"]).toContain(ground(at)?.block);
            for (const place of places)
                expect(distance(at, place)).toBeGreaterThanOrEqual(3.5);
            for (const road of roadEnds)
                expect(distance(at, road)).toBeGreaterThanOrEqual(5);
            for (const prop of props)
                expect(distance(at, prop)).toBeGreaterThanOrEqual(2);
            for (const post of posts)
                expect(distance(at, post)).toBeGreaterThanOrEqual(2.4);
            for (const { at: house, fields } of houses)
                expect(distance(at, house)).toBeGreaterThan(
                    Math.hypot(fields.width, fields.depth) / 2 + 2,
                );
            for (const other of pines)
                if (other.at !== at)
                    expect(distance(at, other.at)).toBeGreaterThanOrEqual(7);
        }
    });

    it.each(maps)(
        "keeps the pieces placed by hand on %s off the walks",
        (map) => {
            const plan = seasonPlans[map]!;
            const ground = readMapGround(plan.file);
            const trees = plan.pieces
                .filter(({ piece }) => piece === SeasonPiece.SquareTree)
                .map(({ at }) => at);
            const props = Object.values(plan.file.props)
                .filter(
                    ({ kind }) => kind !== "house" && kind !== "particle-area",
                )
                .map(({ position: [x = 0, second = 0, third] }): GroundSpot =>
                    third === undefined ? [x, second] : [x, third],
                );
            const places = plan.places.flatMap(collectPlaceSpots);
            //  The square's tree and the heaps at its foot stand on the
            //  square's cobbles by design.
            const pieces = plan.pieces.filter(
                ({ at }) => !trees.some((tree) => distance(at, tree) < 3),
            );
            for (const { at } of pieces) {
                for (let angle = 0; angle < 8; angle += 1) {
                    const block = ground([
                        at[0] + Math.cos((angle * Math.PI) / 4) * pieceReach,
                        at[1] + Math.sin((angle * Math.PI) / 4) * pieceReach,
                    ])?.block;
                    expect(["dirt", "cobblestone"]).not.toContain(block);
                }
                for (const prop of props)
                    expect(distance(at, prop)).toBeGreaterThanOrEqual(1.5);
                for (const place of places)
                    expect(distance(at, place)).toBeGreaterThanOrEqual(1.5);
            }
        },
    );

    it("dresses no map without a plan", () => {
        expect(scatterSeasonPines(FarmMap.MineInside)).toEqual([]);
    });
});

//  Every piece stands a solid body, and a character that starts inside
//  one is not pushed out. So no spot a character is placed at, the
//  player's start, a road's or a signpost's landing, or a villager's stop
//  with its stroll, lies inside a body, by a character's width.

/** Every table of the villagers' stops, with the map a stop stands on
 *  where it names no scene of its own. */
const dayPlaces: readonly [Places, SeasonMap][] = [
    [farmPlaces, FarmMap.Farm],
    [marigoldPlaces, FarmMap.Farm],
    [brookPlaces, FarmMap.Village],
    [tobinPlaces, FarmMap.Village],
    [hillPlaces, FarmMap.Harbour],
    [harbourDayPlaces, FarmMap.Harbour],
    [islaPlaces, FarmMap.Harbour],
];

/** The kit's least stroll round a stop that strolls at all, in metres:
 *  townsfolk.tsx raises a smaller one to it. */
const leastStroll = 0.4;

/** How far round its spot a villager strolls at a stop of `wander`. */
const readStroll = (wander: number) =>
    wander > 0 ? Math.max(wander, leastStroll) : 0;

/** A spot a character is placed at on `map`, and how far round it the
 *  character may stand. */
function listStandSpots(map: SeasonMap) {
    const plan = seasonPlans[map]!;
    const spots = [
        ...plan.places.flatMap(collectPlaceSpots),
        ...roads
            .filter(({ from }) => from === map)
            .flatMap(({ position, end }) => [position, end.position])
            .map(([x, , z]): GroundSpot => [x, z]),
    ].map((at) => ({ at, wander: 0 }));
    if (map === FarmMap.Farm)
        spots.push({ at: [spawnPosition[0], spawnPosition[2]], wander: 0 });
    if (map !== "town" && isSignpostMap(map)) {
        const [x, , z] = readSignpostArrival(map).position;
        spots.push({ at: [x, z], wander: 0 });
    }
    for (const [places, home] of dayPlaces)
        for (const { at, wander, door, scene } of Object.values(places)) {
            if ((scene ?? home) !== map) continue;
            spots.push({ at: [at[0], at[2]], wander: readStroll(wander) });
            for (const step of collectPlaceSpots(door))
                spots.push({ at: step, wander: 0 });
        }
    return spots;
}

describe("the season's solid bodies", () => {
    it.each(maps)(
        "leave every spot a character is placed at on %s outside them",
        (map) => {
            const pieces = [
                ...seasonPlans[map]!.pieces,
                ...scatterSeasonPines(map),
            ];
            const spots = listStandSpots(map);
            expect(spots.length).toBeGreaterThan(0);
            for (const piece of pieces) {
                const { radius, behind } = measurePieceBody(piece);
                const middle: GroundSpot = [
                    piece.at[0] + Math.sin(piece.yawRadians) * behind,
                    piece.at[1] + Math.cos(piece.yawRadians) * behind,
                ];
                for (const { at, wander } of spots)
                    expect(
                        distance(middle, at),
                        `${piece.piece} at ${piece.at.join()} by ${at.join()}`,
                    ).toBeGreaterThan(radius + farmerCapsule.radius + wander);
            }
        },
    );
});

describe("collectPlaceSpots", () => {
    it("finds every point however deep it sits", () => {
        expect(
            collectPlaceSpots({
                door: [1, 1, 2],
                plots: [{ position: [3, 1, 4] }, { position: [5, 1, 6] }],
                size: [2, 3],
            }),
        ).toEqual([
            [1, 2],
            [3, 4],
            [5, 6],
        ]);
    });
});
