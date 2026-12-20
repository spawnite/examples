// @vitest-environment node
import { cosine, measureLength, sine } from "@spawnite/engine/core";
import { buildCarGround } from "../../../src/views/car/carShadow";
import { expect, it } from "vitest";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { buildHomeSand, readHomeSand } from "../../../src/views/lobby/homeSand";
import { measureWaterline } from "../../../src/arena/coast";
import { lobbyLight } from "../../../src/views/light/lobbyLight";
import {
    bakeBeachShade,
    beachShadeArea,
    paintBeachShade,
} from "../../../src/views/venue/beachShade";
import { gameTime } from "@spawnite/engine/nodes";
import { vec2 } from "three/tsl";
import {
    createLandMaterial,
    readWash,
} from "../../../src/views/venue/landMaterial";
import { Texture } from "three";
import { readStageMaterial } from "../../../src/views/lobby/StageSand";
import {
    flagPoles,
    homeStage,
    readLineup,
} from "../../../src/views/lobby/lobbyStage";

it("raises broken rims above hollows without exposing the land underneath", () => {
    const numbers = readArenaNumbers(tuningDefaults);
    const patch = buildHomeSand(numbers, true);
    const vertices = patch.getAttribute("position");
    const shade = patch.getAttribute("shade");
    const detail = patch.getAttribute("sandDetail");
    const heights: number[] = [];
    const rims: number[] = [];
    const hollows: number[] = [];
    for (let index = 0; index < vertices.count; index++) {
        const ahead = vertices.getX(index) - homeStage.eye.x;
        const across = vertices.getZ(index) - homeStage.eye.z;
        const inland =
            measureWaterline(numbers, vertices.getX(index)) +
            vertices.getZ(index);
        if (inland < 3.65) expect(detail.getX(index)).toBe(0);
        if (ahead > 1.7 && ahead < 3 && across > 0 && across < 0.9) {
            const height = vertices.getY(index);
            heights.push(height);
            if (height > 0.005) rims.push(shade.getX(index));
            if (height < -0.005) hollows.push(shade.getX(index));
        }
    }
    expect(Math.min(...heights)).toBeGreaterThan(-0.02);
    expect(Math.max(...heights)).toBeLessThan(0.014);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.012);
    // Exposed lips catch more sky than level sand. The scoops lose sky.
    const mean = (samples: number[]) =>
        samples.reduce((sum, x) => sum + x, 0) / samples.length;
    expect(mean(rims)).toBeLessThan(0);
    expect(mean(hollows)).toBeGreaterThan(0);
    expect((patch.index?.count ?? Infinity) / 3).toBeLessThan(48000);
    patch.dispose();
});

const hubs = [
    { x: -0.34, z: -0.51 },
    { x: 0.34, z: -0.51 },
    { x: -0.38, z: 0.32 },
    { x: 0.38, z: 0.32 },
];

it("keeps the displaced sand beneath the boards at the parked tires", () => {
    const sand = buildCarGround(hubs);
    const vertices = sand.getAttribute("position");
    const contact = sand.getAttribute("shade");
    expect(Math.max(...contact.array)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...contact.array)).toBeGreaterThan(0.45);
    for (const hub of hubs) {
        for (let index = 0; index < vertices.count; index++) {
            const distance = measureLength(
                vertices.getX(index) - hub.x,
                vertices.getZ(index) - hub.z,
            );
            if (distance < 0.135)
                expect(vertices.getY(index)).toBeLessThan(0.015);
        }
    }
    sand.dispose();
});

it("blocks the sky under the parked chassis and opens it past the wheels", () => {
    const bank = buildCarGround(hubs);
    const points = bank.getAttribute("position");
    const shade = bank.getAttribute("shade");
    const light = bank.getAttribute("sunlight");
    const sample = (x: number, z: number) => {
        let best = 0;
        let nearest = Infinity;
        for (let i = 0; i < points.count; i++) {
            const distance = measureLength(
                points.getX(i) - x,
                points.getZ(i) - z,
            );
            if (distance < nearest) {
                nearest = distance;
                best = i;
            }
        }
        return { sky: light.getZ(best), contact: shade.getX(best) };
    };
    expect(sample(0, 0).contact).toBeGreaterThan(0.4);
    const core = sample(0, 0);
    const visibility = core.sky * (1 - core.contact);
    expect(visibility).toBeGreaterThan(0.3);
    expect(visibility).toBeLessThan(0.4);
    expect(sample(0.33, 0).sky).toBeLessThan(sample(0.5, 0).sky);
    expect(sample(0.62, 0).sky).toBe(1);
    for (const { x, z } of hubs) {
        const outside = Math.sign(x);
        const center = sample(x, z);
        const edge = sample(x + outside * 0.1, z);
        expect(center.sky * (1 - center.contact)).toBeLessThan(visibility);
        expect(center.contact).toBeGreaterThan(edge.contact);
        expect(edge.sky).toBeGreaterThan(center.sky);
        expect(edge.sky).toBeLessThan(1);
    }
    bank.dispose();
});

