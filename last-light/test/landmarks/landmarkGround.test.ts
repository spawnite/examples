// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildCampGround } from "../../src/landmarks/BurntCampYards";
import {
    buildWornGround,
    buildWornWays,
    listStrongboxWay,
} from "../../src/landmarks/LandmarkGround";
import {
    bandOneFort,
    burntCamps,
    heart,
    isGuardianSite,
    landmarkSites,
    placeInYard,
    watchpost,
} from "../../src/landmarks/sites";

//  The worn ways lie over the ground facing up: a strip whose faces wind
//  the other way is culled from every camera above it and never draws.

describe("the guardian yards' worn ways", () => {
    it.each(landmarkSites.filter(isGuardianSite))(
        "lays every face of every strip at $id facing the sky",
        (site) => {
            const strips = buildWornWays([site], () => 10);
            expect(strips.length).toBeGreaterThan(0);
            for (const [part, strip] of strips.entries()) {
                const position = strip.getAttribute("position");
                const index = strip.getIndex();
                if (!index) throw new Error("a strip has no index");
                for (let face = 0; face < index.count; face += 3) {
                    const [a, b, c] = [0, 1, 2].map((corner) => {
                        const at = index.getX(face + corner);
                        return [
                            position.getX(at),
                            position.getY(at),
                            position.getZ(at),
                        ];
                    });
                    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
                    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
                    const up = ab[2] * ac[0] - ab[0] * ac[2];
                    expect(
                        up,
                        `strip ${part}, face ${face / 3}`,
                    ).toBeGreaterThan(0);
                }
                strip.dispose();
            }
        },
    );
});

//  The Heart stands on the ash it burnt: its patch under the stump is a
//  grey a step darker than a fort's worn earth, which in the Deep's light
//  read as snow round the stump.

describe("the Heart's ground", () => {
    it("lays grey ash under its stump, darker than a fort's worn earth", () => {
        const readMiddle = (
            strip: ReturnType<typeof buildWornWays>[number],
        ) => {
            const color = strip.getAttribute("color");
            return [color.getX(0), color.getY(0), color.getZ(0)];
        };
        const [ash, ...rest] = buildWornWays([heart], () => 10);
        const [earth, ...others] = buildWornWays([bandOneFort], () => 10);
        const [red, green, blue] = readMiddle(ash);
        expect(Math.max(red, green, blue)).toBeLessThan(0.6);
        //  The trail's warm tint drawn toward a neutral grey: blue kept
        //  most, red least.
        expect(blue).toBeGreaterThan(red);
        expect(readMiddle(earth)).toEqual([1, 1, 1]);
        for (const strip of [ash, ...rest, earth, ...others]) strip.dispose();
    });

    it("scorches its foot darker than the ash round it", () => {
        const pieces = buildWornWays([heart], () => 10);
        const [ash, scorch] = pieces.map((piece) =>
            piece.getAttribute("color"),
        );
        //  The middles: drawn, and the scorch under half the ash's light.
        expect(scorch.getW(0)).toBeGreaterThan(0);
        const light = (color: typeof ash) =>
            color.getX(0) + color.getY(0) + color.getZ(0);
        expect(light(scorch)).toBeLessThan(light(ash) / 2);
        for (const piece of pieces) piece.dispose();
    });

    it("draws its way to the chest in the same ash, so no pale strip crosses it", () => {
        const pieces = buildWornWays([heart], () => 10);
        const ash = pieces[0].getAttribute("color");
        //  The way's bend, out past the stump's ash and the chest's patch.
        const bend = placeInYard(heart, listStrongboxWay(heart)[1]);
        let drawn = 0;
        for (const piece of pieces) {
            const position = piece.getAttribute("position");
            const color = piece.getAttribute("color");
            for (let index = 0; index < color.count; index++) {
                const away = Math.hypot(
                    position.getX(index) - bend.x,
                    position.getZ(index) - bend.z,
                );
                if (away > 0.5 || color.getW(index) === 0) continue;
                drawn++;
                for (const channel of [0, 1, 2])
                    expect(color.getComponent(index, channel)).toBeCloseTo(
                        ash.getComponent(0, channel),
                    );
            }
        }
        expect(drawn).toBeGreaterThan(0);
        for (const piece of pieces) piece.dispose();
    });
});

//  Every yard's worn ground and every camp's ash draw in one draw each, so
//  the camera pass pays one object for them wherever the player stands,
//  where it paid one for each strip in view.

describe("the yards' worn ground, joined", () => {
    const flat = () => 10;

    it("lays every yard's patches and ways in one geometry", () => {
        const sites = [watchpost, bandOneFort];
        const strips = buildWornWays(sites, flat);
        const faces = strips.reduce(
            (sum, strip) => sum + (strip.getIndex()?.count ?? 0),
            0,
        );
        for (const strip of strips) strip.dispose();
        const ground = buildWornGround(sites, flat);
        if (!ground) throw new Error("two yards laid no ground");
        expect(ground.getIndex()?.count).toBe(faces);
        expect(ground.getAttribute("color").itemSize).toBe(4);
        ground.dispose();
    });

    it("lays none where no yard stands", () => {
        expect(buildWornGround([], flat)).toBeNull();
    });

    it("lays every camp's ash in one geometry and its scorch in another", () => {
        const one = buildCampGround(burntCamps.slice(0, 1), flat);
        const all = buildCampGround(burntCamps, flat);
        if (!one || !all) throw new Error("the camps laid no ground");
        for (const part of ["ash", "scorch"] as const)
            expect(all[part].getIndex()?.count).toBe(
                (one[part].getIndex()?.count ?? 0) * burntCamps.length,
            );
        for (const ground of [one, all]) {
            ground.ash.dispose();
            ground.scorch.dispose();
        }
    });
});
