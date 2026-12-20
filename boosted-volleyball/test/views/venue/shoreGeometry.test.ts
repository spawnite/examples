// @vitest-environment node
import {
    Float32BufferAttribute,
    Matrix4,
    Mesh,
    PlaneGeometry,
    Raycaster,
    Vector3,
} from "three";
import { expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import models from "../../../src/models.json";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    beachRun,
    islet,
    maxDampReach,
    measureGround,
    measureWaterline,
    seaLevel,
    worldReach,
} from "../../../src/arena/coast";
import { lobbyLight } from "../../../src/views/light/lobbyLight";
import { tagRadius } from "../../../src/views/lobby/stagePlates";
import { homeStage, readLineup } from "../../../src/views/lobby/lobbyStage";
import { readLands } from "../../../src/views/venue/Shore";
import { listRows } from "../../../src/views/venue/hillside";
import {
    buildLand,
    buildSea,
    buildWoods,
    placeRange,
} from "../../../src/views/venue/shoreGeometry";
import { venueLayout } from "../../../src/views/venue/venueLayout";

const numbers = readArenaNumbers(tuningDefaults);

it("keeps both shore grids when leaving the lobby and coming back", () => {
    const first = readLands(numbers, true, [], []);
    const again = readLands({ ...numbers }, true, [], []);
    expect(again.play).toBe(first.play);
    expect(again.home).toBe(first.home);
    expect(first.home).not.toBe(first.play);
    const play = buildLand(numbers, 84);
    const home = buildLand(numbers, 84, true);
    // On the Low court each tree keeps its top and foot and skips the middle ring.
    const extras = (land: typeof play, grid: typeof play) =>
        land.getAttribute("position").count -
        grid.getAttribute("position").count;
    expect(extras(first.play, play)).toBeGreaterThan(0);
    expect(extras(first.play, play) * 3).toBe(extras(first.home, home));
    expect(extras(first.home, home) - extras(first.play, play)).toBeGreaterThan(
        18000,
    );
    for (const mesh of [first.home, first.play, play, home]) mesh.dispose();
});

it("builds a land, its woods and a sea with whole numbers in every corner", () => {
    for (const geometry of [
        buildLand(numbers, 24),
        buildWoods(numbers, 300),
        buildSea(numbers, 24),
    ]) {
        for (const { array } of Object.values(geometry.attributes))
            expect([...array].every(Number.isFinite)).toBe(true);
        const corners = geometry.getAttribute("position").count;
        const index = geometry.getIndex();
        expect(index && index.count > 0).toBe(true);
        expect(Math.max(...(index?.array ?? []))).toBeLessThan(corners);
        geometry.dispose();
    }
});

it.each([120, 84])(
    "meets the lobby wash without a diagonal shelf at %i cells",
    (cells) => {
        const land = new Mesh(buildLand(numbers, cells, true));
        for (const x of [-50, -46, -31, -14, 25]) {
            for (const inland of [0, 2, 3, 4]) {
                const z = inland - measureWaterline(numbers, x);
                const [hit] = new Raycaster(
                    new Vector3(x, 2, z),
                    new Vector3(0, -1, 0),
                ).intersectObject(land);
                expect(
                    Math.abs(
                        (hit?.point.y ?? Infinity) -
                            (measureGround(numbers, x, z) - 0.02),
                    ),
                ).toBeLessThan(0.006);
            }
        }
        land.geometry.dispose();
    },
);

it.each([84, 120])(
    "keeps both edges of the play slope on the waterline's bends at %i cells",
    (cells) => {
        const grid = buildLand(numbers, cells);
        const at = grid.getAttribute("position");
        // Sample the mesh's own columns. Between columns the shore
        // spans the chord of the bend on this coarser grid.
        const columns = new Set<number>();
        const foot = new Set<number>();
        const lip = new Set<number>();
        for (let i = 0; i < at.count; i++) {
            const x = at.getX(i);
            if (Math.abs(x) > 60) continue;
            columns.add(x);
            const inland = measureWaterline(numbers, x) + at.getZ(i);
            if (Math.abs(inland) < 0.001) foot.add(x);
            if (Math.abs(inland - beachRun) < 0.001) lip.add(x);
        }
        expect(columns.size).toBeGreaterThan(1);
        expect(foot).toEqual(columns);
        expect(lip).toEqual(columns);
        grid.dispose();
    },
);

