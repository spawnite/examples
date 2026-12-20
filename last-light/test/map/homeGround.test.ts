// @vitest-environment node
import { afterEach, describe, expect, vi } from "vitest";
import {
    bakeMapImage,
    createGroundSurface,
    GroundTrait,
    type HeightfieldSurface,
    type World,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { heightfieldMapSchema, terrainMap } from "@spawnite/schema";
import {
    advanceHomeGround,
    bandRows,
    findHomeGround,
    followGroundSpot,
    spotKeepMetres,
    readHomeGroundOptions,
    homeGroundMetres,
    homeGroundPixels,
    keepHomeGround,
    startHomeGround,
    type HomeGroundBake,
} from "../../src/map/homeGround";
import { mapPathReach } from "../../src/map/mapGround";

//  The sharper ground round the home: its size, its crowns, its pace and
//  when it is baked again.

/** The canopy's crowns as the page's slot lists them, one to a test. */
const crowns: { center: [number, number]; radius: number }[] = [];
vi.mock("../../src/forest/forestCanopy", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/forest/forestCanopy")>()),
    findForestCanopy: () => ({ options: { crowns } }),
}));

/** The engine's bakes this file's ground was read by, one a pass over its
 *  paths. */
const engineBakes = vi.hoisted(() => ({ count: 0 }));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        bakeMapImage: (...args: Parameters<typeof engine.bakeMapImage>) => {
            engineBakes.count++;
            return engine.bakeMapImage(...args);
        },
        startMapImageBake: (
            ...args: Parameters<typeof engine.startMapImageBake>
        ) => {
            engineBakes.count++;
            if (paintClock.isOn) paintClock.now += paintClock.perStart;
            return engine.startMapImageBake(...args);
        },
    };
});

/** A clock the bake moves: each pixel it paints adds `perPixel`
 *  milliseconds to `now`, and each band it starts `perStart`, while
 *  `isOn`. The next pixel painted adds `stall` once more, as a page the
 *  machine set aside for a moment. */
const paintClock = vi.hoisted(() => ({
    isOn: false,
    now: 0,
    perPixel: 0,
    perStart: 0,
    stall: 0,
}));
vi.mock("../../src/gathering/bands", async (importOriginal) => {
    const bands =
        await importOriginal<typeof import("../../src/gathering/bands")>();
    return {
        ...bands,
        readDepthPastLine: (
            ...args: Parameters<typeof bands.readDepthPastLine>
        ) => {
            if (paintClock.isOn) {
                paintClock.now += paintClock.perPixel + paintClock.stall;
                paintClock.stall = 0;
            }
            return bands.readDepthPastLine(...args);
        },
    };
});

/** Reads the paint clock from `performance.now`. */
function startPaintClock(perPixel: number, perStart = 0) {
    Object.assign(paintClock, {
        isOn: true,
        now: 0,
        perPixel,
        perStart,
        stall: 0,
    });
    vi.spyOn(performance, "now").mockImplementation(() => paintClock.now);
}

