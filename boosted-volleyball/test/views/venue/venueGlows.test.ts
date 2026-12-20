// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BufferGeometry, Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { positionGeometry } from "three/tsl";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import models from "../../../src/models.json";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    Fixture,
    gatherFixtures,
    glowRules,
    GlowOn,
    pickShoreLamps,
    streakGap,
} from "../../../src/views/light/glowRule";
import { matchLight } from "../../../src/views/light/matchLight";
import { createKitMaterials } from "../../../src/views/venue/venueMaterials";
import {
    assembleFlight,
    prepareSeaside,
    readVenueFiles,
} from "../../../src/views/venue/Venue";
import {
    readFixtureClass,
    readLitFaces,
    readMeshes,
    readPiecePath,
    readPlain,
} from "../../../src/views/venue/venueGeometry";
import {
    beamSweep,
    hillside,
    rides,
    venueLayout,
} from "../../../src/views/venue/venueLayout";
import {
    everyScreen,
    isBallScreen,
    VenueScreen,
} from "../../../src/views/venue/venueScreens";

// The loader needs image handles for the four shared models. No pixel
// data is sampled by the placement or lighting checks.
vi.stubGlobal("self", globalThis);
vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1 }));
afterAll(() => vi.unstubAllGlobals());
const numbers = readArenaNumbers(tuningDefaults);
type SetOfMeshes = ReturnType<typeof prepareSeaside>["play"];
const built = new Map<boolean, Map<VenueScreen, SetOfMeshes>>();
function readSet(low: boolean, screen: VenueScreen) {
    const set = built.get(low)?.get(screen);
    if (!set) throw new Error("Missing venue for " + screen);
    return set;
}

async function readScene(path: string): Promise<Object3D> {
    const glb = readFileSync(
        join(import.meta.dirname, "../../../public", path),
    );
    const { scene } = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(
            glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength),
            "",
        );
    return scene;
}

beforeAll(async () => {
    await MeshoptDecoder.ready;
    for (const low of [false, true]) {
        const menu = readVenueFiles(numbers, low, VenueScreen.Home);
        const scenes = new Map(
            await Promise.all(
                menu.paths.map(
                    async (path) => [path, await readScene(path)] as const,
                ),
            ),
        );
        const { home, play } = prepareSeaside(
            menu,
            [...scenes.values()],
            numbers,
            low,
        );
        if (!home) throw new Error("Missing home");
        const flight = readVenueFiles(numbers, low, VenueScreen.Course);
        const files = await Promise.all(
            flight.paths.map((path) =>
                Promise.resolve(scenes.get(path) ?? readScene(path)),
            ),
        );
        const steps = assembleFlight(flight, files, numbers, low, play);
        let next = steps.next();
        while (!next.done) next = steps.next();
        const course = next.value;
        built.set(
            low,
            new Map([
                [VenueScreen.Home, home],
                [VenueScreen.Match, play],
                [VenueScreen.Practice, play],
                [VenueScreen.Course, course],
            ]),
        );
    }
}, 120_000);

it.each([false, true])(
    "shares all four court meshes on the course at Low %s",
    (low) => {
        const court = readSet(low, VenueScreen.Match).beach;
        const flight = readSet(low, VenueScreen.Course).beach;
        expect(flight).toHaveLength(4);
        for (const { geometry, path } of flight) {
            expect(geometry.boundingSphere).not.toBeNull();
            const match = court.find((m) => m.path === path)?.geometry;
            for (const [name, attribute] of Object.entries(geometry.attributes))
                expect(match?.getAttribute(name)).toBe(attribute);
            if (path.includes("pier"))
                expect(geometry.getIndex()?.count).toBeGreaterThan(
                    match?.getIndex()?.count ?? Infinity,
                );
        }
    },
);

it("keeps the beach kit still under reduced motion", () => {
    for (const reducedMotion of [true, false]) {
        const kit = createKitMaterials(numbers, { reducedMotion });
        expect(kit.matte.positionNode === positionGeometry).toBe(reducedMotion);
        for (const material of Object.values(kit)) material.dispose();
    }
});

const key = ({ x, y, z }: { x: number; y: number; z: number }) =>
    [x, y, z].map((value) => value.toFixed(3)).join();