it.each([120, 84])(
    "draws the lighthouse's rock down into the sea, on a grid of %i",
    (cells) => {
        const land = new Mesh(buildLand(numbers, cells));
        land.updateMatrixWorld();
        const down = new Vector3(0, -1, 0);
        for (let turn = 0; turn < 16; turn++)
            for (const share of [0, 0.35, 0.6, 0.75]) {
                const angle = (turn / 16) * Math.PI * 2;
                const x = islet.x + Math.cos(angle) * islet.radius * share;
                const z = islet.z + Math.sin(angle) * islet.radius * share;
                if (measureGround(numbers, x, z) < seaLevel) continue;
                const [hit] = new Raycaster(
                    new Vector3(x, 50, z),
                    down,
                ).intersectObject(land);
                expect(hit?.point.y ?? -Infinity).toBeGreaterThan(seaLevel - 1);
            }
        land.geometry.dispose();
    },
);

it("stands the lighthouse's boulders down in the sea", () => {
    const at = venueLayout.find(({ piece }) => piece === "lighthouse");
    if (!at) throw new Error("The layout has no lighthouse.");
    const top = Math.max(measureGround(numbers, at.x, at.z), 0);
    for (const { bounds } of [models.lighthouse, models["lighthouse-low"]])
        expect(top + (bounds.min[1] ?? 0)).toBeLessThan(seaLevel - 1);
});

it("grows no wood through a row of the hill town's houses", () => {
    const rows = listRows(numbers);
    expect(rows.length).toBeGreaterThan(20);
    const geometry = buildWoods(numbers, 3000);
    const at = geometry.getAttribute("position");
    let inside = 0;
    for (let i = 0; i < at.count; i++)
        for (const { x, z, turn } of rows) {
            const yaw = (turn * Math.PI) / 180;
            const dx = at.getX(i) - x;
            const dz = at.getZ(i) - z;
            if (
                Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < 12 &&
                Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) < 5
            )
                inside++;
        }
    expect(inside).toBe(0);
    geometry.dispose();
});

it("keeps a range's rock apart from its woods, by its colour's alpha", () => {
    const mesh = new PlaneGeometry(2, 2);
    mesh.setAttribute(
        "color",
        new Float32BufferAttribute(
            [
                0.2, 0.2, 0.3, 0, 0.2, 0.2, 0.3, 1, 0.2, 0.2, 0.3, 0, 0.2, 0.2,
                0.3, 1,
            ],
            4,
        ),
    );
    const placed = placeRange(mesh, new Matrix4().makeTranslation(300, 0, 0));
    const inland = placed.getAttribute("inland");
    const land = buildLand(numbers, 8);
    expect(Object.keys(placed.attributes).sort()).toEqual(
        Object.keys(land.attributes).sort(),
    );
    expect(inland.getX(1)).toBeGreaterThan(inland.getX(0));
    //  Past the world's edge, where no ground of its own lies.
    expect(inland.getX(0)).toBeGreaterThan(worldReach * 2);
    expect(placed.getAttribute("position").getX(0)).toBeCloseTo(299);
});

it("resolves the short breakers only at the lobby beach", () => {
    const match = buildSea(numbers, 60);
    const home = buildSea(numbers, 60, true);
    expect(match.getIndex()?.count).toBe(60 * 10 * 6);
    const offshore = home.getAttribute("offshore");
    const rows = [...new Set(offshore.array)].filter(
        (out) => out >= 0 && out <= 12,
    );
    // The wash can move half a metre inland. Keep it on the same
    // fine grid as the crest under the parked camera.
    expect(offshore.array).toContain(-0.5);
    const at = home.getAttribute("position");
    const near = Array.from({ length: at.count }, (_, i) => i)
        .filter(
            (i) =>
                offshore.getX(i) === 0 &&
                at.getX(i) >= -52 &&
                at.getX(i) <= -30,
        )
        .map((i) => at.getX(i));
    expect(near.length).toBeGreaterThanOrEqual(36);
    for (const [i, x] of near.entries()) {
        const next = near[i + 1];
        if (next === undefined) continue;
        expect(next - x).toBeGreaterThan(0);
        expect(next - x).toBeLessThan(0.65);
    }
    // At least ten samples per six-metre crest, including its trough.
    expect(rows.length).toBeGreaterThanOrEqual(21);
    expect(rows[0]).toBe(0);
    expect(rows.at(-1)).toBe(12);
    expect(home.getIndex()?.count).toBeLessThan(3 * 15000);
    home.dispose();
    match.dispose();
});