afterEach(() => {
    crowns.length = 0;
    paintClock.isOn = false;
    engineBakes.count = 0;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** Runs a bake to its end, with no budget. */
function finish(bake: HomeGroundBake) {
    while (!advanceHomeGround(bake, Infinity));
}

/** A flat ground 100 m across, the reaches its paths were searched and
 *  how many points were. */
function standGround(world: { spawn: (...traits: never[]) => unknown }) {
    const surface = createGroundSurface({ ...terrainMap });
    const reaches = new Set<number>();
    const reads = { count: 0 };
    const recording: HeightfieldSurface = {
        ...surface,
        getPathDistanceAt(position, maxDistance) {
            reads.count++;
            reaches.add(maxDistance ?? Number.POSITIVE_INFINITY);
            return surface.getPathDistanceAt(position, maxDistance);
        },
    };
    world.spawn(GroundTrait({ surface: recording }) as never);
    return { reaches, reads };
}

/** The brightness of the pixel over the metres `x`, `z`. */
function readLight(bake: HomeGroundBake, x: number, z: number) {
    const { image } = bake;
    const scale = homeGroundPixels / homeGroundMetres;
    const column = Math.floor((x - image.bounds.minX) * scale);
    const row = Math.floor((z - image.bounds.minZ) * scale);
    const at = (row * image.width + column) * 4;
    return image.data[at] + image.data[at + 1] + image.data[at + 2];
}

/** A lit home `at` metres. */
const homeAt = (x: number, z: number) => ({ x, z });

describe("the ground round the home", () => {
    it("spans the home's 600 m at half a metre a pixel", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        standGround(world);
        const bake = startHomeGround(world, homeAt(10, -20));
        expect(bake.image.bounds).toEqual({
            minX: -290,
            minZ: -320,
            maxX: 310,
            maxZ: 280,
        });
        expect([bake.image.width, bake.image.height]).toEqual([1200, 1200]);
    });

    it("lands whole, its paths searched no farther than its colours read them", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const { reaches } = standGround(world);
        const bake = startHomeGround(world, homeAt(0, 0));
        finish(bake);
        expect(reaches).toEqual(new Set([mapPathReach]));
        //  Every corner of the ground is drawn, and past it stays clear.
        for (const [x, z] of [
            [-40, -40],
            [40, -40],
            [-40, 40],
            [40, 40],
            [0, 0],
        ])
            expect(readLight(bake, x, z), `${x} ${z}`).toBeGreaterThan(0);
        expect(readLight(bake, 200, 200)).toBe(0);
    });

    it("measures its paths in one pass a band of rows, not one a row, each pixel's once", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const { reads } = standGround(world);
        finish(startHomeGround(world, homeAt(0, 0)));
        //  The ground's 100 m square at 2 pixels a metre.
        expect(reads.count).toBe(200 * 200);
        //  A pass reads every segment of the map's paths whatever its
        //  rows: 1,200 passes of one row were about a third of the bake.
        expect(engineBakes.count).toBeLessThanOrEqual(homeGroundPixels / 8);
    });

    it("paints the bytes a bake of each row alone paints, a road across its bands", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        //  A road on the diagonal crosses every band the ground draws.
        const map = heightfieldMapSchema.parse({
            ...terrainMap,
            paths: {
                road: {
                    halfWidth: 2,
                    fade: 4,
                    surface: "dirt",
                    points: [
                        [-45, -45],
                        [45, 45],
                    ],
                },
            },
        });
        world.spawn(GroundTrait({ surface: createGroundSurface(map) }));
        crowns.push({ center: [12, 8], radius: 4 });
        const bake = startHomeGround(world, homeAt(5, -5));
        finish(bake);
        //  The picture as a call a row painted it before the bands.
        const rows = new Uint8ClampedArray(bake.image.data.length);
        for (let row = 0; row < homeGroundPixels; row++)
            rows.set(
                bakeMapImage(
                    world,
                    readHomeGroundOptions(bake, { firstRow: row, rows: 1 }),
                ).data,
                row * homeGroundPixels * 4,
            );
        expect(bake.image.data.every((value, at) => value === rows[at])).toBe(
            true,
        );
        //  The road shows: its corridor draws no hill shading.
        expect(readLight(bake, 0.25, 0.25)).not.toBe(
            readLight(bake, 30.25, -30.25),
        );
    });

    it("counts a band's start against the step's budget", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        standGround(world);
        const bake = startHomeGround(world, homeAt(0, 0));
        //  A band's start takes 0.3 ms, a span of 64 pixels 0.064 ms.
        startPaintClock(0.001, 0.3);
        const spans: number[] = [];
        let isWhole = false;
        while (!isWhole) {
            const startedAt = paintClock.now;
            isWhole = advanceHomeGround(bake, 1);
            spans.push(paintClock.now - startedAt);
        }
        expect(Math.max(...spans)).toBeLessThanOrEqual(1 + 0.3 + 0.064);
    });

    it("stops a step at its budget, past it by one span of pixels at most", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        standGround(world);
        crowns.push({ center: [0, 0], radius: 3 });
        const bake = startHomeGround(world, homeAt(0, 0));
        //  A painted pixel takes 10 us: a span of the engine's 64 pixels
        //  0.64 ms, a row of the ground's 200 pixels 2 ms.
        startPaintClock(0.01);
        const spans: number[] = [];
        let isWhole = false;
        while (!isWhole) {
            const startedAt = paintClock.now;
            isWhole = advanceHomeGround(bake, 1);
            spans.push(paintClock.now - startedAt);
        }
        expect(Math.max(...spans)).toBeLessThanOrEqual(1 + 64 * 0.01 + 1e-9);
        //  The ground's 200 rows of 200 pixels, about 400 ms, over many steps.
        expect(spans.length).toBeGreaterThan(300);
    });

    it("fills each step's budget after one slow pixel, which the engine weighs for many spans after", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        standGround(world);
        const bake = startHomeGround(world, homeAt(0, 0));
        startPaintClock(0.01);
        //  A few steps in, a pixel takes 5 ms more: the engine then holds its
        //  span's cost at about 5.6 ms, fading a twentieth a span.
        for (let step = 0; step < 5; step++) advanceHomeGround(bake, 1);
        paintClock.stall = 5;
        advanceHomeGround(bake, 1);
        const spans: number[] = [];
        for (let step = 0; step < 20; step++) {
            const startedAt = paintClock.now;
            if (advanceHomeGround(bake, 1)) break;
            spans.push(paintClock.now - startedAt);
        }
        expect(spans).toHaveLength(20);
        expect(Math.min(...spans)).toBeGreaterThanOrEqual(1);
    });

    it("draws one soft dark disc a trunk, its crown's radius across", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        standGround(world);
        const bare = startHomeGround(world, homeAt(0, 0));
        finish(bare);
        crowns.push({ center: [12, 8], radius: 4 });
        const bake = startHomeGround(world, homeAt(0, 0));
        finish(bake);
        //  The share of the bare ground's light at each place.
        const readShare = (x: number) =>
            readLight(bake, x, 8.25) / readLight(bare, x, 8.25);
        expect(readShare(12.25)).toBeLessThan(0.75);
        //  Inside the drip line, darker than the open; past it, the open.
        expect(readShare(15.25)).toBeLessThan(0.97);
        expect(readShare(16.75)).toBe(1);
    });
});

