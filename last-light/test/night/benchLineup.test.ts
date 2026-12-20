// @vitest-environment node
import { destroy, spawn, type Entity } from "@spawnite/engine/core";
import {
    it as worldIt,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeepShadeTrait } from "../../src/deep/population";
import {
    isCrowdStood,
    keepLooper,
    LineupGroup,
    LineupRun,
    placeRanges,
    RangeKind,
    rangeMetres,
    readCostRunners,
    readLineupMoves,
    readShadeBench,
    turnLoopers,
} from "../../src/night/bench";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";

//  The runners' lineups as a room's settings name them: the cost group's
//  count of runners among its eight, how a group moves, and the lanes a
//  looping creature runs between.

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("the cost group's runners", () => {
    it("are four where the room names none", () => {
        expect(readCostRunners()).toBe(4);
    });

    it.each([
        ["0", 0],
        ["8", 8],
        ["3", 3],
    ])("are %s where the room names %s", (value, runners) => {
        vi.stubEnv("SCENE_LINEUP_RUNNERS", value);
        expect(readCostRunners()).toBe(runners);
    });

    it.each(["2.5", "-1", "9", "four", ""])(
        "refuse %j, naming the setting and a whole count from 0 to 8",
        (value) => {
            vi.stubEnv("SCENE_LINEUP_RUNNERS", value);
            expect(() => readCostRunners()).toThrow(
                /SCENE_LINEUP_RUNNERS=.* a whole number from 0 to 8/,
            );
        },
    );
});

//  The crowd's settings are read as the game loads, before anything
//  stands, so a wrong lineup setting stands nothing, and a game with no
//  lineup never reads them.
describe("the bench's settings, read before anything stands", () => {
    it.each([
        ["alone", undefined],
        ["beside a crowd", "1"],
    ])("refuse a run the cost group cannot take, %s", (_, shades) => {
        vi.stubEnv("SCENE_LINEUP", "12");
        vi.stubEnv("SCENE_LINEUP_GROUP", "runners");
        vi.stubEnv("SCENE_LINEUP_RUN", "in");
        vi.stubEnv("SCENE_BENCH_AFTER", "5");
        if (shades) vi.stubEnv("SCENE_SHADES", shades);
        expect(() => readShadeBench()).toThrow(/SCENE_LINEUP_RUN/);
    });

    it("refuse a count of runners past the eight", () => {
        vi.stubEnv("SCENE_LINEUP", "12");
        vi.stubEnv("SCENE_LINEUP_GROUP", "runners");
        vi.stubEnv("SCENE_LINEUP_RUNNERS", "9");
        expect(() => readShadeBench()).toThrow(/SCENE_LINEUP_RUNNERS/);
    });

    //  The group is read with the rest, so the lineup stands from the
    //  same record its settings were checked against, whatever the
    //  settings were as the bench loaded.
    it("read the group with its moves, as they stand when the bench is read", () => {
        vi.stubEnv("SCENE_LINEUP", "12");
        vi.stubEnv("SCENE_LINEUP_GROUP", "runners");
        vi.stubEnv("SCENE_LINEUP_RUN", "loop");
        expect(readShadeBench()?.lineupMoves).toEqual({
            group: LineupGroup.Runners,
            costRunners: 4,
            run: LineupRun.Loop,
        });
    });

    //  A name every object inherits, such as `constructor`, is no group
    //  either, and stands the plain lineup as a typo does.
    it.each(["runers", "constructor", "__proto__", "toString"])(
        "stand the plain lineup for %j, a group it does not know",
        (setting) => {
            expect(readLineupMoves(setting)).toEqual({
                group: LineupGroup.Plain,
                costRunners: 0,
                run: null,
            });
        },
    );

    //  The page and its room compose one step, so the page's address
    //  reads the same lineup as the room's settings, or the room refuses
    //  the page at its welcome.
    it("read the same lineup from the page's address as from the room's settings", () => {
        vi.stubEnv("SCENE_LINEUP", "12");
        vi.stubEnv("SCENE_LINEUP_GROUP", "runners");
        vi.stubEnv("SCENE_LINEUP_RUN", "loop");
        vi.stubEnv("SCENE_LINEUP_RUNNERS", "2");
        const room = readShadeBench();
        vi.unstubAllEnvs();
        vi.stubGlobal("window", {
            location: {
                search: "?lineup=12&lineupGroup=runners&lineupRun=loop&lineupRunners=2",
            },
        });
        try {
            expect(readShadeBench()).toEqual(room);
        } finally {
            vi.unstubAllGlobals();
        }
        expect(room?.lineupMoves).toEqual({
            group: LineupGroup.Runners,
            costRunners: 2,
            run: LineupRun.Loop,
        });
    });

    it("read no lineup setting where no lineup stands", () => {
        vi.stubEnv("SCENE_LINEUP_RUN", "loop");
        expect(readShadeBench()).toBeUndefined();
    });
});