it("presses two tracks from the front hubs and casts shade away from the sun", () => {
    const arena = readArenaNumbers(tuningDefaults);
    const parked = buildHomeSand(arena, true);
    const empty = buildHomeSand(arena, false);
    const sand = parked.getAttribute("position");
    const plain = empty.getAttribute("position");
    const slot = homeStage.lineups[0][0];
    const yaw = (slot.yawDegrees * Math.PI) / 180;
    const marks = [0, 0];
    const sweep = [0, 0];
    const detail = parked.getAttribute("sandDetail");
    const track = parked.getAttribute("track");
    let faintest = 1;
    let beyond = 0;
    let cast = 0;
    let under = 0;
    const [sx, sy, sz] = lobbyLight.sun.direction;
    // The near cast must still join the two wheel shadows at sunset.
    const reach = Math.min(1.35, 0.42 / sy);
    for (let index = 0; index < sand.count; index++) {
        const x = sand.getX(index) - slot.x;
        const z = sand.getZ(index) - slot.z;
        const along = -x * sine(yaw) - z * cosine(yaw);
        const localX = x * cosine(yaw) - z * sine(yaw);
        const across = measureLength(1.42 + localX, along - 0.5125) - 1.42;
        // Wind fills the ruts at the end of the approach.
        if (
            track.getY(index) > 2.65 &&
            Math.abs(Math.abs(across) - 0.344) < 0.03
        ) {
            expect(sand.getY(index)).toBe(plain.getY(index));
            beyond++;
        }
        // Neither track should run into the wet slope before the end
        // of the full tread, even at the outside of the turn.
        if (
            track.getY(index) > 0.58 &&
            track.getY(index) < 2.55 &&
            Math.abs(Math.abs(track.getX(index)) - 0.344) < 0.03
        )
            faintest = Math.min(faintest, detail.getX(index));
        if (
            track.getY(index) > 1.58 &&
            track.getY(index) < 2.02 &&
            Math.abs(Math.abs(across) - 0.344) < 0.025 &&
            along > 1.18 &&
            sand.getY(index) < -0.005
        )
            sweep[across < 0 ? 0 : 1]++;
        if (Math.abs(localX) < 0.48 && Math.abs(along) < 0.65) {
            // No bright islands of loose sand through the contact patch.
            expect(sand.getY(index)).toBeLessThan(0.004);
            under++;
        }
        if (
            measureLength(x + reach * sx, z + reach * sz) < 0.14 &&
            empty.getAttribute("sunlight").getX(index) > 0.95 &&
            parked.getAttribute("sunlight").getX(index) < 0.1
        )
            cast++;
        if (along < 1.05 || along > 1.82) continue;
        if (
            Math.abs(Math.abs(across) - 0.344) < 0.037 &&
            sand.getY(index) < plain.getY(index) - 0.003
        )
            marks[across < 0 ? 0 : 1]++;
        if (Math.abs(across) < 0.17)
            expect(sand.getY(index)).toBe(plain.getY(index));
    }
    expect(faintest).toBeGreaterThan(0.5);
    expect(beyond).toBeGreaterThan(5);
    expect(Math.min(...marks)).toBeGreaterThan(5);
    expect(under).toBeGreaterThan(30);
    expect(cast).toBeGreaterThan(10);
    expect(Math.min(...sweep)).toBeGreaterThan(12);
    parked.dispose();
    empty.dispose();
});

it("holds the wash at the sea's still phase under reduced motion", () => {
    for (const still of [true, false]) {
        const wash = readWash(vec2(-50, -49), still);
        for (const value of [wash.front, wash.height]) {
            let animated = false;
            value.traverse((node) => {
                if (node === gameTime) animated = true;
            });
            expect(animated).toBe(!still);
        }
    }
});