it.each([false, true])(
    "draws each halo of the shipped seaside from one fixture lit on its screen, at Low %s",
    (low) => {
        for (const screen of everyScreen) {
            const { records, placed: glows } = readSet(low, screen);
            expect(new Set(records.map(({ id }) => id)).size).toBe(
                records.length,
            );
            const drawn = glows.filter(({ screens }) =>
                screens.includes(screen),
            );
            //  Each halo drawn has exactly one fixture lit here, and each
            //  fixture lit here draws all its halos.
            const lit = records.filter(({ haloScreens }) =>
                haloScreens.includes(screen),
            );
            const owned = lit.flatMap(({ halos: list }) => list.map(key));
            const shown = drawn.flatMap(({ halos: list }) => list.map(key));
            expect(shown.length).toBe(owned.length);
            expect(new Set(shown)).toEqual(new Set(owned));
            for (const halo of shown)
                expect(
                    lit.filter(({ halos: list }) =>
                        list.some((spot) => key(spot) === halo),
                    ),
                ).toHaveLength(1);
            //  Each streak drawn belongs to a fixture whose streak shows
            //  here, and no two lie within the gap.
            const streaks = drawn.flatMap(({ streaks: list }) => list);
            const casting = new Set(
                records
                    .filter(({ streakScreens }) =>
                        streakScreens.includes(screen),
                    )
                    .flatMap(({ streaks: list }) => list.map(key)),
            );
            expect(
                streaks.filter((streak) => !casting.has(key(streak))),
            ).toEqual([]);
            for (const [i, a] of streaks.entries())
                for (const b of streaks.slice(i + 1))
                    expect(
                        Math.hypot(a.x - b.x, a.z - b.z),
                    ).toBeGreaterThanOrEqual(streakGap);
        }
        //  What only the rides light, and what only the town awake shows,
        //  never stands behind a ball in play.
        for (const { id, kind, haloScreens, streakScreens } of readSet(
            low,
            VenueScreen.Match,
        ).records) {
            if (id === "court:bulbs") {
                expect(kind).toBe(Fixture.Bulb);
                expect(haloScreens).toEqual([
                    VenueScreen.Match,
                    VenueScreen.Practice,
                ]);
                expect(streakScreens).toEqual([]);
                continue;
            }
            if (glowRules[kind].halo === GlowOn.Lit)
                expect([kind, haloScreens.filter(isBallScreen)]).toEqual([
                    kind,
                    [],
                ]);
            if ([Fixture.Far, Fixture.Room, Fixture.Bulb].includes(kind))
                expect([
                    kind,
                    [...haloScreens, ...streakScreens].filter(isBallScreen),
                ]).toEqual([kind, []]);
        }
    },
    30_000,
);

it.each([false, true])(
    "keeps the full pier and four reflected lamps along the flight course at Low %s",
    (low) => {
        for (const screen of everyScreen) {
            const venue = readSet(low, screen);
            const lamps = pickShoreLamps(venue.shoreLamps, screen);
            expect(lamps).toHaveLength(isBallScreen(screen) ? 0 : 4);
            const pier = venue.beach.find(({ path }) =>
                path.endsWith("/sunset-pier.glb"),
            );
            expect(pier?.geometry.index?.count).toBe(
                (isBallScreen(screen) ? 22577 : 45985) * 3,
            );
        }
        const course = readSet(low, VenueScreen.Course);
        expect(course.coaster).not.toBeNull();
        const home = readSet(low, VenueScreen.Home);
        for (const { path, geometry } of course.beach) {
            const close = home.beach.find((part) => part.path === path);
            expect(geometry.index?.count, path).toBe(
                close?.geometry.index?.count,
            );
        }
        expect(
            course.placed
                .filter(({ screens }) => screens.includes(VenueScreen.Course))
                .flatMap(({ streaks }) => streaks)
                .map(key),
        ).toEqual(
            expect.arrayContaining(
                pickShoreLamps(course.shoreLamps, VenueScreen.Course).map(key),
            ),
        );
        const wheel = course.records.find(({ id }) => id === "court:bulbs");
        expect(
            wheel?.halos.filter(({ orbit }) => orbit).length,
        ).toBeGreaterThan(10);
    },
);