it.each([84, 120])(
    "raises uneven banks before the lookout only on the home at %i cells",
    (cells) => {
        for (const lobby of [false, true]) {
            const grid = buildLand(numbers, cells, lobby);
            const position = grid.getAttribute("position");
            const normal = grid.getAttribute("normal");
            const colors = grid.getAttribute("color");
            let lowSky = 0;
            let highSky = 0;
            let warmest = 0;
            let coolest = Infinity;
            let high = 0;
            let nearCrest = 0;
            let lit = 0;
            let dark = 0;
            for (let index = 0; index < position.count; index++) {
                const x = position.getX(index);
                const z = position.getZ(index);
                if (x < -44 || x > -11 || z > -31) continue;
                const inland = measureWaterline(numbers, x) + z;
                // The seaward shoulder starts just below four metres.
                // Its lee keeps the blue sky as the warm light recedes.
                if (
                    lobby &&
                    inland > 3.1 &&
                    inland < 4.1 &&
                    x > -41 &&
                    x < -36
                ) {
                    if (position.getY(index) > 0.12)
                        highSky = Math.max(highSky, colors.getZ(index));
                    else lowSky = Math.max(lowSky, colors.getZ(index));
                }
                if (inland < 4) continue;
                const rise = position.getY(index) + 0.02;
                if (z < -39) {
                    const warmth = colors.getX(index) / colors.getZ(index);
                    warmest = Math.max(warmest, warmth);
                    coolest = Math.min(coolest, warmth);
                }
                // Leave the flat approach to the parked cars clear.
                if (x < -43) expect(rise).toBeCloseTo(0, 4);
                if (x >= -39 && x <= -32 && z < -43)
                    nearCrest = Math.max(nearCrest, rise);
                if (x < -32 || x > -18 || z < -43) continue;
                high = Math.max(high, rise);
                if (normal.getX(index) > 0.02) lit++;
                if (normal.getX(index) < -0.02) dark++;
            }
            if (lobby) expect(warmest / coolest).toBeGreaterThan(1.3);
            else expect(warmest / coolest).toBeCloseTo(1, 3);
            if (lobby) {
                expect(highSky).toBeGreaterThan(0);
                expect(lowSky).toBeGreaterThan(highSky * 1.25);
                // The near ridge should stand out in silhouette over
                // the flat sand without covering the lookout's feet.
                expect(nearCrest).toBeGreaterThan(0.16);
                expect(nearCrest).toBeLessThan(0.25);
                expect(high).toBeGreaterThan(0.07);
                expect(high).toBeLessThan(0.21);
                expect(Math.min(lit, dark)).toBeGreaterThan(0);
            } else expect(high).toBeCloseTo(0, 4);
            grid.dispose();
        }
    },
);

it.each([84, 120])(
    "hides the sand at the kiosk from the higher Home eye at %i cells",
    (cells) => {
        const land = new Mesh(buildLand(numbers, cells, true));
        const eye = homeStage.eye;
        // The bar stands at x=10. A shallow crest must hide its last
        // strip of sand, but leave the bottom of the counter clear.
        const ray = (y: number) =>
            new Raycaster(
                eye,
                new Vector3(10, y, -46).sub(eye).normalize(),
                0,
                42,
            ).intersectObject(land);
        expect(ray(0).length).toBeGreaterThan(0);
        expect(ray(0.36)).toHaveLength(0);
        land.geometry.dispose();
    },
);

