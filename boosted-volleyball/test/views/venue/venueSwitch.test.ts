// @vitest-environment node
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { Mesh, Raycaster, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { afterAll, expect, it, vi } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { stockSetup } from "../../../src/hud/carPreview/showroomSetup";
import {
    createShowroomShot,
    placeShowroomShot,
    readBoostYaw,
} from "../../../src/hud/carPreview/showroomShot";
import {
    boostPreviewMs,
    previewSpeed,
} from "../../../src/hud/carPreview/showroomState";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { prepareSeaside, readVenueFiles } from "../../../src/views/venue/Venue";
import { VenueScreen } from "../../../src/views/venue/venueScreens";
import beachLighting from "../../../src/views/light/beachLighting.json";

// Only the geometry and the glTF metadata matter to the build in Node.
vi.stubGlobal("self", globalThis);
vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1 }));
afterAll(() => vi.unstubAllGlobals());

it.each([true, false])(
    "builds both sets, keeps the Garage run clear and reuses the sets at Low %s",
    async (low) => {
        const numbers = readArenaNumbers(tuningDefaults);
        const menu = readVenueFiles(numbers, low, VenueScreen.Home);
        const game = readVenueFiles(numbers, low, VenueScreen.Match);
        expect(
            game.inPlay.filter(({ piece }) => piece === "corner-screen"),
        ).toHaveLength(4);
        expect(game.inPlay.filter(({ screens }) => screens)).toEqual([]);
        expect(game.paths.some((path) => path.includes("/palm-coconut"))).toBe(
            true,
        );
        expect(
            game.paths.some((path) =>
                /\/palm-(clump|lean|royal|tall)/.test(path),
            ),
        ).toBe(false);
        expect(menu.paths.slice(0, game.paths.length)).toEqual(game.paths);
        expect(new Set(menu.paths).size).toBe(menu.paths.length);
        expect(
            game.paths.filter((path) => path.includes("sunset-")),
        ).toHaveLength(4);
        expect(
            game.paths.some((path) =>
                /\/(pier|lookout)(-low)?\.glb$/.test(path),
            ),
        ).toBe(false);
        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        const files = await Promise.all(
            menu.paths.map(async (path) => {
                const glb = readFileSync(
                    join(import.meta.dirname, "../../../public", path),
                );
                const { scene } = await loader.parseAsync(
                    glb.buffer.slice(
                        glb.byteOffset,
                        glb.byteOffset + glb.byteLength,
                    ),
                    "",
                );
                return scene;
            }),
        );
        const first = prepareSeaside(menu, files, numbers, low);
        const home = first.home;
        const { matte } = first.play.parts;
        if (low) {
            const full = first.play.courtBacks?.full;
            expect(full).toBeDefined();
            if (!matte?.index || !full?.index || !first.play.courtBacks)
                throw new Error("Missing court walls");
            const { bounds } = first.play.courtBacks;
            expect(
                bounds.containsPoint(new Vector3(0, numbers.roofHeight + 3, 0)),
            ).toBe(true);
            expect(bounds.containsPoint(new Vector3(0, 25, 120))).toBe(false);
            expect(matte.getAttribute("position")).toBe(
                full.getAttribute("position"),
            );
            expect(matte.index.count).toBeLessThan(full.index.count);
            const kept = matte.index;
            const position = full.getAttribute("position");
            const a = new Vector3(),
                b = new Vector3(),
                c = new Vector3();
            let cursor = 0;
            let visible = 0;
            for (let index = 0; index < full.index.count; index += 3) {
                if (
                    cursor < kept.count &&
                    [0, 1, 2].every(
                        (k) =>
                            kept.getX(cursor + k) ===
                            full.index?.getX(index + k),
                    )
                ) {
                    cursor += 3;
                    continue;
                }
                a.fromBufferAttribute(position, full.index.getX(index));
                b.fromBufferAttribute(position, full.index.getX(index + 1));
                c.fromBufferAttribute(position, full.index.getX(index + 2));
                const normal = b.sub(a).cross(c.sub(a));
                for (const x of [bounds.min.x, bounds.max.x])
                    for (const y of [bounds.min.y, bounds.max.y])
                        for (const z of [bounds.min.z, bounds.max.z])
                            if (normal.dot(c.set(x, y, z).sub(a)) >= 0)
                                visible++;
            }
            expect(cursor).toBe(kept.count);
            expect(visible).toBe(0);
        } else expect(first.play.courtBacks).toBeUndefined();
        if (!home) throw new Error("Missing home set");
        expect(home.beach).toHaveLength(6);
        // The boost camera backs into the beach. Check its sightline
        // against the actual scenery throughout the run.
        const aspect = 16 / 9;
        const halfAngle = (stockSetup.fieldOfViewDegrees * Math.PI) / 360;
        const shot = placeShowroomShot(createShowroomShot(), {
            aspect,
            fieldOfViewDegrees:
                (360 / Math.PI) * Math.atan(Math.tan(halfAngle) / aspect),
        });
        const scenery = home.beach.map(
            ({ geometry, still }) => new Mesh(geometry, still),
        );
        const yaw = readBoostYaw(stockSetup);
        const travel = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const sight = shot.target.clone().sub(shot.eye);
        const ray = new Raycaster(
            shot.eye.clone(),
            sight.clone().normalize(),
            0,
            sight.length(),
        );
        for (let step = 0; step <= 8; step++) {
            const distance =
                (step / 8) * previewSpeed * (boostPreviewMs / 1000);
            ray.ray.origin.copy(shot.eye).addScaledVector(travel, distance);
            expect(ray.intersectObjects(scenery).length).toBe(0);
        }
        for (const [index, { path }] of (menu.lobby ?? []).entries()) {
            const root = files[menu.paths.indexOf(path)];
            const surface = root?.getObjectByName(basename(path, ".glb"));
            if (!(surface instanceof Mesh)) throw new Error(path);
            expect(surface.userData.beachLighting, path).toEqual(
                beachLighting.bake,
            );
            const light = surface.geometry.getAttribute("_light");
            const base = surface.geometry.getAttribute("color");
            const placed = home.beach[index]?.geometry;
            if (!placed) throw new Error(path);
            const color = placed.getAttribute("color");
            expect(light.itemSize).toBe(4);
            expect(placed.hasAttribute("_light")).toBe(false);
            expect(base.itemSize).toBe(4);
            expect(color.itemSize).toBe(4);
            expect(color.count).toBe(base.count);
            const litByString =
                surface.name === "sunset-lean" ||
                surface.name === "sunset-lookout";
            const lamps = home.records
                .filter(
                    ({ id }) =>
                        id.startsWith("lookout-string/") ||
                        id.startsWith("palm-wrap/"),
                )
                .flatMap(({ halos }) => halos);
            const vertex = new Vector3();
            const position = placed.getAttribute("position");
            let warmed = false;
            let worst = 0;
            for (let i = 0; i < base.count; i++) {
                if (color.getW(i) !== base.getW(i))
                    throw new Error(`Motion changed at ${path} vertex ${i}`);
                const red = color.getX(i) - base.getX(i) * light.getX(i);
                const green = color.getY(i) - base.getY(i) * light.getY(i);
                const blue = color.getZ(i) - base.getZ(i) * light.getZ(i);
                if (litByString && Math.max(red, green, blue) > 0.5 / 65535) {
                    vertex.fromBufferAttribute(position, i);
                    if (
                        lamps.some(
                            (lamp) => vertex.distanceToSquared(lamp) < 2.25,
                        )
                    ) {
                        warmed = true;
                        worst = Math.max(worst, -red, -green, -blue);
                        continue;
                    }
                }
                worst = Math.max(
                    worst,
                    Math.abs(red),
                    Math.abs(green),
                    Math.abs(blue),
                );
            }
            expect(warmed, path).toBe(litByString);
            // The placement rounds once into normalized unsigned shorts.
            expect(worst, path).toBeLessThanOrEqual(
                0.5 / 65535 + Number.EPSILON,
            );
        }
        // The walking pair rides in the pier's one mesh. Each has
        // a torso and two knees, feet, elbows and hands in the orbit buffer.
        const pierMesh = home.beach.find(({ path }) =>
            path.endsWith("/sunset-pier.glb"),
        );
        const orbit = pierMesh?.geometry.getAttribute("orbit");
        if (!orbit) throw new Error("Missing wheel and ramp motion");
        for (const walker of [100, 101]) {
            const joints = new Set<number>();
            for (let i = 0; i < orbit.count; i++)
                if (orbit.getX(i) === walker) joints.add(orbit.getY(i));
            expect([...joints].sort((a, b) => a - b)).toEqual([
                -4, -3, -2, -1, 0, 1, 2, 3, 4,
            ]);
        }
        const courtBulbs = first.play.records.find(
            ({ id }) => id === "court:bulbs",
        );
        expect(courtBulbs?.halos.some(({ orbit }) => orbit)).toBe(true);
        expect(courtBulbs?.halos.some(({ orbit }) => !orbit)).toBe(true);
        expect(courtBulbs?.haloScreens).toContain("match");
        const course = readVenueFiles(numbers, low, VenueScreen.Course);
        for (const piece of ["coaster", "grand", "palace", "swing-ride"]) {
            const landmark = course.inPlay.find((row) => row.piece === piece);
            expect(landmark).toBeDefined();
            expect(game.inPlay.find((row) => row.piece === piece)).toEqual(
                landmark,
            );
            expect(menu.all.find((row) => row.piece === piece)).toEqual(
                landmark,
            );
        }
        expect(first.play.coaster).not.toBeNull();
        expect(home.coaster).toEqual(first.play.coaster);
        expect(
            first.play.train.matte?.getAttribute("car").count,
        ).toBeGreaterThan(0);
        expect(first.play.beach).toHaveLength(4);
        for (const { path, geometry } of first.play.beach) {
            const position = geometry.getAttribute("position");
            const day = home.beach.find(
                ({ geometry }) =>
                    geometry.getAttribute("position") === position,
            );
            expect(day?.geometry.getAttribute("uv")).toBe(
                geometry.getAttribute("uv"),
            );
            const source = files[menu.paths.indexOf(path)]?.getObjectByName(
                basename(path, ".glb"),
            );
            if (!(source instanceof Mesh))
                throw new Error("Expected shared beach vertices");
            if (path === pierMesh?.path) {
                const index = geometry.getIndex();
                if (!index) throw new Error("Missing court pier index");
                const walkers = new Set<number>();
                for (let i = 0; i < index.count; i++) {
                    const code = orbit.getX(index.getX(i));
                    if (code >= 100) walkers.add(code);
                }
                expect(walkers).toEqual(new Set([100, 101]));
            }
            const night = source.geometry.getAttribute("_night");
            expect(night.array).toBeInstanceOf(Uint16Array);
            const light = source.geometry.getAttribute("_light");
            const base = source.geometry.getAttribute("color");
            const shaded = geometry.getAttribute("color");
            let worst = 0;
            for (let vertex = 0; vertex < position.count; vertex++) {
                worst = Math.max(
                    worst,
                    Math.abs(
                        shaded.getX(vertex) -
                            base.getX(vertex) * light.getX(vertex),
                    ),
                );
                if (base.getW(vertex) !== shaded.getW(vertex))
                    throw new Error("Lost motion");
            }
            expect(worst, path).toBeLessThanOrEqual(
                0.5 / 65535 + Number.EPSILON,
            );
            if (source.name === "sunset-pier") {
                expect(geometry.index?.count).toBeLessThan(25000 * 3);
                expect(geometry.index?.count).toBeGreaterThan(8000 * 3);
            }
        }
        expect(
            home.records.some(
                ({ id, halos }) =>
                    id === "lobby:bulbs" && halos.some(({ orbit }) => orbit),
            ),
        ).toBe(true);
        expect(home.shoreLamps).toHaveLength(4);
        const bulbs = home.records.find(({ id }) => id === "lobby:bulbs");
        // The rim has room for a wider glow than the paired cabin
        // lights, but the bulbs still need separate pools on the arc.
        const rotating = bulbs?.halos.filter(({ orbit }) => orbit) ?? [];
        expect(rotating).toHaveLength(64 + 16 * 2);
        const rim = rotating.filter(({ orbit }) => orbit && orbit[0] > 26.5);
        expect(rim).toHaveLength(64);
        for (const { faceHalf, size } of rim) {
            expect(faceHalf).toBeGreaterThan(0.44);
            expect(faceHalf).toBeLessThan(0.46);
            expect(size).toBeGreaterThan(2 * faceHalf);
            expect(size).toBeLessThan((Math.PI * 27) / 64);
        }
        for (const spot of bulbs?.halos ?? []) {
            if (rim.includes(spot)) continue;
            expect(spot.size).toBeGreaterThanOrEqual(spot.faceHalf);
            expect(spot.size).toBeLessThanOrEqual(2 * spot.faceHalf);
        }

        // Only the camera at the beach can see its contact mask.
        // Private setup, like play, looks across the opaque court walls.
        expect(home.shade).toBeInstanceOf(Uint8Array);
        expect(first.play.shade).toBeUndefined();
        const gameFiles = files.slice(0, game.paths.length);
        for (let i = 0; i < 2; i++) {
            const playing = prepareSeaside(game, gameFiles, numbers, low);
            expect(playing.play).toBe(first.play);
            expect(playing.home).toBeUndefined();
            const again = prepareSeaside(menu, files, numbers, low);
            expect(again.home).toBe(home);
            expect(again.home?.shade).toBe(home.shade);
        }
    },
    60_000,
);