/** A page whose frames, and the idle turns asked in them, the test hands
 *  out: a frame with idle time runs each idle turn asked until none is,
 *  however many. */
/** More frames than any bake here takes: a page still asking a turn
 *  after them has lost its way. */
const frameLimit = 100_000;

/** More idle turns than one frame asks. */
const idleLimit = 100;

function standPage() {
    vi.useFakeTimers();
    const frames = new Map<number, FrameRequestCallback>();
    const idles = new Map<number, IdleRequestCallback>();
    let handles = 0;
    vi.stubGlobal("window", globalThis);
    //  The engine's bake reads the page's address for its profile marks.
    vi.stubGlobal("location", new URL("http://localhost/"));
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
        frames.set(++handles, callback);
        return handles;
    });
    vi.stubGlobal("cancelAnimationFrame", (handle: number) =>
        frames.delete(handle),
    );
    vi.stubGlobal("requestIdleCallback", (callback: IdleRequestCallback) => {
        idles.set(++handles, callback);
        return handles;
    });
    vi.stubGlobal("cancelIdleCallback", (handle: number) =>
        idles.delete(handle),
    );
    const page = {
        /** Whether a frame ends with idle time. */
        hasIdle: true,
        /** Takes the idle turn asked for first, as the browser starts it. */
        takeIdle: () => {
            const [handle, callback] = [...idles][0] ?? [];
            if (handle !== undefined) idles.delete(handle);
            return callback;
        },
        /** Runs the frame's callbacks only. */
        startFrame: () => {
            const due = [...frames.values()];
            frames.clear();
            for (const callback of due) callback(performance.now());
        },
        /** Runs one frame, then its idle turns where it has idle time, and
         *  says how many milliseconds the frame's work took. */
        runFrame: () => {
            const startedAt = performance.now();
            page.startFrame();
            //  A frame's idle time runs what it asked, and a callback that
            //  asks again without end fails the test rather than hang it.
            let idles = 0;
            if (page.hasIdle)
                for (let turn = page.takeIdle(); turn; turn = page.takeIdle()) {
                    if (++idles > idleLimit)
                        throw new Error(`still idle after ${idleLimit} turns`);
                    turn({ didTimeout: false, timeRemaining: () => 10 });
                }
            return performance.now() - startedAt;
        },
        /** Runs frames while a turn is asked, and says how many ran. A
         *  page still asking after `limit` frames fails the test rather
         *  than hang it. */
        runFrames: (limit = frameLimit) => {
            let count = 0;
            while (page.isAsked()) {
                if (count >= limit)
                    throw new Error(`still asked after ${limit} frames`);
                page.runFrame();
                count++;
            }
            return count;
        },
        isAsked: () => frames.size > 0 || idles.size > 0,
    };
    return page;
}