it("anchors thin posts, throws shade away from the sun and clears removed props", () => {
    const x = -21;
    const z = -38;
    const [sx, sy, sz] = lobbyLight.sun.direction;
    // Keep both sample points on the map even at the lowest sun.
    const height = Math.min(2, 10 * sy);
    const base = bakeBeachShade([
        x,
        0,
        z - 0.08,
        x,
        0,
        z + 0.08,
        x,
        height,
        z,
        x - 0.5,
        height,
        z - 0.5,
        x + 0.5,
        height,
        z - 0.5,
        x,
        height,
        z + 0.5,
    ]);
    const map = paintBeachShade(base, homeStage.lineups[0]);
    const sample = (x: number, z: number) => {
        const { width, height, data } = map.image;
        const col = Math.floor(
            (0.5 + (x - beachShadeArea.x) / beachShadeArea.width) * width,
        );
        const row = Math.floor(
            (0.5 + (z - beachShadeArea.z) / beachShadeArea.depth) * height,
        );
        return (data as Uint8Array)[row * width + col] ?? 0;
    };
    expect(sample(x, z)).toBeGreaterThan(115);
    expect(
        sample(x - (height * sx) / sy, z - (height * sz) / sy),
    ).toBeGreaterThan(95);
    expect(sample(x + (height * sx) / sy, z + (height * sz) / sy)).toBe(0);
    paintBeachShade(bakeBeachShade([]), homeStage.lineups[0]);
    expect(sample(x, z)).toBe(0);
});

it.each([16 / 9, 3440 / 1440])(
    "casts the other cars beyond their contact patches and clears vacated slots at aspect %f",
    (aspect) => {
        const base = bakeBeachShade([]);
        const slots = readLineup(4, aspect);
        const map = paintBeachShade(base, slots);
        const [sx, sy, sz] = lobbyLight.sun.direction;
        const reach = Math.min(2.75, 0.44 / sy);
        const { width, height, data } = map.image;
        for (const slot of slots.slice(1)) {
            const col = Math.floor(
                (0.5 +
                    (slot.x - reach * sx - beachShadeArea.x) /
                        beachShadeArea.width) *
                    width,
            );
            const row = Math.floor(
                (0.5 +
                    (slot.z - reach * sz - beachShadeArea.z) /
                        beachShadeArea.depth) *
                    height,
            );
            expect((data as Uint8Array)[row * width + col]).toBeGreaterThan(
                135,
            );
        }
        paintBeachShade(base, homeStage.lineups[0]);
        expect((data as Uint8Array).some((v) => v > 0)).toBe(false);
    },
);

it("keeps one stage through play, a leaver view and new party arrivals", () => {
    const numbers = readArenaNumbers(tuningDefaults);
    const parked = readHomeSand(numbers);
    expect(readHomeSand({ ...numbers })).toBe(parked);
    const maps = { shade: new Texture(), normal: new Texture() };
    const land = readStageMaterial(numbers, maps, false);
    expect(readStageMaterial({ ...numbers }, { ...maps }, false)).toBe(land);
    const still = readStageMaterial(numbers, maps, true);
    expect(still).not.toBe(land);
    land.dispose();
    still.dispose();
    parked.dispose();
});

it("makes the beach's grain tile only once a page shows the beach", () => {
    const maps = { shade: new Texture(), normal: new Texture() };
    const land = createLandMaterial(readArenaNumbers(tuningDefaults), maps, {
        still: false,
    });
    land.showBeach(false);
    const blank = land.looseTile.value;
    expect(blank.image).toMatchObject({ width: 1, height: 1 });
    land.showBeach(true);
    const tile = land.looseTile.value;
    expect(tile.image).toMatchObject({ width: 1024, height: 1024 });
    // A swap keeps the program built around the blank texel, which
    // reads the tile the way that texel filters and wraps.
    const read = ({
        wrapS,
        wrapT,
        minFilter,
        magFilter,
        type,
        format,
        colorSpace,
    }: Texture) => ({
        wrapS,
        wrapT,
        minFilter,
        magFilter,
        type,
        format,
        colorSpace,
    });
    expect(read(blank)).toEqual(read(tile));
    // Back in a match the page keeps it for the next visit.
    land.showBeach(false);
    expect(land.looseTile.value).toBe(tile);
    land.material.dispose();
});