it.each([false, true])(
    "lights the rooms at sunset and the distant hillside after dark at Low %s",
    (low) => {
        const { records } = readSet(low, VenueScreen.Course);
        const far = records.filter(({ kind }) => kind === Fixture.Far);
        expect(far).toHaveLength(matchLight.sunlit ? 0 : hillside.lights);
        for (const { haloScreens, halos } of far) {
            expect(haloScreens).toEqual(rides.litOn);
            expect(halos).toHaveLength(1);
        }
        //  One to three rooms a terrace, each one of its own panes.
        const rooms = records.filter(({ kind }) => kind === Fixture.Room);
        const terraces = new Map<string, number>();
        for (const { id } of rooms) {
            const terrace = id.slice(0, id.indexOf("/evening"));
            terraces.set(terrace, (terraces.get(terrace) ?? 0) + 1);
        }
        expect(terraces.size).toBeGreaterThan(20);
        for (const count of terraces.values()) {
            expect(count).toBeGreaterThanOrEqual(1);
            expect(count).toBeLessThanOrEqual(3);
        }
        expect(new Set(rooms.flatMap(({ halos }) => halos.map(key))).size).toBe(
            rooms.length,
        );
        //  The lantern and its mark are one fixture, whose streak is the
        //  glass's.
        const lanterns = records.filter(({ id }) =>
            /:lighthouse\/marks\/\d+$/.test(id),
        );
        expect(lanterns).toHaveLength(1);
        const [lantern] = lanterns;
        expect(lantern?.halos).toHaveLength(1);
        expect(lantern?.streaks.length).toBeGreaterThan(0);
    },
);

it.each([false, true])(
    "lays every mark of the shipped seaside over a lit face it draws, at Low %s",
    (low) => {
        for (const screen of everyScreen)
            expect(readSet(low, screen).faults).toEqual([]);
        const seaside = readSet(low, VenueScreen.Course);
        //  The coaster's bulbs glow by their marks, as the wheel's do, and
        //  no lit part of a ride glows apart from its marks.
        const rides = seaside.records.filter(({ id }) =>
            /\/(wheel|bulbs)\//.test(id),
        );
        expect(
            rides
                .filter(({ id }) => !id.endsWith("/marks"))
                .filter(
                    ({ halos, streaks }) => halos.length + streaks.length > 0,
                )
                .map(({ id }) => id),
        ).toEqual([]);
        expect(
            rides.filter(({ id }) => /:coaster\/bulbs\/marks$/.test(id)),
        ).toHaveLength(1);
    },
);

it.each([
    ["grand", false],
    ["grand", true],
    ["palace", false],
    ["palace", true],
] as const)(
    "reads each arched window of the %s front as a window, however its pane is cut, at Low %s",
    async (piece, low) => {
        const scene = await readScene(readPiecePath(piece, low));
        const faces = readMeshes(scene)
            .filter(({ material }) => material === "glow")
            .flatMap(({ mesh, matrix }) =>
                readLitFaces(readPlain(mesh.geometry, matrix)),
            );
        const fixtures = gatherFixtures(faces);
        //  Each window's bounds, from its own faces' corners.
        const panes = fixtures
            .filter(({ isLamp }) => !isLamp)
            .map(({ faces: own }) => {
                const corners = own.flatMap((i) => faces[i]?.corners ?? []);
                return [0, 1, 2].map((axis) => {
                    const values = corners.filter((_, k) => k % 3 === axis);
                    return [Math.min(...values), Math.max(...values)];
                });
            });
        //  No lamp stands inside a window's pane.
        const inside = fixtures.filter(
            ({ isLamp, x, y, z }) =>
                isLamp &&
                panes.some((bounds) =>
                    [x, y, z].every(
                        (value, axis) =>
                            value >= (bounds[axis]?.[0] ?? 0) - 0.05 &&
                            value <= (bounds[axis]?.[1] ?? 0) + 0.05,
                    ),
                ),
        );
        expect(inside.map(({ x, y, z }) => key({ x, y, z }))).toEqual([]);
    },
);

it("gives everything afloat a boat's fixtures", () => {
    for (const { piece, sail } of venueLayout)
        if (sail !== undefined)
            expect([piece, readFixtureClass(piece).lamp]).toEqual([
                piece,
                Fixture.ShipLamp,
            ]);
});