/** The picture `bake` gives once whole, baked at once. */
function bakeWhole(world: World, home: { x: number; z: number }) {
    const bake = startHomeGround(world, home);
    finish(bake);
    return bake.image;
}

describe("the spot the sharper ground follows", () => {
    it("is the home once one stands, wherever the reader is", () => {
        const home = { x: 40, z: -20 };
        expect(
            followGroundSpot(null, { home, reader: { x: 500, z: 500 } }),
        ).toEqual(home);
        expect(
            followGroundSpot({ x: 0, z: 0 }, { home, reader: null }),
        ).toEqual(home);
    });

    it("before a home, is where the reader stands, kept while they stay near it, so the map round them is sharp while they choose", () => {
        const reader = { x: 133, z: -71 };
        //  Rounded, so a step moves no spot.
        const spot = followGroundSpot(null, { home: null, reader });
        expect(spot).toEqual({ x: 125, z: -75 });
        //  Kept while the reader stays within the keep: one bake serves a
        //  walk round it, and its edge stays far off.
        const near = { x: spot!.x + spotKeepMetres - 1, z: spot!.z };
        expect(followGroundSpot(spot, { home: null, reader: near })).toBe(spot);
        expect(spotKeepMetres).toBeLessThanOrEqual(homeGroundMetres / 4);
        //  Past it, the spot moves to the reader.
        const far = { x: spot!.x + spotKeepMetres + 30, z: spot!.z };
        expect(followGroundSpot(spot, { home: null, reader: far })).toEqual({
            x: 300,
            z: -75,
        });
        //  No reader yet and no home: nothing to bake round.
        expect(followGroundSpot(null, { home: null, reader: null })).toBeNull();
    });
});