it("stops the bounced tread light in the car cast but keeps it inside a sunlit rut", () => {
    const parked = buildHomeSand(readArenaNumbers(tuningDefaults), true);
    const sunlight = parked.getAttribute("sunlight");
    const path = parked.getAttribute("track");
    // Direct illumination and the light reaching the lip must be
    // independent, including at the seam with the own car's patch.
    expect(sunlight.itemSize).toBe(3);
    const bank = buildCarGround(hubs);
    const carLight = bank.getAttribute("sunlight");
    const groove = bank.getAttribute("track");
    let lit = 0;
    let shaded = 0;
    for (let i = 0; i < path.count; i++) {
        if (Math.abs(Math.abs(path.getX(i)) - 0.344) > 0.032) continue;
        if (path.getY(i) < 0.58 || path.getY(i) > 2.5) continue;
        if (sunlight.getX(i) > 0.05) continue;
        if (sunlight.getY(i) > 0.95) lit++;
    }
    for (let i = 0; i < groove.count; i++) {
        if (Math.abs(groove.getX(i) + 0.344) > 0.03) continue;
        if (groove.getY(i) < 0.6 || groove.getY(i) > 0.77) continue;
        if (carLight.getY(i) < 0.05) shaded++;
    }
    expect(lit).toBeGreaterThan(0);
    expect(shaded).toBeGreaterThan(0);
    bank.dispose();
    parked.dispose();
});

it("lets a friend's wheel marks fade before the patch cuts off", () => {
    const guest = buildCarGround(hubs, false);
    const detail = guest.getAttribute("sandDetail");
    const vertices = guest.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
        if (vertices.getZ(i) < -0.96) expect(detail.getX(i)).toBeLessThan(0.01);
    }
    guest.dispose();
});

it("keeps tight contact under narrow banner posts and the distant bar", () => {
    const posts = [
        ...flagPoles.map(({ x, z }) => [x, z] as const),
        [-14, -38],
        [10, -40],
    ] as const;
    const base = bakeBeachShade(
        ...posts.map(([x, z]) => [x, 0, z, x, 0, z + 0.017, x, 0.5, z]),
    );
    const { width, height } = paintBeachShade(base, homeStage.lineups[0]).image;
    const area = beachShadeArea;
    for (const [x, z] of posts) {
        const column = Math.floor(((x - area.x) / area.width + 0.5) * width);
        const row = Math.floor(((z - area.z) / area.depth + 0.5) * height);
        expect(column).toBeLessThan(width);
        expect(base[row * width + column]).toBeGreaterThan(220);
        // A soft skirt on the sunward side, then open sand.
        const skirt = base[row * width + column + 1] ?? 0;
        expect(skirt).toBeGreaterThan(20);
        expect(skirt).toBeLessThan(225);
        expect(base[row * width + column + 6]).toBe(0);
        // At a grazing angle the first whole pixel in front of a foot
        // lands farther away than the post is wide. Follow its sightline.
        const ahead = x - homeStage.eye.x;
        const pixel = (ahead * ahead) / (1805 * (homeStage.eye.y + 0.02));
        const across = (pixel * (z - homeStage.eye.z)) / ahead;
        const left = Math.round((pixel / area.width) * width);
        const up = Math.round((across / area.depth) * height);
        expect(base[(row - up) * width + column - left]).toBeGreaterThan(85);
    }
});

it("presses a continuous contact along the bar's buried sill", () => {
    const x = 8.48;
    const base = bakeBeachShade([
        x,
        -0.18,
        -42.78,
        x,
        -0.18,
        -37.22,
        x,
        0.6,
        -42.78,
    ]);
    const width = Math.sqrt(base.length);
    const area = beachShadeArea;
    const c = Math.floor(((x - area.x) / area.width + 0.5) * width);
    for (const z of [-42, -41, -40, -39, -38]) {
        const r = Math.floor(((z - area.z) / area.depth + 0.5) * width);
        expect(base[r * width + c]).toBeGreaterThan(220);
    }
});

it("piles a small drift against each banner pole in the home draw", () => {
    const sand = buildHomeSand(readArenaNumbers(tuningDefaults), false);
    const vertices = sand.getAttribute("position");
    for (const { x, z } of flagPoles) {
        let top = -1;
        for (let j = 0; j < vertices.count; j++)
            if (
                Math.abs(vertices.getX(j) - x) < 0.08 &&
                Math.abs(vertices.getZ(j) - z) < 0.08
            )
                top = Math.max(top, vertices.getY(j));
        expect(top).toBeGreaterThan(0.012);
        expect(top).toBeLessThan(0.045);
    }
    sand.dispose();
});
