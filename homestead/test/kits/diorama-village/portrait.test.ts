// @vitest-environment node
import type { SpriteRecolor, SpriteRecolorOption } from "@spawnite/engine/2d";
import { describe, expect, it } from "vitest";
import { recolorPixels } from "../../../src/kits/diorama-village";

//  The sprite shader's own cases, in the engine's
//  test/sprite-pixels/cases.ts, which it draws alike on WebGPU and WebGL2:
//  each as an image file stores it, so the portrait wears the colours its
//  sprite does.
const shaderCases: {
    name: string;
    recolor: SpriteRecolor;
    pixel: number[];
    drawn: number[];
}[] = [
    {
        name: "a hue in the range, brighter",
        recolor: { hueRange: [0.2, 0.4], hue: 0.62, brightness: 1.2 },
        pixel: [89, 140, 51],
        drawn: [61, 91, 168],
    },
    {
        name: "a brightness past white",
        recolor: { hueRange: [0.2, 0.4], hue: 0, brightness: 2 },
        pixel: [102, 204, 51],
        drawn: [255, 64, 64],
    },
    {
        name: "a hue at the range's end",
        recolor: { hueRange: [0.25, 0.4], hue: 0 },
        pixel: [102, 204, 0],
        drawn: [204, 0, 0],
    },
    {
        name: "an exact red at a range's end of 1",
        recolor: { hueRange: [0.95, 1], hue: 0.5 },
        pixel: [255, 0, 0],
        drawn: [0, 255, 255],
    },
    {
        name: "a range that wraps past red",
        recolor: { hueRange: [0.9, 0.05], hue: 0.35 },
        pixel: [231, 63, 89],
        drawn: [63, 231, 80],
    },
    {
        name: "a hue outside the range",
        recolor: { hueRange: [0.2, 0.4], hue: 0.62 },
        pixel: [255, 0, 0],
        drawn: [255, 0, 0],
    },
];

describe("recolorPixels", () => {
    it.each(shaderCases)(
        "draws $name as the sprite's shader does",
        ({ recolor, pixel, drawn }) => {
            const pixels = new Uint8ClampedArray([...pixel, 200]);
            recolorPixels(pixels, recolor);
            expect([...pixels]).toEqual([...drawn, 200]);
        },
    );

    it("keeps a nearly grey pixel whatever its hue, and the next 8-bit colour past a range's end", () => {
        const greenishGrey = [120, 124, 120, 255];
        const pastLeast = [103, 204, 0, 255];
        const pixels = new Uint8ClampedArray([...greenishGrey, ...pastLeast]);
        recolorPixels(pixels, { hueRange: [0.25, 0.4], hue: 0.62 });
        expect([...pixels]).toEqual([...greenishGrey, ...pastLeast]);
    });

    it("refuses a hue outside the wheel and a brightness that is not a finite number of 0 or more, as the sprite's check does", () => {
        const pixels = new Uint8ClampedArray([102, 204, 51, 255]);
        for (const recolor of [
            { hueRange: [0.2, 1.4], hue: 0 },
            { hueRange: [0.2, 0.4], hue: -0.1 },
            { hueRange: [0.2, 0.4], hue: 0, brightness: Number.NaN },
            { hueRange: [0.2, 0.4], hue: 0, brightness: -1 },
        ] satisfies SpriteRecolor[])
            expect(() => recolorPixels(pixels, recolor)).toThrow(
                "recolorPixels: recolor {",
            );
    });
});