describe("keeping the ground round the home", () => {
    const readyWorld = (world: World) => {
        standGround(world as never);
        crowns.push({ center: [0, 0], radius: 3 });
        return world;
    };

    it("bakes it in the background once a home stands, and again when the lantern moves", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        let home: { x: number; z: number } | null = null;
        const stop = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(5000);
        expect(page.isAsked()).toBe(false);
        home = homeAt(20, 10);
        vi.advanceTimersByTime(2000);
        page.runFrames();
        const first = findHomeGround(world, home);
        expect(first?.bounds.minX).toBe(-280);
        vi.advanceTimersByTime(5000);
        expect(page.isAsked()).toBe(false);
        home = homeAt(-40, 30);
        expect(findHomeGround(world, home)).toBeUndefined();
        vi.advanceTimersByTime(2000);
        page.runFrames();
        expect(findHomeGround(world, home)?.bounds.minX).toBe(-340);
        stop();
        vi.advanceTimersByTime(5000);
        expect(page.isAsked()).toBe(false);
    });

    it("sets up in a turn of its own, then bakes a turn a frame however long the frame idles", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        const filtered = vi.spyOn(crowns, "filter");
        const home = homeAt(20, 10);
        const stop = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(2000);
        //  The look between turns reads no crowns and allocates nothing.
        expect(filtered).not.toHaveBeenCalled();
        expect(page.isAsked()).toBe(true);
        page.runFrame();
        expect(filtered).toHaveBeenCalledOnce();
        //  A painted pixel takes 10 us, so the ground takes about 400 ms:
        //  a millisecond a frame, past it by a span of 64 pixels at most.
        startPaintClock(0.01);
        for (let frame = 0; frame < 50; frame++) {
            const work = page.runFrame();
            expect(work).toBeGreaterThanOrEqual(1);
            expect(work).toBeLessThanOrEqual(1 + 64 * 0.01);
        }
        expect(findHomeGround(world, home)?.height).toBeLessThan(
            homeGroundPixels,
        );
        //  The rest, at 1.64 ms a frame at most, over 190 frames at least.
        expect(page.runFrames()).toBeGreaterThan(190);
        expect(filtered).toHaveBeenCalledOnce();
        expect(findHomeGround(world, home)?.height).toBe(homeGroundPixels);
        stop();
    });

    it("bakes a turn every frame of a page with no idle time, each at the next frame's start", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        page.hasIdle = false;
        const home = homeAt(20, 10);
        const stop = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(2000);
        //  The first frame asks its idle turn, which the second starts with:
        //  the set-up.
        page.runFrame();
        page.runFrame();
        expect(engineBakes.count).toBe(0);
        startPaintClock(0.01);
        for (let frame = 0; frame < 50; frame++) {
            const work = page.runFrame();
            expect(work).toBeGreaterThan(0);
            expect(work).toBeLessThanOrEqual(1 + 64 * 0.01);
        }
        //  Frames with and without idle time in turn: still a turn at most
        //  a frame.
        for (let frame = 0; frame < 50; frame++) {
            page.hasIdle = frame % 3 === 0;
            expect(page.runFrame()).toBeLessThanOrEqual(1 + 64 * 0.01);
        }
        page.hasIdle = false;
        page.runFrames();
        expect(findHomeGround(world, home)?.height).toBe(homeGroundPixels);
        stop();
    });

    it("gives the map opened mid-bake the rows baked so far, and the whole once baked", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        const home = homeAt(20, 10);
        const stop = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(2000);
        page.runFrame();
        expect(findHomeGround(world, home)).toBeUndefined();
        startPaintClock(0.01);
        //  The ground's rows run from 480 to 680 of 1,200.
        let part = findHomeGround(world, home);
        for (let frame = 0; !part || part.height < 560; frame++) {
            expect(page.isAsked()).toBe(true);
            expect(frame).toBeLessThan(frameLimit);
            page.runFrame();
            part = findHomeGround(world, home);
        }
        expect(part.height).toBeLessThan(homeGroundPixels);
        expect(part.height % bandRows).toBe(0);
        expect(part.width).toBe(homeGroundPixels);
        expect(part.bounds).toEqual({
            minX: -280,
            minZ: -290,
            maxX: 320,
            maxZ: -290 + part.height / 2,
        });
        expect(findHomeGround(world, homeAt(80, 80))).toBeUndefined();
        const rows = part.height * homeGroundPixels * 4;
        paintClock.isOn = false;
        const whole = bakeWhole(world, home);
        expect(part.data).toEqual(whole.data.subarray(0, rows));
        paintClock.isOn = true;
        page.runFrames();
        const baked = findHomeGround(world, home);
        expect(baked?.height).toBe(homeGroundPixels);
        expect(baked?.data).toEqual(whole.data);
        stop();
    });

    it("cancels the turn it asked for when stopped, a frame's or its idle turn", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        const home = homeAt(20, 10);
        const stopFrame = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(2000);
        expect(page.isAsked()).toBe(true);
        stopFrame();
        expect(page.isAsked()).toBe(false);
        const stopIdle = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(1000);
        page.startFrame();
        expect(page.isAsked()).toBe(true);
        stopIdle();
        expect(page.isAsked()).toBe(false);
        //  Neither the looks nor the turn stay.
        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(60_000);
        expect(findHomeGround(world, home)).toBeUndefined();
    });

    it("bakes a turn a frame in the frame where the browser has no idle turns", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        vi.stubGlobal("requestIdleCallback", undefined);
        const home = homeAt(20, 10);
        const stop = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(1000);
        startPaintClock(0.01);
        let frames = 0;
        while (page.isAsked()) {
            if (frames >= frameLimit)
                throw new Error(`still asked after ${frameLimit} frames`);
            page.startFrame();
            frames++;
        }
        expect(frames).toBeGreaterThan(300);
        expect(findHomeGround(world, home)?.height).toBe(homeGroundPixels);
        stop();
    });

    it("drops a bake half done when the home moves under it, and bakes the new place whole", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        let home = homeAt(20, 10);
        const stop = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(2000);
        startPaintClock(0.01);
        //  The set-up, the crowns and a few bands.
        for (let frame = 0; frame < 5; frame++) page.runFrame();
        expect(findHomeGround(world, home)).toBeDefined();
        home = homeAt(80, 80);
        page.runFrames();
        expect(findHomeGround(world, homeAt(20, 10))).toBeUndefined();
        vi.advanceTimersByTime(2000);
        page.runFrames();
        const moved = findHomeGround(world, home);
        expect(moved?.bounds).toEqual({
            minX: -220,
            minZ: -220,
            maxX: 380,
            maxZ: 380,
        });
        paintClock.isOn = false;
        expect(moved?.data).toEqual(bakeWhole(world, home).data);
        stop();
    });

    it("keeps the last whole ground for a map opened while the next bakes, wherever it still holds the reader", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        let spot = homeAt(20, 10);
        const stop = keepHomeGround(world, () => spot);
        vi.advanceTimersByTime(2000);
        page.runFrames();
        const first = findHomeGround(world, spot);
        expect(first?.height).toBe(homeGroundPixels);
        //  The reader walked 150 m on: the spot moves, its bake not begun.
        spot = homeAt(170, 10);
        const reader = { x: 171, z: 10 };
        expect(findHomeGround(world, spot, reader)).toBe(first);
        //  Past the last ground's edge, it holds nothing of the reader.
        expect(findHomeGround(world, spot, { x: 400, z: 10 })).toBeUndefined();
        vi.advanceTimersByTime(2000);
        page.runFrames();
        const next = findHomeGround(world, spot, reader);
        expect(next).not.toBe(first);
        expect(next?.height).toBe(homeGroundPixels);
        stop();
    });

    it("publishes and asks nothing once stopped, a turn the browser had started included", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        const home = homeAt(20, 10);
        const stop = keepHomeGround(world, () => home);
        vi.advanceTimersByTime(2000);
        page.runFrame();
        startPaintClock(0.01);
        page.runFrame();
        //  The browser has begun the next turn as the page stops.
        page.startFrame();
        const started = page.takeIdle();
        expect(started).toBeDefined();
        stop();
        started?.({ didTimeout: true, timeRemaining: () => 0 });
        vi.advanceTimersByTime(5000);
        expect(page.isAsked()).toBe(false);
        expect(findHomeGround(world, home)).toBeUndefined();
    });

    it("bakes again once the forest's crowns stand, after a bake that went without them", ({
        createTestWorld,
    }) => {
        const world = createTestWorld().world as never as World;
        standGround(world as never);
        const page = standPage();
        const home = homeAt(0, 0);
        const stop = keepHomeGround(world, () => home);
        //  A minute of looks with no crowns, then the bare ground.
        vi.advanceTimersByTime(62_000);
        page.runFrames();
        const bare = findHomeGround(world, home);
        expect(bare?.height).toBe(homeGroundPixels);
        vi.advanceTimersByTime(5000);
        expect(page.isAsked()).toBe(false);
        crowns.push({ center: [12, 8], radius: 4 });
        vi.advanceTimersByTime(2000);
        expect(page.isAsked()).toBe(true);
        page.runFrames();
        const crowned = findHomeGround(world, home);
        expect(crowned).not.toBe(bare);
        expect(crowned?.data).toEqual(bakeWhole(world, home).data);
        vi.advanceTimersByTime(5000);
        expect(page.isAsked()).toBe(false);
        stop();
    });

    it("rests while the page must not bake, as a night fought, and goes on after", ({
        createTestWorld,
    }) => {
        const world = readyWorld(createTestWorld().world);
        const page = standPage();
        const home = homeAt(20, 10);
        let canBake = false;
        const stop = keepHomeGround(
            world,
            () => home,
            () => canBake,
        );
        vi.advanceTimersByTime(5000);
        expect(page.isAsked()).toBe(false);
        canBake = true;
        vi.advanceTimersByTime(2000);
        expect(page.isAsked()).toBe(true);
        startPaintClock(0.01);
        for (let frame = 0; frame < 3; frame++) page.runFrame();
        canBake = false;
        page.runFrames();
        vi.advanceTimersByTime(5000);
        expect(page.isAsked()).toBe(false);
        expect(findHomeGround(world, home)?.height ?? 0).toBeLessThan(
            homeGroundPixels,
        );
        canBake = true;
        vi.advanceTimersByTime(2000);
        page.runFrames();
        expect(findHomeGround(world, home)?.height).toBe(homeGroundPixels);
        stop();
    });
});
