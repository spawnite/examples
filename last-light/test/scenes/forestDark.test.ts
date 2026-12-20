// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Color, type DataTexture } from "three";
import { lineRadius, pine } from "../../src/night/dark";
import { Band, bandStarts } from "../../src/gathering/bands";
import { createNightMask } from "../../src/night/NightViews";
import {
    createDeepSunMap,
    paintDark,
    readDeepMoonShare,
    readDeepSunShare,
    readPoolExposureHold,
    readViewMoonShare,
} from "../../src/scenes/forestDark";
import {
    cycleSeconds,
    dawnSeconds,
    duskSeconds,
    nightSeconds,
    readCycleClock,
    twilightSeconds,
} from "../../src/night/clock";
import {
    ForestDark,
    nightScreenExposure,
    paintedDawn,
} from "../../src/scenes/forestLooks";

//  The Deep is dark at every hour, so by day the night's mask, whose dark
//  is then the Deep alone, draws it past the line, and the sun map keeps
//  the Deep's own share of the sun at every hour.

const mask = createNightMask();

/** The share of the sun the sun map keeps at `x`, `z` under `shares`,
 *  read as the engine reads it from above: u along +x, v along +z, the
 *  first texel at the -x, -z corner, each channel how far the texel lies
 *  in its band, cut by that band's share. */
function readShareAt(
    texture: DataTexture,
    shares: readonly number[],
    x: number,
    z: number,
) {
    const { data, width, height } = texture.image as {
        data: Uint8Array;
        width: number;
        height: number;
    };
    const [sizeX, sizeZ] = mask.size;
    const [centerX, centerZ] = mask.center ?? [0, 0];
    const column = Math.floor(((x - centerX) / sizeX + 0.5) * width);
    const row = Math.floor(((z - centerZ) / sizeZ + 0.5) * height);
    const texel = (row * width + column) * 4;
    return shares.reduce(
        (kept, share, band) => kept - (data[texel + band] / 255) * (1 - share),
        1,
    );
}

/** The point `metres` from the Pine along the way to the map's -x, -z. */
function readOutward(metres: number) {
    const away = Math.hypot(pine.x, pine.z);
    return {
        x: pine.x - (pine.x / away) * metres,
        z: pine.z - (pine.z / away) * metres,
    };
}

/** The metres past the line of a point in the middle of each band, from
 *  band 1 out, on the valley the rules read. */
const bandMiddles = [
    bandStarts[Band.Second] / 2,
    (bandStarts[Band.Second] + bandStarts[Band.Third]) / 2,
    (bandStarts[Band.Third] + bandStarts[Band.Fourth]) / 2,
    bandStarts[Band.Fourth] + 10,
];

const paint = (rise: number, dark = ForestDark.Ordinary) =>
    paintDark({
        mask,
        rise,
        duskShare: rise < 1 ? 1 : 0,
        moonShare: rise < 1 ? 0 : 1,
        pool: rise * rise,
        dark,
        deepViewDepth: 95,
        sunMap: createDeepSunMap(mask),
    });