describe("recolorPixels with two ranges", () => {
    //  The farmer's tunic and hat band: the band's five reds take the
    //  second range, and his outline in the same red keeps its colour
    //  under the range's least saturation.
    const tunicAndBand = [
        { hueRange: [0.575, 0.62], hue: 0.85 },
        { hueRange: [0.995, 0.015], hue: 0.35, minSaturation: 0.8 },
    ] as const;
    const bandReds = [
        [0xcd, 0x1e, 0x18],
        [0xc5, 0x1c, 0x18],
        [0xad, 0x1c, 0x16],
        [0x90, 0x12, 0x11],
        [0x69, 0x11, 0x0f],
    ];
    const outline = [0x23, 0x0f, 0x0f];

    it("changes the band's reds and keeps the outline of the same hue", () => {
        const pixels = new Uint8ClampedArray(
            [...bandReds, outline].flatMap((pixel) => [...pixel, 255]),
        );
        recolorPixels(pixels, tunicAndBand);
        const drawn = Array.from({ length: 6 }, (_, index) => [
            ...pixels.slice(index * 4, index * 4 + 3),
        ]);
        for (const [index, pixel] of drawn.slice(0, 5).entries()) {
            expect(pixel).not.toEqual(bandReds[index]);
            //  Green now leads, at the band's own brightness.
            expect(pixel[1]).toBe(Math.max(...pixel));
            expect(pixel[1]).toBeCloseTo(Math.max(...bandReds[index]), -1);
        }
        expect(drawn[5]).toEqual(outline);
    });

    it("dresses a pixel both ranges take in the first", () => {
        const both = new Uint8ClampedArray([89, 140, 51, 255]);
        const first = new Uint8ClampedArray([89, 140, 51, 255]);
        recolorPixels(both, [
            { hueRange: [0.2, 0.4], hue: 0.62 },
            { hueRange: [0.1, 0.5], hue: 0 },
        ]);
        recolorPixels(first, { hueRange: [0.2, 0.4], hue: 0.62 });
        expect([...both]).toEqual([...first]);
    });

    it("refuses a third range and a least saturation outside 0 to 1", () => {
        const pixels = new Uint8ClampedArray([102, 204, 51, 255]);
        const range = { hueRange: [0.2, 0.4], hue: 0 } as const;
        //  A list from untyped code, which the type refuses past two.
        const three = [range, range, range] as unknown as SpriteRecolorOption;
        expect(() => recolorPixels(pixels, three)).toThrow("not 3");
        expect(() =>
            recolorPixels(pixels, { ...range, minSaturation: 2 }),
        ).toThrow("minSaturation: 2");
    });
});

describe("recolorPixels against malformed ranges and greys", () => {
    it("keeps a grey under a floor of 0, as the sprite does", () => {
        const pixels = new Uint8ClampedArray([128, 128, 128, 255]);
        recolorPixels(pixels, {
            hueRange: [0, 1],
            hue: 0.5,
            minSaturation: 0,
            brightness: 0.5,
        });
        expect([...pixels]).toEqual([128, 128, 128, 255]);
    });

    it("refuses a range without its two hue ends, and a hole in the pair", () => {
        const pixels = new Uint8ClampedArray([102, 204, 51, 255]);
        //  Ranges from untyped code, which the type refuses.
        const oneEnd = {
            hueRange: [0.2],
            hue: 0.5,
        } as unknown as SpriteRecolor;
        expect(() => recolorPixels(pixels, oneEnd)).toThrow(
            "recolorPixels: recolor {",
        );
        const hole = [
            { hueRange: [0.2, 0.4], hue: 0 },
            undefined,
        ] as unknown as [SpriteRecolor, SpriteRecolor];
        expect(() => recolorPixels(pixels, hole)).toThrow(
            "one range or a pair",
        );
        //  A one-entry list, a sparse pair, and a range with no hue ends.
        const range = { hueRange: [0.2, 0.4], hue: 0 } as const;
        const sparse = new Array<unknown>(2);
        sparse[1] = range;
        for (const option of [[range], sparse])
            expect(() =>
                recolorPixels(pixels, option as unknown as SpriteRecolorOption),
            ).toThrow("one range or a pair");
        const noEnds = { hue: 0.5 } as unknown as SpriteRecolor;
        expect(() => recolorPixels(pixels, noEnds)).toThrow(
            "recolorPixels: recolor {",
        );
    });
});