it("turns the bank past the last friend through the light and keeps the new lineup level", () => {
    const grid = buildLand(numbers, 84, true);
    const mesh = new Mesh(grid);
    const p = grid.getAttribute("position");
    const n = grid.getAttribute("normal");
    let lit = 0;
    let lee = 0;
    const [sx, , sz] = lobbyLight.sun.direction;
    for (let i = 0; i < p.count; i++) {
        if (
            p.getX(i) < -45 ||
            p.getX(i) > -36 ||
            p.getZ(i) < -46.5 ||
            p.getZ(i) > -43
        )
            continue;
        const facing = n.getX(i) * sx + n.getZ(i) * sz;
        if (facing > 0.09) lit++;
        if (facing < -0.09) lee++;
    }
    expect(Math.min(lit, lee)).toBeGreaterThan(3);
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    for (const { x, z } of [
        ...homeStage.lineups.flat(),
        ...readLineup(4, 3440 / 1440),
    ]) {
        ray.ray.origin.set(x, 2, z);
        expect(ray.intersectObject(mesh)[0]?.point.y).toBeCloseTo(-0.02, 3);
        // No ridge rises round the car either. The fourth car's seaward
        // side stands where the slope to the water starts.
        for (let turn = 0; turn < 8; turn++) {
            const angle = (turn * Math.PI) / 4;
            ray.ray.origin.set(
                x + tagRadius * Math.cos(angle),
                2,
                z + tagRadius * Math.sin(angle),
            );
            const height = ray.intersectObject(mesh)[0]?.point.y;
            expect((height ?? Infinity) + 0.02).toBeLessThan(0.01);
        }
    }
    // The former Low grid used 14,438 triangles.
    expect(grid.getIndex()?.count).toBeLessThanOrEqual(19438 * 3);
    grid.dispose();
});

it("piles sand against the tower, board and ramp only at home", () => {
    for (const lobby of [true, false]) {
        const mesh = new Mesh(buildLand(numbers, 84, lobby));
        for (const [x, z] of [
            [-16.7, -40.7],
            [-11.3, -35.3],
            [-24, -numbers.width / 2 - 0.38],
            [-21, -numbers.width / 2 - 3.5],
            [117.2, -40.02],
        ] as const) {
            const [hit] = new Raycaster(
                new Vector3(x, 2, z),
                new Vector3(0, -1, 0),
            ).intersectObject(mesh);
            if (lobby) expect(hit?.point.y).toBeGreaterThan(0.035);
            else expect(hit?.point.y).toBeLessThanOrEqual(0);
        }
        mesh.geometry.dispose();
    }
});

it("keeps the near wash in sight from the low Home camera", () => {
    const land = new Mesh(buildLand(numbers, 84, true));
    // Sight along the shore, then tilt down about eight pixels at
    // 1080p. Both rays should still meet the slope below high water.
    const eye = homeStage.eye;
    const x = -44;
    const z = 0.5 - measureWaterline(numbers, x);
    const direction = new Vector3(x, measureGround(numbers, x, z) - 0.02, z)
        .sub(eye)
        .normalize();
    for (const down of [0, 0.008]) {
        const ray = new Raycaster(
            eye,
            direction
                .clone()
                .setY(direction.y - down)
                .normalize(),
        );
        const [hit] = ray.intersectObject(land);
        expect(
            measureWaterline(numbers, hit.point.x) + hit.point.z,
        ).toBeLessThan(maxDampReach);
    }
    land.geometry.dispose();
});

it("leaves dry sand all around every invite and party ring", () => {
    for (const slot of [
        ...homeStage.lineups.flat(),
        ...readLineup(4, 3440 / 1440),
    ]) {
        for (let i = 0; i < 56; i++) {
            const angle = (i * Math.PI) / 28;
            const x = slot.x + (tagRadius + 0.04) * Math.cos(angle);
            const z = slot.z + (tagRadius + 0.04) * Math.sin(angle);
            expect(measureWaterline(numbers, x) + z).toBeGreaterThan(
                maxDampReach,
            );
        }
    }
});