it("draws the match's venue in few meshes at Low", () => {
    const seaside = readSet(true, VenueScreen.Match);
    const meshes: (BufferGeometry | null)[] = [
        ...seaside.beach.map(({ geometry }) => geometry),
        ...Object.values(seaside.parts),
        ...Object.values(seaside.turning),
        ...Object.values(seaside.train),
        ...(beamSweep.shownOn.includes(VenueScreen.Match)
            ? [seaside.beams]
            : []),
        ...seaside.dressing
            .filter(({ screens }) => screens.includes(VenueScreen.Match))
            .flatMap(({ parts }) => Object.values(parts)),
        ...seaside.glows
            .filter(({ screens }) => screens.includes(VenueScreen.Match))
            .flatMap(({ halos, streaks }) => [halos, streaks]),
    ];
    const drawn = meshes.filter(
        (mesh): mesh is BufferGeometry => (mesh?.getIndex()?.count ?? 0) > 0,
    );
    const triangles = drawn.reduce(
        (sum, mesh) => sum + (mesh.getIndex()?.count ?? 0) / 3,
        0,
    );
    console.log(
        `match venue at Low: ${drawn.length} meshes, ${triangles} triangles`,
    );
    // The wide four-car view draws all four landmarks. The rest of
    // that frame, including the second faces of transparent halos,
    // needs 148,071 triangles. Round up and leave room for effects.
    const frameLimit = 250_000;
    const otherDraws = 150_000;
    const margin = 3_000;
    expect(drawn.length).toBeLessThanOrEqual(15);
    expect(triangles).toBeLessThanOrEqual(frameLimit - otherDraws - margin);
});

it.each([false, true])(
    "keeps the beach strings on Home and attached to the scenery at Low %s",
    (low) => {
        const { lobby } = readVenueFiles(numbers, low, VenueScreen.Home);
        const tower = lobby?.find(
            ({ path }) => path === models["sunset-lookout"].path,
        );
        const kiosk = lobby?.find(
            ({ path }) => path === models["sunset-strand"].path,
        );
        const palm = readSet(low, VenueScreen.Home).beach.find(
            ({ path }) => path === models["sunset-lean"].path,
        );
        if (!tower || !kiosk || !palm)
            throw new Error("Missing anchors for the beach lights");
        function strings(screen: VenueScreen) {
            return readSet(low, screen).records.filter(({ id }) =>
                /^(lookout-string|palm-wrap|stand-string)\//.test(id),
            );
        }
        for (const screen of everyScreen)
            if (screen !== VenueScreen.Home)
                expect(strings(screen)).toHaveLength(0);

        const home = strings(VenueScreen.Home);
        function lamps(prefix: string) {
            const lights = home
                .filter(({ id }) => id.startsWith(prefix))
                .flatMap(({ halos }) => halos);
            expect(lights.length).toBeGreaterThan(5);
            return lights;
        }
        const deck = lamps("lookout-string/deck");
        const wrap = lamps("palm-wrap/lean");
        const brightest = Math.max(...deck.flatMap(({ color }) => color));
        for (const lamp of wrap) {
            expect(lamp.size).toBeLessThan(deck[0].size);
            expect(Math.max(...lamp.color)).toBeLessThan(brightest);
        }
        expect(home).toHaveLength(3);
        const bark = palm.geometry.getAttribute("position");
        for (const { x, y, z } of wrap) {
            // The bark ridges are about 20 cm apart. Even a bulb
            // halfway between two should sit close to a vertex.
            let gap = Infinity;
            for (let index = 0; index < bark.count; index++) {
                const rise = bark.getY(index) - y;
                if (Math.abs(rise) < 0.15)
                    gap = Math.min(
                        gap,
                        Math.hypot(
                            bark.getX(index) - x,
                            rise,
                            bark.getZ(index) - z,
                        ),
                    );
            }
            expect(gap).toBeLessThan(0.15);
        }
        for (const { x, y, z } of deck) {
            expect(Math.abs(z - tower.z)).toBeLessThan(2.55);
            expect(x).toBeCloseTo(tower.x - 2.65);
            expect(y).toBeLessThan(tower.y + 6.35);
        }
        for (const { x, y } of lamps("lookout-string/kiosk")) {
            expect(x).toBeGreaterThan(tower.x - 2.54);
            expect(x).toBeLessThan(kiosk.x + 15.5);
            expect(y).toBeLessThan(kiosk.y + 10);
        }
    },
);