describe("the lineup's settings, read together", () => {
    it("count and move the cost group", () => {
        vi.stubEnv("SCENE_LINEUP_RUNNERS", "2");
        vi.stubEnv("SCENE_LINEUP_RUN", "loop");
        expect(readLineupMoves("runners")).toEqual({
            group: LineupGroup.Runners,
            costRunners: 2,
            run: LineupRun.Loop,
        });
    });

    it("move the runner's group, which counts no runners", () => {
        vi.stubEnv("SCENE_LINEUP_RUN", "in");
        expect(readLineupMoves("runner")).toEqual({
            group: LineupGroup.Runner,
            costRunners: 0,
            run: LineupRun.In,
        });
    });

    it("refuse a count of runners for any group but the cost group", () => {
        vi.stubEnv("SCENE_LINEUP_RUNNERS", "8");
        expect(() => readLineupMoves("runner")).toThrow(
            /SCENE_LINEUP_RUNNERS=8 counts .*SCENE_LINEUP_GROUP=runners/,
        );
    });

    it("refuse a run for a group that has none", () => {
        vi.stubEnv("SCENE_LINEUP_RUN", "loop");
        expect(() => readLineupMoves("1")).toThrow(
            /SCENE_LINEUP_RUN=loop moves .*SCENE_LINEUP_GROUP=runner/,
        );
        expect(() => readLineupMoves(undefined)).toThrow(/SCENE_LINEUP_RUN/);
    });

    it("let a group stand with a run of 0", () => {
        vi.stubEnv("SCENE_LINEUP_RUN", "0");
        expect(readLineupMoves("1")).toEqual({
            group: LineupGroup.Ashen,
            costRunners: 0,
            run: null,
        });
    });
});

