// @vitest-environment node
import type { World } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { measureShell } from "../../src/arena/surface";
import { readCarCourt, readCourtSurface } from "../../src/car/court";
import { courseGround } from "../../src/practice/courseGround";
import { tuningDefaults } from "../../src/tuning/defaults";

//  Each world's cars step against that world's court, whatever another
//  world in the same process built at the same version.

/** A world as the cache sees it: only its identity counts. */
const makeWorld = () => ({}) as World;

/** An arena of `length` m, built `version` times. */
const makeArena = (length: number, version: number) => ({
    ...readArenaNumbers({ ...tuningDefaults, arenaLength: length }),
    version,
});

/** How far the nearest of the court's faces is from a point 31 m out
 *  along -x and 4 m up: the end wall of a 64 m court, the floor of an
 *  80 m one. */
const readEndGap = (surface: ReturnType<typeof readCourtSurface>) =>
    measureShell(surface, { x: -31, y: 4, z: 0 }).clearance;

describe("the court's surface", () => {
    it("keeps each world's court apart at the same version", () => {
        const short = makeWorld();
        const long = makeWorld();
        const shortArena = makeArena(64, 2);
        const longArena = makeArena(80, 2);
        for (let round = 0; round < 2; round++) {
            const shortGap = readEndGap(
                readCourtSurface(short, shortArena, tuningDefaults),
            );
            const longGap = readEndGap(
                readCourtSurface(long, longArena, tuningDefaults),
            );
            expect(shortGap).toBeCloseTo(1, 1);
            expect(longGap).toBeGreaterThan(3);
        }
    });

    it("builds a world's court once a version, and again on the next", () => {
        const world = makeWorld();
        const first = readCourtSurface(world, makeArena(64, 1), tuningDefaults);
        expect(readCourtSurface(world, makeArena(64, 1), tuningDefaults)).toBe(
            first,
        );
        expect(
            readCourtSurface(world, makeArena(64, 2), tuningDefaults),
        ).not.toBe(first);
    });

    it("hands the views the court that world's cars last stepped on", () => {
        const world = makeWorld();
        expect(readCarCourt(world, -8)).toBeNull();
        const surface = readCourtSurface(
            world,
            makeArena(80, 3),
            tuningDefaults,
        );
        expect(readCarCourt(makeWorld(), -8)).toBeNull();
        expect(readCarCourt(world, -8)?.surface).toBe(surface);
    });

    it("keeps a court for each ground, so each court's referee reads its own", () => {
        const world = makeWorld();
        const arena = makeArena(64, 1);
        const inside = readCourtSurface(world, arena, tuningDefaults);
        const outdoors = readCourtSurface(
            world,
            arena,
            tuningDefaults,
            courseGround,
        );
        expect(outdoors).not.toBe(inside);
        //  A car on another court stepped last, inside the arena.
        expect(readCourtSurface(world, arena, tuningDefaults)).toBe(inside);
        expect(readCarCourt(world, -8, courseGround)?.surface).toBe(outdoors);
        expect(readCarCourt(world, -8, null)?.surface).toBe(inside);
        expect(readCarCourt(world, -8)?.surface).toBe(inside);
    });
});
