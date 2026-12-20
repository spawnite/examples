import { describe, expect, it } from "vitest";
import {
    findFightPlace,
    fightPlaceTuning,
    isFightPlaceKept,
    pickFightPlace,
    type FightPlaceOptions,
    type FightPlaceResult,
} from "../../src/farm/dogFightPlace";
import type { GroundPoint } from "../../src/combat/swordplay";
import { farmAreas, FarmArea } from "../../src/farm/areas";
import {
    hayknotVariants,
    type HayknotVariant,
} from "../../src/combat/hayknots";
import { measureToSegment } from "./groundSegment";

const everywhere = () => true;

/** A pea at the origin with the reach of the farm's peas, and the player
 *  3 m south of it. */
const pea: FightPlaceOptions = {
    player: { x: 0, z: 3 },
    enemies: [{ x: 0, z: 0, reach: 4 }],
    isFree: everywhere,
    isReachable: everywhere,
};

/** The farm's enemies of `area` with ids `ids`, at their reach. */
const readEnemies = (area: FarmArea, ids: readonly string[]) =>
    farmAreas[area].enemies
        .filter((enemy) => ids.includes(enemy.id))
        .map(({ kind, position: [x, , z] }) => ({
            x,
            z,
            reach: hayknotVariants[kind as HayknotVariant].reach,
        }));

/** Where the yard's road scarecrow and the lane's path and woods peas all
 *  reach round the player, so the half circle behind holds no clear
 *  place. */
const crossroads: FightPlaceOptions = {
    player: { x: -9.5, z: -4.75 },
    enemies: [
        ...readEnemies(FarmArea.Yard, ["road"]),
        ...readEnemies(FarmArea.Lane, ["path", "woods"]),
    ],
    isFree: everywhere,
    isReachable: everywhere,
};

