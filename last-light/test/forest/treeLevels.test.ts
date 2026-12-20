// @vitest-environment jsdom
//  jsdom: the bark paints load their relief through three's TextureLoader,
//  which makes an image element.
import { MeshStandardMaterial, type Material } from "three";
import { afterEach, expect, it } from "vitest";
import {
    paintedSpruces,
    readBurntSpruce,
    readBurntYoung,
    readScorchedSpruce,
    setBarkRimShare,
} from "../../src/forest/treeLevels";
import { readStandLook } from "../../src/forest/standLooks";
import { standModels } from "../../src/forest/standTrees";
import { Burn, readBurnTint, readYoungBurnTint } from "../../src/deep/burn";

/** The rim's intensity `material` draws, where the engine's `setRimLight`
 *  keeps it on the material, which no export reads. */
const readRimIntensity = (material: Material): unknown =>
    material.userData.spawniteRimLight?.intensity;

afterEach(() => setBarkRimShare(1));

it("scales the rim of the bark copy each crown's foliage draws, at every level", () => {
    const paint = paintedSpruces.valley;
    const worn = [paint.high, paint.near, paint.low].map((dress) =>
        dress(new MeshStandardMaterial({ name: "bark" })),
    );
    for (const material of worn) expect(readRimIntensity(material)).toBe(1.5);
    setBarkRimShare(0);
    for (const material of worn) expect(readRimIntensity(material)).toBe(0);
    setBarkRimShare(0.5);
    for (const material of worn) expect(readRimIntensity(material)).toBe(0.75);
    //  A limb keeps none whatever the share.
    const limb = paint.high(new MeshStandardMaterial({ name: "limb" }));
    setBarkRimShare(1);
    expect(readRimIntensity(limb)).toBe(0);
});

it("draws a bark first dressed while the share stands low at that share", () => {
    setBarkRimShare(0);
    const worn = paintedSpruces.hero.high(
        new MeshStandardMaterial({ name: "bark" }),
    );
    expect(readRimIntensity(worn)).toBe(0);
});

/** The painted options `material` draws, where the engine keeps them on
 *  the material, which no export reads. */
const readGradient = (
    material: Material,
): { bottomColor: number[]; topColor: number[]; bottomHeight: number } | null =>
    material.userData.spawnitePaintedOptions?.gradient ?? null;
/** A gradient colour's mean of its three channels. */
const readMean = (color: number[]) => (color[0] + color[1] + color[2]) / 3;

it("chars the Deep's trunks over head height, every band past the line one paint", () => {
    const bark = (burn: Burn) =>
        readBurntSpruce("valley", burn).high(
            new MeshStandardMaterial({ name: "bark" }),
        );
    expect(readGradient(bark(Burn.None))).toBeNull();
    const foot = readGradient(bark(Burn.Foot))!;
    expect(readMean(foot.bottomColor)).toBeLessThan(0.4);
    expect(readMean(foot.topColor)).toBe(1);
    expect(foot.bottomHeight).toBeGreaterThan(2);
    expect(foot.bottomHeight).toBeLessThan(3);
    //  Charcoal takes no rim along its outline.
    expect(readRimIntensity(bark(Burn.Foot))).toBe(0);
    //  One paint past the line, so a kind stays one draw there.
    for (const burn of [Burn.Whole, Burn.Heart])
        expect(readBurntSpruce("valley", burn)).toBe(
            readBurntSpruce("valley", Burn.Foot),
        );
});

it("dulls the Deep's crowns, and leaves the woods' as they are", () => {
    const crown = (burn: Burn) =>
        readGradient(
            readBurntSpruce("old", burn).near(
                new MeshStandardMaterial({ name: "foliage" }),
            ),
        )!;
    expect(readMean(crown(Burn.Foot).topColor)).toBeLessThan(
        readMean(crown(Burn.None).topColor),
    );
});

it("darkens each copy band by band past the line, by its tint", () => {
    expect(readBurnTint(Burn.None, 0.5)).toBeUndefined();
    //  Band 1's ground fire dulls its stand a step, never as far as band 2.
    const foot = readBurnTint(Burn.Foot, 0.5)!;
    const whole = readBurnTint(Burn.Whole, 0.5)!;
    const heart = readBurnTint(Burn.Heart, 0.5)!;
    expect(foot.r).toBeLessThan(1);
    expect(whole.r).toBeLessThan(foot.r);
    expect(whole.r).toBeLessThan(0.5);
    expect(heart.r).toBeLessThan(whole.r);
    //  Each tree its own, a little lighter or darker.
    expect(readBurnTint(Burn.Whole, 0)!.r).toBeLessThan(
        readBurnTint(Burn.Whole, 1)!.r,
    );
});

it("grades a scorched crown rust and chars its trunk whole, band 1's dead-needled trees", () => {
    const crown = (paint: ReturnType<typeof readScorchedSpruce>) =>
        readGradient(
            paint.near(new MeshStandardMaterial({ name: "foliage" })),
        )!;
    const dead = crown(readScorchedSpruce("old")).topColor;
    const living = crown(readBurntSpruce("old", Burn.Foot)).topColor;
    //  Its green drawn down under its red, where the living crown's is not.
    expect(dead[1]).toBeLessThan(dead[0] * 0.5);
    expect(living[1]).toBeGreaterThan(living[0] * 0.9);
    const bark = readGradient(
        readScorchedSpruce("old").high(
            new MeshStandardMaterial({ name: "bark" }),
        ),
    )!;
    //  Charred the trunk's whole height, past any adult's top.
    expect(bark.bottomHeight).toBeGreaterThan(30);
});

it("browns the young stand past the line, drawing its green down most", () => {
    expect(readYoungBurnTint(Burn.None, 0.5)).toBeUndefined();
    for (const burn of [Burn.Foot, Burn.Whole, Burn.Heart]) {
        const tint = readYoungBurnTint(burn, 0.5)!;
        expect(tint.g).toBeLessThan(tint.r);
        expect(tint.b).toBeLessThan(tint.g);
    }
    expect(readYoungBurnTint(Burn.Heart, 0.5)!.r).toBeLessThan(
        readYoungBurnTint(Burn.Foot, 0.5)!.r,
    );
});

it("keeps every burnt stand tree's levels, and so its cover, as the living one's", () => {
    for (const name of standModels)
        for (const low of [false, true]) {
            const levels = (burn: Burn) =>
                readStandLook(name, low, burn).levels.map(
                    ({ model, distance, castShadow }) => ({
                        model,
                        distance,
                        castShadow,
                    }),
                );
            expect(levels(Burn.Foot)).toEqual(levels(Burn.None));
        }
});

it("chars the young spruces past the line as the stand is", () => {
    const bark = (burn: Burn) =>
        readGradient(
            readBurntYoung("spruce-young-b-v2", burn).high(
                new MeshStandardMaterial({ name: "bark" }),
            ),
        );
    expect(bark(Burn.None)).toBeNull();
    expect(readMean(bark(Burn.Whole)!.bottomColor)).toBeLessThan(0.4);
});