//  The creature shot list stands one kind at each of its three distances,
//  apart enough that the play camera turned on one leaves the others out.
describe("the ranges lineup", () => {
    it("stands the kind a room names at 3, 10 and 25 m, with no other lineup", () => {
        vi.stubEnv("SCENE_LINEUP_KIND", "flame-biter");
        expect(readShadeBench()).toMatchObject({
            lineup: 0,
            ranges: RangeKind.FlameBiter,
        });
        expect(rangeMetres).toEqual([3, 10, 25]);
    });

    it("stands it from the place and the facing a room names, away from the spawn", () => {
        vi.stubEnv("SCENE_LINEUP_KIND", "common");
        vi.stubEnv("SCENE_LINEUP_AT", "-369.4,-1014.9,90");
        expect(readShadeBench()).toMatchObject({
            from: { x: -369.4, z: -1014.9 },
            facing: Math.PI / 2,
        });
    });

    it.each([
        "-369.4,-1014.9",
        "-369.4,,90",
        " ,-1014.9,90",
        "-369.4,-1014.9,400",
    ])("refuses a place that is not x, z and degrees: %s", (value) => {
        vi.stubEnv("SCENE_LINEUP_KIND", "common");
        vi.stubEnv("SCENE_LINEUP_AT", value);
        expect(() => readShadeBench()).toThrow(/x,z,degrees/);
    });

    it("reads the same kind from the page's address as from the room's settings", () => {
        vi.stubEnv("SCENE_LINEUP_KIND", "heavy");
        const room = readShadeBench();
        vi.unstubAllEnvs();
        vi.stubGlobal("window", { location: { search: "?lineupKind=heavy" } });
        try {
            expect(readShadeBench()).toEqual(room);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it.each([
        [
            "an unknown kind",
            { SCENE_LINEUP_KIND: "shade" },
            /SCENE_LINEUP_KIND=shade .*common/,
        ],
        [
            "a lineup beside it",
            { SCENE_LINEUP_KIND: "common", SCENE_LINEUP: "12" },
            /SCENE_LINEUP_KIND=common .*leave out SCENE_LINEUP=12/,
        ],
        [
            "a group beside it",
            { SCENE_LINEUP_KIND: "common", SCENE_LINEUP_GROUP: "1" },
            /SCENE_LINEUP_KIND=common .*leave out SCENE_LINEUP_GROUP=1/,
        ],
    ])("refuses %s", (_, settings, message) => {
        for (const [name, value] of Object.entries(settings))
            vi.stubEnv(name, value);
        expect(() => readShadeBench()).toThrow(message);
    });

    it("stands each distance on its own bearing, facing the spawn", () => {
        const facing = Math.PI / 3;
        const places = placeRanges({ x: 10, z: -4 }, facing);
        expect(places.map((place) => place.metres)).toEqual(rangeMetres);
        const bearings = places.map((place) => {
            const dx = place.x - 10;
            const dz = place.z + 4;
            expect(Math.hypot(dx, dz)).toBeCloseTo(place.metres, 6);
            //  Ahead of a facing is (-sin, -cos), as the spawn faces.
            return Math.atan2(-dx, -dz) - facing;
        });
        //  Angles a turn apart are the same angle.
        const wrap = (angle: number) =>
            Math.atan2(Math.sin(angle), Math.cos(angle));
        //  Each pair at least 60 degrees apart, past the half-width of a
        //  16:9 frame at the play camera's field of view.
        for (const [index, bearing] of bearings.entries())
            for (const other of bearings.slice(index + 1))
                expect(Math.abs(wrap(bearing - other))).toBeGreaterThanOrEqual(
                    Math.PI / 3 - 1e-9,
                );
        for (const [index, place] of places.entries())
            expect(
                wrap(place.turn - (facing + bearings[index] + Math.PI)),
            ).toBeCloseTo(0, 6);
    });
});

describe("a looping creature's lane", () => {
    worldIt("goes with its creature, ends and all", ({ createTestWorld }) => {
        const made = createTestWorld();
        let creature: Entity | undefined;
        let ends: [Entity, Entity] | undefined;
        runAuthoritativeSystemForTest(made, (step) => {
            creature = spawn(step, { traits: [] });
            ends = [spawn(step, { traits: [] }), spawn(step, { traits: [] })];
            keepLooper(step.world, { creature, ends, at: 0 });
        });
        runAuthoritativeSystemForTest(made, (step) => destroy(step, creature!));
        runAuthoritativeSystemForTest(made, (step) => turnLoopers(step));
        expect(ends!.map((end) => end.isAlive())).toEqual([false, false]);
    });
});

//  The bench stands its crowd once, and counts it stood by the shades it
//  finds, so the valley's own creatures, a camp's guards among them, must
//  not count, or no lineup ever stands on the valley.
describe("the crowd's stood check", () => {
    worldIt.for([
        ["a watcher", ShadeKind.Watcher, false, false],
        ["a Deep shade", ShadeKind.Shade, true, false],
        ["a Deep breaker", ShadeKind.Breaker, true, false],
        ["a crowd's shade", ShadeKind.Shade, false, true],
    ] as const)(
        "counts %s, standing the crowd: %s",
        ([, kind, isDeep, isStood], { createTestWorld }) => {
            const made = createTestWorld();
            runAuthoritativeSystemForTest(made, (step) => {
                spawn(step, {
                    position: [0, 0, 0],
                    traits: [
                        ShadeTrait({ kind }),
                        ...(isDeep ? [DeepShadeTrait()] : []),
                    ],
                });
            });
            runAuthoritativeSystemForTest(made, (step) =>
                expect(isCrowdStood(step.world)).toBe(isStood),
            );
        },
    );
});