describe("where the guide dog waits in a fight", () => {
    it.each<{
        name: string;
        options: FightPlaceOptions;
        held: GroundPoint;
        /** The side of the player it lands on: behind, east or west. */
        side: "behind" | "east" | "west" | "none";
    }>([
        {
            name: "behind the player, away from the pea",
            options: pea,
            held: { x: 0, z: 1.5 },
            side: "behind",
        },
        {
            name: "to the nearest clear side where a wall stands behind",
            options: { ...pea, isFree: (point) => point.z < 4 },
            held: { x: 3, z: 2 },
            side: "east",
        },
        {
            name: "to the other side where it stands west",
            options: { ...pea, isFree: (point) => point.z < 4 },
            held: { x: -3, z: 2 },
            side: "west",
        },
        //  A shut gate behind the player, which the dog cannot walk past.
        {
            name: "to the nearest side it can walk to where a gate shuts behind",
            options: { ...pea, isReachable: (point) => point.z < 4 },
            held: { x: 3, z: 2 },
            side: "east",
        },
        {
            name: "nowhere where no ground round the player is clear",
            options: { ...pea, isFree: () => false },
            held: { x: 0, z: 1.5 },
            side: "none",
        },
    ])("goes $name", ({ options, held, side }) => {
        const found = findFightPlace(options, held);
        if (side === "none") {
            expect(found).toBeNull();
            return;
        }
        expect(found?.isClear).toBe(true);
        if (!found) return;
        const { place } = found;
        const { player } = options;
        if (side === "behind") {
            expect(place.z).toBeGreaterThan(player.z + 1);
            expect(Math.abs(place.x)).toBeLessThan(0.5);
        } else {
            expect(Math.sign(place.x)).toBe(side === "east" ? 1 : -1);
            expect(place.z).toBeLessThan(4);
        }
    });

    it.each<{ name: string; options: FightPlaceOptions }>([
        { name: "a pea 3 m off", options: pea },
        {
            name: "a pea the player hugs",
            options: { ...pea, player: { x: 0, z: 0.6 } },
        },
        {
            name: "a boss that slams all round",
            options: {
                ...pea,
                player: { x: 1, z: 1 },
                enemies: [{ x: 0, z: 0, reach: 3.8 }],
            },
        },
        {
            name: "two enemies, one each side of the player",
            options: {
                player: { x: 0, z: 3 },
                enemies: [
                    { x: 0, z: 0, reach: 4 },
                    { x: 1.5, z: 6.5, reach: 2.2 },
                ],
                isFree: everywhere,
                isReachable: everywhere,
            },
        },
    ])("stands clear of every reach and line with $name", ({ options }) => {
        const found = findFightPlace(options, options.player);
        expect(found?.isClear).toBe(true);
        if (!found) return;
        const { place } = found;
        for (const enemy of options.enemies) {
            expect(
                Math.hypot(place.x - enemy.x, place.z - enemy.z),
            ).toBeGreaterThanOrEqual(
                enemy.reach + fightPlaceTuning.clearOfReach,
            );
            expect(
                measureToSegment(place, options.player, enemy),
            ).toBeGreaterThanOrEqual(fightPlaceTuning.clearOfLine);
        }
        expect(isFightPlaceKept(options, place)).toBe(true);
    });

    it.each<{ name: string; player: GroundPoint; isKept: boolean }>([
        { name: "where it was picked", player: { x: 0, z: 3 }, isKept: true },
        //  The player circling a few steps round the pea turns the line a
        //  little: not enough to move for.
        {
            name: "while the player circles a step",
            player: { x: 1, z: 2.8 },
            isKept: true,
        },
        {
            name: "once the line swings onto it",
            player: { x: 0, z: 8 },
            isKept: false,
        },
        {
            name: "once the player walks well off",
            player: { x: 9, z: 3 },
            isKept: false,
        },
    ])("keeps its place $name: $isKept", ({ player, isKept }) => {
        const found = findFightPlace(pea, { x: 0, z: 1.5 });
        expect(found).not.toBeNull();
        if (!found) return;
        expect(isFightPlaceKept({ ...pea, player }, found.place)).toBe(isKept);
    });

    it("finds a place round the player where three enemies reach behind it", () => {
        const found = findFightPlace(crossroads, { x: -8.5, z: -4.7 });
        expect(found).not.toBeNull();
        if (!found) return;
        expect(Number.isFinite(found.place.x)).toBe(true);
        expect(Number.isFinite(found.place.z)).toBe(true);
        //  Round on the enemy's side, clear as it likes.
        expect(found.isClear).toBe(true);
    });

    it("takes the free place with the most room where none is clear", () => {
        //  Only the two places 2.8 m to either side are free, each inside a
        //  reach the other is not as deep in.
        const options: FightPlaceOptions = {
            ...pea,
            enemies: [
                { x: 0, z: 0, reach: 4 },
                { x: 4, z: 6, reach: 4 },
            ],
            isFree: (point) =>
                Math.abs(point.z - 3) < 0.01 &&
                Math.abs(Math.abs(point.x) - 2.8) < 0.01,
        };
        const found = findFightPlace(options, { x: 0, z: 1.5 });
        expect(found).toEqual({
            place: { x: expect.closeTo(-2.8), z: expect.closeTo(3) },
            isClear: false,
        });
        //  Past a gate it cannot walk round, the roomier side is none.
        expect(
            findFightPlace(
                { ...options, isReachable: (point) => point.x > 0 },
                { x: 0, z: 1.5 },
            )?.place,
        ).toEqual({ x: expect.closeTo(2.8), z: expect.closeTo(3) });
    });

    //  The fallback ground above, the player at it and the dog's last
    //  place left far off, which scores more room than anything near.
    it.each<{
        name: string;
        found: FightPlaceResult | null;
        held: GroundPoint | null;
        picked: GroundPoint | null;
    }>([
        {
            name: "a clear place over a held one",
            found: { place: { x: 2.8, z: 3 }, isClear: true },
            held: { x: -2.8, z: 3 },
            picked: { x: 2.8, z: 3 },
        },
        {
            name: "a held place near the player over one no roomier by the margin",
            found: { place: { x: 2.8, z: 3 }, isClear: false },
            held: { x: -2.8, z: 3 },
            picked: { x: -2.8, z: 3 },
        },
        {
            name: "a place found over a held one left far off",
            found: { place: { x: -2.8, z: 3 }, isClear: false },
            held: { x: 0, z: 25 },
            picked: { x: -2.8, z: 3 },
        },
        {
            name: "nothing over a held one left far off where none is found",
            found: null,
            held: { x: 0, z: 25 },
            picked: null,
        },
        {
            name: "a held place near the player where none is found",
            found: null,
            held: { x: -2.8, z: 3 },
            picked: { x: -2.8, z: 3 },
        },
    ])("picks $name", ({ found, held, picked }) => {
        const options: FightPlaceOptions = {
            ...pea,
            enemies: [
                { x: 0, z: 0, reach: 4 },
                { x: 4, z: 6, reach: 4 },
            ],
        };
        expect(pickFightPlace(options, found, held)).toEqual(picked);
    });

    it("finds a finite place for a dog not yet placed, from the player", () => {
        const found = findFightPlace(pea, { x: Infinity, z: 0 });
        expect(found?.isClear).toBe(true);
        expect(found?.place).toEqual(findFightPlace(pea, pea.player)?.place);
    });
});