describe("the forest edge's dark", () => {
    it("draws the Deep past the line by day: its sun cut, its sky dimmed and its air hazed", () => {
        const day = paint(0);
        for (const share of readDeepSunShare(0, ForestDark.Ordinary))
            expect(share).toBeLessThan(0.5);
        expect(day.sky).toBeLessThan(1);
        expect(new Color(day.fog?.tint).getHexString()).not.toBe("ffffff");
        expect(day.boundary.band?.darkness).toBeGreaterThan(0.5);
    });

    it("keeps more of the sun out band by band by day, under the thickening smoke, and lets more of the moon through by night", () => {
        const day = readDeepSunShare(0, ForestDark.Ordinary);
        const night = readDeepSunShare(1, ForestDark.Ordinary);
        expect(day).toHaveLength(4);
        for (let band = 1; band < day.length; band++) {
            expect(day[band]).toBeLessThan(day[band - 1]);
            expect(night[band]).toBeGreaterThan(night[band - 1]);
        }
    });

    it("keeps each band's day share of the direct light past the line through the dusk's pour, and the moon's comes in once the sun is down", () => {
        const noon = readDeepSunShare(0, ForestDark.Ordinary);
        const duskStart = cycleSeconds - nightSeconds - duskSeconds;
        const nightStart = cycleSeconds - nightSeconds;
        for (let second = duskStart; second < nightStart; second += 10)
            expect(
                readDeepSunShare(
                    readDeepMoonShare(readCycleClock(second)),
                    ForestDark.Ordinary,
                ),
                `cycle second ${second}`,
            ).toEqual(noon);
        let was = 0;
        for (
            let second = nightStart + 10;
            second <= nightStart + twilightSeconds;
            second += 10
        ) {
            const share = readDeepMoonShare(readCycleClock(second));
            expect(share, `cycle second ${second}`).toBeGreaterThan(was);
            was = share;
        }
        expect(was).toBe(1);
        expect(
            readDeepMoonShare(readCycleClock(nightStart + nightSeconds / 2)),
        ).toBe(1);
        expect(readDeepMoonShare(readCycleClock(0))).toBeGreaterThan(0);
        expect(readDeepMoonShare(readCycleClock(dawnSeconds + 60))).toBe(0);
    });

    it("mixes a column's handover over the world's as each clock reads it, not the product of their mixed shares", () => {
        const duskStart = cycleSeconds - nightSeconds - duskSeconds;
        const world = readCycleClock(duskStart + 37.5);
        const column = readCycleClock(cycleSeconds - nightSeconds / 2);
        const mixed = readViewMoonShare({
            world,
            column,
            weight: 0.5,
            sunDiscShare: 1,
        });
        expect(readDeepMoonShare(world)).toBe(0);
        expect(readDeepMoonShare(column)).toBe(1);
        expect(mixed).toBe(0.5);
        expect(readDeepSunShare(mixed, ForestDark.Ordinary)[0]).toBeCloseTo(
            (0.24 + 0.45) / 2,
            6,
        );
    });

    it("keeps the night's dark as it was, the Deep under the moon the bowl keeps", () => {
        const night = paint(1);
        expect(night.sky).toBe(1);
        expect(night.fog).toEqual({ tint: "#ffffff", density: 1 });
        expect(night.boundary.curtain).toBeUndefined();
        const nightShares = readDeepSunShare(1, ForestDark.Ordinary);
        const dayShares = readDeepSunShare(0, ForestDark.Ordinary);
        nightShares.forEach((share, band) => {
            expect(share).toBeGreaterThan(dayShares[band]);
            //  The moon is what parts the Deep's night from the bowl's:
            //  past the line it keeps at most three quarters of it.
            expect(share).toBeLessThanOrEqual(0.75);
        });
        //  The Deep's own look already darkens the whole frame.
        expect(readDeepSunShare(1, ForestDark.Deep)).toEqual([1, 1, 1, 1]);
    });

    it("draws no fog body past the line at any hour: the mask's line is the rule", () => {
        for (const rise of [0, 0.5, 1]) {
            const options = paint(rise);
            expect(options.groundFog).toBeUndefined();
            expect(options.boundary.band?.darkness).toBeGreaterThan(0.4);
        }
    });

    it.each([
        [0, 95, 0],
        [0.5, 88, 0.1],
        [1, 80, 0.1],
    ])(
        "limits the dedicated Deep ground fog during a dark rise of %s",
        (rise, viewDepth, density) => {
            const options = paintDark({
                mask,
                rise,
                duskShare: rise < 1 ? 1 : 0,
                moonShare: rise < 1 ? 0 : 1,
                pool: rise * rise,
                dark: ForestDark.Deep,
                sunMap: createDeepSunMap(mask),
                deepViewDepth: viewDepth,
            });
            expect(options.groundFog).toMatchObject({
                density,
                viewDepthLimit: viewDepth,
            });
        },
    );

    it("turns the sky toward the burn's smoke past the line by day, and leaves it at dusk, at night and in the Deep's own look", () => {
        const day = paint(0);
        expect(day.background?.amount).toBeGreaterThan(0.3);
        expect(day.background?.blendWidth).toBeUndefined();
        const tint = new Color(day.background?.color);
        expect(tint.r).toBeGreaterThan(tint.g);
        expect(tint.g).toBeGreaterThanOrEqual(tint.b);
        expect(paint(0.25).background?.amount).toBe(0);
        expect(paint(1).background?.amount).toBe(0);
        expect(paint(0, ForestDark.Deep).background?.amount).toBe(0);
        expect(paint(0.1).background?.amount).toBeLessThan(
            day.background?.amount ?? 0,
        );
    });

    it("draws the same parts at every step of the pour, so no step builds a program", () => {
        const parts = (rise: number, dark: ForestDark) => {
            const options = paint(rise, dark);
            return [
                options.sunMap !== undefined,
                options.sunMapRegionShares !== undefined,
                options.boundary.curtain !== undefined,
                options.groundFog !== undefined,
                options.background !== undefined,
            ];
        };
        for (const dark of [ForestDark.Ordinary, ForestDark.Deep])
            for (let step = 0; step <= 8; step++)
                expect(parts(step / 8, dark), `${dark} at ${step}`).toEqual(
                    parts(1, dark),
                );
    });

    it("hands the scene's mask the sun map once and each band's share at each hour, writing no texel", () => {
        const map = createDeepSunMap(mask);
        const version = map.version;
        const inside = readOutward(lineRadius - 3);
        for (const rise of [0, 0.25, 0.5, 0.75, 1]) {
            const options = paintDark({
                mask,
                rise,
                duskShare: 1,
                moonShare: 0,
                pool: rise * rise,
                dark: ForestDark.Ordinary,
                deepViewDepth: 95,
                sunMap: map,
            });
            expect(options.sunMap).toBe(map);
            const shares = readDeepSunShare(0, ForestDark.Ordinary);
            expect(options.sunMapRegionShares).toEqual(shares);
            expect(readShareAt(map, shares, inside.x, inside.z)).toBe(1);
            bandMiddles.forEach((metres, band) => {
                const past = readOutward(lineRadius + metres);
                expect(readShareAt(map, shares, past.x, past.z)).toBeCloseTo(
                    shares[band],
                    2,
                );
            });
        }
        expect(map.version).toBe(version);
        expect(readDeepSunShare(0, ForestDark.Ordinary)[0]).toBeLessThan(
            readDeepSunShare(0.5, ForestDark.Ordinary)[0],
        );
    });

    it("keeps the whole sun inside the line and each band's share past it", () => {
        const map = createDeepSunMap(mask);
        const shares = [0.25, 0.3, 0.35, 0.4];
        const inside = readOutward(lineRadius - 3);
        const first = readOutward(lineRadius + 12);
        const third = readOutward(lineRadius + bandMiddles[2]);
        expect(readShareAt(map, shares, inside.x, inside.z)).toBe(1);
        expect(readShareAt(map, shares, first.x, first.z)).toBeCloseTo(0.25, 2);
        expect(readShareAt(map, shares, third.x, third.z)).toBeCloseTo(0.35, 2);
        expect(readShareAt(map, shares, pine.x, pine.z)).toBe(1);
        expect(
            readShareAt(map, [0.6, 0.6, 0.6, 0.6], first.x, first.z),
        ).toBeCloseTo(0.6, 2);
    });

    it("lays each texel in one band at most, so the shares never sum past the sun", () => {
        const data = createDeepSunMap(mask).image.data as Uint8Array;
        let crossed = 0;
        for (let texel = 0; texel < data.length; texel += 4) {
            const laid = [0, 1, 2, 3].filter((band) => data[texel + band] > 0);
            if (laid.length > 1) crossed++;
        }
        expect(crossed).toBe(0);
    });
});

describe("a claim's pool at dawn", () => {
    it("keeps its night brightness on the screen through the dawn's twilight, and none of the hold at dusk", () => {
        //  The night's own exposure: whole.
        expect(readPoolExposureHold(1600, nightScreenExposure)).toBe(1);
        //  The twilight lifts the exposure a third: the pool falls with it.
        expect(readPoolExposureHold(60, nightScreenExposure * 1.3)).toBeCloseTo(
            1 / 1.3,
            9,
        );
        //  Past sunrise it holds the sunrise's share.
        expect(readPoolExposureHold(250, 2.4)).toBeCloseTo(
            nightScreenExposure / paintedDawn.exposure,
            9,
        );
        //  At dusk the exposure's fall was tuned under the pools.
        expect(readPoolExposureHold(1100, 1.8)).toBe(1);
    });
});
